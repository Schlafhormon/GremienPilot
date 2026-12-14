"""Export, audit and check exactly the Python distributions shipped in each image."""
import argparse
from importlib import metadata
import json
from pathlib import Path
import platform
import re
import subprocess
import sys
import tempfile


ROOT = Path(__file__).resolve().parent
OVERLAY = ROOT / 'requirements-cu128.txt'
TARGETS = ('cpu', 'gpu', 'blackwell')


def export(target):
    """Keep package hashes from the lock. Only the Blackwell CUDA wheels differ."""
    args = ['uv', 'export', '--locked', '--no-python-downloads', '--no-dev',
            '--no-emit-project', '--no-header', '--no-annotate']
    if target == 'test':
        args += ['--extra', 'test']
        for package in ('torch', 'torchaudio', 'whisperx', 'huggingface-hub'):
            args += ['--prune', package]
    locked = subprocess.check_output(args, cwd=ROOT, text=True)
    if target != 'blackwell':
        return locked
    overlay = OVERLAY.read_text(encoding='utf-8')
    cuda = r'^(torch|torchaudio|nvidia-[\w-]+)=='
    names = re.findall(cuda, locked, re.M)
    if sorted(names) != sorted(re.findall(r'^([\w-]+)==', overlay, re.M)):
        raise ValueError('Refresh the Blackwell overlay for the locked CUDA packages')
    for package in ('torch', 'torchaudio'):
        version = re.search(rf'^{package}==(\S+)', locked, re.M)[1]
        if f'{package}=={version}+cu128 ' not in overlay:
            raise ValueError(f'Unmatched Blackwell version for {package}')
    common = [entry for entry in re.split(r'(?m)(?=^[\w-]+==)', locked) if not re.match(cuda, entry)]
    return ''.join(common) + overlay


def inventory(requirements, architecture):
    """Evaluate Linux markers for the image, independently of the CI runner."""
    from packaging.requirements import Requirement
    from packaging.utils import canonicalize_name
    environment = dict(sys_platform='linux', platform_system='Linux', os_name='posix',
                       platform_machine=architecture, implementation_name='cpython',
                       platform_python_implementation='CPython', python_version='3.11',
                       python_full_version='3.11.0')
    packages = {}
    for line in requirements.splitlines():
        if not line or line.startswith((' ', '#')):
            continue
        item = Requirement(line.removesuffix('\\').rstrip())
        if item.marker and not item.marker.evaluate(environment):
            continue
        pin, = item.specifier
        name = canonicalize_name(item.name)
        if pin.operator != '==' or '*' in pin.version or name in packages:
            raise ValueError(f'Expected one exact version for {name}')
        packages[name] = pin.version
    return packages


def check_inventory(expected, installed):
    differences = sorted(name for name in expected.keys() | installed.keys()
                         if expected.get(name) != installed.get(name))
    if differences:
        raise ValueError('Image inventory differs from lock: ' + ', '.join(differences))


def check_plan(target, architecture, requirements, expected):
    """Verify the cross-platform resolver plan before CI audits the same pins."""
    with tempfile.TemporaryDirectory() as tmp:
        pins = Path(tmp) / 'requirements.txt'
        pins.write_text(requirements, encoding='utf-8')
        args = ['uv', 'pip', 'sync', '--dry-run', '--output-format', 'json',
                '--target', str(Path(tmp) / 'packages'), '--python-version', '3.11',
                '--python-platform', architecture + '-manylinux_2_35',
                '--no-python-downloads', '--require-hashes', '--strict']
        if target == 'blackwell':
            args.extend(['--torch-backend', 'cu128'])
        changes = json.loads(subprocess.check_output([*args, str(pins)]))['changes']
    check_inventory(expected, {row['name']: row['version'] for row in changes if row['action'] == 'installed'})


def audit_inventory(packages):
    # PyPI advisories are indexed by the public PyTorch version. The build
    # still checks the exact CUDA suffix and the hashes of the vendor wheels.
    public = {key: version.removesuffix('+cu128') for key, version in packages.items()}
    if public.get('torch') != '2.7.1' or public.get('transformers') != '4.57.6':
        raise ValueError('Review the version-specific pip-audit exceptions before upgrading')
    return public


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=['export', 'verify', 'audit'])
    parser.add_argument('target', choices=[*TARGETS, 'test'])
    parser.add_argument('--arch', choices=['x86_64', 'aarch64'], default=platform.machine())
    args = parser.parse_args(argv)
    if args.action == 'export':
        sys.stdout.write(export(args.target))
        return
    if args.target == 'test' or (args.target != 'cpu' and args.arch != 'x86_64'):
        parser.error('Unsupported image target or architecture')
    requirements = export(args.target)
    packages = inventory(requirements, args.arch)
    if args.action == 'verify':
        from packaging.utils import canonicalize_name
        if sys.version_info[:2] != (3, 11) or sys.platform != 'linux' or platform.machine() != args.arch:
            raise ValueError('Unexpected Python version or platform for image')
        installed = {canonicalize_name(dist.name): dist.version for dist in metadata.distributions()}
        check_inventory(packages, installed)
    else:
        check_plan(args.target, args.arch, requirements, packages)
        packages = audit_inventory(packages)
    for name in sorted(packages):
        print(f'{name}=={packages[name]}')


if __name__ == '__main__':
    main()
