import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { checkBackendHealth, detectAgenda, loadSession, saveSession, reextractSessionPDF, pollModelJob } from './api';
import { agendaSource } from './agendaProposals';
import type { AgendaDetectionRequest, AgendaDetectionResponse, SessionResponse, PdfAgendaExtractionResult } from './types';

vi.mock('./api', async (importOriginal) => ({
  ...await importOriginal<typeof import('./api')>(),
  listSessions: vi.fn(async () => ({ items: [], total: 0 })),
  checkBackendHealth: vi.fn(), loadSession: vi.fn(), saveSession: vi.fn(),
  getServerCapabilities: vi.fn(async () => ({ gemma_prose: true, gemma_system_prompt: null,
    max_upload_bytes: 4096, max_request_bytes: 16384 })),
  detectAgenda: vi.fn(), reextractSessionPDF: vi.fn(), pollModelJob: vi.fn(), listSpeakerProfiles: vi.fn(async () => []),
  getUpdateStatus: vi.fn(async () => ({
    enabled: false, auto_check: false, phase: 'idle', current: null, target: null,
    message: '', transcription_active: false, operation_id: null,
  })),
}));

function detection(input: AgendaDetectionRequest): AgendaDetectionResponse {
  const tops = input.tops!;
  return {
    tops, transcript: input.transcript, assignments: [0, tops.length - 1],
    llm: { enabled: true, source: 'request', status: 'success', timeout_seconds: 120,
      attempted_calls: 2, failed_calls: 0, failure_reasons: [], processing_complete: true, review_complete: true,
      provenance: {identities: tops.map((title, top_index) => ({title, top_index, top_id: `agenda:${top_index}`}))},
      line_results: input.transcript.map((line, index) => ({line_id: line.line_id!, index,
        top_ids: [`agenda:${index ? tops.length - 1 : 0}`], status: 'assigned', review_status: index ? 'agreed' : 'unresolved', reason: 'Modellprüfung', evidence: []})) },
    strategy: 'test', uncertain_count: 1, warnings: ['Grenze bitte prüfen.'],
    segments: [0, tops.length - 1].map((top_index, index) => ({
      top_index, top_title: tops[top_index]!, start_index: index, end_index: index,
      confidence: index ? 0.9 : 0.5, uncertain: index === 0,
      transition_type: 'explicit', reason: 'Aufruf', evidence_index: index,
      evidence_text: input.transcript[index]!.text,
    })),
  };
}

const extractedPdf: PdfAgendaExtractionResult = {
  tops: ['Schulbau', 'Neuer TOP'], metadata: {}, processing_complete: true,
  processing_mode: 'fast', review_status: 'skipped', review_required: true,
  document: { job_id: 'pdf-new', sha256: 'pdf-hash', page_count: 2 },
};

let stored: SessionResponse;
const draft = () => JSON.parse(localStorage.getItem('active-session-draft')!) as SessionResponse;
const assignments = () => draft().assignments;
async function reopen(view: ReturnType<typeof render>) {
  await waitFor(() => expect(stored.agenda_proposals).toEqual(draft().agenda_proposals));
  await waitFor(() => expect(stored.transcript).toEqual(draft().transcript));
  await waitFor(() => expect(stored.tops).toEqual(draft().tops));
  await waitFor(() => expect(stored.top_ids).toEqual(draft().top_ids));
  await waitFor(() => expect(stored.assignments).toEqual(assignments()));
  view.unmount();
  const next = render(<App />);
  await screen.findByRole('button', { name: 'Alle übernehmen' });
  return next;
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState(null, '', '/sessions/session-1');
  const tops = ['Haushalt', 'Schulbau'];
  const top_ids = ['top-a', 'top-b'];
  const transcript = [
    { line_id: 'line-a', speaker: 'S1', text: 'TOP 1 Haushalt.', start: 0, end: 2 },
    { line_id: 'line-b', speaker: 'S2', text: 'TOP 2 Schulbau.', start: 2, end: 4 },
  ];
  stored = {
    session_id: 'session-1', revision: 1, current_step: 2, tops, top_ids, transcript,
    assignments: [0, 1], speaker_names: { S1: 'Anna', S2: 'Ben' }, summaries: {},
    skipped_assignment: false,
    agenda_proposals: {
      version: 1, source: agendaSource(tops, top_ids, transcript),
      result: detection({ tops, transcript }),
    },
  };
  vi.mocked(checkBackendHealth).mockResolvedValue(true);
  vi.mocked(loadSession).mockImplementation(async () => structuredClone(stored));
  vi.mocked(saveSession).mockImplementation(async (payload) => {
    stored = { ...structuredClone(payload), session_id: 'session-1', revision: stored.revision! + 1 };
    return structuredClone(stored);
  });
  vi.mocked(detectAgenda).mockImplementation(async (input) => detection(input));
});

describe('agenda proposals across real editor state transitions', () => {
  it('keeps both accepted TOPs current for a joint source until an explicit single assignment', async () => {
    const user = userEvent.setup();
    const line = stored.transcript![0]!;
    stored.assignments = [null, 1];
    stored.agenda_proposals!.result.assignments = [null, 1];
    stored.agenda_proposals!.result.llm!.line_results![0]!.top_ids = ['agenda:0', 'agenda:1'];
    stored.summaries = { 0: 'Text A', 1: 'Text B' };
    stored.summary_states = {
      0: { top_id: 'top-a', status: 'ready', source_snapshot: [{ ...line, line_id: 'line-a' }] },
      1: { top_id: 'top-b', status: 'ready', source_snapshot: stored.transcript!.map(row => ({ ...row, line_id: row.line_id! })) },
    };
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Zum Protokoll' }));
    expect(screen.getByRole('button', { name: 'DOCX' })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: /Schulbau/ }));
    expect(screen.getByText('TOP 1 Haushalt.')).toBeVisible();
    await user.click(screen.getByRole('button', { name: /Zurück zur Transkriptprüfung/ }));
    await user.click(screen.getByText('TOP 1 Haushalt.'));
    expect(draft().summary_states![0]?.status).toBe('ready');
    expect(draft().summary_states![1]?.status).toBe('review_required');
  });

  it.each(['agenda', 'pdf'])('detaches and resumes the same %s job via history', async kind => {
    stored.processing_mode = 'fast';
    stored.has_pdf_source = true;
    const job = { job_id: kind + '-1', kind, state: 'running' as const };
    if (kind === 'agenda') stored.latest_agenda_job = job;
    else stored.latest_pdf_job = job;
    vi.mocked(pollModelJob).mockImplementationOnce(() => new Promise(() => {}))
      .mockResolvedValueOnce(kind === 'pdf' ? extractedPdf : detection({ tops: stored.tops, transcript: stored.transcript! }));
    render(<App />);
    await waitFor(() => expect(pollModelJob).toHaveBeenCalledTimes(1));
    const signal = vi.mocked(pollModelJob).mock.calls[0]![1]!;
    const navigate = (path: string) => act(() => {
      window.history.pushState(null, '', path);
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    navigate('/sessions');
    await waitFor(() => expect(signal.reason).toBe('detach'));
    navigate('/sessions/session-1');
    await waitFor(() => expect(pollModelJob).toHaveBeenCalledTimes(2));
    expect(vi.mocked(pollModelJob).mock.calls.map(([id]) => id)).toEqual([job.job_id, job.job_id]);
    if (kind === 'pdf') expect(await screen.findByRole('button', { name: 'TOP-Liste übernehmen' })).toBeVisible();
    else await waitFor(() => expect(draft().agenda_proposals?.job_id).toBe(job.job_id));
  });

  it('stops autosaving after server timestamp updates but still saves the next manual edit', async () => {
    stored.summary_states = { 0: { top_id: 'top-a', status: 'missing', updated_at: 1 } };
    vi.mocked(saveSession).mockImplementation(async payload => {
      stored = { ...structuredClone(payload), session_id: 'session-1', revision: stored.revision! + 1,
        summary_states: Object.fromEntries(Object.entries(payload.summary_states ?? {}).map(([key, value]) =>
          [key, { ...value, updated_at: Date.now() }])) };
      return structuredClone(stored);
    });
    render(<App />);
    await screen.findByRole('button', { name: 'Alle übernehmen' });
    await userEvent.click(screen.getByText('TOP 1 Haushalt.'));
    await waitFor(() => expect(saveSession).toHaveBeenCalled());
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 1700)); });
    const settled = vi.mocked(saveSession).mock.calls.length;
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 1700)); });
    expect(saveSession).toHaveBeenCalledTimes(settled);
    await userEvent.click(screen.getByText('TOP 2 Schulbau.'));
    await waitFor(() => expect(saveSession).toHaveBeenCalledTimes(settled + 1));
    expect(stored.assignments).toEqual(assignments());
  }, 15000);

  it.each([
    ['TOP hinzufügen', [0, 2]],
    ['TOP löschen', [null, 0]],
    ['TOP zusammenlegen', [0, 0]],
    ['TOP umbenennen', [0, 1]],
  ])('blocks historical indices after %s and retains uncertainty on reopening', async (action, expected) => {
    const user = userEvent.setup();
    let view = render(<App />);
    await screen.findByRole('button', { name: 'Alle übernehmen' });
    await user.click(screen.getByText('TOPs bearbeiten', { selector: 'summary' }));
    if (action === 'TOP zusammenlegen') {
      await user.click(screen.getByRole('button', { name: /Schulbau.*1 Zeilen/ }));
    }
    if (action === 'TOP umbenennen') {
      await user.clear(screen.getByLabelText('Ausgewählter TOP'));
      await user.type(screen.getByLabelText('Ausgewählter TOP'), 'Finanzen');
    }
    await user.click(screen.getByRole('button', { name: action as string }));
    expect(assignments()).toEqual(expected);
    expect(screen.getByRole('button', { name: 'Alle übernehmen' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Alle sicheren übernehmen' })).toBeDisabled();
    for (const button of screen.getAllByRole('button', { name: 'Übernehmen' })) {
      expect(button).toBeDisabled();
      await user.click(button);
    }
    await user.click(screen.getByRole('button', { name: 'Alle übernehmen' }));
    expect(assignments()).toEqual(expected);
    view = await reopen(view);
    expect(screen.getByRole('button', { name: 'Alle übernehmen' })).toBeDisabled();
    expect(screen.getByText(/2 Segmente, 1 unsicher/)).toBeInTheDocument();
    expect(screen.getByText(/Vorschläge sind veraltet/)).toBeInTheDocument();
    expect(detectAgenda).not.toHaveBeenCalled();
    view.unmount();
  });

  it('recalculates explicitly, preserves concurrent manual edits, permits deliberate reapply, saves and restores evidence', async () => {
    const user = userEvent.setup();
    let view = render(<App />);
    await screen.findByRole('button', { name: 'Alle übernehmen' });
    await user.click(screen.getByText('TOPs bearbeiten', { selector: 'summary' }));
    await user.click(screen.getByRole('button', { name: 'TOP hinzufügen' }));
    let resolve!: (value: AgendaDetectionResponse) => void;
    vi.mocked(detectAgenda).mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
    await user.click(screen.getByText('Tagesordnung und Vorschläge neu berechnen', { selector: 'summary' }));
    await user.click(screen.getByRole('button', { name: 'TOP-Zuordnung neu berechnen' }));
    await user.click(screen.getByText('TOP 1 Haushalt.'));
    expect(assignments()).toEqual([1, 2]);
    const request = vi.mocked(detectAgenda).mock.calls[0]![0];
    expect(request.preserveTranscriptStructure).toBe(true);
    await act(async () => resolve(detection(request)));
    expect(assignments()).toEqual([1, 2]);
    await user.click(screen.getByText('TOP 2 Schulbau.'));
    expect(assignments()).toEqual([1, 1]);
    await user.click(screen.getByRole('button', { name: 'Alle sicheren übernehmen' }));
    expect(assignments()).toEqual([1, 2]);
    expect(screen.queryByText(/Vorschläge sind veraltet/)).not.toBeInTheDocument();
    await user.click(screen.getAllByRole('button', { name: 'Übernehmen' })[0]!);
    expect(assignments()).toEqual([0, 2]);
    await user.click(screen.getByText('TOP 1 Haushalt.'));
    expect(assignments()).toEqual([null, 2]);
    await user.click(screen.getByRole('button', { name: 'Alle übernehmen' }));
    expect(assignments()).toEqual([0, 2]);
    view = await reopen(view);
    expect(screen.getByRole('button', { name: 'Alle übernehmen' })).toBeEnabled();
    expect(screen.getByText('Grenze bitte prüfen.')).toBeInTheDocument();
    expect(screen.getByText(/2 Segmente, 1 unsicher/)).toBeInTheDocument();

    await user.click(screen.getAllByRole('button', { name: 'Bearbeiten' })[0]!);
    await user.clear(screen.getByLabelText('Transkriptzeile 1 korrigieren'));
    await user.type(screen.getByLabelText('Transkriptzeile 1 korrigieren'), 'Text korrigiert.');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(screen.getByRole('button', { name: 'Alle übernehmen' })).toBeDisabled();
    expect(assignments()).toEqual([0, 2]);
    await reopen(view);
    expect(screen.getByRole('button', { name: 'Alle übernehmen' })).toBeDisabled();
    expect(screen.getByText(/2 Segmente, 1 unsicher/)).toBeInTheDocument();
    expect(stored.agenda_proposals!.source!.transcript[0]!.text).toBe('TOP 1 Haushalt.');
    expect(stored.transcript![0]!.text).toBe('Text korrigiert.');
  });

  it('rejects a late result after transcript splitting and preserves the old warning', async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole('button', { name: 'Alle übernehmen' });
    let resolve!: (value: AgendaDetectionResponse) => void;
    vi.mocked(detectAgenda).mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
    await user.click(screen.getByText('Tagesordnung und Vorschläge neu berechnen', { selector: 'summary' }));
    await user.click(screen.getByRole('button', { name: 'TOP-Zuordnung neu berechnen' }));
    const request = vi.mocked(detectAgenda).mock.calls[0]![0];
    await user.click(screen.getAllByRole('button', { name: 'Bearbeiten' })[0]!);
    await user.clear(screen.getByLabelText('Transkriptzeile 1 korrigieren'));
    await user.type(screen.getByLabelText('Transkriptzeile 1 korrigieren'), 'Teil eins{enter}Teil zwei');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(assignments()).toEqual([0, 0, 1]);
    const ids = draft().transcript!.map((line) => line.line_id);
    expect(ids[0]).toBe('line-a');
    expect(new Set(ids).size).toBe(3);
    await act(async () => resolve(detection(request)));
    expect(screen.getByText(/während der Erkennung geändert/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Alle übernehmen' })).toBeDisabled();
    expect(screen.getByText(/2 Segmente, 1 unsicher/)).toBeInTheDocument();
    expect(assignments()).toEqual([0, 0, 1]);
  });

  it('keeps manual corrections and old evidence when recalculation fails', async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole('button', { name: 'Alle übernehmen' });
    await user.click(screen.getByText('TOP 1 Haushalt.'));
    const original = draft().agenda_proposals;
    vi.mocked(detectAgenda).mockRejectedValueOnce(new Error('Zeitlimit'));
    await user.click(screen.getByText('Tagesordnung und Vorschläge neu berechnen', { selector: 'summary' }));
    await user.click(screen.getByRole('button', { name: 'TOP-Zuordnung neu berechnen' }));
    await screen.findByText(/Zeitlimit/);
    expect(assignments()).toEqual([null, 1]);
    expect(draft().agenda_proposals).toEqual(original);
    expect(screen.getByRole('button', { name: 'Alle übernehmen' })).toBeEnabled();
  });

  it('does not attach an in-flight result to a newly opened session', async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole('button', { name: 'Alle übernehmen' });
    let resolve!: (value: AgendaDetectionResponse) => void;
    vi.mocked(detectAgenda).mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
    await user.click(screen.getByText('Tagesordnung und Vorschläge neu berechnen', { selector: 'summary' }));
    await user.click(screen.getByRole('button', { name: 'TOP-Zuordnung neu berechnen' }));
    const request = vi.mocked(detectAgenda).mock.calls[0]![0];
    vi.mocked(loadSession).mockResolvedValueOnce({ ...stored, session_id: 'session-2', agenda_proposals: null });
    act(() => {
      window.history.pushState(null, '', '/sessions/session-2');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await screen.findByText(/Unsicherheiten sind unbekannt/);
    await act(async () => resolve(detection(request)));
    expect(screen.getByText(/Unsicherheiten sind unbekannt/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Alle übernehmen' })).toBeDisabled();
    expect(draft().agenda_proposals).toBeNull();
  });

  it('invalidates after joining transcript lines and restores the old uncertainty', async () => {
    const user = userEvent.setup();
    const view = render(<App />);
    await screen.findByRole('button', { name: 'Alle übernehmen' });
    await user.click(screen.getByText('TOP 1 Haushalt.'));
    await user.click(screen.getByText('Zeilen und Segmente bearbeiten', { selector: 'summary' }));
    await user.click(screen.getByRole('button', { name: 'Zeile mit nächster verbinden' }));
    expect(draft().transcript).toHaveLength(1);
    expect(draft().transcript![0]!.line_id).toBe('line-a');
    expect(assignments()).toEqual([null]);
    expect(screen.getByRole('button', { name: 'Alle übernehmen' })).toBeDisabled();
    await reopen(view);
    expect(screen.getByText(/2 Segmente, 1 unsicher/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Alle übernehmen' })).toBeDisabled();
  });

  it('shows unknown uncertainty for old sessions without detection evidence', async () => {
    stored.agenda_proposals = null;
    render(<App />);
    await screen.findByText(/Unsicherheiten sind unbekannt/);
    expect(screen.getByRole('button', { name: 'Alle übernehmen' })).toBeDisabled();
    expect(detectAgenda).not.toHaveBeenCalled();
  });

  it('does not restore old summary indices when a save finishes after TOP insertion', async () => {
    stored.summaries = { 0: 'Haushaltstext', 1: 'Schulbautext' };
    let resolve!: (value: SessionResponse) => void;
    vi.mocked(saveSession).mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole('button', { name: 'Alle übernehmen' });
    await user.click(screen.getByText('TOP 1 Haushalt.'));
    await waitFor(() => expect(saveSession).toHaveBeenCalled());
    const submitted = structuredClone(vi.mocked(saveSession).mock.calls[0]![0]);
    await user.click(screen.getByText('TOPs bearbeiten', { selector: 'summary' }));
    await user.click(screen.getByRole('button', { name: 'TOP hinzufügen' }));
    expect(draft().summaries).toEqual({ 0: 'Haushaltstext', 2: 'Schulbautext' });
    await act(async () => resolve({ ...submitted, session_id: 'session-1', revision: 2 }));
    expect(draft().top_ids).toEqual(['top-a', expect.any(String), 'top-b']);
    expect(draft().summaries).toEqual({ 0: 'Haushaltstext', 2: 'Schulbautext' });
    expect(screen.getByRole('button', { name: 'Alle übernehmen' })).toBeDisabled();
  });

  it.each(['uncertain', 'stale', 'missing', 'warning'] as const)('retains %s review status when restoring from the start screen', async (condition) => {
    stored.summaries = { 0: 'Haushaltstext', 1: 'Schulbautext' };
    if (condition === 'missing') stored.agenda_proposals = null;
    if (condition === 'stale') stored.tops = ['Finanzen', 'Schulbau'];
    if (condition === 'warning') {
      stored.agenda_proposals!.result.uncertain_count = 0;
      stored.agenda_proposals!.result.segments.forEach((segment) => { segment.uncertain = false; });
    }
    localStorage.setItem('active-session-id', stored.session_id);
    window.history.replaceState(null, '', '/');
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: /letzte sitzung fortsetzen/i }));
    expect(await screen.findByRole('heading', { name: 'Transkript prüfen' })).toBeVisible();
    const reviewHint = {
      uncertain: /2 Segmente, 1 unsicher/,
      stale: /Vorschläge sind veraltet/,
      missing: /Unsicherheiten sind unbekannt/,
      warning: /Grenze bitte prüfen/,
    }[condition];
    if (condition === 'warning') {
      expect(screen.getByText(reviewHint)).not.toBeVisible();
      await user.click(screen.getByText('Prüfhinweise (1)'));
    }
    expect(screen.getByText(reviewHint)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Zum Protokoll' })).toBeEnabled();
  });
});

it('extracts the PDF separately, shows progress and preserves edits until deliberate acceptance', async () => {
  stored.has_pdf_source = true;
  stored.processing_mode = 'fast';
  stored.summaries = { 0: 'Haushaltstext', 1: 'Schulbautext' };
  let resolve!: (value: PdfAgendaExtractionResult) => void;
  vi.mocked(reextractSessionPDF).mockImplementationOnce(async (_id, options) => {
    options.onStatus?.({ job_id: 'pdf-new', kind: 'pdf', state: 'running', progress: { page: 1, total_pages: 2 } });
    return new Promise(done => { resolve = done; });
  });
  render(<App />);
  await userEvent.click(await screen.findByText('Tagesordnung und Vorschläge neu berechnen', { selector: 'summary' }));
  await userEvent.click(screen.getByRole('button', { name: 'TOPs aus PDF neu extrahieren' }));
  expect(reextractSessionPDF).toHaveBeenCalledWith('session-1', expect.objectContaining({ processingMode: 'fast' }));
  expect(screen.getByText('PDF-Seite 1 von 2')).toBeInTheDocument();
  expect(screen.getByRole('progressbar', { name: 'PDF-Extraktion: Fortschritt' })).not.toHaveAttribute('aria-valuenow');
  expect(screen.getByRole('button', { name: 'TOP-Zuordnung neu berechnen' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'PDF-Extraktion abbrechen' })).toBeEnabled();
  await act(async () => resolve(extractedPdf));
  expect(draft().tops).toEqual(['Haushalt', 'Schulbau']);
  expect(assignments()).toEqual([0, 1]);
  expect(detectAgenda).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: 'TOP-Liste übernehmen' }));
  expect(draft().tops).toEqual(['Schulbau', 'Neuer TOP']);
  expect(draft().top_ids).toEqual(['top-b', expect.any(String)]);
  expect(assignments()).toEqual([null, 0]);
  expect(draft().summaries).toEqual({ 0: 'Schulbautext' });
  expect(draft().pdf_source_job_id).toBe('pdf-new');
  expect(draft().agenda_proposals).toBeNull();
});

it('restores PDF and agenda results after reload without starting new model work', async () => {
  stored.processing_mode = 'fast';
  stored.has_pdf_source = true;
  stored.latest_pdf_job = { job_id: 'pdf-new', kind: 'pdf', state: 'review_required', result: extractedPdf };
  const result = detection({ tops: stored.tops, transcript: stored.transcript! });
  stored.latest_agenda_job = { job_id: 'agenda-new', kind: 'agenda', state: 'completed', result,
    source: { tops: stored.tops, top_ids: stored.top_ids!, transcript: stored.transcript!, processing_mode: 'fast' } };
  vi.mocked(pollModelJob).mockImplementation(async id => id === 'pdf-new' ? extractedPdf : result);
  render(<App />);
  expect(await screen.findByRole('button', { name: 'TOP-Liste übernehmen' })).toBeEnabled();
  await waitFor(() => expect(draft().agenda_proposals?.job_id).toBe('agenda-new'));
  expect(pollModelJob).toHaveBeenCalledTimes(2);
  expect(detectAgenda).not.toHaveBeenCalled();
  expect(reextractSessionPDF).not.toHaveBeenCalled();
  expect(assignments()).toEqual([0, 1]);
});

it('keeps existing TOPs when PDF processing fails and shows the failure', async () => {
  stored.has_pdf_source = true;
  vi.mocked(reextractSessionPDF).mockRejectedValueOnce(new Error('PDF-Modell nicht erreichbar'));
  render(<App />);
  await userEvent.click(await screen.findByText('Tagesordnung und Vorschläge neu berechnen', { selector: 'summary' }));
  await userEvent.click(screen.getByRole('button', { name: 'TOPs aus PDF neu extrahieren' }));
  expect(await screen.findByText('PDF-Modell nicht erreichbar')).toBeInTheDocument();
  expect(draft().tops).toEqual(['Haushalt', 'Schulbau']);
  expect(screen.queryByRole('button', { name: 'TOP-Liste übernehmen' })).not.toBeInTheDocument();
});

it('retains an incomplete Slow PDF as an explicitly adoptable draft with open questions', async () => {
  stored.has_pdf_source = true;
  stored.processing_mode = 'slow';
  const result: PdfAgendaExtractionResult = { ...extractedPdf, processing_mode: 'slow',
    processing_complete: false, review_status: 'pending', contract_version: 'page-evidence-v3',
    document: { job_id: 'pdf-new', sha256: 'pdf-hash', page_count: 2, url: '/api/model-jobs/pdf-new/documents/pdf-hash' },
    items: [{ id: 'a', title: 'Schulbau', number: null, section: null, kind: 'agenda', parent_id: null,
      sources: [{ page: 1, quote: null }] }],
    review_questions: [{ kind: 'unclear', item_ids: [], pages: [1], description: 'Bitte Originalseite prüfen' }],
  };
  vi.mocked(reextractSessionPDF).mockResolvedValueOnce(result);
  render(<App />);
  await userEvent.click(await screen.findByText('Tagesordnung und Vorschläge neu berechnen', { selector: 'summary' }));
  await userEvent.click(screen.getByRole('button', { name: 'TOPs aus PDF neu extrahieren' }));
  const apply = await screen.findByRole('button', { name: 'TOP-Entwurf übernehmen – Prüfung offen' });
  expect(draft().tops).toEqual(['Haushalt', 'Schulbau']);
  expect(screen.getByText(/Bitte Originalseite prüfen/)).toBeInTheDocument();
  await userEvent.click(apply);
  expect(draft().tops).toEqual(result.tops);
  expect(draft().pdf_source_job_id).toBe('pdf-new');
  expect(screen.getByText(/Dieser Entwurf ist nicht vollständig bestätigt/)).toBeInTheDocument();
});

it('appends independently detected points while preserving existing IDs and manual assignments', async () => {
  vi.mocked(detectAgenda).mockImplementation(async input => {
    const result = detection(input);
    result.tops = [...input.tops!, 'Zusätzliche Beratung'];
    result.assignments = [0, 2];
    result.llm = { enabled: true, source: 'request', timeout_seconds: 120, status: 'success',
      attempted_calls: 6, failed_calls: 0, failure_reasons: [],
      provenance: { identities: [{ top_id: 'new-top', top_index: 2, title: 'Zusätzliche Beratung' }] } };
    return result;
  });
  render(<App />);
  await userEvent.click(await screen.findByText('Tagesordnung und Vorschläge neu berechnen', { selector: 'summary' }));
  const button = screen.getByRole('button', { name: 'TOP-Zuordnung neu berechnen' });
  await userEvent.click(button);
  await waitFor(() => expect(draft().tops).toEqual(['Haushalt', 'Schulbau', 'Zusätzliche Beratung']));
  expect(draft().top_ids).toEqual(['top-a', 'top-b', 'new-top']);
  expect(assignments()).toEqual([0, 1]);
  expect(draft().agenda_proposals?.result.assignments).toEqual([0, 2]);
});

it('restores fixed agenda order and passes it to later reassignment', async () => {
  stored.enforce_top_order = true;
  render(<App />);
  await screen.findByRole('heading', { name: 'Transkript prüfen' });
  await userEvent.click(screen.getByRole('button', { name: 'Einstellungen' }));
  expect(await screen.findByRole('checkbox', { name: /Feste TOP-Reihenfolge erzwingen/ })).toBeChecked();
  await userEvent.click(screen.getByRole('button', { name: 'Einstellungen schließen' }));
  await userEvent.click(screen.getByText('Tagesordnung und Vorschläge neu berechnen', { selector: 'summary' }));
  await userEvent.click(screen.getByRole('button', { name: 'TOP-Zuordnung neu berechnen' }));
  expect(detectAgenda).toHaveBeenCalledWith(expect.objectContaining({ enforceTopOrder: true }));
  await waitFor(() => expect(draft().agenda_proposals?.source?.enforce_top_order).toBe(true));
});
