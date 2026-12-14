import importlib.util
import json
from pathlib import Path
import sqlite3
import sys
from types import SimpleNamespace

import pytest


spec = importlib.util.spec_from_file_location('monitor_pipeline', Path(__file__).parents[1] / 'monitor_pipeline.py')
monitor = importlib.util.module_from_spec(spec)
spec.loader.exec_module(monitor)


def test_snapshot_contains_quality_counts_but_no_source_or_error_content(tmp_path):
    path = tmp_path / 'fixture.sqlite3'
    private = 'PRIVATE SYNTHETIC SENTINEL'
    with sqlite3.connect(path) as db:
        db.executescript('''
            CREATE TABLE durable_jobs(job_id,state,attempt,progress,heartbeat_at);
            CREATE TABLE durable_steps(job_id,step_key,value,completed_at);
            CREATE TABLE durable_metrics(job_id,phase,metrics);
            CREATE TABLE pipeline_jobs(pipeline_job_id,result_refs_json);
        ''')
        db.execute('INSERT INTO durable_jobs VALUES (?,?,?,?,?)', ('job', 'running', 1,
            json.dumps(dict(phase='summary_final_review', prompt=private, error=private)), 1))
        db.execute('INSERT INTO durable_steps VALUES (?,?,?,?)', ('job', 'pipeline:transcript', private, 1))
        refs = dict(pdf_extraction=dict(processing_complete=True, items=[dict(title=private)],
            tops=[private], review_questions=[dict(description=private)]), summary_progress=dict(
            summary_reviews={'0': dict(structured=dict(review_questions=[dict(question=private)]),
                                      llm_usage=dict(processing_complete=True), error=private)}))
        db.execute('INSERT INTO pipeline_jobs VALUES (?,?)', ('job', json.dumps(refs)))
    result = monitor.snapshot(path, 'job')
    assert private not in json.dumps(result)
    assert result['quality']['pdf_entries'] == 1
    assert result['quality']['summary_verified'] == 1
    assert result['quality']['summary_questions'] == 1
    assert result['quality']['summary_errors'] == 1
    assert result['transcript_completed_at'] == 1
    assert len(result['transcript_sha256']) == 64
    assert not result['published']
    with sqlite3.connect(path) as db:
        db.execute('DELETE FROM durable_steps')
    assert monitor.snapshot(path, 'job')['transcript_sha256'] is None


def test_live_snapshot_reads_sqlite_inside_container(monkeypatch):
    calls = []
    def run(args, **kwargs):
        calls.append((args, kwargs))
        return type('Result', (), dict(returncode=0, stdout='{"state":"running"}'))()
    monkeypatch.setattr(monitor.subprocess, 'run', run)
    assert monitor.live_snapshot('backend', 'job') == {'state': 'running'}
    assert calls[0][0] == ['docker', 'exec', '-i', 'backend', 'python', '-', 'job']
    assert 'os.environ["PERSISTENCE_DB_PATH"]' in calls[0][1]['input']


@pytest.mark.parametrize('state', ['completed', 'review_required', 'failed', 'cancelled', 'superseded'])
@pytest.mark.parametrize('initial', [[], ['outage'], ['running', 'queued', 'retry_wait']])
def test_stops_right_after_terminal_sample(monkeypatch, tmp_path, initial, state):
    monkeypatch.chdir(tmp_path)
    monkeypatch.setattr(sys, 'argv', ['monitor', 'job', '--container', 'other-backend-1'])
    sequence = iter([*initial, state])
    sleeps = []
    def snapshot(container, job):
        assert container == 'other-backend-1' and job == 'job'
        value = next(sequence)
        if value == 'outage':
            raise OSError('private-sentinel')
        return {'state': value}
    def command(args):
        if args[:2] == ['docker', 'inspect']:
            assert args[-1] == 'other-backend-1'
            return 'other'
        if args[:2] == ['docker', 'ps']:
            assert 'label=com.docker.compose.project=other' in args
            return '112233aabbcc\n112233aabbdd'
        if args[:2] == ['docker', 'stats']:
            if args[-2:] != ['112233aabbcc', '112233aabbdd']:
                return 'foreign-container'
            return '112233aabbcc 5% 1GiB'
        return 'unavailable'
    monkeypatch.setattr(monitor, 'command', command)
    monkeypatch.setattr(monitor, 'live_snapshot', snapshot)
    monkeypatch.setattr(monitor.time, 'sleep', sleeps.append)
    monkeypatch.setattr(monitor.time, 'monotonic', lambda: len(sleeps))
    monitor.main()
    raw = Path('data/measurements/job.jsonl').read_text(encoding='utf-8')
    assert 'foreign-container' not in raw and 'private-sentinel' not in raw
    data = [json.loads(row) for row in raw.splitlines()]
    assert len(data) == len(initial) + 1 and len(sleeps) == len(initial)
    assert data[-1]['state'] == state and data[-1]['containers'] == '112233aabbcc 5% 1GiB'


def test_unresolved_project_never_runs_unfiltered_docker_stats(monkeypatch):
    def command(args):
        assert args[:2] == ['docker', 'inspect']
        return 'unavailable'
    monkeypatch.setattr(monitor, 'command', command)
    assert monitor.project_stats('backend') == 'unavailable'


@pytest.mark.parametrize('provider,endpoint', [
    ('llama-cpp', 'http://llama:8080/props'), ('ollama', 'http://ollama:11434/api/ps')])
@pytest.mark.parametrize('offline', [False, True])
def test_provider_measurement_is_local_filtered_and_content_free(monkeypatch, provider, endpoint, offline):
    import httpx
    config = SimpleNamespace(provider=provider, model='wanted', api_key='private-key',
                             uses_ollama=provider == 'ollama', is_local_endpoint=True,
                             base_url=endpoint.rsplit('/api/' if provider == 'ollama' else '/props', 1)[0] + '/v1')
    monkeypatch.setitem(sys.modules, 'llm_config', SimpleNamespace(get_llm_config=lambda: config))
    calls = []
    def get(url, **kwargs):
        calls.append(url)
        if offline:
            raise httpx.TransportError('sensitive-error')
        return httpx.Response(200, request=httpx.Request('GET', url),
            json={'default_generation_settings': {'n_ctx': 16384, 'prompt': 'sensitive-content'},
                  'models': [{'name': 'foreign-model', 'context_length': 1024},
                             {'name': 'wanted', 'context_length': 16384, 'size_vram': 212}],
                  'is_sleeping': False})
    monkeypatch.setattr(httpx, 'get', get)
    result = monitor.provider_snapshot()
    assert calls == [endpoint] and result['provider'] == provider
    assert not any(term in json.dumps(result) for term in ('private-key', 'sensitive-', 'foreign-model'))
    assert result['status'] == ('unavailable' if offline else 'ok')
    if not offline:
        assert result['context_length'] == 16384
        if provider == 'ollama':
            assert result['size_vram'] == 212
