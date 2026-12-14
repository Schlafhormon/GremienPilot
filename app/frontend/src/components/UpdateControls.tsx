import { useEffect, useRef, useState } from 'react';
import type { AppUpdates } from '../hooks/useAppUpdates';

const primaryButton = 'rounded-lg bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50';
const secondaryButton = 'rounded-lg border border-gray-300 px-3 py-2 text-sm font-medium text-gray-800 hover:bg-gray-50 disabled:opacity-50';
const transcriptionHint = 'Sobald die laufende Transkription abgeschlossen ist, kann das Update installiert werden.';

export function UpdateSettings({ updates }: { updates: AppUpdates }) {
  const { status, connectionLost, error, pending, transcriptionActive } = updates;
  const checking = status?.enabled && (pending === 'check' || status.phase === 'checking');
  const available = status?.enabled && status.phase === 'available';
  const busy = checking || updates.updating || updates.reloading;
  let message = status?.message || 'Bereit für die Update-Suche.';
  if (!status) message = 'Update-Status wird geladen …';
  if (checking) message = 'Updates werden gesucht …';
  if (status && !status.enabled) message = 'Updates sind deaktiviert.';
  if (connectionLost) message = 'Der Update-Status ist derzeit nicht erreichbar.';

  return (
    <section aria-labelledby="update-settings-heading" className="space-y-3">
      <h3 id="update-settings-heading" className="text-sm font-semibold">Software-Updates</h3>
      {(status?.current || available) && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm text-gray-700">
          <dt>Installierte Version</dt>
          <dd className="break-all font-medium">{status?.current || 'Unbekannt'}</dd>
          {available && status.target && (
            <>
              <dt>Verfügbare Version</dt>
              <dd className="break-all font-medium">{status.target}</dd>
            </>
          )}
        </dl>
      )}
      <p role="status" className="text-sm text-gray-600">
        {message}
      </p>
      {error && <p role="alert" className="text-sm text-red-800">{error.message}</p>}
      {available && transcriptionActive && <p className="text-sm text-amber-800">{transcriptionHint}</p>}
      <div className="flex flex-wrap gap-2">
        {status?.enabled && (
          <button type="button" className={secondaryButton} onClick={updates.check} disabled={busy}>
            Nach Updates suchen
          </button>
        )}
        {status?.enabled && available && (
          <button type="button" className={primaryButton} onClick={updates.apply} disabled={busy || transcriptionActive || !status.target}>
            Update installieren
          </button>
        )}
        {!status && connectionLost && (
          <button type="button" className={secondaryButton} onClick={updates.refresh}>
            Status erneut abrufen
          </button>
        )}
      </div>
    </section>
  );
}

function UpdateProgress({ updates }: { updates: AppUpdates }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const progressMessage = updates.status?.phase === 'updating' ? updates.status.message : '';
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const opener = document.activeElement;
    dialog.showModal();
    headingRef.current?.focus();
    return () => {
      dialog.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);

  return (
    <dialog
      ref={dialogRef}
      onCancel={event => event.preventDefault()}
      aria-modal="true"
      aria-labelledby="update-progress-heading"
      aria-describedby="update-progress-description"
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border-0 bg-white p-6 text-center text-gray-900 shadow-xl backdrop:bg-gray-950/60"
    >
      <div aria-hidden="true" className="mx-auto mb-4 size-9 rounded-full border-4 border-blue-100 border-t-blue-600 motion-safe:animate-spin" />
      <h2 ref={headingRef} id="update-progress-heading" tabIndex={-1} className="text-lg font-semibold outline-none">
        {updates.reloading ? 'Update abgeschlossen' : 'Update wird installiert'}
      </h2>
      <p id="update-progress-description" role="status" className="mt-2 text-sm text-gray-600">
        {updates.reloading ? 'Die Seite wird neu geladen …'
          : updates.connectionLost ? 'Die Verbindung zu GremienPilot wird wiederhergestellt …'
            : progressMessage || 'GremienPilot ist während des Updates vorübergehend gesperrt.'}
      </p>
    </dialog>
  );
}

export function UpdateOverlay({ updates }: { updates: AppUpdates }) {
  const [dismissedNotice, setDismissedNotice] = useState<string | null>(null);
  const { status, error, transcriptionActive, pending } = updates;
  if (updates.updating || updates.reloading) return <UpdateProgress updates={updates} />;
  if (!status?.enabled) return null;

  const installError = error?.action === 'apply' ? error.message : null;
  const notice = installError ? `error:${installError}`
    : status.phase === 'available' ? `available:${status.target ?? ''}` : null;
  if (!notice || notice === dismissedNotice) return null;
  const target = status.target;
  const shortTarget = target && /^[a-f0-9]{40}$/i.test(target) ? target.slice(0, 7) : target;

  return (
    <aside aria-label="Update-Hinweis" className="fixed inset-x-4 bottom-4 z-40 rounded-xl border border-gray-200 bg-white p-4 shadow-lg sm:left-auto sm:w-88">
      <div className="flex items-start justify-between gap-3">
        <div role={installError ? 'alert' : 'status'}>
          <h2 className="text-sm font-semibold text-gray-900">
            {installError ? 'Update fehlgeschlagen' : 'Update verfügbar'}
          </h2>
          <p className="mt-1 break-words text-sm text-gray-600">
            {installError || (target ? (
              <>Version <span title={target}>{shortTarget}</span> kann installiert werden.</>
            ) : 'Eine neue Version kann installiert werden.')}
          </p>
        </div>
        <button
          type="button"
          aria-label="Update-Hinweis schließen"
          className="-mr-1 -mt-1 rounded px-2 py-1 text-lg leading-none text-gray-600 hover:bg-gray-100"
          onClick={() => setDismissedNotice(notice)}
        >
          <span aria-hidden="true">×</span>
        </button>
      </div>
      {transcriptionActive && <p className="mt-2 text-sm text-amber-800">{transcriptionHint}</p>}
      {installError ? (
        <button type="button" className={`mt-3 ${secondaryButton}`} onClick={updates.check} disabled={pending !== null}>
          Erneut nach Updates suchen
        </button>
      ) : (
        <button type="button" className={`mt-3 ${primaryButton}`} onClick={updates.apply} disabled={transcriptionActive || pending !== null || !target}>
          Update installieren
        </button>
      )}
    </aside>
  );
}
