import { useState } from "react";
import { applyStaged, useGitHubStaging } from "@/lib/admin/githubStaging";
import { github, GitHubError } from "@/lib/admin/github";
import { getPat, setPat as storePat } from "@/lib/admin/tokens";

export function useGitHubFile(filePath: string) {
  const staging = useGitHubStaging();
  const [pat, setPat]           = useState(getPat);
  const [patVisible, setPatVisible] = useState(false);
  const [loading, setLoading]   = useState(false);
  const [saving, setSaving]     = useState(false);
  const [loaded, setLoaded]     = useState(false);
  const [result, setResult]     = useState<{ ok: boolean; message: string } | null>(null);

  function updatePat(v: string) {
    const t = v.trim();
    if (typeof window !== "undefined") storePat(t);
    setPat(t);
  }

  async function load<T = unknown>(): Promise<T | null> {
    if (!pat) return null;
    setLoading(true);
    setResult(null);
    try {
      let parsed = JSON.parse((await github(pat).readFile(filePath)).text) as T;
      // Show what is already staged for this file, so switching editors never
      // appears to lose an unpublished change.
      const pending = staging?.staged[filePath];
      if (pending) parsed = applyStaged(parsed, pending) as T;
      setLoaded(true);
      return parsed;
    } catch (e: unknown) {
      setResult({ ok: false, message: e instanceof GitHubError ? `GitHub ${e.status}: ${e.statusText}` : `Error: ${(e as Error).message}` });
      return null;
    } finally {
      setLoading(false);
    }
  }

  // Save now STAGES the change (no commit). The PublishBar commits everything staged
  // across all editors in a single GitHub commit → one CI deploy.
  async function save(data: unknown, message: string): Promise<boolean> {
    if (!pat || !loaded) return false;
    if (!staging) {
      setResult({ ok: false, message: "Staging unavailable (open inside the admin page)." });
      return false;
    }
    setSaving(true);
    staging.stage(filePath, data, message);
    setResult({ ok: true, message: "Staged, hit “Publish all” at the bottom to deploy." });
    setSaving(false);
    return true;
  }

  // Stage only some top-level keys of the file. Use this whenever an editor
  // owns a slice of a shared file (profile.json, site.json): the keys are
  // applied to the latest copy on GitHub at publish time.
  async function savePatch(patch: Record<string, unknown>, message: string): Promise<boolean> {
    if (!pat || !loaded) return false;
    if (!staging) {
      setResult({ ok: false, message: "Staging unavailable (open inside the admin page)." });
      return false;
    }
    setSaving(true);
    staging.stagePatch(filePath, patch, message);
    setResult({ ok: true, message: "Staged, hit “Publish all” at the bottom to deploy." });
    setSaving(false);
    return true;
  }

  return { pat, patVisible, setPatVisible, updatePat, loading, saving, loaded, result, load, save, savePatch };
}
