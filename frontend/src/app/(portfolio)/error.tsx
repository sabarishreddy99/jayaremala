"use client";

import ErrorNotice from "@/components/portfolio/ErrorNotice";

/** A portfolio page threw while rendering. Nav and footer stay; the page
 *  area shows the notice. `reset` re-renders the page: on a static export
 *  there is nothing on a server to fetch again. */
export default function PortfolioError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <ErrorNotice onRetry={reset} />;
}
