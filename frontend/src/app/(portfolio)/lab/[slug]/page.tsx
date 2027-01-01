import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { MDXRemote } from "next-mdx-remote/rsc";
import Link from "next/link";
import rehypeSlug from "rehype-slug";
import { getAllLabSlugs, getLabEntryBySlug, LabStatus } from "@/lib/content/lab";
import { getMergedLabEntries } from "@/lib/content/merged";
import { fetchBuildContent } from "@/lib/content/buildApi";
import { extractHeadings } from "@/lib/content/headings";
import type { LabLink, LabMeta } from "@/lib/content/lab";
import { labMDXComponents } from "@/components/lab/LabMDXComponents";
import { TableOfContents, MobileTOC } from "@/components/blog/TableOfContents";
import FontSizeControl from "@/components/blog/FontSizeControl";
import BlogSwitcher from "@/components/blog/BlogSwitcher";
import ProseReveal from "@/components/blog/ProseReveal";
import { LiveBody, LiveText } from "@/components/blog/LivePost";
import type { ApiLabEntry } from "@/lib/api/content";

type Props = { params: Promise<{ slug: string }> };

const STATUS_STYLES: Record<LabStatus, { dot: string; text: string; bg: string; label: string }> = {
  active:  { dot: "bg-accent animate-pulse", text: "text-accent", bg: "bg-accent-light border-accent/30", label: "Active" },
  shipped: { dot: "bg-fg",                text: "text-fg-muted",   bg: "bg-surface-raised border-border-strong",   label: "Shipped" },
  paused:  { dot: "bg-fg-faint",                 text: "text-fg-subtle",     bg: "bg-surface border-border",     label: "Paused" },
};

/** A lab entry as the page shows it, from either source: an MDX file, or an
 *  entry written in the admin (content API), whose text re-reads the API live. */
type LabView = {
  slug: string;
  title: string;
  description: string;
  status: LabStatus;
  startedAt: string;
  updatedAt: string;
  tech: string[];
  links?: LabLink[];
  /** The markdown, for the table of contents. */
  content: string;
  body: ReactNode;
  live: boolean;
};

function LabEntryView({ entry, allEntries }: { entry: LabView; allEntries: LabMeta[] }) {
  const text = (field: "title" | "description", value: string) =>
    entry.live ? <LiveText kind="lab" slug={entry.slug} field={field} initial={value} /> : value;
  const s = STATUS_STYLES[entry.status] ?? STATUS_STYLES.active;
  const idx = allEntries.findIndex((e) => e.slug === entry.slug);
  const prev = allEntries[idx + 1] ?? null;
  const next = allEntries[idx - 1] ?? null;

  const switcherEntries = allEntries.map((e) => ({
    slug: e.slug,
    title: e.title,
    date: e.updatedAt,
  }));

  const headings = extractHeadings(entry.content);

  return (
    <div className="mx-auto w-full max-w-3xl lg:max-w-[68rem] px-gutter py-section">
      <div className="flex items-center justify-between mb-10">
        <Link
          href="/lab"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-accent hover:text-accent-hover transition-colors"
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            <path d="M19 12H5M12 19l-7-7 7-7"/>
          </svg>
          Lab
        </Link>
        {/* Desktop: switcher in breadcrumb row */}
        <div className="hidden sm:block">
          <BlogSwitcher
            posts={switcherEntries}
            currentSlug={entry.slug}
            label="Browse"
            listTitle="All entries"
            basePath="/lab"
          />
        </div>
      </div>

      <div className="lg:flex lg:gap-14 lg:items-start">
        <div className="flex-1 min-w-0">
          <article>
            <header className="mb-10 pb-8 border-b border-border">
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 mb-3">
                <div className="flex flex-wrap items-center gap-3">
                  <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-sm border text-nano font-semibold ${s.bg} ${s.text}`}>
                    <span className={`w-1.5 h-1.5 rounded-full ${s.dot}`} />
                    {s.label}
                  </span>
                  <span className="text-micro text-fg-faint">started {entry.startedAt}</span>
                  <span className="text-fg-faint/40 select-none" aria-hidden>·</span>
                  <span className="text-micro text-fg-faint">updated {entry.updatedAt}</span>
                </div>
                <FontSizeControl />
              </div>

              <h1 className="display-serif display-lg text-fg leading-[1.05] text-balance mb-4">
                {text("title", entry.title)}
              </h1>
              <p className="voice-serif mb-5 max-w-[56ch] text-lg leading-relaxed text-fg-muted sm:text-xl">{text("description", entry.description)}</p>

              {/* Eight tags up front; the rest wait behind "+N more" so a long
                  stack never pushes the article below the fold on a phone. */}
              <div className="flex flex-wrap gap-1.5">
                {entry.tech.length > 8 && (
                  <details className="group order-last w-full">
                    <summary className="inline-flex cursor-pointer list-none items-center rounded-sm border border-dashed border-border-strong px-2.5 py-1 font-mono text-micro text-fg-subtle transition-colors hover:text-fg [&::-webkit-details-marker]:hidden">
                      <span className="group-open:hidden">+{entry.tech.length - 8} more</span>
                      <span className="hidden group-open:inline">Show fewer</span>
                    </summary>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {entry.tech.slice(8).map((t) => (
                        <span key={t} className="rounded-sm bg-surface-raised px-2.5 py-1 text-micro font-mono font-medium text-fg-muted border border-border">
                          {t}
                        </span>
                      ))}
                    </div>
                  </details>
                )}
                {entry.tech.slice(0, 8).map((t) => (
                  <span key={t} className="rounded-sm bg-surface-raised px-2.5 py-1 text-micro font-mono font-medium text-fg-muted border border-border">
                    {t}
                  </span>
                ))}
                {entry.links?.map((link) => (
                  <a
                    key={link.label}
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-sm bg-accent-light border border-accent/30 px-2.5 py-1 text-micro font-medium text-accent hover:border-accent/60 transition-colors inline-flex items-center gap-1"
                  >
                    {link.label}
                    <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                      <path d="M7 17L17 7M17 7H7M17 7v10"/>
                    </svg>
                  </a>
                ))}
              </div>

              {/* Mobile: switcher below heading where dropdown has room to open */}
              <div className="sm:hidden mt-4">
                <BlogSwitcher
                  posts={switcherEntries}
                  currentSlug={entry.slug}
                  label="Browse"
                  listTitle="All entries"
                  basePath="/lab"
                />
              </div>
            </header>

            {/* Mobile TOC — collapsible, before content */}
            <MobileTOC headings={headings} />

            <ProseReveal
              className="prose max-w-none font-[family-name:var(--font-blog)] leading-[1.85]"
              style={{ fontSize: "var(--blog-font-size, var(--text-base))" }}
            >
              {entry.body}
            </ProseReveal>
          </article>

          <div className="mt-16 pt-8 border-t border-border">
            <div className="grid grid-cols-2 gap-4">
              {prev ? (
                <Link
                  href={`/lab/${prev.slug}`}
                  className="group flex flex-col gap-1 p-4 rounded-xl border border-border hover:border-border-strong bg-surface hover:bg-surface-raised transition-all"
                >
                  <span className="inline-flex items-center gap-1 text-nano font-semibold uppercase tracking-widest text-fg-faint group-hover:text-fg-subtle transition-colors">
                    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                      <path d="M19 12H5M12 19l-7-7 7-7"/>
                    </svg>
                    Previous
                  </span>
                  <span className="text-sm font-medium text-fg-muted group-hover:text-fg transition-colors leading-snug line-clamp-2">
                    {prev.title}
                  </span>
                  <span className="text-nano text-fg-faint">updated {prev.updatedAt}</span>
                </Link>
              ) : <div />}

              {next ? (
                <Link
                  href={`/lab/${next.slug}`}
                  className="group flex flex-col gap-1 p-4 rounded-xl border border-border hover:border-border-strong bg-surface hover:bg-surface-raised transition-all text-right"
                >
                  <span className="inline-flex items-center justify-end gap-1 text-nano font-semibold uppercase tracking-widest text-fg-faint group-hover:text-fg-subtle transition-colors">
                    Next
                    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                      <path d="M5 12h14M12 5l7 7-7 7"/>
                    </svg>
                  </span>
                  <span className="text-sm font-medium text-fg-muted group-hover:text-fg transition-colors leading-snug line-clamp-2">
                    {next.title}
                  </span>
                  <span className="text-nano text-fg-faint">updated {next.updatedAt}</span>
                </Link>
              ) : <div />}
            </div>

            <div className="mt-6 text-center">
              <Link
                href="/lab"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-fg-faint hover:text-accent transition-colors"
              >
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                  <path d="M19 12H5M12 19l-7-7 7-7"/>
                </svg>
                Back to all entries
              </Link>
            </div>
          </div>
        </div>

        {/* Desktop TOC sidebar */}
        {headings.length >= 2 && (
          <aside className="hidden lg:block w-52 shrink-0 sticky top-24 self-start">
            <TableOfContents headings={headings} />
          </aside>
        )}
      </div>
    </div>
  );
}

export async function generateStaticParams() {
  const slugs = new Set(getAllLabSlugs());
  // Filesystem slugs are the baseline; the API adds admin-created entries.
  const apiEntries = (await fetchBuildContent<{ slug: string }[]>("/content/lab")) ?? [];
  for (const e of apiEntries) slugs.add(e.slug);
  return Array.from(slugs).map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: Props) {
  const { slug } = await params;
  const entry = getLabEntryBySlug(slug);
  if (entry) return { title: `${entry.title} · Lab | Jaya Sabarish Reddy Remala` };

  const apiEntry = await fetchBuildContent<ApiLabEntry>(`/content/lab/${slug}`);
  return apiEntry ? { title: `${apiEntry.title} · Lab | Jaya Sabarish Reddy Remala` } : {};
}

export default async function LabEntryPage({ params }: Props) {
  const { slug } = await params;
  const entry = getLabEntryBySlug(slug);

  // Build merged entry list once — used for switcher and prev/next
  const allEntries = await getMergedLabEntries();

  // If not an MDX entry, try the content API (admin-created entry)
  if (!entry) {
    const apiEntry = await fetchBuildContent<ApiLabEntry>(`/content/lab/${slug}`);
    if (!apiEntry) notFound();
    const view: LabView = {
      slug: apiEntry.slug,
      title: apiEntry.title,
      description: apiEntry.description,
      status: apiEntry.status,
      startedAt: apiEntry.started_at,
      updatedAt: apiEntry.updated_at,
      tech: apiEntry.tech,
      links: apiEntry.links,
      content: apiEntry.content,
      body: <LiveBody kind="lab" slug={apiEntry.slug} initial={apiEntry.content} />,
      live: true,
    };
    return <LabEntryView entry={view} allEntries={allEntries} />;
  }

  const view: LabView = {
    ...entry,
    slug,
    body: (
      <MDXRemote
        source={entry.content}
        components={labMDXComponents}
        options={{ mdxOptions: { rehypePlugins: [rehypeSlug] } }}
      />
    ),
    live: false,
  };
  return <LabEntryView entry={view} allEntries={allEntries} />;
}
