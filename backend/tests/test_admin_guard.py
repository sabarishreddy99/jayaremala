"""Every admin-only route answers a credential the same way: 401 for a missing or
wrong one, 403 when admin auth is not configured at all, 200 for a valid one."""
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.core.settings import settings
from app.db import analytics, blog_stats
from app.db import gradevitian as gv
from app.routers import admin, gradevitian, stats

ROUTES = ["/admin/reingest/status", "/gv/admin/metrics", "/stats/admin"]


@pytest.fixture()
def client(monkeypatch, tmp_path):
    monkeypatch.setattr(settings, "admin_token", "sekret", raising=False)
    monkeypatch.setattr(settings, "admin_emails", "", raising=False)
    monkeypatch.setattr(settings, "analytics_db_path", str(tmp_path / "analytics.db"), raising=False)
    gv.init_db()
    analytics.init_db()
    blog_stats.init_db()
    app = FastAPI()
    for module in (admin, gradevitian, stats):
        app.include_router(module.router)
    return TestClient(app)


@pytest.mark.parametrize("path", ROUTES)
@pytest.mark.parametrize("headers", [{}, {"Authorization": "Bearer wrong"}])
def test_missing_or_wrong_credential_is_401(client, path, headers):
    assert client.get(path, headers=headers).status_code == 401


@pytest.mark.parametrize("path", ROUTES)
def test_valid_credential_is_accepted(client, path):
    assert client.get(path, headers={"Authorization": "Bearer sekret"}).status_code == 200


@pytest.mark.parametrize("path", ROUTES)
def test_unconfigured_admin_is_403(client, monkeypatch, path):
    monkeypatch.setattr(settings, "admin_token", "", raising=False)
    assert client.get(path, headers={"Authorization": "Bearer sekret"}).status_code == 403
