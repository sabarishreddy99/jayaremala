/**
 * The admin's two credentials and the only code that touches their storage.
 *
 * The admin token lives in localStorage (not sessionStorage) so the Google
 * OAuth callback, which runs in a popup that does not share the opener's
 * sessionStorage, can read it. Expiry is enforced via the companion key.
 * The GitHub token has no expiry; signing out removes it with the session.
 */

const ADMIN_TOKEN_KEY = "avocado_admin_token";
const ADMIN_EXP_KEY = "avocado_admin_exp";
const PAT_KEY = "avocado_github_pat";

export const SESSION_TTL_MS = 4 * 60 * 60 * 1000; // 4 hours

const read = (key: string) => (typeof window !== "undefined" ? localStorage.getItem(key) ?? "" : "");

export function getAdminToken(): string {
  return read(ADMIN_TOKEN_KEY);
}

/** JSON headers for the backend's admin routes. */
export function adminHeaders(): Record<string, string> {
  return { "Content-Type": "application/json", Authorization: `Bearer ${getAdminToken()}` };
}

export function getPat(): string {
  return read(PAT_KEY);
}

export function setPat(value: string): void {
  localStorage.setItem(PAT_KEY, value);
}

export function saveSession(token: string): void {
  localStorage.setItem(ADMIN_TOKEN_KEY, token);
  localStorage.setItem(ADMIN_EXP_KEY, String(Date.now() + SESSION_TTL_MS));
}

export function clearSession(): void {
  localStorage.removeItem(ADMIN_TOKEN_KEY);
  localStorage.removeItem(ADMIN_EXP_KEY);
}

/** The saved token if it has not expired. Read-only, safe to call while rendering. */
export function peekSession(): string | null {
  const token = localStorage.getItem(ADMIN_TOKEN_KEY);
  const exp = Number(localStorage.getItem(ADMIN_EXP_KEY) ?? 0);
  return token && Date.now() <= exp ? token : null;
}

/** Like peekSession, but clears an expired session. */
export function loadSession(): string | null {
  const token = peekSession();
  if (!token) clearSession();
  return token;
}

/** Sign out: forget the admin session and the GitHub token. */
export function signOut(): void {
  clearSession();
  localStorage.removeItem(PAT_KEY);
}
