"""Exercise command-line adapters with isolated jobs and synthetic model replies."""
import json
import os
from pathlib import Path
import runpy
import sys
from types import SimpleNamespace

import pytest

from agenda_context import model_agenda
import agenda_detection as detection
from assignment_suggestions import AssignmentSegment, assignments_from_segments
import durable_jobs
import extract_tops
from llm_config import get_llm_config
from llm_transport import model_fingerprint
import persistence
import summarize
from pdf_fixtures import pdf_bytes, agenda, audit
from test_durable_jobs import claimed


SCRIPTS = Path(__file__).resolve().parents[3] / 'scripts'


@pytest.mark.parametrize('joint', ['line_results', 'overlapping_segments'])
def test_research_cli_keeps_joint_rows_once_for_each_top(monkeypatch, tmp_path, joint):
    entries = [dict(speaker='A', text=t) for t in ('Gemeinsam', 'Nur A', 'Übrig')]
    transcript = tmp_path / 'input.json'
    transcript.write_text(json.dumps(entries, ensure_ascii=False), encoding='utf-8')
    output = tmp_path / 'result.json'
    segments = [AssignmentSegment(0, 'A', 1, 1, 1.0, False, 'test', '')]
    llm = detection.AgendaLLMUsage(True, 'fixture', processing_complete=True, review_complete=True)
    if joint == 'line_results':
        llm.provenance = dict(identities=[dict(top_id='x', top_index=0), dict(top_id='y', top_index=1)])
        llm.line_results = [dict(index=0, top_ids=['x', 'y'], status='assigned')]
    else:
        segments += [AssignmentSegment(i, title, 0, 0, 1.0, False, 'test', '') for i, title in enumerate('AB')]
    result = detection.AgendaDetectionResult(['A', 'B'], assignments_from_segments(3, segments),
                                             segments, 0, 'test', llm)
    monkeypatch.setattr(detection, 'detect_agenda_from_transcript', lambda *a, **k: result)
    def generate(title, text, **kwargs):
        assert text.splitlines() == kwargs['source_lines']
        return summarize.StructuredSummary(discussion=kwargs['source_lines'])
    monkeypatch.setattr(summarize, 'summarize_segment', generate)
    script = SCRIPTS / 'research' / 'model_workflow.py'
    monkeypatch.setattr(sys, 'argv', [str(script), '--transcript', str(transcript), '--output', str(output)])
    runpy.run_path(str(script), run_name='__main__')
    artifact = json.loads(output.read_text(encoding='utf-8'))
    assert artifact['agenda']['assignments'] == [None, 0, None]
    assert artifact['summaries']['0']['discussion'] == ['A: Gemeinsam', 'A: Nur A']
    assert artifact['summaries']['1']['discussion'] == ['A: Gemeinsam']


@pytest.mark.parametrize('outcome', ['ok', 'incomplete', 'review'])
def test_research_pdf_adapter_through_archive_command(monkeypatch, tmp_path, fake_openai_module, outcome):
    transcript = tmp_path / 'input.json'
    transcript.write_text('[{"speaker":"A","text":"Beratung."}]', encoding='utf-8')
    pdf = tmp_path / 'invitation.pdf'
    pdf.write_bytes(pdf_bytes())
    output = tmp_path / 'out.json'
    if outcome == 'ok':
        monkeypatch.setenv('LLM_IMAGE_TOKENS', '1024')
        fake_openai_module.responses = [json.dumps(a) for a in [agenda(), agenda(), audit(), audit(0)]]
    else:
        extraction = extract_tops.PdfAgendaExtractionResult(
            tops=['A'], processing_complete=outcome != 'incomplete', review_required=outcome == 'review')
        monkeypatch.setattr(extract_tops, 'extract_agenda_data_from_pdf', lambda *a, **k: extraction)
    def segment(rows, tops, **kwargs):
        assert tops == ['Haushalt']
        segment = AssignmentSegment(0, tops[0], 0, 0, 1.0, False, 'test', '')
        usage = detection.AgendaLLMUsage(True, 'fixture', processing_complete=True, review_complete=True)
        return detection.AgendaDetectionResult(tops, [0], [segment], 0, 'test', usage)
    monkeypatch.setattr(detection, 'segment_known_agenda', segment)
    monkeypatch.setattr(summarize, 'summarize_segment', lambda *a, **k: summarize.StructuredSummary(discussion=['Ergebnis']))
    script = SCRIPTS / 'research' / 'archive' / 'segment_transcript.py'
    monkeypatch.setattr(sys, 'argv', [str(script), '--transcript', str(transcript), '--pdf', str(pdf), '--output', str(output)])
    if outcome == 'ok':
        runpy.run_path(str(script), run_name='__main__')
        assert json.loads(output.read_text(encoding='utf-8'))['summaries']['0']['discussion'] == ['Ergebnis']
    else:
        with pytest.raises(RuntimeError, match='PDF incomplete or requires review'):
            runpy.run_path(str(script), run_name='__main__')
        assert not output.exists()


@pytest.mark.parametrize('which', ['context', 'reconstruction'])
@pytest.mark.parametrize('case', ['compose', 'remote', 'changed', 'running'])
def test_local_validation_scripts_check_provider_and_state_before_inference(monkeypatch, tmp_path, which, case):
    monkeypatch.syspath_prepend(str(SCRIPTS))
    import validate_context_block
    import validate_reconstruction
    module, probe = ((validate_context_block, validate_context_block.probe) if which == 'context'
                     else (validate_reconstruction, validate_reconstruction.validate))
    # Only the script's platform gate is simulated. The database and advisory
    # lock are real temporary files on this platform.
    monkeypatch.setattr(module, 'os', SimpleNamespace(name='posix', environ=os.environ))
    monkeypatch.setenv('LLM_PROVIDER', 'llama-cpp')
    monkeypatch.setenv('LLM_MODEL', 'gemma-4-31b')
    monkeypatch.setenv('LLM_BASE_URL', 'http://remote.invalid/v1' if case == 'remote' else 'http://llama:8080/v1')
    config = get_llm_config()
    fingerprint = model_fingerprint(config)
    if case == 'changed':
        fingerprint['digest'] = 'another'
    identity = model_agenda(['TOP A'])
    persistence.save_session('s', {})
    persistence.save_pipeline_job('parent', dict(session_id='s', status='failed', stage='agenda_detect',
        result_refs={'agenda': {'llm': {'provenance': {'identities': identity}}}}))
    persistence.save_pipeline_job('job', dict(session_id='s', status='queued', stage='agenda_detect',
                                              result_refs={'options': {}}))
    job = durable_jobs.submit('pipeline', {}, 'job')
    with claimed(job):
        durable_jobs.checkpoint('model-identities', lambda: {config.model: fingerprint})
        durable_jobs.checkpoint('pipeline:agenda-transcript:v1', lambda: [dict(speaker='A', text='Beitrag')])
        durable_jobs.checkpoint('pipeline:pdf:page-evidence-v3',
                                lambda: dict(tops=['TOP A'], items=[dict(id='topic', kind='agenda')]))
        durable_jobs.checkpoint('operator:source-contract-resume',
            lambda: dict(source_contract='bounded-reconstruction-v1', parent_job_id='parent'))
    if case != 'running':
        with persistence.connect() as db:
            db.execute("UPDATE durable_jobs SET state='queued',owner=NULL,lease_until=NULL")

    class ProbeReached(Exception):
        pass
    def workflow(*args, **kwargs):
        raise ProbeReached()
    monkeypatch.setattr(module, 'Workflow', workflow)
    if case == 'compose':
        with pytest.raises(ProbeReached):
            probe('job', tmp_path / 'out')
    else:
        errors = {'remote': 'local model', 'changed': 'model identity', 'running': 'running|queued'}
        with pytest.raises((ValueError, RuntimeError), match='(?i)' + errors[case]):
            probe('job', tmp_path / 'out')
