from pathlib import Path
import shutil

import pytest

from scripts.update_manifests import update


ROOT = Path(__file__).parents[2]
REPOSITORY = 'MixedOwner/Mixed_Project'
SHA = 'abcdef1' + '0' * 33
WEB = 'ghcr.io/mixedowner/mixed_project/frontend:sha-abcdef1'
GPU = 'ghcr.io/mixedowner/mixed_project/backend:sha-abcdef1-gpu'


@pytest.fixture
def manifests(tmp_path):
    files = {}
    for service in ('frontend', 'backend'):
        path = tmp_path / service / 'deployment.yaml'
        path.parent.mkdir()
        shutil.copy(ROOT / 'k8s' / service / 'deployment.yaml', path)
        files[service] = path
    return files


def test_published_references_match_the_rendered_container(manifests, tmp_path):
    for _ in range(2):
        update(tmp_path, REPOSITORY, SHA, 'other-tag\n' + WEB, GPU + '\nother-tag')
        for component, image in [('frontend', WEB), ('backend', GPU)]:
            assert manifests[component].read_text(encoding='utf-8').count('image: ' + image + '\n') == 1
        assert 'image: busybox:1.36' in manifests['backend'].read_text(encoding='utf-8')


@pytest.mark.parametrize('bad', ['sha', 'gpu', 'case', 'duplicate', 'missing', 'ambiguous', 'invalid'])
def test_mismatched_metadata_or_manifest_never_updates_either_file(bad, manifests, tmp_path):
    path = manifests['backend']
    if bad == 'missing':
        path.write_text('image: unrelated')
    if bad == 'ambiguous':
        path.write_bytes(path.read_bytes() * 2)
    old = {name: path.read_bytes() for name, path in manifests.items()}
    gpu = {'sha': GPU.replace('abcdef1', '1234567'), 'gpu': GPU.removesuffix('-gpu'),
           'case': GPU.upper(), 'duplicate': GPU + '\n' + GPU}.get(bad, GPU)
    repo = 'wrong/repo/extra' if bad == 'invalid' else REPOSITORY
    with pytest.raises(ValueError):
        update(tmp_path, repo, SHA, WEB, gpu)
    assert old == {name: path.read_bytes() for name, path in manifests.items()}
