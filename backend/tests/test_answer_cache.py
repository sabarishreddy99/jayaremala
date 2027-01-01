"""Avocado answer cache: exact + semantic reuse, knowledge-version and persona
isolation, TTL/size limits, what may be cached, the SSE replay, and the
idempotent starter-prompt pre-warm.

Embeddings are hand-made vectors and every LLM / retrieval call is stubbed, so
nothing here loads a model or touches the network.
"""
import json
import time

import numpy as np
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from slowapi import _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
from slowapi.middleware import SlowAPIMiddleware

from app.core.limiter import limiter
from app.core.settings import settings
from app.db import answer_cache as cache
from app.llm import chain
from app.routers import ai

V1 = "kb-v1"
Q = "Is Jaya open to new roles?"


def vec(*xs) -> np.ndarray:
    """A 4-dim test embedding."""
    return np.array(xs, dtype=np.float32)


@pytest.fixture(autouse=True)
def _isolated_cache(monkeypatch, tmp_path):
    db = tmp_path / "answer_cache.db"
    monkeypatch.setattr(cache, "_db_path", lambda: db)
    monkeypatch.setattr(cache, "_initialised", False)
    monkeypatch.setattr(settings, "answer_cache_threshold", 0.95)
    monkeypatch.setattr(settings, "answer_cache_ttl_days", 7)
    monkeypatch.setattr(settings, "answer_cache_max_entries", 500)


@pytest.fixture()
def stub_ai(monkeypatch):
    """Stub the knowledge version, the embedder and analytics for router tests.
    Embeddings come from a {question: vector} table; unknown questions get a
    vector orthogonal to everything stored."""
    table: dict[str, np.ndarray] = {}
    monkeypatch.setattr(ai, "_kb_version", lambda: V1)
    monkeypatch.setattr(ai.rag_store, "embed_query", lambda t: table.get(t, vec(0, 0, 0, 1)))
    for name in ("record_question", "record_stage_timings", "geo_update_sync"):
        monkeypatch.setattr(ai.analytics, name, lambda *a, **k: None)
    monkeypatch.setattr(ai.analytics, "record", lambda *a, **k: 1)
    return table


# ── db/answer_cache.py ────────────────────────────────────────────────────────

def test_exact_hit_ignores_case_whitespace_and_trailing_punctuation():
    cache.store(Q, None, V1, vec(1, 0, 0, 0), "Yes — open to roles.", ["profile:p"], "gemini:x")
    hit = cache.lookup("  is jaya   OPEN to new roles  ", None, V1)
    assert hit and hit.match == "exact"
    assert hit.reply == "Yes — open to roles." and hit.sources == ["profile:p"]
    assert hit.model == "gemini:x"


def test_semantic_hit_above_threshold_and_miss_below():
    cache.store(Q, None, V1, vec(1, 0, 0, 0), "answer", [], "m")
    close = cache.lookup("Is Jaya looking for a job?", None, V1, vec(1, 0.1, 0, 0))  # cos ≈ 0.995
    assert close and close.match == "semantic" and close.similarity > 0.95
    assert cache.lookup("What is his stack?", None, V1, vec(1, 0.6, 0, 0)) is None  # cos ≈ 0.857


def test_persona_and_knowledge_version_isolate_entries():
    cache.store(Q, "recruiter", V1, vec(1, 0, 0, 0), "recruiter answer", [], "m")
    assert cache.lookup(Q, None, V1, vec(1, 0, 0, 0)) is None
    assert cache.lookup(Q, "engineer", V1, vec(1, 0, 0, 0)) is None
    assert cache.lookup(Q, "recruiter", "kb-v2", vec(1, 0, 0, 0)) is None
    assert cache.lookup(Q, "recruiter", V1).reply == "recruiter answer"


def test_store_keeps_other_versions_for_blue_green_overlap():
    """The old container must not wipe the new container's rows mid-deploy."""
    cache.store(Q, None, "kb-new", vec(1, 0, 0, 0), "new", [], "m")
    cache.store(Q, None, "kb-old", vec(1, 0, 0, 0), "old", [], "m")
    assert cache.lookup(Q, None, "kb-new").reply == "new"


def test_ttl_expiry(monkeypatch):
    cache.store(Q, None, V1, vec(1, 0, 0, 0), "answer", [], "m")
    later = time.time() + 8 * 86400
    monkeypatch.setattr(cache.time, "time", lambda: later)
    assert cache.lookup(Q, None, V1, vec(1, 0, 0, 0)) is None


def test_trim_drops_least_recently_hit(monkeypatch):
    monkeypatch.setattr(settings, "answer_cache_max_entries", 2)
    cache.store("first question", None, V1, vec(1, 0, 0, 0), "a", [], "m")
    cache.store("second question", None, V1, vec(0, 1, 0, 0), "b", [], "m")
    assert cache.lookup("first question", None, V1)  # refreshes "first"
    cache.store("third question", None, V1, vec(0, 0, 1, 0), "c", [], "m")
    assert cache.has("first question", None, V1)
    assert not cache.has("second question", None, V1)
    assert cache.stats()["entries"] == 2


def test_empty_reply_is_not_stored():
    cache.store(Q, None, V1, vec(1, 0, 0, 0), "   ", [], "m")
    assert not cache.has(Q, None, V1)


# ── what may be cached ────────────────────────────────────────────────────────

@pytest.mark.parametrize("message, history, expected", [
    ("What is Jaya's most impressive project and what makes it technically stand out?", [], True),
    ("How does this AI portfolio chatbot work?", [], True),
    ("Can I book a call with Jaya next week?", [], False),   # live calendar
    ("Where can I download his resume?", [], False),          # live Drive resume
    ("Tell me more", [{"role": "user", "content": "hi"}], False),  # not a first turn
])
def test_cacheable(message, history, expected):
    req = ai.ChatRequest(message=message, messages=history)
    assert ai._cacheable(req) is expected


def test_unknown_persona_shares_the_default_scope():
    assert ai._cache_persona(ai.ChatRequest(message=Q, persona="hacker")) is None
    assert ai._cache_persona(ai.ChatRequest(message=Q, persona="founder")) == "founder"


# ── routers/ai.py ─────────────────────────────────────────────────────────────

@pytest.fixture()
def client():
    app = FastAPI()
    app.state.limiter = limiter
    app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)
    app.add_middleware(SlowAPIMiddleware)
    app.include_router(ai.router)
    return TestClient(app)


def _sse(body: str) -> list[dict]:
    return [json.loads(line[6:]) for line in body.splitlines() if line.startswith("data: ")]


def test_stream_replays_a_cached_answer_without_retrieval(client, stub_ai, monkeypatch):
    monkeypatch.setattr(ai, "_REPLAY_DELAY_S", 0)
    monkeypatch.setattr(ai, "_build_rag_queries", lambda req: pytest.fail("retrieval ran"))
    reply = "Yes. Jaya is open to ML and AI infrastructure roles in New York."
    cache.store(Q, None, V1, vec(1, 0, 0, 0), reply, ["profile:availability"], "gemini:g")

    events = _sse(client.post("/ai/chat/stream", json={"message": Q}).text)
    assert "".join(e["token"] for e in events if "token" in e) == reply
    done = events[-1]
    assert done["done"] and done["cached"] is True
    assert done["sources"] == ["profile:availability"] and done["model"] == "gemini:g"
    assert [s["stage"] for s in done["trace"]] == ["cache"]


def test_chat_miss_generates_then_second_ask_is_cached(client, stub_ai, monkeypatch):
    calls = []
    monkeypatch.setattr(ai, "_starter_prompts", lambda: [(None, "What powers Avocado?")])
    monkeypatch.setattr(ai, "_simple_rag", lambda req: ("PROMPT", ["project:avocado"]))

    def fake_generate(system, prompt, used=None):
        calls.append(prompt)
        if used is not None:
            used.append("groq:llama")
        return " Live answer. "
    monkeypatch.setattr(chain, "generate", fake_generate)

    first = client.post("/ai/chat", json={"message": "What powers Avocado?"}).json()
    second = client.post("/ai/chat", json={"message": "what powers avocado"}).json()
    assert first == second == {"reply": "Live answer.", "sources": ["project:avocado"]}
    assert len(calls) == 1
    assert cache.lookup("What powers Avocado?", None, V1).model == "groq:llama"


# ── pre-warm ──────────────────────────────────────────────────────────────────

def test_prewarm_is_idempotent_and_stops_at_quota(stub_ai, monkeypatch):
    monkeypatch.setattr(ai, "_PREWARM_DELAY_S", 0)
    prompts = [(None, "Default question one?"), ("engineer", "Engineer question?"),
               ("founder", "Founder question?")]
    monkeypatch.setattr(ai, "_starter_prompts", lambda: prompts)
    monkeypatch.setattr(ai, "_simple_rag", lambda req: ("P", ["s"]))
    generated: list[str] = []

    def fake_generate(system, prompt, used=None):
        if len(generated) == 2:
            raise RuntimeError("429 RESOURCE_EXHAUSTED")
        generated.append(prompt)
        return "answer"
    monkeypatch.setattr(chain, "generate", fake_generate)

    assert ai.prewarm_starter_answers() == {"generated": 2, "cached": 0}
    assert cache.has("Default question one?", None, V1)
    assert cache.has("Engineer question?", "engineer", V1)
    assert not cache.has("Founder question?", "founder", V1)

    generated.clear()  # quota is back; only the missing one is generated
    assert ai.prewarm_starter_answers() == {"generated": 1, "cached": 2}
    assert cache.has("Founder question?", "founder", V1)


def test_starter_prompts_file_matches_the_landing():
    """The shipped list: 6 default cards + 4 per persona, none of them filtered
    out as a live-data question (so every card can be pre-warmed)."""
    prompts = ai._starter_prompts()
    personas = [p for p, _ in prompts]
    assert personas.count(None) == 6
    assert all(personas.count(p) == 4 for p in ("recruiter", "engineer", "founder"))
    assert all(ai._cacheable(ai.ChatRequest(message=q, persona=p)) for p, q in prompts)


def test_deflections_are_never_cached(stub_ai, monkeypatch):
    req = ai.ChatRequest(message="Tell me about Jaya's React experience")
    monkeypatch.setattr(ai, "_starter_prompts", lambda: [(None, req.message)])
    ai._cache_store(req, vec(1, 0, 0, 0),
                    "That's outside what I know — feel free to reach him directly", [], "local:q")
    assert not cache.has(req.message, None, V1)
