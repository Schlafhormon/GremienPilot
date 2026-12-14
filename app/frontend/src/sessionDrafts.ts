import type { SessionSavePayload } from './types';

export const ACTIVE_SESSION_KEY = 'active-session-id';
export const ACTIVE_PIPELINE_KEY = 'active-pipeline-id';
export const SESSION_DRAFT_KEY = 'active-session-draft';
export const DELETED_SESSION_KEY = 'gremienpilot-deleted';

export function forgetSession(id: string, notify = false) {
  clearPending(id);
  try {
    if (localStorage.getItem(ACTIVE_SESSION_KEY) === id) {
      localStorage.removeItem(ACTIVE_SESSION_KEY);
      localStorage.removeItem(ACTIVE_PIPELINE_KEY);
    }
    const raw = localStorage.getItem(SESSION_DRAFT_KEY);
    if (raw && JSON.parse(raw)?.session_id === id) localStorage.removeItem(SESSION_DRAFT_KEY);
    if (notify) {
      localStorage.setItem(DELETED_SESSION_KEY, id);
      localStorage.removeItem(DELETED_SESSION_KEY);
    }
  } catch {
    // Secure browsers may disable localStorage. The API still rejects stale PUTs.
  }
}

interface PendingEdit {
  baseline: SessionSavePayload;
  draft: SessionSavePayload;
}

// A pending edit belongs to one tab and one session. Store its base as well:
// a worker or another editor may publish a newer revision while this tab is away.
const pendingKey = (id: string) => `gremienpilot-pending:${id}`;

export function keepPending(id: string, edit: PendingEdit) {
  try {
    sessionStorage.setItem(pendingKey(id), JSON.stringify(edit));
    return true;
  } catch {
    clearPending(id);
    return false;
  }
}

export function pendingEdit(id: string): PendingEdit | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem(pendingKey(id)) ?? 'null') as PendingEdit | null;
    return saved?.draft?.session_id === id && saved.baseline?.session_id === id ? saved : null;
  } catch {
    return null;
  }
}

export function clearPending(id: string) {
  try {
    sessionStorage.removeItem(pendingKey(id));
  } catch {
    // The browser may have disabled storage.
  }
}
