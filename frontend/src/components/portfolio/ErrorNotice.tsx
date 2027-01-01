"use client";

import Link from "next/link";
import PageShell from "@/components/portfolio/PageShell";

/**
 * What a visitor sees when a page throws: the page title block in the site's
 * voice, a retry, and a way out. Used by the portfolio's error.tsx and by the
 * root global-error.tsx.
 */
export default function ErrorNotice({ onRetry }: { onRetry: () => void }) {
  return (
    <PageShell
      title="This page didn't load"
      deck="Something on it broke while it was opening. Trying again usually fixes it, and the rest of the site still works."
      facts={["Error"]}
    >
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={onRetry}
          className="btn-avo inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-medium"
        >
          Try again
        </button>
        <Link
          href="/"
          className="btn-avo-ghost inline-flex items-center gap-1.5 rounded-full px-5 py-2.5 text-sm font-medium"
        >
          Back to the home page
        </Link>
      </div>
    </PageShell>
  );
}
