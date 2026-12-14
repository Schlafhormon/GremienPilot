"""Handle one self-update request. Only the local Git/Compose installation selects code and services."""
import base64
import json
import os
from pathlib import Path, PurePosixPath, PureWindowsPath
import re
import socket
import subprocess
import tempfile
import time
import urllib.error
import urllib.request


REPO = Path("/repo")
STATE = Path("/updates")
JOURNAL = Path("/var/lib/gremienpilot-updater/deployment.json")
SERVICES = ("llama", "backend", "web")
REVISION = "org.opencontainers.image.revision"
SEPARATE_SERVICES = " Gateway und Updater werden separat über das Setup aktualisiert."
GITHUB = re.compile(
    r"(?:https://github\.com/|git@github\.com:|ssh://git@github\.com/)"
    r"([a-zA-Z0-9-]+/[a-zA-Z0-9_.-]+?)(?:\.git)?/?\Z", re.I)


class UpdateError(Exception):
    pass


def atomic(path, data, mode):
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=path.parent, delete=False) as file:
        json.dump(data, file, ensure_ascii=False)
        file.flush()
        os.fsync(file.fileno())
    os.chmod(file.name, mode)
    os.replace(file.name, path)
    if os.name == "posix":
        fd = os.open(path.parent, os.O_RDONLY)
        try:
            os.fsync(fd)
        finally:
            os.close(fd)


def command(args, error, *, output=True, stdin=None, timeout=300, **process_options):
    try:
        proc = subprocess.run(args, cwd=REPO, input=stdin, text=True, encoding="utf-8",
                              errors="replace", timeout=timeout, check=True,
                              stdout=subprocess.PIPE if output else subprocess.DEVNULL,
                              stderr=subprocess.DEVNULL, **process_options)
        return (proc.stdout or "").strip()
    except (OSError, subprocess.SubprocessError) as exc:
        # Docker/Compose errors can contain expanded credentials. Only return the operation.
        raise UpdateError(error) from exc


def is_windows_checkout(path):
    return bool(PureWindowsPath(path).drive or re.match(r"/(?:run/desktop/mnt/host|host_mnt)/[a-z]/", path, re.I))


def git_identity():
    if os.name == "posix" and os.geteuid() == 0:
        metadata = REPO / ".git"
        if metadata.exists():
            owner = metadata.stat()
            if owner.st_uid:
                # Git writes to the shared index, object store and worktree with the host owner's identity.
                return {"user": owner.st_uid, "group": owner.st_gid, "extra_groups": [],
                        "env": {**os.environ, "HOME": "/nonexistent"}}
    return {}


def git(*args, windows=False, error="Die Git-Arbeitskopie konnte nicht gelesen werden."):
    options = ["-c", f"safe.directory={REPO.as_posix()}"]
    if windows:
        options += ["-c", "core.autocrlf=true", "-c", "core.filemode=false"]
    return command(["git", *options, *args], error, **git_identity())


def clean(windows):
    if git("status", "--porcelain", "--untracked-files=normal", windows=windows):
        raise UpdateError("Die Arbeitskopie enthält lokale Änderungen. Bitte diese zuerst sichern oder einchecken.")


def revisions(windows):
    clean(windows)
    branch = git("symbolic-ref", "--quiet", "--short", "HEAD",
                 error="HEAD zeigt auf keinen lokalen Branch.")
    ref = f"refs/heads/{branch}"
    tracking = git("for-each-ref", "--format=%(upstream:remotename) %(upstream:remoteref)", ref)
    remote, _, upstream = tracking.partition(" ")
    if remote != "origin" or not upstream.startswith("refs/heads/"):
        raise UpdateError("Dem aktuellen Branch fehlt ein Tracking-Branch auf origin.")
    match = GITHUB.fullmatch(git("config", "--get", "remote.origin.url"))
    if not match:
        raise UpdateError("origin muss auf ein GitHub-Repository verweisen.")
    git("fetch", "--no-tags", "origin", upstream,
        error="Der GitHub-Branch konnte nicht abgerufen werden. Verbindung und Git-Zugriff prüfen.")
    head, target = git("rev-parse", "HEAD"), git("rev-parse", "FETCH_HEAD")
    git("merge-base", "--is-ancestor", head, target,
        error="Der lokale Branch enthält eigene oder abweichende Commits. Ein Fast-Forward ist nicht möglich.")
    return branch, head, target, match.group(1).lower()


def daemon_path(path):
    if PureWindowsPath(path).drive:
        native = PureWindowsPath(path)
        if not re.fullmatch(r"[a-zA-Z]:", native.drive):
            raise UpdateError("Der Netzwerkpfad der Docker-Arbeitskopie wird nicht unterstützt.")
        return str(PurePosixPath("/run/desktop/mnt/host", native.drive[0].lower(), *native.parts[1:]))
    return path


def pin_llama_entrypoint(spec, live):
    """Keep the running script even after a manual pull changed its bind source."""
    volumes = spec.get("volumes", [])
    mount = next((item for item in volumes if item["target"] == "/llama-entrypoint.sh"), None)
    if not mount:
        return
    entrypoint = live["Config"].get("Entrypoint") or spec.get("entrypoint") or []
    if (mount["type"] != "bind" or entrypoint[:2] != ["/bin/sh", "-c"]
            or len(entrypoint) != 3 or "/tmp/entrypoint.sh" not in entrypoint[2]):
        raise UpdateError("Das Startskript von llama.cpp kann nicht versionsfest gesichert werden.")
    # The standard launcher copies the LF-normalized script into the container
    # once at startup. Never fall back to a possibly newer file in the checkout.
    encoded = command(["docker", "exec", live["Id"], "base64", "/tmp/entrypoint.sh"],
                      "Das laufende Startskript von llama.cpp konnte nicht gesichert werden.")
    try:
        script = base64.b64decode("".join(encoded.split()), validate=True)
    except ValueError as exc:
        raise UpdateError("Das Startskript von llama.cpp konnte nicht gelesen werden.") from exc
    if not script.strip() or b"\x00" in script or len(script) > 65536:
        raise UpdateError("Das laufende Startskript von llama.cpp ist ungültig.")
    volumes.remove(mount)
    # Keep shell variables and quoting out of Compose interpolation. The old
    # image has already proved that it provides base64 and /bin/sh.
    payload = base64.b64encode(script).decode("ascii")
    spec["entrypoint"] = ["/bin/sh", "-c",
        f"printf '%s' '{payload}' | base64 -d > /tmp/entrypoint.sh && exec /bin/sh /tmp/entrypoint.sh"]


def project_files(labels, key, option):
    base = labels["com.docker.compose.project.working_dir"]
    path_type = PureWindowsPath if PureWindowsPath(base).drive else PurePosixPath
    files = []
    for name in filter(None, labels.get(key, "").split(",")):
        file = path_type(base) / path_type(name)
        try:
            relative = file.relative_to(path_type(base))
        except ValueError as exc:
            raise UpdateError("Alle Compose- und env-Dateien müssen im eingebundenen Projektordner liegen.") from exc
        path = (REPO / relative.as_posix()).resolve()
        if not path.is_relative_to(REPO.resolve()) or not path.is_file():
            raise UpdateError("Eine aktive Compose- oder env-Datei fehlt im Projektordner.")
        files.extend([option, str(path)])
    return files


class Installation:
    def __init__(self):
        info = json.loads(command(["docker", "inspect", socket.gethostname()],
                                  "Der eigene Docker-Container ist nicht erreichbar."))[0]
        labels = info["Config"]["Labels"]
        self.project = labels["com.docker.compose.project"]
        self.compose = ["docker", "compose", "--project-directory", str(REPO), "-p", self.project]
        self.compose += project_files(labels, "com.docker.compose.project.environment_file", "--env-file")
        self.files = project_files(labels, "com.docker.compose.project.config_files", "-f")
        if not self.files:
            raise UpdateError("Die aktiven Compose-Dateien sind nicht bekannt.")
        self.root = next((mount["Source"] for mount in info["Mounts"]
                          if mount["Type"] == "bind" and mount["Destination"] == "/repo"), None)
        if not self.root:
            raise UpdateError("Der Update-Dienst braucht eine eingebundene Git-Arbeitskopie.")
        self.windows = is_windows_checkout(self.root) or is_windows_checkout(labels["com.docker.compose.project.working_dir"])

    def config(self):
        cfg = json.loads(command([*self.compose, *self.files, "config", "--format", "json"],
                                 "Die aktiven Compose-Dateien konnten nicht gelesen werden."))
        for service in cfg["services"].values():
            for mount in service.get("volumes", []):
                source = mount.get("source", "")
                if mount["type"] == "bind" and (source == str(REPO) or source.startswith(f"{REPO}/")):
                    suffix = PurePosixPath(source).relative_to(REPO)
                    mount["source"] = str(PurePosixPath(daemon_path(self.root)) / suffix)
        return cfg

    def container(self, service):
        ids = command(["docker", "ps", "-aq", "--filter", f"label=com.docker.compose.project={self.project}",
                       "--filter", f"label=com.docker.compose.service={service}",
                       "--filter", "label=com.docker.compose.oneoff=False"],
                      "Die installierten Dienste konnten nicht ermittelt werden.").splitlines()
        if len(ids) != 1:
            raise UpdateError(f"Für den Dienst {service} wurde kein eindeutiger Container gefunden.")
        return json.loads(command(["docker", "inspect", ids[0]], f"Der Dienst {service} ist nicht erreichbar."))[0]

    def snapshot(self):
        """Pin running images and remember shell-only overrides before changing the checkout."""
        cfg = self.config()
        overrides = {}
        for name in SERVICES:
            spec = cfg["services"][name]
            live = self.container(name)
            if name == "llama":
                pin_llama_entrypoint(spec, live)
            actual = dict(item.split("=", 1) for item in live["Config"]["Env"] if "=" in item)
            env = {k: actual[k] for k, v in spec.get("environment", {}).items() if k in actual and actual[k] != v}
            changes = {"environment": env}
            bound = []
            for key, bindings in (live["HostConfig"].get("PortBindings") or {}).items():
                port, protocol = key.split("/")
                for item in bindings or []:
                    mapping = {"target": int(port), "published": item["HostPort"], "protocol": protocol}
                    if item["HostIp"]:
                        mapping["host_ip"] = item["HostIp"]
                    bound.append(mapping)
            def ports(items):
                return sorted((str(p["target"]), str(p.get("published", "")), p.get("protocol", "tcp"),
                               p.get("host_ip", "")) for p in items)
            if ports(bound) != ports(spec.get("ports", [])):
                changes["ports"] = bound
            image = live["Config"]["Image"]
            if name == "llama" and image != spec["image"]:
                changes["image"] = image
            if name == "backend":
                changes["blackwell"] = "blackwell" in image.lower() or "blackwell" in str(spec.get("build", {})).lower()
                changes["gpu"] = (bool(live["HostConfig"].get("DeviceRequests"))
                                  or live["HostConfig"].get("Runtime") == "nvidia"
                                  or "Dockerfile.gpu" in str(spec.get("build", {})))
            overrides[name] = changes
            self.restore_settings(spec, changes)
            digest = live["Image"].removeprefix("sha256:")
            tag = f"gremienpilot-rollback/{name}:{digest}"
            command(["docker", "image", "tag", live["Image"], tag], "Das bisherige Image konnte nicht gesichert werden.")
            spec["image"] = tag
            spec["pull_policy"] = "never"
        return {"config": cfg, "overrides": overrides}

    @staticmethod
    def restore_settings(spec, changes):
        spec.setdefault("environment", {}).update(changes["environment"])
        for field in ("ports", "image"):
            if field in changes:
                spec[field] = changes[field]

    def start(self, cfg):
        # Compose interpolates input even after "config". Preserve literal dollars in resolved values.
        rendered = json.dumps(cfg).replace("$", "$$")
        command([*self.compose, "-f", "-", "up", "-d", "--force-recreate", "--no-deps", "--no-build",
                 "--wait", "--wait-timeout", "14700", *SERVICES],
                "Die Dienste konnten nicht gestartet werden oder sind nicht betriebsbereit.",
                output=False, stdin=rendered, timeout=15000)
        for attempt in range(30):
            try:
                with urllib.request.urlopen("http://web/", timeout=3) as response:
                    if response.status == 200:
                        return
            except (OSError, urllib.error.URLError):
                pass
            if attempt < 29:
                time.sleep(2)
        raise UpdateError("Das neue Frontend antwortet nicht.")


def image_for(component, flavor, target, registry_repo, progress, hf_token=None):
    repo = f"ghcr.io/{registry_repo}/{component}"
    suffix = {"cpu": "", "gpu": "-gpu", "blackwell": "-gpu-blackwell"}[flavor]
    registry = f"{repo}:sha-{target[:7]}{suffix}"
    pinned = f"gremienpilot-update/{component}:{target}{suffix}"

    def matches(image):
        try:
            label = command(["docker", "image", "inspect", "-f",
                             '{{index .Config.Labels "org.opencontainers.image.revision"}}', image], "")
            return label == target
        except UpdateError:
            return False

    if matches(pinned):
        return pinned
    progress(f"{component}: Passendes Image für {target[:7]} wird geprüft.")
    try:
        command(["docker", "pull", registry], "", output=False, timeout=10800)
    except UpdateError:
        pass
    else:
        if matches(registry):
            command(["docker", "tag", registry, pinned], "Das geladene Image konnte nicht fixiert werden.")
            return pinned
    progress(f"{component}: Image wird aus dem geprüften Commit gebaut.")
    context = REPO / "app" / component
    dockerfile = {"cpu": "Dockerfile", "gpu": "Dockerfile.gpu", "blackwell": "Dockerfile.gpu-blackwell"}[flavor]
    build = ["docker", "build", "--label", f"{REVISION}={target}", "-t", pinned, "-f", str(context / dockerfile)]
    build_env = os.environ.copy()
    if component == "backend":
        precache = os.environ.get("PROTOKOLL_PRECACHE_MODELS", "0")
        build += ["--build-arg", f"PRECACHE_MODELS={precache}"]
        if precache == "1":
            if not (hf_token or "").strip():
                raise UpdateError("Zum Vorladen der Modelle HF_TOKEN setzen oder PROTOKOLL_PRECACHE_MODELS=0 wählen.")
            build_env["HF_TOKEN"] = hf_token
            build += ["--secret", "id=hf_token,env=HF_TOKEN"]
    ca = REPO / ".certs/custom-ca.crt"
    if ca.is_file():
        build += ["--secret", f"id=custom_ca,src={ca}"]
    command([*build, str(context)], f"Der lokale Build von {component} ist fehlgeschlagen.",
            output=False, timeout=14400, env=build_env)
    return pinned


def load_journal():
    if JOURNAL.exists():
        with JOURNAL.open(encoding="utf-8") as file:
            return json.load(file)
    return None


def running_revision(install):
    """Only matching full image labels establish one installed application revision."""
    revisions = set()
    for service in ("backend", "web"):
        labels = install.container(service)["Config"].get("Labels") or {}
        sha = labels.get(REVISION, "")
        if not isinstance(sha, str) or not re.fullmatch(r"[a-f0-9]{40}", sha):
            return None
        revisions.add(sha)
    return revisions.pop() if len(revisions) == 1 else None


def refresh_runtime(spec, progress):
    image = spec["image"]
    if not image.startswith("ghcr.io/") or spec.get("pull_policy") == "never":
        return
    progress("Das konfigurierte llama.cpp-Image wird geprüft.")
    try:
        command(["docker", "pull", image], "", output=False, timeout=10800)
    except UpdateError:
        command(["docker", "image", "inspect", image],
                "Das llama.cpp-Image konnte nicht geladen werden und ist lokal nicht vorhanden.", output=False)
        progress("Die Registry ist nicht erreichbar. Das vorhandene llama.cpp-Image wird verwendet.")
    spec["pull_policy"] = "never"


def rollback(install, journal):
    try:
        install.start(journal["config"])
    except UpdateError as exc:
        raise UpdateError("Die bisherige Version konnte nicht wiederhergestellt werden. Bitte die Docker-Dienste prüfen.") from exc
    journal["replacing"] = False
    atomic(JOURNAL, journal, 0o600)


def handle(request):
    request_id = request.get("id")
    current = target = None

    def publish(phase, message):
        print(message, flush=True)
        atomic(STATE / "result.json", {"id": request_id, "phase": phase, "current": current,
               "target": target, "message": message}, 0o644)

    def progress(message):
        publish("updating", message)

    apply = request.get("action") == "apply"
    try:
        if not isinstance(request_id, str) or not 1 <= len(request_id) <= 128:
            raise UpdateError("Der Update-Auftrag hat keine gültige Kennung.")
        if apply:
            if not isinstance(request.get("target"), str) or not re.fullmatch(r"[a-f0-9]{40}", request["target"]):
                raise UpdateError("Für dieses Update fehlt der geprüfte Commit.")
            atomic(STATE / "maintenance", {}, 0o644)
            progress("Die angeforderte Version wird erneut geprüft.")
        elif request.get("action") == "check":
            publish("checking", "Die installierte Version wird mit GitHub verglichen.")
        else:
            raise UpdateError("Der angeforderte Update-Vorgang ist unbekannt.")
        install = Installation()
        journal = load_journal()
        if journal and journal["project"] != install.project:
            raise UpdateError("Ein unvollständiges Update gehört zu einem anderen Compose-Projekt.")
        if apply and journal and journal.get("replacing"):
            progress("Ein unterbrochener Dienstwechsel wird zurückgenommen.")
            rollback(install, journal)
        branch, head, target, registry_repo = revisions(install.windows)
        if journal and journal["branch"] != branch:
            raise UpdateError("Ein unvollständiges Update gehört zu einem anderen Branch.")
        current = journal["previous"] if journal else running_revision(install)
        if not apply:
            if journal or head != target or current != target:
                message = "Eine Aktualisierung ist verfügbar."
                if journal:
                    message = "Die Installation wurde nicht abgeschlossen. Die Aktualisierung kann erneut gestartet werden."
                elif not current:
                    message = "Die Image-Versionen fehlen oder weichen ab. Die Zielversion kann installiert werden."
                publish("available", message + SEPARATE_SERVICES)
            else:
                publish("current", "Backend und Webanwendung sind aktuell." + SEPARATE_SERVICES)
            return
        if target != request["target"]:
            raise UpdateError("Der GitHub-Branch hat sich geändert. Bitte erneut nach Updates suchen.")
        if not journal:
            journal = {"previous": current, "branch": branch, "project": install.project, **install.snapshot()}
            atomic(JOURNAL, journal, 0o600)
        clean(install.windows)
        if git("symbolic-ref", "--short", "HEAD") != branch or git("rev-parse", "HEAD") != head:
            raise UpdateError("Die Arbeitskopie wurde zwischenzeitlich geändert. Bitte erneut prüfen.")
        git("merge", "--ff-only", "--no-overwrite-ignore", target, windows=install.windows,
            error="Git konnte die Arbeitskopie nicht ohne Überschreiben lokaler Dateien aktualisieren.")
        cfg = install.config()
        for service, changes in journal["overrides"].items():
            install.restore_settings(cfg["services"][service], changes)
        refresh_runtime(cfg["services"]["llama"], progress)
        backend = journal["overrides"]["backend"]
        flavor = "blackwell" if backend["blackwell"] else ("gpu" if backend["gpu"] else "cpu")
        aliases = {}
        for service, component, variant in (("web", "frontend", "cpu"), ("backend", "backend", flavor)):
            spec = cfg["services"][service]
            alias = spec["image"]
            settings = spec.get("environment", {})
            spec["image"] = image_for(component, variant, target, registry_repo, progress,
                                      settings.get("HF_TOKEN") or settings.get("HUGGINGFACE_TOKEN"))
            spec["pull_policy"] = "never"
            if re.fullmatch(rf"gremienpilot-{component}:[\w.-]+", alias):
                aliases[alias] = spec["image"]
        clean(install.windows)
        if git("rev-parse", "HEAD") != target or git("symbolic-ref", "--short", "HEAD") != branch:
            raise UpdateError("Die Arbeitskopie hat sich während des Builds geändert.")
        progress("Die Dienste starten. Die Modell- und Bereitschaftsprüfung kann einige Zeit dauern.")
        journal["replacing"] = True
        atomic(JOURNAL, journal, 0o600)
        try:
            install.start(cfg)
            if running_revision(install) != target:
                raise UpdateError("Die gestarteten Images bestätigen die gewählte Version nicht.")
        except UpdateError as startup:
            progress("Der Start ist fehlgeschlagen. Die bisherige Version wird wiederhergestellt.")
            rollback(install, journal)
            raise UpdateError(f"{startup} Die bisherige Version läuft wieder.") from startup
        for alias, image in aliases.items():
            command(["docker", "tag", image, alias], "Der lokale Compose-Image-Name konnte nicht aktualisiert werden.")
        current = target
        JOURNAL.unlink()
        publish("succeeded", "Backend und Webanwendung sind aktualisiert und bereit." + SEPARATE_SERVICES)
    except UpdateError as exc:
        publish("failed", str(exc))
    finally:
        if apply:
            (STATE / "maintenance").unlink(missing_ok=True)


if __name__ == "__main__":
    data = os.environ.get("GREM_UPDATE_REQUEST")
    handle(json.loads(data if data is not None else (STATE / "request.json").read_text(encoding="utf-8")))
