"use client";

import { useReingest } from "@/lib/admin/useReingest";

// ── Reingest panel ─────────────────────────────────────────────────────────────

const TYPE_LABEL: Record<string, string> = {
  lab: "Lab", case_study: "Case studies", experience: "Experience", profile: "Profile & stories",
  faq: "FAQ", gallery: "Gallery", project: "Projects", site: "Site pages", quote: "Quotes",
  education: "Education", blog: "Blog", skills: "Skills", testimonial: "Testimonials",
  app: "Apps", spotlights: "Spotlights",
};

export function ReingestPanel() {
  const { running, result, error, finishedAt, run } = useReingest();

  return (
    <div className="rounded-card border border-border bg-surface p-5 sm:p-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h2 className="display-serif text-[1.375rem] leading-tight text-fg">Avocado&apos;s knowledge base</h2>
          <p className="mt-1.5 max-w-[62ch] text-[0.8125rem] leading-relaxed text-fg-muted">
            Avocado keeps itself current: <strong className="font-semibold text-fg">Live</strong> edits are indexed the moment
            you save, and <strong className="font-semibold text-fg">GitHub</strong> edits once their deploy finishes (a few
            minutes after &ldquo;Publish all&rdquo;). Sync now if something still looks out of date.
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-stretch gap-1.5 sm:items-end">
          <button
            onClick={() => run()}
            disabled={running}
            className="btn-avo inline-flex items-center justify-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold"
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
              className={running ? "animate-spin" : ""}>
              <path d="M23 4v6h-6M1 20v-6h6"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>
            </svg>
            {running ? "Syncing…" : "Sync now"}
          </button>
          <button
            onClick={() => run({ full: true })}
            disabled={running}
            title="Re-embed every document. About a minute; Avocado keeps answering meanwhile."
            className="text-center text-xs font-medium text-fg-subtle underline decoration-border-strong underline-offset-4 transition-colors hover:text-fg disabled:opacity-40 sm:text-right"
          >
            Full re-embed
          </button>
        </div>
      </div>

      {result && (
        <div className="mt-5 rounded-xl border border-accent/40 bg-accent-light px-4 py-3">
          <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[0.8125rem] text-fg">
            <span className="font-semibold">
              {result.added + result.updated + result.deleted === 0 ? "Already up to date" : "Synced"}
              {finishedAt && <span className="font-normal text-fg-subtle"> · {finishedAt.toLocaleTimeString()}</span>}
            </span>
            <span className="font-mono text-[0.75rem] tabular-nums text-fg-muted">
              {result.added} new · {result.updated} updated · {result.deleted} removed · {result.total} documents
            </span>
          </p>
          {result.by_type && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {Object.entries(result.by_type).map(([type, n]) => (
                <span key={type} className="inline-flex items-center gap-1.5 rounded-full bg-surface px-2.5 py-0.5 text-[0.6875rem] text-fg-muted">
                  {TYPE_LABEL[type] ?? type}
                  <span className="font-mono tabular-nums text-fg">{n}</span>
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {error && (
        <p role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-[0.8125rem] text-rose-700 dark:border-rose-800 dark:bg-rose-950/30 dark:text-rose-400">{error}</p>
      )}
    </div>
  );
}
