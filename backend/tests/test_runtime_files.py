"""The committed knowledge files (backend/data/knowledge/) are read-only at
runtime. What the backend writes itself (blog, lab and quotes regenerated from
content.db, the Drive resume, the inbox digest) lands outside the source tree,
and ingest and the MCP tools still read it back.

The content DB is a temp file, the Google calls are stubbed, and the vector
store is a fake that records what ingest upserts, so nothing loads the
embedding model or touches the network.
"""
from datetime import datetime, timezone
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.agent.tools import TOOLS_BY_NAME
from app.core.settings import settings
from app.db import content as content_db
from app.integrations import drive, gmail
from app.rag import ingest
from app.routers import admin
from app.routers import content as content_router

KNOWLEDGE = Path(__file__).resolve().parents[1] / "data" / "knowledge"
AUTH = {"Authorization": "Bearer sekret"}


def _committed() -> dict[str, bytes]:
    return {p.name: p.read_bytes() for p in KNOWLEDGE.iterdir() if p.is_file()}


class _FakeCollection:
    def __init__(self):
        self.ids: set[str] = set()

    def get(self, ids=None, include=None):
        return {"ids": sorted(self.ids if ids is None else self.ids & set(ids))}

    def delete(self, ids):
        self.ids -= set(ids)

    def upsert(self, ids, documents, metadatas):
        self.ids |= set(ids)

    def count(self):
        return len(self.ids)


@pytest.fixture()
def index(tmp_path, monkeypatch):
    collection = _FakeCollection()
    monkeypatch.setattr(settings, "chroma_db_path", str(tmp_path / "chroma"))
    monkeypatch.setattr(ingest, "get_collection", lambda: collection)
    monkeypatch.setattr(ingest, "reset_collection", lambda: None)
    monkeypatch.setattr(ingest, "build_bm25_index", lambda docs: None)
    monkeypatch.setattr(ingest, "clear_query_cache", lambda: None)
    monkeypatch.setattr(ingest, "_INGEST_BATCH_SIZE", 10_000)
    monkeypatch.setattr(ingest, "_KB_VERSION", None)
    monkeypatch.setattr(ingest, "LAST_INGEST", dict(ingest.LAST_INGEST))
    return collection


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "admin_token", "sekret", raising=False)
    monkeypatch.setattr(settings, "content_db_path", str(tmp_path / "content.db"))
    # Each route's own background ingest is skipped; the test runs one itself.
    monkeypatch.setattr(content_router, "run_ingest", lambda **k: {})

    async def no_ingest(force):
        return None
    monkeypatch.setattr(admin, "_run_ingest_background", no_ingest)

    monkeypatch.setattr(gmail, "fetch_recruiter_signals", lambda: [{"sender": "r", "subject": "s", "snippet": "x"}])
    monkeypatch.setattr(gmail, "summarize_signals", lambda signals: {
        "summary_text": "Three teams asked about RAG roles.", "companies": [], "role_types": [],
        "updated_at": datetime.now(timezone.utc).isoformat(),
    })
    monkeypatch.setattr(drive, "get_resume_metadata", lambda: {
        "id": "f1", "name": "resume.pdf", "modified_time": "2026-12-01T00:00:00Z",
        "web_view_link": "https://drive.example/resume",
    })
    monkeypatch.setattr(drive, "extract_resume_text", lambda file_id: "Jaya builds RAG systems.")

    content_db.init_db()
    app = FastAPI()
    app.include_router(admin.router)
    app.include_router(content_router.router)
    return TestClient(app)


def test_runtime_writes_leave_the_committed_knowledge_files_untouched(client, index):
    before = _committed()

    post = {"slug": "a-live-post", "title": "A live post", "content": "Written in the admin."}
    assert client.post("/content/blog", json=post, headers=AUTH).status_code == 201
    assert client.post("/admin/gmail/digest", headers=AUTH).status_code == 200
    assert client.post("/admin/drive/sync-resume", headers=AUTH).json()["ok"]
    ingest.run_ingest(trigger="test")

    assert _committed() == before
    assert {"blog_a-live-post", "profile_signals", "profile_resume"} <= index.ids
    assert "a-live-post" in [p["slug"] for p in TOOLS_BY_NAME["get_blog"].run()]
