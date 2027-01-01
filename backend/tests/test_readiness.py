"""/ready is the blue-green deploy gate. It must answer 503 while the startup
ingest is still building the index, BM25 and the graph, after that ingest has
failed, and while any database or the Chroma collection cannot open. /health
stays a cheap liveness check that answers 200 throughout.

These run the real lifespan and its startup thread. Only the slow or external
collaborators are replaced: the embedding ingest, the ONNX warmup, the LLM
pre-warm and the Chroma collection.
"""
from __future__ import annotations

import threading
import time

import pytest
from fastapi.testclient import TestClient

from app import main
from app.db import analytics, blog_stats, content
from app.rag import store


class _Collection:
    def count(self) -> int:
        return 0


@pytest.fixture(autouse=True)
def _startup(tmp_path, monkeypatch):
    monkeypatch.setattr(analytics, "_db_path", lambda: tmp_path / "analytics.db")
    monkeypatch.setattr(blog_stats, "_db_path", lambda: tmp_path / "analytics.db")
    monkeypatch.setattr(content, "_db_path", lambda: tmp_path / "content.db")
    monkeypatch.setattr(store, "get_collection", lambda: _Collection())
    monkeypatch.setattr(main, "rag_warmup", lambda: None)
    monkeypatch.setattr(main.settings, "answer_cache_prewarm", False)
    monkeypatch.setattr(main, "_startup_ingest", "pending")  # a fresh process


def _wait_for_ingest(client: TestClient):
    deadline = time.monotonic() + 5
    while time.monotonic() < deadline:
        res = client.get("/ready")
        if res.json().get("ingest") != "pending":
            return res
        time.sleep(0.02)
    raise AssertionError("the startup ingest never finished")


def test_ready_is_503_until_the_startup_ingest_finishes(monkeypatch):
    release = threading.Event()

    def slow_ingest(**_):
        release.wait(5)
        return {}

    monkeypatch.setattr(main, "run_ingest", slow_ingest)
    with TestClient(main.app) as client:
        during = client.get("/ready")
        assert during.status_code == 503
        assert during.json()["ingest"] == "pending"
        assert client.get("/health").status_code == 200

        release.set()
        after = _wait_for_ingest(client)
        assert after.status_code == 200
        assert after.json()["status"] == "ok"


def test_ready_stays_503_when_the_startup_ingest_fails(monkeypatch):
    def broken_ingest(**_):
        raise RuntimeError("chroma is corrupt")

    monkeypatch.setattr(main, "run_ingest", broken_ingest)
    with TestClient(main.app) as client:
        res = _wait_for_ingest(client)
        assert res.status_code == 503
        assert res.json()["ingest"] == "failed"
        assert client.get("/health").status_code == 200


def test_ready_is_503_when_a_database_cannot_open(tmp_path, monkeypatch):
    monkeypatch.setattr(main, "run_ingest", lambda **_: {})
    unopenable = tmp_path / "content.db"
    unopenable.mkdir()  # sqlite cannot open a directory
    with TestClient(main.app) as client:
        res = _wait_for_ingest(client)
        assert res.status_code == 503
        assert res.json()["content_db"] == "degraded"
        assert client.get("/health").status_code == 200
