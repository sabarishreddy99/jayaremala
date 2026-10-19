"use client";

import { useId, useMemo, useState } from "react";
import ScrollReveal from "@/components/ui/ScrollReveal";

interface SourceLink { label: string; url: string }
interface Project {
  title: string;
  description: string;
  tags: string[];
  featured?: boolean;
  award?: string | boolean;
  note?: string;
  sourceLinks?: SourceLink[];
}

/** Printed-object faces, as on the home page's role and build cards. */
const FACES = ["skin", "paper", "flesh"] as const;
/** Tech chips shown before "More": enough to cover most projects, short enough for one or two lines. */
const TOP_TAGS = 8;
/** Tech shown on a card before "+N". */
const CARD_TECH = 4;

// ── Description → blocks ─────────────────────────────────────────────────────
// projects.json descriptions are plain text: paragraphs separated by blank
// lines, numbered lists as "1. …" lines, and a short lead-in line ("What
// inspired it?") right before a list. The first paragraph is the card's
// summary; the rest opens under "Read more".

type Block =
  | { kind: "p"; text: string }
  | { kind: "label"; text: string }
  | { kind: "ol"; items: string[] };

const NUMBERED = /^\s*\d+[.)]\s+/;

function toBlocks(description: string): Block[] {
  const lines = description.split("\n").map((l) => l.trim());
  const blocks: Block[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    if (NUMBERED.test(line)) {
      const prev = blocks[blocks.length - 1];
      const item = line.replace(NUMBERED, "");
      if (prev?.kind === "ol") prev.items.push(item);
      else blocks.push({ kind: "ol", items: [item] });
      continue;
    }
    const nextIsList = NUMBERED.test(lines[i + 1] ?? "");
    if (nextIsList && line.length <= 60) blocks.push({ kind: "label", text: line.replace(/\.$/, "") });
    else blocks.push({ kind: "p", text: line });
  }
  return blocks;
}

/** Summary clamps at three lines; past roughly this length there is more to read. */
const SUMMARY_CLAMP_CHARS = 210;
/** A note up to this long is a one-line status on the card; longer is a story for "Read more". */
const SHORT_NOTE_CHARS = 90;

function ProjectCard({ project, face }: { project: Project; face: (typeof FACES)[number] }) {
  const [open, setOpen] = useState(false);
  const detailId = useId();
  const note = project.note?.trim() ?? "";
  const shortNote = note.length > 0 && note.length <= SHORT_NOTE_CHARS ? note : "";
  const [summary, ...rest] = useMemo(() => {
    const blocks = toBlocks(project.description);
    if (note.length > SHORT_NOTE_CHARS) blocks.push({ kind: "p", text: note });
    return blocks;
  }, [project.description, note]);
  const summaryText = summary?.kind === "p" ? summary.text : project.description;
  const hasMore = rest.length > 0 || summaryText.length > SUMMARY_CLAMP_CHARS;
  const award = typeof project.award === "string" ? project.award : null;
  const tech = project.tags.slice(0, CARD_TECH);
  const moreTech = project.tags.length - tech.length;

  return (
    <article data-face={face} className="role-card project-card flex h-full flex-col">
      <h2 className="display-serif text-2xl leading-tight text-balance">{project.title}</h2>

      <p className={`mt-3 text-body leading-relaxed opacity-85 ${open ? "" : "line-clamp-3"}`}>{summaryText}</p>

      {hasMore && (
        <div id={detailId} hidden={!open} className="project-detail mt-4 space-y-3 text-body leading-relaxed opacity-85">
          {rest.map((b, i) =>
            b.kind === "ol" ? (
              <ol key={i} className="list-decimal space-y-1.5 pl-5 marker:font-mono marker:text-micro marker:opacity-70">
                {b.items.map((it, j) => <li key={j} className="pl-1">{it}</li>)}
              </ol>
            ) : b.kind === "label" ? (
              <h3 key={i} className="pt-2 text-sm font-semibold opacity-100">{b.text}</h3>
            ) : (
              <p key={i}>{b.text}</p>
            ),
          )}
        </div>
      )}

      <p className="mt-5 font-mono text-micro tracking-[0.04em] opacity-70">
        {tech.join(" · ")}
        {moreTech > 0 && <span> · +{moreTech}</span>}
      </p>

      {shortNote && <p className="mt-2 text-sm italic opacity-75">{shortNote}</p>}

      {/* Foot: the award, the way in, and the links, pinned to the bottom so
          every card in a row ends on the same line. */}
      <div className="mt-auto pt-5">
        {award && (
          <p className="mb-3 inline-flex items-center gap-1.5 text-sm font-semibold">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M8 21h8M12 17v4M6 4h12v5a6 6 0 0 1-12 0zM6 6H3v2a3 3 0 0 0 3 3M18 6h3v2a3 3 0 0 0-3 3" /></svg>
            {award}
          </p>
        )}
        <div className="project-foot flex flex-wrap items-center gap-x-5 gap-y-1 border-t pt-3">
          {hasMore && (
            <button
              type="button"
              onClick={() => setOpen((o) => !o)}
              aria-expanded={open}
              aria-controls={detailId}
              className="project-link -my-2 inline-flex min-h-11 items-center gap-1 text-sm font-semibold"
            >
              {open ? "Show less" : "Read more"}
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden className={`transition-transform duration-300 ${open ? "rotate-180" : ""}`}><path d="M6 9l6 6 6-6" /></svg>
            </button>
          )}
          {project.sourceLinks?.map((link) => (
            <a
              key={link.url}
              href={link.url}
              target="_blank"
              rel="noopener noreferrer"
              className="project-link -my-2 inline-flex min-h-11 items-center gap-1 text-sm font-medium"
            >
              {link.label}
              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden><path d="M7 17L17 7M17 7H7M17 7v10" /></svg>
              <span className="sr-only">(opens in a new tab)</span>
            </a>
          ))}
        </div>
      </div>
    </article>
  );
}

function Chip({ active, onClick, children, count }: { active: boolean; onClick: () => void; children: React.ReactNode; count?: number }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`inline-flex min-h-9 items-center gap-1.5 rounded-chip border px-3 text-xs font-medium transition-colors duration-150 ${
        active
          ? "border-fg bg-fg text-bg"
          : "border-border bg-surface text-fg-subtle hover:border-border-strong hover:text-fg"
      }`}
    >
      {children}
      {count !== undefined && <span className={`font-mono text-nano tabular-nums ${active ? "opacity-70" : "text-fg-faint"}`}>{count}</span>}
    </button>
  );
}

export default function ProjectsGrid({ projects }: { projects: Project[] }) {
  const [query, setQuery] = useState("");
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [allTags, setAllTags] = useState(false);

  // Most-used tech first, so the short list is the useful one.
  const tags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of projects) for (const t of p.tags) counts.set(t, (counts.get(t) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [projects]);
  const shownTags = allTags ? [...tags] : tags.slice(0, TOP_TAGS);
  // A selected tag from the long tail stays visible after "Fewer".
  if (activeTag && !shownTags.some(([t]) => t === activeTag)) {
    const hit = tags.find(([t]) => t === activeTag);
    if (hit) shownTags.push(hit);
  }

  const q = query.toLowerCase().trim();
  const filtered = projects
    .map((p, i) => ({ p, face: FACES[i % FACES.length] }))
    .filter(({ p }) => {
      const matchesTag = !activeTag || p.tags.includes(activeTag);
      const matchesQuery =
        !q ||
        p.title.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.tags.some((t) => t.toLowerCase().includes(q));
      return matchesTag && matchesQuery;
    });

  return (
    <div>
      <div className="mb-rhythm space-y-4">
        <label className="flex max-w-xl items-center gap-2.5 rounded-chip border border-border bg-bg px-3.5 transition-colors focus-within:border-accent">
          <svg className="shrink-0 text-fg-faint" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
            <circle cx="11" cy="11" r="8" /><path d="M21 21l-4.35-4.35" />
          </svg>
          <span className="sr-only">Search projects</span>
          <input
            type="search"
            placeholder="Search by name, tech or keyword"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="min-h-11 w-full bg-transparent text-base text-fg outline-none placeholder:text-fg-faint sm:text-sm [&::-webkit-search-cancel-button]:hidden"
          />
          {query && (
            <button type="button" onClick={() => setQuery("")} className="-mr-2 grid size-9 shrink-0 place-items-center text-fg-faint transition-colors hover:text-fg" aria-label="Clear search">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden><path d="M18 6L6 18M6 6l12 12" /></svg>
            </button>
          )}
        </label>

        {tags.length > 1 && (
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter by technology">
            <Chip active={!activeTag} onClick={() => setActiveTag(null)} count={projects.length}>All</Chip>
            {shownTags.map(([tag, count]) => (
              <Chip key={tag} active={activeTag === tag} onClick={() => setActiveTag(activeTag === tag ? null : tag)} count={count}>
                {tag}
              </Chip>
            ))}
            {tags.length > TOP_TAGS && (
              <button
                type="button"
                onClick={() => setAllTags((v) => !v)}
                aria-expanded={allTags}
                className="inline-flex min-h-9 items-center px-2 text-xs font-medium text-fg-muted underline decoration-border-strong underline-offset-4 transition-colors hover:text-fg hover:decoration-fg"
              >
                {allTags ? "Fewer" : `${tags.length - TOP_TAGS} more`}
              </button>
            )}
          </div>
        )}
      </div>

      <p className="sr-only" aria-live="polite">{filtered.length} of {projects.length} projects shown</p>

      {filtered.length === 0 ? (
        <div className="border-y border-border py-10 text-center">
          <p className="text-body text-fg-subtle">
            Nothing matches{query ? ` “${query}”` : ""}{activeTag ? ` in ${activeTag}` : ""}.
          </p>
          <button
            type="button"
            onClick={() => { setQuery(""); setActiveTag(null); }}
            className="mt-3 min-h-11 text-sm font-medium text-fg underline decoration-border-strong underline-offset-4 hover:decoration-fg"
          >
            Show every project
          </button>
        </div>
      ) : (
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3 lg:gap-7">
          {filtered.map(({ p, face }, i) => (
            <ScrollReveal key={p.title} delay={Math.min((i % 3) * 80, 160)} className="flex [&>*]:flex-1">
              <ProjectCard project={p} face={face} />
            </ScrollReveal>
          ))}
        </div>
      )}
    </div>
  );
}
