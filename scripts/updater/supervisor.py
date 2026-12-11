"""Stable container entrypoint. A new child loads the committed worker per request."""
import json
import logging
import os
from pathlib import Path
import subprocess
import tempfile
import time


STATE = Path("/updates")
PRIVATE = Path("/var/lib/gremienpilot-updater")
TERMINAL = {"current", "available", "failed", "succeeded"}


def read(name, directory=None):
    try:
        with ((directory or STATE) / name).open(encoding="utf-8") as file:
            data = json.load(file)
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def write(path, data, mode):
    with tempfile.NamedTemporaryFile(dir=path.parent, mode="w", delete=False) as file:
        json.dump(data, file)
        file.flush()
        os.fsync(file.fileno())
    os.chmod(file.name, mode)
    os.replace(file.name, path)


def fail(request, message):
    write(STATE / "result.json", {"id": request["id"], "phase": "failed",
          "current": None, "target": None, "message": message}, 0o644)


def disable():
    (STATE / "heartbeat").unlink(missing_ok=True)
    request, result = read("request.json"), read("result.json")
    if request.get("id") and (request["id"] != result.get("id") or result.get("phase") not in TERMINAL):
        fail(request, "Updates wurden für diese Installation deaktiviert. Der Auftrag wurde beendet.")
    (STATE / "maintenance").unlink(missing_ok=True)
    (PRIVATE / "active.json").unlink(missing_ok=True)


def serve():
    child = None
    enabled = os.environ.get("UPDATES_ENABLED", "true").lower() in ("1", "true", "yes", "on")
    while True:
        if not enabled:
            disable()
            time.sleep(2)
            continue
        heartbeat = STATE / "heartbeat"
        if heartbeat.exists():
            os.utime(heartbeat, follow_symlinks=False)
        else:
            write(heartbeat, {}, 0o644)
        if child and child.poll() is not None:
            child = None
        if child is None:
            request, result = read("request.json"), read("result.json")
            done = request.get("id") == result.get("id") and result.get("phase") in TERMINAL
            active = read("active.json", PRIVATE)
            if done or not request.get("id"):
                (STATE / "maintenance").unlink(missing_ok=True)
                (PRIVATE / "active.json").unlink(missing_ok=True)
            else:
                attempts = active["attempts"] if active.get("request") == request else 0
                if attempts >= 3:
                    fail(request, "Der Update-Prozess wurde wiederholt unterbrochen. Bitte die Docker-Dienste prüfen.")
                    continue
                write(PRIVATE / "active.json", {"request": request, "attempts": attempts + 1}, 0o600)
                try:
                    program = subprocess.check_output(
                        ["git", "-c", "safe.directory=/repo", "-C", "/repo",
                         "show", "HEAD:scripts/updater/worker.py"], timeout=15)
                    # The child has no imports from the writable checkout.
                    with tempfile.TemporaryFile() as script:
                        script.write(program)
                        script.seek(0)
                        child = subprocess.Popen(["python3", "-I", "-u", "-"], stdin=script,
                                                 env={**os.environ, "GREM_UPDATE_REQUEST": json.dumps(request)})
                except (OSError, subprocess.SubprocessError):
                    logging.exception("Update-Prozess konnte nicht gestartet werden")
                    fail(request, "Der Update-Dienst benötigt eine Git-Arbeitskopie mit eingechecktem Update-Dienst.")
        time.sleep(2)


if __name__ == "__main__":
    import fcntl

    PRIVATE.mkdir(exist_ok=True, mode=0o700)
    with (PRIVATE / "worker.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        serve()
