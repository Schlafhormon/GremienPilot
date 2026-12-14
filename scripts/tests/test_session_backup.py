"""Use the backend's real SQLite schema and an empty replacement volume."""
from pathlib import Path

import pytest


ROOT = Path(__file__).resolve().parents[2]


def test_offline_session_backup_and_restore(tmp_path, monkeypatch):
    root = tmp_path / "app"
    uploads = root / "uploads"
    uploads.mkdir(parents=True)
    db = root / "state/sessions.sqlite3"
    folder = tmp_path / "backup"
    monkeypatch.chdir(root)
    monkeypatch.syspath_prepend(str(ROOT / "app/backend"))
    monkeypatch.setenv("PERSISTENCE_DB_PATH", str(db))
    monkeypatch.setenv("LLM_PROVIDER", "llama-cpp")
    import durable_jobs
    import persistence
    from scripts import session_backup

    persistence.init_db()
    audio = uploads / "test.wav"
    audio.write_bytes(b"RIFF-test")
    pdf = uploads / "test.pdf"
    pdf.write_bytes(b"%PDF-test")
    lines = [{"speaker": "A", "text": "Test", "start": 0, "end": 1}]
    persistence.save_job("audio", {"status": "completed", "audio_path": str(audio), "transcript": lines})
    job = durable_jobs.submit("pdf", {"path": str(pdf)}, documents=[durable_jobs.document(pdf)])
    with persistence.connect() as conn:
        conn.execute("UPDATE durable_jobs SET state='completed' WHERE job_id=?", (job["job_id"],))
    session = persistence.save_session("demo", {"job_id": "audio", "pdf_source_job_id": job["job_id"],
                                               "tops": ["A"], "transcript": lines, "assignments": [0]})
    profile = persistence.create_speaker_profile("Testperson")
    with durable_jobs.ProcessLock(), pytest.raises(RuntimeError):
        session_backup.run("backup", folder)
    session_backup.run("backup", folder)
    with pytest.raises(FileExistsError):
        session_backup.run("backup", folder)
    with pytest.raises(FileExistsError):
        session_backup.run("restore", folder)

    # Keep the original and simulate another installation at the same in-container paths.
    monkeypatch.chdir(tmp_path)
    root.rename(tmp_path / "original")
    uploads.mkdir(parents=True)
    monkeypatch.chdir(root)
    saved = folder / "uploads/test.pdf"
    saved.write_bytes(b"corrupt")
    with pytest.raises(ValueError, match="checksums"):
        session_backup.run("restore", folder)
    assert not db.exists() and not list(uploads.iterdir())
    saved.write_bytes(b"%PDF-test")
    session_backup.run("restore", folder)
    persistence.init_db()
    assert persistence.load_speaker_profile(profile["profile_id"]) == profile
    restored = persistence.load_session("demo")
    assert restored == session
    assert restored["transcript"][0]["text"] == "Test"
    assert Path(persistence.load_job(restored["job_id"])["audio_path"]).read_bytes() == b"RIFF-test"
    document = durable_jobs.load(restored["pdf_source_job_id"])["documents"][0]
    assert Path(document["path"]).read_bytes() == b"%PDF-test"
    assert document == job["documents"][0]
    assert durable_jobs.document(pdf)["sha256"] == document["sha256"]
