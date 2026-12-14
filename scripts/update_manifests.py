"""Use the exact commit tags emitted by both successful publication jobs."""
import os
from pathlib import Path
import re


def update(root, repository, sha, frontend_tags, backend_tags):
    repository = repository.lower()
    segment = r'[a-z0-9]+(?:(?:[._]|__|-+)[a-z0-9]+)*'
    if not re.fullmatch(segment + '/' + segment, repository) or not re.fullmatch('[a-f0-9]{40}', sha):
        raise ValueError('Invalid registry repository or commit')
    changes = {}
    for service, tags, suffix in (('frontend', frontend_tags, ''), ('backend', backend_tags, '-gpu')):
        expected = f'ghcr.io/{repository}/{service}:sha-{sha[:7]}{suffix}'
        if tags.splitlines().count(expected) != 1:
            raise ValueError(f'No unique published {service} image for this commit')
        path = root / service / 'deployment.yaml'
        source = path.read_text(encoding='utf-8')
        # Limit the replacement to the named container. Fail closed if its
        # structure changes, instead of guessing at a sidecar or init image.
        pattern = rf'(?m)^([ \t]*- name: {service}[ \t]*\n[ \t]+image:[ \t]+)\S+[ \t]*$'
        result, count = re.subn(pattern, lambda match: match[1] + expected, source)
        if count != 1 or result.count('image: ' + expected + '\n') != 1:
            raise ValueError(f'No unique {service} container image in deployment')
        changes[path] = result
    for path, result in changes.items():
        path.write_text(result, encoding='utf-8', newline='\n')


if __name__ == '__main__':
    update(Path('k8s'), os.environ['GITHUB_REPOSITORY'], os.environ['GITHUB_SHA'],
           os.environ['FRONTEND_TAGS'], os.environ['BACKEND_TAGS'])
