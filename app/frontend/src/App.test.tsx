import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { DEFAULT_SYSTEM_PROMPT } from './components/LLMSettingsPanel';
import {
  cancelPipeline,
  checkBackendHealth,
  extractAgendaDataFromPDF,
  getPipelineResult,
  getUpdateStatus,
  getServerCapabilities,
  openRetainedPipelineResult,
  getPipelineStatus,
  loadSession,
  listSessions,
  pollPipeline,
  startSummaryJob,
  pollSummaryJob,
  acceptExistingSummary,
  saveSession,
  SessionConflictError,
  SessionNotFoundError,
  listSpeakerObservations,
  confirmSpeakerObservation,
  exportProtocol,
  startPipeline,
} from './api';
import type { PipelineJob, PipelineResultResponse, SessionResponse, SummaryJob, TranscriptLine } from './types';
import { agendaSource } from './agendaProposals';

vi.mock('./api', async (importOriginal) => ({
  SessionConflictError: (await importOriginal<typeof import('./api')>()).SessionConflictError,
  SessionNotFoundError: (await importOriginal<typeof import('./api')>()).SessionNotFoundError,
  checkBackendHealth: vi.fn(),
  getServerCapabilities: vi.fn(async () => ({ gemma_prose: true, gemma_system_prompt: null,
    max_upload_bytes: 4096, max_request_bytes: 16384 })),
  loadSession: vi.fn(),
  listSessions: vi.fn(),
  saveSession: vi.fn(),
  startPipeline: vi.fn(),
  pollPipeline: vi.fn(),
  getPipelineStatus: vi.fn(),
  getPipelineResult: vi.fn(),
  getUpdateStatus: vi.fn(async () => ({
    enabled: false, auto_check: false, phase: 'idle', current: null, target: null,
    message: '', transcription_active: false, operation_id: null,
  })),
  openRetainedPipelineResult: vi.fn(),
  cancelPipeline: vi.fn(),
  startSummaryJob: vi.fn(),
  pollSummaryJob: vi.fn(),
  cancelSummaryJob: vi.fn(),
  acceptExistingSummary: vi.fn(),
  extractAgendaDataFromPDF: vi.fn(),
  exportProtocol: vi.fn(),
  listSpeakerProfiles: vi.fn(() => Promise.resolve([])),
  listSpeakerObservations: vi.fn(async () => []),
  listSpeakerMatchDiagnostics: vi.fn(async () => []),
  confirmSpeakerObservation: vi.fn(),
  deleteSpeakerProfileEmbeddings: vi.fn(),
  archiveSpeakerProfile: vi.fn(),
}));

const startedPipeline: PipelineJob = {
  pipeline_id: 'pipeline-1',
  session_id: 'session-1',
  transcription_job_id: 'job-1',
  status: 'pending',
  stage: 'upload',
  progress: 5,
  warnings: [],
};

const completedPipeline: PipelineJob = {
  ...startedPipeline,
  status: 'completed',
  stage: 'ready_for_review',
  progress: 100,
};

function pipelineResult(
  overrides: Partial<PipelineResultResponse['session']> = {},
  pipeline: PipelineJob = completedPipeline,
  warnings: string[] = [],
  agendaDetection: PipelineResultResponse['agenda_detection'] = null
): PipelineResultResponse {
  const result: PipelineResultResponse = {
    pipeline,
    session: {
      session_id: 'session-1',
      revision: 1,
      job_id: 'job-1',
      current_step: 3,
      tops: ['Haushalt'],
      top_ids: ['top-1'],
      transcript: [
        { line_id: 'legacy:0', speaker: 'SPEAKER_00', text: 'Der Haushalt wird beraten.', start: 0, end: 2 },
      ],
      assignments: [0],
      speaker_names: { SPEAKER_00: 'Alice' },
      summaries: { 0: 'Der Haushalt wurde serverseitig zusammengefasst.' },
      summary_reviews: {},
      summary_states: {
        0: {
          top_id: 'top-1',
          status: 'ready',
          source_snapshot: [
            { line_id: 'legacy:0', speaker: 'SPEAKER_00', text: 'Der Haushalt wird beraten.' },
          ],
        },
      },
      skipped_assignment: false,
      audio_url: '/api/audio/job-1',
      ...overrides,
    },
    job: {
      job_id: 'job-1',
      status: 'completed',
      progress: 100,
      message: 'Fertig',
      transcript: [
        { speaker: 'SPEAKER_00', text: 'Der Haushalt wird beraten.', start: 0, end: 2 },
      ],
      audio_url: '/api/audio/job-1',
    },
    speaker_observations: [],
    summary_reviews: overrides.summary_reviews ?? {},
    warnings,
    agenda_detection: agendaDetection,
  };
  if (!('agenda_proposals' in overrides)) {
    const session = result.session;
    const detection = {
      tops: session.tops, transcript: session.transcript ?? [],
      assignments: session.assignments, strategy: 'test', uncertain_count: 0,
      segments: [{
        top_index: 0, top_title: session.tops[0] ?? '', start_index: 0, end_index: 0,
        confidence: 0.9, uncertain: false, transition_type: 'explicit', reason: 'Aufruf',
      }],
      ...agendaDetection,
    };
    result.session.agenda_proposals = {
      version: 1, source: agendaSource(session.tops, session.top_ids ?? [], session.transcript ?? []),
      result: detection,
    };
    result.agenda_detection = detection;
  }
  return result;
}

async function uploadAndStart(user = userEvent.setup()) {
  const { container } = render(<App />);
  const input = container.querySelector<HTMLInputElement>('input[type="file"][accept="audio/*"]');
  await user.upload(input!, new File(['audio'], 'meeting.mp3', { type: 'audio/mpeg' }));
  await user.click(screen.getByRole('button', { name: /automatisch verarbeiten/i }));
  return { container };
}

it('shows update controls in settings and blocks the app when the server is already updating', async () => {
  const user = userEvent.setup();
  vi.mocked(checkBackendHealth).mockResolvedValueOnce(true);
  vi.mocked(getUpdateStatus).mockResolvedValueOnce({
    enabled: true, auto_check: false, phase: 'idle', current: 'v1', target: null,
    message: '', transcription_active: false, operation_id: null,
  }).mockResolvedValueOnce({
    enabled: true, auto_check: false, phase: 'updating', current: 'v1', target: 'v2',
    message: '', transcription_active: false, operation_id: 'started-by-another-client',
  });
  const view = render(<App />);
  await user.click(screen.getByRole('button', { name: 'Einstellungen' }));
  expect(await screen.findByRole('button', { name: 'Nach Updates suchen' })).toBeVisible();
  await act(async () => { window.dispatchEvent(new Event('online')); });
  expect(await screen.findByRole('dialog', { name: 'Update wird installiert' })).toBeVisible();
  view.unmount();
  sessionStorage.clear();
});

describe('App pipeline flow', () => {
  it('only shows the queue once the backend has accepted the upload', async () => {
    let finishPreparation!: () => void;
    let finishUpload!: () => void;
    vi.mocked(saveSession).mockImplementationOnce(() => new Promise(resolve => {
      finishPreparation = () => resolve(pipelineResult().session);
    }));
    vi.mocked(startPipeline).mockImplementationOnce(() => new Promise(resolve => {
      finishUpload = () => resolve(startedPipeline);
    }));
    vi.mocked(pollPipeline).mockImplementationOnce(() => new Promise(() => {}));

    await uploadAndStart();
    expect(await screen.findByRole('heading', { name: 'Sitzung wird vorbereitet' })).toBeVisible();
    expect(startPipeline).not.toHaveBeenCalled();
    await act(async () => { finishPreparation(); });
    expect(await screen.findByRole('heading', { name: 'Dateien werden hochgeladen' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Abbrechen' })).not.toBeInTheDocument();
    await act(async () => { finishUpload(); });
    expect(await screen.findByRole('heading', { name: 'Verarbeitung wartet' })).toBeVisible();
    expect(screen.getByText(/Die Dateien sind hochgeladen/)).toBeVisible();
    expect(screen.queryByText(/\d+\s*%/)).not.toBeInTheDocument();
  });

  it('keeps the confirmed cancellation visible and ignores a late poll result', async () => {
    const user = userEvent.setup();
    let finishPoll!: () => void;
    let finishCancel!: () => void;
    vi.mocked(pollPipeline).mockImplementationOnce(() => new Promise(resolve => {
      finishPoll = () => resolve(completedPipeline);
    }));
    vi.mocked(cancelPipeline).mockImplementationOnce(() => new Promise(resolve => {
      finishCancel = () => resolve({ ...startedPipeline, status: 'cancelled' });
    }));

    await uploadAndStart(user);
    await user.click(await screen.findByRole('button', { name: 'Abbrechen' }));
    expect(await screen.findByRole('heading', { name: 'Verarbeitung wird abgebrochen' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Abbrechen' })).toBeDisabled();
    await act(async () => { finishCancel(); });
    expect(await screen.findByRole('heading', { name: 'Verarbeitung abgebrochen' })).toBeVisible();
    await act(async () => { finishPoll(); });
    expect(getPipelineResult).not.toHaveBeenCalled();
    expect(localStorage.getItem('active-pipeline-id')).toBeNull();
    expect(screen.getByRole('button', { name: 'Zur Sitzung' })).toBeVisible();
  });

  it('offers a separate result after a revision conflict without applying it to the edited session', async () => {
    const user = userEvent.setup();
    const conflict = { ...completedPipeline, retained_result_available: true };
    const edited = pipelineResult({ tops: ['Manuell bearbeitet'], agenda_proposals: null }, conflict);
    vi.mocked(getPipelineResult).mockResolvedValue(edited);
    vi.mocked(pollPipeline).mockResolvedValue(conflict);
    vi.mocked(openRetainedPipelineResult).mockResolvedValue(pipelineResult({ session_id: 'result-copy' }).session);
    vi.mocked(loadSession).mockImplementation(async id => id === 'result-copy'
      ? pipelineResult({ session_id: 'result-copy' }).session : edited.session);
    await uploadAndStart(user);
    const open = await screen.findByRole('button', { name: 'Ergebnis als eigene Sitzung öffnen' });
    expect(screen.getByText(/Sitzung wurde während der Verarbeitung geändert/)).toBeInTheDocument();
    expect(openRetainedPipelineResult).not.toHaveBeenCalled();
    await user.click(open);
    await waitFor(() => expect(window.location.pathname).toBe('/sessions/result-copy'));
    expect(openRetainedPipelineResult).toHaveBeenCalledWith('pipeline-1');
  });

  it('keeps the separate result accessible when reopening the edited session', async () => {
    window.history.replaceState(null, '', '/sessions/session-1');
    vi.mocked(loadSession).mockResolvedValue(pipelineResult({
      latest_pipeline: { ...completedPipeline, retained_result_available: true },
    }).session);
    render(<App />);
    expect(await screen.findByRole('button', { name: 'Ergebnis als eigene Sitzung öffnen' })).toBeInTheDocument();
  });

  it('persists Fast, locks it during processing and opens the result for review', async () => {
    const user = userEvent.setup();
    let finish!: (job: PipelineJob) => void;
    vi.mocked(pollPipeline).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    vi.mocked(getPipelineResult).mockResolvedValue(pipelineResult({ processing_mode: 'fast', enforce_top_order: true }, completedPipeline,
      ['Fast – ohne automatische Inhaltsprüfung.']));
    const { container } = render(<App />);
    await user.click(screen.getByText('Verarbeitungseinstellungen'));
    expect(screen.getByRole('checkbox', { name: /Feste TOP-Reihenfolge erzwingen/ })).not.toBeChecked();
    await user.click(screen.getByRole('checkbox', { name: /Feste TOP-Reihenfolge erzwingen/ }));
    expect(screen.getByRole('switch', { name: 'Slow-Modus' })).toBeChecked();
    await user.click(screen.getByRole('switch', { name: 'Slow-Modus' }));
    expect(screen.getByRole('switch', { name: 'Slow-Modus' })).not.toBeChecked();
    await user.upload(container.querySelector<HTMLInputElement>('input[accept="audio/*"]')!,
      new File(['audio'], 'meeting.mp3', { type: 'audio/mpeg' }));
    await user.click(screen.getByRole('button', { name: /automatisch verarbeiten/i }));
    await waitFor(() => expect(startPipeline).toHaveBeenCalledWith(expect.any(File), expect.objectContaining({ processingMode: 'fast', enforceTopOrder: true })));
    expect(saveSession).toHaveBeenCalledWith(expect.objectContaining({ processing_mode: 'fast', enforce_top_order: true }));
    await user.click(screen.getByRole('button', { name: 'Einstellungen' }));
    expect(screen.getByRole('switch', { name: 'Slow-Modus' })).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: /Feste TOP-Reihenfolge erzwingen/ })).toBeDisabled();
    await act(async () => { finish(completedPipeline); });
    await screen.findByRole('heading', { name: 'Transkript prüfen' });
    expect(screen.getByRole('switch', { name: 'Slow-Modus' })).not.toBeChecked();
  });

  it('extracts the PDF again after switching its Fast result to Slow', async () => {
    const user = userEvent.setup();
    vi.mocked(extractAgendaDataFromPDF).mockResolvedValue({ tops: ['Haushalt'], metadata: {},
      processing_mode: 'fast', processing_complete: true, review_status: 'skipped', review_required: true,
      document: { job_id: 'fast-pdf', sha256: 'hash', page_count: 1 } });
    const { container } = render(<App />);
    await user.click(screen.getByText('Verarbeitungseinstellungen'));
    await user.click(screen.getByRole('switch', { name: 'Slow-Modus' }));
    await user.selectOptions(screen.getByLabelText('Tagesordnungserkennung'), 'immediate');
    await user.upload(container.querySelector<HTMLInputElement>('input[accept=".pdf,application/pdf"]')!,
      new File(['pdf'], 'invitation.pdf', { type: 'application/pdf' }));
    await waitFor(() => expect(screen.getByText(/1 TOP erfolgreich extrahiert/)).toBeInTheDocument());
    await user.click(screen.getByRole('switch', { name: 'Slow-Modus' }));
    await user.upload(container.querySelector<HTMLInputElement>('input[accept="audio/*"]')!,
      new File(['audio'], 'meeting.mp3', { type: 'audio/mpeg' }));
    await user.click(screen.getByRole('button', { name: /automatisch verarbeiten/i }));
    await waitFor(() => expect(startPipeline).toHaveBeenCalledWith(expect.any(File), expect.objectContaining({
      processingMode: 'slow', tops: [], autoDetectTopsFromPdf: true, pdfSourceJobId: undefined,
    })));
  });

  it('restores session settings without adopting them as new session defaults', async () => {
    const user = userEvent.setup();
    window.history.replaceState(null, '', '/sessions/session-1');
    vi.mocked(loadSession).mockResolvedValue(pipelineResult({ processing_mode: 'fast', enforce_top_order: true }).session);
    render(<App />);
    await screen.findByRole('heading', { name: 'Transkript prüfen' });
    await user.click(screen.getByRole('button', { name: 'Einstellungen' }));
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Slow-Modus' })).not.toBeChecked());
    expect(screen.getByRole('checkbox', { name: /Feste TOP-Reihenfolge erzwingen/ })).toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Einstellungen schließen' }));
    await user.click(screen.getByRole('button', { name: /neue sitzung/i }));
    await user.click(await screen.findByText('Verarbeitungseinstellungen'));
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Slow-Modus' })).toBeChecked());
    expect(screen.getByRole('checkbox', { name: /Feste TOP-Reihenfolge erzwingen/ })).not.toBeChecked();
  });

  it.each(['pdf', 'immediate', 'skip'])('remembers explicit processing settings for new sessions (%s)', async agenda => {
    const user = userEvent.setup();
    const view = render(<App />);
    await user.click(screen.getByText('Verarbeitungseinstellungen'));
    await user.click(screen.getByRole('switch', { name: 'Slow-Modus' }));
    await user.click(screen.getByRole('checkbox', { name: /Feste TOP-Reihenfolge/ }));
    await user.click(screen.getByRole('checkbox', { name: /Sprecher dauerhaft merken/ }));
    await user.selectOptions(screen.getByLabelText('Tagesordnungserkennung'), agenda);
    view.unmount();

    window.history.replaceState(null, '', '/sessions/session-1');
    vi.mocked(loadSession).mockResolvedValue(pipelineResult({
      processing_mode: 'slow', enforce_top_order: false, skipped_assignment: false,
    }).session);
    render(<App />);
    await screen.findByRole('heading', { name: 'Transkript prüfen' });
    await user.click(screen.getByRole('button', { name: 'Neue Sitzung' }));
    await user.click(await screen.findByText('Verarbeitungseinstellungen'));
    expect(screen.getByRole('switch', { name: 'Slow-Modus' })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: /Feste TOP-Reihenfolge/ })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: /Sprecher dauerhaft merken/ })).toBeChecked();
    expect(screen.getByLabelText('Tagesordnungserkennung')).toHaveValue(agenda);
  });

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState(null, '', '/');
    vi.mocked(checkBackendHealth).mockResolvedValue(true);
    vi.mocked(listSessions).mockResolvedValue({
      items: [],
      total: 0,
      limit: 20,
      offset: 0,
    });
    vi.mocked(saveSession).mockResolvedValue({
      session_id: 'session-1',
      revision: 1,
      tops: ['Haushalt'],
      transcript: [],
      assignments: [],
      speaker_names: {},
      summaries: {},
      skipped_assignment: false,
    });
    vi.mocked(startPipeline).mockResolvedValue(startedPipeline);
    vi.mocked(pollPipeline).mockImplementation(async (_pipelineId, onStatus) => {
      onStatus?.({
        ...startedPipeline,
        status: 'processing',
        stage: 'transcribe',
        progress: 25,
      });
      onStatus?.({
        ...startedPipeline,
        status: 'processing',
        stage: 'summarize',
        progress: 82,
      });
      return completedPipeline;
    });
    vi.mocked(getPipelineResult).mockResolvedValue(pipelineResult());
    vi.mocked(loadSession).mockResolvedValue(pipelineResult().session);
    vi.mocked(startSummaryJob).mockResolvedValue({
      summary_job_id: 'summary-job-1',
      session_id: 'session-1',
      status: 'pending',
      progress: 0,
      current_top: 0,
      total_tops: 1,
      top_ids: ['top-1'],
    });
    vi.mocked(pollSummaryJob).mockResolvedValue({
      summary_job_id: 'summary-job-1',
      session_id: 'session-1',
      status: 'completed',
      progress: 100,
      current_top: 1,
      total_tops: 1,
      top_ids: ['top-1'],
    });
    vi.mocked(acceptExistingSummary).mockResolvedValue(pipelineResult().session);
  });

  it('starts the end-to-end pipeline from the upload UI', async () => {
    await uploadAndStart();

    await waitFor(() => {
      expect(startPipeline).toHaveBeenCalledWith(
        expect.any(File),
        expect.objectContaining({
          sessionId: 'session-1',
          revision: 1,
          tops: [],
          pdfFile: null,
          model: expect.any(String),
          summarySystemPrompt: DEFAULT_SYSTEM_PROMPT,
        })
      );
    });
    const options = vi.mocked(startPipeline).mock.calls[0]![1]!;
    expect(options).not.toHaveProperty('systemPrompt');
    expect(options).not.toHaveProperty('agendaSystemPrompt');
    expect(options).not.toHaveProperty('pdfSystemPrompt');
  });

  it('restores custom preferences from localStorage for new pipelines', async () => {
    localStorage.setItem('llm-settings', JSON.stringify({ model: '', summaryStyle: 'gemma4-custom', customSummaryPrompt: 'LOCAL_STYLE' }));
    await uploadAndStart();
    await waitFor(() => expect(startPipeline).toHaveBeenCalled());
    expect(vi.mocked(startPipeline).mock.calls[0]![1]).toMatchObject({
      summaryStyle: 'gemma4-custom', customSummaryPrompt: 'LOCAL_STYLE',
    });
  });

  it.each(['immediate', 'retry'])('omits stale Gemma preferences for a structured provider (%s)', async mode => {
    if (mode === 'retry') vi.mocked(getServerCapabilities).mockRejectedValueOnce(new Error('Offline'));
    vi.mocked(getServerCapabilities).mockResolvedValueOnce({ gemma_prose: false, gemma_system_prompt: null,
      max_upload_bytes: 4096, max_request_bytes: 16384 });
    localStorage.setItem('llm-settings', JSON.stringify({ model: '', summaryStyle: 'gemma4-custom',
      customSummaryPrompt: 'Inaktive Vorgabe', systemPrompt: 'Fachvorgabe' }));
    await uploadAndStart();
    await waitFor(() => expect(startPipeline).toHaveBeenCalled());
    const options = vi.mocked(startPipeline).mock.calls[0]![1]!;
    expect(options.summarySystemPrompt).toBe('Fachvorgabe');
    expect(options).not.toHaveProperty('summaryStyle');
    expect(options).not.toHaveProperty('customSummaryPrompt');
    expect(vi.mocked(saveSession).mock.calls[0]![0].custom_summary_prompt).toBeUndefined();
  });

  it('keeps the session read-only when server capabilities arrive after the initial load', async () => {
    let finish!: () => void;
    vi.mocked(getServerCapabilities).mockImplementationOnce(() => new Promise(resolve => {
      finish = () => resolve({ gemma_prose: false, gemma_system_prompt: null,
        max_upload_bytes: 4096, max_request_bytes: 16384 });
    }));
    window.history.replaceState(null, '', '/sessions/session-1');
    render(<App />);
    await screen.findByRole('heading', { name: 'Transkript prüfen' });
    await act(async () => { finish(); });
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 600)); });
    expect(saveSession).not.toHaveBeenCalled();
  });

  it('keeps new preferences when a pipeline with older settings completes', async () => {
    const user = userEvent.setup();
    let finish!: (value: PipelineJob) => void;
    vi.mocked(pollPipeline).mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    vi.mocked(getPipelineResult).mockResolvedValue(pipelineResult({ summary_style: 'gemma4-lora' }));
    await uploadAndStart();
    await waitFor(() => expect(finish).toBeDefined());
    const submitted = { ...vi.mocked(startPipeline).mock.calls[0]![1] };
    await user.click(screen.getByRole('button', { name: 'Einstellungen' }));
    fireEvent.change(screen.getByLabelText('Zusammenfassungsstil'), { target: { value: 'gemma4-custom' } });
    fireEvent.change(screen.getByLabelText('System-Prompt'), { target: { value: 'NEXT_JOB_STYLE' } });
    await user.click(screen.getByRole('button', { name: 'Einstellungen schließen' }));
    await act(async () => { finish(completedPipeline); });
    await screen.findByRole('heading', { name: 'Transkript prüfen' });
    expect(vi.mocked(startPipeline).mock.calls[0]![1]).toEqual(submitted);
    expect(submitted.summaryStyle).toBe('gemma4-lora');
    expect(JSON.parse(localStorage.getItem('llm-settings')!)).toMatchObject({
      summaryStyle: 'gemma4-custom', customSummaryPrompt: 'NEXT_JOB_STYLE',
    });
  });

  it('reopens session preferences and snapshots them for TOP regeneration', async () => {
    const user = userEvent.setup();
    const original = pipelineResult({ summary_style: 'gemma4-custom', custom_summary_prompt: 'SESSION_STYLE' }).session;
    vi.mocked(loadSession).mockResolvedValue(original);
    vi.mocked(saveSession).mockImplementation(async payload => ({ ...payload, session_id: 'session-1', revision: payload.revision ?? 1 }));
    window.history.replaceState(null, '', '/sessions/session-1');
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Zum Protokoll' }));
    await screen.findByText(original.summaries[0]!);
    await user.click(screen.getByRole('button', { name: 'Neu generieren' }));
    await user.click(screen.getByRole('button', { name: /verbindlich starten/i }));
    await waitFor(() => expect(startSummaryJob).toHaveBeenCalledWith('session-1', expect.objectContaining({
      summaryStyle: 'gemma4-custom', customSummaryPrompt: 'SESSION_STYLE',
    })));
    expect(saveSession).toHaveBeenCalledWith(expect.objectContaining({
      summary_style: 'gemma4-custom', custom_summary_prompt: 'SESSION_STYLE',
    }));
    expect(JSON.parse(localStorage.getItem('llm-settings')!)).toMatchObject({
      summaryStyle: 'gemma4-custom', customSummaryPrompt: 'SESSION_STYLE',
    });
  });

  it('keeps a saved legacy prompt as the summary preference', async () => {
    localStorage.setItem('llm-settings', JSON.stringify({ model: 'saved-model', systemPrompt: 'Gespeicherte Fachvorgabe' }));
    await uploadAndStart();
    await waitFor(() => expect(startPipeline).toHaveBeenCalled());
    const options = vi.mocked(startPipeline).mock.calls[0]![1]!;
    expect(options.summarySystemPrompt).toBe('Gespeicherte Fachvorgabe');
    expect(options.summaryStyle).toBe('gemma4-lora');
    expect(options.model).toBe('saved-model');
    expect(options).not.toHaveProperty('systemPrompt');
    expect(options).not.toHaveProperty('agendaSystemPrompt');
    expect(options).not.toHaveProperty('pdfSystemPrompt');
    expect(JSON.parse(localStorage.getItem('llm-settings')!).systemPrompt).toBe('Gespeicherte Fachvorgabe');
  });

  it('computes a fresh local calendar default for each new session', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date(2027, 0, 3, 23, 55));
      const user = userEvent.setup();
      render(<App />);
      await user.click(screen.getByText('Sitzungsdaten für den Export'));
      const date = screen.getByLabelText('Datum');
      expect(date).toHaveValue('2027-01-03');
      fireEvent.change(date, { target: { value: '2021-08-02' } });
      vi.setSystemTime(new Date(2027, 0, 4, 0, 30));
      expect(date).toHaveValue('2021-08-02');
      await user.click(screen.getByRole('button', { name: 'Verlauf' }));
      await user.click((await screen.findAllByRole('button', { name: /Neue Sitzung/ }))[0]!);
      expect(await screen.findByLabelText('Datum')).toHaveValue('2027-01-04');
    } finally {
      vi.useRealTimers();
    }
  });

  it.each(['same', 'removed', 'deferred', 'failed', 'replaced'])('tracks corrections separately from the source PDF (%s)', async action => {
    const user = userEvent.setup();
    vi.mocked(extractAgendaDataFromPDF).mockResolvedValueOnce({
      tops: ['Einladung A', 'Zweiter TOP'], metadata: { committee: 'Rat A', date: '2025-01-02', location: 'Rathaus', title: 'Alt' },
      document: { sha256: 'hash-A', page_count: 1, job_id: 'pdf-A' },
    });
    const view = render(<App />);
    const audio = view.container.querySelector<HTMLInputElement>('input[accept="audio/*"]')!;
    const pdf = view.container.querySelector<HTMLInputElement>('input[accept=".pdf,application/pdf"]')!;
    await user.click(screen.getByText('Verarbeitungseinstellungen'));
    await user.selectOptions(screen.getByLabelText('Tagesordnungserkennung'), 'immediate');
    await user.upload(audio, new File(['audio'], 'a.wav', { type: 'audio/wav' }));
    await user.upload(pdf, new File(['a'], 'a.pdf', { type: 'application/pdf' }));
    await screen.findByDisplayValue('Einladung A');
    await user.click(screen.getByText('Sitzungsdaten für den Export'));
    fireEvent.change(screen.getByLabelText('Ort'), { target: { value: 'Saal B' } });
    fireEvent.change(screen.getByLabelText('Datum'), { target: { value: '2026-03-04' } });
    fireEvent.change(screen.getByLabelText('Sitzungstitel'), { target: { value: '' } });
    if (action !== 'deferred') fireEvent.change(screen.getByLabelText('Tagesordnungseintrag 2'), { target: { value: 'Mein TOP' } });
    if (action === 'removed') await user.click(screen.getByRole('button', { name: 'Einladung entfernen' }));
    else if (action !== 'same') {
      if (action === 'deferred') await user.selectOptions(screen.getByLabelText('Tagesordnungserkennung'), 'pdf');
      if (action === 'failed') vi.mocked(extractAgendaDataFromPDF).mockRejectedValueOnce(new Error('Defekt'));
      if (action === 'replaced') vi.mocked(extractAgendaDataFromPDF).mockResolvedValueOnce({
        tops: ['Einladung B'], metadata: { committee: 'Rat B', date: '2029-01-01', location: 'Museum', title: 'Neu' },
        document: { sha256: 'hash-B', page_count: 1, job_id: 'pdf-B' },
      });
      await user.upload(pdf, new File(['b'], 'b.pdf', { type: 'application/pdf' }));
      if (action === 'failed') await screen.findByText('Defekt');
      if (action === 'replaced') await screen.findByDisplayValue('Einladung B');
    }
    expect(screen.getByLabelText('Gremium')).toHaveValue(action === 'same' ? 'Rat A' : action === 'replaced' ? 'Rat B' : '');
    expect(screen.getByLabelText('Ort')).toHaveValue('Saal B');
    expect(screen.getByLabelText('Datum')).toHaveValue('2026-03-04');
    expect(screen.getByLabelText('Sitzungstitel')).toHaveValue('');
    await user.click(screen.getByRole('button', { name: 'Automatisch verarbeiten' }));
    await waitFor(() => expect(startPipeline).toHaveBeenCalledOnce());
    const options = vi.mocked(startPipeline).mock.calls[0]![1]!;
    expect(options.metadataOverrides).toEqual({ location: 'Saal B', date: '2026-03-04', title: '' });
    expect(options.pdfSourceJobId).toBe(action === 'same' ? 'pdf-A' : action === 'replaced' ? 'pdf-B' : undefined);
    if (action !== 'same') expect(options.tops).not.toContain('Einladung A');
    if (action === 'deferred') expect(options.autoDetectTopsFromPdf).toBe(true);
    else expect(options.tops).toContain('Mein TOP');
  });

  it('starts auto-PDF processing without requiring immediate TOP extraction', async () => {
    const user = userEvent.setup();
    const { container } = render(<App />);
    const audioInput = container.querySelector<HTMLInputElement>('input[type="file"][accept="audio/*"]');
    const pdfInput = container.querySelector<HTMLInputElement>('input[accept=".pdf,application/pdf"]');
    const pdf = new File(['pdf'], 'agenda.pdf', { type: 'application/pdf' });

    await user.upload(audioInput!, new File(['audio'], 'meeting.mp3', { type: 'audio/mpeg' }));
    await user.upload(pdfInput!, pdf);
    await user.click(screen.getByRole('button', { name: /automatisch verarbeiten/i }));

    await waitFor(() => {
      expect(extractAgendaDataFromPDF).not.toHaveBeenCalled();
      expect(startPipeline).toHaveBeenCalledWith(
        expect.any(File),
        expect.objectContaining({
          sessionId: 'session-1',
          tops: [],
          pdfFile: pdf,
          autoDetectTopsFromPdf: true,
          skipAgendaDetection: false,
        })
      );
    });
  });

  it('sends PDF-extracted TOPs to the pipeline instead of re-detecting them', async () => {
    const user = userEvent.setup();
    const { container } = render(<App />);
    const audioInput = container.querySelector<HTMLInputElement>('input[type="file"][accept="audio/*"]');
    const pdfInput = container.querySelector<HTMLInputElement>('input[accept=".pdf,application/pdf"]');
    const pdf = new File(['pdf'], 'agenda.pdf', { type: 'application/pdf' });
    vi.mocked(extractAgendaDataFromPDF).mockResolvedValue({
      tops: ['Eröffnung', 'Haushalt'],
      metadata: {},
    });

    await user.click(screen.getByText('Verarbeitungseinstellungen'));
    await user.selectOptions(screen.getByLabelText('Tagesordnungserkennung'), 'immediate');
    await user.upload(audioInput!, new File(['audio'], 'meeting.mp3', { type: 'audio/mpeg' }));
    await user.upload(pdfInput!, pdf);
    await screen.findByDisplayValue('Eröffnung');
    await screen.findByDisplayValue('Haushalt');
    await user.click(screen.getByRole('button', { name: /automatisch verarbeiten/i }));

    await waitFor(() => {
      expect(startPipeline).toHaveBeenCalledWith(
        expect.any(File),
        expect.objectContaining({
          tops: ['Eröffnung', 'Haushalt'],
          pdfFile: pdf,
          autoDetectTopsFromPdf: false,
        })
      );
    });
  });

  it('polls status and opens the review step for completed results', async () => {
    await uploadAndStart();

    await waitFor(() => {
      expect(pollPipeline).toHaveBeenCalledWith('pipeline-1', expect.any(Function));
    });
    expect(await screen.findByRole('heading', { name: 'Transkript prüfen' })).toBeInTheDocument();
  });

  it('loads the completed result into app state without regenerating summaries', async () => {
    await uploadAndStart();

    await userEvent.click(await screen.findByRole('button', { name: 'Zum Protokoll' }));
    expect(await screen.findByText('Der Haushalt wurde serverseitig zusammengefasst.')).toBeInTheDocument();
    expect(startSummaryJob).not.toHaveBeenCalled();
  });

  it('retains Gemma findings when editing and autosaving the reopened prose', async () => {
    const user = userEvent.setup();
    const text = '## Zu TOP 1:\n\nUnveränderter Entwurf.';
    const finding = { kind: 'contradiction', message: 'Zahl 9 gegen 5 prüfen.', severity: 'warning', line_indices: [], excerpt: '9 Euro' };
    const review = { structured: { discussion: [], decisions: [], votes: [], action_items: [], open_points: [], uncertainties: [],
      protocol_text: text, verification: { source_contract: 'gemma-prose-review-v1', review_complete: true },
      review_questions: [{ kind: 'contradiction', question: finding.message, excerpts: ['9 Euro'] }] },
      source_links: [], review_warnings: [finding], llm_usage: { processing_mode: 'slow', processing_complete: true, review_complete: true } };
    const original = pipelineResult({ revision: 1, summaries: { 0: text }, summary_reviews: { 0: review } }).session;
    vi.mocked(loadSession).mockResolvedValue(original);
    vi.mocked(saveSession).mockImplementation(async payload => ({ ...payload, session_id: 'session-1', revision: (payload.revision ?? 0) + 1 }));
    window.history.replaceState(null, '', '/sessions/session-1');
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Zum Protokoll' }));
    await screen.findByText(/Unveränderter Entwurf\./);
    await user.click(screen.getByTitle('Bearbeiten'));
    const edited = text + '\n\nManuelle Ergänzung.';
    fireEvent.change(screen.getByLabelText('Zusammenfassung bearbeiten'), { target: { value: edited } });
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(screen.getByText(finding.message)).toBeInTheDocument();
    expect(screen.getByText(/Entwurf erhalten; Inhaltsprüfung unvollständig/)).toBeInTheDocument();
    expect(screen.queryByText(/Inhaltsprüfungen abgeschlossen/)).not.toBeInTheDocument();
    await waitFor(() => expect(saveSession).toHaveBeenLastCalledWith(expect.objectContaining({
      summaries: { 0: edited }, summary_reviews: { 0: expect.objectContaining({
        structured: expect.objectContaining({ protocol_text: edited, review_questions: review.structured.review_questions,
          verification: expect.objectContaining({ review_complete: false, review_status: 'stale' }) }),
        review_warnings: expect.arrayContaining([finding]),
      }) },
    })));
  });

  it('merges a delayed single-job result before stopping polling and exports and saves that result', async () => {
    const user = userEvent.setup();
    const original = pipelineResult({ revision: 1, summary_reviews: {
      0: { source_links: [], review_warnings: [], duration_seconds: 99, llm_usage: { calls: 1 } },
    } }).session;
    const review = { structured: null, source_links: [], review_warnings: [], fallback_used: true,
      chunks_processed: 3, duration_seconds: 12, llm_usage: { calls: 3 } };
    const refreshed = { ...original, revision: 4, summaries: { 0: 'Aktuelle Einzelzusammenfassung' },
      summary_reviews: { 0: review } };
    let finishLoad!: (value: SessionResponse) => void;
    vi.mocked(loadSession).mockResolvedValueOnce(original).mockImplementationOnce(() =>
      new Promise(resolve => { finishLoad = resolve; }));
    vi.mocked(saveSession).mockImplementation(async payload => ({ ...payload,
      session_id: 'session-1', revision: (payload.revision ?? 0) + 1 }));
    vi.mocked(exportProtocol).mockResolvedValue(new Blob(['Protokoll']));
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:test') });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    window.history.replaceState(null, '', '/sessions/session-1');
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Zum Protokoll' }));
    await screen.findByText(original.summaries[0]!);
    await user.click(screen.getByRole('button', { name: 'Neu generieren' }));
    await user.click(screen.getByRole('button', { name: /verbindlich starten/i }));
    await waitFor(() => expect(finishLoad).toBeDefined());
    await act(async () => { finishLoad(refreshed); });
    expect(await screen.findByText('Aktuelle Einzelzusammenfassung')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Neu generieren' })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Text (.txt)' }));
    expect(exportProtocol).toHaveBeenCalledWith(expect.objectContaining({
      summaries: refreshed.summaries, summaryReviews: refreshed.summary_reviews,
    }));
    await waitFor(() => expect(saveSession).toHaveBeenLastCalledWith(expect.objectContaining({
      revision: 4, summaries: refreshed.summaries, summary_reviews: refreshed.summary_reviews,
    })));
    expect(startSummaryJob).toHaveBeenCalledWith('session-1', expect.objectContaining({ topIds: ['top-1'] }));
  });

  it.each(['accept', 'regenerate'])('stops autosave on a simultaneous edit before summary %s', async action => {
    const user = userEvent.setup();
    const original = pipelineResult({ summary_states: { 0: { top_id: 'top-1', status: 'review_required' } } }).session;
    vi.mocked(loadSession).mockResolvedValueOnce(original);
    vi.mocked(saveSession).mockRejectedValueOnce(new SessionConflictError('Gleichzeitig bearbeitet'));
    window.history.replaceState(null, '', '/sessions/session-1');
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Zum Protokoll' }));
    if (action === 'accept') await user.click(screen.getByRole('button', { name: 'Bestehende übernehmen' }));
    else {
      await user.click(screen.getByRole('button', { name: 'Neu generieren' }));
      await user.click(screen.getByRole('button', { name: /verbindlich starten/i }));
    }
    await screen.findByText('Gleichzeitig bearbeitet');
    fireEvent.change(screen.getByLabelText('Gremium'), { target: { value: 'Nur lokal' } });
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 600)); });
    expect(saveSession).toHaveBeenCalledOnce();
    expect(startSummaryJob).not.toHaveBeenCalled();
    expect(acceptExistingSummary).not.toHaveBeenCalled();
  });

  it('keeps edits made while accepting an existing summary', async () => {
    const user = userEvent.setup();
    const original = pipelineResult({ summary_states: { 0: { top_id: 'top-1', status: 'review_required' } } }).session;
    vi.mocked(loadSession).mockResolvedValueOnce(original);
    vi.mocked(saveSession).mockImplementation(async payload => ({ ...payload, session_id: 'session-1',
      revision: (payload.revision ?? 0) + 1 }));
    let finish!: () => void;
    vi.mocked(acceptExistingSummary).mockImplementationOnce(() => new Promise(resolve => {
      finish = () => resolve({ ...original, revision: 3, summary_states: { 0: { top_id: 'top-1', status: 'ready' } } });
    }));
    window.history.replaceState(null, '', '/sessions/session-1');
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Zum Protokoll' }));
    await user.click(screen.getByRole('button', { name: 'Bestehende übernehmen' }));
    await waitFor(() => expect(finish).toBeDefined());
    fireEvent.change(screen.getByLabelText('Gremium'), { target: { value: 'Korrektur während Annahme' } });
    await act(async () => { finish(); });
    expect(screen.getByLabelText('Gremium')).toHaveValue('Korrektur während Annahme');
    await waitFor(() => expect(saveSession).toHaveBeenLastCalledWith(expect.objectContaining({
      revision: 3, export_metadata: expect.objectContaining({ committee: 'Korrektur während Annahme' }),
    })));
  });

  it.each(['navigation', 'popstate', 'conflict'])('retains a concurrent local edit during an active summary job (%s)', async action => {
    const user = userEvent.setup();
    const original = pipelineResult({ revision: 1, tops: ['Haushalt', 'Schulbau'], top_ids: ['top-1', 'top-2'],
      summaries: { 0: 'Alt Haushalt', 1: 'Alt Schulbau' },
      latest_summary_job: { summary_job_id: 'batch', session_id: 'session-1', status: 'processing',
        top_ids: ['top-1'], total_tops: 1, current_top: 1, progress: 5, current_top_id: 'top-1' },
    }).session;
    vi.mocked(pollSummaryJob).mockImplementation(() => new Promise(() => {}));
    vi.mocked(loadSession).mockResolvedValue(original);
    vi.mocked(saveSession).mockImplementation(async payload => ({ ...payload,
      session_id: 'session-1', revision: (payload.revision ?? 0) + 1 }));
    window.history.replaceState(null, '', '/sessions/session-1');
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Zum Protokoll' }));
    await user.click(screen.getByRole('button', { name: /Schulbau/ }));
    await user.click(screen.getByTitle('Bearbeiten'));
    fireEvent.change(screen.getByDisplayValue('Alt Schulbau'), { target: { value: 'Manueller Schulbau' } });
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    const navigate = (path: string) => act(() => {
      window.history.pushState(null, '', path);
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    if (action === 'navigation') await user.click(screen.getByRole('button', { name: 'Verlauf' }));
    else navigate('/sessions');
    await screen.findByRole('heading', { name: 'Sitzungsverlauf' });
    const remote = { ...original, revision: 3, latest_summary_job: null,
      summaries: { 0: 'Neu Haushalt', 1: action === 'conflict' ? 'Remote Schulbau' : 'Alt Schulbau' } };
    vi.mocked(loadSession).mockResolvedValue(remote);
    navigate('/sessions/session-1');
    await user.click(await screen.findByRole('button', { name: 'Zum Protokoll' }));
    if (action !== 'conflict') expect(await screen.findByText('Neu Haushalt')).toBeVisible();
    await user.click(screen.getByRole('button', { name: /Schulbau/ }));
    expect(await screen.findByText('Manueller Schulbau')).toBeVisible();
    if (action === 'conflict') {
      expect(screen.getByText(/gleichzeitig geändert/)).toBeVisible();
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 600)); });
      expect(saveSession).not.toHaveBeenCalled();
      await user.click(screen.getByRole('button', { name: 'Aktuellen Stand laden' }));
      await user.click(await screen.findByRole('button', { name: 'Zum Protokoll' }));
      await user.click(screen.getByRole('button', { name: /Schulbau/ }));
      expect(await screen.findByText('Remote Schulbau')).toBeVisible();
    } else {
      await waitFor(() => expect(saveSession).toHaveBeenCalledWith(expect.objectContaining({
        revision: 3, summaries: { 0: 'Neu Haushalt', 1: 'Manueller Schulbau' },
      })));
    }
  });

  it('refreshes partial results while retaining local text, unselected TOPs and export metadata', async () => {
    const user = userEvent.setup();
    const original = pipelineResult({ revision: 1, tops: ['Haushalt', 'Schulbau', 'Sport'],
      top_ids: ['top-1', 'top-2', 'top-3'],
      summaries: { 0: 'Alt Haushalt', 1: 'Alt Schulbau', 2: 'Alt Sport' },
    }).session;
    const job: SummaryJob = { summary_job_id: 'batch', session_id: 'session-1', status: 'processing',
      top_ids: ['top-1', 'top-2'], total_tops: 2, current_top: 1, progress: 0,
      completed_tops: 0, current_top_id: 'top-1' };
    let report!: (job: SummaryJob) => void | Promise<void>;
    let finish!: (job: SummaryJob) => void;
    vi.mocked(startSummaryJob).mockResolvedValue({ ...job, status: 'pending' });
    vi.mocked(pollSummaryJob).mockImplementation((_id, callback) => {
      report = callback!;
      return new Promise(resolve => { finish = resolve; });
    });
    vi.mocked(saveSession).mockImplementation(async payload => ({ ...payload,
      session_id: 'session-1', revision: (payload.revision ?? 0) + 1 }));
    vi.mocked(loadSession).mockResolvedValue(original);
    window.history.replaceState(null, '', '/sessions/session-1');
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Zum Protokoll' }));
    await screen.findByText('Alt Haushalt');
    await user.click(screen.getByRole('button', { name: 'Mehrere TOPs neu generieren' }));
    await user.click(screen.getByRole('checkbox', { name: 'Haushalt auswählen' }));
    await user.click(screen.getByRole('checkbox', { name: 'Schulbau auswählen' }));
    await user.click(screen.getByRole('button', { name: 'Auswahl neu generieren (2)' }));
    await user.click(screen.getByRole('button', { name: /verbindlich starten/i }));
    await waitFor(() => expect(report).toBeDefined());
    expect(startSummaryJob).toHaveBeenCalledWith('session-1', expect.objectContaining({ topIds: ['top-1', 'top-2'] }));
    await user.click(screen.getByText('Sitzungsdaten und Exportoptionen'));
    fireEvent.change(screen.getByLabelText('Gremium'), { target: { value: 'Manuelles Gremium' } });
    await user.click(screen.getByRole('button', { name: /Schulbau/ }));
    await user.click(screen.getByTitle('Bearbeiten'));
    fireEvent.change(screen.getAllByRole('textbox').find(element => (element as HTMLTextAreaElement).value === 'Alt Schulbau')!,
      { target: { value: 'Manueller Schulbau' } });
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    const remote = { ...original, revision: 5, summaries: { ...original.summaries, 0: 'Neu Haushalt' } };
    vi.mocked(loadSession).mockResolvedValue(remote);
    await act(async () => { await report({ ...job, progress: 50, completed_tops: 1, current_top_id: 'top-2' }); });
    expect(screen.getByText('Manueller Schulbau')).toBeInTheDocument();
    expect(screen.getByText('1 von 2 TOPs abgeschlossen')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Haushalt/ }));
    expect(screen.getByText('Neu Haushalt')).toBeInTheDocument();
    await act(async () => { finish({ ...job, status: 'failed', progress: 100, completed_tops: 1,
      current_top_id: null, error: '1 von 2 TOPs fehlgeschlagen',
      outcomes: { 'top-1': { status: 'completed' }, 'top-2': { status: 'failed', error: 'Modellfehler' } } }); });
    expect(await screen.findByText('Regenerierung mit Fehlern beendet')).toBeInTheDocument();
    expect(screen.getByLabelText('Gremium')).toHaveValue('Manuelles Gremium');
    await waitFor(() => expect(saveSession).toHaveBeenLastCalledWith(expect.objectContaining({
      summaries: { 0: 'Neu Haushalt', 1: 'Manueller Schulbau', 2: 'Alt Sport' },
      export_metadata: expect.objectContaining({ committee: 'Manuelles Gremium' }),
    })));
  });

  it.each([0.75, 0.95])('does not publish unconfirmed names from a suggestion (%s)', async confidence => {
    const text = 'SPEAKER_00: Kosten 5 Euro. „SPEAKER_00“';
    const result = pipelineResult({ speaker_names: { SPEAKER_00: 'SPEAKER_00' }, summaries: { 0: text } });
    result.speaker_observations = [{ observation_id: 7, session_id: 'session-1', job_id: 'job-1',
      local_speaker_id: 'SPEAKER_00', local_display_name: 'SPEAKER_00', confidence,
      profile_display_name: 'Vertraulicher Name', status: 'suggested', display_name: 'Vertraulicher Name',
      created_at: 1, updated_at: 2 }];
    vi.mocked(getPipelineResult).mockResolvedValue(result);
    await uploadAndStart();
    await userEvent.click(await screen.findByRole('button', { name: 'Zum Protokoll' }));
    expect(await screen.findByText(text)).toBeVisible();
    expect(localStorage.getItem('active-session-draft')).not.toContain('Vertraulicher Name');
  });

  it('does not rewrite numbers, ambiguous names, months, quotations or evidence on rename', async () => {
    const text = 'Kosten 5 Euro im Mai. „Mai“';
    const session = pipelineResult({ tops: ['5'], speaker_names: { SPEAKER_00: 'Mai', SPEAKER_01: 'Mai' },
      summaries: { 0: text }, summary_reviews: { 0: { source_links: [], review_warnings: [
        { kind: 'test', severity: 'info', line_indices: [0], message: 'Mai', excerpt: 'Mai' },
      ] } } }).session;
    vi.mocked(loadSession).mockResolvedValue(session);
    window.history.replaceState(null, '', '/sessions/session-1');
    render(<App />);
    await userEvent.click(await screen.findByRole('button', { name: /Sprecher benennen/ }));
    fireEvent.change(screen.getByLabelText('SPEAKER_00 lokal benennen'), { target: { value: 'Lea' } });
    const draft = JSON.parse(localStorage.getItem('active-session-draft')!);
    expect(draft.summaries[0]).toBe(text);
    expect(draft.summary_reviews[0].review_warnings[0].excerpt).toBe('Mai');
    expect(draft.summary_states[0].status).toBe('review_required');
    expect(draft.speaker_names).toEqual({ SPEAKER_00: 'Lea', SPEAKER_01: 'Mai' });
  });

  it('uses the active session consent and synchronizes the new revision after confirming a profile', async () => {
    const user = userEvent.setup();
    const original = pipelineResult({ revision: 3, remember_speakers: true, speaker_names: {} }).session;
    const observation = { observation_id: 7, session_id: 'session-1', job_id: 'job-1',
      local_speaker_id: 'SPEAKER_00', local_display_name: 'SPEAKER_00', profile_id: 'p',
      profile_display_name: 'Person', status: 'suggested', display_name: 'Person', created_at: 1, updated_at: 2 };
    vi.mocked(listSpeakerObservations).mockResolvedValueOnce([observation]);
    vi.mocked(confirmSpeakerObservation).mockResolvedValueOnce({ ...observation, status: 'confirmed' });
    vi.mocked(loadSession).mockResolvedValueOnce(original).mockResolvedValueOnce({ ...original, revision: 4,
      speaker_names: { SPEAKER_00: 'Person', SPEAKER_01: 'Remote' } });
    window.history.replaceState(null, '', '/sessions/session-1');
    render(<App />);
    await user.click(await screen.findByRole('button', { name: /Sprecher benennen/ }));
    await user.click(await screen.findByRole('button', { name: /Vorschlag übernehmen/ }));
    expect(confirmSpeakerObservation).toHaveBeenCalledExactlyOnceWith('session-1', 7, { revision: 3 });
    await waitFor(() => expect(JSON.parse(localStorage.getItem('active-session-draft')!)).toMatchObject({
      revision: 4, speaker_names: { SPEAKER_00: 'Person', SPEAKER_01: 'Remote' },
    }));
    expect(localStorage.getItem('speaker-memory-opt-in')).toBe('false');
  });

  it('sets agenda detection from the pipeline result', async () => {
    vi.mocked(getPipelineResult).mockResolvedValue(
      pipelineResult(
        { speaker_names: { SPEAKER_00: 'SPEAKER_00' } },
        completedPipeline,
        [],
        {
          tops: ['Haushalt'],
          assignments: [0],
          strategy: 'known_agenda_heuristic',
          uncertain_count: 0,
          segments: [
            {
              top_index: 0,
              top_title: 'Haushalt',
              start_index: 0,
              end_index: 0,
              confidence: 0.95,
              uncertain: false,
              transition_type: 'explicit',
              reason: 'Explizite TOP-Nennung',
              evidence_index: 0,
              evidence_text: 'Der Haushalt wird beraten.',
            },
          ],
        }
      )
    );

    await uploadAndStart();

    expect(await screen.findByText(/1 Segmente, 0 unsicher/i)).toBeInTheDocument();
    expect(screen.getAllByText(/Explizite TOP-Nennung/).length).toBeGreaterThan(0);
  });

  it('hides direct protocol when agenda detection is uncertain', async () => {
    vi.mocked(getPipelineResult).mockResolvedValue(
      pipelineResult(
        {},
        completedPipeline,
        [],
        {
          tops: ['Haushalt'],
          assignments: [0],
          strategy: 'llm_repaired',
          uncertain_count: 1,
          segments: [
            {
              top_index: 0,
              top_title: 'Haushalt',
              start_index: 0,
              end_index: 0,
              confidence: 0.45,
              uncertain: true,
              transition_type: 'repaired',
              reason: 'Segment wurde repariert',
              evidence_index: 0,
              evidence_text: 'Der Haushalt wird beraten.',
            },
          ],
        }
      )
    );

    await uploadAndStart();

    expect(await screen.findByText(/1 Segmente, 1 unsicher/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /direkt zum protokoll/i })).not.toBeInTheDocument();
  });

  it('keeps the speaker review step when no TOPs are available', async () => {
    vi.mocked(getPipelineResult).mockResolvedValue(
      pipelineResult({
        current_step: 2,
        tops: [],
        assignments: [null],
        skipped_assignment: true,
        summaries: { 0: 'Gesamtes Gespräch wurde zusammengefasst.' },
      })
    );

    await uploadAndStart();

    expect(await screen.findByText(/Sprecher benennen/i)).toBeInTheDocument();
    expect(screen.getByText(/Das Protokoll umfasst das gesamte Gespräch/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /direkt zum protokoll/i })).not.toBeInTheDocument();
  });

  it('switches from a whole conversation to stable individual TOPs only after explicit confirmation', async () => {
    const user = userEvent.setup();
    const original = pipelineResult({ tops: [], top_ids: [], assignments: [null, null], skipped_assignment: true,
      summaries: { 0: 'Gesamtfassung' }, summary_states: {}, transcript: [
        { line_id: 'a', text: 'Erster Beitrag', speaker: 'A', start: 0, end: 2 },
        { line_id: 'b', text: 'Zweiter Beitrag', speaker: 'B', start: 2, end: 4 },
      ], audio_url: null }).session;
    vi.mocked(loadSession).mockResolvedValue(original);
    vi.mocked(saveSession).mockImplementation(async payload => ({ ...payload, session_id: 'session-1', revision: 2 }));
    window.history.replaceState(null, '', '/sessions/session-1');
    render(<App />);
    const add = await screen.findByRole('button', { name: 'TOP hinzufügen' });
    await user.click(add);
    expect(screen.getByDisplayValue('Gesamtfassung')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Abbrechen' }));
    expect(saveSession).not.toHaveBeenCalled();
    await user.click(add);
    await user.click(screen.getByRole('button', { name: 'Gesamtfassung ablösen' }));
    await user.click(screen.getByText('Erster Beitrag'));
    await user.click(screen.getByText('TOPs bearbeiten'));
    await user.click(screen.getByRole('button', { name: 'TOP hinzufügen' }));
    await user.click(screen.getByText('Zweiter Beitrag'));
    const draft = JSON.parse(localStorage.getItem('active-session-draft')!);
    expect(draft.skipped_assignment).toBe(false);
    expect(draft.summaries).toEqual({});
    expect(new Set(draft.top_ids).size).toBe(2);
    expect(draft.assignments).toEqual([0, 1]);
    expect(draft.summary_states[0].source_snapshot.map((row: TranscriptLine) => row.line_id)).toEqual(['a']);
    expect(draft.summary_states[1].source_snapshot.map((row: TranscriptLine) => row.line_id)).toEqual(['b']);
    await user.click(screen.getByRole('button', { name: 'Zum Protokollentwurf' }));
    await user.click(screen.getByRole('button', { name: 'Neu generieren' }));
    await user.click(screen.getByRole('button', { name: /verbindlich starten/ }));
    await waitFor(() => expect(startSummaryJob).toHaveBeenCalledWith('session-1', expect.objectContaining({ topIds: [draft.top_ids[0]] })));
  });

  it('keeps a pipeline summary when only the TOP title changes', async () => {
    const user = userEvent.setup();
    // Autosave may fire during typing on a busy test runner. Echo the saved
    // payload instead of returning the default empty-session stub.
    vi.mocked(saveSession).mockImplementation(async payload => ({
      ...payload, session_id: 'session-1', revision: (payload.revision ?? 0) + 1,
    }));
    vi.mocked(getPipelineResult).mockResolvedValue(
      pipelineResult({ speaker_names: { SPEAKER_00: 'SPEAKER_00' } })
    );

    await uploadAndStart(user);

    expect(screen.getByRole('button', { name: /^zum protokoll/i })).toBeInTheDocument();

    await user.click(screen.getByText('TOPs bearbeiten'));
    const topInput = screen.getByLabelText(/ausgewählter top/i);
    await user.clear(topInput);
    await user.type(topInput, 'Neuer Haushalt');
    await user.click(screen.getByRole('button', { name: /top umbenennen/i }));

    await user.click(screen.getByRole('button', { name: /^zum protokoll/i }));

    expect(await screen.findByText('Der Haushalt wurde serverseitig zusammengefasst.')).toBeInTheDocument();
    expect(startSummaryJob).not.toHaveBeenCalled();
  });

  it('does not auto-regenerate when the pipeline already returned a summary error review', async () => {
    const user = userEvent.setup();
    vi.mocked(getPipelineResult).mockResolvedValue(
      pipelineResult({
        summaries: { 0: '' },
        summary_reviews: {
          0: {
            structured: null,
            source_links: [],
            review_warnings: [
              {
                kind: 'summary_failed',
                message: 'Leere Antwort des LLM',
                severity: 'error',
                line_indices: [],
                excerpt: '',
              },
            ],
          },
        },
      })
    );

    await uploadAndStart(user);

    expect(await screen.findByText(/Sprecher benennen/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^zum protokoll/i }));

    expect(await screen.findByText('Leere Antwort des LLM')).toBeInTheDocument();
    expect(screen.queryByText(/Zuordnung, Sprecher oder TOPs wurden geändert/i)).not.toBeInTheDocument();
  });

  it('shows a pipeline error without starting a hidden legacy workflow', async () => {
    vi.mocked(startPipeline).mockRejectedValue(new Error('Pipeline nicht erreichbar'));

    await uploadAndStart();

    expect(await screen.findByText('Pipeline nicht erreichbar')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Zurück zum Upload' })).toBeInTheDocument();
  });

  it('keeps the review step when automatic generation has uncertain assignments', async () => {
    vi.mocked(getPipelineResult).mockResolvedValue(
      pipelineResult({
        tops: ['Haushalt', 'Schulbau'],
        transcript: [
          { speaker: 'SPEAKER_00', text: 'Haushalt.', start: 0, end: 1 },
          { speaker: 'SPEAKER_01', text: 'Vielleicht Schulbau.', start: 2, end: 3 },
        ],
        assignments: [0, null],
        summaries: {
          0: 'Haushalt wurde zusammengefasst.',
          1: 'Schulbau wurde zusammengefasst.',
        },
      })
    );

    await uploadAndStart();

    expect(await screen.findByRole('heading', { name: 'TOP-Vorschläge' })).toBeInTheDocument();
    expect(screen.getByText('1 von 2 Zeilen zugeordnet')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /direkt zum protokoll/i })).not.toBeInTheDocument();
  });

  it('resumes an active pipeline after reload and applies the finished result', async () => {
    const user = userEvent.setup();
    localStorage.setItem('active-pipeline-id', 'pipeline-1');
    vi.mocked(getPipelineStatus).mockResolvedValue({
      ...startedPipeline,
      status: 'processing',
      stage: 'agenda_detect',
      progress: 72,
    });

    render(<App />);
    await user.click(
      await screen.findByRole('button', { name: /letzte sitzung fortsetzen/i })
    );

    await waitFor(() => {
      expect(getPipelineStatus).toHaveBeenCalledWith('pipeline-1');
      expect(pollPipeline).toHaveBeenCalledWith('pipeline-1', expect.any(Function));
    });
    expect(await screen.findByRole('heading', { name: 'Transkript prüfen' })).toBeInTheDocument();
  });

  it.each(['completed', 'failed'] as const)('does not autosave a blank draft while restoring a %s pipeline', async status => {
    const user = userEvent.setup();
    localStorage.setItem('active-pipeline-id', 'pipeline-1');
    localStorage.setItem('active-session-id', 'session-1');
    const result = pipelineResult({ revision: 6 });
    let finish!: () => void;
    vi.mocked(getPipelineStatus).mockResolvedValue({ ...completedPipeline, status });
    if (status === 'completed') {
      vi.mocked(getPipelineResult).mockImplementationOnce(() => new Promise(resolve => {
        finish = () => resolve(result);
      }));
    } else {
      vi.mocked(loadSession).mockImplementationOnce(() => new Promise(resolve => {
        finish = () => resolve(result.session);
      }));
    }

    render(<App />);
    await user.click(await screen.findByRole('button', { name: /letzte sitzung fortsetzen/i }));
    await waitFor(() => expect(finish).toBeDefined());
    // The result can take longer than the 500 ms autosave debounce to load.
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 700)); });
    expect(saveSession).not.toHaveBeenCalled();
    expect(localStorage.getItem('active-session-draft')).toBeNull();

    await act(async () => { finish(); });
    expect(await screen.findByRole('heading', { name: 'Transkript prüfen' })).toBeInTheDocument();
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 700)); });
    for (const [payload] of vi.mocked(saveSession).mock.calls) {
      expect(payload).toMatchObject({ revision: 6, tops: ['Haushalt'], assignments: [0],
        summaries: { 0: 'Der Haushalt wurde serverseitig zusammengefasst.' } });
    }
  });

  it('clears a failed restored pipeline id and loads the saved session', async () => {
    const user = userEvent.setup();
    localStorage.setItem('active-pipeline-id', 'pipeline-1');
    localStorage.setItem('active-session-id', 'session-1');
    vi.mocked(getPipelineStatus).mockResolvedValue({
      ...startedPipeline,
      status: 'failed',
      stage: 'summarize',
      progress: 0,
      error: 'Pipeline wurde durch Backend-Neustart unterbrochen',
    });

    render(<App />);
    await user.click(
      await screen.findByRole('button', { name: /letzte sitzung fortsetzen/i })
    );

    await waitFor(() => {
      expect(loadSession).toHaveBeenCalledWith('session-1');
    });
    expect(localStorage.getItem('active-pipeline-id')).toBeNull();
    expect(await screen.findByRole('heading', { name: 'Transkript prüfen' })).toBeInTheDocument();
  });

  it('opens the shared session history from the root-page button', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole('button', { name: 'Verlauf' }));

    expect(window.location.pathname).toBe('/sessions');
    expect(await screen.findByRole('heading', { name: 'Sitzungsverlauf' })).toBeInTheDocument();
    expect(listSessions).toHaveBeenCalled();
  });

  it('loads a shared session directly by URL without browser session data', async () => {
    window.history.replaceState(null, '', '/sessions/session-1');
    render(<App />);

    await waitFor(() => {
      expect(loadSession).toHaveBeenCalledWith('session-1');
    });
    expect(await screen.findByRole('heading', { name: 'Transkript prüfen' })).toBeInTheDocument();
  });

  it.each(['missing', 'missing-pipeline', 'offline'])('handles a stale browser draft after restart (%s)', async kind => {
    const saved = pipelineResult().session;
    localStorage.setItem('active-session-id', saved.session_id);
    localStorage.setItem('active-session-draft', JSON.stringify(saved));
    if (kind === 'missing-pipeline') {
      localStorage.setItem('active-pipeline-id', 'missing-job');
      vi.mocked(getPipelineStatus).mockRejectedValueOnce({ status: 404 });
    }
    vi.mocked(loadSession).mockRejectedValueOnce(kind !== 'offline' ? new SessionNotFoundError() : new TypeError('offline'));
    render(<App />);
    await userEvent.click(await screen.findByRole('button', { name: 'Letzte Sitzung fortsetzen' }));
    if (kind !== 'offline') {
      expect(await screen.findByText(/wurde gelöscht/)).toBeVisible();
      expect(localStorage.getItem('active-session-id')).toBeNull();
      expect(localStorage.getItem('active-session-draft')).toBeNull();
      expect(screen.queryByRole('heading', { name: 'Transkript prüfen' })).toBeNull();
    } else {
      expect(await screen.findByRole('heading', { name: 'Transkript prüfen' })).toBeVisible();
      expect(localStorage.getItem('active-session-draft')).not.toBeNull();
    }
  });

  it('stops edits in a second tab on deletion and rescues text only on explicit request', async () => {
    window.history.replaceState(null, '', '/sessions/session-1');
    render(<App />);
    await screen.findByRole('heading', { name: 'Transkript prüfen' });
    await userEvent.click(screen.getByText('Der Haushalt wird beraten.'));
    act(() => { window.dispatchEvent(new StorageEvent('storage', { key: 'gremienpilot-deleted', newValue: 'session-1' })); });
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 600)); });
    expect(saveSession).not.toHaveBeenCalled();
    expect(localStorage.getItem('active-session-draft')).toBeNull();
    vi.mocked(saveSession).mockResolvedValueOnce(pipelineResult({ session_id: 'saved-copy', job_id: null }).session);
    await userEvent.click(screen.getByRole('button', { name: 'Als neue Sitzung sichern' }));
    expect(saveSession).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      session_id: null, revision: null, job_id: null, pdf_source_job_id: null,
      summaries: pipelineResult().session.summaries,
    }));
    expect(window.location.pathname).toBe('/sessions/saved-copy');
  });
  it('restores a large session by ID when the local draft exceeds the browser quota', async () => {
    window.history.replaceState(null, '', '/sessions/session-1');
    localStorage.setItem('active-session-draft', JSON.stringify({ session_id: 'older-session' }));
    const storeItem = Storage.prototype.setItem;
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
      if (key === 'active-session-draft') throw new DOMException('Storage full', 'QuotaExceededError');
      storeItem.call(this, key, value);
    });
    try {
      const first = render(<App />);
      await screen.findByRole('heading', { name: 'Transkript prüfen' });
      expect(localStorage.getItem('active-session-id')).toBe('session-1');
      expect(localStorage.getItem('active-session-draft')).toBeNull();
      first.unmount();
      window.history.replaceState(null, '', '/');
      render(<App />);
      await userEvent.click(await screen.findByRole('button', { name: 'Letzte Sitzung fortsetzen' }));
      expect(await screen.findByRole('heading', { name: 'Transkript prüfen' })).toBeVisible();
      expect(loadSession).toHaveBeenLastCalledWith('session-1');
    } finally {
      spy.mockRestore();
    }
  });

  it('keeps opening a completed review read-only and saves the last edit before leaving', async () => {
    const user = userEvent.setup();
    window.history.replaceState(null, '', '/sessions/session-1');
    vi.mocked(saveSession).mockImplementation(async payload => ({ ...payload, session_id: 'session-1', revision: (payload.revision ?? 0) + 1 }));
    render(<App />);
    await screen.findByRole('heading', { name: 'Transkript prüfen' });
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 600)); });
    expect(saveSession).not.toHaveBeenCalled();
    await user.click(screen.getByText('TOPs bearbeiten'));
    fireEvent.change(screen.getByLabelText('Ausgewählter TOP'), { target: { value: 'Haushaltsplan' } });
    await user.click(screen.getByRole('button', { name: 'TOP umbenennen' }));
    await user.click(screen.getByRole('button', { name: 'Verlauf' }));
    expect(await screen.findByRole('heading', { name: 'Sitzungsverlauf' })).toBeVisible();
    expect(saveSession).toHaveBeenLastCalledWith(expect.objectContaining({
      tops: ['Haushaltsplan'], assignments: [0], transcript: pipelineResult().session.transcript,
    }));
  });

  it('keeps unsaved changes in the editor after a failed save on navigation', async () => {
    const user = userEvent.setup();
    window.history.replaceState(null, '', '/sessions/session-1');
    vi.mocked(saveSession).mockRejectedValueOnce(new Error('Speichern fehlgeschlagen'));
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    try {
      render(<App />);
      await screen.findByRole('heading', { name: 'Transkript prüfen' });
      await user.click(screen.getByText('TOPs bearbeiten'));
      fireEvent.change(screen.getByLabelText('Ausgewählter TOP'), { target: { value: 'Geänderter Haushalt' } });
      await user.click(screen.getByRole('button', { name: 'TOP umbenennen' }));
      await user.click(screen.getByRole('button', { name: 'Verlauf' }));
      expect(confirm).toHaveBeenCalledOnce();
      expect(screen.getByLabelText('Ausgewählter TOP')).toHaveValue('Geänderter Haushalt');
      expect(screen.getByRole('alert')).toHaveTextContent('Speichern fehlgeschlagen');
    } finally {
      confirm.mockRestore();
    }
  });

  it('labels a completed pipeline with LLM failure as technically incomplete', async () => {
    const result = pipelineResult({ assignments: [null], summaries: {} });
    result.agenda_detection!.llm = {
      enabled: true, source: 'request', status: 'failed', timeout_seconds: 1800,
      attempted_calls: 1, failed_calls: 1, failure_reasons: ['TimeoutError'],
      gaps: [{ start_index: 0, end_index: 0, kind: 'technical', reason: 'TimeoutError' }],
    };
    result.session.agenda_proposals!.result = result.agenda_detection!;
    vi.mocked(getPipelineResult).mockResolvedValue(result);
    await uploadAndStart();
    expect(await screen.findByText(/Automatische Verarbeitung technisch unvollständig/)).toBeInTheDocument();
    expect(screen.queryByText(/Das Protokoll ist vorbereitet/)).not.toBeInTheDocument();
  });

});
