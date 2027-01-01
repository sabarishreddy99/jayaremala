"""The Google connect flow (/admin/google-auth/init → /callback) accepts a code only
from a flow the admin's own /init started, and only for an allow-listed account.

Google is faked at the network edge (urllib), so each test can see whether the
code ever reached Google's token endpoint and whether a token was saved.
"""
from __future__ import annotations

import io
import json
import time
import urllib.parse
import urllib.request
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.core import admin_auth
from app.core.settings import settings
from app.routers import admin as admin_router

ADMIN = "owner@example.com"
SECRET = "admin-test-secret"
TOKEN_URL = "https://oauth2.googleapis.com/token"
PROFILE_URL = "https://gmail.googleapis.com/gmail/v1/users/me/profile"


class FakeGoogle:
    """Google's token endpoint plus the Gmail profile of whoever consented."""

    def __init__(self):
        self.codes: list[str] = []
        self.email = ADMIN

    def urlopen(self, req, *args, **kwargs):
        if req.full_url == TOKEN_URL:
            self.codes.append(urllib.parse.parse_qs(req.data.decode())["code"][0])
            body = {"access_token": "access", "refresh_token": "refresh"}
        elif req.full_url == PROFILE_URL:
            body = {"emailAddress": self.email}
        else:
            raise AssertionError(f"unexpected request to {req.full_url}")
        return io.BytesIO(json.dumps(body).encode())


@pytest.fixture()
def google(monkeypatch, tmp_path):
    for key, value in {
        "admin_emails": ADMIN,
        "admin_token": "static-admin-token",
        "admin_jwt_secret": SECRET,
        "google_oauth_client_id": "client.apps.googleusercontent.com",
        "google_oauth_client_secret": "client-secret",
        "google_oauth_token_path": str(tmp_path / "google_oauth_token.json"),
        "frontend_origin": "https://jayaremala.com",
    }.items():
        monkeypatch.setattr(settings, key, value, raising=False)
    fake = FakeGoogle()
    monkeypatch.setattr(urllib.request, "urlopen", fake.urlopen)
    return fake


@pytest.fixture()
def client(google):
    app = FastAPI()
    app.include_router(admin_router.router)
    # The static credential, so a test can change the signing secret without
    # logging the caller out.
    return TestClient(app, headers={"Authorization": "Bearer static-admin-token"})


def _state_from_init(client) -> str:
    r = client.get("/admin/google-auth/init")
    assert r.status_code == 200
    query = urllib.parse.parse_qs(urllib.parse.urlparse(r.json()["auth_url"]).query)
    return query["state"][0]


def _callback(client, **extra):
    body = {"code": "a-code", "redirect_uri": "https://jayaremala.com/admin/google-callback"}
    return client.post("/admin/google-auth/callback", json={**body, **extra})


def _saved() -> bool:
    return Path(settings.google_oauth_token_path).exists()


def test_callback_without_state_never_reaches_google(client, google):
    assert 400 <= _callback(client).status_code < 500
    assert google.codes == []
    assert not _saved()


def test_forged_state_never_reaches_google(client, google, monkeypatch):
    monkeypatch.setattr(settings, "admin_jwt_secret", "an-attackers-guess")
    forged = _state_from_init(client)
    monkeypatch.setattr(settings, "admin_jwt_secret", SECRET)

    for state in ("", "forged", forged):
        assert 400 <= _callback(client, state=state).status_code < 500
    assert google.codes == []
    assert not _saved()


def test_expired_state_never_reaches_google(client, google, monkeypatch):
    state = _state_from_init(client)
    eleven_minutes_later = time.time() + 11 * 60
    monkeypatch.setattr(time, "time", lambda: eleven_minutes_later)

    assert 400 <= _callback(client, state=state).status_code < 500
    assert google.codes == []


def test_an_admin_session_token_is_not_a_state(client, google):
    session = admin_auth.create_admin_token(ADMIN)
    assert 400 <= _callback(client, state=session).status_code < 500
    assert google.codes == []


def test_state_from_init_reaches_google_and_saves_the_token(client, google):
    r = _callback(client, state=_state_from_init(client), code="owner-code")
    assert r.status_code == 200
    assert google.codes == ["owner-code"]
    assert _saved()


def test_a_google_account_off_the_allow_list_is_not_saved(client, google):
    google.email = "attacker@evil.example"
    r = _callback(client, state=_state_from_init(client))
    assert r.status_code == 400
    assert not _saved()
