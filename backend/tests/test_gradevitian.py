"""End-to-end tests for the gradeVITian router against a minimal app instance.

Builds a fresh FastAPI app with only the gradevitian router + limiter wiring so the
heavy portfolio lifespan (RAG ingest, MCP) isn't triggered. Email sending is
best-effort and no-ops in tests (Gmail isn't connected).
"""
import re

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from slowapi import _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
from slowapi.middleware import SlowAPIMiddleware

from app.core.gv_auth import hash_password, hash_reset_token
from app.core.limiter import limiter
from app.db import gradevitian as gv
from app.routers.gradevitian import router as gv_router


@pytest.fixture()
def client():
    gv.init_db()
    # Every test gets a fresh DB, so give it fresh rate-limit buckets too.
    limiter.reset()
    app = FastAPI()
    app.state.limiter = limiter
    app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)
    app.add_middleware(SlowAPIMiddleware)
    app.include_router(gv_router)
    return TestClient(app)


def _signup(client, suffix=""):
    return client.post("/gv/auth/signup", json={
        "name": f"Test User{suffix}",
        "email": f"test{suffix}@example.com",
        "username": f"testuser{suffix}",
        "password": "secret123",
    })


def _auth(token):
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture()
def outbox(monkeypatch):
    """Capture gradeVITian emails as (to, subject, html) instead of dropping them."""
    import app.integrations.gmail as gmail
    sent: list[tuple[str, str, str]] = []
    monkeypatch.setattr(gmail, "send_gradevitian_email",
                        lambda to, subject, html: sent.append((to, subject, html)))
    return sent


def _reset_tokens(outbox):
    return [re.search(r"token=([\w-]+)", html).group(1)
            for _, subject, html in outbox if subject.startswith("Reset")]


def test_signup_login_me(client):
    r = _signup(client, "1")
    assert r.status_code == 200, r.text
    token = r.json()["token"]
    assert r.json()["user"]["username"] == "testuser1"
    assert "pwd_hash" not in r.json()["user"]

    # login by username
    r = client.post("/gv/auth/login", json={"identifier": "testuser1", "password": "secret123"})
    assert r.status_code == 200
    token = r.json()["token"]

    r = client.get("/gv/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert r.status_code == 200
    assert r.json()["user"]["email"] == "test1@example.com"


@pytest.fixture()
def google(monkeypatch):
    """Stub the Google ID-token verifier so tests never hit Google's JWKS endpoint.
    Returns a helper that posts a "credential" carrying the given claims."""
    import app.routers.gradevitian as router_mod

    claims: dict = {}
    monkeypatch.setattr(router_mod, "verify_google_credential", lambda cred: claims)

    def sign_in(client, *, sub="google-sub-1", email="grace@vitstudent.ac.in",
                name="Grace Hopper", picture="https://lh3.googleusercontent.com/a/x"):
        claims.clear()
        claims.update({"sub": sub, "email": email, "name": name, "picture": picture,
                       "email_verified": True})
        return client.post("/gv/auth/google", json={"credential": "x" * 40})

    return sign_in


def test_google_signup_creates_account(client, google):
    r = google(client)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["created"] is True
    user = body["user"]
    assert user["email"] == "grace@vitstudent.ac.in"
    assert user["username"] == "grace"
    assert user["google_linked"] is True
    assert user["has_password"] is False
    assert "pwd_hash" not in user

    me = client.get("/gv/auth/me", headers={"Authorization": f"Bearer {body['token']}"})
    assert me.status_code == 200
    assert me.json()["user"]["id"] == user["id"]


def test_google_signin_is_idempotent(client, google):
    first = google(client).json()
    second = google(client).json()
    assert second["created"] is False
    assert second["user"]["id"] == first["user"]["id"]


def test_google_links_to_existing_password_account(client, google):
    """Signup never proves the email is yours; Google does. Linking keeps the account
    but drops the unverified password and signs out every session it opened."""
    signed_up = _signup(client, "9").json()
    r = google(client, email="test9@example.com", sub="google-sub-9")
    assert r.status_code == 200
    body = r.json()
    assert body["created"] is False
    assert body["user"]["id"] == signed_up["user"]["id"]
    assert body["user"]["has_password"] is False
    assert client.post(
        "/gv/auth/login", json={"identifier": "testuser9", "password": "secret123"}
    ).status_code == 401
    assert client.get("/gv/auth/me", headers=_auth(signed_up["token"])).status_code == 401
    assert client.get("/gv/auth/me", headers=_auth(body["token"])).status_code == 200


def test_google_avatar_refresh_keeps_password_and_session(client, google, outbox):
    """A later Google sign-in that only brings a new avatar is not a fresh link, so a
    password set through forgot-password since then must survive it."""
    google(client, email="test9@example.com", sub="google-sub-9")
    client.post("/gv/auth/forgot-password", json={"email": "test9@example.com"})
    client.post("/gv/auth/reset-password", json={"token": _reset_tokens(outbox)[0], "password": "mine1234"})
    token = client.post("/gv/auth/login", json={"identifier": "test9@example.com", "password": "mine1234"}).json()["token"]

    r = google(client, email="test9@example.com", sub="google-sub-9", picture="https://lh3.googleusercontent.com/a/new")
    assert r.json()["user"]["avatar_url"].endswith("/new")
    assert r.json()["user"]["has_password"] is True
    assert client.get("/gv/auth/me", headers=_auth(token)).status_code == 200


# ── Identifier collisions (a username shaped like someone else's email) ─────────

VICTIM = "victim@vitstudent.ac.in"


def _legacy_squatter():
    """A row from before usernames rejected `@`: another person's email as a username."""
    return gv.create_user("Att", "att@evil.com", VICTIM, hash_password("attpw123"))


def test_username_cannot_be_an_email(client):
    r = client.post("/gv/auth/signup", json={
        "name": "Att", "email": "att@evil.com", "username": VICTIM, "password": "attpw123",
    })
    assert r.status_code == 400


def test_signup_refuses_an_email_held_as_a_legacy_username(client):
    _legacy_squatter()
    r = client.post("/gv/auth/signup", json={
        "name": "Vic", "email": VICTIM, "username": "victimu", "password": "vicpw123",
    })
    assert r.status_code == 409


def test_email_match_beats_a_legacy_username(client, outbox):
    _legacy_squatter()
    victim = gv.create_user("Vic", VICTIM, "victimu", hash_password("vicpw123"))

    r = client.post("/gv/auth/login", json={"identifier": VICTIM, "password": "vicpw123"})
    assert r.status_code == 200, r.text
    assert r.json()["user"]["id"] == victim["id"]

    client.post("/gv/auth/forgot-password", json={"email": VICTIM})
    assert [to for to, _, _ in outbox] == [VICTIM]


def test_google_never_links_through_a_username(client, google):
    squatter = _legacy_squatter()
    body = google(client, email=VICTIM, sub="victim-sub").json()
    assert body["created"] is True
    assert body["user"]["id"] != squatter["id"]
    assert body["user"]["email"] == VICTIM


def test_google_account_has_no_password_login(client, google):
    google(client)
    r = client.post("/gv/auth/login",
                    json={"identifier": "grace@vitstudent.ac.in", "password": "anything"})
    assert r.status_code == 401


def test_google_username_collision_gets_suffixed(client, google):
    google(client, sub="a", email="grace@vitstudent.ac.in")
    r = google(client, sub="b", email="grace@gmail.com")
    assert r.json()["user"]["username"] == "grace2"


def test_google_disabled_without_client_id(client, monkeypatch):
    """No client ID configured — the endpoint says so rather than trusting the token."""
    from app.core.settings import settings
    monkeypatch.setattr(settings, "gv_google_client_id", "")
    monkeypatch.setattr(settings, "google_oauth_client_id", "")
    r = client.post("/gv/auth/google", json={"credential": "x" * 40})
    assert r.status_code == 503


def test_duplicate_signup_rejected(client):
    assert _signup(client, "2").status_code == 200
    assert _signup(client, "2").status_code == 409


def test_bad_login(client):
    _signup(client, "3")
    r = client.post("/gv/auth/login", json={"identifier": "testuser3", "password": "wrong"})
    assert r.status_code == 401


def test_me_requires_auth(client):
    assert client.get("/gv/auth/me").status_code == 401
    assert client.get("/gv/auth/me", headers={"Authorization": "Bearer garbage"}).status_code == 401


def test_save_and_list_calcs(client):
    token = _signup(client, "4").json()["token"]
    h = {"Authorization": f"Bearer {token}"}
    r = client.post("/gv/calcs", json={
        "calc_type": "gpa", "payload": {"courses": 3}, "result": "GPA is 9.0",
    }, headers=h)
    assert r.status_code == 200
    calc_id = r.json()["calc"]["id"]

    r = client.get("/gv/calcs", headers=h)
    assert r.status_code == 200
    assert len(r.json()["calcs"]) == 1
    assert r.json()["calcs"][0]["payload"] == {"courses": 3}

    assert client.delete(f"/gv/calcs/{calc_id}", headers=h).status_code == 200
    assert client.get("/gv/calcs", headers=h).json()["calcs"] == []


def test_calc_state_persists(client):
    token = _signup(client, "cs").json()["token"]
    h = {"Authorization": f"Bearer {token}"}

    # Nothing saved yet
    assert client.get("/gv/calc-state/gpa", headers=h).json()["payload"] is None

    # Save a list payload (GPA courses) and a dict payload (estimator)
    courses = [{"grade": "S", "credits": 4}, {"grade": "A", "credits": 3}]
    assert client.put("/gv/calc-state/gpa", json={"payload": courses}, headers=h).status_code == 200
    assert client.put("/gv/calc-state/cgpa_estimator", json={"payload": {"target": "9"}}, headers=h).status_code == 200

    # Read back individually and in bulk
    assert client.get("/gv/calc-state/gpa", headers=h).json()["payload"] == courses
    states = client.get("/gv/calc-state", headers=h).json()["states"]
    assert states["gpa"] == courses
    assert states["cgpa_estimator"] == {"target": "9"}

    # Upsert overwrites
    client.put("/gv/calc-state/gpa", json={"payload": []}, headers=h)
    assert client.get("/gv/calc-state/gpa", headers=h).json()["payload"] == []

    # Requires auth
    assert client.get("/gv/calc-state/gpa").status_code == 401


def test_traffic_counters(client):
    base = client.get("/gv/stats").json()
    # page loads count every call (reloads included)
    assert client.post("/gv/page-load").json()["page_loads"] == base["page_loads"] + 1
    assert client.post("/gv/page-load").json()["page_loads"] == base["page_loads"] + 2
    # visits are a separate counter
    assert client.post("/gv/visit").json()["visits"] == base["visits"] + 1
    stats = client.get("/gv/stats").json()
    assert stats["page_loads"] == base["page_loads"] + 2
    assert stats["visits"] == base["visits"] + 1


def test_refer(client):
    # Email sending is mocked (see conftest), so `sent` is True without real mail.
    r = client.post("/gv/refer", json={"email": "friend@example.com"})
    assert r.status_code == 200
    assert r.json() == {"ok": True, "sent": True}
    # invalid email rejected by validation
    assert client.post("/gv/refer", json={"email": "not-an-email"}).status_code == 422


def test_comment_moderation(client):
    # clean comment publishes and shows up
    r = client.post("/gv/comments", json={"name": "Anon", "body": "This is genuinely useful, thanks!"})
    assert r.json()["published"] is True
    assert any(c["body"].startswith("This is genuinely useful") for c in client.get("/gv/comments").json()["comments"])

    # honest negative feedback is NOT blocked
    r = client.post("/gv/comments", json={"name": "Anon", "body": "The UI is confusing and slow, please fix it."})
    assert r.json()["published"] is True

    # abuse is blocked — held back, never shown publicly
    r = client.post("/gv/comments", json={"name": "Troll", "body": "you are a f*cking idiot"})
    assert r.json()["published"] is False
    assert r.json()["comment"] is None
    assert not any("idiot" in c["body"] for c in client.get("/gv/comments").json()["comments"])

    # spam (link) is held for review, not shown
    r = client.post("/gv/comments", json={"name": "Spam", "body": "buy cheap stuff at spam.shop now"})
    assert r.json()["published"] is False


def test_comment_moderation_unit():
    from app.core.gv_moderation import classify
    assert classify("a", "great tool")[0] == "approved"
    assert classify("a", "this is bad and slow")[0] == "approved"   # negative ≠ blocked
    assert classify("a", "f u c k this")[0] == "rejected"            # spaced obfuscation
    assert classify("a", "sh1t")[0] == "rejected"                    # leet
    assert classify("a", "check http://evil.example")[0] == "pending"
    assert classify("a", "my assignment in class")[0] == "approved"  # no Scunthorpe false-positive


def test_moderate_llm_escalation(monkeypatch):
    import app.core.gv_moderation as mod
    # LLM catches nuanced abuse with no banned words → rejected
    monkeypatch.setattr(mod, "llm_classify", lambda n, b: "toxic")
    assert mod.moderate("a", "you are worthless and should quit")[0] == "rejected"
    # LLM spam on otherwise-clean → held for review
    monkeypatch.setattr(mod, "llm_classify", lambda n, b: "spam")
    assert mod.moderate("a", "amazing product")[0] == "pending"
    # LLM ok → honest criticism stays published
    monkeypatch.setattr(mod, "llm_classify", lambda n, b: "ok")
    assert mod.moderate("a", "the app feels slow and clunky")[0] == "approved"
    # LLM can't weaken a keyword block
    monkeypatch.setattr(mod, "llm_classify", lambda n, b: "ok")
    assert mod.moderate("a", "fuck this")[0] == "rejected"


def test_comments_public(client):
    r = client.post("/gv/comments", json={"name": "Anon", "body": "Great tool!"})
    assert r.status_code == 200
    r = client.get("/gv/comments")
    assert any(c["body"] == "Great tool!" for c in r.json()["comments"])


def test_password_reset_flow(client):
    _signup(client, "5")
    # forgot-password always 200, even for unknown emails
    assert client.post("/gv/auth/forgot-password", json={"email": "test5@example.com"}).status_code == 200
    assert client.post("/gv/auth/forgot-password", json={"email": "nobody@example.com"}).status_code == 200

    # Simulate the emailed token by minting + storing one directly.
    from app.core.gv_auth import new_reset_token
    raw, token_hash = new_reset_token()
    record = gv.get_user_by_login("test5@example.com")
    gv.create_password_reset(record["id"], token_hash, "2999-01-01 00:00:00")

    r = client.post("/gv/auth/reset-password", json={"token": raw, "password": "newpass123"})
    assert r.status_code == 200
    # old password no longer works, new one does
    assert client.post("/gv/auth/login", json={"identifier": "testuser5", "password": "secret123"}).status_code == 401
    assert client.post("/gv/auth/login", json={"identifier": "testuser5", "password": "newpass123"}).status_code == 200
    # token can't be reused
    assert client.post("/gv/auth/reset-password", json={"token": raw, "password": "again123"}).status_code == 400


def test_password_reset_signs_out_every_session_and_link(client, outbox):
    signup_token = _signup(client, "r").json()["token"]
    login_token = client.post(
        "/gv/auth/login", json={"identifier": "testuserr", "password": "secret123"}
    ).json()["token"]
    for _ in range(2):
        client.post("/gv/auth/forgot-password", json={"email": "testr@example.com"})
    first, second = _reset_tokens(outbox)

    assert client.post("/gv/auth/reset-password", json={"token": first, "password": "newpass123"}).status_code == 200
    for token in (signup_token, login_token):
        assert client.get("/gv/auth/me", headers=_auth(token)).status_code == 401
    # The other link mailed before the reset is dead too.
    assert client.post("/gv/auth/reset-password", json={"token": second, "password": "other123"}).status_code == 400

    fresh = client.post("/gv/auth/login", json={"identifier": "testuserr", "password": "newpass123"})
    assert client.get("/gv/auth/me", headers=_auth(fresh.json()["token"])).status_code == 200


def test_token_from_before_auth_epoch_survives_until_a_reset(client, outbox):
    """Tokens minted before the epoch claim existed read as epoch 0, so the deploy
    signs nobody out; the first password reset still revokes them."""
    import base64
    import hashlib
    import hmac
    import json
    import time

    from app.core.settings import settings

    def b64(raw: bytes) -> str:
        return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()

    uid = _signup(client, "old").json()["user"]["id"]
    body = b64(json.dumps({"uid": uid, "exp": int(time.time()) + 3600}).encode())
    legacy = f"{body}.{b64(hmac.new(settings.gv_jwt_secret.encode(), body.encode(), hashlib.sha256).digest())}"
    assert client.get("/gv/auth/me", headers=_auth(legacy)).status_code == 200

    client.post("/gv/auth/forgot-password", json={"email": "testold@example.com"})
    client.post("/gv/auth/reset-password", json={"token": _reset_tokens(outbox)[0], "password": "newpass123"})
    assert client.get("/gv/auth/me", headers=_auth(legacy)).status_code == 401


def test_emails_escape_the_users_name(client, outbox):
    """The name is whatever the signup form (or a Google profile) said. It must reach
    the owner's outgoing email as text, never as markup."""
    name = '<a href="https://evil.example">Verify your account</a>'
    client.post("/gv/auth/signup", json={
        "name": name, "email": "esc@example.com", "username": "escuser", "password": "secret123",
    })
    client.post("/gv/auth/forgot-password", json={"email": "esc@example.com"})
    assert [subject.split()[0] for _, subject, _ in outbox] == ["Welcome", "Reset"]
    for _, _, html in outbox:
        assert "<a href=\"https://evil" not in html
        assert "&lt;a href=&quot;https://evil.example&quot;&gt;" in html


def test_reset_token_hash_helper():
    raw, h = __import__("app.core.gv_auth", fromlist=["new_reset_token"]).new_reset_token()
    assert hash_reset_token(raw) == h


def test_get_admin_metrics_aggregates():
    gv.init_db()
    u1 = gv.create_user("Alice A", "alice@example.com", "alice", "h1")
    u2 = gv.create_user("Bob B", "bob@example.com", "bob", "h2")

    gv.save_calc(u1["id"], "gpa", {"x": 1}, "8.5")
    gv.save_calc(u1["id"], "gpa", {"x": 2}, "9.0")
    gv.save_calc(u2["id"], "attendance", {"x": 3}, "82%")

    gv.add_comment("Alice A", "great app", u1["id"], "approved", "")
    gv.add_comment("Spammer", "buy now", None, "rejected", "spam")
    gv.add_comment("Cara", "hmm", None, "pending", "")

    gv.award_badge(u1["id"], "first_calc")
    gv.bump_streak(u1["id"])
    gv.record_page_load()
    gv.record_visit()
    gv.record_visit()

    m = gv.get_admin_metrics()

    assert m["users"]["total"] == 2
    assert m["users"]["new_7d"] == 2
    assert m["users"]["new_30d"] == 2
    assert len(m["users"]["recent"]) == 2
    assert m["users"]["recent"][0]["username"] == "bob"  # newest first
    assert set(m["users"]["recent"][0].keys()) == {"name", "username", "email", "created_at"}

    assert m["saved_calcs"]["total"] == 3
    by_type = {row["calc_type"]: row["count"] for row in m["saved_calcs"]["by_type"]}
    assert by_type == {"gpa": 2, "attendance": 1}

    assert m["comments"] == {"approved": 1, "pending": 1, "rejected": 1, "total": 3}

    assert m["engagement"]["page_loads"] == 1
    assert m["engagement"]["visits"] == 2
    assert m["engagement"]["active_streaks"] == 1
    assert m["engagement"]["longest_streak"] >= 1
    assert m["engagement"]["badges_total"] == 3
    badge_counts = {row["badge"]: row["count"] for row in m["engagement"]["badges_by_type"]}
    assert badge_counts == {"first_gpa": 1, "first_attendance": 1, "first_calc": 1}


def test_admin_metrics_endpoint_requires_token(client, monkeypatch):
    from app.core.settings import settings
    monkeypatch.setattr(settings, "admin_token", "sekret", raising=False)

    # no token → 401
    assert client.get("/gv/admin/metrics").status_code == 401
    # wrong token → 401
    assert client.get("/gv/admin/metrics",
                      headers={"Authorization": "Bearer nope"}).status_code == 401
    # correct token → 200 with expected top-level keys
    r = client.get("/gv/admin/metrics", headers={"Authorization": "Bearer sekret"})
    assert r.status_code == 200, r.text
    body = r.json()
    assert set(body.keys()) == {"users", "saved_calcs", "comments", "engagement"}


def test_admin_metrics_endpoint_disabled_without_admin_auth(client, monkeypatch):
    # No admin credential configured at all — neither ADMIN_TOKEN nor Google
    # sign-in — so the endpoint is disabled and fails closed (403), and the PII it
    # returns (user names + emails) can never be served unguarded.
    from app.core.settings import settings
    monkeypatch.setattr(settings, "admin_token", "", raising=False)
    monkeypatch.setattr(settings, "admin_emails", "", raising=False)
    monkeypatch.setattr(settings, "gv_google_client_id", "", raising=False)
    monkeypatch.setattr(settings, "google_oauth_client_id", "", raising=False)
    assert client.get("/gv/admin/metrics",
                      headers={"Authorization": "Bearer anything"}).status_code == 403
