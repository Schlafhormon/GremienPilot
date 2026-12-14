"""Server capabilities, private request settings and bounded model probes."""
import asyncio
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
import logging
import threading
from types import SimpleNamespace

from fastapi.testclient import TestClient
import httpx
import pytest

import gemma_summary
from llm_config import get_llm_config
import llm_transport as transport
import main
import summarize


@pytest.mark.parametrize('provider,model,override,available', [
    ('llama-cpp', 'gemma-4-31b', '', True),
    ('llama-cpp', 'gemma-4-31b', 'alias', False),
    ('openai-compatible', 'gemma-4-31b', '', False),
    ('ollama', 'other', '', False),
])
def test_capabilities_describe_effective_profile_without_contacting_models(
        monkeypatch, provider, model, override, available):
    monkeypatch.setenv('LLM_PROVIDER', provider)
    monkeypatch.setenv('LLM_MODEL', model)
    monkeypatch.setenv('LLM_API_KEY', 'private-key')
    monkeypatch.setattr(main, 'MAX_UPLOAD_BYTES', 128)
    monkeypatch.setattr(main, 'llm_diagnostics', lambda **kwargs: pytest.fail('must not probe server'))
    response = TestClient(main.app).get('/api/capabilities', params={'model': override})
    assert response.status_code == 200 and 'private-key' not in response.text
    data = response.json()
    assert data['gemma_prose'] is available
    assert data['gemma_system_prompt'] == (gemma_summary.PROMPT if available else None)
    assert (data['max_upload_bytes'], data['max_request_bytes']) == (128, 256 + 1024**2)


@pytest.mark.parametrize('failure', [False, True])
def test_completion_logs_neither_settings_nor_provider_content(monkeypatch, caplog, failure):
    marker = 'private-style-123'
    config = replace(get_llm_config(), api_key='private-key', custom_summary_prompt=marker)
    monkeypatch.setenv('LLM_AUDIT_DIR', '')
    async def stream(*args):
        if failure:
            raise transport.ProviderError(marker, 400)
        yield {'choices': [{'delta': {'content': marker}, 'finish_reason': 'stop'}],
               'system_fingerprint': marker, 'usage': {'untrusted': marker}}
    monkeypatch.setattr(transport, '_openai_stream', stream)
    def complete():
        return transport.complete(None, config, messages=[{'role': 'user', 'content': marker}], max_tokens=128)
    with caplog.at_level(logging.INFO):
        if failure:
            with pytest.raises(transport.ProviderError):
                complete()
        else:
            result = complete()
            assert result.llm_provenance['custom_summary_prompt'] == marker
            assert config.public_snapshot()['config_id'] in caplog.text
    assert marker not in caplog.text and 'private-key' not in caplog.text
    assert replace(config, custom_summary_prompt='other').public_snapshot()['config_id'] != config.public_snapshot()['config_id']


def test_model_list_probe_does_not_block_health_or_polling(monkeypatch, fake_openai_module):
    started, release = threading.Event(), threading.Event()
    original = main.llm_diagnostics
    def blocked(*args, **kwargs):
        started.set()
        release.wait(3)
        return original(*args, **kwargs)
    monkeypatch.setattr(main, 'llm_diagnostics', blocked)
    monkeypatch.setattr(main.app.state, 'models_loaded', True, raising=False)
    async def run():
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=main.app), base_url='http://test') as client:
            task = asyncio.create_task(client.get('/api/llm/diagnostics'))
            try:
                assert await asyncio.to_thread(started.wait, 2)
                assert (await client.get('/health')).status_code == 200
                assert (await client.get('/api/transcribe/missing')).status_code == 404
                assert not task.done()
            finally:
                release.set()
                assert (await task).status_code == 200
    asyncio.run(run())


def test_cancelled_model_probe_frees_worker_before_long_read_timeout(monkeypatch, fake_openai_module):
    started, release = threading.Event(), threading.Event()
    def blocked():
        started.set()
        release.wait(5)
        return [{'id': 'qwen3:8b'}]
    def check():
        if started.is_set():
            raise transport.LLMCancelledError()
    def slow():
        with transport.request_control(check):
            summarize.check_llm_availability(client=SimpleNamespace(models=SimpleNamespace(list=blocked)))
    monkeypatch.setenv('LLM_READ_TIMEOUT_SECONDS', '3600')
    with ThreadPoolExecutor(max_workers=1) as worker:
        try:
            probe = worker.submit(slow)
            assert started.wait(2)
            with pytest.raises(transport.LLMCancelledError):
                probe.result(timeout=2)
            assert worker.submit(summarize.check_llm_availability).result(timeout=2).ok
            assert fake_openai_module.instances[-1].kwargs['timeout'].read <= 5
        finally:
            release.set()


def test_revision_belongs_only_to_configured_provider_and_model(monkeypatch, tmp_path):
    gemma = '38bd64c852c4b460434cc7162fa9bdcf242faf86502581a754cb72956bb17f84'
    monkeypatch.setenv('LLM_PROVIDER', 'llama-cpp')
    monkeypatch.setenv('LLM_BASE_URL', 'http://llama:8080/v1')
    monkeypatch.setenv('LLM_MODEL', 'gemma-4-31b')
    monkeypatch.setenv('LLM_MODEL_REVISION', '')
    monkeypatch.setenv('LLM_LOCAL_GEMMA_REVISION', gemma)
    monkeypatch.setenv('LLM_CACHE_DIR', str(tmp_path))
    assert transport.model_fingerprint(get_llm_config())['digest'] == gemma
    assert not get_llm_config('alternate').model_revision
    monkeypatch.setenv('LLM_BASE_URL', 'https://models.example.test/v1')
    assert not get_llm_config().model_revision
    monkeypatch.setenv('LLM_PROVIDER', 'openai-compatible')
    monkeypatch.setenv('LLM_MODEL_REVISION', gemma)  # previous .env.example
    assert not get_llm_config().model_revision
    monkeypatch.setenv('LLM_MODEL', 'external')
    assert not get_llm_config().model_revision
    monkeypatch.setenv('LLM_MODEL_REVISION', 'external-v1')
    alias = get_llm_config('alternate')
    assert transport.model_fingerprint(alias)['digest'] is None
    assert transport.cache_key(alias, [], 'test') is None
    assert transport.model_fingerprint(get_llm_config('external'))['digest'] == 'external-v1'
    key = transport.cache_key(get_llm_config(), [], 'test')
    transport.cache_write(key, {'data': 'old'})
    assert transport.cache_read(key) == {'data': 'old'}
    monkeypatch.setenv('LLM_MODEL_REVISION', 'external-v2')
    assert transport.cache_read(transport.cache_key(get_llm_config(), [], 'test')) is None
