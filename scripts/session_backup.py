"""Offline backup and restore, run in the backend container with the worker stopped."""
import argparse
from contextlib import closing
import hashlib
import json
import os
from pathlib import Path
import shutil
import sqlite3
import tempfile

import durable_jobs
import persistence


def checksum(path):
    digest = hashlib.sha256()
    with path.open("rb") as source:
        while block := source.read(1024 * 1024):
            digest.update(block)
    return digest.hexdigest()


def inventory(root):
    files = {}
    for path in sorted(root.rglob("*")):
        if path.is_symlink():
            raise ValueError("Links in backup or uploads are not supported")
        if path.is_dir():
            continue
        if not path.is_file():
            raise ValueError("Expected regular files")
        files[path.relative_to(root).as_posix()] = checksum(path)
    return files


def copy_database(source, destination):
    if not source.is_file():
        raise FileNotFoundError("Session database missing")
    with closing(sqlite3.connect(source.resolve().as_uri() + "?mode=ro", uri=True)) as src:
        src.execute("SELECT session_id FROM sessions LIMIT 1")
        with closing(sqlite3.connect(destination)) as dst:
            src.backup(dst, pages=256)
            if dst.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
                raise ValueError("Database integrity check failed")


def backup(folder, database, uploads):
    if not uploads.is_dir() or not database.is_file():
        raise FileNotFoundError("Both uploads and the session database are required")
    folder.mkdir(mode=0o700, parents=True, exist_ok=False)
    with tempfile.TemporaryDirectory(dir=database.parent) as temp:
        snapshot = Path(temp) / "sessions.sqlite3"
        copy_database(database, snapshot)
        digest = checksum(snapshot)
        shutil.copyfile(snapshot, folder / snapshot.name)
    # Refuse symlinks before following any copies outside the uploads directory.
    checksums = {"uploads/" + key: value for key, value in inventory(uploads).items()}
    checksums["sessions.sqlite3"] = digest
    shutil.copytree(uploads, folder / "uploads", symlinks=True)
    if inventory(folder) != checksums:
        raise ValueError("Backup verification failed")
    manifest = {"uploads": str(uploads), "files": checksums}
    (folder / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")


def restore(folder, database, uploads):
    if any(Path(str(database) + suffix).exists() for suffix in ("", "-wal", "-shm", "-journal")):
        raise FileExistsError("Restore requires an empty database location")
    if uploads.exists() and any(uploads.iterdir()):
        raise FileExistsError("Restore requires empty uploads")
    files = inventory(folder)
    manifest = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
    del files["manifest.json"]
    if manifest != {"uploads": str(uploads), "files": files}:
        raise ValueError("Backup checksums or upload location differ")
    # Open only the temporary Linux-volume copy with SQLite. The archive can be
    # on a read-only host bind mount, where Linux WAL locking is unavailable.
    with tempfile.TemporaryDirectory(dir=database.parent) as temp:
        source = Path(temp) / "backup.sqlite3"
        snapshot = Path(temp) / "sessions.sqlite3"
        shutil.copyfile(folder / "sessions.sqlite3", source)
        if checksum(source) != files["sessions.sqlite3"]:
            raise ValueError("Database copy failed verification")
        copy_database(source, snapshot)
        shutil.copytree(folder / "uploads", uploads, dirs_exist_ok=True, symlinks=True)
        expected = {key.removeprefix("uploads/"): value for key, value in files.items() if key.startswith("uploads/")}
        if inventory(uploads) != expected:
            raise ValueError("Upload verification failed")
        # Publish only after all referenced files have been restored, never overwrite.
        os.link(snapshot, database)


def run(action, folder):
    database = persistence.get_db_path().resolve()
    uploads = Path("uploads").resolve()
    folder = folder.resolve()
    if folder.is_relative_to(uploads) or uploads.is_relative_to(folder) or database.is_relative_to(folder):
        raise ValueError("Keep the backup separate from its sources")
    with durable_jobs.ProcessLock():
        {"backup": backup, "restore": restore}[action](folder, database, uploads)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["backup", "restore"])
    parser.add_argument("folder", type=Path)
    args = parser.parse_args()
    os.umask(0o077)
    run(args.action, args.folder)
    print("OK")
