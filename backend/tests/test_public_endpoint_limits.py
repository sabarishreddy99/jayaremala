"""Public write endpoints: input caps, rate limits, and the unused LLM routes
staying gone.

Anyone can POST to these routes, so an over-long field must fail validation
before it reaches the model or the /data volume, and a looping client must get
429. Retrieval, the model chain and every analytics write are stubbed.
"""
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from slowapi import _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
from slowapi.middleware import SlowAPIMiddleware

from app.core.limiter import limiter
from app.integrations import gmail
from app.llm import chain
from app.routers import ai, stats


@pytest.fixture(autouse=True)
def _fresh_limits():
    """The limiter is a process-wide singleton; start and leave it empty so
    these loops never eat another test's budget."""
    limiter.reset()
    yield
    limiter.reset()


@pytest.fixture()
def client(monkeypatch):
    monkeypatch.setattr(ai, "_cacheable", lambda req: False)
    monkeypatch.setattr(ai, "_simple_rag", lambda req: ("PROMPT", ["profile:p"]))
    monkeypatch.setattr(chain, "generate", lambda system, prompt, used=None: "An answer.")
    monkeypatch.setattr(ai.analytics, "record_feedback", lambda *a, **k: None)
    monkeypatch.setattr(ai.analytics, "record_lead_capture", lambda *a, **k: None)
    monkeypatch.setattr(gmail, "send_visitor_intro", lambda *a, **k: None)
    monkeypatch.setattr(stats.analytics, "record_site_visit", lambda *a, **k: None)

    app = FastAPI()
    app.state.limiter = limiter
    app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)
    app.add_middleware(SlowAPIMiddleware)
    app.include_router(ai.router)
    app.include_router(stats.router)
    return TestClient(app)


HUGE = "x" * 1_000_000  # a 1 MB field; nginx would let 25 of these through


def _ui_chat_body() -> dict:
    """The largest body the chat UI plausibly sends: ChatInterface keeps the
    last 10 turns, and the new question is a pasted job description."""
    history = []
    for i in range(10):
        history.append({"role": "user" if i % 2 == 0 else "assistant",
                        "content": ("q" * 300) if i % 2 == 0 else ("a" * 4_000)})
    return {"messages": history, "message": "j" * 12_000, "persona": "recruiter"}


def test_a_realistic_ui_request_is_accepted(client):
    r = client.post("/ai/chat", json=_ui_chat_body())
    assert r.status_code == 200, r.text
    assert r.json()["reply"] == "An answer."


@pytest.mark.parametrize("path, body", [
    ("/ai/chat", {"message": HUGE}),
    ("/ai/chat", {"message": "hi", "messages": [{"role": "user", "content": HUGE}]}),
    ("/ai/chat", {"message": "hi", "messages": [{"role": "user", "content": "hi"}] * 1_000}),
    ("/ai/chat", {"message": "hi", "persona": HUGE}),
    ("/ai/followups", {"message": HUGE, "response": "r"}),
    ("/ai/followups", {"message": "m", "response": HUGE}),
    ("/ai/feedback", {"message_hash": HUGE, "rating": 1}),
    ("/ai/lead-capture", {"recruiter_name": "n", "recruiter_email": "e@x.co",
                          "company": "c", "note": HUGE}),
    ("/stats/visit", {"page": HUGE}),
])
def test_over_long_input_is_rejected(client, path, body):
    assert client.post(path, json=body).status_code == 422


@pytest.mark.parametrize("path", ["/ai/summarize", "/ai/draft", "/ai/rewrite"])
def test_unused_llm_routes_are_gone(client, path):
    r = client.post(path, json={"text": "t", "prompt": "p", "instruction": "i"})
    assert r.status_code in (404, 405)


@pytest.mark.parametrize("path, body, per_minute", [
    ("/ai/chat", {"message": "What does Jaya build?"}, 10),
    ("/ai/followups", {"message": "m", "response": "r"}, 20),
    ("/ai/feedback", {"message_hash": "0123456789abcdef", "rating": 1}, 30),
    ("/stats/visit", {"page": "/blog/"}, 60),
])
def test_looping_client_gets_429(client, path, body, per_minute):
    ip = {"X-Real-IP": "203.0.113.7"}
    for _ in range(per_minute):
        assert client.post(path, json=body, headers=ip).status_code < 400
    assert client.post(path, json=body, headers=ip).status_code == 429
    # Another visitor keeps their own budget.
    assert client.post(path, json=body, headers={"X-Real-IP": "203.0.113.8"}).status_code < 400
