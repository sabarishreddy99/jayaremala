"""The shared SQLite helper commits or rolls back, then closes, and content.init_db
still migrates a database that predates the `source` column."""
import sqlite3

import pytest

from app.core.settings import settings
from app.db import _sqlite
from app.db import content as content_db


def test_connection_commits_then_closes(tmp_path):
    db = tmp_path / "x.db"
    with _sqlite.connect(db) as conn:
        conn.execute("CREATE TABLE t (x)")
        conn.execute("INSERT INTO t VALUES (1)")
    with pytest.raises(sqlite3.ProgrammingError):
        conn.execute("SELECT 1")
    assert sqlite3.connect(db).execute("SELECT x FROM t").fetchall() == [(1,)]


def test_connection_rolls_back_on_error_then_closes(tmp_path):
    db = tmp_path / "x.db"
    with _sqlite.connect(db) as conn:
        conn.execute("CREATE TABLE t (x)")
    with pytest.raises(RuntimeError), _sqlite.connect(db) as conn:
        conn.execute("INSERT INTO t VALUES (1)")
        raise RuntimeError
    with pytest.raises(sqlite3.ProgrammingError):
        conn.execute("SELECT 1")
    assert sqlite3.connect(db).execute("SELECT x FROM t").fetchall() == []


def test_content_init_db_adds_source_column_to_an_old_database(tmp_path, monkeypatch):
    db = tmp_path / "content.db"
    monkeypatch.setattr(settings, "content_db_path", str(db), raising=False)
    monkeypatch.setattr(content_db, "_seed_if_empty", lambda: None)
    old = sqlite3.connect(db)
    old.execute("CREATE TABLE blog_posts (id INTEGER PRIMARY KEY, slug TEXT, title TEXT, "
                "published_at TEXT, published INTEGER)")
    old.execute("CREATE TABLE lab_entries (id INTEGER PRIMARY KEY, slug TEXT, title TEXT, status TEXT)")
    old.commit()
    old.close()

    content_db.init_db()

    conn = sqlite3.connect(db)
    for table in ("blog_posts", "lab_entries"):
        cols = {r[1] for r in conn.execute(f"PRAGMA table_info({table})")}
        assert "source" in cols, table
