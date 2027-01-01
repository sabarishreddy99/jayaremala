"use client";

import { createContext, useCallback, useContext, useState } from "react";
import { github, GitHubError } from "./github";
import { getPat } from "./tokens";

export type RebuildResult = "started" | "no-token" | "failed";

/**
 * Rebuild the static site (frontend only) after a live save, so the post gets
 * a real page, sitemap and feed entry, and search and the home page list it.
 * The build reads posts from the content API, so nothing is committed.
 *
 * Needs a token that may run workflows (fine-grained: Actions read/write;
 * classic: `workflow`). Saves in quick succession collapse: the workflow's
 * concurrency group keeps at most one run waiting, so the last save wins.
 */
export async function triggerSiteRebuild(): Promise<RebuildResult> {
  const pat = getPat().trim();
  if (!pat) return "no-token";
  try {
    await github(pat).dispatchWorkflow("deploy.yml", { target: "frontend" });
    return "started";
  } catch {
    return "failed";
  }
}

/** The save message's second sentence, saying what the site rebuild did. */
export function rebuildNote(r: RebuildResult): string {
  if (r === "started") return " Site rebuilding, its page is up in about 3 min.";
  if (r === "no-token") return " Add a GitHub token (with Actions access) so the site rebuilds; until then it shows in lists only.";
  return " The site rebuild could not start (check the token has Actions access); it shows in lists until the next deploy.";
}

/**
 * A staged file is either a whole replacement (`patch` false — list files like
 * experience.json) or a set of top-level keys to change (`patch` true — the
 * many editors that each own a slice of profile.json or site.json).
 *
 * Patches are merged with each other as they are staged, and applied to the
 * *latest* copy on GitHub at publish time. So two editors never undo each
 * other, and a direct commit made meanwhile (the Now / Availability editors)
 * is never reverted by an older staged copy.
 */
export type StagedFile = { data: unknown; message: string; patch?: boolean };
export type Staged = Record<string, StagedFile>;

/** Stage `patch` for `path`, folding it into whatever is already staged there. */
export function stagePatchInto(staged: Staged, path: string, patch: Record<string, unknown>, message: string): Staged {
  const before = staged[path];
  if (before && !before.patch) {
    // A whole-file edit is already staged: fold the patch into it.
    return { ...staged, [path]: { data: { ...(before.data as object), ...patch }, message: `${before.message}; ${message}` } };
  }
  const data = { ...((before?.data as object) ?? {}), ...patch };
  return { ...staged, [path]: { data, message: before ? `${before.message}; ${message}` : message, patch: true } };
}

/** The file once a staged change is applied: the patch over `current`, or the staged whole file. */
export function applyStaged(current: unknown, file: StagedFile): unknown {
  return file.patch ? { ...(current as object), ...(file.data as object) } : file.data;
}

interface StagingCtx {
  staged: Staged;
  count: number;
  stage: (path: string, data: unknown, message: string) => void;
  stagePatch: (path: string, patch: Record<string, unknown>, message: string) => void;
  unstage: (path: string) => void;
  clear: () => void;
  publishAll: () => Promise<boolean>;
  publishing: boolean;
  result: { ok: boolean; message: string } | null;
  dismissResult: () => void;
}

const Ctx = createContext<StagingCtx | null>(null);

export function GitHubStagingProvider({ children }: { children: React.ReactNode }) {
  const [staged, setStaged] = useState<Staged>({});
  const [publishing, setPublishing] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  const stage = useCallback((path: string, data: unknown, message: string) => {
    setStaged((prev) => ({ ...prev, [path]: { data, message } }));
  }, []);
  const stagePatch = useCallback((path: string, patch: Record<string, unknown>, message: string) => {
    setStaged((prev) => stagePatchInto(prev, path, patch, message));
  }, []);
  const unstage = useCallback((path: string) => {
    setStaged((prev) => {
      const next = { ...prev };
      delete next[path];
      return next;
    });
  }, []);
  const clear = useCallback(() => setStaged({}), []);
  const dismissResult = useCallback(() => setResult(null), []);

  const publishAll = useCallback(async (): Promise<boolean> => {
    const pat = getPat();
    const entries = Object.entries(staged);
    if (!pat) {
      setResult({ ok: false, message: "Add your GitHub token in any editor first." });
      return false;
    }
    if (entries.length === 0) return false;

    setPublishing(true);
    setResult(null);
    const gh = github(pat);
    try {
      // One tree with every staged file, on top of main as it is right now.
      // A patch is only staged after its editor loaded the file, so any failed
      // read (404 included) aborts: treating it as {} would commit a file
      // holding only the patched keys.
      const head = await gh.head();
      const tree = await Promise.all(entries.map(async ([path, file]) => {
        let current: unknown;
        if (file.patch) {
          const onMain = await gh.readFile(path, head.commit).catch((e: unknown) => {
            throw e instanceof GitHubError ? new Error(`could not read ${path} (GitHub ${e.status}), nothing was published`) : e;
          });
          current = JSON.parse(onMain.text);
        }
        return { path, content: JSON.stringify(applyStaged(current, file), null, 2) + "\n" };
      }));
      const message =
        `chore(admin): update ${entries.length} section${entries.length > 1 ? "s" : ""}\n\n` +
        entries.map(([p, { message }]) => `- ${p}: ${message}`).join("\n");
      await gh.commitTree(head, tree, message);

      setResult({ ok: true, message: `Published ${entries.length} change${entries.length > 1 ? "s" : ""} in one commit, CI redeploys in ~2 min.` });
      setStaged({});
      return true;
    } catch (e) {
      setResult({ ok: false, message: `Publish failed: ${(e as Error).message}` });
      return false;
    } finally {
      setPublishing(false);
    }
  }, [staged]);

  return (
    <Ctx.Provider value={{ staged, count: Object.keys(staged).length, stage, stagePatch, unstage, clear, publishAll, publishing, result, dismissResult }}>
      {children}
    </Ctx.Provider>
  );
}

/** Null when used outside the admin provider. */
export function useGitHubStaging(): StagingCtx | null {
  return useContext(Ctx);
}
