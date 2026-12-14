import { useCallback, useEffect, useRef, useState } from 'react';
import { applyUpdate, checkForUpdate, getUpdateStatus, UpdateRequestError } from '../api';
import type { UpdateStatus } from '../types';

const TRACKED_UPDATE_KEY = 'gremienpilot-tracked-update';
const RELOADED_UPDATE_KEY = 'gremienpilot-reloaded-update';
const STATUS_INTERVAL = 5_000;
const ACTIVE_INTERVAL = 1_500;

interface TrackedUpdate {
  operationId: string | null;
  previousOperationId: string | null;
}

interface UpdateError {
  action: 'check' | 'apply';
  message: string;
}

function readSessionValue(key: string): string | null {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function storeSessionValue(key: string, value: string | null) {
  try {
    if (value === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, value);
  } catch {
    // The current page can still follow the update without browser storage.
  }
}

function readTrackedUpdate(): TrackedUpdate | null {
  try {
    return JSON.parse(readSessionValue(TRACKED_UPDATE_KEY) ?? 'null');
  } catch {
    return null;
  }
}

function reloadPage() {
  window.location.reload();
}

export default function useAppUpdates(transcriptionStarting: boolean, reload = reloadPage) {
  const [status, setStatus] = useState<UpdateStatus | null>(null);
  const [trackedUpdate, setTrackedUpdate] = useState(readTrackedUpdate);
  const [pending, setPending] = useState<'check' | 'apply' | null>(null);
  const [error, setError] = useState<UpdateError | null>(null);
  const [connectionLost, setConnectionLost] = useState(false);
  const [reloading, setReloading] = useState(false);
  const lastStatus = useRef<UpdateStatus | null>(null);
  const track = useRef(trackedUpdate);
  const action = useRef<typeof pending>(null);
  const actionCount = useRef(0);
  const initialStatusReceived = useRef(false);
  const isMounted = useRef(false);
  const reloadStarted = useRef(false);
  const refresh = useRef<() => void>(() => {});

  const rememberUpdate = useCallback((update: TrackedUpdate | null) => {
    track.current = update;
    setTrackedUpdate(update);
    storeSessionValue(TRACKED_UPDATE_KEY, update && JSON.stringify(update));
  }, []);

  const acceptStatus = useCallback((next: UpdateStatus) => {
    const previous = lastStatus.current;
    const observed = track.current;
    lastStatus.current = next;
    setStatus(next);
    setConnectionLost(false);

    if (next.phase === 'updating') {
      if (!observed || observed.operationId !== next.operation_id) {
        rememberUpdate({ operationId: next.operation_id, previousOperationId: observed?.previousOperationId ?? null });
      }
      setError(null);
      return;
    }

    const trackedResult = observed && next.operation_id !== null && (
      observed.operationId !== null
        ? next.operation_id === observed.operationId
        : next.operation_id !== observed.previousOperationId
    );
    const newResult = previous !== null &&
      (previous.phase !== 'succeeded' || previous.operation_id !== next.operation_id);
    if (next.phase === 'succeeded' && next.operation_id && (trackedResult || newResult) &&
      next.operation_id !== readSessionValue(RELOADED_UPDATE_KEY)) {
      reloadStarted.current = true;
      setReloading(true);
      storeSessionValue(RELOADED_UPDATE_KEY, next.operation_id);
      rememberUpdate(null);
      reload();
      return;
    }

    if (observed) {
      rememberUpdate(null);
      if (next.phase === 'failed') {
        setError({ action: 'apply', message: next.message || 'Das Update ist fehlgeschlagen.' });
      } else if (next.phase !== 'succeeded') {
        setError({ action: 'apply', message: 'Das Update konnte nicht gestartet werden. Bitte versuche es erneut.' });
      }
    }
  }, [reload, rememberUpdate]);

  const runCheck = useCallback(async (automatic: boolean) => {
    if (!lastStatus.current?.enabled || track.current || action.current || reloadStarted.current) return;
    action.current = 'check';
    actionCount.current += 1;
    setPending('check');
    setError(null);
    try {
      const next = await checkForUpdate(automatic);
      if (isMounted.current) acceptStatus(next);
    } catch (reason) {
      if (isMounted.current) {
        const message = reason instanceof UpdateRequestError
          ? reason.message : 'Die Suche nach Updates ist fehlgeschlagen.';
        setError({ action: 'check', message });
      }
    } finally {
      action.current = null;
      if (isMounted.current) setPending(null);
    }
  }, [acceptStatus]);

  const apply = async () => {
    const latest = lastStatus.current;
    // Bind approval to the value rendered with the clicked button, even if a poll just finished.
    const target = status?.target;
    if (action.current || track.current || reloadStarted.current || transcriptionStarting ||
      !target || !latest?.enabled || latest.phase !== 'available' || latest.transcription_active) return;

    action.current = 'apply';
    actionCount.current += 1;
    setPending('apply');
    setError(null);
    rememberUpdate({ operationId: null, previousOperationId: latest.operation_id });
    try {
      const next = await applyUpdate(target);
      if (isMounted.current) acceptStatus(next);
    } catch (reason) {
      if (isMounted.current) {
        if (reason instanceof UpdateRequestError && reason.status < 500) {
          rememberUpdate(null);
          setError({ action: 'apply', message: reason.message });
        } else {
          // A restart can interrupt the response after the server accepted the update.
          setConnectionLost(true);
        }
      }
    } finally {
      action.current = null;
      if (isMounted.current) {
        setPending(null);
        refresh.current();
      }
    }
  };

  useEffect(() => {
    isMounted.current = true;
    const stop = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let polling = false;

    async function poll() {
      clearTimeout(timer);
      if (stop.signal.aborted || reloadStarted.current || polling) return;
      polling = true;
      const count = actionCount.current;

      try {
        if (action.current) return;
        const signal = AbortSignal.any([stop.signal, AbortSignal.timeout(8_000)]);
        const next = await getUpdateStatus(signal);
        if (stop.signal.aborted || count !== actionCount.current) return;
        const checkOnArrival = !initialStatusReceived.current && !track.current &&
          next.enabled && next.auto_check && next.phase !== 'checking' && next.phase !== 'updating';
        initialStatusReceived.current = true;
        acceptStatus(next);
        if (checkOnArrival && !reloadStarted.current) void runCheck(true);
      } catch {
        if (!stop.signal.aborted && count === actionCount.current) setConnectionLost(true);
      } finally {
        polling = false;
        if (!stop.signal.aborted && !reloadStarted.current) {
          const active = track.current || action.current || lastStatus.current?.phase === 'checking';
          timer = setTimeout(() => void poll(), active ? ACTIVE_INTERVAL : STATUS_INTERVAL);
        }
      }
    }

    const runNow = () => { void poll(); };
    refresh.current = runNow;
    window.addEventListener('focus', runNow);
    window.addEventListener('online', runNow);
    runNow();
    return () => {
      isMounted.current = false;
      stop.abort();
      clearTimeout(timer);
      window.removeEventListener('focus', runNow);
      window.removeEventListener('online', runNow);
    };
  }, [acceptStatus, runCheck]);

  return {
    status,
    pending,
    error,
    connectionLost,
    reloading,
    updating: trackedUpdate !== null || pending === 'apply',
    transcriptionActive: transcriptionStarting || Boolean(status?.transcription_active),
    check: () => void runCheck(false),
    apply: () => void apply(),
    refresh: () => refresh.current(),
  };
}

export type AppUpdates = ReturnType<typeof useAppUpdates>;
