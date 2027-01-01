"""Google OAuth2 token management — shared by gmail, calendar, and drive integrations.

Token stored at settings.google_oauth_token_path on the persistent volume.
One-time setup via /admin/google-auth/init → /admin/google-auth/callback.
Auto-refresh handled by google-auth library on each API call.
"""
from __future__ import annotations

import hashlib
import hmac
import json
import logging
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

logger = logging.getLogger(__name__)

SCOPES = [
    "https://www.googleapis.com/auth/gmail.readonly",
    "https://www.googleapis.com/auth/gmail.send",
    "https://www.googleapis.com/auth/calendar.readonly",
    "https://www.googleapis.com/auth/drive.readonly",
]

# Long enough to get through Google's consent screen, short enough that a leaked
# state is useless soon after.
STATE_TTL_SECONDS = 10 * 60


def _token_path() -> Path:
    from app.core.settings import settings
    return Path(settings.google_oauth_token_path)


def _client_id() -> str:
    from app.core.settings import settings
    return settings.google_oauth_client_id


def _client_secret() -> str:
    from app.core.settings import settings
    return settings.google_oauth_client_secret


def get_credentials():
    """Load and auto-refresh credentials from the token file.
    Returns None if token file doesn't exist or credentials are invalid.
    """
    try:
        from google.oauth2.credentials import Credentials
        from google.auth.transport.requests import Request

        path = _token_path()
        if not path.exists():
            return None

        creds = Credentials.from_authorized_user_file(str(path), SCOPES)
        if not creds or not creds.valid:
            if creds and creds.expired and creds.refresh_token:
                creds.refresh(Request())
                _save_credentials(creds)
            else:
                return None
        return creds
    except Exception as exc:
        logger.warning("get_credentials failed: %s", exc)
        return None


def _save_credentials(creds) -> None:
    path = _token_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(creds.to_json())


def _state_sig(exp: str) -> str:
    # The admin session secret, with a "google-connect:" prefix on the signed text.
    # Session tokens sign base64url, which has no ":", so neither can pass as the other.
    from app.core.admin_auth import _secret
    return hmac.new(_secret(), f"google-connect:{exp}".encode(), hashlib.sha256).hexdigest()


def _new_state() -> str:
    exp = str(int(time.time()) + STATE_TTL_SECONDS)
    return f"{exp}.{_state_sig(exp)}"


def _state_is_valid(state: str) -> bool:
    """True only for a state minted by _new_state() that has not expired. Signed,
    not stored, so it holds across restarts and both blue-green slots."""
    exp, _, sig = state.partition(".")
    if not hmac.compare_digest(sig.encode(), _state_sig(exp).encode()):
        return False
    return int(exp) >= time.time()


def get_auth_url(redirect_uri: str) -> str:
    """Return the Google OAuth2 authorization URL for the consent screen.

    Built manually (no PKCE) so the code_verifier round-trip issue in
    google-auth-oauthlib doesn't cause an invalid_grant on token exchange.
    Only a signed-in admin can call this, so only they can get a `state` that
    exchange_code() will accept.
    """
    params = {
        "client_id": _client_id(),
        "redirect_uri": redirect_uri,
        "response_type": "code",
        "scope": " ".join(SCOPES),
        "access_type": "offline",
        "prompt": "consent",
        "include_granted_scopes": "true",
        "state": _new_state(),
    }
    return "https://accounts.google.com/o/oauth2/v2/auth?" + urllib.parse.urlencode(params)


def _account_email(access_token: str) -> str:
    """The connected account's address from its Gmail profile, which the
    gmail.readonly scope already covers. Empty if Google won't say."""
    req = urllib.request.Request(
        "https://gmail.googleapis.com/gmail/v1/users/me/profile",
        headers={"Authorization": f"Bearer {access_token}"},
    )
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:  # noqa: S310
            return str(json.loads(resp.read()).get("emailAddress", "")).lower()
    except (urllib.error.URLError, TimeoutError):
        return ""


def exchange_code(code: str, redirect_uri: str, state: str) -> dict:
    """Exchange an OAuth2 authorization code for tokens and persist them.

    Uses a direct HTTPS POST (no PKCE) so it pairs correctly with the
    manually-built auth URL above. A code without the state from get_auth_url()
    never reaches Google: anyone can mint a code for their own account against
    this client, and saving it would route the site's mail and Drive through them.
    """
    from google.oauth2.credentials import Credentials
    from app.core.admin_auth import admin_emails

    if not _state_is_valid(state):
        raise RuntimeError("Sign-in state is missing, invalid or expired. Start the connection again.")

    body = urllib.parse.urlencode({
        "code": code,
        "client_id": _client_id(),
        "client_secret": _client_secret(),
        "redirect_uri": redirect_uri,
        "grant_type": "authorization_code",
    }).encode()

    req = urllib.request.Request(
        "https://oauth2.googleapis.com/token",
        data=body,
        method="POST",
        headers={"Content-Type": "application/x-www-form-urlencoded"},
    )
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:  # noqa: S310
            token_data: dict = json.loads(resp.read())
    except urllib.error.HTTPError as exc:
        err = json.loads(exc.read())
        raise RuntimeError(f"Token exchange failed: {err.get('error_description', err)}") from exc

    email = _account_email(token_data["access_token"])
    if email not in admin_emails():
        raise RuntimeError(
            f"{email or 'That Google account'} is not on ADMIN_EMAILS. "
            "Connect the site owner's account, with Gmail access granted."
        )

    creds = Credentials(
        token=token_data["access_token"],
        refresh_token=token_data.get("refresh_token"),
        token_uri="https://oauth2.googleapis.com/token",
        client_id=_client_id(),
        client_secret=_client_secret(),
        scopes=SCOPES,
    )
    _save_credentials(creds)
    return {
        "ok": True,
        "scopes": SCOPES,
        "has_refresh_token": bool(token_data.get("refresh_token")),
    }


def get_status() -> dict:
    """Return connection status for the admin panel."""
    path = _token_path()
    if not path.exists():
        return {"connected": False, "scopes": []}

    creds = get_credentials()
    if creds is None:
        return {"connected": False, "scopes": [], "error": "Token invalid or expired"}

    return {
        "connected": True,
        "scopes": list(creds.scopes or []),
        "has_gmail": any("gmail" in s for s in (creds.scopes or [])),
        "has_calendar": any("calendar" in s for s in (creds.scopes or [])),
        "has_drive": any("drive" in s for s in (creds.scopes or [])),
    }


def revoke() -> None:
    """Delete the stored token file."""
    path = _token_path()
    if path.exists():
        path.unlink()
        logger.info("Google OAuth token revoked")
