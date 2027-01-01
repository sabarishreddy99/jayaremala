/**
 * MDX for the admin's two GitHub writers (blog and lab): the one frontmatter
 * writer and reader, and the one preview renderer.
 */

export type MdxKind = "blog" | "lab";

export interface FrontmatterLink { label: string; url: string }
export type FrontmatterValue = string | string[] | FrontmatterLink[];

/**
 * A `---` block with one line per field, in the order given. A field set to
 * undefined is left out. JSON.stringify makes each value a YAML double-quoted
 * string that gray-matter reads back exactly, whatever characters it holds.
 */
export function buildFrontmatter(fields: Record<string, FrontmatterValue | undefined>): string {
  const q = (s: string) => JSON.stringify(s);
  const lines = ["---"];
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined) continue;
    if (typeof value === "string") lines.push(`${key}: ${q(value)}`);
    else if (value.length === 0) lines.push(`${key}: []`);
    else if (typeof value[0] === "string") lines.push(`${key}: [${(value as string[]).map(q).join(", ")}]`);
    else {
      lines.push(`${key}:`);
      for (const l of value as FrontmatterLink[]) lines.push(`  - label: ${q(l.label)}`, `    url: ${q(l.url)}`);
    }
  }
  lines.push("---");
  return lines.join("\n");
}

/** Reads the flat `key: value` frontmatter the blog writer produces. */
export function parseFrontmatter(raw: string): { meta: Record<string, string>; content: string } {
  if (!raw.startsWith("---")) return { meta: {}, content: raw };
  const end = raw.indexOf("\n---", 3);
  if (end === -1) return { meta: {}, content: raw };
  const fm = raw.slice(4, end);
  const body = raw.slice(end + 4).trimStart();
  const meta: Record<string, string> = {};
  for (const line of fm.split("\n")) {
    const colon = line.indexOf(":");
    if (colon === -1) continue;
    const key = line.slice(0, colon).trim();
    meta[key] = readYamlStr(line.slice(colon + 1).trim());
  }
  return { meta, content: body };
}

// The writer quotes values with JSON.stringify, which is also a valid YAML
// double-quoted string, so JSON.parse reads them back exactly. Hand-written
// values that are not JSON just lose their quotes.
function readYamlStr(v: string): string {
  if (v.startsWith('"')) {
    try { return JSON.parse(v); } catch { /* not JSON, fall through */ }
  }
  return v.replace(/^["']|["']$/g, "");
}

export function readYamlList(v: string): string[] {
  try {
    const list = JSON.parse(v);
    if (Array.isArray(list)) return list.map(String);
  } catch { /* unquoted YAML list, fall through */ }
  return v.replace(/^\[|\]$/g, "").split(",").map((t) => readYamlStr(t.trim())).filter(Boolean);
}

// ── Preview ──────────────────────────────────────────────────────────────────
// The preview is rendered with dangerouslySetInnerHTML, so every piece of
// author text is escaped before it meets markup, and only web, mail and
// relative URLs survive (browsers drop tabs and controls, so test without them).
//
// It renders inside the site's `.prose`, so plain markdown carries no styles of
// its own and looks as the published post does. The few inline styles left are
// for what the public page draws with a component (images, arch diagrams, lab
// components), set from the same design tokens.

function escHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function safeUrl(url: string): string {
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(url.replace(/[\u0000-\u0020]/g, ""))?.[1].toLowerCase();
  return escHtml(scheme && !["http", "https", "mailto"].includes(scheme) ? "#" : url);
}

const LABEL = "font-family:var(--font-mono);text-transform:uppercase;letter-spacing:0.1em";

// One pass: each match is built from escaped parts and never scanned again.
function inlineFmt(text: string): string {
  const re = /!\[([^\]]*)\]\(([^)"]+?)(?:\s+"([^"]+)")?\)|\*\*(.+?)\*\*|\*(.+?)\*|`([^`]+)`|\[(.+?)\]\((.+?)\)/g;
  let html = "";
  let last = 0;
  for (const m of text.matchAll(re)) {
    const [whole, alt, src, cap, bold, em, code, label, href] = m;
    html += escHtml(text.slice(last, m.index));
    if (src !== undefined) html += `<img src="${safeUrl(src)}" alt="${escHtml(alt)}" style="max-width:100%;vertical-align:middle;border-radius:var(--radius-chip);display:inline-block" />${cap ? ` <em style="font-size:0.82em;color:var(--fg-faint)">${escHtml(cap)}</em>` : ""}`;
    else if (bold !== undefined) html += `<strong>${inlineFmt(bold)}</strong>`;
    else if (em !== undefined) html += `<em>${inlineFmt(em)}</em>`;
    else if (code !== undefined) html += `<code>${escHtml(code)}</code>`;
    else html += `<a href="${safeUrl(href)}">${inlineFmt(label)}</a>`;
    last = m.index + whole.length;
  }
  return html + escHtml(text.slice(last));
}

// BlogImage's frame: full width, card corners, a faint italic caption.
function figure(src: string, alt: string, cap: string | undefined): string {
  return `<figure class="not-prose" style="margin:2rem 0;text-align:center"><div style="border-radius:var(--radius-card);overflow:hidden"><img src="${safeUrl(src)}" alt="${escHtml(alt)}" style="width:100%;height:auto;display:block" /></div>${cap ? `<figcaption style="margin-top:0.75rem;font-size:var(--text-micro);color:var(--fg-faint);font-style:italic">${escHtml(cap)}</figcaption>` : ""}</figure>`;
}

/**
 * An approximate render of the post body. Blog and lab share the markdown;
 * each adds the components its public page has. The lab shows ```arch blocks
 * as the dark architecture frame and its JSX components as labelled
 * placeholders; the real render happens on the live page.
 */
export function mdxToHTML(md: string, kind: MdxKind): string {
  const lines = md.split("\n");
  let html = "";
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.startsWith("```")) {
      const lang = line.slice(3).trim().split(/[\s{]/)[0] || "plaintext";
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].startsWith("```")) {
        codeLines.push(lines[i].replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"));
        i++;
      }
      if (kind === "lab" && lang === "arch") {
        html += `<pre style="background:var(--color-zinc-950);color:var(--color-zinc-300);padding:1rem 1.25rem;border-radius:var(--radius-panel);overflow-x:auto;font-size:var(--text-micro);line-height:1.65;border:1px solid var(--border);margin:1.5rem 0"><div style="font-size:var(--text-nano);color:var(--color-zinc-500);margin-bottom:0.5em;${LABEL}">architecture</div>${codeLines.join("\n")}</pre>`;
      } else {
        html += `<pre><div style="font-size:var(--text-pico);color:var(--fg-faint);margin-bottom:0.5em;font-family:var(--font-mono)">[Shiki highlights on publish, ${escHtml(lang)} block]</div>${codeLines.join("\n")}</pre>`;
      }
      i++; continue;
    }
    if (line.startsWith("#### ")) { html += `<h4>${inlineFmt(line.slice(5))}</h4>`; i++; continue; }
    if (line.startsWith("### "))  { html += `<h3>${inlineFmt(line.slice(4))}</h3>`; i++; continue; }
    if (line.startsWith("## "))   { html += `<h2>${inlineFmt(line.slice(3))}</h2>`; i++; continue; }
    if (line.startsWith("# "))    { html += `<h1>${inlineFmt(line.slice(2))}</h1>`; i++; continue; }
    if (line.startsWith("> "))    { html += `<blockquote><p>${inlineFmt(line.slice(2))}</p></blockquote>`; i++; continue; }
    if (line === "---" || (kind === "blog" && line.trim() === "<Divider />")) { html += `<hr />`; i++; continue; }
    if (/^[-*] /.test(line)) {
      let items = "";
      while (i < lines.length && /^[-*] /.test(lines[i])) { items += `<li>${inlineFmt(lines[i].slice(2))}</li>`; i++; }
      html += `<ul>${items}</ul>`; continue;
    }
    if (/^\d+\. /.test(line)) {
      let items = "";
      while (i < lines.length && /^\d+\. /.test(lines[i])) { items += `<li>${inlineFmt(lines[i].replace(/^\d+\. /, ""))}</li>`; i++; }
      html += `<ol>${items}</ol>`; continue;
    }
    // Paragraph spacing comes from `.prose p`, as on the published page.
    if (line.trim() === "") { i++; continue; }
    // BlogImage component, on one line or several
    if (kind === "blog" && line.trim().startsWith("<BlogImage")) {
      let fullTag = line;
      while (!fullTag.includes("/>") && i < lines.length - 1) { i++; fullTag += " " + lines[i]; }
      const src = fullTag.match(/src="([^"]+)"/)?.[1] ?? "";
      const alt = fullTag.match(/alt="([^"]*)"/)?.[1] ?? "";
      html += figure(src, alt, fullTag.match(/caption="([^"]*)"/)?.[1]);
      i++; continue;
    }
    // Standalone image line: ![alt](url) or ![alt](url "caption")
    const imgMatch = line.trim().match(/^!\[([^\]]*)\]\(([^)"]+?)(?:\s+"([^"]+)")?\)$/);
    if (imgMatch) {
      const [, alt, src, cap] = imgMatch;
      html += figure(src, alt, cap);
      i++; continue;
    }
    if (kind === "blog" && /^<\w/.test(line.trim()) && line.trim().endsWith("/>")) {
      html += `<code style="display:inline-block;margin:0.4em 0">${line.trim().replace(/</g, "&lt;").replace(/>/g, "&gt;")}</code><br />`;
      i++; continue;
    }
    // Lab JSX components (Status / Decision / Update / Stack / Metric), as placeholders
    if (kind === "lab" && /^<\w/.test(line.trim())) {
      const tag = line.trim().match(/^<(\w+)/)?.[1] ?? "Component";
      if (line.trim().endsWith("/>")) {
        html += `<div style="display:inline-block;background:var(--surface-raised);color:var(--fg-muted);border:1px solid var(--border);padding:0.25em 0.625em;border-radius:var(--radius-chip);font-size:var(--text-micro);font-family:var(--font-mono);margin:0.4em 0">⬡ ${tag}</div>`;
        i++; continue;
      }
      // Multi-line component block: collect until the closing tag
      const inner: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(`</${tag}`)) { inner.push(lines[i]); i++; }
      i++; // skip closing tag
      html += `<div style="margin:1rem 0;padding:0.25em 0 0.25em 1rem;border-left:1px solid var(--border)"><div style="font-size:var(--text-nano);color:var(--fg-faint);margin-bottom:0.3em;${LABEL}">⬡ ${tag}</div><div style="color:var(--fg-muted)">${inner.map((l) => inlineFmt(l)).join("<br />")}</div></div>`;
      continue;
    }
    html += `<p>${inlineFmt(line)}</p>`;
    i++;
  }
  return html;
}
