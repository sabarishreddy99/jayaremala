"use client";

import { useEffect, useState } from "react";
import { API_BASE_URL } from "@/lib/api/client";
import { useClientValue } from "@/lib/hooks";
import { clearSession, loadSession, peekSession, saveSession, signOut } from "@/lib/admin/tokens";
import type { AdminStats } from "@/lib/admin/stats";
import { LoginForm } from "@/components/admin/LoginForm";
import { Dashboard } from "@/components/admin/Dashboard";

// ── Page ──────────────────────────────────────────────────────────────────────

const AUTO_REFRESH_MS = 60_000;

export default function AdminPage() {
  // A saved session is read from storage on first render in the browser;
  // sign-in and sign-out then set it explicitly.
  const savedSession = useClientValue(peekSession, null);
  const [tokenState, setToken] = useState<string | null | undefined>(undefined);
  const token = tokenState === undefined ? savedSession : tokenState;
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [secondsAgo, setSecondsAgo] = useState(0);


  // Auto-expire: check every minute
  useEffect(() => {
    if (!token) return;
    const id = setInterval(() => {
      if (!loadSession()) { clearSession(); setToken(null); setStats(null); setLastUpdated(null); }
    }, 60_000);
    return () => clearInterval(id);
  }, [token]);

  const fetchStats = (t: string, silent = false) => {
    if (!silent) setRefreshing(true);
    return fetch(`${API_BASE_URL}/stats/admin`, { headers: { Authorization: `Bearer ${t}` } })
      .then(async (res) => {
        if (!res.ok) { clearSession(); setToken(null); return; }
        setStats(await res.json());
        setLastUpdated(new Date());
        setSecondsAgo(0);
        setError("");
      })
      .catch(() => setError("Failed to load stats, is the backend reachable?"))
      .finally(() => setRefreshing(false));
  };

  // Initial fetch + auto-refresh every 60s
  useEffect(() => {
    if (!token) return;
    const first = requestAnimationFrame(() => fetchStats(token));
    const interval = setInterval(() => fetchStats(token, true), AUTO_REFRESH_MS);
    return () => { cancelAnimationFrame(first); clearInterval(interval); };
   
  }, [token]);

  // "X seconds ago" ticker
  useEffect(() => {
    if (!lastUpdated) return;
    const tick = setInterval(() => {
      setSecondsAgo(Math.round((Date.now() - lastUpdated.getTime()) / 1000));
    }, 5000);
    return () => clearInterval(tick);
  }, [lastUpdated]);

  function handleAuth(t: string) {
    saveSession(t);
    setToken(t);
  }

  function handleLogout() {
    signOut();
    setToken(null);
    setStats(null);
    setLastUpdated(null);
  }

  if (!token) return <LoginForm onAuth={handleAuth} />;

  if (error && !stats) return (
    <div className="min-h-screen flex items-center justify-center bg-bg px-4">
      <div className="max-w-md rounded-xl border border-rose-200 bg-rose-50 p-5 text-center dark:border-rose-800 dark:bg-rose-950/30">
        <p className="text-sm font-medium text-rose-700 dark:text-rose-400">{error}</p>
        <p className="mt-1 text-xs text-rose-600/80 dark:text-rose-400/80">Check the API connection, then reload this page.</p>
      </div>
    </div>
  );

  if (!stats) return (
    <div className="min-h-screen flex items-center justify-center bg-bg">
      <div className="flex items-center gap-3 text-sm text-fg-subtle" role="status">
        <span className="size-4 rounded-full border-2 border-border border-t-accent animate-spin" />
        Loading dashboard…
      </div>
    </div>
  );

  return (
    <Dashboard
      stats={stats}
      onLogout={handleLogout}
      onRefresh={() => token && fetchStats(token)}
      refreshing={refreshing}
      secondsAgo={secondsAgo}
      lastUpdated={lastUpdated}
    />
  );
}
