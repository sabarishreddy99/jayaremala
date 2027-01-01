"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { API_BASE_URL } from "@/lib/api/client";
import { GOOGLE_CLIENT_ID } from "@/lib/google";
import GoogleIdentityButton from "@/components/ui/GoogleIdentityButton";
import { useClientValue, useNow } from "@/lib/hooks";
import SeedAvatar from "@/components/chat/SeedAvatar";

// ── Login ─────────────────────────────────────────────────────────────────────

const MAX_ATTEMPTS = 5;

const LOCKOUT_MS   = 5 * 60 * 1000;

 // 5 minutes

function getAttemptState(): { count: number; until: number } {
  try {
    return JSON.parse(sessionStorage.getItem("avocado_admin_attempts") ?? "{}");
  } catch { return { count: 0, until: 0 }; }
}

/** The lockout end time if earlier failures locked the form, else 0. */
function readStoredLock(): number {
  const { count, until } = getAttemptState();
  return count >= MAX_ATTEMPTS && until > Date.now() ? until : 0;
}

function recordFailedAttempt() {
  const s = getAttemptState();
  const count = (s.count ?? 0) + 1;
  const until = count >= MAX_ATTEMPTS ? Date.now() + LOCKOUT_MS : (s.until ?? 0);
  sessionStorage.setItem("avocado_admin_attempts", JSON.stringify({ count, until }));
}

function clearAttempts() {
  sessionStorage.removeItem("avocado_admin_attempts");
}

export function LoginForm({ onAuth }: { onAuth: (token: string) => void }) {
  const [token, setToken] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [visible, setVisible] = useState(false);
  // A lockout from earlier failed attempts is read from storage; new failures
  // set it locally. The countdown runs off a shared clock, not an interval
  // that sets state.
  const storedLock = useClientValue(readStoredLock, 0);
  const [newLock, setLockedUntil] = useState<number | null>(null);
  const lockedUntil = newLock ?? storedLock;
  const now = useNow(1000) ?? 0;
  const remaining = Math.max(0, Math.ceil((lockedUntil - now) / 1000));
  // Google is the way in; the static token stays one click away as break-glass for
  // when Google is unreachable, and is the only option if it isn't configured.
  const [useToken, setUseToken] = useState(false);
  const showTokenForm = !GOOGLE_CLIENT_ID || useToken;

  /** Trade the Google ID token for an admin session token. The backend only issues
   *  one to an allow-listed email, and what comes back is a drop-in replacement for
   *  ADMIN_TOKEN — so every existing call in this file keeps working untouched. */
  const handleGoogle = useCallback(
    (credential: string) => {
      setLoading(true);
      setError("");
      void (async () => {
        try {
          const res = await fetch(`${API_BASE_URL}/admin/auth/google`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ credential }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.detail || "Google sign-in was refused.");
          clearAttempts();
          onAuth(data.token);
        } catch (e) {
          setError(e instanceof Error ? e.message : "Google sign-in failed.");
          setLoading(false);
        }
      })();
    },
    [onAuth],
  );

  const isLocked = lockedUntil > now && now > 0;

  // Once a lockout has run out, forget the failed attempts.
  useEffect(() => {
    if (lockedUntil && now && lockedUntil <= now) clearAttempts();
  }, [lockedUntil, now]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (isLocked) return;
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`${API_BASE_URL}/stats/admin`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) { clearAttempts(); onAuth(token); }
      else {
        recordFailedAttempt();
        const { count, until } = getAttemptState();
        if (count >= MAX_ATTEMPTS) {
          setLockedUntil(until);
          setError(`Too many failed attempts. Locked for 5 minutes.`);
        } else {
          setError(`Invalid token. ${MAX_ATTEMPTS - count} attempt${MAX_ATTEMPTS - count === 1 ? "" : "s"} remaining.`);
        }
      }
    } catch {
      setError("Could not reach the backend.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="relative min-h-screen flex items-center justify-center bg-bg px-4 overflow-hidden">

      <div className="relative w-full max-w-sm space-y-7">
        {/* Brand mark */}
        <div className="flex flex-col items-center gap-3">
          <SeedAvatar size={52} />
          <div className="text-center">
            <h1 className="display-serif display-md text-fg">The desk</h1>
            <p className="mt-1 font-mono text-[0.6875rem] uppercase tracking-[0.16em] text-fg-subtle">Private · jayaremala.com</p>
          </div>
        </div>

        {/* Card */}
        {/* The sign-in card sits on the same Skin + Flesh sheets as the hero's
            Avocado preview, so the private door matches the public one. */}
        <div className="avo-stack relative">
        <div aria-hidden className="avo-stack-sheet is-skin absolute inset-0 rounded-card" />
        <div aria-hidden className="avo-stack-sheet is-flesh absolute inset-0 rounded-card" />
        <form
          onSubmit={handleSubmit}
          className="avo-stack-front relative rounded-card border border-border bg-surface p-6 sm:p-7 space-y-5"
        >
          {GOOGLE_CLIENT_ID && (
            <div className="space-y-3">
              <GoogleIdentityButton
                clientId={GOOGLE_CLIENT_ID}
                text="signin_with"
                shape="rectangular"
                busy={loading}
                onCredential={handleGoogle}
                onError={setError}
              />
              <p className="text-center text-[11px] text-fg-faint">
                Only allow-listed Google accounts can open this desk.
              </p>
              <button
                type="button"
                onClick={() => setUseToken((v) => !v)}
                className="w-full text-center text-[11px] font-medium text-fg-faint hover:text-fg-muted transition-colors"
              >
                {useToken ? "Back to Google sign-in" : "Use admin token instead"}
              </button>
            </div>
          )}

          {error && (
            <div className="rounded border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 px-3 py-2.5 flex items-start gap-2">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-rose-500 shrink-0 mt-0.5">
                <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
              </svg>
              <p className="text-xs text-rose-700 dark:text-rose-400 leading-snug">{error}</p>
            </div>
          )}

          {showTokenForm && (
            <>
              <div className="space-y-1.5">
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-fg-subtle">
                  Admin token
                </label>
                <div className="relative">
                  <input
                    type={visible ? "text" : "password"}
                    value={token}
                    onChange={(e) => setToken(e.target.value)}
                    placeholder="Enter ADMIN_TOKEN…"
                    className="w-full rounded-xl border border-border bg-bg px-3.5 py-3 text-sm text-fg placeholder:text-fg-subtle focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent/15 transition-all font-mono pr-16"
                    autoFocus
                  />
                  <button
                    type="button"
                    tabIndex={-1}
                    onClick={() => setVisible(!visible)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] font-semibold uppercase tracking-wider text-fg-faint hover:text-fg-muted transition-colors"
                  >
                    {visible ? "Hide" : "Show"}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={!token || loading || isLocked}
                className="btn-avo w-full rounded-full py-3 text-sm font-semibold inline-flex items-center justify-center gap-2"
              >
                {isLocked ? (
                  `Locked, ${remaining}s`
                ) : loading ? (
                  <>
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" className="animate-spin">
                      <path d="M21 12a9 9 0 1 1-6.219-8.56"/>
                    </svg>
                    Verifying…
                  </>
                ) : (
                  <>
                    Sign in
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                      <path d="M5 12h14M12 5l7 7-7 7"/>
                    </svg>
                  </>
                )}
              </button>
            </>
          )}
        </form>
        </div>

        <div className="pt-4 text-center">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs text-fg-faint hover:text-fg-muted transition-colors"
          >
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M19 12H5M12 5l-7 7 7 7"/>
            </svg>
            Back to portfolio
          </Link>
        </div>
      </div>
    </div>
  );
}
