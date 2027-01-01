"""The model chain moves to the next provider on a transient provider failure
(5xx, timeout, dropped connection) and stops on a request error (4xx other than
429), which every model would reject the same way.

Each chain entry is a fake client that either answers or raises a real SDK
exception, so nothing touches the network.
"""
import json

import httpx
import openai
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from google.genai import errors as genai_errors

from app.core.limiter import limiter
from app.core.settings import settings
from app.llm import clients
from app.routers import ai

_REQ = httpx.Request("POST", "https://provider.example/v1/chat/completions")


def _gemini_error(cls, code: int, status: str):
    return cls(code, {"error": {"code": code, "message": "provider said no", "status": status}})


def _openai_error(cls, code: int):
    return cls("provider said no", response=httpx.Response(code, request=_REQ), body=None)


class _Text:
    def __init__(self, text: str):
        self.text = text
        self.usage_metadata = None


class _FakeGemini:
    """models.generate_content[_stream] for the `gemini:*` chain entries."""
    def __init__(self, outcomes: dict, calls: list):
        self.models = self
        self._outcomes, self._calls = outcomes, calls

    def _answer(self, model: str) -> str:
        self._calls.append(f"gemini:{model}")
        outcome = self._outcomes[f"gemini:{model}"]
        if isinstance(outcome, Exception):
            raise outcome
        return outcome

    def generate_content(self, model, contents, **_):
        return _Text(self._answer(model))

    def generate_content_stream(self, model, contents, **_):
        yield _Text(self._answer(model))


class _FakeOpenAI:
    """chat.completions.create for one OpenAI-compatible provider."""
    def __init__(self, provider: str, outcomes: dict, calls: list):
        self.chat = self
        self.completions = self
        self._provider, self._outcomes, self._calls = provider, outcomes, calls

    def create(self, model, messages, stream=False, **_):
        entry = f"{self._provider}:{model}"
        self._calls.append(entry)
        outcome = self._outcomes[entry]
        if isinstance(outcome, Exception):
            raise outcome
        if not stream:
            msg = type("M", (), {"content": outcome})
            return type("R", (), {"choices": [type("C", (), {"message": msg})]})
        delta = type("D", (), {"content": outcome})
        return iter([type("S", (), {"choices": [type("C", (), {"delta": delta})], "usage": None})])


@pytest.fixture()
def chain(monkeypatch):
    """Configure the chain as gemini:g1 → groq:l1 → openrouter:o1. Returns
    (outcomes, calls): set each entry's answer or exception in `outcomes`;
    `calls` records which entries were tried, in order."""
    outcomes: dict = {"gemini:g1": "from gemini", "groq:l1": "from groq", "openrouter:o1": "from openrouter"}
    calls: list = []
    monkeypatch.setattr(settings, "gemini_model", "g1")
    monkeypatch.setattr(settings, "gemini_fallback_models", "")
    monkeypatch.setattr(settings, "groq_api_key", "k")
    monkeypatch.setattr(settings, "groq_models", "l1")
    monkeypatch.setattr(settings, "openrouter_api_key", "k")
    monkeypatch.setattr(settings, "openrouter_models", "o1")
    monkeypatch.setattr(clients, "_genai_client", _FakeGemini(outcomes, calls))
    for provider in ("groq", "openrouter"):
        monkeypatch.setitem(clients._openai_clients, provider, _FakeOpenAI(provider, outcomes, calls))
    return outcomes, calls


@pytest.fixture()
def client(monkeypatch):
    monkeypatch.setattr(limiter, "enabled", False)
    monkeypatch.setattr(ai, "_cacheable", lambda req: False)
    monkeypatch.setattr(ai, "_simple_rag", lambda req: ("PROMPT", []))

    async def no_chunks(*a, **k):
        return []
    monkeypatch.setattr(ai.rag_store, "query_batch_async", no_chunks)
    monkeypatch.setattr(ai.rag_store, "bm25_query", lambda *a, **k: [])
    for name in ("record_question", "record_stage_timings", "geo_update_sync", "record_error"):
        monkeypatch.setattr(ai.analytics, name, lambda *a, **k: None)
    monkeypatch.setattr(ai.analytics, "record", lambda *a, **k: 1)
    app = FastAPI()
    app.include_router(ai.router)
    return TestClient(app, raise_server_exceptions=False)


def _stream(client) -> dict:
    """POST /ai/chat/stream and fold its SSE events into {reply, model, error}."""
    r = client.post("/ai/chat/stream", json={"message": "What projects has he built?"})
    out = {"reply": "", "model": None, "error": None}
    for line in r.text.splitlines():
        if not line.startswith("data: "):
            continue
        event = json.loads(line[6:])
        out["reply"] += event.get("token", "")
        out["model"] = event.get("model", out["model"])
        out["error"] = event.get("error", out["error"])
    return out


TRANSIENT = {
    "gemini 500 INTERNAL": ("gemini:g1", _gemini_error(genai_errors.ServerError, 500, "INTERNAL")),
    "gemini 504 DEADLINE_EXCEEDED": ("gemini:g1", _gemini_error(genai_errors.ServerError, 504, "DEADLINE_EXCEEDED")),
    "httpx read timeout": ("gemini:g1", httpx.ReadTimeout("timed out", request=_REQ)),
    "httpx connect error": ("gemini:g1", httpx.ConnectError("connection refused", request=_REQ)),
    "openai connection error": ("groq:l1", openai.APIConnectionError(request=_REQ)),
    "openai timeout": ("groq:l1", openai.APITimeoutError(request=_REQ)),
    "openai 504": ("groq:l1", _openai_error(openai.InternalServerError, 504)),
}

REQUEST_ERRORS = {
    "gemini 400 INVALID_ARGUMENT": ("gemini:g1", _gemini_error(genai_errors.ClientError, 400, "INVALID_ARGUMENT")),
    "gemini 403 PERMISSION_DENIED": ("gemini:g1", _gemini_error(genai_errors.ClientError, 403, "PERMISSION_DENIED")),
    "openai 400": ("groq:l1", _openai_error(openai.BadRequestError, 400)),
}


_QUOTA = _gemini_error(genai_errors.ClientError, 429, "RESOURCE_EXHAUSTED")


def _fail_through_to(outcomes, failing: str, exc: Exception) -> str:
    """Entries before `failing` are out of quota, `failing` raises `exc`.
    Returns the entry after it, the one that should answer."""
    order = list(outcomes)
    i = order.index(failing)
    for entry in order[:i]:
        outcomes[entry] = _QUOTA
    outcomes[failing] = exc
    return order[i + 1]


@pytest.mark.parametrize("failing, exc", TRANSIENT.values(), ids=TRANSIENT.keys())
def test_stream_falls_through_on_transient_provider_errors(client, chain, failing, exc):
    outcomes, calls = chain
    expected = _fail_through_to(outcomes, failing, exc)
    out = _stream(client)
    assert out["error"] is None
    assert out["model"] == expected and out["reply"] == outcomes[expected]


@pytest.mark.parametrize("failing, exc", TRANSIENT.values(), ids=TRANSIENT.keys())
def test_chat_falls_through_on_transient_provider_errors(client, chain, failing, exc):
    outcomes, calls = chain
    expected = _fail_through_to(outcomes, failing, exc)
    r = client.post("/ai/chat", json={"message": "What projects has he built?"})
    assert r.status_code == 200 and r.json()["reply"] == outcomes[expected]


@pytest.mark.parametrize("failing, exc", REQUEST_ERRORS.values(), ids=REQUEST_ERRORS.keys())
def test_request_errors_stop_the_chain(client, chain, failing, exc):
    outcomes, calls = chain
    nxt = _fail_through_to(outcomes, failing, exc)
    out = _stream(client)
    assert out["error"] == "stream_error"
    assert nxt not in calls


def test_a_chain_wide_outage_is_not_reported_as_quota(client, chain):
    """When every provider times out, the visitor gets the generic error, not
    'daily quota exhausted, resets at midnight'."""
    outcomes, calls = chain
    for entry in outcomes:
        outcomes[entry] = httpx.ConnectError("network down", request=_REQ)
    out = _stream(client)
    assert calls == list(outcomes)
    assert out["error"] == "stream_error"
