"""Shared recordings, forks and document retention use disposable files only."""
from pathlib import Path

from fastapi.testclient import TestClient
import pytest

import durable_jobs as durable
import main
import persistence


def finish(job_id):
    with persistence.connect() as db:
        db.execute("UPDATE durable_jobs SET state='completed', updated_at=0 WHERE job_id=?", (job_id,))


def recording(tmp_path):
    audio = tmp_path / "meeting.wav"
    audio.write_bytes(b"abcd")
    persistence.save_job("rec", {"audio_path": str(audio), "status": "completed", "progress": 100})
    main.jobs["rec"] = persistence.load_job("rec")  # late attachment
    return audio


@pytest.mark.parametrize("first,second", [("parent", "copy"), ("copy", "parent")])
@pytest.mark.parametrize("fork", [True, False])
def test_shared_transcription_and_pdf_survive_until_last_reference(tmp_path, first, second, fork):
    client = TestClient(main.app)
    audio = recording(tmp_path)
    pdf = tmp_path / "invitation.pdf"
    pdf.write_bytes(b"%PDF")
    doc = durable.document(pdf)
    ref = {"document": {"job_id": "source", "sha256": doc["sha256"]}}
    state = {"job_id": "rec", "agenda_proposals": {"source": {"pdf_extraction": ref}}}
    for owner in ("parent", "copy"):
        persistence.save_session(owner, state)
        if owner == "parent" or fork:
            pipeline_id = "source" if owner == "parent" else "child"
            persistence.save_pipeline_job(pipeline_id, {
                "session_id": owner, "transcription_job_id": "rec", "status": "completed",
                "stage": "ready_for_review", "result_refs": {"pdf_path": str(pdf), "pdf_extraction": ref}})
            durable.submit("pipeline", {"legacy_snapshot": {"session_id": owner}}, pipeline_id,
                           [doc, durable.document(audio)])
            finish(pipeline_id)

    assert client.delete("/api/sessions/" + first).status_code == 200
    main.jobs.clear()
    persistence.init_db()
    session = client.get("/api/sessions/" + second).json()
    assert session["has_pdf_source"]
    assert client.get(session["audio_url"]).content == b"abcd"
    assert client.get("/api/model-jobs/source/documents/" + doc["sha256"]).content == b"%PDF"
    assert client.delete("/api/sessions/" + second).status_code == 200
    assert not audio.exists() and not pdf.exists()
    assert not durable.load("source") and persistence.load_job("rec") is None


def test_late_job_deletion_evicts_cache_and_queue(tmp_path):
    audio = recording(tmp_path)
    durable.submit("transcription", {"legacy_snapshot": {"session_id": None}}, "rec", [durable.document(audio)])
    finish("rec")
    client = TestClient(main.app)
    sid = client.post("/api/sessions", json={"job_id": "rec"}).json()["session_id"]
    assert client.delete("/api/sessions/" + sid).status_code == 200
    for _ in range(2):
        for url in ("/api/transcribe/rec", "/api/audio/rec", "/api/model-jobs/rec"):
            assert client.get(url).status_code == 404
        main.jobs.clear()
        persistence.init_db()
    assert not audio.exists()


@pytest.mark.parametrize("legacy", [False, True])
def test_retention_and_document_route_only_handle_known_pdfs(tmp_path, monkeypatch, legacy):
    monkeypatch.setenv("MODEL_DOCUMENT_RETENTION_DAYS", "1")
    audio = recording(tmp_path)
    pdf, unknown = tmp_path / "original.pdf", tmp_path / "unknown.bin"
    pdf.write_bytes(b"%PDF")
    unknown.write_bytes(b"test")
    docs = [durable.document(p) for p in (audio, pdf, unknown)]
    if legacy:
        for doc in docs:
            doc.pop("kind", None)
    durable.submit("pipeline", {"legacy_snapshot": {"result_refs": {
        "pdf_path": str(pdf), "audio_path": str(audio)}}}, "mixed", docs)
    finish("mixed")
    client = TestClient(main.app)
    for index in (0, 2):
        assert client.get("/api/model-jobs/mixed/documents/" + docs[index]["sha256"]).status_code == 404
    assert client.get("/api/model-jobs/mixed/documents/" + docs[1]["sha256"]).content == b"%PDF"
    assert [Path(row["path"]) for row in durable.cleanup_documents()] == [pdf]
    assert pdf.exists()
    durable.cleanup_documents(dry_run=False)
    assert unknown.exists() and not pdf.exists()
    assert client.get("/api/audio/rec").content == b"abcd"


@pytest.mark.parametrize("spec,code,content", [
    ("1-99", 206, b"bcd"), ("2-", 206, b"cd"), ("0-", 206, b"abcd"),
    ("-2", 206, b"cd"), ("-99", 206, b"abcd"), ("1-2", 206, b"bc"),
    ("4-", 416, None), ("2-1", 416, None), ("-0", 416, None), ("-", 416, None)])
def test_audio_byte_ranges(tmp_path, spec, code, content):
    recording(tmp_path)
    response = TestClient(main.app).get("/api/audio/rec", headers={"Range": "bytes=" + spec})
    assert response.status_code == code
    if content:
        assert response.content == content
        assert int(response.headers["Content-Length"]) == len(content)
        start = b"abcd".index(content)
        assert response.headers["Content-Range"] == f"bytes {start}-{start+len(content)-1}/4"
    else:
        assert response.headers["Content-Range"] == "bytes */4"


def test_parallel_audio_reads_and_digest_are_bounded(tmp_path, monkeypatch):
    from concurrent.futures import ThreadPoolExecutor
    import threading
    import hashlib
    audio = recording(tmp_path)
    content = b"abcd" * 800000
    audio.write_bytes(content)
    original = Path.open
    both, release = threading.Barrier(3), threading.Event()
    reads = []

    def instrument(path, *args, **kwargs):
        stream = original(path, *args, **kwargs)
        if path != audio:
            return stream
        read = stream.read

        def bounded(size=-1):
            assert 0 < size <= 1024 * 1024
            reads.append(size)
            if stream.tell() == 0 and size < 1024 * 1024:
                both.wait(timeout=5)
                assert release.wait(5)
            return read(size)
        stream.read = bounded
        return stream

    monkeypatch.setattr(Path, "open", instrument)
    monkeypatch.setattr(main, "open", lambda path, mode: Path(path).open(mode), raising=False)
    assert durable.document(audio)["sha256"] == hashlib.sha256(content).hexdigest()
    client = TestClient(main.app)
    with ThreadPoolExecutor(2) as pool:
        requests = [pool.submit(client.get, "/api/audio/rec", headers=h) for h in [{}, {"Range": "bytes=0-"}]]
        try:
            both.wait(timeout=5)
            assert client.get("/api/transcribe/rec").status_code == 200
        finally:
            release.set()
        assert all(request.result().content == content for request in requests)
        assert len(reads) > 20
