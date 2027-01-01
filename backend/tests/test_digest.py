"""The weekly digest email: visitor questions, the LLM's commentary and blog slugs
are text in the owner's inbox, never markup, and the numbers match the dashboard."""
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.core.settings import settings
from app.db import analytics, blog_stats
from app.integrations.digest import build_digest_html
from app.llm import chain
from app.routers import admin, stats


def test_digest_escapes_visitor_questions_and_llm_commentary(monkeypatch):
    monkeypatch.setattr(chain, "generate", lambda system, prompt: '<a href="https://evil.example">Nice week</a>')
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


def test_digest_escapes_the_top_blog_slug(monkeypatch):
    monkeypatch.setattr(chain, "generate", lambda system, prompt: "")
    stats = {"blog": {"posts": [{"slug": "<img src=x onerror=alert(1)>", "views": 3}]}}

    html = build_digest_html(stats)

    assert "<img" not in html
    assert "&lt;img src=x onerror=alert(1)&gt; (3 views)" in html


def test_digest_preview_reports_the_dashboard_numbers(monkeypatch, tmp_path):
    monkeypatch.setattr(settings, "admin_token", "sekret", raising=False)
    monkeypatch.setattr(settings, "analytics_db_path", str(tmp_path / "analytics.db"), raising=False)
    monkeypatch.setattr(chain, "generate", lambda system, prompt: "")
    analytics.init_db()
    blog_stats.init_db()
    analytics.record_question("What does he build?")
    app = FastAPI()
    app.include_router(admin.router)
    app.include_router(stats.router)
    client = TestClient(app)
    auth = {"Authorization": "Bearer sekret"}

    dashboard = client.get("/stats/admin", headers=auth).json()
    html = client.get("/admin/digest/preview", headers=auth).json()["html"]

    assert dashboard["top_questions"]["week"][0] == {"text": "What does he build?", "count": 1}
    assert "What does he build? <span style='color:#999'>(1×)</span>" in html
