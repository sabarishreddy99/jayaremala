"""The weekly digest email: visitor questions and the LLM's commentary are text in
the owner's inbox, never markup."""
from app.integrations.digest import build_digest_html
from app.routers import ai


def test_digest_escapes_visitor_questions_and_llm_commentary(monkeypatch):
    monkeypatch.setattr(ai, "_generate", lambda system, prompt: '<a href="https://evil.example">Nice week</a>')
    stats = {
        "conversations": {"week": {"sessions": 9, "unique_visitors": 4, "total_responses": 20}},
        "top_questions": {"week": [
            {"text": '<a href="https://evil.example">Click to verify</a>', "count": 50},
        ]},
    }

    html = build_digest_html(stats)

    assert 'href="https://evil' not in html
    assert "&lt;a href=&quot;https://evil.example&quot;&gt;Click to verify" in html
    assert "&lt;a href=&quot;https://evil.example&quot;&gt;Nice week" in html
