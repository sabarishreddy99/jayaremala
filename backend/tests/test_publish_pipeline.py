"""The admin publish pipeline and the safety rails around it: drafts stay
private, a deleted quote stays deleted, analytics only count real posts, rate
limits key on an IP the visitor cannot forge, and knowledge files and the
lexical index are never seen half-written.
"""
from __future__ import annotations

import json
import threading
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from starlette.requests import Request

from app.core import admin_auth, knowledge_files
from app.core.limiter import client_ip
from app.core.settings import settings
from app.db import content as content_db
from app.rag import store
from app.routers import blog as blog_router
from app.routers import content as content_router


@pytest.fixture
def db(tmp_path, monkeypatch):
    monkeypatch.setattr(content_db, "_db_path", lambda: tmp_path / "content.db")
    monkeypatch.setattr(knowledge_files, "KNOWLEDGE_DIR", tmp_path)
    for name in ("blog", "lab", "quotes"):
        (tmp_path / f"{name}.json").write_text("[]")
    content_db.init_db()
    return tmp_path


def _post(slug: str, published: bool) -> dict:
    return {"slug": slug, "title": slug.title(), "date": "2026-01-01", "published_at": "2026-01-01",
            "description": "", "tags": [], "content": "body", "published": published}


# ── drafts ────────────────────────────────────────────────────────────────────

@pytest.fixture
def content_client(db, monkeypatch):
    monkeypatch.setattr(admin_auth, "is_valid_admin_credential", lambda t: t == "admin")
    app = FastAPI()
    app.include_router(content_router.router)
    return TestClient(app)


def test_a_draft_is_invisible_to_the_public(content_client):
    content_db.create_blog_post(_post("secret-draft", published=False))
    content_db.create_blog_post(_post("public-post", published=True))

    assert content_client.get("/content/blog/secret-draft").status_code == 404
    assert content_client.get("/content/blog/public-post").status_code == 200
    assert [p["slug"] for p in content_client.get("/content/blog").json()] == ["public-post"]


def test_an_admin_can_still_open_a_draft(content_client):
    content_db.create_blog_post(_post("secret-draft", published=False))
    res = content_client.get("/content/blog/secret-draft", headers={"Authorization": "Bearer admin"})
    assert res.status_code == 200 and res.json()["published"] is False
    wrong = content_client.get("/content/blog/secret-draft", headers={"Authorization": "Bearer nope"})
    assert wrong.status_code == 404


# ── quotes ────────────────────────────────────────────────────────────────────

def _quote(qid: str) -> dict:
    return {"quote_id": qid, "text": "Do hard things.", "author": "Jaya", "category": "Mindset"}


def test_a_deleted_quote_is_not_resurrected_by_a_stale_quotes_file(db):
    content_db.create_quote(_quote("q-1"))
    content_db.delete_quote("q-1")
    # The repo copy still lists it (the GitHub push after the delete never ran).
    (db / "quotes.json").write_text(json.dumps([{"id": "q-1", "text": "Do hard things.", "author": "Jaya"}]))

    content_db.sync_quotes_json_to_db()

    assert content_db.get_quote("q-1") is None


def test_recreating_a_deleted_quote_clears_its_tombstone(db):
    content_db.create_quote(_quote("q-1"))
    content_db.delete_quote("q-1")
    content_db.create_quote(_quote("q-1"))
    content_db.delete_quote("q-1")
    content_db.create_quote(_quote("q-1"))
    (db / "quotes.json").write_text(json.dumps([{"id": "q-2", "text": "New.", "author": "Jaya"}]))

    content_db.sync_quotes_json_to_db()

    assert content_db.get_quote("q-1") is not None
    assert content_db.get_quote("q-2") is not None  # a genuinely new file entry still syncs


# ── knowledge files ───────────────────────────────────────────────────────────

def test_regenerated_json_is_complete_and_leaves_no_temp_files(db):
    content_db.create_blog_post(_post("one", published=True))
    content_db.create_blog_post(_post("draft", published=False))

    content_db.regenerate_blog_json()

    runtime = Path(settings.runtime_data_dir)
    assert [p["slug"] for p in json.loads((runtime / "blog.json").read_text())] == ["one"]
    assert not list(runtime.glob(".*.tmp"))


# ── analytics ─────────────────────────────────────────────────────────────────

@pytest.fixture
def blog_client(db, monkeypatch):
    recorded: list[str] = []
    monkeypatch.setattr(blog_router.blog_stats, "record_view", lambda slug, ip: recorded.append(slug) or {"views": 1})
    monkeypatch.setattr(blog_router.blog_stats, "record_clap", lambda slug, ip, n: recorded.append(slug) or {"claps": n})
    app = FastAPI()
    app.include_router(blog_router.router)
    c = TestClient(app)
    c.recorded = recorded  # type: ignore[attr-defined]
    return c


def test_views_and_claps_only_count_published_posts(blog_client):
    content_db.create_blog_post(_post("real", published=True))
    content_db.create_blog_post(_post("draft", published=False))

    assert blog_client.post("/blog/real/view").status_code == 200
    assert blog_client.post("/blog/made-up/view").status_code == 404
    assert blog_client.post("/blog/draft/clap", json={"count": 3}).status_code == 404
    assert blog_client.recorded == ["real"]


# ── client IP ─────────────────────────────────────────────────────────────────

def _request(headers: dict[str, str]) -> Request:
    raw = [(k.lower().encode(), v.encode()) for k, v in headers.items()]
    return Request({"type": "http", "headers": raw, "client": ("172.17.0.1", 5000)})


def test_a_forged_forwarded_for_cannot_pick_the_rate_limit_key():
    # nginx appends the real address; the client controls everything before it.
    forged = _request({"X-Forwarded-For": "1.2.3.4, 203.0.113.9"})
    assert client_ip(forged) == "203.0.113.9"
    # X-Real-IP is set (overwritten) by nginx, so it wins outright.
    assert client_ip(_request({"X-Real-IP": "203.0.113.9", "X-Forwarded-For": "1.2.3.4"})) == "203.0.113.9"
    assert client_ip(_request({})) == "172.17.0.1"


# ── BM25 ──────────────────────────────────────────────────────────────────────

def test_bm25_queries_never_mix_two_index_generations():
    small = [("a", "alpha retrieval", "t")]
    large = [(f"d{i}", f"retrieval doc {i}", "t") for i in range(300)]
    store.build_bm25_index(small)
    errors: list[Exception] = []
    stop = threading.Event()

    def query_loop():
        while not stop.is_set():
            try:
                for hit in store.bm25_query("retrieval", n_results=50):
                    assert hit["id"] in {"a"} | {d[0] for d in large}
            except Exception as exc:  # IndexError when ids and index disagree
                errors.append(exc)
                return

    t = threading.Thread(target=query_loop)
    t.start()
    for _ in range(30):
        store.build_bm25_index(large)
        store.build_bm25_index(small)
    stop.set()
    t.join()
    assert not errors
