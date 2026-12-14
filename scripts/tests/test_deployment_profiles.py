"""Render only versioned deployment inputs in an empty project. Never contact an engine or cluster."""
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess

import pytest


ROOT = Path(__file__).resolve().parents[2]
REVISION = "38bd64c852c4b460434cc7162fa9bdcf242faf86502581a754cb72956bb17f84"
BASH = Path("C:/Program Files/Git/bin/bash.exe") if os.name == "nt" else Path("/bin/bash")


def command(args, cwd):
    env = {k: v for k, v in os.environ.items()
           if k.upper() in {"PATH", "SYSTEMROOT", "PATHEXT", "TEMP", "TMP", "WINDIR",
                            "PROGRAMFILES", "PROGRAMDATA", "USERPROFILE", "HOME"}}
    env["DOCKER_HOST"] = "tcp://127.0.0.1:1"
    return subprocess.run(args, cwd=cwd, env=env, timeout=30, check=True,
                          capture_output=True, text=True, encoding="utf-8").stdout


@pytest.mark.skipif(not shutil.which("docker"), reason="Docker Compose unavailable")
@pytest.mark.parametrize("gpu", [True, False])
@pytest.mark.parametrize(("setting", "cache"), [
    ("", "/app/data/llm-cache"), ("LLM_CACHE_DIR=", ""), ("LLM_CACHE_DIR=/custom", "/custom"),
])
def test_compose_profiles(tmp_path, gpu, setting, cache):
    args = ["docker", "compose", "-p", "profile-test", "--env-file", "case.env"]
    for name in (["docker-compose.yml", "docker-compose.gpu.yml"] if gpu else ["docker-compose.yml"]):
        shutil.copy(ROOT / name, tmp_path)
        args += ["-f", name]
    (tmp_path / "case.env").write_text(f"{setting}\nHF_TOKEN=test-token\nPROTOKOLL_PRECACHE_MODELS=1\n"
                                      "CUSTOM_CA_FILE=./sample.crt\n")
    config = json.loads(command(args + ["config", "--format", "json"], tmp_path))
    for name in ("backend", "frontend", "llama"):
        assert [p.get("host_ip") for p in config["services"][name]["ports"]] == ["127.0.0.1"]
    backend = config["services"]["backend"]
    assert backend["environment"]["LLM_CACHE_DIR"] == cache
    assert backend["environment"]["LLM_MODEL_REVISION"] == ""
    assert backend["environment"]["LLM_LOCAL_GEMMA_REVISION"] == REVISION
    assert backend["build"]["args"]["PRECACHE_MODELS"] == "1"
    assert {s["source"] for s in backend["build"]["secrets"]} == {"custom_ca", "hf_token"}
    assert "test-token" not in json.dumps(backend["build"])
    assert config["secrets"]["hf_token"]["environment"] == "HF_TOKEN"
    assert config["secrets"]["custom_ca"]["file"].endswith("sample.crt")
    assert [s["source"] for s in config["services"]["web"]["build"]["secrets"]] == ["custom_ca"]
    assert backend["build"]["dockerfile"] == ("Dockerfile.gpu" if gpu else "Dockerfile")


@pytest.mark.skipif(not shutil.which("docker"), reason="Docker Compose unavailable")
@pytest.mark.parametrize("gpu", [True, False])
def test_compose_without_token_and_explicit_web_binding(tmp_path, gpu):
    args = ["docker", "compose", "-p", "profile-test", "--env-file", "case.env"]
    for name in (["docker-compose.yml", "docker-compose.gpu.yml"] if gpu else ["docker-compose.yml"]):
        shutil.copy(ROOT / name, tmp_path)
        args += ["-f", name]
    (tmp_path / "case.env").write_text("FRONTEND_BIND_ADDRESS=192.0.2.1\n")
    (tmp_path / ".certs").mkdir()
    (tmp_path / ".certs/.gitkeep").touch()
    (tmp_path / "app/backend").mkdir(parents=True)
    name = "Dockerfile.gpu" if gpu else "Dockerfile"
    shutil.copy(ROOT / "app/backend" / name, tmp_path / "app/backend")
    services = json.loads(command(args + ["config", "--format", "json"], tmp_path))["services"]
    assert services["frontend"]["ports"][0]["host_ip"] == "192.0.2.1"
    assert services["backend"]["ports"][0]["host_ip"] == "127.0.0.1"
    assert services["backend"]["environment"]["HF_TOKEN"] == ""
    # Print the Bake plan without an engine or any actual build.
    plan = json.loads(command(args + ["build", "--print", "backend"], tmp_path))["target"]["backend"]
    assert plan["args"]["PRECACHE_MODELS"] == "0"
    assert any("id=hf_token" in item and "env=HF_TOKEN" in item for item in plan["secret"])


@pytest.mark.skipif(not BASH.exists() or not shutil.which("docker"), reason="Bash and Docker Compose required")
@pytest.mark.parametrize(("project", "resolved"), [("", "upper_a-bc"), ("alternate", "alternate")])
def test_cache_delete_uses_the_rendered_project_only(tmp_path, project, resolved):
    root = tmp_path / "Upper_A-BC"
    root.mkdir()
    shutil.copy(ROOT / "docker-compose.yml", root)
    if project:
        (root / ".env").write_text(f"COMPOSE_PROJECT_NAME={project}\n")
    config = command(["docker", "compose", "config", "--format", "yaml"], root)
    (root / "resolved.yaml").write_bytes(config.encode())
    source = (ROOT / "setup.sh").read_text(encoding="utf-8")
    functions = [re.search(r"^" + fn + r"\(\) \{\n.*?^\}", source, re.M | re.S).group()
                 for fn in ("project_volume_name", "volume_exists", "confirm_model_cache_handling")]
    # Replay only the real configuration. The removal double has no engine access.
    code = "\n".join(functions) + """
    info(){ :; }
    warn(){ :; }
    error(){ echo "$*" >&2; }
    docker(){
        case "$*" in
            'compose config --format yaml') cat resolved.yaml ;;
            'volume inspect '*) return 0 ;;
            'volume rm '*) echo "$*" >&3 ;;
            *) return 1 ;;
        esac
    }
    confirm_model_cache_handling 3>&1 >/dev/null <<< n
    """
    calls = command([BASH, "--noprofile", "--norc", "-c", code], root)
    assert calls.splitlines() == [f"volume rm {resolved}_backend_hf_cache",
                                  f"volume rm {resolved}_backend_torch_cache"]


@pytest.mark.skipif(not shutil.which("kubectl"), reason="Kustomize unavailable")
@pytest.mark.parametrize("variant", [".", "secrets", "external"])
def test_render_cluster_profiles(tmp_path, variant):
    yaml = pytest.importorskip("yaml")
    for rel in ["kustomization.yaml", "base/namespace.yaml", "secrets/Kustomization",
                "base/kustomization.yaml", "backend/kustomization.yaml",
                "frontend/kustomization.yaml", "llama/kustomization.yaml",
                "secrets/sealed-secret.yaml", "external/kustomization.yaml",
                "backend/configmap.yaml", "backend/deployment.yaml", "backend/pvc.yaml",
                "backend/service.yaml", "llama/deployment.yaml", "frontend/deployment.yaml",
                "frontend/service.yaml"]:
        target = tmp_path / rel
        target.parent.mkdir(exist_ok=True)
        shutil.copy(ROOT / "k8s" / rel, target)
    manifests = list(yaml.safe_load_all(command(["kubectl", "kustomize", variant], tmp_path)))
    resources = {(m["kind"], m["metadata"]["name"]): m for m in manifests}
    assert len(resources) == len(manifests)
    assert (("StatefulSet", "llama") in resources) == (variant != "external")
    assert (("Service", "llama") in resources) == (variant != "external")
    assert sum(m["kind"].endswith("Secret") for m in manifests) == int(variant == "secrets")
    assert resources["Service", "tops-frontend"]["spec"]["type"] == "ClusterIP"
    backend = resources["Deployment", "tops-backend"]["spec"]["template"]["spec"]
    assert ("nodeSelector" in backend) == (variant == "secrets")
    frontend = resources["Deployment", "tops-frontend"]["spec"]["template"]["spec"]
    for name, pod in [("backend", backend), ("frontend", frontend)]:
        image = pod["containers"][0]["image"]
        assert "aihpi/pilotproject" not in image
        assert f"gremienpilot-{name}:" in image or f"/{name}:sha-" in image
    assert frontend["containers"][0]["readinessProbe"]["httpGet"]["path"] == "/health"
    data = resources["ConfigMap", "tops-backend-config"]["data"]
    assert data["AGENDA_DETECTION_USE_LLM"] == "true"
    if variant == "external":
        assert data["LLM_PROVIDER"] == "openai-compatible"
        assert data["LLM_MODEL_REVISION"] == ""
        assert data["LLM_SUMMARY_STYLE"] == "structured"
    else:
        assert data["LLM_MODEL_REVISION"] == REVISION
        runtime = resources["StatefulSet", "llama"]["spec"]["template"]["spec"]["containers"][0]
        assert "sha256sum" in runtime["args"][0]
        assert any(e.get("valueFrom", {}).get("configMapKeyRef", {}).get("key") == "LLM_MODEL_REVISION"
                   for e in runtime["env"])


@pytest.mark.skipif(not BASH.exists(), reason="Bash unavailable")
@pytest.mark.parametrize(("profile", "failure"), [
    ("internal", "empty-pvc"), ("internal", "stale"), ("external", "api"),
    ("sealed", "duplicate"), ("external", "none"), ("internal", "none"), ("sealed", "none"),
])
def test_cluster_readiness(tmp_path, profile, failure):
    shutil.copy(ROOT / "k8s/deploy.sh", tmp_path)
    if failure == "duplicate":
        (tmp_path / "secrets").mkdir()
        (tmp_path / "secrets/secret.yaml").touch()
    # Override the executable inside Bash before sourcing the script. No command
    # here may address an actual Kubernetes context.
    code = '''
    failure=$1
    digest=$2
    kubectl() {
        echo "$*" >> calls
        case "$*" in
            *"rollout status statefulset/llama"*) [[ $failure != empty-pvc ]] ;;
            *"get configmap"*) echo "test model $digest" ;;
            *"exec deployment/tops-backend"*) if [[ $failure == stale ]]; then echo old; else echo "test model $digest"; fi ;;
            *"exec statefulset/llama"*) echo "$digest" ;;
            *"/api/llm/diagnostics") [[ $failure != api ]] ;;
            *) return 0 ;;
        esac
    }
    source ./deploy.sh "$3"
    '''
    result = subprocess.run([BASH, "--noprofile", "--norc", "-c", code, "_", failure, REVISION, profile],
                            cwd=tmp_path, text=True, capture_output=True, timeout=10)
    assert (result.returncode == 0) == (failure == "none"), result.stderr
    assert ("Deployment ready" in result.stdout) == (failure == "none")
    if failure == "duplicate":
        assert not (tmp_path / "calls").exists()
        return
    calls = (tmp_path / "calls").read_text()
    assert ("statefulset/llama" in calls) == (profile != "external")
    if failure in ("none", "api"):
        assert "http://127.0.0.1/health" in calls
        assert "http://127.0.0.1/api/llm/diagnostics" in calls


@pytest.mark.skipif(not BASH.exists(), reason="Bash unavailable")
@pytest.mark.parametrize("profile", ["compose", "cluster"])
@pytest.mark.parametrize("corrupt", ["none", "revision", "file"])
def test_model_start_checks_revision_and_file_bytes(tmp_path, profile, corrupt):
    names = ["weights/gemma-4-31B-it-Q4_K_M.gguf", "weights/mmproj-F16.gguf",
             "gemma-4-31b-protokoll-f16.gguf"]
    (tmp_path / "weights").mkdir()
    digest = hashlib.sha256(b"asset").hexdigest()
    for name in names:
        (tmp_path / name).write_bytes(b"asset")
    (tmp_path / "checksums.sha256").write_bytes("".join(f"{digest}  {n}\n" for n in names).encode())
    if corrupt == "file":
        (tmp_path / names[0]).write_bytes(b"wrong")
    if profile == "compose":
        code = (ROOT / "scripts/llama-entrypoint.sh").read_text()
    else:
        yaml = pytest.importorskip("yaml")
        stateful = next(yaml.safe_load_all((ROOT / "k8s/llama/deployment.yaml").read_text()))
        code = stateful["spec"]["template"]["spec"]["containers"][0]["args"][0]
    revision = "0" * 64 if corrupt == "revision" else digest
    code = code.replace("/models", ".").replace("cd /app", "cd .").replace("/app/llama-server", "echo")
    code = f"LLM_MODEL_REVISION={revision}\nLLM_LOCAL_GEMMA_REVISION={revision}\n" + code
    result = subprocess.run([BASH, "--noprofile", "--norc", "-ec", code],
                            cwd=tmp_path, capture_output=True, timeout=10)
    assert (result.returncode == 0) == (corrupt == "none"), result.stderr
