"""What Avocado's model actually sees: every retrieved document type reaches the
prompt, and a stale inbox digest never passes as this week's market signals.

Retrieval returns hand-picked chunks from the real knowledge files, and the LLM
is a fake client that records the prompt, so nothing loads a model or touches
the network.
"""
import re
from datetime import datetime, timedelta, timezone

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.core import knowledge_files
from app.core.limiter import limiter
from app.core.settings import settings
from app.llm import clients
from app.rag import ingest
from app.rag.doc_types import DocType
from app.routers import ai


class _Chunk:
    def __init__(self, text: str):
        self.text = text
        self.usage_metadata = None


class _FakeModels:
    def __init__(self, prompts: list[str]):
        self.prompts = prompts

    def generate_content(self, model, contents, **_):
        self.prompts.append(contents)
        return _Chunk("An answer.")

    def generate_content_stream(self, model, contents, **_):
        self.prompts.append(contents)
        yield _Chunk("An answer.")


class _FakeGemini:
    def __init__(self, prompts: list[str]):
        self.models = _FakeModels(prompts)


@pytest.fixture()
def prompts(monkeypatch) -> list[str]:
    """Every prompt sent to the model, in order. The chain is one Gemini model."""
    sent: list[str] = []
    monkeypatch.setattr(clients, "_genai_client", _FakeGemini(sent))
    monkeypatch.setattr(settings, "gemini_model", "g1")
    monkeypatch.setattr(settings, "gemini_fallback_models", "")
    monkeypatch.setattr(settings, "groq_api_key", "")
    monkeypatch.setattr(settings, "openrouter_api_key", "")
    return sent


@pytest.fixture()
def client(monkeypatch):
    monkeypatch.setattr(limiter, "enabled", False)
    monkeypatch.setattr(ai, "_cacheable", lambda req: False)
    for name in ("record_question", "record_stage_timings", "geo_update_sync", "record_error"):
        monkeypatch.setattr(ai.analytics, name, lambda *a, **k: None)
    monkeypatch.setattr(ai.analytics, "record", lambda *a, **k: 1)
    app = FastAPI()
    app.include_router(ai.router)
    return TestClient(app)


def _retrieve(monkeypatch, chunks: list[dict]) -> None:
    """Dense retrieval returns exactly `chunks`; BM25 finds nothing."""
    async def dense_async(*a, **k):
        return list(chunks)
    monkeypatch.setattr(ai.rag_store, "query_batch", lambda *a, **k: list(chunks))
    monkeypatch.setattr(ai.rag_store, "query_batch_async", dense_async)
    monkeypatch.setattr(ai.rag_store, "bm25_query", lambda *a, **k: [])


# ── B2: every document type ingest produces reaches the model ───────────────

def test_every_ingested_document_type_reaches_the_prompt(client, prompts, monkeypatch):
    """For each type in the real knowledge base, a retrieved chunk of that type
    must appear in the prompt. A type the context builder does not know (a new
    knowledge file) must not be dropped either."""
    first_of_type: dict[str, tuple[str, str]] = {}
    for doc_id, text, doc_type in ingest._build_documents():
        first_of_type.setdefault(doc_type, (doc_id, text))
    first_of_type["a_type_added_later"] = ("a_type_added_later_0", "A brand-new kind of document.")

    dropped = []
    for doc_type, (doc_id, text) in sorted(first_of_type.items()):
        _retrieve(monkeypatch, [{"id": doc_id, "text": text, "type": doc_type, "score": 0.9}])
        prompts.clear()
        r = client.post("/ai/chat", json={"message": "Tell me something"})
        assert r.status_code == 200
        assert r.json()["sources"] == [f"{doc_type}:{doc_id}"]
        if text not in prompts[-1]:
            dropped.append(doc_type)
    assert not dropped, f"retrieved but never shown to the model: {dropped}"


def test_every_ingested_document_type_is_registered(client, prompts, monkeypatch):
    """Each type ingest produces has a row in rag/doc_types.py, and its chunks
    reach the model under that row's label, sections in registry order. A new
    knowledge file is ingested under its file stem, so it fails here until it
    is registered with the heading Avocado should see."""
    first_of_type: dict[str, dict] = {}
    for doc_id, text, doc_type in ingest._build_documents():
        first_of_type.setdefault(doc_type, {"id": doc_id, "text": text, "type": doc_type, "score": 0.9})
    unregistered = sorted(set(first_of_type) - set(DocType))
    assert not unregistered, f"add these to DocType in rag/doc_types.py: {unregistered}"

    for doc_type, chunk in first_of_type.items():
        _retrieve(monkeypatch, [chunk])
        client.post("/ai/chat", json={"message": "Tell me something"})
        assert f"[{DocType(doc_type).label}]\n• {chunk['text']}" in prompts[-1]

    # /ai/chat keeps four chunks; hand them over last-registered first.
    last_four = [t for t in DocType if t in first_of_type][-4:]
    _retrieve(monkeypatch, [first_of_type[t] for t in reversed(last_four)])
    client.post("/ai/chat", json={"message": "Tell me something"})
    shown = re.findall(r"^\[(.+)\]$", prompts[-1], re.M)
    assert shown == [t.label for t in last_four]


# ── B4: the inbox digest is judged by its own date, not the file mtime ─────

def _write_signals(days_old: float) -> None:
    """Write the digest the way the admin does. The file is brand new, the way
    a deploy or a restore leaves it, so only the digest's own date tells its age."""
    updated = datetime.now(timezone.utc) - timedelta(days=days_old)
    knowledge_files.write_json("inbox_signals.json", {
        "companies": ["Acme"],
        "role_types": ["Software Engineer"],
        "summary_text": "SIGNALS-SUMMARY",
        "updated_at": updated.isoformat(),
    })


@pytest.mark.parametrize("days_old, fresh", [(30, False), (1, True)])
def test_inbox_signals_are_ingested_only_while_the_digest_is_a_week_old(days_old, fresh):
    _write_signals(days_old)
    docs = {d[0]: d[1] for d in ingest._build_documents()}
    assert ("profile_signals" in docs) is fresh
    if fresh:
        assert "SIGNALS-SUMMARY" in docs["profile_signals"]


@pytest.mark.parametrize("days_old, fresh", [(30, False), (1, True)])
def test_recruiter_chat_gets_market_signals_only_from_a_fresh_digest(
    client, prompts, monkeypatch, days_old, fresh,
):
    _write_signals(days_old)
    _retrieve(monkeypatch, [])
    r = client.post("/ai/chat/stream", json={"message": "What roles suit him?", "persona": "recruiter"})
    assert r.status_code == 200 and '"done": true' in r.text
    assert ("SIGNALS-SUMMARY" in prompts[-1]) is fresh


def test_a_resume_question_gets_the_synced_resume_link(client, prompts, monkeypatch):
    knowledge_files.write_json("drive_resume.json", {
        "modified_time": "2026-12-01T09:00:00Z", "web_view_link": "https://drive.example/resume", "text": "CV",
    })
    _retrieve(monkeypatch, [])
    r = client.post("/ai/chat/stream", json={"message": "Can I see his latest resume?"})
    assert r.status_code == 200 and '"done": true' in r.text
    assert "Jaya's latest resume (updated 2026-12-01): https://drive.example/resume" in prompts[-1]
