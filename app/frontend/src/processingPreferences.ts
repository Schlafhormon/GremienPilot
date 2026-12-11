import type { AgendaInputMode, ProcessingMode } from './types';

interface ProcessingPreferences {
  mode: ProcessingMode;
  enforceTopOrder: boolean;
  agenda: AgendaInputMode;
}

const STORAGE_KEY = 'processing-preferences';
const defaults: ProcessingPreferences = { mode: 'slow', enforceTopOrder: false, agenda: 'pdf' };

export function readProcessingPreferences(): ProcessingPreferences {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    return {
      mode: saved?.mode === 'fast' ? 'fast' : 'slow',
      enforceTopOrder: saved?.enforceTopOrder === true,
      agenda: saved?.agenda === 'immediate' || saved?.agenda === 'skip' ? saved.agenda : 'pdf',
    };
  } catch {
    return defaults;
  }
}

// Only explicit settings changes become defaults. Opening a session restores its own settings.
export function rememberProcessingPreferences(change: Partial<ProcessingPreferences>) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...readProcessingPreferences(), ...change }));
  } catch {
    // The editor can still use the selection when browser storage is unavailable.
  }
}
