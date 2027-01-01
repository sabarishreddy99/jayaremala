"""gradeVITian API — accounts, saved calculations, feedback comments, notifications.

Auth uses Bearer tokens (see core/gv_auth.py). All calculator math runs client-side;
this router only persists saved results and the social layer.
"""
from __future__ import annotations

import logging
import re
from datetime import datetime, timedelta, timezone
from html import escape
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, EmailStr, Field

from app.core.gv_auth import (
    create_token,
    current_user,
    hash_password,
    hash_reset_token,
    new_reset_token,
    optional_user,
    verify_google_credential,
    verify_password,
)
from app.core.gv_moderation import moderate
from app.core.limiter import limiter
from app.db import gradevitian as gv

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/gv", tags=["gradevitian"])

# No `@`, so a username can never be spelled like someone else's email.
_USERNAME_RE = re.compile(r"^[a-zA-Z0-9._]+$")

_bearer = HTTPBearer(auto_error=False)


def _require_admin(creds: HTTPAuthorizationCredentials | None = Depends(_bearer)) -> None:
    """Guards the comment-moderation queue with the same credentials as /admin/* —
    a Google admin session or the static ADMIN_TOKEN."""
    from app.core import admin_auth
    if not admin_auth.admin_auth_configured():
        raise HTTPException(status_code=403, detail="Admin endpoint disabled")
    if creds is None or not admin_auth.is_valid_admin_credential(creds.credentials):
        raise HTTPException(status_code=401, detail="Invalid token")


# ── Schemas ───────────────────────────────────────────────────────────────────

class SignupRequest(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    email: EmailStr
    username: str = Field(min_length=3, max_length=40)
    password: str = Field(min_length=6, max_length=200)


class LoginRequest(BaseModel):
    identifier: str = Field(min_length=1)  # email or username
    password: str = Field(min_length=1)


class GoogleAuthRequest(BaseModel):
    # The ID token ("credential") handed to the browser by Google Identity Services.
    credential: str = Field(min_length=20, max_length=8000)


class ForgotPasswordRequest(BaseModel):
    email: EmailStr


class ResetPasswordRequest(BaseModel):
    token: str = Field(min_length=8)
    password: str = Field(min_length=6, max_length=200)


class SaveCalcRequest(BaseModel):
    calc_type: str = Field(min_length=1, max_length=40)
    payload: dict = Field(default_factory=dict)
    result: str = Field(default="", max_length=2000)


class CommentRequest(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    body: str = Field(min_length=1, max_length=1000)


class CalcStateRequest(BaseModel):
    payload: Any  # dict or list of the calculator's current field values


class ReferRequest(BaseModel):
    email: EmailStr


class ModerateRequest(BaseModel):
    status: str  # approved | pending | rejected


# ── Auth ──────────────────────────────────────────────────────────────────────

@router.post("/auth/signup")
@limiter.limit("10/hour")
def signup(body: SignupRequest, request: Request) -> dict:
    if not _USERNAME_RE.match(body.username):
        raise HTTPException(status_code=400, detail="Username may only contain letters, numbers, . _")
    if gv.email_or_username_taken(body.email, body.username):
        raise HTTPException(status_code=409, detail="That email or username is already registered.")

    user = gv.create_user(
        name=body.name.strip(),
        email=str(body.email).lower(),
        username=body.username,
        pwd_hash=hash_password(body.password),
    )
    _send_welcome_email(user)
    return {"token": create_token(user["id"], 0), "user": user}  # a new account starts at epoch 0


@router.post("/auth/login")
@limiter.limit("20/hour")
def login(body: LoginRequest, request: Request) -> dict:
    record = gv.get_user_by_login(body.identifier)
    if not record or not verify_password(body.password, record["pwd_hash"]):
        raise HTTPException(status_code=401, detail="Incorrect login credentials.")
    user = gv.get_user_by_id(record["id"])
    return {"token": create_token(record["id"], record["auth_epoch"]), "user": user}


@router.post("/auth/google")
@limiter.limit("30/hour")
def google_auth(body: GoogleAuthRequest, request: Request) -> dict:
    """Sign in (or sign up) with a Google Identity Services ID token.

    Matching is by the Google subject id first, then by verified email — so a
    student who signed up with a password and later taps "Continue with Google"
    lands back in the same account instead of a duplicate. Signup never proved that
    email was theirs, so linking drops the password (see link_google_account). Like
    accounts created here, it has none until the forgot-password flow sets one.
    """
    claims = verify_google_credential(body.credential)
    sub = str(claims["sub"])
    email = str(claims["email"]).lower()
    name = (claims.get("name") or claims.get("given_name") or email.split("@")[0]).strip()[:80]
    avatar = (claims.get("picture") or "")[:500]

    user = gv.get_user_by_google_sub(sub)
    created = False

    if user is None:
        existing = gv.get_user_by_email(email)
        if existing:
            gv.link_google_account(existing["id"], sub, avatar)
            user = gv.get_user_by_id(existing["id"])
        else:
            user = gv.create_user(
                name=name,
                email=email,
                username=gv.unique_username(_username_from_email(email)),
                pwd_hash="",  # Google-only account — verify_password rejects this.
                google_sub=sub,
                avatar_url=avatar,
            )
            created = True
            _send_welcome_email(user)
    elif avatar and user.get("avatar_url") != avatar:
        gv.set_avatar_url(user["id"], avatar)
        user = gv.get_user_by_id(user["id"])

    token = create_token(user["id"], gv.get_auth_epoch(user["id"]))
    return {"token": token, "user": user, "created": created}


def _username_from_email(email: str) -> str:
    """Seed a username from an email local part, keeping only characters the signup
    form allows. VIT addresses look like `firstname.lastname2021@vitstudent.ac.in`."""
    stem = re.sub(r"[^a-zA-Z0-9._]", "", email.split("@")[0]).strip("._").lower()
    return (stem or "vitian")[:36].ljust(3, "0")


@router.get("/auth/me")
def me(user: dict = Depends(current_user)) -> dict:
    return {"user": user}


@router.post("/auth/forgot-password")
@limiter.limit("5/hour")
def forgot_password(body: ForgotPasswordRequest, request: Request) -> dict:
    # Always succeed regardless of whether the email exists (no account enumeration).
    record = gv.get_user_by_email(str(body.email))
    if record:
        raw, token_hash = new_reset_token()
        expires = (datetime.now(timezone.utc) + timedelta(hours=1)).strftime("%Y-%m-%d %H:%M:%S")
        gv.create_password_reset(record["id"], token_hash, expires)
        _send_reset_email(record["email"], record["name"], raw)
    return {"ok": True}


@router.post("/auth/reset-password")
@limiter.limit("10/hour")
def reset_password(body: ResetPasswordRequest, request: Request) -> dict:
    user_id = gv.consume_password_reset(hash_reset_token(body.token))
    if user_id is None:
        raise HTTPException(status_code=400, detail="This reset link is invalid or has expired.")
    gv.set_user_password(user_id, hash_password(body.password))
    return {"ok": True}


# ── Saved calculations ─────────────────────────────────────────────────────────

@router.get("/calcs")
def list_calcs(user: dict = Depends(current_user)) -> dict:
    return {"calcs": gv.list_calcs(user["id"])}


@router.post("/calcs")
def save_calc(body: SaveCalcRequest, user: dict = Depends(current_user)) -> dict:
    return {"calc": gv.save_calc(user["id"], body.calc_type, body.payload, body.result)}


@router.delete("/calcs/{calc_id}")
def delete_calc(calc_id: int, user: dict = Depends(current_user)) -> dict:
    if not gv.delete_calc(user["id"], calc_id):
        raise HTTPException(status_code=404, detail="Not found")
    return {"ok": True}


# ── Live calculator form state (autosave per user) ───────────────────────────

@router.get("/calc-state")
def all_calc_state(user: dict = Depends(current_user)) -> dict:
    """All autosaved calculator field values for the user, keyed by calc_type."""
    return {"states": gv.get_all_calc_states(user["id"])}


@router.get("/calc-state/{calc_type}")
def get_calc_state(calc_type: str, user: dict = Depends(current_user)) -> dict:
    return {"payload": gv.get_calc_state(user["id"], calc_type)}


@router.put("/calc-state/{calc_type}")
def put_calc_state(calc_type: str, body: CalcStateRequest, user: dict = Depends(current_user)) -> dict:
    gv.set_calc_state(user["id"], calc_type, body.payload)
    return {"ok": True}


# ── Traffic counters ─────────────────────────────────────────────────────────
# page_loads: every load/reload · visits: one per browser session (gated client-side).

@router.post("/page-load")
def record_page_load() -> dict:
    return {"page_loads": gv.record_page_load()}


@router.post("/visit")
def record_visit() -> dict:
    return {"visits": gv.record_visit()}


@router.get("/stats")
def gv_stats() -> dict:
    return gv.get_counts()


@router.get("/admin/metrics", dependencies=[Depends(_require_admin)])
def gv_admin_metrics() -> dict:
    """Admin: aggregate gradeVITian usage metrics (users, saved calcs, comments, engagement)."""
    return gv.get_admin_metrics()


# ── Refer a fellow VITian (email invite) ─────────────────────────────────────

@router.post("/refer")
@limiter.limit("5/hour")
def refer(body: ReferRequest, request: Request) -> dict:
    """Email a gradeVITian invite to a friend. Best-effort; `sent` reports whether the
    email actually went out (false if Gmail isn't connected)."""
    return {"ok": True, "sent": _send_referral_email(str(body.email))}


# ── Comments (feedback wall) ─────────────────────────────────────────────────

@router.get("/comments")
def list_comments() -> dict:
    return {"comments": gv.list_comments()}


@router.post("/comments")
@limiter.limit("15/hour")
def add_comment(body: CommentRequest, request: Request, user: dict | None = Depends(optional_user)) -> dict:
    name = user["name"] if user else body.name.strip()
    text = body.body.strip()
    status, reason = moderate(name, text)
    comment = gv.add_comment(name, text, user["id"] if user else None, status, reason)
    published = status == "approved"
    # Only return the comment when it's live; held/blocked ones aren't exposed.
    return {"published": published, "comment": comment if published else None}


@router.get("/comments/review", dependencies=[Depends(_require_admin)])
def review_comments(status: str | None = None) -> dict:
    """Admin: list held/blocked comments (default: everything not approved)."""
    return {"comments": gv.list_comments_for_review(status)}


@router.post("/comments/{comment_id}/moderate", dependencies=[Depends(_require_admin)])
def moderate_comment(comment_id: int, body: ModerateRequest) -> dict:
    if body.status not in ("approved", "pending", "rejected"):
        raise HTTPException(status_code=400, detail="Invalid status")
    if not gv.set_comment_status(comment_id, body.status):
        raise HTTPException(status_code=404, detail="Not found")
    return {"ok": True}


# ── Notifications ────────────────────────────────────────────────────────────

@router.get("/notifications")
def list_notifications(user: dict = Depends(current_user)) -> dict:
    return {"notifications": gv.list_notifications(user["id"])}


@router.post("/notifications/{notification_id}/read")
def read_notification(notification_id: int, user: dict = Depends(current_user)) -> dict:
    gv.mark_notification_read(user["id"], notification_id)
    return {"ok": True}


# ── Ask the Rulebook (VIT regulations Q&A) ────────────────────────────────────

class AskRequest(BaseModel):
    question: str = Field(min_length=3, max_length=500)


_RULEBOOK_SYSTEM = (
    "You are gradeVITian's rulebook assistant. Answer ONLY from the numbered VIT "
    "Academic Regulations and Student Code of Conduct excerpts provided. Be concise "
    "and student-friendly. If the excerpts do not contain the answer, say you couldn't "
    "find it and suggest checking with the school office. Never invent clause numbers, "
    "percentages, or rules that aren't in the excerpts."
)


# Per-user hourly quota for the LLM-backed rulebook assistant (a signed-in-only
# premium feature). In-memory sliding window — fine for the single-instance deploy.
_ASK_LIMIT = 5
_ASK_WINDOW_S = 3600
_ask_hits: dict[int, list[float]] = {}


@router.post("/ask")
def ask_rulebook(body: AskRequest, user: dict = Depends(current_user)) -> dict:
    """Grounded Q&A over the VIT Academic Regulations — signed-in only, limited to
    5 questions/hour per user. Isolated from the portfolio RAG; degrades to an
    extractive answer when no LLM key is configured."""
    import time
    now = time.time()
    hits = [t for t in _ask_hits.get(user["id"], []) if now - t < _ASK_WINDOW_S]
    if len(hits) >= _ASK_LIMIT:
        wait_min = max(1, int((_ASK_WINDOW_S - (now - hits[0])) // 60))
        raise HTTPException(
            status_code=429,
            detail=f"You've used your {_ASK_LIMIT} rulebook questions this hour. Try again in ~{wait_min} min.",
        )
    hits.append(now)
    _ask_hits[user["id"]] = hits
    remaining = _ASK_LIMIT - len(hits)

    from app.rag import gv_rulebook

    chunks = gv_rulebook.rulebook_query(body.question, n=6)
    sources = [{"section": c["section"], "heading": c["heading"], "source": c.get("source", "")} for c in chunks]

    if not chunks:
        return {
            "answer": "I couldn't find anything about that in the VIT Academic "
                      "Regulations. Try rephrasing, or check with your school office.",
            "sources": [],
            "remaining": remaining,
        }

    excerpts = "\n\n".join(
        f"[{i + 1}] ({c.get('source', 'VIT')} — {c['heading']}): {c['text']}"
        for i, c in enumerate(chunks)
    )

    # Extractive fallback — used when no LLM key is set or generation fails. Never 500s.
    def _extractive() -> str:
        top = chunks[0]
        return (f"From the {top.get('source', 'VIT Academic Regulations')} ({top['heading']}):\n\n"
                f"{top['text'][:700]}").strip()

    try:
        from app.core.settings import settings
        if not settings.google_api_key:
            return {"answer": _extractive(), "sources": sources, "grounded": False, "remaining": remaining}
        from app.routers.ai import _generate
        prompt = f"Regulation excerpts:\n{excerpts}\n\nStudent question: {body.question}\n\nAnswer:"
        answer = _generate(_RULEBOOK_SYSTEM, prompt).strip()
        if not answer:
            answer = _extractive()
        return {"answer": answer, "sources": sources, "grounded": True, "remaining": remaining}
    except Exception as exc:
        logger.warning("rulebook generation failed, using extractive: %s", exc)
        return {"answer": _extractive(), "sources": sources, "grounded": False, "remaining": remaining}


# ── Achievements & streak (gamification) ──────────────────────────────────────

@router.get("/achievements")
def get_achievements(user: dict = Depends(current_user)) -> dict:
    return {"badges": gv.list_badges(user["id"])}


@router.post("/ping")
def ping(user: dict = Depends(current_user)) -> dict:
    """Called on app open by signed-in users — advances the daily visit streak and
    may award streak badges. Idempotent within a day."""
    return gv.bump_streak(user["id"])


# ── Email helpers (best-effort; failures never block the request) ──────────────

def _send_welcome_email(user: dict) -> None:
    try:
        from app.integrations.gmail import send_gradevitian_email
        send_gradevitian_email(
            user["email"],
            "Welcome to gradeVITian — Happy Learning!",
            _WELCOME_HTML.format(name=escape(user["name"])),
        )
    except Exception as exc:
        logger.warning("welcome email skipped: %s", exc)


def _send_referral_email(email: str) -> bool:
    try:
        from app.core.settings import settings
        from app.integrations.gmail import send_gradevitian_email
        send_gradevitian_email(
            email,
            "A fellow VITian thinks you'll love gradeVITian",
            _REFER_HTML.format(url=settings.gv_base_url.rstrip("/")),
        )
        return True
    except Exception as exc:
        logger.warning("referral email skipped: %s", exc)
        return False


def _send_reset_email(email: str, name: str, raw_token: str) -> None:
    try:
        from app.integrations.gmail import send_gradevitian_email
        from app.core.settings import settings
        link = f"{settings.gv_base_url.rstrip('/')}/reset-password/?token={raw_token}"
        send_gradevitian_email(
            email,
            "Reset your gradeVITian password",
            _RESET_HTML.format(name=escape(name), link=link),
        )
    except Exception as exc:
        logger.warning("reset email skipped: %s", exc)


_WELCOME_HTML = """\
<div style="font-family:system-ui,Segoe UI,Roboto,sans-serif;max-width:560px;margin:auto">
  <h2 style="color:#4f46e5">Welcome to gradeVITian, {name}!</h2>
  <p>Your account is ready. You can now save your GPA, CGPA, attendance and grade
  calculations and pick up where you left off on any device.</p>
  <p style="color:#6b7280">Happy Learning!<br/>— Sabarish</p>
</div>
"""

_REFER_HTML = """\
<div style="font-family:system-ui,Segoe UI,Roboto,sans-serif;max-width:560px;margin:auto">
  <h2 style="color:#4f46e5">You've been invited to gradeVITian</h2>
  <p>A fellow VITian thought you'd find this useful. <strong>gradeVITian</strong> is a free
  set of tools to compute your GPA &amp; CGPA, predict grades, estimate the GPA you need,
  and track attendance — fast and mobile-friendly.</p>
  <p><a href="{url}" style="background:#4f46e5;color:#fff;padding:10px 18px;
  border-radius:8px;text-decoration:none">Try gradeVITian</a></p>
  <p style="color:#6b7280;font-size:13px">Happy Learning! — gradeVITian</p>
</div>
"""

_RESET_HTML = """\
<div style="font-family:system-ui,Segoe UI,Roboto,sans-serif;max-width:560px;margin:auto">
  <h2 style="color:#4f46e5">Reset your password</h2>
  <p>Hi {name}, we received a request to reset your gradeVITian password.
  This link expires in 1 hour.</p>
  <p><a href="{link}" style="background:#4f46e5;color:#fff;padding:10px 18px;
  border-radius:8px;text-decoration:none">Reset password</a></p>
  <p style="color:#6b7280;font-size:13px">If you didn't request this, you can ignore this email.</p>
</div>
"""
