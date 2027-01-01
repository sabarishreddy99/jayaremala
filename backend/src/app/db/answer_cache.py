"""SQLite-backed answer cache for Avocado's first-turn questions.

A visitor's opening question has no history, so its answer depends only on the
question, the persona and the knowledge base. The router stores answers to the
curated starter prompts only, and replays one to any visitor who asks the same
thing — exactly, or worded differently but semantically the same (cosine over
bge-base embeddings).

Every row carries the knowledge version it was generated against
(`rag.ingest.knowledge_version()`); a row from another version is never served,
so editing any content retires the whole cache without an explicit clear.
Path: ANSWER_CACHE_DB_PATH, else answer_cache.db beside the Chroma store.
"""
from __future__ import annotations

import hashlib
import json
import logging
import re
import sqlite3
import time
from dataclasses import dataclass
from pathlib import Path

import numpy as np

logger = logging.getLogger(__name__)


@dataclass
class Entry:
    reply: str
    sources: list[str]
    model: str
    match: str  # "exact" | "semantic"
    similarity: float


def _db_path() -> Path:
    from app.core.settings import settings
    if settings.answer_cache_db_path:
        return Path(settings.answer_cache_db_path)
    return Path(settings.chroma_db_path) / "answer_cache.db"


def _connect() -> sqlite3.Connection:
    """Open a WAL-mode connection with a busy timeout for concurrent safety."""
    conn = sqlite3.connect(_db_path(), timeout=10)
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA synchronous=NORMAL")
    conn.execute("PRAGMA busy_timeout=5000")
    return conn


_initialised = False


def init_db() -> None:
    global _initialised
    p = _db_path()
    p.parent.mkdir(parents=True, exist_ok=True)
    with _connect() as conn:
        conn.execute("""
            CREATE TABLE IF NOT EXISTS answers (
                key         TEXT PRIMARY KEY,
                question    TEXT    NOT NULL,
                persona     TEXT    NOT NULL DEFAULT '',
                kb_version  TEXT    NOT NULL,
                embedding   BLOB    NOT NULL,
                reply       TEXT    NOT NULL,
                sources     TEXT    NOT NULL DEFAULT '[]',
                model       TEXT    NOT NULL DEFAULT '',
                created_at  REAL    NOT NULL,
                hits        INTEGER NOT NULL DEFAULT 0,
                last_hit_at REAL    NOT NULL
            )
        """)
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_answers_scope ON answers (persona, kb_version)"
        )
    _initialised = True


def _ensure() -> None:
    if not _initialised:
        init_db()


# ── Keys ──────────────────────────────────────────────────────────────────────

def normalize(question: str) -> str:
    """Lowercase, collapse whitespace, drop trailing punctuation — so "Is Jaya
    open to roles?" and "is jaya open to roles" share one exact key."""
    q = re.sub(r"\s+", " ", question.strip().lower())
    return q.rstrip("?!. ")


def make_key(question: str, persona: str | None, kb_version: str) -> str:
    raw = f"{kb_version}|{persona or ''}|{normalize(question)}"
    return hashlib.sha256(raw.encode()).hexdigest()


def _to_blob(vec) -> bytes:
    return np.asarray(vec, dtype=np.float32).tobytes()


def _unit(vec) -> np.ndarray:
    v = np.asarray(vec, dtype=np.float32)
    n = float(np.linalg.norm(v))
    return v / n if n else v


# ── Read ──────────────────────────────────────────────────────────────────────

def _cutoff() -> float:
    from app.core.settings import settings
    return time.time() - settings.answer_cache_ttl_days * 86400


def has(question: str, persona: str | None, kb_version: str) -> bool:
    """True when an exact-key answer exists for this knowledge version."""
    _ensure()
    try:
        with _connect() as conn:
            row = conn.execute(
                "SELECT 1 FROM answers WHERE key = ? AND created_at >= ?",
                (make_key(question, persona, kb_version), _cutoff()),
            ).fetchone()
        return row is not None
    except Exception as exc:
        logger.warning("Answer cache read failed (non-fatal): %s", exc)
        return False


def lookup(question: str, persona: str | None, kb_version: str, embedding=None) -> Entry | None:
    """Exact key first; then the closest same-persona, same-version question at
    or above `answer_cache_threshold`. `embedding` may be omitted to skip the
    semantic pass. Never raises — a cache failure just means a live answer."""
    from app.core.settings import settings
    _ensure()
    try:
        with _connect() as conn:
            row = conn.execute(
                "SELECT key, reply, sources, model FROM answers "
                "WHERE key = ? AND created_at >= ?",
                (make_key(question, persona, kb_version), _cutoff()),
            ).fetchone()
            match, similarity = "exact", 1.0
            if row is None and embedding is not None:
                rows = conn.execute(
                    "SELECT key, reply, sources, model, embedding FROM answers "
                    "WHERE persona = ? AND kb_version = ? AND created_at >= ?",
                    (persona or "", kb_version, _cutoff()),
                ).fetchall()
                if rows:
                    mat = np.stack([np.frombuffer(r[4], dtype=np.float32) for r in rows])
                    mat = mat / np.clip(np.linalg.norm(mat, axis=1, keepdims=True), 1e-9, None)
                    sims = mat @ _unit(embedding)
                    best = int(np.argmax(sims))
                    similarity = float(sims[best])
                    if similarity >= settings.answer_cache_threshold:
                        row, match = rows[best][:4], "semantic"
                    else:
                        logger.debug("Answer cache near-miss %.3f for %r", similarity, question[:80])
            if row is None:
                return None
            conn.execute(
                "UPDATE answers SET hits = hits + 1, last_hit_at = ? WHERE key = ?",
                (time.time(), row[0]),
            )
        return Entry(
            reply=row[1], sources=json.loads(row[2] or "[]"), model=row[3],
            match=match, similarity=round(similarity, 4),
        )
    except Exception as exc:
        logger.warning("Answer cache lookup failed (non-fatal): %s", exc)
        return None


# ── Write ─────────────────────────────────────────────────────────────────────

def store(
    question: str,
    persona: str | None,
    kb_version: str,
    embedding,
    reply: str,
    sources: list[str],
    model: str,
) -> None:
    """Upsert one answer, drop expired rows, then trim to
    `answer_cache_max_entries` (least recently hit first)."""
    from app.core.settings import settings
    reply = (reply or "").strip()
    if not reply:
        return
    _ensure()
    now = time.time()
    try:
        with _connect() as conn:
            conn.execute(
                "INSERT OR REPLACE INTO answers "
                "(key, question, persona, kb_version, embedding, reply, sources, model, "
                " created_at, hits, last_hit_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)",
                (make_key(question, persona, kb_version), question.strip(), persona or "",
                 kb_version, _to_blob(embedding), reply, json.dumps(sources), model, now, now),
            )
            # Rows from other knowledge versions are never served, but are NOT
            # deleted here: during a blue-green deploy the old container keeps
            # answering and would wipe the new one's freshly pre-warmed rows.
            # They age out through the TTL and the LRU trim instead.
            conn.execute("DELETE FROM answers WHERE created_at < ?", (_cutoff(),))
            conn.execute(
                "DELETE FROM answers WHERE key NOT IN "
                "(SELECT key FROM answers ORDER BY last_hit_at DESC LIMIT ?)",
                (settings.answer_cache_max_entries,),
            )
    except Exception as exc:
        logger.warning("Answer cache write failed (non-fatal): %s", exc)


def stats() -> dict:
    _ensure()
    try:
        with _connect() as conn:
            entries, hits = conn.execute(
                "SELECT COUNT(*), COALESCE(SUM(hits), 0) FROM answers"
            ).fetchone()
        return {"entries": entries, "hits": hits}
    except Exception:
        return {"entries": 0, "hits": 0}
