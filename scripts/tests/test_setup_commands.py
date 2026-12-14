"""Exercise both setup entry points with isolated files and in-process Docker/HTTP doubles."""
import hashlib
import os
from pathlib import Path
import shutil
import subprocess

import pytest


ROOT = Path(__file__).resolve().parents[2]
SHELLS = {
    "setup.sh": "C:/Program Files/Git/bin/bash.exe" if os.name == "nt" else shutil.which("bash"),
    "setup.ps1": shutil.which("powershell") or shutil.which("pwsh"),
}
LOCAL = "gremienpilot-frontend:gemma4-lora"
CPU = "gremienpilot-backend:gemma4-lora"
GPU = "gremienpilot-backend:gpu-gemma4-lora"
PIN = "38bd64c852c4b460434cc7162fa9bdcf242faf86502581a754cb72956bb17f84"
TOKEN = "hf_synthetic_setup_marker"


BASH_DOUBLE = r'''
check_ram(){ :; }
check_disk_space(){ :; }
check_ports(){ :; }
check_gpu(){ USE_GPU=$GPU; }
open_browser(){ echo BROWSER; }
curl(){
    echo "$*" >> calls
    [[ $FAIL != web || "$*" != *":3000/" ]] && [[ $FAIL != api || "$*" != *"/api/llm/diagnostics" ]]
}
docker(){
    echo "$*" >> calls
    case " $* " in
        *" config --images "*) printf '%s\n' "$FRONTEND_IMAGE" "$BACKEND_CPU_IMAGE" "$BACKEND_GPU_IMAGE" ;;
        *" config --format yaml "*)
            [[ $FAIL != config ]] || return 1
            echo 'volumes:
  backend_hf_cache:
    name: probe_backend_hf_cache
  backend_torch_cache:
    name: probe_backend_torch_cache
  backend_state:
    name: probe_backend_state'
            ;;
        *" ps -q llama "*) if [[ $FAIL != cold ]]; then echo active; fi ;;
        *" ps "*) echo existing ;;
        *" updater "*) [[ $FAIL != updater ]] ;;
        *" volume inspect "*) [[ $FAIL == refresh ]] ;;
        *" up "*) [[ $FAIL != up ]] ;;
        *" down "*) [[ $FAIL != down ]] ;;
        *" restart "*) [[ $FAIL != restart ]] ;;
        *" id=hf_token,env=HF_TOKEN "*) [[ $HF_TOKEN == hf_synthetic_setup_marker ]] ;;
        *) return 0 ;;
    esac
}
'''


PS_DOUBLE = r'''
function Test-RAM { return $true }
function Test-DiskSpace { return $true }
function Test-Ports { return $true }
function Test-GPU { $script:USE_GPU = $env:GPU -eq 'true' }
function Start-Process { Write-Host BROWSER }
function Read-Host { if ($env:FAIL -eq 'refresh') { return 'n' }; return 'j' }
function Invoke-WebRequest {
    param($Uri)
    Add-Content calls $Uri
    if (($env:FAIL -eq 'web' -and $Uri -like '*:3000/') -or
        ($env:FAIL -eq 'api' -and $Uri -like '*/api/llm/diagnostics')) {
        return [pscustomobject]@{StatusCode=503}
    }
    return [pscustomobject]@{StatusCode=200}
}
function docker {
    Add-Content calls "$args"
    $global:LASTEXITCODE = 0
    if ($args -contains '--images') { $FRONTEND_IMAGE; $BACKEND_CPU_IMAGE; $BACKEND_GPU_IMAGE }
    elseif ($args -contains 'config') {
        if ($env:FAIL -eq 'config') { $global:LASTEXITCODE = 1; return }
        '{"volumes":{"backend_hf_cache":{"name":"probe_backend_hf_cache"},"backend_torch_cache":{"name":"probe_backend_torch_cache"},"backend_state":{"name":"probe_backend_state"}}}'
    }
    elseif ($args -contains 'ps') {
        if ($env:FAIL -ne 'cold' -or $args -notcontains 'llama') { 'existing' }
    }
    elseif ($args -contains 'inspect' -and $env:FAIL -ne 'refresh') { $global:LASTEXITCODE = 1 }
    elseif ($args -contains 'id=hf_token,env=HF_TOKEN' -and $env:HF_TOKEN -ne 'hf_synthetic_setup_marker') {
        $global:LASTEXITCODE = 1
    }
    elseif ($args -contains $env:FAIL) { $global:LASTEXITCODE = 1 }
}
'''


@pytest.fixture(params=SHELLS)
def run_setup(request, tmp_path):
    script = request.param
    shell = SHELLS[script]
    if not shell or not Path(shell).exists():
        pytest.skip(f"{script} shell unavailable")
    root = tmp_path / "AnotherProject"
    root.mkdir()
    (root / ".certs").mkdir()
    (root / ".certs/custom-ca.crt").write_text("test CA")
    models = root / "data/gemma4"
    (models / "weights").mkdir(parents=True)
    names = ["weights/gemma-4-31B-it-Q4_K_M.gguf", "weights/mmproj-F16.gguf",
             "gemma-4-31b-protokoll-f16.gguf"]
    digest = hashlib.sha256(b"asset").hexdigest()
    for name in names:
        (models / name).write_bytes(b"asset")
    (models / "manifest.json").write_text('{"adapter":["153460cf9a7c566df4a809a2f454c7b854c2405c"]}')
    (models / "checksums.sha256").write_bytes("".join(f"{digest}  {n}\n" for n in names).encode())
    code = (ROOT / script).read_text(encoding="utf-8").replace(PIN, digest)
    if script.endswith(".sh"):
        command = [shell, "--noprofile", "--norc", script]
        marker, double = 'main "$@"', BASH_DOUBLE
    else:
        command = [shell, "-NoProfile", "-File", script]
        marker, double = 'switch ($Command.ToLower())', PS_DOUBLE
    assert code.count(marker) == 1
    (root / script).write_bytes(code.replace(marker, double + "\n" + marker).encode())

    def run(action="build", scenario="none", settings="", gpu=False):
        (root / ".env").write_text("COMPOSE_PROJECT_NAME=probe\n" + settings)
        if scenario in ("missing", "cold"):
            (models / names[1]).unlink()
        if scenario == "crlf":
            path = models / "checksums.sha256"
            path.write_bytes(path.read_bytes().replace(b"\n", b"\r\n"))
        if scenario == "empty":
            (models / "checksums.sha256").write_bytes(b"")
        if scenario == "outdated":
            (models / names[0]).write_bytes(b"other")
        env = {k: v for k, v in os.environ.items() if k.upper() in {
            "PATH", "PATHEXT", "SYSTEMROOT", "WINDIR", "TEMP", "TMP", "USERPROFILE", "HOME", "PROGRAMFILES",
        }}
        env.update(GPU=str(gpu).lower(), FAIL=scenario, SETUP_WAIT_SECONDS="1")
        result = subprocess.run(command + [action], cwd=root, env=env, input="n" if scenario == "refresh" else "j",
                                text=True, capture_output=True, timeout=30)
        calls = (root / "calls").read_text()
        assert TOKEN not in calls + result.stdout + result.stderr
        return result, calls
    return run


@pytest.mark.parametrize("gpu", [False, True])
@pytest.mark.parametrize("precache", [0, 1])
def test_local_build_images_and_secrets(run_setup, gpu, precache):
    local = "auto" if not gpu else "true"
    result, calls = run_setup(gpu=gpu, settings=f"PROTOKOLL_BUILD_LOCAL={local}\nPROTOKOLL_PULL_POLICY=missing\n"
                              f"PROTOKOLL_PRECACHE_MODELS={precache}\nHF_TOKEN={TOKEN}\n")
    assert result.returncode == 0, (result.stderr, result.stdout)
    builds = [line for line in calls.splitlines() if line.startswith("build ")]
    assert len(builds) == 2  # no re-download/converter build on intact assets
    assert all("id=custom_ca,src=" in line for line in builds)
    assert ("id=hf_token,env=HF_TOKEN" in builds[0]) == bool(precache)
    assert "hf_token" not in builds[1]
    assert (GPU if gpu else CPU) in builds[0] and LOCAL in builds[1]
    assert f"PRECACHE_MODELS={precache}" in builds[0]
    assert "--pull missing" in calls and ("docker-compose.gpu.yml" in calls) == gpu
    assert calls.index("build updater") < calls.index(" down ")
    assert "/api/llm/diagnostics" in calls and "BROWSER" in result.stdout


@pytest.mark.parametrize("setting", ["PROTOKOLL_BUILD_LOCAL=false", "PROTOKOLL_IMAGE_TAG=v1",
                                     "FRONTEND_IMAGE=custom", "PROTOKOLL_PULL_POLICY=always",
                                     "PROTOKOLL_PULL_POLICY=never", "PROTOKOLL_PRECACHE_MODELS=1"])
def test_unsupported_options_and_missing_token_abort_early(run_setup, setting):
    result, calls = run_setup(settings=setting)
    assert result.returncode != 0
    assert "build " not in calls and " down " not in calls


@pytest.mark.parametrize("scenario", ["missing", "outdated", "empty", "crlf"])
def test_gemma_check_precedes_shutdown(run_setup, scenario):
    result, calls = run_setup(scenario=scenario)
    assert result.returncode != 0 and "Modellsatz" in result.stdout
    assert " down " not in calls and "build " not in calls


def test_cold_converter_uses_build_settings_and_rechecks_files(run_setup):
    result, calls = run_setup(scenario="cold", settings="PROTOKOLL_BUILD_NO_CACHE=true\n")
    # The converter double returns success but does not restore the missing file.
    assert result.returncode != 0 and "nach Vorbereitung fehlgeschlagen" in result.stdout
    builds = [line for line in calls.splitlines() if line.startswith("build ")]
    assert len(builds) == 1 and "Dockerfile.gemma-converter" in builds[0]
    assert "--no-cache" in builds[0] and "id=custom_ca,src=" in builds[0]
    assert " down " not in calls


@pytest.mark.parametrize(("action", "failure"), [
    ("start", "web"), ("build", "api"), ("build", "up"), ("restart", "restart"),
    ("cleanup", "down"), ("build", "config"), ("build", "updater"),
])
def test_setup_exit_status(run_setup, action, failure):
    result, calls = run_setup(action, failure)
    assert result.returncode != 0
    for marker in ["Installation erfolgreich", "BROWSER", "Aufraeumen abgeschlossen", "Anwendung neu gestartet"]:
        assert marker not in result.stdout
    if failure in ("web", "api", "config"):
        assert " down -v" not in calls and "volume rm" not in calls
    if failure == "down":
        assert "backend_state" in result.stdout
    if failure == "updater":
        assert " down " not in calls


def test_refresh_is_limited_to_resolved_project_caches(run_setup):
    result, calls = run_setup(scenario="refresh", gpu=True)
    assert result.returncode == 0, result.stdout
    assert [line for line in calls.splitlines() if line.startswith("volume rm ")] == [
        "volume rm probe_backend_hf_cache", "volume rm probe_backend_torch_cache"]


def test_updater_is_rebuilt_only_on_local_build(run_setup):
    result, calls = run_setup(action="start", settings="PROTOKOLL_BUILD_NO_CACHE=true\n")
    assert result.returncode == 0
    assert "compose start" in calls and "build " not in calls
    result, calls = run_setup(action="build", settings="PROTOKOLL_BUILD_NO_CACHE=true\n")
    assert result.returncode == 0
    assert calls.count("build --no-cache updater") == 1
