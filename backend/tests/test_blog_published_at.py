"""The blog's sort key at deploy time.

`publishedAt` is the immutable sort key and `date` is an editable display date.
The deploy-time sync from blog.json must take `publishedAt` from the file and
never rebuild it from `date`, or editing a display date reorders the blog.
"""
from __future__ import annotations

import json

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.core import knowledge_files
from app.db import content as content_db
from app.routers import content as content_router


@pytest.fixture
def store(tmp_path, monkeypatch):
    monkeypatch.setattr(content_db, "_db_path", lambda: tmp_path / "content.db")
    monkeypatch.setattr(knowledge_files, "KNOWLEDGE_DIR", tmp_path)
    for name in ("blog", "lab", "quotes"):
        (tmp_path / f"{name}.json").write_text("[]")
    content_db.init_db()
    return tmp_path


@pytest.fixture
def client(store):
    app = FastAPI()
    app.include_router(content_router.router)
    return TestClient(app)


def _deploy(store, *posts):
    """Ship a blog.json the way the repo does, then run the deploy-time sync."""
    (store / "blog.json").write_text(json.dumps(list(posts)))
    (store / "mdx-index.json").write_text(json.dumps({"blog": [p["slug"] for p in posts], "lab": []}))
    content_db.sync_blog_json_to_db()


def _post(slug, date, published_at=None):
    post = {"slug": slug, "title": slug, "date": date, "description": "", "tags": [], "content": "body"}
    if published_at:
        post["publishedAt"] = published_at
    return post


def _listed(client):
    return [(p["slug"], p["published_at"]) for p in client.get("/content/blog").json()]


def test_posts_sort_by_published_at_not_by_display_date(store, client):
    _deploy(store, _post("welcome", "2026-06-01", "2025-10-23"), _post("thanks", "2026-05-26", "2026-05-26"))

    assert _listed(client) == [("thanks", "2026-05-26"), ("welcome", "2025-10-23")]


def test_a_published_at_in_the_file_corrects_one_rebuilt_from_the_date(store, client):
    _deploy(store, _post("welcome", "2026-06-01"))  # an older blog.json without publishedAt
    _deploy(store, _post("welcome", "2026-06-01", "2025-10-23"))

    assert _listed(client) == [("welcome", "2025-10-23")]


def test_editing_the_display_date_keeps_the_sort_key(store, client):
    _deploy(store, _post("legacy", "2026-01-01"))  # frontmatter with no publishedAt
    _deploy(store, _post("legacy", "2026-09-09"))

    assert _listed(client) == [("legacy", "2026-01-01")]
