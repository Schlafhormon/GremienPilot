"""Synthetic requests against a real, isolated queue with no worker."""
import asyncio
import json

import httpx
import pytest
from fastapi.testclient import TestClient

import main
import persistence


@pytest.fixture
def ready(monkeypatch):
    monkeypatch.setattr(main.app.state, "models_loaded", True, raising=False)
    monkeypatch.setattr(main.app.state, "models", object(), raising=False)
    return TestClient(main.app)


def test_save_requires_observed_revision(ready):
    first = ready.post("/api/sessions", json={"session_id": "s", "tops": ["A"]}).json()
    path = "/api/sessions/s"
    updated = ready.put(path, json={**first, "tops": ["B"]}).json()
    for data in ({"session_id": "s"}, first):
        assert ready.put(path, json=data).status_code == 409
        assert ready.post("/api/sessions", json=data).status_code == 409
    assert ready.get(path).json()["tops"] == ["B"]
    assert ready.delete(path).status_code == 200
    assert ready.put(path, json=updated).status_code == 409
    assert ready.get(path).status_code == 404
    assert ready.post("/api/sessions", json={"session_id": "rescue", "tops": ["B"]}).status_code == 200


def counts():
    with persistence.connect() as db:
        return [db.execute("SELECT COUNT(*) FROM " + t).fetchone()[0]
                for t in ("sessions", "transcription_jobs", "pipeline_jobs", "durable_jobs")]


AUDIO = {"audio": ("meeting.wav", b"abcd", "audio/wav")}


@pytest.mark.parametrize("edit", [False, True])
def test_two_starts_are_fenced_at_publication(ready, monkeypatch, edit):
    session = ready.post("/api/sessions", json={"session_id": "s", "tops": ["Alt"]}).json()
    original = main.save_upload_with_size_limit

    async def concurrent():
        blocked, release = asyncio.Event(), asyncio.Event()
        async def hold(*args):
            if not blocked.is_set():
                blocked.set()
                await release.wait()
            return await original(*args)
        monkeypatch.setattr(main, "save_upload_with_size_limit", hold)
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=main.app), base_url="http://test") as client:
            def start():
                return client.post("/api/pipeline/start", files=AUDIO,
                    data={"session_id": "s", "revision": session["revision"], "tops": json.dumps(["Alt"])})
            first = asyncio.create_task(start())
            await asyncio.wait_for(blocked.wait(), 3)
            if edit:
                assert (await client.put("/api/sessions/s", json={**session, "tops": ["Neu"]})).status_code == 200
            other = await start()
            release.set()
            assert (await first).status_code == 409
            assert other.status_code == (409 if edit else 200)
    asyncio.run(concurrent())
    assert counts() == ([1, 0, 0, 0] if edit else [1, 1, 1, 1])
    assert len(list(main.UPLOAD_DIR.glob("*"))) == (0 if edit else 1)
    if edit:
        assert persistence.load_session("s")["tops"] == ["Neu"]


@pytest.mark.parametrize("failure", ["size", "interrupt", "queue"])
def test_failed_pipeline_start_removes_unbound_files_and_rows(ready, monkeypatch, failure):
    monkeypatch.setattr(main, "MAX_UPLOAD_BYTES", 4)
    if failure == "interrupt":
        original = main.save_upload_with_size_limit
        async def interrupt(upload, destination):
            if destination.suffix == ".pdf":
                destination.write_bytes(b"partial")
                raise OSError("disk")
            return await original(upload, destination)
        monkeypatch.setattr(main, "save_upload_with_size_limit", interrupt)
    if failure == "queue":
        monkeypatch.setattr(main.durable, "submit", lambda *a, **kw: (_ for _ in ()).throw(OSError("disk")))
    files = {**AUDIO, "pdf": ("test.pdf", b"12345" if failure == "size" else b"1234", "application/pdf")}
    response = TestClient(main.app, raise_server_exceptions=False).post("/api/pipeline/start", files=files)
    assert response.status_code == (413 if failure == "size" else 500)
    assert not list(main.UPLOAD_DIR.glob("*"))
    assert counts() == [0] * 4


def test_combined_upload_limits_include_form_overhead(ready, monkeypatch):
    monkeypatch.setattr(main, "MAX_UPLOAD_BYTES", 4)
    request = httpx.Request("POST", "http://test/api/pipeline/start",
        files={**AUDIO, "pdf": ("test.pdf", b"1234", "application/pdf")})
    data = request.read()
    headers = {"Content-Type": request.headers["Content-Type"]}
    monkeypatch.setattr(main, "max_request_bytes", lambda: len(data))
    assert ready.post(request.url.path, content=data, headers=headers).status_code == 200
    monkeypatch.setattr(main, "max_request_bytes", lambda: len(data) - 1)
    for body in [data, iter([data[:12], data[12:]])]:
        response = ready.post(request.url.path, content=body, headers=headers)
        assert response.status_code == 413
        assert str(len(data) - 1) in response.text
    assert counts() == [1, 1, 1, 1]
