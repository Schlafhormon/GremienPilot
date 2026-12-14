import asyncio
from concurrent.futures import ThreadPoolExecutor
import json
import os
import threading
import time

from fastapi import FastAPI
from fastapi.testclient import TestClient
import httpx
import pytest

import durable_jobs
import main
import persistence
import updates


HEADER = {"X-GremienPilot-Update": "1"}
COMMIT = "a" * 40


@pytest.fixture
def worker(tmp_path, monkeypatch):
    directory = tmp_path / "updates"
    directory.mkdir()
    (directory / "heartbeat").touch()
    monkeypatch.setenv("UPDATE_STATE_DIR", str(directory))
    monkeypatch.delenv("UPDATES_ENABLED", raising=False)
    monkeypatch.delenv("UPDATE_AUTO_CHECK", raising=False)
    return directory


def request_record(worker):
    return json.loads((worker / "request.json").read_text())


def write_result(worker, phase, **overrides):
    result = {"id": request_record(worker)["id"], "phase": phase, "target": COMMIT,
              "current": "b" * 40, "message": "Test", **overrides}
    (worker / "result.json").write_text(json.dumps(result))


def available(client, worker):
    check = client.post("/api/updates/check", headers=HEADER)
    assert check.json()["phase"] == "checking"
    write_result(worker, "available")


def test_status_is_passive_and_auto_check_can_be_disabled(worker, monkeypatch):
    client = TestClient(main.app)
    assert client.get("/api/updates/status").json()["phase"] == "idle"
    assert not (worker / "request.json").exists()
    monkeypatch.setenv("UPDATE_AUTO_CHECK", "false")
    assert client.post("/api/updates/check?automatic=true", headers=HEADER).json()["auto_check"] is False
    assert not (worker / "request.json").exists()
    available(client, worker)
    monkeypatch.delenv("UPDATE_STATE_DIR")
    status = client.get("/api/updates/status").json()
    assert status["enabled"] is False and status["auto_check"] is False
    assert client.post("/api/updates/check", headers=HEADER).status_code == 403


def test_check_uses_fresh_cache_and_deduplicates_across_clients(worker):
    client = TestClient(main.app)
    available(client, worker)
    first = request_record(worker)
    auto = "/api/updates/check?automatic=true"
    assert TestClient(main.app).post(auto, headers=HEADER).json()["operation_id"] == first["id"]
    past = time.time() - updates.CHECK_TTL_SECONDS - 2
    os.utime(worker / "result.json", (past, past))
    second = client.post(auto, headers=HEADER).json()
    assert second["phase"] == "checking" and second["operation_id"] != first["id"]
    assert client.post("/api/updates/check", headers=HEADER).json() == second


@pytest.mark.parametrize("endpoint", ["check", "apply"])
def test_mutations_require_header_and_trusted_origin(worker, endpoint):
    client = TestClient(main.app)
    assert client.post(f"/api/updates/{endpoint}").status_code == 403
    for origin in ("null", "https://example.invalid", "http://testserver:1234"):
        assert client.post(f"/api/updates/{endpoint}", headers={**HEADER, "Origin": origin}).status_code == 403
    assert not (worker / "request.json").exists()
    public = TestClient(main.app, base_url="http://installation:8080")
    trusted = {**HEADER, "Origin": "https://installation:8080", "Sec-Fetch-Site": "same-origin"}
    assert public.post("/api/updates/check", headers=trusted).status_code == 200


def test_offline_worker_cannot_trigger_maintenance(worker):
    client = TestClient(main.app)
    available(client, worker)
    first = request_record(worker)
    os.utime(worker / "heartbeat", (1, 1))
    assert client.post("/api/updates/apply", headers=HEADER, json={"target_sha": COMMIT}).status_code == 503
    assert request_record(worker) == first
    assert client.get("/api/sessions").status_code == 200


def test_concurrent_apply_requests_share_one_operation(worker):
    available(TestClient(main.app), worker)
    ready = threading.Barrier(2)

    def post():
        client = TestClient(main.app)
        ready.wait(timeout=5)
        response = client.post("/api/updates/apply", headers=HEADER, json={"target_sha": COMMIT})
        assert response.json()["phase"] == "updating"
        return response.json()["operation_id"]

    with ThreadPoolExecutor(max_workers=2) as pool:
        futures = [pool.submit(post) for _ in range(2)]
        assert {future.result(timeout=10) for future in futures} == {request_record(worker)["id"]}


@pytest.mark.parametrize("terminal", ["failed", "succeeded"])
def test_maintenance_matches_apply_id_and_survives_restart(worker, monkeypatch, terminal):
    client = TestClient(main.app)
    available(client, worker)
    assert client.post("/api/updates/apply", headers=HEADER, json={"target_sha": COMMIT}).json()["phase"] == "updating"
    apply = request_record(worker)
    assert apply["action"] == "apply" and apply["target"] == COMMIT
    monkeypatch.setenv("UPDATES_ENABLED", "false")
    # Create a completely new coordinator, as when Compose replaces the backend.
    restarted = FastAPI()
    updates.install(restarted, [])
    client = TestClient(restarted)
    for result in ({"id": "stale", "phase": "failed"}, {"id": apply["id"], "phase": "current"}):
        write_result(worker, **result)
        assert client.get("/api/updates/status").json()["phase"] == "updating"
        assert client.post("/api/pipeline/start").status_code == 503
        assert client.get("/api/sessions").status_code == 503
    write_result(worker, terminal)
    assert client.get("/api/updates/status").json()["phase"] == terminal
    assert client.get("/api/sessions").status_code == 404  # Reaches the new app's router.


@pytest.mark.parametrize(("kind", "state", "owner"), [
    ("pipeline", "queued", None), ("pipeline", "retry_wait", None),
    ("transcription", "running", "worker"), ("transcription", "cancelled", "worker"),
    ("summary", "queued", None),
])
def test_apply_waits_for_durable_work_and_cancellation_cleanup(worker, kind, state, owner):
    client = TestClient(main.app)
    available(client, worker)
    job = durable_jobs.submit(kind, {})
    with persistence.connect() as db:
        db.execute("UPDATE durable_jobs SET state=?,owner=? WHERE job_id=?", (state, owner, job["job_id"]))
    assert client.get("/api/updates/status").json()["transcription_active"] is (kind != "summary")
    assert client.post("/api/updates/apply", headers=HEADER, json={"target_sha": COMMIT}).status_code == 409
    assert request_record(worker)["action"] == "check"
    with persistence.connect() as db:
        db.execute("UPDATE durable_jobs SET state='cancelled',owner=NULL WHERE job_id=?", (job["job_id"],))
    assert client.post("/api/updates/apply", headers=HEADER, json={"target_sha": COMMIT}).json()["phase"] == "updating"


def test_legacy_transcription_blocks_apply_before_queue_migration(worker):
    client = TestClient(main.app)
    available(client, worker)
    persistence.save_job("old", {"status": "pending"})
    assert client.get("/api/updates/status").json()["transcription_active"]
    assert client.post("/api/updates/apply", headers=HEADER, json={"target_sha": COMMIT}).status_code == 409


def test_deleting_session_cannot_remove_a_cancelling_workers_gate(worker):
    client = TestClient(main.app)
    available(client, worker)
    persistence.save_session("session", {})
    job = durable_jobs.submit("pipeline", {"legacy_snapshot": {"session_id": "session"}})
    durable_jobs.claim("working", 30)
    durable_jobs.cancel(job["job_id"])
    assert client.delete("/api/sessions/session").status_code == 409
    assert client.post("/api/updates/apply", headers=HEADER, json={"target_sha": COMMIT}).status_code == 409


@pytest.mark.parametrize("path", ["/api/transcribe", "/api/pipeline/start"])
def test_upload_admission_precedes_multipart_parsing(worker, path):
    available(TestClient(main.app), worker)

    async def race():
        entered = asyncio.Event()
        release = asyncio.Event()

        async def slow_upload():
            entered.set()
            await release.wait()
            yield b"--dummy--\r\n"

        transport = httpx.ASGITransport(app=main.app)
        async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
            upload = asyncio.create_task(client.post(path, content=slow_upload(), headers={
                "Content-Type": "multipart/form-data; boundary=dummy"}))
            await asyncio.wait_for(entered.wait(), 5)
            try:
                status = (await client.get("/api/updates/status")).json()
                assert status["transcription_active"]
                assert (await client.post("/api/updates/apply", headers=HEADER, json={"target_sha": COMMIT})).status_code == 409
            finally:
                release.set()
                assert (await upload).status_code == 422
            assert (await client.post("/api/updates/apply", headers=HEADER, json={"target_sha": COMMIT})).json()["phase"] == "updating"
            assert (await client.post(path)).status_code == 503

    asyncio.run(race())


def test_apply_binds_the_version_seen_by_each_client(worker):
    first, second = TestClient(main.app), TestClient(main.app)
    available(first, worker)
    old = first.get("/api/updates/status").json()["target"]
    second.post("/api/updates/check", headers=HEADER)
    new = "c" * 40
    write_result(worker, "available", target=new)
    before = request_record(worker)
    for payload in ({}, {"target_sha": old}):
        assert first.post("/api/updates/apply", json=payload, headers=HEADER).status_code == 409
        assert request_record(worker) == before
    assert second.post("/api/updates/apply", json={"target_sha": new}, headers=HEADER).status_code == 200
    assert request_record(worker)["target"] == new
