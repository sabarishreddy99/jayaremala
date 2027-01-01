"""The one SQLite connection helper every db module opens its database through."""
from __future__ import annotations

import sqlite3
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path


@contextmanager
def connect(path: Path, *, rows: bool = False, foreign_keys: bool = False) -> Iterator[sqlite3.Connection]:
    """A WAL-mode connection with a busy timeout for concurrent safety. The block
    commits on success, rolls back on error, and the connection is always closed.
    `rows` returns sqlite3.Row records instead of tuples."""
    conn = sqlite3.connect(path, timeout=10)
    try:
        if rows:
            conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute("PRAGMA synchronous=NORMAL")
        conn.execute("PRAGMA busy_timeout=5000")
        if foreign_keys:
            conn.execute("PRAGMA foreign_keys=ON")
        with conn:
            yield conn
    finally:
        conn.close()
