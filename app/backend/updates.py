"""Update admission for the single backend process that owns the durable queue."""

import json
import os
from pathlib import Path
import re
import tempfile
import threading
import time
from typing import Literal
import uuid

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel
from starlette.responses import JSONResponse

import persistence


Phase = Literal["idle", "checking", "available", "current", "updating", "succeeded", "failed"]
CHECK_PHASES = {"checking", "available", "current", "failed"}
APPLY_PHASES = {"updating", "succeeded", "failed"}
CHECK_TTL_SECONDS = 3600
HEARTBEAT_MAX_AGE_SECONDS = 60
MAINTENANCE_MESSAGE = "GremienPilot wird aktualisiert. Bitte warten, bis das Update abgeschlossen ist."
CONTROL_PATHS = {"/api/updates/status", "/api/updates/check", "/api/updates/apply", "/health"}
UPLOAD_PATHS = {"/api/transcribe", "/api/pipeline/start"}


class Approval(BaseModel):
    target_sha: str | None = None


class UpdateStatus(BaseModel):
    enabled: bool
    auto_check: bool
    phase: Phase
    current: str | None = None
    target: str | None = None
    message: str = ""
    transcription_active: bool = False
    operation_id: str | None = None


def state_directory():
    directory = os.getenv("UPDATE_STATE_DIR")
    return Path(directory) if directory else None


def flag(name):
    return os.getenv(name, "true").strip().lower() in {"1", "true", "yes", "on"}


def read_record(path):
    try:
        with path.open(encoding="utf-8") as file:
            record = json.load(file)
        if not isinstance(record, dict) or not isinstance(record.get("id"), str):
            raise ValueError("Invalid update record")
        return record
    except FileNotFoundError:
        return None
    except (OSError, ValueError) as exc:
        raise HTTPException(503, "Der Update-Status konnte nicht gelesen werden.") from exc


def operation(directory, *, maintenance_only=False):
    if directory is None:
        return {"phase": "idle"}
    request = read_record(directory / "request.json")
    if request is None:
        return {"phase": "idle"}
    action = request.get("action")
    if action not in {"check", "apply"}:
        raise HTTPException(503, "Der gespeicherte Update-Auftrag ist ungültig.")
    applying = action == "apply"
    if maintenance_only and not applying:
        return {"phase": "checking"}
    status = {
        "operation_id": request["id"],
        "phase": "updating" if applying else "checking",
        "message": MAINTENANCE_MESSAGE if applying else "Es wird nach Updates gesucht.",
        "target": request.get("target"),
    }
    result = read_record(directory / "result.json")
    if result and result["id"] == request["id"] and result.get("phase") in (APPLY_PHASES if applying else CHECK_PHASES):
        status.update({key: result.get(key) for key in ("current", "target")})
        status.update(phase=result["phase"], message=result.get("message") or status["message"])
    return status


def publish(directory, action, target):
    record = {"id": str(uuid.uuid4()), "action": action, "target": target}
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=directory, delete=False) as file:
            temporary = Path(file.name)
            json.dump(record, file)
            # The maintenance gateway mounts this volume read-only under its own UID.
            temporary.chmod(0o644)
            file.flush()
            os.fsync(file.fileno())
        os.replace(temporary, directory / "request.json")
        if hasattr(os, "O_DIRECTORY"):
            directory_fd = os.open(directory, os.O_RDONLY | os.O_DIRECTORY)
            try:
                os.fsync(directory_fd)
            finally:
                os.close(directory_fd)
    except OSError as exc:
        raise HTTPException(503, "Der Update-Auftrag konnte nicht gespeichert werden.") from exc
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)


def fresh(path, max_age):
    try:
        return time.time() - path.stat().st_mtime < max_age
    except FileNotFoundError:
        return False
    except OSError as exc:
        raise HTTPException(503, "Der Aktualisierungsdienst ist nicht erreichbar.") from exc


def active_jobs(*, transcription_only):
    # A running cancellation keeps its owner until the model has actually returned.
    with persistence.connect() as db:
        active = db.execute("""
            SELECT EXISTS (
                SELECT 1 FROM durable_jobs
                 WHERE (state IN ('queued','running','retry_wait') OR owner IS NOT NULL)
                   AND (? = 0 OR kind IN ('transcription','pipeline'))
                UNION ALL SELECT 1 FROM transcription_jobs WHERE status IN ('pending','processing','cancelling')
                UNION ALL SELECT 1 FROM pipeline_jobs WHERE status IN ('pending','processing','cancelling')
                UNION ALL SELECT 1 FROM summary_jobs WHERE ? = 0 AND status IN ('pending','processing','cancelling')
            )""", (transcription_only, transcription_only)).fetchone()
    return bool(active[0])


class UpdateCoordinator:
    def __init__(self):
        self.lock = threading.Lock()
        self.requests = 0
        self.uploads = 0

    def status(self, directory):
        enabled = directory is not None and flag("UPDATES_ENABLED")
        return UpdateStatus(
            enabled=enabled,
            auto_check=enabled and flag("UPDATE_AUTO_CHECK"),
            transcription_active=bool(self.uploads or (enabled and active_jobs(transcription_only=True))),
            **operation(directory),
        )

    def submit(self, action, automatic=False, *, target=None):
        with self.lock:
            directory = state_directory()
            status = self.status(directory)
            if not status.enabled:
                raise HTTPException(403, "Updates sind für diese Installation deaktiviert.")
            if action == "apply" and (not target or target != status.target):
                raise HTTPException(409, "Das Update-Ziel hat sich geändert. Bitte die neue Version prüfen.")
            if status.phase == "updating" or (action == "check" and status.phase == "checking"):
                return status
            if action == "check" and automatic:
                if not status.auto_check or (status.operation_id and fresh(directory / "result.json", CHECK_TTL_SECONDS)):
                    return status
            if action == "apply":
                if status.phase != "available" or not re.fullmatch(r"[a-f0-9]{40}", status.target or ""):
                    raise HTTPException(409, "Bitte zuerst nach einem verfügbaren Update suchen.")
                if status.transcription_active:
                    raise HTTPException(409, "Eine Transkription oder Verarbeitung einer Aufnahme läuft noch.")
                if self.requests or active_jobs(transcription_only=False):
                    raise HTTPException(409, "Eine Anfrage oder ein Hintergrundauftrag läuft noch. Bitte später erneut versuchen.")
            if not fresh(directory / "heartbeat", HEARTBEAT_MAX_AGE_SECONDS):
                raise HTTPException(503, "Der Aktualisierungsdienst ist nicht erreichbar.")
            publish(directory, action, status.target if action == "apply" else None)
            return self.status(directory)


class AdmissionMiddleware:
    """Reserve ordinary requests before multipart parsing and through the final response byte."""

    def __init__(self, app, coordinator):
        self.app = app
        self.coordinator = coordinator

    async def __call__(self, scope, receive, send):
        directory = state_directory()
        if scope["type"] != "http" or directory is None or scope["path"] in CONTROL_PATHS:
            return await self.app(scope, receive, send)
        gate = self.coordinator
        upload = scope["method"] == "POST" and scope["path"].rstrip("/") in UPLOAD_PATHS
        try:
            with gate.lock:
                if operation(directory, maintenance_only=True)["phase"] == "updating":
                    raise HTTPException(503, MAINTENANCE_MESSAGE)
                gate.requests += 1
                gate.uploads += int(upload)
        except HTTPException as exc:
            return await JSONResponse({"detail": exc.detail}, status_code=exc.status_code,
                                      headers={"Retry-After": "5"})(scope, receive, send)
        try:
            await self.app(scope, receive, send)
        finally:
            with gate.lock:
                gate.requests -= 1
                gate.uploads -= int(upload)


def validate_mutation(request, cors_origins):
    if request.headers.get("x-gremienpilot-update") != "1":
        raise HTTPException(403, "Die Update-Anfrage konnte nicht bestätigt werden.")
    origin = request.headers.get("origin")
    if origin is None or origin in cors_origins:
        return
    # TLS may terminate at the installation's reverse proxy. Browser-supplied
    # same-origin metadata verifies the public scheme on that path.
    host = request.headers.get("host")
    if origin == f"{request.url.scheme}://{host}":
        return
    if request.headers.get("sec-fetch-site") == "same-origin" and origin == f"https://{host}":
        return
    raise HTTPException(403, "Diese Herkunft ist für Update-Anfragen nicht erlaubt.")


def install(app, cors_origins):
    gate = UpdateCoordinator()
    app.add_middleware(AdmissionMiddleware, coordinator=gate)
    routes = APIRouter(prefix="/api/updates")

    @routes.get("/status", response_model=UpdateStatus)
    def status(response: Response):
        response.headers["Cache-Control"] = "no-store"
        with gate.lock:
            return gate.status(state_directory())

    @routes.post("/check", response_model=UpdateStatus)
    def check(request: Request, automatic: bool = False):
        validate_mutation(request, cors_origins)
        return gate.submit("check", automatic)

    @routes.post("/apply", response_model=UpdateStatus)
    def apply(request: Request, approval: Approval | None = None):
        validate_mutation(request, cors_origins)
        return gate.submit("apply", target=approval.target_sha if approval else None)

    app.include_router(routes)
