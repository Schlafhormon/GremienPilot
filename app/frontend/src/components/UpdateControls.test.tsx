import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import useAppUpdates from '../hooks/useAppUpdates';
import type { UpdateStatus } from '../types';
import { UpdateOverlay, UpdateSettings } from './UpdateControls';

const idle: UpdateStatus = {
  enabled: true, auto_check: false, phase: 'idle', current: 'v1', target: null,
  message: '', transcription_active: false, operation_id: null,
};
const available: UpdateStatus = { ...idle, phase: 'available', target: 'v2', operation_id: 'check-1' };
const updating: UpdateStatus = { ...available, phase: 'updating', operation_id: 'apply-1' };
const succeeded: UpdateStatus = { ...updating, phase: 'succeeded', current: 'v2' };
const reload = vi.fn();

function UpdateHarness({ transcriptionStarting = false }: { transcriptionStarting?: boolean }) {
  const updates = useAppUpdates(transcriptionStarting, reload);
  return (
    <>
      <UpdateSettings updates={updates} />
      <UpdateOverlay updates={updates} />
    </>
  );
}

function mockServer(initial: UpdateStatus = idle) {
  let state = initial;
  const calls = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async url => {
    if (url.endsWith('/check') || url.endsWith('/check?automatic=true')) {
      state = { ...available, auto_check: state.auto_check };
    } else if (url.endsWith('/apply')) {
      state = updating;
    }
    return Response.json(state);
  });
  vi.stubGlobal('fetch', calls);
  return { calls, set: (status: UpdateStatus) => { state = status; } };
}

const settings = () => within(screen.getByRole('region', { name: 'Software-Updates' }));
const hint = () => within(screen.getByRole('complementary', { name: 'Update-Hinweis' }));
const refresh = () => act(async () => { window.dispatchEvent(new Event('online')); });

beforeEach(() => {
  reload.mockClear();
  sessionStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('Software-Updates', () => {
  it('checks automatically once on arrival and keeps a dismissed update available in settings', async () => {
    const user = userEvent.setup();
    const server = mockServer({ ...idle, auto_check: true });
    render(<StrictMode><UpdateHarness /></StrictMode>);

    await screen.findByRole('complementary', { name: 'Update-Hinweis' });
    expect(server.calls.mock.calls.filter(([url]) => url.endsWith('/check?automatic=true'))).toHaveLength(1);
    expect(server.calls).toHaveBeenCalledWith('/api/updates/check?automatic=true', expect.objectContaining({
      method: 'POST', headers: { 'X-GremienPilot-Update': '1' },
    }));
    expect(server.calls).toHaveBeenCalledWith('/api/updates/status', expect.not.objectContaining({ method: 'POST' }));
    expect(server.calls.mock.calls.some(([url]) => url.endsWith('/apply'))).toBe(false);

    await user.click(hint().getByRole('button', { name: 'Update-Hinweis schließen' }));
    await refresh();
    expect(screen.queryByRole('complementary', { name: 'Update-Hinweis' })).toBeNull();
    expect(settings().getByRole('button', { name: 'Update installieren' })).toBeEnabled();
  });

  it('allows manual search when the automatic check is disabled', async () => {
    const user = userEvent.setup();
    const server = mockServer();
    render(<UpdateHarness />);

    await user.click(await settings().findByRole('button', { name: 'Nach Updates suchen' }));
    expect(await screen.findByRole('heading', { name: 'Update verfügbar' })).toBeVisible();
    expect(server.calls.mock.calls.some(([url]) => url.includes('automatic=true'))).toBe(false);
    expect(server.calls).toHaveBeenCalledWith('/api/updates/check', expect.objectContaining({
      method: 'POST', headers: { 'X-GremienPilot-Update': '1' },
    }));
  });

  it('abbreviates commit hashes in the update hint and keeps the full version in settings', async () => {
    const target = 'ab12345cdef678901234567890abcdef12345678';
    const server = mockServer({ ...available, target });
    render(<UpdateHarness />);

    await screen.findByRole('complementary', { name: 'Update-Hinweis' });
    expect(hint().getByTitle(target)).toHaveTextContent(/^ab12345$/);
    expect(hint().getByRole('status')).toHaveTextContent('Version ab12345 kann installiert werden.');
    expect(settings().getByText(target)).toBeVisible();
    const replacement = 'b'.repeat(40);
    server.set({ ...available, target: replacement });
    server.calls.mockResolvedValueOnce(Response.json({ detail: 'Ziel geändert.' }, { status: 409 }));
    await userEvent.click(hint().getByRole('button', { name: 'Update installieren' }));
    expect(await hint().findByRole('alert')).toHaveTextContent('Ziel geändert.');
    expect(await settings().findByText(replacement)).toBeVisible();
    await userEvent.click(settings().getByRole('button', { name: 'Update installieren' }));
    const bodies = server.calls.mock.calls.filter(([url]) => url.endsWith('/apply'))
      .map(([, request]) => JSON.parse(String(request?.body)));
    expect(bodies).toEqual([{ target_sha: target }, { target_sha: replacement }]);
  });

  it('leaves the app usable when self-updates are disabled', async () => {
    const server = mockServer({ ...available, enabled: false, auto_check: false, message: 'Eine Aktualisierung ist verfügbar.' });
    render(<UpdateHarness />);

    expect(await settings().findByText('Updates sind deaktiviert.')).toBeVisible();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(server.calls).toHaveBeenCalledTimes(1);
  });

  it('blocks both install buttons for a local upload and for a server-reported transcription', async () => {
    const server = mockServer(available);
    const view = render(<UpdateHarness transcriptionStarting />);
    const action = 'Update installieren';

    await screen.findByRole('complementary', { name: 'Update-Hinweis' });
    expect(settings().getByRole('button', { name: action })).toBeDisabled();
    expect(hint().getByRole('button', { name: action })).toBeDisabled();
    server.set({ ...available, transcription_active: true });
    await refresh();
    view.rerender(<UpdateHarness />);
    expect(settings().getByRole('button', { name: action })).toBeDisabled();
    expect(hint().getByRole('button', { name: action })).toBeDisabled();
    server.set(available);
    await refresh();
    expect(settings().getByRole('button', { name: action })).toBeEnabled();
    expect(hint().getByRole('button', { name: action })).toBeEnabled();
    expect(server.calls.mock.calls.some(([url]) => url.endsWith('/apply'))).toBe(false);
  });

  it('keeps the modal open after an interrupted install response and reloads just once after success', async () => {
    const user = userEvent.setup();
    const server = mockServer(available);
    const view = render(<UpdateHarness />);
    await screen.findByRole('complementary', { name: 'Update-Hinweis' });
    server.calls.mockRejectedValueOnce(new TypeError('Connection closed'))
      .mockRejectedValueOnce(new TypeError('Connection closed'));

    await user.click(hint().getByRole('button', { name: 'Update installieren' }));
    const dialog = screen.getByRole('dialog', { name: 'Update wird installiert' });
    expect(dialog).toHaveAttribute('open');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(within(dialog).getByRole('heading')).toHaveFocus();
    expect(fireEvent(dialog, new Event('cancel', { cancelable: true }))).toBe(false);
    expect(within(dialog).getByText(/Verbindung.*wiederhergestellt/)).toBeVisible();
    expect(server.calls).toHaveBeenCalledWith('/api/updates/apply', expect.objectContaining({
      method: 'POST', headers: { 'X-GremienPilot-Update': '1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ target_sha: available.target }),
    }));
    expect(reload).not.toHaveBeenCalled();

    server.set(updating);
    await refresh();
    expect(dialog).toHaveAttribute('open');
    server.set(succeeded);
    await refresh();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('dialog', { name: 'Update abgeschlossen' })).toBeVisible();

    view.unmount();
    render(<UpdateHarness />);
    await waitFor(() => expect(settings().getByText('v2')).toBeVisible());
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('polls for updates from other clients and closes the modal after failure with a retry', async () => {
    vi.useFakeTimers();
    const server = mockServer(idle);
    render(<UpdateHarness />);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(screen.queryByRole('dialog')).toBeNull();

    server.set(updating);
    await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
    expect(screen.getByRole('dialog', { name: 'Update wird installiert' })).toBeVisible();

    server.set({ ...updating, phase: 'failed', message: 'Der Neustart ist fehlgeschlagen.' });
    await act(async () => { await vi.advanceTimersByTimeAsync(1_500); });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(hint().getByRole('alert')).toHaveTextContent('Der Neustart ist fehlgeschlagen.');
    expect(reload).not.toHaveBeenCalled();

    await act(async () => { fireEvent.click(hint().getByRole('button', { name: 'Erneut nach Updates suchen' })); });
    expect(hint().getByText('Update verfügbar')).toBeVisible();
  });

  it('opens the modal on arrival when another client has already started installing', async () => {
    const server = mockServer({ ...updating, auto_check: true });
    render(<UpdateHarness />);

    expect(await screen.findByRole('dialog', { name: 'Update wird installiert' })).toBeVisible();
    server.set({ ...updating, auto_check: true, phase: 'failed', message: 'Der Neustart ist fehlgeschlagen.' });
    await refresh();
    expect(hint().getByRole('alert')).toHaveTextContent('Der Neustart ist fehlgeschlagen.');
    expect(server.calls.mock.calls.some(([url]) => url.includes('/check'))).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });

  it('shows worker progress messages inside the modal and falls back while progress is unavailable', async () => {
    const server = mockServer(updating);
    render(<UpdateHarness />);

    const dialog = await screen.findByRole('dialog', { name: 'Update wird installiert' });
    const progress = within(dialog).getByRole('status');
    expect(progress).toHaveTextContent('GremienPilot ist während des Updates vorübergehend gesperrt.');
    server.set({ ...updating, message: 'Backend-Image wird aus dem geprüften Commit gebaut.' });
    await refresh();
    expect(progress).toHaveTextContent('Backend-Image wird aus dem geprüften Commit gebaut.');
    server.set({ ...updating, message: 'Die bisherige Version wird wiederhergestellt.' });
    await refresh();
    expect(progress).toHaveTextContent('Die bisherige Version wird wiederhergestellt.');
    expect(dialog).toHaveAttribute('open');
  });

  it('still checks on arrival when the last operation already succeeded', async () => {
    const server = mockServer({ ...succeeded, auto_check: true });
    render(<UpdateHarness />);

    expect(await screen.findByRole('heading', { name: 'Update verfügbar' })).toBeVisible();
    expect(server.calls.mock.calls.filter(([url]) => url.endsWith('/check?automatic=true'))).toHaveLength(1);
    expect(reload).not.toHaveBeenCalled();
  });

  it('surfaces a rejected install and refreshes the transcription guard', async () => {
    const user = userEvent.setup();
    const server = mockServer(available);
    render(<UpdateHarness />);
    await screen.findByRole('complementary', { name: 'Update-Hinweis' });
    server.set({ ...available, transcription_active: true });
    server.calls.mockResolvedValueOnce(Response.json({
      detail: 'Eine Transkription läuft noch.',
    }, { status: 409 }));

    await user.click(settings().getByRole('button', { name: 'Update installieren' }));
    expect(await settings().findByRole('alert')).toHaveTextContent('Eine Transkription läuft noch.');
    expect(settings().getByRole('button', { name: 'Update installieren' })).toBeDisabled();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(reload).not.toHaveBeenCalled();
  });
});
