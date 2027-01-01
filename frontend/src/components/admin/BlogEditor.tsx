"use client";

import { useEffect, useRef, useState } from "react";
import { API_BASE_URL } from "@/lib/api/client";
import { useLoadOnMount, useNow } from "@/lib/hooks";
import { takePendingWrite } from "@/lib/admin/openInWriter";
import { buildFrontmatter, mdxToHTML, parseFrontmatter, readYamlList } from "@/lib/admin/mdx";
import { github, GitHubError } from "@/lib/admin/github";
import { getAdminToken, getPat, setPat } from "@/lib/admin/tokens";

/** Editor toolbars are data: each button says what to insert, and the click
 *  handler supplies the insert functions (which read the textarea ref) — so no
 *  ref-reading closure is created during render. */
type EditorTools = {
  inline: (before: string, after: string, placeholder: string) => void;
  block: (template: string, caretOffset?: number) => void;
};

// ── Blog Editor ───────────────────────────────────────────────────────────────

function todayISO(): string { return new Date().toISOString().slice(0, 10); }

function slugify(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9\s-]/g, "").trim().replace(/\s+/g, "-").replace(/-+/g, "-");
}

// ── Format guide data ─────────────────────────────────────────────────────────

const FORMAT_GUIDE: { heading: string; items: { label: string; syntax: string; note?: string }[] }[] = [
  {
    heading: "Headings",
    items: [
      { label: "Section (H2)",        syntax: "## My Section",              note: "Large, underlined with border. Use for major sections." },
      { label: "Sub-section (H3)",    syntax: "### Sub-section",            note: "Medium weight. No border. Use inside an H2 section." },
      { label: "Label (H4)",          syntax: "#### Label",                 note: "Rendered uppercase small-caps in muted color. Use for field labels." },
    ],
  },
  {
    heading: "Text Formatting",
    items: [
      { label: "Bold",         syntax: "**bold text**" },
      { label: "Italic",       syntax: "*italic text*" },
      { label: "Strikethrough",syntax: "~~crossed out~~" },
      { label: "Inline code",  syntax: "`code snippet`",  note: "Renders with pink monospace styling." },
      { label: "Link",         syntax: "[link text](https://url.com)" },
      { label: "Internal link",syntax: "[anchor text](/blog/slug)",  note: "No domain needed for same-site links." },
    ],
  },
  {
    heading: "Lists",
    items: [
      { label: "Bullet list",  syntax: "- First item\n- Second item\n  - Nested item",  note: "Indent 2 spaces to nest." },
      { label: "Numbered list",syntax: "1. First\n2. Second\n3. Third",                 note: "Numbers auto-increment. You can use 1. 1. 1. too." },
    ],
  },
  {
    heading: "Blockquote",
    items: [
      { label: "Quote",        syntax: "> This is a pull quote or highlighted note.",  note: "Renders with indigo left border and background." },
    ],
  },
  {
    heading: "Code Blocks (Shiki, syntax highlighted)",
    items: [
      { label: "Python",      syntax: "```python\ndef hello():\n    return 'hi'\n```" },
      { label: "TypeScript",  syntax: "```typescript\nconst greet = (name: string) => `Hi ${name}`\n```" },
      { label: "JavaScript",  syntax: "```javascript\nconst x = 42\n```" },
      { label: "Bash / Shell",syntax: "```bash\nnpm install && npm run dev\n```" },
      { label: "JSON",        syntax: "```json\n{ \"key\": \"value\" }\n```" },
      { label: "SQL",         syntax: "```sql\nSELECT * FROM users WHERE id = 1;\n```" },
      { label: "YAML",        syntax: "```yaml\nname: Jaya\nrole: engineer\n```" },
      { label: "Go",          syntax: "```go\nfunc main() { fmt.Println(\"hi\") }\n```" },
      { label: "Rust",        syntax: "```rust\nfn main() { println!(\"hi\"); }\n```" },
      { label: "No language", syntax: "```\nPlain text / pseudocode block\n```",
        note: "Falls back to 'plaintext', still renders with copy button and correct block style." },
      { label: "File title tab", syntax: "```python title=\"rag_pipeline.py\"\ndef query(q: str) -> str:\n    return chain.invoke(q)\n```",
        note: "Adds a filename tab above the block. Works with any language." },
      { label: "Line highlighting", syntax: "```python {2,4-6}\ndef process():\n    result = compute()   # ← line 2 highlighted\n    validate(result)\n    cache(result)        # ← lines 4-6 highlighted\n    log(result)\n    return result\n```",
        note: "Use {n} for a single line, {n,m} for multiple lines, {n-m} for a range. Renders with indigo left border accent." },
      { label: "Word / token highlight", syntax: "```python /return/\ndef hello(): return 'hi'\ndef world(): return 'world'\n```",
        note: "Wrap the target token in /slashes/ right after the language identifier. Every occurrence in the block gets highlighted. Use different patterns with /a/ /b/ for multi-colour." },
      { label: "Title + line highlight", syntax: "```typescript title=\"server.ts\" {3}\nimport express from 'express'\nconst app = express()\napp.listen(3000)   // ← highlighted\n```",
        note: "title= and {lines} can be combined freely on the same opening fence." },
    ],
  },
  {
    heading: "Table",
    items: [
      { label: "Basic table", syntax: "| Column A | Column B | Column C |\n|----------|----------|----------|\n| Cell 1   | Cell 2   | Cell 3   |\n| Cell 4   | Cell 5   | Cell 6   |",
        note: "Pipe-separated. Header row required. Align separators don't need to be equal width." },
      { label: "Right-align col", syntax: "| Name   | Score |\n|--------|------:|\n| Alice  |    98 |\n| Bob    |    87 |",
        note: "Append : to the right of the separator line to right-align that column." },
    ],
  },
  {
    heading: "Divider",
    items: [
      { label: "Section break",  syntax: "<Divider />",  note: "Renders a decorative horizontal rule with spacing. Prefer this over --- inside MDX." },
    ],
  },
  {
    heading: "Callout Boxes",
    items: [
      { label: "Info",    syntax: '<Callout type="info" title="Good to know">\nYour informational note here.\n</Callout>',
        note: "Blue. Use for helpful context or background info." },
      { label: "Tip",     syntax: '<Callout type="tip" title="Pro tip">\nA shortcut or best practice.\n</Callout>',
        note: "Green. Use for actionable advice." },
      { label: "Warning", syntax: '<Callout type="warning" title="Watch out">\nSomething important not to miss.\n</Callout>',
        note: "Amber. Use for gotchas, caveats, or breaking changes." },
      { label: "Quote",   syntax: '<Callout type="quote" title="Quote">\nA memorable quote or key takeaway.\n</Callout>',
        note: "Indigo. Use for pull-quotes or highlighted conclusions." },
    ],
  },
  {
    heading: "Images",
    items: [
      { label: "Basic",             syntax: "![Alt text](/blog/filename.jpg)",
        note: "Put images in frontend/public/blog/, reference with /blog/ prefix." },
      { label: "With caption",      syntax: '![Alt text](/blog/filename.jpg "Caption shown below")',
        note: "Title attribute becomes the caption text rendered below the image." },
      { label: "BlogImage (full control)", syntax: '<BlogImage\n  src="/blog/filename.jpg"\n  alt="Descriptive alt text"\n  caption="Optional caption text"\n/>',
        note: "Use when you need precise alt + caption. Renders with rounded border and subtle shadow." },
      { label: "Placement, after heading",  syntax: "## Section Title\n\n![Alt](/blog/img.jpg)\n\nFirst paragraph…",
        note: "Images placed right after a heading get extra top margin automatically." },
      { label: "Placement, between paragraphs", syntax: "First paragraph text.\n\n![Alt](/blog/img.jpg)\n\nSecond paragraph continues here.",
        note: "Always separate images from paragraphs with blank lines." },
    ],
  },
  {
    heading: "MDX Gotchas",
    items: [
      { label: "Curly braces in text",  syntax: "Use &#123; and &#125; instead of { }",
        note: "Raw { } inside paragraph text will cause MDX parse errors, use HTML entities." },
      { label: "Angle brackets in text",syntax: "Use &lt; and &gt; instead of < >",
        note: "In body text (not code blocks), < > are treated as JSX and may fail to parse." },
      { label: "Arch diagrams",         syntax: "```arch\n┌──────────┐\n│ Frontend │\n└──────────┘\n```",
        note: "Always use ```arch fenced blocks for ASCII diagrams, never a JSX component." },
      { label: "JSX components, spacing", syntax: "<Callout type=\"info\">\nContent here.\n</Callout>",
        note: "Always put a blank line before and after JSX block components. Inline text next to them can break parsing." },
      { label: "Escaping in titles",   syntax: "title: \"It's a great post\"",
        note: "Use double-quoted YAML strings for titles containing apostrophes, no escaping needed." },
    ],
  },
];

// ── BlogEditor types + constants ───────────────────────────────────────────────

interface DraftEntry {
  id: string;
  title: string;
  slug: string;
  date: string;
  publishedAt: string;
  description: string;
  tags: string;
  ogImage: string;
  content: string;
  savedAt: string;
}

const DRAFTS_KEY = "avocado_blog_drafts";

const TAG_POOL = [
  "AI", "Machine Learning", "Python", "TypeScript", "System Design",
  "RAG", "FastAPI", "Next.js", "React", "Career", "Productivity",
  "Engineering", "Deep Learning", "NLP", "Databases", "LLM",
  "Embeddings", "Infrastructure", "Leadership", "Distributed Systems",
];

const POST_TEMPLATES = [
  {
    id: "technical", icon: "layers", label: "Technical Deep-Dive",
    desc: "Architecture, systems, engineering decisions",
    content: `## Introduction\n\nWhat problem does this solve and why does it matter?\n\n## The Problem\n\nDescribe the challenge. What were the constraints? What made it hard?\n\n## The Approach\n\nWalk through your thinking. What did you consider? What did you rule out and why?\n\n## Implementation\n\nThe actual solution, code snippets, diagrams, specifics.\n\n## Results\n\nMetrics, outcomes, what changed. Be concrete.\n\n## Key Takeaways\n\n- Insight 1\n- Insight 2\n- Insight 3`,
  },
  {
    id: "tutorial", icon: "book", label: "Tutorial / How-To",
    desc: "Step-by-step guide anyone can follow",
    content: `## What You'll Build\n\nOne sentence: what does the reader have at the end?\n\n## Prerequisites\n\n- Requirement 1\n- Requirement 2\n\n## Step 1: [First Step]\n\nInstructions for step 1.\n\n## Step 2: [Second Step]\n\nInstructions for step 2.\n\n## Step 3: [Third Step]\n\nInstructions for step 3.\n\n## Conclusion\n\nWhat the reader now has. What to explore next.`,
  },
  {
    id: "story", icon: "feather", label: "Story / Reflection",
    desc: "Experience, lessons learned, personal journey",
    content: `## Background\n\nSet the scene. Where were you? What were you working on?\n\n## What Happened\n\nThe story. Keep it honest and specific.\n\n## What I Learned\n\nThe real insights. What shifted in how you think?\n\n## What I'd Do Differently\n\nHonest reflection. What would you tell past-you?`,
  },
  {
    id: "quick", icon: "zap", label: "Quick Take",
    desc: "Short opinion or observation (200–400 words)",
    content: `Start writing here. A quick take is conversational, no strict structure needed.\n\n<Divider />\n\nClosing thought or question to the reader.`,
  },
];

// ── BlogEditor ─────────────────────────────────────────────────────────────────

export function BlogEditor() {
  // Core content
  const [title, setTitle]               = useState("");
  const [slug, setSlug]                 = useState("");
  const [slugEdited, setSlugEdited]     = useState(false);
  const [date, setDate]                 = useState(todayISO);
  const [publishedAt, setPublishedAt]   = useState(todayISO);
  const [description, setDescription]   = useState("");
  const [tags, setTags]                 = useState<string[]>([]);
  const [tagInput, setTagInput]         = useState("");
  const [ogImage, setOgImage]           = useState("");
  const [content, setContent]           = useState("");

  // Draft management
  const [currentDraftId, setCurrentDraftId] = useState<string | null>(null);
  const [lastSaved, setLastSaved]           = useState<Date | null>(null);
  const clock = useNow(10_000); // refreshes the "saved Xs ago" label
  // The editor only renders after sign-in, in the browser, so drafts can be
  // read straight from localStorage when it mounts.
  const [drafts, setDrafts] = useState<DraftEntry[]>(() => (typeof window === "undefined" ? [] : readDrafts()));
  const [showDraftMenu, setShowDraftMenu]   = useState(false);

  // Editor UI
  const [showTemplates, setShowTemplates]   = useState(true);
  const [activePanel, setActivePanel]       = useState<"write" | "preview">("write");
  const [focusMode, setFocusMode]           = useState(false);
  const [showPublish, setShowPublish]       = useState(false);
  const [showFormatRef, setShowFormatRef]   = useState(false);
  const [showAdvancedMeta, setShowAdvancedMeta] = useState(false);

  // Images
  const [uploadedImages, setUploadedImages] = useState<{ name: string; url: string }[]>([]);
  const [uploadingImg, setUploadingImg]     = useState(false);
  const [imgResult, setImgResult]           = useState<{ ok: boolean; message: string } | null>(null);
  const [showImageManager, setShowImageManager] = useState(false);
  const [insertingFor, setInsertingFor]         = useState<string | null>(null);
  const [captionInput, setCaptionInput]         = useState("");

  // Published posts management
  const [showPublishedPosts, setShowPublishedPosts] = useState(false);
  const [publishedPosts, setPublishedPosts]         = useState<{ name: string; slug: string; sha: string }[]>([]);
  const [loadingPosts, setLoadingPosts]             = useState(false);
  const [postsResult, setPostsResult]               = useState<{ ok: boolean; message: string } | null>(null);
  const [confirmDeleteSlug, setConfirmDeleteSlug]   = useState<string | null>(null);
  const [deletingSlug, setDeletingSlug]             = useState<string | null>(null);
  const [editingExisting, setEditingExisting]       = useState(false);
  const [selectedPostSlugs, setSelectedPostSlugs]   = useState<Set<string>>(new Set());
  const [bulkDeletingPosts, setBulkDeletingPosts]   = useState(false);
  const [bulkConfirmPosts, setBulkConfirmPosts]     = useState(false);

  // GitHub / publish
  const [githubPat, setGithubPat] = useState(getPat);
  const [patVisible, setPatVisible] = useState(false);
  const [patSaved, setPatSaved]     = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [result, setResult]         = useState<{ ok: boolean; message: string } | null>(null);

  const [copiedSnippet, setCopiedSnippet] = useState("");
  const textareaRef                       = useRef<HTMLTextAreaElement>(null);
  const saveCallbackRef                   = useRef<() => void>(() => {});

  // === COMPUTED ===
  const wordCount   = content.trim() ? content.trim().split(/\s+/).length : 0;
  const readingTime = Math.max(1, Math.ceil(wordCount / 200));

  const checks = {
    title:       title.trim().length > 0,
    slug:        /^[a-z0-9-]+$/.test(slug.trim()) && slug.trim().length > 0,
    description: description.trim().length > 0 && description.length <= 160,
    tags:        tags.length > 0,
    content:     wordCount >= 50,
    pat:         githubPat.trim().length > 0,
  };
  const allValid    = Object.values(checks).every(Boolean);
  const checksCount = Object.values(checks).filter(Boolean).length;

  const savedAgoText = lastSaved
    ? (() => {
        const s = Math.round(((clock ?? lastSaved.getTime()) - lastSaved.getTime()) / 1000);
        if (s < 10) return "just saved";
        if (s < 60) return `saved ${s}s ago`;
        return `saved ${Math.round(s / 60)}m ago`;
      })()
    : null;

  const suggestedTags = TAG_POOL.filter((t) => !tags.includes(t)).slice(0, 8);

  // === DRAFT HELPERS ===
  function readDrafts(): DraftEntry[] {
    try { return JSON.parse(localStorage.getItem(DRAFTS_KEY) ?? "[]"); }
    catch { return []; }
  }

  function persistDraft(id: string | null): string {
    const newId = id ?? `draft_${Date.now()}`;
    const entry: DraftEntry = {
      id: newId, title, slug, date, publishedAt,
      description, tags: tags.join(", "), ogImage, content,
      savedAt: new Date().toISOString(),
    };
    const all     = readDrafts();
    const idx     = all.findIndex((d) => d.id === newId);
    if (idx >= 0) all[idx] = entry; else all.unshift(entry);
    const trimmed = all.slice(0, 10);
    localStorage.setItem(DRAFTS_KEY, JSON.stringify(trimmed));
    setCurrentDraftId(newId);
    setLastSaved(new Date());
    setDrafts(trimmed);
    return newId;
  }

  function loadDraftEntry(d: DraftEntry) {
    setTitle(d.title);
    setSlug(d.slug);
    setSlugEdited(true);
    setDate(d.date);
    setPublishedAt(d.publishedAt);
    setDescription(d.description);
    setTags(d.tags.split(",").map((t) => t.trim()).filter(Boolean));
    setOgImage(d.ogImage);
    setContent(d.content);
    setCurrentDraftId(d.id);
    setLastSaved(new Date(d.savedAt));
    setShowTemplates(false);
    setShowDraftMenu(false);
  }

  function deleteDraftEntry(id: string) {
    const all = readDrafts().filter((d) => d.id !== id);
    localStorage.setItem(DRAFTS_KEY, JSON.stringify(all));
    setDrafts(all);
    if (currentDraftId === id) setCurrentDraftId(null);
  }

  function newPost() {
    setTitle(""); setSlug(""); setSlugEdited(false); setDate(todayISO()); setPublishedAt(todayISO());
    setDescription(""); setTags([]); setTagInput(""); setOgImage(""); setContent("");
    setCurrentDraftId(null); setLastSaved(null); setShowTemplates(true);
    setResult(null); setShowDraftMenu(false); setActivePanel("write");
    setEditingExisting(false);
  }

  // === EFFECTS ===


  // Auto-resize textarea
  useEffect(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    ta.style.height = "auto";
    ta.style.height = Math.max(420, ta.scrollHeight) + "px";
  }, [content]);

  // Stable autosave every 15s using callback ref pattern
  useEffect(() => {
    saveCallbackRef.current = () => {
      if (title.trim() || content.trim()) persistDraft(currentDraftId);
    };
  });
  useEffect(() => {
    const id = setInterval(() => saveCallbackRef.current(), 15_000);
    return () => clearInterval(id);
  }, []);  

  // === INSERTION HELPERS ===
  function insertInline(before: string, after: string, placeholder: string) {
    const ta = textareaRef.current;
    if (!ta) return;
    const start = ta.selectionStart, end = ta.selectionEnd;
    const sel   = content.slice(start, end) || placeholder;
    const next  = content.slice(0, start) + before + sel + after + content.slice(end);
    setContent(next);
    requestAnimationFrame(() => {
      ta.selectionStart = start + before.length;
      ta.selectionEnd   = start + before.length + sel.length;
      ta.focus();
    });
  }

  function insertBlock(template: string, caretOffset?: number) {
    const ta     = textareaRef.current;
    if (!ta) return;
    const pos    = ta.selectionStart;
    const before = content.slice(0, pos);
    const suffix = content.slice(pos);
    const pad    = before.length === 0 ? "" : before.endsWith("\n\n") ? "" : before.endsWith("\n") ? "\n" : "\n\n";
    const next   = before + pad + template + "\n\n" + suffix;
    setContent(next);
    const caret  = pos + pad.length + (caretOffset ?? template.length);
    requestAnimationFrame(() => {
      ta.selectionStart = caret;
      ta.selectionEnd   = caret;
      ta.focus();
    });
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    const mod = e.ctrlKey || e.metaKey;
    if (!mod) return;
    if (e.key === "b") { e.preventDefault(); insertInline("**", "**", "bold text"); }
    if (e.key === "i") { e.preventDefault(); insertInline("*", "*", "italic text"); }
    if (e.key === "k") { e.preventDefault(); insertInline("[", "](url)", "link text"); }
    if (e.key === "`") { e.preventDefault(); insertInline("`", "`", "code"); }
    if (e.key === "s") { e.preventDefault(); persistDraft(currentDraftId); }
  }

  // === TAG HELPERS ===
  function addTag(t: string) {
    const tag = t.trim();
    if (!tag || tags.includes(tag)) return;
    setTags([...tags, tag]);
    setTagInput("");
  }
  function removeTag(t: string) { setTags(tags.filter((x) => x !== t)); }
  function handleTagKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter" || e.key === ",") { e.preventDefault(); addTag(tagInput); }
    if (e.key === "Backspace" && !tagInput && tags.length > 0) removeTag(tags[tags.length - 1]);
  }

  // === PAT ===
  function savePat() {
    setPat(githubPat.trim());
    setPatSaved(true);
    setTimeout(() => setPatSaved(false), 2000);
  }

  // === IMAGE UPLOAD ===
  async function uploadImage(file: File) {
    if (!githubPat.trim()) {
      setShowPublish(true);
      setImgResult({ ok: false, message: "Set your GitHub token in the Publish section first." });
      return;
    }
    setUploadingImg(true);
    setImgResult(null);
    try {
      const reader = new FileReader();
      const b64    = await new Promise<string>((resolve, reject) => {
        reader.onload  = () => resolve((reader.result as string).split(",")[1]);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      const filename = file.name.replace(/[^a-zA-Z0-9._-]/g, "-");
      const path = `frontend/public/blog/${filename}`;
      const gh   = github(githubPat);
      // Any failed lookup uploads without a sha, as a new file.
      const sha  = await gh.fileSha(path).catch(() => undefined);
      await gh.putFile(path, { base64: b64 }, `blog: upload image ${filename}`, sha);
      const imgUrl = `/blog/${filename}`;
      setUploadedImages((prev) => [{ name: filename, url: imgUrl }, ...prev.filter((i) => i.url !== imgUrl)]);
      setImgResult({ ok: true, message: `Uploaded → ${imgUrl}` });
      if (!ogImage.trim()) setOgImage(imgUrl);
      insertBlock(`![${filename}](${imgUrl})`);
    } catch (e: unknown) {
      setImgResult({ ok: false, message: e instanceof GitHubError ? `GitHub: ${e.detail ?? e.statusText}` : `Error: ${(e as Error).message}` });
    } finally {
      setUploadingImg(false);
    }
  }

  // === BUILD MDX ===
  // A legacy post with no publishedAt keeps none.
  function postFrontmatter(preview = false) {
    return buildFrontmatter({
      title: preview ? title || "(untitled)" : title,
      date,
      publishedAt: publishedAt || undefined,
      description: preview ? description || "(none)" : description,
      tags,
      image: ogImage.trim() || undefined,
    });
  }

  function copySnippet(text: string) {
    navigator.clipboard.writeText(text).then(() => {
      setCopiedSnippet(text);
      setTimeout(() => setCopiedSnippet(""), 1500);
    });
  }

  // === PUBLISH ===
  async function publish() {
    if (!allValid) return;
    setPublishing(true);
    setResult(null);
    const filePath = `frontend/src/content/blog/${slug}.mdx`;
    const gh       = github(githubPat);
    const fullMDX  = postFrontmatter() + "\n" + content;
    try {
      const sha = await gh.fileSha(filePath);
      await gh.putFile(filePath, { text: fullMDX }, `blog: ${sha ? "update" : "publish"} ${slug}`, sha);
      setResult({ ok: true, message: `${sha ? "Updated" : "Published"}! GH Actions is building, /blog/${slug} will be live in ~2 min.` });
      // Immediately sync to backend so Avocado knows about this post without waiting for Railway redeploy.
      const adminTk = getAdminToken();
      if (adminTk) {
        const blogBody = { slug, title, date, published_at: publishedAt, description, tags, image: ogImage.trim() || null, content, published: true };
        void fetch(`${API_BASE_URL}/content/blog/${slug}`, { headers: { Authorization: `Bearer ${adminTk}` } })
          .then((r) => r.ok
            ? fetch(`${API_BASE_URL}/content/blog/${slug}`, { method: "PUT", headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminTk}` }, body: JSON.stringify(blogBody) })
            : fetch(`${API_BASE_URL}/content/blog`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminTk}` }, body: JSON.stringify(blogBody) })
          )
          .catch(() => {});
      }
    } catch (e: unknown) {
      setResult({ ok: false, message: e instanceof GitHubError ? `GitHub: ${e.detail ?? e.statusText}` : `Network error: ${(e as Error).message}` });
    } finally {
      setPublishing(false);
    }
  }

  // === PUBLISHED POSTS ===
  async function loadPublishedPosts() {
    if (!githubPat.trim()) { setPostsResult({ ok: false, message: "GitHub token required, set it in the Publish section." }); return; }
    setLoadingPosts(true);
    setPostsResult(null);
    try {
      const files = await github(githubPat).listDir("frontend/src/content/blog");
      const posts = files
        .filter((f) => f.name.endsWith(".mdx"))
        .map((f) => ({ name: f.name, slug: f.name.replace(/\.mdx$/, ""), sha: f.sha }));
      setPublishedPosts(posts);
      setPostsResult({ ok: true, message: `${posts.length} post${posts.length !== 1 ? "s" : ""} found.` });
    } catch (e: unknown) {
      setPostsResult({ ok: false, message: e instanceof GitHubError ? `GitHub: ${e.status} ${e.statusText}` : `Error: ${(e as Error).message}` });
    } finally {
      setLoadingPosts(false);
    }
  }

  async function loadPostForEdit(slug: string) {
    if (!githubPat.trim()) return;
    setPostsResult(null);
    try {
      const { text: raw } = await github(githubPat).readFile(`frontend/src/content/blog/${slug}.mdx`);
      const { meta, content: postContent } = parseFrontmatter(raw);
      const parsedTags = meta.tags ? readYamlList(meta.tags) : [];
      setTitle(meta.title ?? "");
      setSlug(slug);
      setSlugEdited(true);
      setDate(meta.date ?? todayISO());
      // The immutable sort key: restore it as written, never from date or today.
      setPublishedAt(meta.publishedAt ?? "");
      setDescription(meta.description ?? "");
      setTags(parsedTags);
      setOgImage(meta.image ?? "");
      setContent(postContent);
      setCurrentDraftId(null);
      setLastSaved(null);
      setShowTemplates(false);
      setActivePanel("write");
      setEditingExisting(true);
      setShowPublishedPosts(false);
      setResult(null);
      requestAnimationFrame(() => textareaRef.current?.focus());
    } catch (e: unknown) {
      setPostsResult({ ok: false, message: e instanceof GitHubError ? `Could not load ${slug}.mdx, ${e.status}` : `Error loading post: ${(e as Error).message}` });
    }
  }

  // Opened from "Edit in GitHub writer" in Live blog posts.
  useLoadOnMount(() => {
    const slug = takePendingWrite("blog");
    if (!slug) return;
    if (!githubPat.trim()) {
      setPostsResult({ ok: false, message: `Connect GitHub to open ${slug}.mdx for editing.` });
      setShowPublishedPosts(true);
      return;
    }
    void loadPostForEdit(slug);
  });

  async function deletePost(slug: string, sha: string) {
    if (!githubPat.trim()) return;
    setDeletingSlug(slug);
    try {
      await github(githubPat).deleteFile(`frontend/src/content/blog/${slug}.mdx`, sha, `blog: delete ${slug}`);
      setPublishedPosts((prev) => prev.filter((p) => p.slug !== slug));
      setPostsResult({ ok: true, message: `Deleted /blog/${slug}, site rebuilds in ~2 min.` });
      setConfirmDeleteSlug(null);
      // Also remove from content.db + ChromaDB immediately so Avocado
      // stops seeing this post without waiting for the Railway redeploy.
      const adminToken = getAdminToken();
      if (adminToken) {
        void fetch(`${API_BASE_URL}/content/blog/${slug}`, {
          method: "DELETE",
          headers: { Authorization: `Bearer ${adminToken}` },
        }).catch(() => {});
      }
    } catch (e: unknown) {
      setPostsResult({ ok: false, message: e instanceof GitHubError ? `GitHub: ${e.detail ?? e.statusText}` : `Error: ${(e as Error).message}` });
    } finally {
      setDeletingSlug(null);
    }
  }

  function togglePostSelect(slug: string) {
    setSelectedPostSlugs(prev => { const next = new Set(prev); if (next.has(slug)) next.delete(slug); else next.add(slug); return next; });
  }
  function toggleSelectAllPosts() {
    setSelectedPostSlugs(prev => prev.size === publishedPosts.length ? new Set<string>() : new Set(publishedPosts.map(p => p.slug)));
  }
  async function handleBulkDeletePosts() {
    if (!bulkConfirmPosts) { setBulkConfirmPosts(true); return; }
    setBulkDeletingPosts(true);
    setBulkConfirmPosts(false);
    const slugsToDelete = [...selectedPostSlugs];
    const adminToken = getAdminToken();
    for (const slug of slugsToDelete) {
      const post = publishedPosts.find(p => p.slug === slug);
      if (!post || !githubPat.trim()) continue;
      try {
        await github(githubPat).deleteFile(`frontend/src/content/blog/${slug}.mdx`, post.sha, `blog: delete ${slug}`);
        setPublishedPosts(prev => prev.filter(p => p.slug !== slug));
        if (adminToken) {
          void fetch(`${API_BASE_URL}/content/blog/${slug}`, { method: "DELETE", headers: { Authorization: `Bearer ${adminToken}` } }).catch(() => {});
        }
      } catch { /* continue */ }
    }
    setSelectedPostSlugs(new Set());
    setBulkDeletingPosts(false);
    setPostsResult({ ok: true, message: `Deleted ${slugsToDelete.length} post${slugsToDelete.length !== 1 ? "s" : ""}, site rebuilds in ~2 min.` });
  }

  // === FOCUS MODE ===
  if (focusMode) {
    return (
      <div className="fixed inset-0 z-50 bg-bg flex flex-col">
        <div className="flex items-center justify-between px-6 py-3 border-b border-border bg-surface shrink-0">
          <div className="flex items-center gap-4">
            <button onClick={() => setFocusMode(false)}
              className="text-xs text-fg-faint hover:text-fg transition-colors flex items-center gap-1.5">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M19 12H5M12 5l-7 7 7 7"/></svg>
              Exit focus
            </button>
            {savedAgoText && <span className="text-[10px] text-fg-faint flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />{savedAgoText}</span>}
          </div>
          <div className="flex items-center gap-4">
            {[
              { label: "B",  title: "Bold (⌘B)",   run: (t: EditorTools) => t.inline("**","**","bold text"), mono: true },
              { label: "I",  title: "Italic (⌘I)", run: (t: EditorTools) => t.inline("*","*","italic text"), mono: true },
              { label: "`",  title: "Code (⌘`)",   run: (t: EditorTools) => t.inline("`","`","code"), mono: true },
              { label: "H2", title: "Heading 2",   run: (t: EditorTools) => t.block("## "), mono: true },
              { label: "•",  title: "Bullet list", run: (t: EditorTools) => t.block("- "), mono: true },
              { label: "·",  title: "Divider",     run: (t: EditorTools) => t.block("<Divider />"), mono: true },
            ].map((btn) => (
              <button key={btn.label} onClick={() => btn.run({ inline: insertInline, block: insertBlock })} title={btn.title}
                className={`px-2 py-0.5 rounded text-[11px] text-fg-muted hover:text-fg transition-colors ${btn.mono ? "font-mono" : ""}`}>
                {btn.label}
              </button>
            ))}
            <span className="text-[10px] text-fg-faint tabular-nums ml-2">{wordCount > 0 ? `${wordCount} words · ~${readingTime} min` : ""}</span>
          </div>
        </div>
        <textarea
          ref={textareaRef}
          value={content}
          onChange={(e) => setContent(e.target.value)}
          onKeyDown={handleKeyDown}
          spellCheck
          className="flex-1 w-full bg-bg resize-none focus:outline-none overflow-y-auto"
          style={{ padding: "3rem min(8rem, 10vw)", fontFamily: "var(--font-blog, Georgia, serif)", fontSize: "var(--text-prose)", lineHeight: 1.9, color: "var(--color-fg)" }}
          placeholder="Write here…"
        />
      </div>
    );
  }

  // === MAIN RENDER ===
  return (
    <div className="space-y-4 pb-8">

      {/* ── Top bar ──────────────────────────────────────────────────────────── */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2">
          <button onClick={newPost}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-fg-faint hover:text-fg border border-border rounded px-3 py-1.5 transition-colors">
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M12 5v14M5 12h14"/></svg>
            New post
          </button>
          {drafts.length > 0 && (
            <div className="relative">
              <button onClick={() => setShowDraftMenu(!showDraftMenu)}
                className="inline-flex items-center gap-1.5 text-xs text-fg-faint hover:text-fg border border-border rounded px-3 py-1.5 transition-colors">
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/>
                </svg>
                Drafts ({drafts.length})
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={`transition-transform ${showDraftMenu ? "rotate-180" : ""}`}><polyline points="6 9 12 15 18 9"/></svg>
              </button>
              {showDraftMenu && (
                <div className="absolute left-0 top-full mt-1 z-30 w-72 bg-surface border border-border rounded shadow-2xl py-1 overflow-hidden">
                  {drafts.map((d) => (
                    <div key={d.id} className="flex items-center gap-2 px-3 py-2 hover:bg-surface-raised transition-colors group">
                      <button onClick={() => loadDraftEntry(d)} className="flex-1 text-left min-w-0">
                        <p className="text-xs font-medium text-fg truncate">{d.title || "(untitled)"}</p>
                        <p className="text-[10px] text-fg-faint">{new Date(d.savedAt).toLocaleString()}</p>
                      </button>
                      <button onClick={() => deleteDraftEntry(d.id)}
                        className="shrink-0 text-[10px] text-rose-500 opacity-0 group-hover:opacity-100 hover:text-rose-600 transition-all px-2 py-0.5 rounded">
                        Delete
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
        <div className="flex items-center gap-3">
          {savedAgoText && (
            <span className="text-[10px] text-fg-faint flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 inline-block" />
              {savedAgoText}
            </span>
          )}
          <button onClick={() => persistDraft(currentDraftId)}
            className="text-xs text-fg-faint hover:text-fg border border-border rounded px-3 py-1.5 transition-colors">
            Save draft
          </button>
        </div>
      </div>

      {/* ── Published Posts ─────────────────────────────────────────────────── */}
      <div className="rounded-card border border-border bg-surface overflow-hidden">
        <button
          onClick={() => setShowPublishedPosts(!showPublishedPosts)}
          className="w-full flex items-center justify-between px-5 py-4 hover:bg-surface-raised transition-colors"
        >
          <div className="flex items-center gap-2">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-fg-faint">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/>
            </svg>
            <span className="text-[10px] font-bold uppercase tracking-widest text-fg-subtle">Published Posts</span>
            {publishedPosts.length > 0 && (
              <span className="text-[10px] font-mono text-accent">({publishedPosts.length})</span>
            )}
          </div>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
            className={`text-fg-faint transition-transform ${showPublishedPosts ? "rotate-180" : ""}`}>
            <polyline points="6 9 12 15 18 9"/>
          </svg>
        </button>

        {showPublishedPosts && (
          <div className="border-t border-border p-5 space-y-4">
            {/* Load + result */}
            <div className="flex flex-wrap items-center gap-3">
              <button
                onClick={loadPublishedPosts}
                disabled={loadingPosts || !githubPat.trim()}
                className="inline-flex items-center gap-1.5 text-xs font-medium border border-border rounded px-3 py-1.5 text-fg-muted hover:text-fg hover:border-accent transition-colors disabled:opacity-40"
              >
                {loadingPosts ? (
                  <><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" className="animate-spin"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>Loading…</>
                ) : (
                  <><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/></svg>Load from GitHub</>
                )}
              </button>
              {!githubPat.trim() && (
                <span className="text-[10px] text-amber-600 dark:text-amber-400">GitHub token required, set it in the Publish section below</span>
              )}
              {postsResult && (
                <span className={`text-[10px] ${postsResult.ok ? "text-emerald-600 dark:text-emerald-400" : "text-rose-500"}`}>
                  {postsResult.message}
                </span>
              )}
            </div>

            {/* Posts list */}
            {publishedPosts.length > 0 && (
              <div className="space-y-1.5">
                {/* Bulk delete bar */}
                <div className="flex items-center justify-between px-1 pb-1">
                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={publishedPosts.length > 0 && selectedPostSlugs.size === publishedPosts.length}
                      onChange={toggleSelectAllPosts}
                      className="accent-accent cursor-pointer"
                    />
                    <span className="text-[11px] text-fg-faint">Select all</span>
                  </div>
                  {selectedPostSlugs.size > 0 && (
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] text-fg-muted">{selectedPostSlugs.size} selected</span>
                      {bulkConfirmPosts ? (
                        <>
                          <button onClick={handleBulkDeletePosts} disabled={bulkDeletingPosts}
                            className="px-3 py-1 rounded bg-rose-600 text-white text-[11px] font-semibold hover:bg-rose-700 disabled:opacity-50 transition-colors">
                            {bulkDeletingPosts ? "Deleting…" : "Confirm delete"}
                          </button>
                          <button onClick={() => setBulkConfirmPosts(false)}
                            className="px-2 py-1 rounded border border-border text-[11px] text-fg-faint hover:text-fg transition-colors">
                            Cancel
                          </button>
                        </>
                      ) : (
                        <button onClick={handleBulkDeletePosts} disabled={bulkDeletingPosts}
                          className="px-3 py-1 rounded border border-rose-300 dark:border-rose-800 text-rose-600 dark:text-rose-400 text-[11px] font-medium hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors">
                          Delete selected ({selectedPostSlugs.size})
                        </button>
                      )}
                    </div>
                  )}
                </div>
                {publishedPosts.map((post) => (
                  <div key={post.slug} className={`flex items-center gap-3 px-4 py-3 rounded border bg-bg hover:bg-surface-raised transition-colors group ${selectedPostSlugs.has(post.slug) ? "border-rose-300 dark:border-rose-800" : "border-border"}`}>
                    <input
                      type="checkbox"
                      checked={selectedPostSlugs.has(post.slug)}
                      onChange={() => togglePostSelect(post.slug)}
                      className="shrink-0 accent-accent cursor-pointer"
                    />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-fg truncate">/blog/<span className="text-accent">{post.slug}</span></p>
                      <p className="text-[10px] font-mono text-fg-faint">{post.name}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        onClick={() => loadPostForEdit(post.slug)}
                        className="inline-flex items-center gap-1.5 px-3 py-1 rounded border border-border text-[11px] font-medium text-fg-muted hover:border-accent hover:text-accent  transition-colors"
                      >
                        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                          <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
                          <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
                        </svg>
                        Edit
                      </button>
                      {confirmDeleteSlug === post.slug ? (
                        <div className="flex items-center gap-1.5">
                          <span className="text-[10px] text-rose-500 font-medium">Delete forever?</span>
                          <button
                            onClick={() => deletePost(post.slug, post.sha)}
                            disabled={deletingSlug === post.slug}
                            className="px-2 py-1 rounded bg-rose-600 text-white text-[10px] font-semibold hover:bg-rose-700 disabled:opacity-50 transition-colors"
                          >
                            {deletingSlug === post.slug ? "…" : "Yes, delete"}
                          </button>
                          <button
                            onClick={() => setConfirmDeleteSlug(null)}
                            className="px-2 py-1 rounded border border-border text-[10px] text-fg-faint hover:text-fg transition-colors"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          onClick={() => setConfirmDeleteSlug(post.slug)}
                          className="inline-flex items-center gap-1.5 px-3 py-1 rounded border border-border text-[11px] font-medium text-fg-faint hover:border-rose-400 hover:text-rose-500 transition-colors opacity-0 group-hover:opacity-100"
                        >
                          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                            <polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>
                            <path d="M10 11v6M14 11v6M9 6V4h6v2"/>
                          </svg>
                          Delete
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {publishedPosts.length === 0 && !loadingPosts && postsResult?.ok && (
              <p className="text-xs text-fg-faint text-center py-2">No MDX posts found.</p>
            )}
          </div>
        )}
      </div>

      {/* ── Post header card (title + description + tags + slug) ─────────────── */}
      <div className="rounded-card border border-border bg-surface overflow-hidden">
        <div className="p-5 sm:p-7 space-y-4">

          {/* Editing existing post indicator */}
          {editingExisting && (
            <div className="flex items-center gap-2 text-[11px] bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded px-3 py-2 text-amber-700 dark:text-amber-400">
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="shrink-0">
                <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
                <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
              </svg>
              <span>Editing existing post, publishing will update <code className="font-mono bg-amber-100 dark:bg-amber-900/50 px-1 rounded">/blog/{slug}</code></span>
              <button onClick={() => setEditingExisting(false)} className="ml-auto opacity-60 hover:opacity-100 transition-opacity text-sm leading-none">×</button>
            </div>
          )}

          {/* Large title */}
          <input
            type="text"
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              // The URL follows the title until it is edited by hand.
              if (!slugEdited) setSlug(slugify(e.target.value));
            }}
            placeholder="Post title…"
            aria-label="Title"
            className="display-serif display-md w-full bg-transparent text-fg placeholder:text-fg-faint focus:outline-none"
          />

          {/* Description with char counter */}
          <div className="relative">
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="One-line description shown on the blog index and search results…"
              aria-label="Description"
              className="voice-serif w-full bg-transparent text-[1.0625rem] text-fg-muted placeholder:text-fg-faint focus:outline-none pr-14"
            />
            <span className={`absolute right-0 top-0 text-[10px] tabular-nums font-mono ${description.length > 160 ? "text-rose-500" : description.length > 130 ? "text-amber-500" : "text-fg-faint"}`}>
              {description.length}/160
            </span>
          </div>

          {/* Tags as chips */}
          <div>
            <div className="flex flex-wrap items-center gap-1.5 min-h-[28px]">
              {tags.map((tag) => (
                <span key={tag} className="inline-flex items-center gap-1 bg-accent-light  text-accent  text-[11px] font-medium rounded-full px-2.5 py-0.5">
                  #{tag}
                  <button onClick={() => removeTag(tag)} className="text-accent hover:text-accent  leading-none ml-0.5">×</button>
                </span>
              ))}
              <input
                type="text"
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                onKeyDown={handleTagKey}
                onBlur={() => tagInput && addTag(tagInput)}
                placeholder={tags.length === 0 ? "Add tags (type then press Enter)…" : "Add tag…"}
                className="bg-transparent text-sm text-fg placeholder:text-fg-faint focus:outline-none min-w-[160px] flex-1"
              />
            </div>
            {suggestedTags.length > 0 && (
              <div className="flex flex-wrap gap-1 mt-2">
                {suggestedTags.slice(0, 8).map((t) => (
                  <button key={t} onClick={() => addTag(t)}
                    className="text-[11px] text-fg-subtle hover:text-fg border border-border rounded-full px-2.5 py-0.5 transition-colors hover:border-accent hover:bg-accent-light">
                    + {t}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* URL + dates: labelled fields that stack on phones. */}
          <div className="grid gap-3 border-t border-border-subtle pt-4 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)]">
            <label className="block min-w-0">
              <span className="font-mono text-[0.625rem] uppercase tracking-[0.14em] text-fg-subtle">URL</span>
              <span className="mt-1.5 flex items-center rounded-xl border border-border bg-bg pl-3 font-mono text-fine focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/15">
                <span className="shrink-0 text-fg-faint">/blog/</span>
                <input
                  type="text"
                  value={slug}
                  onChange={(e) => { setSlug(e.target.value); setSlugEdited(true); }}
                  placeholder="post-slug"
                  className="min-w-0 flex-1 bg-transparent py-2 pr-3 text-fg focus:outline-none"
                />
              </span>
            </label>
            <label className="block">
              <span className="font-mono text-[0.625rem] uppercase tracking-[0.14em] text-fg-subtle">First published</span>
              <input type="date" value={publishedAt} onChange={(e) => setPublishedAt(e.target.value)} className="mt-1.5 w-full rounded-xl border border-border bg-bg px-3 py-2 text-fine text-fg focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent/15 transition-colors" />
            </label>
            <label className="block">
              <span className="font-mono text-[0.625rem] uppercase tracking-[0.14em] text-fg-subtle">Last edited</span>
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="mt-1.5 w-full rounded-xl border border-border bg-bg px-3 py-2 text-fine text-fg focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent/15 transition-colors" />
            </label>
          </div>
          <button onClick={() => setShowAdvancedMeta(!showAdvancedMeta)}
            className="inline-flex items-center gap-1 text-xs font-medium text-fg-muted transition-colors hover:text-fg">
            Social card image
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={`transition-transform ${showAdvancedMeta ? "rotate-180" : ""}`}><polyline points="6 9 12 15 18 9"/></svg>
          </button>

          {showAdvancedMeta && (
            <div className="pt-3 border-t border-border-subtle space-y-1.5">
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-semibold uppercase tracking-widest text-fg-faint w-20 shrink-0">OG Image</span>
                <input type="text" value={ogImage} onChange={(e) => setOgImage(e.target.value)}
                  placeholder="/blog/cover.jpg"
                  className="flex-1 bg-bg border border-border rounded px-2 py-1 text-xs text-fg font-mono placeholder:text-fg-faint focus:outline-none focus:border-accent transition-colors" />
                {uploadedImages.length > 0 && (
                  <select onChange={(e) => { if (e.target.value) setOgImage(e.target.value); e.target.value = ""; }}
                    className="shrink-0 bg-bg border border-border rounded px-2 py-1 text-xs text-fg-muted focus:outline-none">
                    <option value="">Pick uploaded…</option>
                    {uploadedImages.map((img) => <option key={img.url} value={img.url}>{img.name}</option>)}
                  </select>
                )}
              </div>
              <p className="text-[10px] text-fg-faint">Used as Twitter/OG card image when someone shares the post. Upload via the Images toolbar button first, then pick it here.</p>
            </div>
          )}
        </div>
      </div>

      {/* ── Template picker ───────────────────────────────────────────────────── */}
      {showTemplates && !content && (
        <div className="py-2">
          <p className="font-mono text-[0.625rem] uppercase tracking-[0.14em] text-fg-subtle mb-5">Start from a template, or just type below</p>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {POST_TEMPLATES.map((t, ti) => {
              const tmplIcons: Record<string, React.ReactNode> = {
                layers:  <><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></>,
                book:    <><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></>,
                feather: <><path d="M20.24 12.24a6 6 0 0 0-8.49-8.49L5 10.5V19h8.5l6.74-6.76z"/><line x1="16" y1="8" x2="2" y2="22"/><line x1="17" y1="15" x2="9" y2="15"/></>,
                zap:     <><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></>,
              };
              return (
                <button key={t.id}
                  onClick={() => { setContent(t.content); setShowTemplates(false); setActivePanel("write"); requestAnimationFrame(() => textareaRef.current?.focus()); }}
                  data-face={(["skin", "paper", "flesh", "paper"] as const)[ti % 4]}
                  style={{ "--tilt": `${[-1.4, 1, -0.7, 1.3][ti % 4]}deg` } as React.CSSProperties}
                  className="prompt-card group flex h-full min-h-[8.5rem] w-full flex-col justify-between rounded-card p-5 text-left">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="opacity-70">
                    {tmplIcons[t.icon]}
                  </svg>
                  <span className="mt-4 block">
                    <span className="display-serif block text-xl leading-tight">{t.label}</span>
                    <span className="mt-1 block text-[0.75rem] leading-relaxed opacity-75">{t.desc}</span>
                  </span>
                </button>
              );
            })}
          </div>
          <div className="mt-5">
            <button onClick={() => { setShowTemplates(false); requestAnimationFrame(() => textareaRef.current?.focus()); }}
              className="text-xs font-medium text-fg-muted underline decoration-border-strong underline-offset-4 hover:text-fg transition-colors">
              Skip, start from blank →
            </button>
          </div>
        </div>
      )}

      {/* ── Editor ───────────────────────────────────────────────────────────── */}
      {/* overflow stays visible so the toolbar can stick while you write. */}
      <div className="rounded-card border border-border bg-surface">

        {/* Toolbar */}
        <div className="sticky top-0 z-10 border-b border-border bg-surface/95 backdrop-blur-md px-3 py-2 flex items-center gap-1 flex-wrap">
          {/* Format */}
          {[
            { label: "B",  title: "Bold (⌘B)",          run: (t: EditorTools) => t.inline("**", "**", "bold text"),   mono: true },
            { label: "I",  title: "Italic (⌘I)",         run: (t: EditorTools) => t.inline("*", "*", "italic text"),  mono: true },
            { label: "`",  title: "Inline code (⌘`)",    run: (t: EditorTools) => t.inline("`", "`", "code"),         mono: true },
            { label: "~~", title: "Strikethrough",        run: (t: EditorTools) => t.inline("~~", "~~", "text"),      mono: true },
          ].map((b) => (
            <button key={b.label} onClick={() => b.run({ inline: insertInline, block: insertBlock })} title={b.title}
              className={`px-2 py-0.5 rounded-md text-[11px] text-fg-muted hover:bg-surface hover:text-fg border border-transparent hover:border-border transition-colors ${b.mono ? "font-mono" : ""}`}>
              {b.label}
            </button>
          ))}
          <span className="w-px h-4 bg-border mx-0.5 shrink-0" />
          {/* Headings */}
          {[
            { label: "H2", title: "Large section heading",       run: (t: EditorTools) => t.block("## "),   mono: true },
            { label: "H3", title: "Sub-section heading",         run: (t: EditorTools) => t.block("### "),  mono: true },
            { label: "H4", title: "Small label heading",         run: (t: EditorTools) => t.block("#### "), mono: true },
          ].map((b) => (
            <button key={b.label} onClick={() => b.run({ inline: insertInline, block: insertBlock })} title={b.title}
              className="px-2 py-0.5 rounded-md text-[11px] font-mono text-fg-muted hover:bg-surface hover:text-fg border border-transparent hover:border-border transition-colors">
              {b.label}
            </button>
          ))}
          <span className="w-px h-4 bg-border mx-0.5 shrink-0" />
          {/* Block elements */}
          {[
            { label: "lnk", title: "Link (⌘K)",              run: (t: EditorTools) => t.inline("[", "](url)", "link text"), mono: true },
            { label: ">",   title: "Blockquote / pull quote", run: (t: EditorTools) => t.block("> "),                        mono: true },
            { label: "•",   title: "Bullet list",             run: (t: EditorTools) => t.block("- Item 1\n- Item 2\n- Item 3"), mono: true },
            { label: "1.",  title: "Numbered list",           run: (t: EditorTools) => t.block("1. First\n2. Second\n3. Third"), mono: true },
            { label: "·",   title: "Section divider",         run: (t: EditorTools) => t.block("<Divider />"),                mono: true },
            { label: "▦",   title: "Insert table",            run: (t: EditorTools) => t.block("| Column A | Column B |\n|----------|----------|\n| Cell     | Cell     |") },
          ].map((b) => (
            <button key={b.label} onClick={() => b.run({ inline: insertInline, block: insertBlock })} title={b.title}
              className={`px-2 py-0.5 rounded-md text-[11px] text-fg-muted hover:bg-surface hover:text-fg border border-transparent hover:border-border transition-colors ${b.mono ? "font-mono" : ""}`}>
              {b.label}
            </button>
          ))}
          <span className="w-px h-4 bg-border mx-0.5 shrink-0" />
          {/* Code blocks */}
          {[
            { label: "</>py",  title: "Python code block",     run: (t: EditorTools) => t.block("```python\n# code here\n```", 10) },
            { label: "</>ts",  title: "TypeScript code block", run: (t: EditorTools) => t.block("```typescript\n// code here\n```", 14) },
            { label: "</>sh",  title: "Shell / bash block",    run: (t: EditorTools) => t.block("```bash\n# command\n```", 7) },
            { label: "</>",    title: "Generic code block",    run: (t: EditorTools) => t.block("```\n\n```", 4) },
          ].map((b) => (
            <button key={b.label} onClick={() => b.run({ inline: insertInline, block: insertBlock })} title={b.title}
              className="px-2 py-0.5 rounded-md text-[11px] font-mono text-fg-muted hover:bg-surface hover:text-fg border border-transparent hover:border-border transition-colors">
              {b.label}
            </button>
          ))}
          <span className="w-px h-4 bg-border mx-0.5 shrink-0" />
          {/* Callouts */}
          {[
            { label: "info", title: "Info callout",    run: (t: EditorTools) => t.block('<Callout type="info" title="Info">\nYour note here.\n</Callout>'), mono: true },
            { label: "tip",  title: "Tip callout",     run: (t: EditorTools) => t.block('<Callout type="tip" title="Tip">\nYour tip here.\n</Callout>'), mono: true },
            { label: "warn", title: "Warning callout", run: (t: EditorTools) => t.block('<Callout type="warning" title="Warning">\nYour warning here.\n</Callout>'), mono: true },
            { label: "quot", title: "Quote callout",   run: (t: EditorTools) => t.block('<Callout type="quote" title="Quote">\nYour quote here.\n</Callout>'), mono: true },
          ].map((b) => (
            <button key={b.label} onClick={() => b.run({ inline: insertInline, block: insertBlock })} title={b.title}
              className="px-2 py-0.5 rounded-md text-[11px] font-mono text-fg-muted hover:bg-surface hover:text-fg border border-transparent hover:border-border transition-colors">
              {b.label}
            </button>
          ))}
          <span className="w-px h-4 bg-border mx-0.5 shrink-0" />
          {/* Image manager toggle */}
          <button
            onClick={() => setShowImageManager(!showImageManager)}
            title="Image Library, upload multiple images and choose placement"
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] border transition-colors whitespace-nowrap ${showImageManager ? "border-accent bg-accent-light  text-accent " : "border-transparent text-fg-muted hover:bg-surface hover:text-fg hover:border-border"}`}
          >
            {uploadingImg ? (
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="animate-spin shrink-0"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>
            ) : (
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>
            )}
            {uploadingImg ? "Uploading…" : uploadedImages.length > 0 ? `Images (${uploadedImages.length})` : "Images"}
          </button>
          {/* Spacer + right controls */}
          <div className="flex-1" />
          <span className="text-[10px] text-fg-faint tabular-nums hidden sm:block shrink-0">
            {wordCount > 0 ? `${wordCount} words · ~${readingTime} min` : ""}
          </span>
          <span className="w-px h-4 bg-border mx-0.5 shrink-0 hidden sm:block" />
          <button onClick={() => setActivePanel(activePanel === "preview" ? "write" : "preview")}
            title="Toggle preview"
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] border transition-colors shrink-0 ${activePanel === "preview" ? "border-accent bg-accent-light  text-accent " : "border-transparent text-fg-muted hover:bg-surface hover:text-fg hover:border-border"}`}>
            {activePanel === "preview" ? (
              <><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4 9.5-9.5z"/></svg>Write</>
            ) : (
              <><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>Preview</>
            )}
          </button>
          <button onClick={() => setFocusMode(true)} title="Focus mode, distraction-free writing"
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] text-fg-muted hover:bg-surface hover:text-fg border border-transparent hover:border-border transition-colors shrink-0">
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/></svg>
            Focus
          </button>
        </div>

        {/* ── Image Manager Panel ─────────────────────────────────────────── */}
        {showImageManager && (
          <div className="border-b border-border bg-bg">
            <div className="flex items-center justify-between px-4 py-2.5 bg-surface-raised border-b border-border">
              <span className="text-[10px] font-bold uppercase tracking-widest text-fg-subtle flex items-center gap-1.5">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>
                Image Library
                {uploadedImages.length > 0 && <span className="font-mono text-accent ml-1">({uploadedImages.length} this session)</span>}
              </span>
              <button onClick={() => setShowImageManager(false)} className="text-base leading-none text-fg-faint hover:text-fg transition-colors px-1">×</button>
            </div>

            <div className="p-4 space-y-3">
              {/* Upload drop zone */}
              <label className={`flex flex-col items-center justify-center rounded border-2 border-dashed py-6 px-4 cursor-pointer transition-all ${
                uploadingImg ? "border-amber-400 bg-amber-50/50 dark:bg-amber-950/20 cursor-wait" : "border-border hover:border-accent hover:bg-accent-light "
              }`}>
                <div className="w-9 h-9 rounded bg-surface-raised border border-border flex items-center justify-center mb-2">
                  {uploadingImg ? (
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="animate-spin text-fg-faint"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>
                  ) : (
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="text-fg-faint"><polyline points="16 16 12 12 8 16"/><line x1="12" y1="12" x2="12" y2="21"/><path d="M20.39 18.39A5 5 0 0 0 18 9h-1.26A8 8 0 1 0 3 16.3"/></svg>
                  )}
                </div>
                <span className="text-xs font-medium text-fg-muted">{uploadingImg ? "Uploading…" : "Click to upload images"}</span>
                <span className="text-[10px] text-fg-faint mt-0.5">JPEG · PNG · WebP · GIF, multiple files supported</span>
                <input type="file" accept="image/*" multiple className="hidden" disabled={uploadingImg}
                  onChange={(e) => {
                    const files = Array.from(e.target.files ?? []);
                    if (files.length) files.reduce<Promise<void>>((p, f) => p.then(() => uploadImage(f)), Promise.resolve());
                    e.target.value = "";
                  }} />
              </label>

              {!githubPat.trim() && (
                <p className="text-[10px] text-center text-amber-600 dark:text-amber-400">
                  Add your GitHub token in the Publish section first — it&apos;s needed to upload images.
                </p>
              )}

              {imgResult && (
                <div className={`flex items-center gap-2 px-3 py-1.5 rounded text-xs ${imgResult.ok ? "bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300" : "bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300"}`}>
                  {imgResult.ok ? "✓" : "✗"} {imgResult.message}
                  <button onClick={() => setImgResult(null)} className="ml-auto opacity-60 hover:opacity-100 leading-none text-sm">×</button>
                </div>
              )}

              {/* Session gallery */}
              {uploadedImages.length > 0 && (
                <div className="space-y-2">
                  <p className="text-[10px] font-semibold uppercase tracking-widest text-fg-faint">Choose how to place each image in your post</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {uploadedImages.map((img) => (
                      <div key={img.url} className="rounded-xl border border-border bg-surface overflow-hidden">
                        <div className="flex items-start gap-3 p-3">
                          {/* Icon tile — thumbnail would be broken pre-deploy */}
                          <div className="shrink-0 w-14 h-14 rounded bg-surface-raised border border-border flex items-center justify-center">
                            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="text-fg-faint"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-xs font-medium text-fg truncate">{img.name}</p>
                            <p className="text-[10px] text-accent font-mono mt-0.5 truncate">{img.url}</p>

                            {insertingFor === img.url ? (
                              <div className="mt-2 space-y-1.5">
                                <input
                                  type="text"
                                  value={captionInput}
                                  onChange={(e) => setCaptionInput(e.target.value)}
                                  placeholder="Caption (optional), press Enter to insert"
                                  autoFocus
                                  className="w-full bg-bg border border-border rounded px-2 py-1 text-xs text-fg placeholder:text-fg-faint focus:outline-none focus:border-accent transition-colors"
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") {
                                      insertBlock(captionInput.trim() ? `![${img.name}](${img.url} "${captionInput.trim()}")` : `![${img.name}](${img.url})`);
                                      setInsertingFor(null); setCaptionInput("");
                                    }
                                    if (e.key === "Escape") { setInsertingFor(null); setCaptionInput(""); }
                                  }}
                                />
                                <div className="flex gap-1.5">
                                  <button
                                    onClick={() => {
                                      insertBlock(captionInput.trim() ? `![${img.name}](${img.url} "${captionInput.trim()}")` : `![${img.name}](${img.url})`);
                                      setInsertingFor(null); setCaptionInput("");
                                    }}
                                    className="flex-1 px-2 py-1 rounded bg-accent text-accent-fg text-[10px] font-semibold hover:bg-accent-hover transition-colors"
                                  >
                                    Insert ✓
                                  </button>
                                  <button
                                    onClick={() => { setInsertingFor(null); setCaptionInput(""); }}
                                    className="px-2 py-1 rounded border border-border text-[10px] text-fg-faint hover:text-fg transition-colors"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div className="flex flex-wrap gap-1 mt-2">
                                <button
                                  onClick={() => insertBlock(`![${img.name}](${img.url})`)}
                                  title="Insert at cursor"
                                  className="px-2 py-0.5 rounded-md bg-accent text-accent-fg text-[10px] font-medium hover:bg-accent-hover transition-colors"
                                >
                                  Insert
                                </button>
                                <button
                                  onClick={() => setInsertingFor(img.url)}
                                  title="Insert with a caption below the image"
                                  className="px-2 py-0.5 rounded-md border border-border bg-surface-raised text-[10px] font-medium text-fg-muted hover:border-accent hover:text-fg transition-colors"
                                >
                                  + Caption
                                </button>
                                <button
                                  onClick={() => insertBlock(`<BlogImage\n  src="${img.url}"\n  alt="${img.name}"\n/>`)}
                                  title="Insert as full-width BlogImage with lightbox"
                                  className="px-2 py-0.5 rounded-md border border-border bg-surface-raised text-[10px] font-medium text-fg-muted hover:border-accent hover:text-fg transition-colors"
                                >
                                  Full-width
                                </button>
                                <button
                                  onClick={() => { setOgImage(img.url); setShowAdvancedMeta(true); }}
                                  title="Set as social preview / OG cover image"
                                  className="px-2 py-0.5 rounded-md border border-border bg-surface-raised text-[10px] font-medium text-amber-600 dark:text-amber-400 hover:border-amber-400 transition-colors"
                                >
                                  Cover
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {uploadedImages.length === 0 && !uploadingImg && (
                <p className="text-[10px] text-fg-faint text-center pb-1">
                  Uploaded images appear here, insert them anywhere in your post with the buttons above.
                </p>
              )}
            </div>
          </div>
        )}

        {/* Write panel */}
        {activePanel === "write" && (
          <div>
            <textarea
              ref={textareaRef}
              value={content}
              onChange={(e) => { setContent(e.target.value); if (showTemplates && e.target.value) setShowTemplates(false); }}
              onKeyDown={handleKeyDown}
              spellCheck
              aria-label="Content"
              className="w-full bg-bg px-5 sm:px-8 py-7 text-[0.9375rem] text-fg font-mono leading-[1.85] focus:outline-none resize-y"
              placeholder={`Write your post here…${"\n"}Keyboard shortcuts: ⌘B bold · ⌘I italic · ⌘K link · ⌘\` code · ⌘S save draft`}
              style={{ minHeight: "420px" }}
            />
            <div className="px-5 py-2.5 border-t border-border flex items-center justify-between rounded-b-card font-mono text-[0.6875rem] text-fg-subtle bg-surface">
              <span>{wordCount > 0 ? `${wordCount} words · ~${readingTime} min read` : "Start writing, use the toolbar above or keyboard shortcuts"}</span>
              <span className="font-mono hidden sm:block">⌘B · ⌘I · ⌘K · ⌘S save</span>
            </div>
          </div>
        )}

        {/* Preview panel */}
        {activePanel === "preview" && (
          <div className="bg-bg">
            <pre className="px-5 sm:px-8 pt-5 pb-4 text-[10px] font-mono leading-relaxed text-fg-faint bg-surface border-b border-border whitespace-pre-wrap overflow-x-auto">
              {postFrontmatter(true)}
            </pre>
            {/* `prose` = the same article styles the published page uses. */}
            <div className="prose mx-auto px-5 sm:px-8 py-10 font-[family-name:var(--font-blog)] leading-[1.85]"
              dangerouslySetInnerHTML={{ __html: mdxToHTML(content, "blog") }}
            />
          </div>
        )}
      </div>

      {/* ── Format Reference (collapsible) ───────────────────────────────────── */}
      <div className="rounded-card border border-border bg-surface overflow-hidden">
        <button onClick={() => setShowFormatRef(!showFormatRef)}
          className="w-full flex items-center justify-between px-5 py-3.5 hover:bg-surface-raised transition-colors">
          <span className="text-[10px] font-bold uppercase tracking-widest text-fg-subtle flex items-center gap-2">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/></svg>
            Format Reference, MDX Syntax
          </span>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={`text-fg-faint transition-transform shrink-0 ${showFormatRef ? "rotate-180" : ""}`}>
            <polyline points="6 9 12 15 18 9"/>
          </svg>
        </button>
        {showFormatRef && (
          <div className="border-t border-border px-5 py-5 space-y-6">
            {FORMAT_GUIDE.map((section) => (
              <div key={section.heading}>
                <div className="flex items-center gap-2 mb-2">
                  <span className="text-[10px] font-bold uppercase tracking-widest text-accent">{section.heading}</span>
                  <div className="flex-1 h-px bg-border-subtle" />
                </div>
                <div className="space-y-1.5">
                  {section.items.map((item) => (
                    <div key={item.label} className="rounded-lg border border-border-subtle bg-bg hover:border-border transition-colors overflow-hidden">
                      <div className="flex items-start justify-between gap-2 px-3 pt-2.5 pb-1">
                        <p className="text-[11px] font-semibold text-fg-muted">{item.label}</p>
                        <button onClick={() => copySnippet(item.syntax)}
                          className="shrink-0 text-pico font-semibold uppercase tracking-wider px-2 py-0.5 rounded border border-border text-fg-faint hover:text-accent hover:border-accent transition-colors">
                          {copiedSnippet === item.syntax ? "✓ Copied" : "Copy"}
                        </button>
                      </div>
                      {item.note && <p className="px-3 pb-1 text-[10px] text-fg-faint italic leading-relaxed">{item.note}</p>}
                      <pre onClick={() => copySnippet(item.syntax)}
                        className="px-3 pb-3 text-[11px] font-mono text-zinc-300 bg-zinc-950 leading-relaxed whitespace-pre-wrap overflow-x-auto cursor-pointer">
                        {item.syntax}
                      </pre>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ── Publish section (collapsible with checklist) ──────────────────────── */}
      <div className="rounded-card border border-border bg-surface overflow-hidden">
        <button onClick={() => setShowPublish(!showPublish)}
          className="w-full flex items-center justify-between px-5 py-4 hover:bg-surface-raised transition-colors">
          <div className="flex items-center gap-2">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-fg-faint">
              <path d="M7 17L17 7M17 7H7M17 7v10"/>
            </svg>
            <span className="text-[10px] font-bold uppercase tracking-widest text-fg-subtle">Publish to GitHub</span>
          </div>
          <div className="flex items-center gap-2.5">
            <div className="flex gap-0.5">
              {Object.values(checks).map((ok, i) => (
                <span key={i} className={`h-1.5 w-1.5 rounded-full ${ok ? "bg-emerald-500" : "bg-border-strong"}`} />
              ))}
            </div>
            <span className={`text-[10px] font-semibold ${allValid ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600 dark:text-amber-400"}`}>
              {checksCount}/{Object.keys(checks).length} ready
            </span>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={`text-fg-faint transition-transform ${showPublish ? "rotate-180" : ""}`}>
              <polyline points="6 9 12 15 18 9"/>
            </svg>
          </div>
        </button>

        {showPublish && (
          <div className="border-t border-border p-5 space-y-5">

            {/* Checklist */}
            <div>
              <p className="text-[10px] font-bold uppercase tracking-widest text-fg-subtle mb-3">Before you publish</p>
              <div className="grid sm:grid-cols-2 gap-1.5">
                {[
                  { key: "title",       label: "Post has a title",                     ok: checks.title },
                  { key: "slug",        label: "Slug is valid (lowercase, no spaces)",  ok: checks.slug },
                  { key: "description", label: "Description written (≤160 chars)",      ok: checks.description },
                  { key: "tags",        label: "At least one tag added",               ok: checks.tags },
                  { key: "content",     label: "Content is at least 50 words",         ok: checks.content },
                  { key: "pat",         label: "GitHub token saved",                   ok: checks.pat },
                ].map(({ key, label, ok }) => (
                  <div key={key} className="flex items-center gap-2 text-xs">
                    <span className={`shrink-0 w-4 h-4 rounded-full flex items-center justify-center text-pico font-bold ${ok ? "bg-emerald-500 text-white" : "bg-surface-raised border border-border text-fg-faint"}`}>
                      {ok ? "✓" : ""}
                    </span>
                    <span className={ok ? "text-fg-muted" : "text-fg-faint"}>{label}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* GitHub token */}
            <div>
              <p className="text-[10px] font-bold uppercase tracking-widest text-fg-subtle mb-2">GitHub Token</p>
              <div className="flex gap-2">
                <input
                  type={patVisible ? "text" : "password"}
                  value={githubPat}
                  onChange={(e) => { setGithubPat(e.target.value); setPatSaved(false); }}
                  placeholder="ghp_… (needs repo write scope)"
                  className="flex-1 min-w-0 rounded border border-border bg-bg px-3 py-2 text-sm text-fg font-mono placeholder:text-fg-faint focus:outline-none focus:border-accent transition-colors"
                />
                <button onClick={() => setPatVisible(!patVisible)}
                  className="shrink-0 px-3 rounded border border-border text-fg-faint hover:text-fg text-xs transition-colors">
                  {patVisible ? "Hide" : "Show"}
                </button>
                <button onClick={savePat}
                  className="shrink-0 px-4 rounded bg-fg text-bg text-xs font-semibold hover:opacity-80 transition-opacity">
                  {patSaved ? "Saved ✓" : "Save"}
                </button>
              </div>
              <p className="text-[10px] text-fg-faint mt-1.5">
                One-time setup, stored in your browser only. Generate at{" "}
                <a href="https://github.com/settings/tokens" target="_blank" rel="noopener noreferrer" className="text-accent underline">github.com/settings/tokens</a>
                {" "}with <code className="bg-surface-raised px-1 rounded text-[10px]">repo</code> write scope.
              </p>
            </div>

            {/* Result */}
            {result && (
              <div className={`rounded border px-4 py-3 text-sm flex items-start gap-2 ${result.ok ? "border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300" : "border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300"}`}>
                <span className="shrink-0 font-bold">{result.ok ? "✓" : "✗"}</span>
                <span>
                  {result.message}
                  {result.ok && slug && (
                    <> &nbsp;<a href={`/blog/${slug}`} target="_blank" rel="noopener noreferrer" className="underline font-medium">View /blog/{slug} →</a></>
                  )}
                </span>
              </div>
            )}

            {/* Publish button */}
            <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
              <div className="text-[10px] text-fg-faint leading-relaxed">
                <p>Commits <code className="bg-surface-raised px-1 rounded font-mono">{slug || "post-slug"}.mdx</code> to <code className="bg-surface-raised px-1 rounded font-mono">main</code>.</p>
                <p>GH Actions rebuilds the site. Your post is live in ~2 min.</p>
              </div>
              <button
                onClick={publish}
                disabled={publishing || !allValid}
                className="inline-flex items-center gap-2 rounded bg-gradient-to-r from-accent to-accent px-6 py-2.5 text-sm font-semibold text-white shadow-lg shadow-accent/20 hover:shadow-xl hover:shadow-accent/20 hover:-translate-y-px transition-all duration-200 disabled:opacity-40 disabled:cursor-not-allowed disabled:translate-y-0"
              >
                {publishing ? (
                  <><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" className="animate-spin"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>Publishing…</>
                ) : (
                  <>Publish to GitHub <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M7 17L17 7M17 7H7M17 7v10"/></svg></>
                )}
              </button>
            </div>

          </div>
        )}
      </div>

    </div>
  );
}
