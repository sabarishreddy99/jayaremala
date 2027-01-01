"use client";

import { useState } from "react";
import { useLoadOnMount } from "@/lib/hooks";
import { github, GitHubError } from "@/lib/admin/github";
import { getPat, setPat as storePat } from "@/lib/admin/tokens";

const FILE_PATH = "backend/data/knowledge/profile.json";

interface NowBlock {
  building: string;
  learning: string;
  reading: string;
  location: string;
  updated: string;
}

const FIELDS: { key: keyof Omit<NowBlock, "updated">; label: string; placeholder: string }[] = [
  {
    key: "building",
    label: "Building",
    placeholder: "e.g. itsjaya.com, AI-powered portfolio with RAG chatbot",
  },
  {
    key: "learning",
    label: "Learning",
    placeholder: "e.g. Recommendation systems at scale, collaborative filtering, two-tower models",
  },
  {
    key: "reading",
    label: "Reading",
    placeholder: "e.g. Designing Data-Intensive Applications, Martin Kleppmann",
  },
  {
    key: "location",
    label: "Location",
    placeholder: "e.g. Dallas, TX",
  },
];

export default function NowEditor() {
  const [pat, setPat]     = useState(getPat);
  const [patVisible, setPatVisible] = useState(false);
  const [loading, setLoading]       = useState(false);
  const [saving, setSaving]         = useState(false);
  const [result, setResult]         = useState<{ ok: boolean; message: string } | null>(null);
  const [loaded, setLoaded]         = useState(false);

  const [fields, setFields] = useState<Omit<NowBlock, "updated">>({
    building: "",
    learning: "",
    reading: "",
    location: "",
  });

  function savePat(value: string) {
    storePat(value.trim());
    setPat(value.trim());
  }

  function setField(key: keyof Omit<NowBlock, "updated">, value: string) {
    setFields((prev) => ({ ...prev, [key]: value }));
  }

  async function load() {
    if (!pat.trim()) return;
    setLoading(true);
    setResult(null);
    try {
      const profile = JSON.parse((await github(pat).readFile(FILE_PATH)).text);
      const now: Partial<NowBlock> = profile.now ?? {};
      setFields({
        building: now.building ?? "",
        learning: now.learning ?? "",
        reading:  now.reading  ?? "",
        location: now.location ?? "",
      });
      setLoaded(true);
    } catch (e: unknown) {
      setResult({ ok: false, message: e instanceof GitHubError ? `GitHub ${e.status}: ${e.statusText}` : `Error: ${(e as Error).message}` });
    } finally {
      setLoading(false);
    }
  }

  async function save() {
    if (!pat.trim() || !loaded) return;
    setSaving(true);
    setResult(null);
    try {
      const gh = github(pat);
      const current = await gh.readFile(FILE_PATH);
      const profile = JSON.parse(current.text);

      profile.now = {
        ...fields,
        updated: new Date().toISOString().split("T")[0],
      };

      const updated = JSON.stringify(profile, null, 2) + "\n";
      await gh.putFile(FILE_PATH, { text: updated }, "chore: update now page", current.sha);
      setResult({ ok: true, message: "Saved! GH Actions rebuilds the site in ~2 min." });
    } catch (e: unknown) {
      setResult({ ok: false, message: e instanceof GitHubError ? `GitHub: ${e.detail ?? e.statusText}` : `Error: ${(e as Error).message}` });
    } finally {
      setSaving(false);
    }
  }

  useLoadOnMount(load, !!pat.trim());

  return (
    <div className="rounded-2xl border border-border bg-surface p-5 sm:p-6 space-y-6 max-w-lg">
      <div className="flex items-center gap-2">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-fg-faint">
          <circle cx="12" cy="12" r="10"/><path d="M12 8v4l3 3"/>
        </svg>
        <h2 className="text-xs font-bold uppercase tracking-widest text-fg-faint">Now Page</h2>
      </div>

      {/* PAT */}
      <div className="space-y-1.5">
        <p className="text-[10px] font-bold uppercase tracking-widest text-fg-faint">GitHub Token</p>
        <div className="flex gap-2">
          <input
            type={patVisible ? "text" : "password"}
            value={pat}
            onChange={(e) => savePat(e.target.value)}
            placeholder="ghp_…"
            className="flex-1 rounded-xl border border-border bg-bg px-3 py-2 text-sm text-fg placeholder:text-fg-faint focus:outline-none focus:border-accent transition-colors"
          />
          <button
            onClick={() => setPatVisible((v) => !v)}
            className="px-3 py-2 rounded-xl border border-border text-xs text-fg-muted hover:text-fg transition-colors"
          >
            {patVisible ? "Hide" : "Show"}
          </button>
          <button
            onClick={load}
            disabled={!pat.trim() || loading}
            className="px-3 py-2 rounded-xl border border-border text-xs text-fg-muted hover:text-fg transition-colors disabled:opacity-40"
          >
            {loading ? "Loading…" : "Load"}
          </button>
        </div>
        <p className="text-[10px] text-fg-faint">Same token as other editors, needs repo write access.</p>
      </div>

      {/* Fields */}
      {FIELDS.map(({ key, label, placeholder }) => (
        <div key={key} className="space-y-1.5">
          <p className="text-[10px] font-bold uppercase tracking-widest text-fg-faint">{label}</p>
          <textarea
            rows={2}
            value={fields[key]}
            onChange={(e) => setField(key, e.target.value)}
            placeholder={placeholder}
            disabled={!loaded}
            className="w-full resize-none rounded-xl border border-border bg-bg px-3 py-2 text-sm text-fg placeholder:text-fg-faint focus:outline-none focus:border-accent transition-colors disabled:opacity-40"
          />
        </div>
      ))}

      {/* Preview */}
      {loaded && (
        <div className="rounded-xl border border-border bg-surface-raised px-4 py-3 space-y-2">
          <p className="text-[10px] font-bold uppercase tracking-widest text-fg-faint">Preview</p>
          {FIELDS.map(({ key, label }) => fields[key] && (
            <div key={key} className="flex gap-2 text-xs">
              <span className="text-fg-faint w-16 shrink-0">{label}</span>
              <span className="text-fg-subtle line-clamp-1">{fields[key]}</span>
            </div>
          ))}
          <p className="text-[10px] text-fg-faint">Updated: {new Date().toISOString().split("T")[0]}</p>
        </div>
      )}

      {/* Save */}
      <div className="flex items-center gap-3 flex-wrap">
        <button
          onClick={save}
          disabled={!pat.trim() || !loaded || saving}
          className="rounded-xl bg-fg text-bg px-5 py-2 text-sm font-semibold hover:opacity-80 transition-opacity disabled:opacity-40"
        >
          {saving ? "Saving…" : "Save & Deploy"}
        </button>
        {!loaded && pat.trim() && !loading && (
          <p className="text-[11px] text-fg-faint">Click Load to fetch current content first.</p>
        )}
      </div>

      {result && (
        <p className={`text-xs rounded-lg px-3 py-2 ${
          result.ok
            ? "bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800"
            : "bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-800"
        }`}>
          {result.message}
        </p>
      )}
    </div>
  );
}
