"use client";

import { useState } from "react";
import { API_BASE_URL } from "@/lib/api/client";
import { github, GitHubError } from "@/lib/admin/github";
import { getAdminToken, getPat, setPat } from "@/lib/admin/tokens";

// ── QuotesEditor ──────────────────────────────────────────────────────────────

interface QuoteEntry {
  id: string;
  text: string;
  author: string;
  source: string | null;
  category: string;
  favorite: boolean;
  featured?: boolean;
  addedAt: string;
}

const QUOTE_CATEGORIES = ["Work", "Life", "Technology", "Philosophy", "Creativity", "Mindset"];

export function QuotesEditor() {
  const [quotes, setQuotes]         = useState<QuoteEntry[]>([]);
  const [sha, setSha]               = useState<string | null>(null);
  const [loading, setLoading]       = useState(false);
  const [saving, setSaving]         = useState(false);
  const [loadResult, setLoadResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [saveResult, setSaveResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [githubPat, setGithubPat]   = useState(getPat);
  const [patVisible, setPatVisible] = useState(false);

  // New quote form state
  const [newText, setNewText]         = useState("");
  const [newAuthor, setNewAuthor]     = useState("");
  const [newSource, setNewSource]     = useState("");
  const [newCategory, setNewCategory] = useState("Technology");
  const [newFavorite, setNewFavorite] = useState(false);

  // Edit state
  const [editingId, setEditingId]   = useState<string | null>(null);
  const [editFields, setEditFields] = useState<Partial<QuoteEntry>>({});

  const QUOTES_JSON = "backend/data/knowledge/quotes.json";

  async function loadFromGitHub() {
    if (!githubPat.trim()) { setLoadResult({ ok: false, message: "GitHub PAT required." }); return; }
    setLoading(true);
    setLoadResult(null);
    try {
      const file = await github(githubPat).readFile(QUOTES_JSON);
      setSha(file.sha);
      const decoded = JSON.parse(file.text);
      setQuotes(decoded);
      setLoadResult({ ok: true, message: `Loaded ${decoded.length} quotes.` });
    } catch (e: unknown) {
      setLoadResult({ ok: false, message: e instanceof GitHubError ? `GitHub: ${e.status} ${e.statusText}` : `Error: ${(e as Error).message}` });
    } finally {
      setLoading(false);
    }
  }

  async function saveToGitHub(updatedQuotes: QuoteEntry[]) {
    if (!githubPat.trim()) { setSaveResult({ ok: false, message: "GitHub PAT required." }); return; }
    setSaving(true);
    setSaveResult(null);
    try {
      setSha(await github(githubPat).putFile(QUOTES_JSON, { text: JSON.stringify(updatedQuotes, null, 2) }, "quotes: update", sha ?? undefined));
      setQuotes(updatedQuotes);
      setSaveResult({ ok: true, message: "Saved! GH Actions will sync to frontend in ~2 min." });
      // Sync changes to backend Content API for immediate Avocado (ChromaDB) update.
      // quotes (closure) = pre-save state; updatedQuotes = new state.
      const adminTk = getAdminToken();
      if (adminTk) {
        const oldById = new Map(quotes.map((q) => [q.id, q]));
        const newById = new Map(updatedQuotes.map((q) => [q.id, q]));
        const apiHdrs = { "Content-Type": "application/json", Authorization: `Bearer ${adminTk}` };
        for (const [id] of oldById) {
          if (!newById.has(id)) {
            void fetch(`${API_BASE_URL}/content/quotes/${id}`, { method: "DELETE", headers: { Authorization: `Bearer ${adminTk}` } }).catch(() => {});
          }
        }
        for (const [id, q] of newById) {
          const qBody = { quote_id: q.id, text: q.text, author: q.author, source: q.source ?? null, category: q.category, favorite: q.favorite, featured: q.featured ?? false, added_at: q.addedAt };
          if (!oldById.has(id)) {
            void fetch(`${API_BASE_URL}/content/quotes`, { method: "POST", headers: apiHdrs, body: JSON.stringify(qBody) }).catch(() => {});
          } else {
            void fetch(`${API_BASE_URL}/content/quotes/${id}`, { method: "PUT", headers: apiHdrs, body: JSON.stringify(qBody) }).catch(() => {});
          }
        }
      }
    } catch (e: unknown) {
      setSaveResult({ ok: false, message: e instanceof GitHubError ? `GitHub: ${e.detail ?? e.statusText}` : `Error: ${(e as Error).message}` });
    } finally {
      setSaving(false);
    }
  }

  function addQuote() {
    if (!newText.trim() || !newAuthor.trim()) return;
    const newQuote: QuoteEntry = {
      id: `q${Date.now()}`,
      text: newText.trim(),
      author: newAuthor.trim(),
      source: newSource.trim() || null,
      category: newCategory,
      favorite: newFavorite,
      addedAt: new Date().toISOString().slice(0, 10),
    };
    const updated = [...quotes, newQuote];
    setNewText(""); setNewAuthor(""); setNewSource(""); setNewCategory("Technology"); setNewFavorite(false);
    saveToGitHub(updated);
  }

  function deleteQuote(id: string) {
    saveToGitHub(quotes.filter((q) => q.id !== id));
  }

  function toggleFeatured(id: string) {
    const already = quotes.find((q) => q.id === id)?.featured;
    const updated = quotes.map((q) => ({
      ...q,
      featured: !already && q.id === id ? true : undefined,
    }));
    saveToGitHub(updated);
  }

  function startEdit(q: QuoteEntry) {
    setEditingId(q.id);
    setEditFields({ text: q.text, author: q.author, source: q.source ?? "", category: q.category, favorite: q.favorite, featured: q.featured ?? false });
  }

  function saveEdit(id: string) {
    const updated = quotes.map((q) => {
      if (q.id !== id) return editFields.featured ? { ...q, featured: undefined } : q;
      return { ...q, ...editFields, source: (editFields.source as string | undefined)?.trim() || null, featured: editFields.featured ? true : undefined };
    });
    setEditingId(null);
    saveToGitHub(updated);
  }

  const inputCls = "w-full rounded border border-border bg-bg px-3 py-2 text-sm text-fg placeholder:text-fg-faint focus:outline-none focus:border-accent transition-colors";
  const labelCls = "block text-[11px] font-semibold text-fg-muted mb-1";

  return (
    <div className="space-y-6">

      {/* PAT + Load */}
      <div className="rounded-xl border border-border bg-surface p-5 space-y-4">
        <h2 className="text-xs font-bold uppercase tracking-widest text-fg-subtle">GitHub Access</h2>
        <div className="flex gap-2">
          <div className="relative flex-1">
            <input
              type={patVisible ? "text" : "password"}
              value={githubPat}
              onChange={(e) => { setGithubPat(e.target.value); setPat(e.target.value); }}
              placeholder="ghp_…"
              className={inputCls}
            />
            <button
              type="button"
              onClick={() => setPatVisible(!patVisible)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-fg-faint hover:text-fg-muted text-[10px]"
            >
              {patVisible ? "hide" : "show"}
            </button>
          </div>
          <button
            onClick={loadFromGitHub}
            disabled={loading || !githubPat.trim()}
            className="shrink-0 px-4 py-2 rounded bg-fg text-bg text-xs font-semibold hover:opacity-80 disabled:opacity-40 transition-opacity"
          >
            {loading ? "Loading…" : "Load"}
          </button>
        </div>
        {loadResult && (
          <p className={`text-xs ${loadResult.ok ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}`}>
            {loadResult.message}
          </p>
        )}
      </div>

      {/* Add new quote */}
      <div className="rounded-xl border border-border bg-surface p-5 space-y-4">
        <h2 className="text-xs font-bold uppercase tracking-widest text-fg-subtle">Add New Quote</h2>
        <div>
          <label className={labelCls}>Quote text *</label>
          <textarea
            value={newText}
            onChange={(e) => setNewText(e.target.value)}
            placeholder="The best way to predict the future is to invent it."
            rows={3}
            className={`${inputCls} resize-none`}
          />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className={labelCls}>Author *</label>
            <input value={newAuthor} onChange={(e) => setNewAuthor(e.target.value)} placeholder="Alan Kay" className={inputCls} />
          </div>
          <div>
            <label className={labelCls}>Source / Book</label>
            <input value={newSource} onChange={(e) => setNewSource(e.target.value)} placeholder="Profiles of the Future (optional)" className={inputCls} />
          </div>
        </div>
        <div className="flex items-center gap-4">
          <div className="flex-1">
            <label className={labelCls}>Category</label>
            <select value={newCategory} onChange={(e) => setNewCategory(e.target.value)} className={inputCls}>
              {QUOTE_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
            </select>
          </div>
          <label className="flex items-center gap-2 cursor-pointer mt-5">
            <input type="checkbox" checked={newFavorite} onChange={(e) => setNewFavorite(e.target.checked)} className="rounded" />
            <span className="text-xs font-medium text-fg-muted flex items-center gap-1">
              Favorite
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
            </span>
          </label>
        </div>
        <button
          onClick={addQuote}
          disabled={!newText.trim() || !newAuthor.trim() || saving || !githubPat.trim()}
          className="w-full rounded bg-accent text-accent-fg py-2 text-sm font-semibold hover:bg-accent-hover disabled:opacity-40 transition-colors"
        >
          {saving ? "Saving…" : "Add Quote → GitHub"}
        </button>
        {saveResult && (
          <p className={`text-xs text-center ${saveResult.ok ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}`}>
            {saveResult.message}
          </p>
        )}
      </div>

      {/* Existing quotes list */}
      {quotes.length > 0 && (
        <div className="rounded-card border border-border bg-surface overflow-hidden">
          <div className="px-5 py-4 border-b border-border flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase tracking-widest text-fg-subtle">{quotes.length} Quotes</h2>
          </div>
          <div className="divide-y divide-border">
            {quotes.map((q) => (
              <div key={q.id} className="px-5 py-4">
                {editingId === q.id ? (
                  <div className="space-y-3">
                    <textarea
                      value={editFields.text ?? ""}
                      onChange={(e) => setEditFields((p) => ({ ...p, text: e.target.value }))}
                      rows={3}
                      className={`${inputCls} resize-none`}
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <input
                        value={editFields.author ?? ""}
                        onChange={(e) => setEditFields((p) => ({ ...p, author: e.target.value }))}
                        placeholder="Author"
                        className={inputCls}
                      />
                      <input
                        value={(editFields.source as string | null | undefined) ?? ""}
                        onChange={(e) => setEditFields((p) => ({ ...p, source: e.target.value }))}
                        placeholder="Source (optional)"
                        className={inputCls}
                      />
                    </div>
                    <div className="flex items-center gap-4">
                      <select
                        value={editFields.category ?? "Technology"}
                        onChange={(e) => setEditFields((p) => ({ ...p, category: e.target.value }))}
                        className={`${inputCls} flex-1`}
                      >
                        {QUOTE_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
                      </select>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={editFields.favorite ?? false}
                          onChange={(e) => setEditFields((p) => ({ ...p, favorite: e.target.checked }))}
                          className="rounded"
                        />
                        <span className="text-xs font-medium text-fg-muted">Favorite</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={editFields.featured ?? false}
                          onChange={(e) => setEditFields((p) => ({ ...p, featured: e.target.checked }))}
                          className="rounded"
                        />
                        <span className="text-xs font-medium text-accent">Featured on home</span>
                      </label>
                      <button onClick={() => saveEdit(q.id)} disabled={saving} className="px-3 py-1.5 rounded bg-accent text-accent-fg text-xs font-semibold hover:bg-accent-hover disabled:opacity-40 transition-colors">
                        {saving ? "…" : "Save"}
                      </button>
                      <button onClick={() => setEditingId(null)} className="px-3 py-1.5 rounded border border-border text-xs text-fg-faint hover:text-fg transition-colors">
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1">
                        <span className="text-[10px] font-semibold text-accent  uppercase tracking-wider">{q.category}</span>
                        {q.favorite && <svg width="10" height="10" viewBox="0 0 24 24" fill="#fbbf24" stroke="#fbbf24" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>}
                        {q.featured && (
                          <span className="text-[9px] font-bold uppercase tracking-widest px-1.5 py-0.5 rounded-sm bg-accent-light  text-accent  border border-accent/40 ">
                            Featured
                          </span>
                        )}
                      </div>
                      <p className="text-sm text-fg leading-relaxed line-clamp-2">{q.text}</p>
                      <p className="text-[11px] text-fg-faint mt-1">
                       , {q.author}{q.source ? `, ${q.source}` : ""}
                      </p>
                    </div>
                    <div className="flex flex-col gap-1 shrink-0">
                      <button
                        onClick={() => toggleFeatured(q.id)}
                        disabled={saving}
                        title={q.featured ? "Remove from home" : "Feature on home"}
                        className={`text-[10px] px-2 py-1 rounded transition-colors disabled:opacity-40 ${
                          q.featured
                            ? "text-accent  bg-accent-light  hover:bg-accent-light "
                            : "text-fg-faint hover:text-accent hover:bg-accent-light "
                        }`}
                      >
                        <span className="inline-flex items-center gap-1">
                          <svg width="10" height="10" viewBox="0 0 24 24" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"
                            className={q.featured ? "fill-accent stroke-accent" : "fill-none stroke-current"}>
                            <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>
                          </svg>
                          {q.featured ? "Featured" : "Feature"}
                        </span>
                      </button>
                      <button
                        onClick={() => startEdit(q)}
                        className="text-[10px] text-fg-faint hover:text-fg px-2 py-1 rounded hover:bg-surface-raised transition-colors"
                      >
                        Edit
                      </button>
                      <button
                        onClick={() => deleteQuote(q.id)}
                        disabled={saving}
                        className="text-[10px] text-rose-500 hover:text-rose-600 px-2 py-1 rounded hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors disabled:opacity-40"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

    </div>
  );
}
