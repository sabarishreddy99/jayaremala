import { describe, expect, it } from "vitest";
import matter from "gray-matter";
import { parseFragment } from "parse5";
import { buildFrontmatter, mdxToHTML, parseFrontmatter, readYamlList, type MdxKind } from "./mdx";

type Node = { nodeName: string; tagName?: string; attrs?: { name: string; value: string }[]; childNodes?: Node[]; value?: string };

/** Every element in the preview HTML, as the browser's parser reads it. */
function elements(html: string): Node[] {
  const out: Node[] = [];
  const walk = (n: Node) => {
    if (n.tagName) out.push(n);
    n.childNodes?.forEach(walk);
  };
  (parseFragment(html) as unknown as Node).childNodes?.forEach(walk);
  return out;
}
const attr = (n: Node, name: string) => n.attrs?.find((a) => a.name === name)?.value;
const KINDS: MdxKind[] = ["blog", "lab"];

// Values that break naive YAML quoting: quotes, backslashes, `: `, `#`,
// newlines, non-ASCII, flow-collection look-alikes, a document marker.
const NASTY = [
  'Why "RAG" fails', "C:\\path\\to\\thing \\n not a newline", "key: value", "# not a comment", "two\nlines",
  "café — naïve ’quotes’ 日本語 😀", "tab\there, it's 'single'", "- starts like a list", "[looks, like, flow]",
  "{a: 1}", "---", "line\u2028sep", "@at `tick` |pipe >gt *star &amp !bang %pct",
];

describe("buildFrontmatter", () => {
  it("writes the format the repo's posts use", () => {
    expect(buildFrontmatter({ title: "Welcome", date: "2026-06-01", publishedAt: "2025-10-23", description: "Hi", tags: ["ai", "rag"] }))
      .toBe('---\ntitle: "Welcome"\ndate: "2026-06-01"\npublishedAt: "2025-10-23"\ndescription: "Hi"\ntags: ["ai", "rag"]\n---');
  });

  it("leaves out undefined fields and writes empty lists as []", () => {
    expect(buildFrontmatter({ title: "T", publishedAt: undefined, tags: [], links: [] })).toBe('---\ntitle: "T"\ntags: []\nlinks: []\n---');
  });

  it.each(NASTY)("round-trips a blog post through gray-matter: %j", (v) => {
    const src = buildFrontmatter({ title: v, date: "2026-01-02", publishedAt: "2025-10-23", description: v, tags: [v, "plain"], image: `/blog/${v}` }) + "\nbody\n";
    const { data, content } = matter(src);
    expect(data).toEqual({ title: v, date: "2026-01-02", publishedAt: "2025-10-23", description: v, tags: [v, "plain"], image: `/blog/${v}` });
    expect(content).toBe("body\n");
  });

  it.each(NASTY)("round-trips a lab entry through gray-matter: %j", (v) => {
    const links = [{ label: v, url: `https://x.dev/${v}` }, { label: "Repo", url: "https://github.com/x/y" }];
    const src = buildFrontmatter({ title: v, status: "active", description: v, startedAt: "2026-01-02", updatedAt: "2026-01-03", tech: [v, "React"], links }) + "\n\nbody\n";
    expect(matter(src).data).toEqual({ title: v, status: "active", description: v, startedAt: "2026-01-02", updatedAt: "2026-01-03", tech: [v, "React"], links });
  });

  it.each(NASTY.filter((v) => !v.includes("\n")))("round-trips through the admin's own reader: %j", (v) => {
    const { meta, content } = parseFrontmatter(buildFrontmatter({ title: v, description: v, tags: [v, "plain"] }) + "\nbody");
    expect(meta.title).toBe(v);
    expect(meta.description).toBe(v);
    expect(readYamlList(meta.tags)).toEqual([v, "plain"]);
    expect(content).toBe("body");
  });
});

describe("parseFrontmatter", () => {
  it("reads hand-written values that are not JSON", () => {
    const { meta, content } = parseFrontmatter("---\ntitle: 'Single quoted'\ndate: 2026-01-01\ntags: [a, 'b c']\n---\n\nHello");
    expect(meta.title).toBe("Single quoted");
    expect(meta.date).toBe("2026-01-01");
    expect(readYamlList(meta.tags)).toEqual(["a", "b c"]);
    expect(content).toBe("Hello");
  });

  it("returns the whole text when there is no frontmatter", () => {
    expect(parseFrontmatter("# Just a body")).toEqual({ meta: {}, content: "# Just a body" });
  });
});

// Round 1's preview XSS payloads (03-frontend-admin B4): the report's three,
// then variants that defeated the earlier regex passes.
const XSS = [
  '![x" onerror="alert(1)](y)',
  '<BlogImage src="a.png" caption="<img src=x onerror=alert(2)>" />',
  "[click](javascript:alert(3))",
  'see ![x" onerror="alert(1)](y) here',
  "[click](java\tscript:alert(3))",
  "[click]( JaVaScRiPt:alert(3))",
  "![a](javascript:alert(3))",
  '[a](x" onmouseover="alert(6))',
  "![ onerror=alert(4) ](a[b](c) )",
  "```<img/src/onerror=alert(5)//\nx\n```",
  '<BlogImage src="x&quot; onerror=&quot;alert(7)" alt="a" />',
  "> **<script>alert(8)</script>**",
  '<Decision date="x" title="y">\n<img src=x onerror=alert(9)>\n</Decision>',
];

describe("mdxToHTML", () => {
  describe.each(KINDS)("%s preview", (kind) => {
    it.each(XSS)("runs no script for %j", (md) => {
      const live = elements(mdxToHTML(md, kind)).flatMap((n) => [
        ...(n.tagName === "script" ? ["<script>"] : []),
        ...(n.attrs ?? []).filter((a) => /^on/i.test(a.name)).map((a) => `${n.tagName} ${a.name}`),
        ...(n.attrs ?? []).filter((a) => ["href", "src"].includes(a.name) && /^(javascript|vbscript|data):/i.test(a.value.replace(/[\u0000-\u0020]/g, ""))).map((a) => `${n.tagName} ${a.name}=${a.value}`),
      ]);
      expect(live).toEqual([]);
    });

    it("keeps an attribute breakout as literal alt text", () => {
      const img = elements(mdxToHTML('![x" onerror="alert(1)](y)', kind)).find((n) => n.tagName === "img")!;
      expect(attr(img, "alt")).toBe('x" onerror="alert(1)');
      expect(attr(img, "src")).toBe("y");
    });

    it.each([
      ["https://example.com/a?b=1&c=2", "https://example.com/a?b=1&c=2"],
      ["/blog/welcome", "/blog/welcome"],
      ["#section", "#section"],
      ["mailto:a@b.c", "mailto:a@b.c"],
      ["HTTP://EXAMPLE.COM", "HTTP://EXAMPLE.COM"],
      ["javascript:alert(1)", "#"],
      ["JaVaScRiPt:alert(1)", "#"],
      ["java\tscript:alert(1)", "#"],
      [" javascript:alert(1)", "#"],
      ["vbscript:msgbox(1)", "#"],
      ["data:text/html,<script>alert(1)</script>", "#"],
    ])("link %j gets href %j", (url, href) => {
      const a = elements(mdxToHTML(`[go](${url})`, kind)).find((n) => n.tagName === "a")!;
      expect(attr(a, "href")).toBe(href);
    });

    it("filters image sources the same way", () => {
      const [ok, bad] = ["![a](/blog/a.png)", "![a](javascript:alert(1))"].map((md) => attr(elements(mdxToHTML(md, kind)).find((n) => n.tagName === "img")!, "src"));
      expect(ok).toBe("/blog/a.png");
      expect(bad).toBe("#");
    });
  });

  it("draws ```arch as the architecture frame in the lab, and as code in the blog", () => {
    const md = "```arch\n[ A ] ──▶ [ B ]\n```";
    expect(mdxToHTML(md, "lab")).toContain(">architecture</div>[ A ] ──▶ [ B ]</pre>");
    expect(mdxToHTML(md, "blog")).toContain("[Shiki highlights on publish, arch block]</div>[ A ] ──▶ [ B ]</pre>");
  });

  it("renders the blog's BlogImage as a captioned figure", () => {
    const els = elements(mdxToHTML('<BlogImage src="/blog/a.png" alt="Arch" caption="Cap & more" />', "blog"));
    expect(attr(els.find((n) => n.tagName === "img")!, "src")).toBe("/blog/a.png");
    expect(els.find((n) => n.tagName === "figcaption")!.childNodes![0].value).toBe("Cap & more");
  });
});
