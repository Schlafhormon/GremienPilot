import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { deleteSession, listSessions } from '../api';
import SessionHistory from './SessionHistory';

vi.mock('../api', () => ({
  listSessions: vi.fn(),
  deleteSession: vi.fn(),
}));

describe('SessionHistory', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.clearAllMocks();
    vi.mocked(listSessions).mockResolvedValue({
      items: [
        {
          session_id: 'session-1',
          title: 'Haushaltsausschuss',
          committee: 'Finanzausschuss',
          meeting_date: '2026-07-13',
          status: 'ready',
          current_step: 3,
          revision: 2,
          created_at: 1783900000,
          updated_at: 1783903600,
          top_count: 5,
          transcript_line_count: 42,
          summary_count: 5,
          audio_available: true,
          pipeline_status: 'completed',
          pipeline_progress: 100,
        },
      ],
      total: 1,
      limit: 20,
      offset: 0,
    });
  });

  it('lists shared sessions and opens the selected entry', async () => {
    const onOpen = vi.fn();
    const user = userEvent.setup();
    render(<SessionHistory onOpen={onOpen} onNewSession={vi.fn()} />);

    expect(await screen.findByText('Haushaltsausschuss')).toBeInTheDocument();
    expect(screen.getByText('Finanzausschuss')).toBeInTheDocument();
    expect(screen.getAllByText('Protokoll vorbereitet')).toHaveLength(2);
    expect(screen.getByText('42 Transkriptzeilen')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Öffnen' }));
    expect(onOpen).toHaveBeenCalledWith('session-1');
  });

  it('passes search terms to the shared history endpoint', async () => {
    const user = userEvent.setup();
    render(<SessionHistory onOpen={vi.fn()} onNewSession={vi.fn()} />);
    await screen.findByText('Haushaltsausschuss');

    await user.type(screen.getByRole('searchbox', { name: 'Suchen' }), 'Finanzen');
    await user.click(screen.getByRole('button', { name: 'Suchen' }));

    expect(listSessions).toHaveBeenLastCalledWith(
      expect.objectContaining({ query: 'Finanzen' })
    );
  });

  it('deletes a session after confirmation and removes it from the list', async () => {
    localStorage.setItem('active-session-id', 'session-1');
    localStorage.setItem('active-pipeline-id', 'p1');
    localStorage.setItem('active-session-draft', JSON.stringify({ session_id: 'session-1', pipeline_id: 'p1' }));
    sessionStorage.setItem('gremienpilot-pending:session-1', '{}');
    sessionStorage.setItem('gremienpilot-pending:session-2', 'other');
    localStorage.setItem('llm-settings', 'keep');
    const user = userEvent.setup();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    vi.mocked(deleteSession).mockResolvedValue(undefined);
    render(<SessionHistory onOpen={vi.fn()} onNewSession={vi.fn()} />);
    await screen.findByText('Haushaltsausschuss');

    await user.click(screen.getByRole('button', { name: 'Löschen' }));

    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('Haushaltsausschuss'));
    expect(deleteSession).toHaveBeenCalledExactlyOnceWith('session-1');
    await waitFor(() => expect(screen.queryByText('Haushaltsausschuss')).not.toBeInTheDocument());
    expect(localStorage.getItem('active-session-id')).toBeNull();
    expect(localStorage.getItem('active-session-draft')).toBeNull();
    expect(localStorage.getItem('active-pipeline-id')).toBeNull();
    expect(sessionStorage.getItem('gremienpilot-pending:session-1')).toBeNull();
    expect(sessionStorage.getItem('gremienpilot-pending:session-2')).toBe('other');
    expect(localStorage.getItem('llm-settings')).toBe('keep');
    confirm.mockRestore();
  });

  it('keeps the session when the deletion is not confirmed', async () => {
    const user = userEvent.setup();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(<SessionHistory onOpen={vi.fn()} onNewSession={vi.fn()} />);
    await screen.findByText('Haushaltsausschuss');

    await user.click(screen.getByRole('button', { name: 'Löschen' }));

    expect(deleteSession).not.toHaveBeenCalled();
    expect(screen.getByText('Haushaltsausschuss')).toBeInTheDocument();
    confirm.mockRestore();
  });

  it('shows the server error and keeps the session when deletion fails', async () => {
    const user = userEvent.setup();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    vi.mocked(deleteSession).mockRejectedValue(
      new Error('Sitzung wird noch verarbeitet. Bitte zuerst abbrechen.')
    );
    render(<SessionHistory onOpen={vi.fn()} onNewSession={vi.fn()} />);
    await screen.findByText('Haushaltsausschuss');

    await user.click(screen.getByRole('button', { name: 'Löschen' }));

    expect(await screen.findByText('Sitzung wird noch verarbeitet. Bitte zuerst abbrechen.')).toBeInTheDocument();
    expect(screen.getByText('Haushaltsausschuss')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Löschen' })).toBeEnabled();
    confirm.mockRestore();
  });
});


it('shows failed phase and retained artifacts even when summaries exist', async () => {
  vi.mocked(listSessions).mockResolvedValue({ items: [{ session_id: 'failed', title: 'Synthetic',
    status: 'failed', committee: '', meeting_date: '', revision: 1, created_at: 1, updated_at: 1,
    top_count: 2, transcript_line_count: 42, summary_count: 2, audio_available: true,
    pipeline_stage: 'agenda_detect', pipeline_error: 'PDF-Prüfung offen' }], total: 1, limit: 20, offset: 0 });
  render(<SessionHistory onOpen={vi.fn()} onNewSession={vi.fn()} />);
  expect(await screen.findByText(/Verarbeitung fehlgeschlagen · Phase: PDF-/)).toBeInTheDocument();
  expect(screen.getByText('42 Transkriptzeilen')).toBeInTheDocument();
  expect(screen.getByText(/Gespeicherte Ergebnisse bleiben erhalten/)).toBeInTheDocument();
});
