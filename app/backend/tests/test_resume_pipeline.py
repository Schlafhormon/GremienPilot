import copy
import json
import time

import pytest
import durable_jobs as jobs
import persistence
import resume_pipeline


@pytest.fixture
def interrupted(monkeypatch):
    monkeypatch.setenv('LLM_PROVIDER', 'ollama')
    monkeypatch.setenv('LLM_SLOW_REASONING_EFFORT', 'none')
    monkeypatch.setenv('LLM_THINKING_TOKENS', '0')
    session = persistence.save_session('original', {'tops': [], 'transcript': []})
    with persistence.connect() as db:
        db.execute("""INSERT INTO pipeline_jobs
            (pipeline_job_id,session_id,status,stage,progress,created_at,updated_at,result_refs_json)
            VALUES ('job','original','processing','agenda_detect',72,?,?, '{}')""", (time.time(), time.time()))
    payload = dict(legacy_snapshot=persistence.load_pipeline_job('job'), session_snapshot=session,
                   session_revision=session['revision'])
    job = jobs.submit('pipeline', payload, 'job')
    with persistence.connect() as db:
        for key, value in [('pipeline:transcript', [dict(line_id='line-0', speaker='S', text='Original')]),
                           ('model-identities', {'model': {'digest': 'same'}}),
                           ('pdf:v2:hash:merged', {'items': []})]:
            db.execute('INSERT INTO durable_steps VALUES (?,?,?,?)', ('job', key, json.dumps(value), time.time()))
    return job


def test_resume_keeps_steps_and_records_previous_config(interrupted):
    before = jobs.load('job')['payload']['versions']
    report = resume_pipeline.resume('job', apply=True)
    assert report['transcript_lines'] == 1
    assert jobs.load('job')['state'] == 'queued'
    with persistence.connect() as db:
        steps = dict(db.execute('SELECT step_key,value FROM durable_steps WHERE job_id=?', ('job',)))
    assert 'pdf:v2:hash:merged' in steps and 'pipeline:transcript' in steps
    history = json.loads(next(v for k, v in steps.items() if k.startswith('operator:compact-resume:')))
    assert history['previous_versions'] == before


def test_changed_session_requires_fork_and_remains_untouched(interrupted):
    edited = persistence.save_session('original', {'tops': ['Manuell bearbeitet']})
    with pytest.raises(ValueError, match='Session changed'):
        resume_pipeline.resume('job', apply=True)
    report = resume_pipeline.resume('job', apply=True, fork_session=True)
    assert report['session_id'] != 'original'
    assert persistence.load_session('original') == edited
    fork = persistence.load_session(report['session_id'])
    assert fork['transcript'][0]['text'] == 'Original'
    assert jobs.load('job')['payload']['session_revision'] == fork['revision']


@pytest.mark.parametrize('section,key', [('model', 'model'), ('code', 'extract_tops.py'), ('policy', 'PDF_RENDER_DPI')])
def test_migration_rejects_unrelated_changes(interrupted, section, key):
    old = interrupted['payload']['versions']
    new = copy.deepcopy(old)
    new[section][key] = 'changed'
    with pytest.raises(ValueError, match='Unsupported changes'):
        resume_pipeline.validate_versions(old, new)


def test_cannot_reuse_already_published_agenda(interrupted):
    with persistence.connect() as db:
        db.execute('INSERT INTO durable_steps VALUES (?,?,?,?)', ('job', 'pipeline:agenda', '[]', time.time()))
    with pytest.raises(ValueError, match='Unsupported completed step'):
        resume_pipeline.resume('job', apply=True)


def test_dry_run_never_mutates(interrupted):
    before = jobs.load('job')
    resume_pipeline.resume('job')
    assert jobs.load('job') == before


def test_pdf_contract_migration_requires_unchanged_model_and_transcription(interrupted):
    old = interrupted['payload']['versions']
    changed = copy.deepcopy(old)
    changed['code']['extract_tops.py'] = 'new contract'
    assert 'extract_tops.py' in resume_pipeline.validate_versions(old, changed, pdf_contract=True)['code']
    changed['model']['model'] = 'other model'
    with pytest.raises(ValueError, match='Unsupported changes'):
        resume_pipeline.validate_versions(old, changed, pdf_contract=True)

    changed = copy.deepcopy(old)
    changed['transcription']['policy']['WHISPER_MODEL'] = 'other whisper'
    with pytest.raises(ValueError, match='Unsupported version'):
        resume_pipeline.validate_versions(old, changed, pdf_contract=True)


def test_pdf_migration_binds_audio_preserves_edits_and_keeps_old_audits_as_history(interrupted, tmp_path, monkeypatch):
    import llm_transport
    audio = tmp_path / 'synthetic.wav'
    audio.write_bytes(b'synthetic audio')
    transcription = [dict(speaker='S', text='Original', start=0, end=1)]
    persistence.save_job('audio-job', dict(status='completed', transcript=transcription, file_path=str(audio)))
    # Use exactly the committed transcription representation, plus its stable ID.
    transcript = [dict(line_id='line-0', **r) for r in persistence.load_job('audio-job')['transcript']]
    with persistence.connect() as db:
        db.execute("UPDATE pipeline_jobs SET transcription_job_id='audio-job',result_refs_json=? WHERE pipeline_job_id='job'",
                   (json.dumps({'audio_path': str(audio)}),))
        db.execute("UPDATE durable_steps SET value=? WHERE step_key='pipeline:transcript'", (json.dumps(transcript),))
        db.execute("INSERT INTO durable_steps VALUES ('job','pdf:v2:hash:review:0:1',?,?)",
                   (json.dumps({'complete': True}), time.time()))
    edited = persistence.save_session('original', {'tops': ['Manual edit']})
    monkeypatch.setattr(llm_transport, 'model_fingerprint', lambda _: {'digest': 'different'})
    with pytest.raises(ValueError, match='digest changed'):
        resume_pipeline.resume('job', pdf_contract=True, fork_session=True)
    monkeypatch.setattr(llm_transport, 'model_fingerprint', lambda _: {'digest': 'same'})
    report = resume_pipeline.resume('job', apply=True, pdf_contract=True, fork_session=True)
    assert persistence.load_session('original') == edited
    assert persistence.load_session(report['session_id'])['transcript'] == transcript
    archived = persistence.load_latest_pipeline_job_for_session('original')
    assert archived['status'] == 'failed' and archived['stage'] == 'agenda_detect'
    assert jobs.load(archived['pipeline_job_id']) is None
    assert jobs.load('job')['documents'][0]['sha256'] == jobs.document(audio)['sha256']
    with persistence.connect() as db:
        assert db.execute("SELECT value FROM durable_steps WHERE step_key='pdf:v2:hash:review:0:1'").fetchone()
        assert db.execute("SELECT 1 FROM durable_steps WHERE step_key LIKE 'pdf:page-evidence-v3:%'").fetchone() is None
        history = json.loads(db.execute("SELECT value FROM durable_steps WHERE step_key LIKE 'operator:pdf-contract-resume:%'").fetchone()[0])
        assert history['checkpoint_hashes']['pipeline:transcript']
        assert 'historical input hash unavailable' in history['audio_binding']


@pytest.fixture
def failed_graded_job(tmp_path, monkeypatch, fake_openai_module):
    monkeypatch.setenv('LLM_IMAGE_TOKENS','1024')
    import uuid
    import llm_transport
    import extract_tops
    from pdf_fixtures import pdf_bytes, agenda, audit
    from test_durable_jobs import claimed
    job_id = str(uuid.uuid4())
    pdf_path = tmp_path/'source.pdf'
    pdf_path.write_bytes(pdf_bytes())
    audio = tmp_path/'source.wav'
    audio.write_bytes(b'synthetic')
    lines = [dict(speaker='A',text='Synthetic source.',start=0,end=1)]
    persistence.save_job('audio',dict(status='completed',transcript=lines))
    lines = [dict(line_id='original',**r) for r in persistence.load_job('audio')['transcript']]
    session = persistence.save_session('old',dict(transcript=lines))
    pipeline = persistence.save_pipeline_job(job_id,dict(session_id='old',transcription_job_id='audio',
        status='failed',stage='ready_for_review',progress=100,result_refs=dict(audio_path=str(audio),pdf_path=str(pdf_path))))
    job = jobs.submit('pipeline',dict(legacy_snapshot=pipeline,session_snapshot=session,session_revision=session['revision']),
                      job_id,documents=[jobs.document(audio),jobs.document(pdf_path)])
    identity = {'model':'qwen3:8b','digest':'test-revision','provider':'openai'}
    monkeypatch.setattr(llm_transport,'model_fingerprint',lambda config: identity)
    fake_openai_module.responses = [json.dumps(v) for v in [agenda(),agenda(),audit(),audit(0)]]
    monkeypatch.setenv('LLM_IMAGE_TOKENS','1024')
    with claimed(job):
        jobs.checkpoint('model-identities',lambda:{'qwen3:8b':identity})
        jobs.checkpoint('pipeline:transcript',lambda:lines)
        jobs.checkpoint('pipeline:agenda-transcript:v1',lambda:lines)
        extract_tops.extract_agenda_data_from_pdf(pdf_path)
        jobs.checkpoint('pipeline:agenda',lambda:{'old_invalid':True})
        jobs.checkpoint('pipeline:summaries',lambda:{'empty':True})
        jobs.checkpoint('pipeline:published',lambda:True)
    with persistence.connect() as db:
        db.execute("UPDATE durable_jobs SET state='failed',owner=NULL,lease_until=NULL WHERE job_id=?",(job_id,))
    return job_id


def test_source_resume_forks_without_losing_history_or_repeating_audio(failed_graded_job):
    job_id=failed_graded_job
    old_job=jobs.load(job_id)
    edited=persistence.save_session('old',dict(tops=['Human edit']))
    dry=resume_pipeline.resume_sources(job_id)
    assert dry['transcript_lines']==1 and not jobs.load(dry['job_id'])
    report=resume_pipeline.resume_sources(job_id,apply=True)
    child=jobs.load(report['job_id'])
    assert persistence.load_session('old')==edited and jobs.load(job_id)==old_job
    assert child['state']=='queued' and child['payload']['session_revision']==persistence.load_session(report['session_id'])['revision']
    assert resume_pipeline.resume_sources(job_id,apply=True)['already_created']
    with persistence.connect() as db:
        keys={r[0] for r in db.execute('SELECT step_key FROM durable_steps WHERE job_id=?',(child['job_id'],))}
        assert {'pipeline:transcript','pipeline:agenda-transcript:v1','pipeline:pdf:page-evidence-v3'}<=keys
        assert not {'pipeline:agenda','pipeline:summaries','pipeline:published'} & keys
        assert db.execute("select value from durable_steps where job_id=? and step_key='pipeline:published'",(job_id,)).fetchone()


@pytest.mark.parametrize('defect',['integrity','source','version','model'])
def test_source_resume_refuses_broken_bindings(failed_graded_job,defect,monkeypatch):
    import llm_transport
    job_id=failed_graded_job
    if defect=='source':
        from pathlib import Path
        Path(jobs.load(job_id)['documents'][0]['path']).write_bytes(b'changed')
    elif defect=='model':
        monkeypatch.setattr(llm_transport,'model_fingerprint',lambda config:{'digest':'different'})
    else:
        with persistence.connect() as db:
            if defect=='integrity':
                db.execute("UPDATE durable_steps SET value='[]' WHERE job_id=? and step_key='pipeline:transcript'",(job_id,))
            else:
                payload=jobs.load(job_id)['payload']
                payload['versions']['policy']['PDF_RENDER_DPI']='changed'
                db.execute('UPDATE durable_jobs SET payload=? WHERE job_id=?',(json.dumps(payload),job_id))
    with pytest.raises(ValueError):
        resume_pipeline.resume_sources(job_id,apply=True)


def test_source_resume_accepts_only_identical_retained_audio_copy(failed_graded_job,tmp_path):
    from pathlib import Path
    job_id=failed_graded_job
    pipeline=persistence.load_pipeline_job(job_id)
    original=Path(pipeline['result_refs']['audio_path'])
    retained=tmp_path/'retained.wav'
    retained.write_bytes(b'different')
    pipeline['result_refs']['audio_path']=str(retained)
    persistence.save_pipeline_job(job_id,pipeline)
    with pytest.raises(ValueError,match='input hash binding'):
        resume_pipeline.resume_sources(job_id)
    retained.write_bytes(original.read_bytes())
    report=resume_pipeline.resume_sources(job_id,apply=True)
    child=jobs.load(report['job_id'])
    assert {d['path'] for d in child['documents']} >= {str(original),str(retained)}


@pytest.fixture
def reconstruction_job(failed_graded_job):
    job_id = failed_graded_job
    job = jobs.load(job_id)
    job['payload']['versions']['code'].update({
        'agenda_llm.py': '0d203fb0373bb825d46993b0bddd3353edc48fcdb7a52e5c381a83dbec109d93',
        'llm_transport.py': '76d906f5e47d6838ceaf0c94c489662f4c4924e526f83aafee626c13b9418195'})
    with persistence.connect() as db:
        db.execute('UPDATE durable_jobs SET payload=? WHERE job_id=?', (json.dumps(job['payload']), job_id))
        db.execute("UPDATE pipeline_jobs SET stage='agenda_detect' WHERE pipeline_job_id=?", (job_id,))
        # Remove only synthetic downstream certificates supplied by the older migration fixture.
        for key in ('pipeline:agenda', 'pipeline:summaries', 'pipeline:published'):
            db.execute('DELETE FROM durable_steps WHERE job_id=? AND step_key=?', (job_id, key))
            db.execute('DELETE FROM durable_step_integrity WHERE job_id=? AND step_key=?', (job_id, key))
        for key, phase in [('agenda:context', 'independent:context'), ('agenda:old', 'primary:reconstruct')]:
            value = json.dumps({'narrative': 'Synthetic draft', 'evidence': []})
            db.execute('INSERT INTO durable_steps VALUES (?,?,?,?)', (job_id, key, value, time.time()))
            db.execute('INSERT INTO durable_step_integrity VALUES (?,?,?)', (job_id, key, jobs.hash_value(value)))
            attempt = json.dumps({'phase': phase, 'attempt': 0, 'raw': '{}'})
            db.execute('INSERT INTO durable_artifacts VALUES (?,?,?,?,?,?,?)',
                       (key, job_id, key, 'model_attempt', attempt, jobs.hash_value(attempt), time.time()))
    return job_id


def test_bounded_reconstruction_fork_retains_only_unchanged_calls_and_edits(reconstruction_job):
    edited = persistence.save_session('old', {'tops': ['Human edit']})
    report = resume_pipeline.resume_sources(reconstruction_job, reconstruction=True, apply=True)
    assert report['reused_agenda_calls'] == 1
    assert persistence.load_session('old') == edited
    assert report['parent_session_revision'] == edited['revision']
    with persistence.connect() as db:
        keys = {r[0] for r in db.execute('SELECT step_key FROM durable_steps WHERE job_id=?', (report['job_id'],))}
    assert 'agenda:context' in keys and 'agenda:old' not in keys
    assert 'pipeline:transcript' in keys and 'pipeline:published' not in keys
    assert jobs.load(report['job_id'])['payload']['versions'] == jobs.version_snapshot(jobs.load(report['job_id'])['payload'])
    assert resume_pipeline.resume_sources(reconstruction_job, reconstruction=True, apply=True)['already_created']


@pytest.mark.parametrize('defect', ['integrity', 'baseline', 'other_code', 'policy'])
def test_bounded_resume_rejects_incompatible_or_corrupt_checkpoints(reconstruction_job, defect):
    job = jobs.load(reconstruction_job)
    with persistence.connect() as db:
        if defect == 'integrity':
            db.execute("UPDATE durable_steps SET value='{}' WHERE job_id=? AND step_key='agenda:context'", (reconstruction_job,))
        else:
            section, key = ('policy', 'AGENDA_OUTPUT_TOKENS') if defect == 'policy' else (
                'code', 'agenda_llm.py' if defect == 'baseline' else 'source_contract.py')
            job['payload']['versions'][section][key] = 'changed'
            db.execute('UPDATE durable_jobs SET payload=? WHERE job_id=?', (json.dumps(job['payload']), reconstruction_job))
    with pytest.raises(ValueError):
        resume_pipeline.resume_sources(reconstruction_job, reconstruction=True, apply=True)


@pytest.mark.parametrize("operation", ["resume", "sources", "documents"])
def test_operator_preview_preserves_old_schema_even_on_failure(interrupted, operation):
    with persistence.connect() as db:
        db.execute("ALTER TABLE transcription_jobs ADD COLUMN telemetry_json TEXT")
        db.execute("INSERT INTO transcription_jobs(job_id,status,progress,message,created_at,updated_at,telemetry_json) VALUES ('rec', 'completed',100,'ok',1,1,'keep')")
        journal = db.execute("PRAGMA journal_mode").fetchone()[0]
    if operation == "documents":
        with jobs.ProcessLock(), persistence.maintenance_database(apply=False):
            assert jobs.cleanup_documents() == []
    else:
        func = resume_pipeline.resume if operation == "resume" else resume_pipeline.resume_sources
        with pytest.raises(ValueError):
            func("missing")
        if operation == "resume":
            assert func("job")["applied"] is False
    with persistence.connect() as db:
        assert db.execute("SELECT telemetry_json FROM transcription_jobs").fetchone()[0] == "keep"
        assert db.execute("PRAGMA journal_mode").fetchone()[0] == journal
    import sqlite3
    with jobs.ProcessLock(), persistence.maintenance_database(apply=True) as backup:
        with sqlite3.connect(backup) as original:
            assert original.execute("SELECT telemetry_json FROM transcription_jobs").fetchone()[0] == "keep"
