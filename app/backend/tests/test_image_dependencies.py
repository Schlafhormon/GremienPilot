"""Regression checks for the build instructions and the installed inventory."""

import os
from pathlib import Path
import re
import subprocess
from types import SimpleNamespace

import pytest

import image_dependencies as images


FILES = {'cpu': 'Dockerfile', 'gpu': 'Dockerfile.gpu', 'blackwell': 'Dockerfile.gpu-blackwell'}
SHELL = Path('C:/Program Files/Git/bin/bash.exe' if os.name == 'nt' else '/bin/sh')


@pytest.mark.parametrize('target', FILES)
def test_image_rejects_inventory_drift(monkeypatch, target, capsys):
    overlay = images.OVERLAY.read_text(encoding='utf-8')
    cuda = [f'{name}==1.0' for name in re.findall(r'^(nvidia-[\w-]+)==', overlay, re.M)]
    locked = '\n'.join(['torch==2.7.1', 'torchaudio==2.7.1', 'transformers==4.57.6', *cuda]) + '\n'

    def run_export(args, **kwargs):
        assert args[:3] == ['uv', 'export', '--locked']
        return locked

    monkeypatch.setattr(images.subprocess, 'check_output', run_export)
    monkeypatch.setattr(images, 'sys', SimpleNamespace(platform='linux', version_info=(3, 11)))
    monkeypatch.setattr(images.platform, 'machine', lambda: 'x86_64')
    pins = images.inventory(images.export(target), 'x86_64')
    assert pins['torch'] == ('2.7.1+cu128' if target == 'blackwell' else '2.7.1')
    assert images.audit_inventory(pins)['torch'] == '2.7.1'
    installed = pins.copy()
    monkeypatch.setattr(images.metadata, 'distributions', lambda: [
        SimpleNamespace(name=name, version=version) for name, version in installed.items()])
    images.main(['verify', target])
    assert f"torch=={pins['torch']}" in capsys.readouterr().out.splitlines()
    installed['torch'] = '2.7.1' if target == 'blackwell' else '2.7.0'
    with pytest.raises(ValueError, match='differs from lock: torch'):
        images.main(['verify', target])


def test_inventory_checks_architecture_and_rejects_missing_or_extra_packages():
    pins = "one==1.0\nother==2.0 ; platform_machine == 'x86_64' and python_version == '3.11'\n"
    arm = images.inventory(pins, 'aarch64')
    x86 = images.inventory(pins, 'x86_64')
    assert arm == {'one': '1.0'} and x86 == {**arm, 'other': '2.0'}
    for expected, installed in [(arm, x86), (x86, arm)]:
        with pytest.raises(ValueError, match='other'):
            images.check_inventory(expected, installed)
    with pytest.raises(ValueError, match='exact version'):
        images.inventory('one>=1', 'x86_64')


def test_changed_cuda_and_audit_versions_require_review(monkeypatch):
    monkeypatch.setattr(images.subprocess, 'check_output', lambda *a, **k: 'torch==2.7.1\n')
    with pytest.raises(ValueError, match='overlay'):
        images.export('blackwell')
    with pytest.raises(ValueError, match='exceptions'):
        images.audit_inventory({'torch': '2.7.1', 'transformers': '5.0.0'})


@pytest.mark.parametrize('target', FILES)
def test_build_installs_and_verifies_locked_export(target):
    dockerfile = (images.ROOT / FILES[target]).read_text(encoding='utf-8')
    if target == 'cpu':
        assert 'FROM python:3.11-slim' in dockerfile
    else:
        assert 'uv python install --no-bin cpython-3.11.18-linux-x86_64-gnu' in dockerfile
        assert 'uv venv --managed-python --python 3.11.18 /opt/backend' in dockerfile
        assert '/opt/backend/lib/python3.11/site-packages/nvidia/cudnn/lib' in dockerfile
    assert 'COPY pyproject.toml uv.lock requirements-cu128.txt image_dependencies.py ./' in dockerfile
    assert f'python image_dependencies.py export {target} > /tmp/requirements.txt' in dockerfile
    assert 'uv pip sync --python /opt/backend/bin/python --require-hashes --strict' in dockerfile
    assert ('--torch-backend cu128' in dockerfile) == (target == 'blackwell')
    assert 'uv pip check --python /opt/backend/bin/python' in dockerfile
    assert f'python image_dependencies.py verify {target} > /app/image-inventory.txt' in dockerfile


@pytest.mark.skipif(not SHELL.exists(), reason='Requires a POSIX shell')
@pytest.mark.parametrize('target', FILES)
def test_preload_checks_the_secret_before_installing_packages(target, tmp_path):
    dockerfile = (images.ROOT / FILES[target]).read_text(encoding='utf-8')
    prefix = 'RUN --mount=type=secret,id=hf_token,required=false \\\n'
    assert dockerfile.index(prefix) < dockerfile.index('RUN apt-get')
    script = dockerfile.split(prefix, 1)[1].split('\n\n', 1)[0].replace('/run/secrets/hf_token', 'token')
    for mode, value, success in [('0', None, True), ('1', None, False), ('1', '', False),
                                 ('1', ' \n\t', False), ('1', 'test-secret', True)]:
        if value is not None:
            (tmp_path / 'token').write_text(value, encoding='utf-8')
        result = subprocess.run([SHELL, '-c', script], env={**os.environ, 'PRECACHE_MODELS': mode},
                                cwd=tmp_path, text=True, capture_output=True)
        assert (result.returncode == 0) == success, result.stderr
        assert 'test-secret' not in result.stdout + result.stderr
        if not success:
            assert 'hf_token' in result.stderr
