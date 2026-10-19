import type { ReactNode } from "react";

/**
 * The one frame every portfolio index page sits in. Breadcrumbs import the
 * same width so the trail, the title and the content share a left edge on
 * every page (they used to drift by up to 64px between pages).
 */
export const PAGE_FRAME = "max-w-4xl lg:max-w-5xl xl:max-w-6xl 2xl:max-w-7xl px-gutter xl:px-8";

/**
 * Page title block: a Garamond title (the author speaking), the gradient
 * column rule from the home chapters, an optional deck, and the page's counts
 * as one mono line (the machine reporting what the build knows).
 */
export default function PageShell({
  title,
  deck,
  facts,
  children,
}: {
  title: string;
  deck?: ReactNode;
  /** Short measured facts, e.g. "8 projects". Rendered dot-separated in mono. */
  facts?: ReactNode[];
  children: ReactNode;
}) {
  const shown = facts?.filter(Boolean) ?? [];
  return (
    <div className={`mx-auto w-full ${PAGE_FRAME} py-section`}>
      <header className="mb-rhythm">
        <h1 className="display-serif display-lg text-balance text-fg">{title}</h1>
        <div className="chapter-rule ink-rule mt-4 max-w-md" aria-hidden />
        {deck && (
          <p className="mt-5 max-w-[62ch] text-lead leading-relaxed text-fg-subtle text-pretty">{deck}</p>
        )}
        {shown.length > 0 && (
          <p className="mt-4 flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-micro uppercase tracking-[0.16em] text-fg-subtle tabular-nums">
            {shown.map((f, i) => (
              <span key={i} className="inline-flex items-center gap-2.5">
                {i > 0 && <span aria-hidden className="text-fg-faint">·</span>}
                {f}
              </span>
            ))}
          </p>
        )}
      </header>
      {children}
    </div>
  );
}
