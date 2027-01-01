/**
 * The one GitHub client for the admin: every read and write of the repo goes
 * through here. Each call takes the token it should use, so an editor can use
 * the token typed into its own field before it is saved.
 *
 * Any non-2xx answer throws a GitHubError; nothing is ever read as empty.
 */

const REPO = "sabarishreddy99/jayaremala";
const API = `https://api.github.com/repos/${REPO}`;

export class GitHubError extends Error {
  /** `detail` is GitHub's own message, when it sent one. */
  constructor(readonly status: number, readonly statusText: string, readonly detail?: string) {
    super(`GitHub ${status}: ${detail ?? statusText}`);
    this.name = "GitHubError";
  }
}

export function encodeBase64Utf8(text: string): string {
  let binary = "";
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export function decodeBase64Utf8(b64: string): string {
  const bytes = Uint8Array.from(atob(b64.replace(/\n/g, "")), (c) => c.charCodeAt(0));
  return new TextDecoder("utf-8").decode(bytes);
}

export interface RepoFile { text: string; sha: string }
export interface DirEntry { name: string; path: string; sha: string; type: string }
/** What a contents write stores: text (encoded as UTF-8) or bytes already in base64. */
export type FileBody = { text: string } | { base64: string };
/** A tree entry: text content GitHub turns into a blob, or an existing blob. */
export type TreeFile = { path: string; content: string } | { path: string; sha: string };
export interface Head { commit: string; tree: string }

export function github(pat: string) {
  async function call<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
    const headers: Record<string, string> = { Authorization: `Bearer ${pat.trim()}`, Accept: "application/vnd.github+json" };
    if (init.body !== undefined) headers["Content-Type"] = "application/json";
    const res = await fetch(`${API}/${path}`, {
      method: init.method,
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
    const data = res.status === 204 ? undefined : await res.json().catch(() => undefined);
    if (!res.ok) {
      const detail = (data as { message?: unknown } | undefined)?.message;
      throw new GitHubError(res.status, res.statusText, typeof detail === "string" ? detail : undefined);
    }
    return data as T;
  }

  return {
    async readFile(path: string, ref?: string): Promise<RepoFile> {
      const d = await call<{ content: string; sha: string }>(`contents/${path}${ref ? `?ref=${ref}` : ""}`);
      return { text: decodeBase64Utf8(d.content), sha: d.sha };
    },

    /** The file's blob sha, or undefined when the file does not exist yet. */
    async fileSha(path: string): Promise<string | undefined> {
      try {
        return (await call<{ sha: string }>(`contents/${path}`)).sha;
      } catch (e) {
        if (e instanceof GitHubError && e.status === 404) return undefined;
        throw e;
      }
    },

    listDir(path: string): Promise<DirEntry[]> {
      return call<DirEntry[]>(`contents/${path}`);
    },

    /** Create the file, or replace it when `sha` names the version being replaced. Returns the new blob sha. */
    async putFile(path: string, body: FileBody, message: string, sha?: string): Promise<string> {
      const content = "text" in body ? encodeBase64Utf8(body.text) : body.base64;
      const d = await call<{ content: { sha: string } }>(`contents/${path}`, {
        method: "PUT",
        body: { message, content, branch: "main", ...(sha ? { sha } : {}) },
      });
      return d.content.sha;
    },

    async deleteFile(path: string, sha: string, message: string): Promise<void> {
      await call(`contents/${path}`, { method: "DELETE", body: { message, sha, branch: "main" } });
    },

    /** The latest commit on main and its tree. */
    async head(): Promise<Head> {
      const ref = await call<{ object: { sha: string } }>("git/ref/heads/main");
      const commit = await call<{ tree: { sha: string } }>(`git/commits/${ref.object.sha}`);
      return { commit: ref.object.sha, tree: commit.tree.sha };
    },

    /** Store bytes (base64) as a blob, for trees that carry binary files. */
    async createBlob(base64: string): Promise<string> {
      return (await call<{ sha: string }>("git/blobs", { method: "POST", body: { content: base64, encoding: "base64" } })).sha;
    },

    /** One commit on top of `head` holding every file, then main moves to it. */
    async commitTree(head: Head, files: TreeFile[], message: string): Promise<void> {
      const tree = files.map((f) => ({ path: f.path, mode: "100644", type: "blob", ...("content" in f ? { content: f.content } : { sha: f.sha }) }));
      const newTree = await call<{ sha: string }>("git/trees", { method: "POST", body: { base_tree: head.tree, tree } });
      const commit = await call<{ sha: string }>("git/commits", { method: "POST", body: { message, tree: newTree.sha, parents: [head.commit] } });
      await call("git/refs/heads/main", { method: "PATCH", body: { sha: commit.sha } });
    },

    /** Start a workflow run on main. */
    async dispatchWorkflow(workflow: string, inputs: Record<string, string>): Promise<void> {
      await call(`actions/workflows/${workflow}/dispatches`, { method: "POST", body: { ref: "main", inputs } });
    },
  };
}
