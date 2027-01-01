import { afterEach, describe, expect, it, vi } from "vitest";
import { decodeBase64Utf8, encodeBase64Utf8, github, GitHubError } from "./github";

const API = "https://api.github.com/repos/sabarishreddy99/jayaremala";

type Sent = { url: string; method: string; headers: Record<string, string>; body: unknown };

/** A fake GitHub: answers each request in turn and records what it received. */
function fakeGitHub(...answers: { status?: number; statusText?: string; json?: unknown; text?: string }[]) {
  const sent: Sent[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
    sent.push({ url, method: init.method ?? "GET", headers: init.headers as Record<string, string>, body: init.body ? JSON.parse(init.body as string) : undefined });
    const a = answers[sent.length - 1] ?? {};
    const status = a.status ?? 200;
    const body = a.text ?? (a.json === undefined ? "" : JSON.stringify(a.json));
    return new Response(status === 204 ? null : body, { status, statusText: a.statusText ?? "" });
  }));
  return sent;
}
afterEach(() => vi.unstubAllGlobals());

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64");
const UTF8 = ['Why "RAG" fails', "café — naïve ’quotes’", "日本語 😀", "line\nbreaks\r\nand tabs\t", ""];

describe("base64", () => {
  it.each(UTF8)("encodes %j as UTF-8", (s) => {
    expect(encodeBase64Utf8(s)).toBe(b64(s));
  });
  it.each(UTF8)("decodes %j, including GitHub's line-wrapped base64", (s) => {
    expect(decodeBase64Utf8(b64(s).replace(/(.{8})/g, "$1\n"))).toBe(s);
  });
});

describe("github client", () => {
  it("reads a file as UTF-8 text with its sha, sending the token", async () => {
    const sent = fakeGitHub({ json: { content: b64("{\"q\": \"It’s — café\"}").replace(/(.{20})/g, "$1\n"), sha: "abc" } });
    const file = await github("  ghp_x  ").readFile("backend/data/knowledge/quotes.json");
    expect(file).toEqual({ text: "{\"q\": \"It’s — café\"}", sha: "abc" });
    expect(sent[0].url).toBe(`${API}/contents/backend/data/knowledge/quotes.json`);
    expect(sent[0].method).toBe("GET");
    expect(sent[0].headers).toEqual({ Authorization: "Bearer ghp_x", Accept: "application/vnd.github+json" });
  });

  it("reads at a given commit", async () => {
    const sent = fakeGitHub({ json: { content: b64("{}"), sha: "s" } });
    await github("t").readFile("a.json", "c0ffee");
    expect(sent[0].url).toBe(`${API}/contents/a.json?ref=c0ffee`);
  });

  it("throws a GitHubError carrying GitHub's status and message", async () => {
    fakeGitHub({ status: 403, statusText: "Forbidden", json: { message: "Bad credentials" } });
    const err = await github("t").readFile("a.json").catch((e) => e);
    expect(err).toBeInstanceOf(GitHubError);
    expect(err).toMatchObject({ status: 403, statusText: "Forbidden", detail: "Bad credentials", message: "GitHub 403: Bad credentials" });
  });

  it("falls back to the status text when the error body is not JSON", async () => {
    fakeGitHub({ status: 502, statusText: "Bad Gateway", text: "<html>" });
    await expect(github("t").listDir("x")).rejects.toMatchObject({ status: 502, detail: undefined, message: "GitHub 502: Bad Gateway" });
  });

  it("reports a missing file as no sha, and any other failure as an error", async () => {
    fakeGitHub({ status: 404, json: { message: "Not Found" } }, { json: { sha: "s1" } }, { status: 500, statusText: "Server Error" });
    const gh = github("t");
    await expect(gh.fileSha("new.mdx")).resolves.toBeUndefined();
    await expect(gh.fileSha("old.mdx")).resolves.toBe("s1");
    await expect(gh.fileSha("x.mdx")).rejects.toBeInstanceOf(GitHubError);
  });

  it("writes text as UTF-8 base64 on main, replacing the named version", async () => {
    const sent = fakeGitHub({ json: { content: { sha: "new" } } }, { json: { content: { sha: "n2" } } });
    const gh = github("t");
    await expect(gh.putFile("p/a.mdx", { text: "café\n" }, "blog: update a", "old")).resolves.toBe("new");
    await gh.putFile("p/b.png", { base64: "iVBORw0K" }, "blog: upload b");
    expect(sent[0]).toMatchObject({ url: `${API}/contents/p/a.mdx`, method: "PUT", body: { message: "blog: update a", content: b64("café\n"), branch: "main", sha: "old" } });
    expect(sent[0].headers["Content-Type"]).toBe("application/json");
    expect(sent[1].body).toEqual({ message: "blog: upload b", content: "iVBORw0K", branch: "main" });
  });

  it("deletes a file by its sha", async () => {
    const sent = fakeGitHub({ json: {} });
    await github("t").deleteFile("p/a.mdx", "s9", "blog: delete a");
    expect(sent[0]).toMatchObject({ url: `${API}/contents/p/a.mdx`, method: "DELETE", body: { message: "blog: delete a", sha: "s9", branch: "main" } });
  });

  it("commits a tree on top of main's head, then moves main to it", async () => {
    const sent = fakeGitHub(
      { json: { object: { sha: "head1" } } },
      { json: { tree: { sha: "tree1" } } },
      { status: 201, json: { sha: "tree2" } },
      { status: 201, json: { sha: "commit2" } },
      { json: {} },
    );
    const gh = github("t");
    const head = await gh.head();
    expect(head).toEqual({ commit: "head1", tree: "tree1" });
    await gh.commitTree(head, [{ path: "a.json", content: "{}\n" }, { path: "img.png", sha: "blob1" }], "chore: two files");
    expect(sent.map((r) => `${r.method} ${r.url.slice(API.length)}`)).toEqual([
      "GET /git/ref/heads/main", "GET /git/commits/head1", "POST /git/trees", "POST /git/commits", "PATCH /git/refs/heads/main",
    ]);
    expect(sent[2].body).toEqual({ base_tree: "tree1", tree: [
      { path: "a.json", mode: "100644", type: "blob", content: "{}\n" },
      { path: "img.png", mode: "100644", type: "blob", sha: "blob1" },
    ] });
    expect(sent[3].body).toEqual({ message: "chore: two files", tree: "tree2", parents: ["head1"] });
    expect(sent[4].body).toEqual({ sha: "commit2" });
  });

  it("stops before moving main when the commit fails", async () => {
    const sent = fakeGitHub({ status: 201, json: { sha: "tree2" } }, { status: 422, statusText: "Unprocessable", json: { message: "Update is not a fast forward" } });
    await expect(github("t").commitTree({ commit: "h", tree: "t" }, [{ path: "a", content: "" }], "m")).rejects.toMatchObject({ status: 422 });
    expect(sent).toHaveLength(2);
  });

  it("starts a workflow on main and accepts GitHub's empty 204", async () => {
    const sent = fakeGitHub({ status: 204 });
    await github("t").dispatchWorkflow("deploy.yml", { target: "frontend" });
    expect(sent[0]).toMatchObject({ url: `${API}/actions/workflows/deploy.yml/dispatches`, method: "POST", body: { ref: "main", inputs: { target: "frontend" } } });
  });
});
