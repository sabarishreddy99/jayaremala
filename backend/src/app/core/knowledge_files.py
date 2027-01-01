"""Where the knowledge files live.

data/knowledge/ is committed and read-only at runtime. Files the backend writes
itself go to RUNTIME_DATA_DIR instead (the /data volume in prod, ./runtime
locally): blog.json, lab.json and quotes.json regenerated from content.db on
every ingest, drive_resume.json and inbox_signals.json. A runtime file shadows
the committed one of the same name, so a reader sees the committed seed until
the backend has written its own copy.
"""
from __future__ import annotations

import json
import os
import uuid
from pathlib import Path

from app.core.settings import settings

KNOWLEDGE_DIR = Path(__file__).parents[3] / "data" / "knowledge"


def path(name: str) -> Path:
    """The file to read for `name`: the backend's own copy once it has written
    one, else the committed file."""
    runtime = Path(settings.runtime_data_dir) / name
    return runtime if runtime.exists() else KNOWLEDGE_DIR / name


def all_files() -> list[Path]:
    """Every knowledge file, by name, runtime copies shadowing committed ones."""
    files = {p.name: p for p in KNOWLEDGE_DIR.glob("*.json")}
    files.update({p.name: p for p in Path(settings.runtime_data_dir).glob("*.json")})
    return [files[name] for name in sorted(files)]


def write_json(name: str, data) -> None:
    """Write `name` to the runtime directory so readers only ever see the old
    file or the new one.

    Ingest reads these files while a content request may be rewriting them; a
    plain write_text exposes a truncated file, which parses as missing content
    and would delete every one of its documents from the index for one ingest.
    os.replace is atomic on the same filesystem, and the temp name is unique
    because both blue-green containers share the /data volume.
    """
    target = Path(settings.runtime_data_dir) / name
    target.parent.mkdir(parents=True, exist_ok=True)
    tmp = target.with_name(f".{name}.{uuid.uuid4().hex}.tmp")
    tmp.write_text(json.dumps(data, indent=2, ensure_ascii=False))
    os.replace(tmp, target)
