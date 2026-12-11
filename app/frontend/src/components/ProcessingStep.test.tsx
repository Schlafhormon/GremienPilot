import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import type { PipelineJob } from '../types';
import ModelJobStatus from './ModelJobStatus';
import ProcessingStep from './ProcessingStep';

afterEach(cleanup);

const queued: PipelineJob = {
  pipeline_id: 'pipeline', progress: 5, stage: 'upload', status: 'pending', warnings: [],
};

it('shows preparation, then upload and the confirmed queue without a percentage', () => {
  const onCancel = vi.fn();
  const { rerender } = render(<ProcessingStep onCancel={onCancel} />);
  expect(screen.getByRole('status')).toHaveTextContent('Sitzung wird vorbereitet');
  expect(screen.queryByRole('button', { name: 'Abbrechen' })).not.toBeInTheDocument();

  rerender(<ProcessingStep startPhase="uploading" onCancel={onCancel} />);
  expect(screen.getByRole('status')).toHaveTextContent('Dateien werden hochgeladen');
  expect(screen.queryByText(/Transkription|verschriftlicht/)).not.toBeInTheDocument();

  rerender(<ProcessingStep pipeline={queued} onCancel={onCancel} />);
  expect(screen.getByRole('status')).toHaveTextContent('Verarbeitung wartet');
  expect(screen.getByText(/Die Dateien sind hochgeladen/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Abbrechen' })).toBeEnabled();

  rerender(<ProcessingStep pipeline={{ ...queued, status: 'processing', stage: 'transcribe', progress: 15 }} onCancel={onCancel} />);
  expect(screen.getByRole('status')).toHaveTextContent('Audio wird transkribiert');
  expect(screen.queryByText(/\d+\s*%/)).not.toBeInTheDocument();
});

it('shows the restored phase and counters and leaves earlier-phase details out', () => {
  const agenda: PipelineJob = { ...queued, status: 'processing', stage: 'agenda_detect', progress: 72, execution: {
    job_id: 'pipeline', kind: 'pipeline', state: 'running',
    progress: { page: 2, total_pages: 4, phase: 'loading', pdf_phase: 'pdf_review' },
  }};
  const { rerender } = render(<ProcessingStep pipeline={agenda} />);
  expect(screen.getByRole('status')).toHaveTextContent('Tagesordnung und Zuordnungen werden ermittelt');
  expect(screen.getByText('PDF-Seite 2 von 4 wird geprüft')).toBeInTheDocument();

  rerender(<ProcessingStep pipeline={{ ...agenda, stage: 'summarize', progress: 82 }} />);
  expect(screen.getByRole('status')).toHaveTextContent('Protokollentwurf wird erstellt');
  expect(screen.queryByText(/PDF-Seite/)).not.toBeInTheDocument();
});

it('retains the last reported step and source when processing fails', async () => {
  const user = userEvent.setup();
  const onReturn = vi.fn();
  render(<ProcessingStep onReturn={onReturn} pipeline={{
    ...queued, status: 'failed', stage: 'agenda_detect', progress: 72,
    error: 'Zeitüberschreitung bei der TOP-Zuordnung.', warnings: ['Die Zuordnung ist unvollständig.'],
    execution: { job_id: 'pipeline', kind: 'pipeline', state: 'failed',
      documents: [{ sha256: 'intact' }, { sha256: 'deleted', deleted_at: 10 }],
      progress: { agenda_phase: 'primary:context' } },
  }} />);

  expect(screen.getByRole('status')).toHaveTextContent('Verarbeitung technisch unvollständig');
  expect(screen.getByText(/Letzter gemeldeter Schritt · TOP-Erkennung und Zuordnung/)).toBeInTheDocument();
  expect(screen.getByRole('alert')).toHaveTextContent('Zeitüberschreitung bei der TOP-Zuordnung.');
  expect(screen.getByText('Die Zuordnung ist unvollständig.')).toBeInTheDocument();
  await user.click(screen.getByText('Details zur Verarbeitung'));
  expect(screen.getByText(/Transkript wird für die TOP-Zuordnung aufbereitet/)).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Originaleinladung öffnen' })).toHaveAttribute('href', expect.stringContaining('/documents/intact'));
  await user.click(screen.getByRole('button', { name: 'Zur Sitzung' }));
  expect(onReturn).toHaveBeenCalledOnce();
});

it('shows the correct action for a start or status error', async () => {
  const user = userEvent.setup();
  const onReturn = vi.fn();
  const onRetryStatus = vi.fn();
  const { rerender } = render(<ProcessingStep onReturn={onReturn} issue={{ kind: 'start', message: 'Datei ungültig' }} />);
  expect(screen.getByRole('status')).toHaveTextContent('Verarbeitung konnte nicht gestartet werden');
  expect(screen.getByRole('alert')).toHaveTextContent('Datei ungültig');
  await user.click(screen.getByRole('button', { name: 'Zurück zum Upload' }));
  expect(onReturn).toHaveBeenCalledOnce();

  rerender(<ProcessingStep pipeline={queued} onRetryStatus={onRetryStatus} issue={{ kind: 'status', message: 'Status nicht erreichbar' }} />);
  expect(screen.getByRole('status')).toHaveTextContent('Verarbeitungsstatus nicht verfügbar');
  await user.click(screen.getByRole('button', { name: 'Status erneut abrufen' }));
  expect(onRetryStatus).toHaveBeenCalledOnce();
});

it('distinguishes cancellation in progress from a confirmed cancellation', () => {
  const onCancel = vi.fn();
  const { rerender } = render(<ProcessingStep pipeline={queued} onCancel={onCancel} cancelling />);
  expect(screen.getByRole('status')).toHaveTextContent('Verarbeitung wird abgebrochen');
  expect(screen.getByRole('button', { name: 'Abbrechen' })).toBeDisabled();

  rerender(<ProcessingStep pipeline={{ ...queued, status: 'cancelled' }} onCancel={onCancel} onReturn={vi.fn()} />);
  expect(screen.getByRole('status')).toHaveTextContent('Verarbeitung abgebrochen');
  expect(screen.queryByRole('button', { name: 'Abbrechen' })).not.toBeInTheDocument();
});

it('only reports measured line counts for a model job and does not infer a total percentage', () => {
  const job = { job_id: 'agenda', kind: 'agenda', state: 'running' as const };
  const { rerender } = render(<ModelJobStatus title="TOP-Zuordnung" busy job={job} />);
  expect(screen.queryByText(/Transkriptzeilen verarbeitet/)).not.toBeInTheDocument();

  const progress = { total_lines: 20, processed_lines: 5 };
  rerender(<ModelJobStatus title="TOP-Zuordnung" busy job={{ ...job, progress }} />);
  expect(screen.getByText('5 von 20 Transkriptzeilen verarbeitet')).toBeInTheDocument();
  expect(screen.getByRole('progressbar')).not.toHaveAttribute('aria-valuenow');

  rerender(<ModelJobStatus title="TOP-Zuordnung" busy={false} job={{ ...job, state: 'review_required', progress }} />);
  expect(screen.getByRole('status')).toHaveTextContent('Ergebnis bitte prüfen.');
  expect(screen.getByText('5 von 20 Transkriptzeilen verarbeitet')).toBeInTheDocument();
  expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
});
