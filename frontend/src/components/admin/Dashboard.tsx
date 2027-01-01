"use client";

import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import AdminThemeControl from "@/components/admin/AdminThemeControl";
import AdminFooter from "@/components/admin/AdminFooter";
import { getPat } from "@/lib/admin/tokens";
import SeedAvatar from "@/components/chat/SeedAvatar";
import type { AdminStats } from "@/lib/admin/stats";
import { VIEWS, VIEW_GROUPS, type AdminView } from "@/components/admin/views";
import { PERIOD_LABELS, type Period } from "@/components/admin/analytics/AnalyticsView";

// ── Dashboard ─────────────────────────────────────────────────────────────────

export function Dashboard({
  stats, onLogout, onRefresh, refreshing, secondsAgo, lastUpdated,
}: {
  stats: AdminStats;
  onLogout: () => void;
  onRefresh: () => void;
  refreshing: boolean;
  secondsAgo: number;
  lastUpdated: Date | null;
}) {
  const [period, setPeriod] = useState<Period>("all");
  const [activeView, setActiveView] = useState<AdminView>("desk");
  const view = VIEWS[activeView];
  // The URL hash is written only after the requested view has been restored;
  // writing it on the first render clobbered deep links like #write-blog.
  const restored = useRef(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [navQuery, setNavQuery] = useState("");
  const navSearchRef = useRef<HTMLInputElement>(null);
  const activateView = useCallback((view: AdminView) => {
    setActiveView(view);
    localStorage.setItem("avocado_admin_last_view", view);
  }, []);
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(() => {
    if (typeof window === "undefined") return new Set();
    try { return new Set(JSON.parse(localStorage.getItem("avocado_admin_collapsed_groups") ?? "[]")); }
    catch { return new Set(); }
  });
  function toggleGroup(g: string) {
    setCollapsedGroups(prev => {
      const next = new Set(prev);
      if (next.has(g)) next.delete(g); else next.add(g);
      if (typeof window !== "undefined") localStorage.setItem("avocado_admin_collapsed_groups", JSON.stringify([...next]));
      return next;
    });
  }
  const [hasPat, setHasPat] = useState(() => !!getPat());
  // Refresh PAT status whenever sidebar footer mounts or window focuses
  useEffect(() => {
    function checkPat() { setHasPat(!!getPat()); }
    window.addEventListener("focus", checkPat);
    return () => window.removeEventListener("focus", checkPat);
  }, []);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSidebarOpen(true);
        requestAnimationFrame(() => navSearchRef.current?.focus());
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const requested = window.location.hash.slice(1) || localStorage.getItem("avocado_admin_last_view") || "";
      if (Object.hasOwn(VIEWS, requested)) setActiveView(requested as AdminView);
      restored.current = true;
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  // Follow in-app links that change the hash (e.g. "Edit in GitHub writer").
  useEffect(() => {
    const onHash = () => {
      const v = window.location.hash.slice(1);
      if (Object.hasOwn(VIEWS, v)) activateView(v as AdminView);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [activateView]);

  useEffect(() => {
    if (!restored.current) return;
    window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}#${activeView}`);
  }, [activeView]);
  const NAV = (Object.keys(VIEWS) as AdminView[]).map((key) => ({ key, label: VIEWS[key].title, group: VIEWS[key].group, route: VIEWS[key].route }));

  function NavIcon({ navKey }: { navKey: string }) {
    const paths: Record<string, React.ReactNode> = {
      stories:       <><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></>,
      "site-copy":   <><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M8 13h8M8 16h5"/></>,
      "case-studies": <><path d="M4 4h10l6 6v10H4z"/><path d="M14 4v6h6M8 14h8M8 18h5"/></>,
      desk:          <><path d="M3 10.5 12 4l9 6.5"/><path d="M5 9.5V20h14V9.5"/><circle cx="12" cy="14" r="2.2"/></>,
      analytics:     <><rect x="18" y="3" width="4" height="18"/><rect x="10" y="8" width="4" height="13"/><rect x="2" y="13" width="4" height="8"/></>,
      gradevitian:   <><path d="M22 10L12 5 2 10l10 5 10-5z"/><path d="M6 12v5c0 1 2.5 3 6 3s6-2 6-3v-5"/></>,
      "write-blog":  <><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4 9.5-9.5z"/></>,
      "write-lab":   <><path d="M8 3v8l-4 9h16l-4-9V3M6 3h12"/><path d="M9 14h6"/></>,
      "blog-api":    <><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></>,
      lab:           <><path d="M8 3v8l-4 9h16l-4-9V3M6 3h12"/></>,
      quotes:        <><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></>,
      "quotes-api":  <><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></>,
      profile:       <><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></>,
      "hero-stats":  <><polyline points="23 6 13.5 15.5 8.5 10.5 1 18"/><polyline points="17 6 23 6 23 12"/></>,
      experience:    <><rect x="2" y="7" width="20" height="14" rx="2" ry="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/></>,
      education:     <><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></>,
      projects:      <><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></>,
      apps:          <><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/></>,
      spotlights:    <><path d="M12 3l1.9 5.8H20l-4.9 3.6 1.9 5.8L12 14.6 7 18.2l1.9-5.8L4 8.8h6.1z"/></>,
      skills:        <><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></>,
      testimonials:  <><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></>,
      gallery:       <><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></>,
      sync:          <><path d="M23 4v6h-6M1 20v-6h6"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/></>,
      data:          <><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></>,
      availability:  <><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></>,
      now:           <><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></>,
      integrations:  <><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/></>,
    };
    return (
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 opacity-80">
        {paths[navKey]}
      </svg>
    );
  }

  // Rendered as a plain function (not <NavList/>) so it never remounts and keeps
  // its collapse/search state stable across renders.
  function renderNav(onSelect?: () => void) {
    const q = navQuery.trim().toLowerCase();
    const matched = NAV.filter(n => !q || n.label.toLowerCase().includes(q));
    return (
      <nav aria-label="Admin sections" className="admin-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-4 space-y-1">
        {/* Quick filter */}
        <div className="px-1 pb-2">
          <div className="relative">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
              className="absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-faint pointer-events-none">
              <circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>
            </svg>
            <input
              ref={navSearchRef}
              value={navQuery}
              onChange={(e) => setNavQuery(e.target.value)}
              placeholder="Find a section…"
              className="w-full rounded-full border border-border bg-bg pl-8 pr-7 py-2 text-xs text-fg placeholder:text-fg-faint hover:border-border-strong focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent/15 transition-colors"
            />
            {!navQuery && <span className="absolute right-2 top-1/2 -translate-y-1/2 hidden lg:inline text-[9px] text-fg-faint">⌘K</span>}
            {navQuery && (
              <button onClick={() => setNavQuery("")} aria-label="Clear"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 text-fg-faint hover:text-fg p-0.5 rounded">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
              </button>
            )}
          </div>
        </div>

        {VIEW_GROUPS.map(g => {
          const items = matched.filter(n => n.group === g);
          if (items.length === 0) return null;
          const collapsed = !q && collapsedGroups.has(g);
          const groupActive = items.some(n => n.key === activeView);
          const headed = g !== "Start";
          return (
            <div key={g} className={headed ? "pt-2" : ""}>
              {headed && <button
                onClick={() => toggleGroup(g)}
                aria-expanded={!collapsed}
                className="w-full flex items-center gap-1.5 px-3 py-2 rounded-md text-fg-subtle hover:text-fg transition-colors"
              >
                <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"
                  className={`shrink-0 transition-transform duration-200 ${collapsed ? "-rotate-90" : ""}`}>
                  <path d="M6 9l6 6 6-6"/>
                </svg>
                <span className="font-mono text-[0.625rem] uppercase tracking-[0.16em]">{g}</span>
                {groupActive && <span className="w-1 h-1 rounded-full bg-accent shrink-0" />}
                <span className="ml-auto font-mono text-[0.625rem] tabular-nums text-fg-faint">{items.length}</span>
              </button>}
              {(!collapsed || !headed) && (
                <div className="mt-0.5 mb-1.5 space-y-px">
                  {items.map(n => {
                    const isActive = activeView === n.key;
                    return (
                      <button
                        key={n.key}
                        onClick={() => { activateView(n.key); setNavQuery(""); onSelect?.(); }}
                        aria-current={isActive ? "page" : undefined}
                        className={`group/i relative w-full flex items-center gap-2.5 pl-3 pr-2 py-2.5 rounded-full text-[0.8125rem] font-medium transition-colors text-left ${
                          isActive
                            ? "bg-accent text-accent-fg"
                            : "text-fg-muted hover:text-fg hover:bg-surface-raised"
                        }`}
                      >
                        <span className={`shrink-0 transition-colors ${isActive ? "" : "text-fg-faint group-hover/i:text-fg-muted"}`}>
                          <NavIcon navKey={n.key} />
                        </span>
                        <span className="truncate">{n.label}</span>
                        {n.route && (
                          <span className={`ml-auto shrink-0 rounded-full px-1.5 py-px font-mono text-[0.5625rem] uppercase tracking-[0.1em] ${
                            isActive ? "bg-accent-fg/15" : n.route === "Live" ? "border border-border text-fg-subtle" : "bg-surface-raised text-fg-subtle"
                          }`}>{n.route}</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}

        {q && matched.length === 0 && (
          <p className="px-3 py-6 text-[11px] text-fg-faint text-center">No sections match &ldquo;{navQuery}&rdquo;</p>
        )}
      </nav>
    );
  }

  return (
    // A fixed-height frame: the sidebar stays put and only the right-hand
    // working area scrolls (sticky toolbars and save rows stick inside it).
    <div className="h-dvh overflow-hidden bg-bg flex selection:bg-accent selection:text-accent-fg">

      {/* ── Mobile overlay ── */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/40 backdrop-blur-sm lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* ── Sidebar ── */}
      <aside className={`
        fixed inset-y-0 left-0 z-50 w-64 max-w-[88vw] flex flex-col bg-surface border-r border-border
        transition-transform duration-200 ease-in-out
        ${sidebarOpen ? "translate-x-0" : "-translate-x-full"}
        lg:translate-x-0 lg:static lg:z-auto lg:h-full
      `}>
        {/* Sidebar header */}
        <div className="flex items-center gap-3 px-4 py-4 border-b border-border shrink-0">
          <SeedAvatar size={36} />
          <div className="min-w-0 flex-1">
            <p className="display-serif text-[1.375rem] leading-none text-fg">Avocado</p>
            <p className="mt-1 font-mono text-[0.625rem] uppercase tracking-[0.16em] text-fg-subtle">Publishing desk</p>
          </div>
          <button
            onClick={() => setSidebarOpen(false)}
            className="ml-auto text-fg-faint hover:text-fg lg:hidden p-0.5 rounded-md hover:bg-surface-raised transition-colors"
            aria-label="Close sidebar"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
            </svg>
          </button>
        </div>

        {/* Nav items */}
        {renderNav(() => setSidebarOpen(false))}

        {/* Sidebar footer */}
        <div className="shrink-0 space-y-3 border-t border-border bg-surface-raised/35 px-4 pt-3" style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}>
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-fg">Publishing access</p>
              <p className="mt-0.5 truncate text-[10px] text-fg-subtle">{hasPat ? "GitHub connected" : "GitHub token required"}</p>
            </div>
            <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-1 font-mono text-[0.625rem] uppercase tracking-[0.1em] ${hasPat ? "bg-accent-light text-fg" : "border border-[var(--pit)]/40 text-[var(--pit)]"}`}>
              <span className={`size-1.5 rounded-full ${hasPat ? "bg-accent" : "bg-[var(--pit)]"}`} />
              {hasPat ? "Ready" : "Setup"}
            </span>
          </div>
          <AdminThemeControl />
          <Link href="/" className="flex items-center justify-between rounded-full border border-border bg-surface px-4 py-2.5 text-[11px] font-medium text-fg-muted transition-colors hover:border-border-strong hover:text-fg">
            View jayaremala.com
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="M7 17L17 7M7 7h10v10"/></svg>
          </Link>
        </div>
      </aside>

      {/* ── Main area ── */}
      <div className="flex-1 flex flex-col min-w-0 h-full">

        {/* Mobile top bar */}
        <header className="lg:hidden flex items-center gap-3 px-4 border-b border-border bg-surface/80 backdrop-blur-md shrink-0 sticky top-0 z-30" style={{ paddingTop: 'max(0.625rem, env(safe-area-inset-top))', paddingBottom: '0.625rem' }}>
          <button
            onClick={() => setSidebarOpen(true)}
            className="text-fg-muted hover:text-fg p-2 -ml-1 rounded-md hover:bg-surface-raised transition-colors"
            aria-label="Open sidebar"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <line x1="3" y1="6" x2="21" y2="6"/>
              <line x1="3" y1="12" x2="21" y2="12"/>
              <line x1="3" y1="18" x2="21" y2="18"/>
            </svg>
          </button>
          <div className="flex items-center gap-1.5 flex-1 min-w-0">
            <span className="w-1.5 h-1.5 rounded-full bg-accent shrink-0" />
            <p className="text-sm font-semibold text-fg truncate">{view.title}</p>
          </div>
          {lastUpdated && (
            <span className="text-[10px] text-fg-faint tabular-nums hidden sm:inline">
              {refreshing ? "Refreshing…" : secondsAgo < 10 ? "Just now" : `${secondsAgo}s ago`}
            </span>
          )}
          <button
            onClick={onRefresh}
            disabled={refreshing}
            className="p-1.5 rounded-md text-fg-faint hover:text-fg hover:bg-surface-raised transition-colors disabled:opacity-40"
            title="Refresh"
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
              className={refreshing ? "animate-spin" : ""}>
              <polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>
            </svg>
          </button>
          <span className="w-px h-4 bg-border shrink-0" />
          {/* GitHub status dot */}
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${hasPat ? "bg-accent" : "bg-[var(--pit)] animate-pulse"}`}
            title={hasPat ? "GitHub PAT connected" : "No GitHub PAT set"}
          />
          {/* View site */}
          <Link
            href="/"
            className="p-1.5 rounded-md text-fg-faint hover:text-fg hover:bg-surface-raised transition-colors"
            title="View site"
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>
              <polyline points="9 22 9 12 15 12 15 22"/>
            </svg>
          </Link>
          {/* Sign out */}
          <button
            onClick={onLogout}
            className="p-1.5 rounded-md text-fg-faint hover:text-[var(--pit)] hover:bg-surface-raised transition-colors"
            title="Sign out"
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/>
              <polyline points="16 17 21 12 16 7"/>
              <line x1="21" y1="12" x2="9" y2="12"/>
            </svg>
          </button>
        </header>

        {/* Desktop top bar */}
        <header className="hidden lg:flex items-center justify-between gap-4 px-8 py-3.5 border-b border-border bg-bg/85 backdrop-blur-md shrink-0 sticky top-0 z-10">
          <div className="flex items-center gap-1.5 text-sm min-w-0">
            <button type="button" onClick={() => activateView("desk")} className="text-fg-faint font-medium transition-colors hover:text-fg">Desk</button>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-fg-faint shrink-0">
              <polyline points="9 18 15 12 9 6"/>
            </svg>
            <span className="font-semibold text-fg truncate">{view.title}</span>
          </div>
          <div className="flex items-center gap-2">
            {lastUpdated && (
              <span className="text-[10px] text-fg-faint tabular-nums mr-0.5">
                {refreshing ? "Refreshing…" : secondsAgo < 10 ? "Just updated" : `Updated ${secondsAgo}s ago`}
              </span>
            )}
            <button
              onClick={onRefresh}
              disabled={refreshing}
              className="btn-avo-ghost inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-medium disabled:opacity-40"
            >
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
                className={refreshing ? "animate-spin" : ""}>
                <polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>
              </svg>
              Refresh
            </button>
            <span className="w-px h-4 bg-border shrink-0" />
            {/* GitHub PAT status */}
            <span
              className={`inline-flex items-center gap-1.5 font-mono text-[0.625rem] uppercase tracking-[0.12em] px-2 py-1.5 ${hasPat ? "text-fg-subtle" : "text-[var(--pit)]"}`}
              title={hasPat ? "GitHub PAT connected, editors ready" : "No GitHub PAT set, editors will not load"}
            >
              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${hasPat ? "bg-accent" : "bg-[var(--pit)] animate-pulse"}`} />
              {hasPat ? "GitHub ready" : "No GitHub token"}
            </span>
            <Link
              href="/"
              className="btn-avo-ghost inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-medium"
            >
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>
                <polyline points="9 22 9 12 15 12 15 22"/>
              </svg>
              View site
            </Link>
            <button
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-[11px] font-medium text-fg-muted transition-colors hover:border-[var(--pit)] hover:text-[var(--pit)]"
            >
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/>
                <polyline points="16 17 21 12 16 7"/>
                <line x1="21" y1="12" x2="9" y2="12"/>
              </svg>
              Sign out
            </button>
          </div>
        </header>

        {/* Content */}
        <main className="admin-main admin-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto">
          <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-7 px-4 py-6 sm:px-7 sm:py-8" style={{ paddingBottom: 'max(1.5rem, env(safe-area-inset-bottom))' }}>

        <div className="flex items-end justify-between gap-4 border-b border-border-strong pb-6">
          <div>
            <h1 className="display-serif display-md text-fg">{view.title}</h1>
            <p className="mt-2 max-w-[60ch] text-[0.9375rem] leading-relaxed text-fg-subtle">{view.description}</p>
          </div>
          {activeView === "analytics" && lastUpdated && (
            <p className="hidden sm:block text-[11px] text-fg-faint tabular-nums">Auto-refreshes every minute</p>
          )}
        </div>

        {/* Period tabs — analytics only */}
        {activeView === "analytics" && (
          <div className="w-full sm:w-fit">
            <div className="grid grid-cols-3 sm:flex gap-1 bg-surface rounded-full p-1 border border-border">
            {(["week", "month", "all"] as Period[]).map((p) => (
              <button
                key={p}
                onClick={() => setPeriod(p)}
                className={`px-3 sm:px-4 py-1.5 rounded-full text-xs font-medium transition-all text-center ${
                  period === p
                    ? "bg-accent text-accent-fg"
                    : "text-fg-muted hover:text-fg hover:bg-surface"
                }`}
              >
                {PERIOD_LABELS[p]}
              </button>
            ))}
            </div>
          </div>
        )}

        <Fragment key={activeView}>{view.render({ stats, period, activateView, hasPat })}</Fragment>




          </div>

          {/* Full-bleed: spans the whole working area, not just the content column. */}
          <AdminFooter githubReady={hasPat} />
        </main>
      </div>
    </div>
  );
}
