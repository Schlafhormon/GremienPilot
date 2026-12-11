import { useEffect, useState } from 'react';
import type { ModelJob } from '../api';

function phaseLabel(job: ModelJob): string {
  if (job.state === 'queued') return 'Wartet auf Verarbeitung';
  if (job.state === 'retry_wait') return 'Vorübergehend pausiert. Der Server versucht es erneut.';
  if (job.state === 'cancelled') return 'Abgebrochen';
  if (job.state === 'superseded') return 'Durch geänderte Eingaben beendet';
  if (job.state === 'failed') return 'Fehlgeschlagen';
  if (job.state === 'review_required') return 'Berechnung abgeschlossen. Ergebnis bitte prüfen.';
  if (job.state === 'completed') return 'Berechnung abgeschlossen';
  const progress = job.progress;
  const phase = progress?.agenda_phase ?? progress?.pdf_phase ?? progress?.phase ?? '';
  if (phase === 'pdf_merge') return 'Extrahierte TOPs werden zusammengeführt';
  if (phase === 'pdf_review' || phase === 'pdf_relations') return 'PDF-Ergebnis wird anhand der Quellen geprüft';
  if (phase === 'pdf_repair') return 'PDF-Antwort wird erneut angefordert';
  if (phase.includes('context')) return 'Sitzungsverlauf wird aufbereitet';
  if (phase.startsWith('independent')) return 'Unabhängige Quellenprüfung läuft';
  if (phase.startsWith('resolve')) return 'Abweichungen werden geklärt';
  if (phase.includes('discover')) return 'Tagesordnung wird ermittelt';
  if (phase.includes('reconstruct')) return 'Sitzungsverlauf wird rekonstruiert';
  if (phase.includes('detail')) return 'Transkript wird den TOPs zugeordnet';
  return job.kind === 'pdf' ? 'TOPs und Sitzungsdaten werden aus dem PDF extrahiert' : 'TOP-Zuordnung wird berechnet';
}

export default function ModelJobStatus({ title, job, busy, error, onCancel }: {
  title: string; job?: ModelJob | null; busy: boolean; error?: string | null; onCancel?: () => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!busy || job?.created_at == null) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [busy, job?.created_at]);
  if (!job && !busy && !error) return null;
  const progress = job?.progress;
  const lines = progress?.total_lines;
  const processed = progress?.processed_lines;
  const active = busy && (!job || ['queued', 'running', 'retry_wait'].includes(job.state));
  const currentPage = job?.state === 'running' && progress?.page ? progress.page : null;
  const time = active ? now / 1000 : job?.updated_at;
  const seconds = job?.created_at != null && time != null
    ? Math.max(0, Math.floor(time - job.created_at)) : null;
  const message = error || job?.error;
  return <div className="mt-3 rounded-lg border border-gray-200 bg-white p-3 text-sm text-gray-700" aria-label={`${title}: Status`}>
    <div className="flex items-start justify-between gap-3">
      <div>
        <p className="mb-1 text-xs font-medium text-gray-600">{title}</p>
        <div className="flex items-center gap-2">
          {active && <span role="progressbar" aria-label={`${title}: Fortschritt`}
            aria-valuetext="Gesamtfortschritt noch nicht bestimmbar"
            className="size-2 shrink-0 rounded-full bg-blue-600 motion-safe:animate-pulse" />}
          <p role="status" className="font-medium text-gray-900">{job ? phaseLabel(job) : busy ? 'Auftrag wird gestartet …' : 'Auftrag konnte nicht gestartet werden'}</p>
        </div>
        {currentPage !== null && <p className="mt-1">PDF-Seite {currentPage}{progress?.total_pages ? ` von ${progress.total_pages}` : ''}</p>}
        {lines !== undefined && processed !== undefined && <p className="mt-1">{processed} von {lines} Transkriptzeilen verarbeitet</p>}
        {job?.state === 'running' && progress?.phase === 'loading' && <p className="mt-1">Warte auf die Modellausgabe für diesen Schritt.</p>}
        {job?.state === 'running' && progress?.phase !== 'loading' && (progress?.silence_seconds ?? 0) > 30 && <p className="mt-1">Warte auf die nächste Modellausgabe.</p>}
        {seconds !== null && <p className="mt-1 text-gray-600">Laufzeit {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')} Min.</p>}
      </div>
      {active && onCancel && <button type="button" onClick={onCancel}
        className="rounded-lg border border-gray-300 px-3 py-2 hover:bg-gray-50" aria-label={`${title} abbrechen`}>Abbrechen</button>}
    </div>
    {message && job?.state !== 'cancelled' && <p role="alert" className="mt-2 text-red-800">{message}</p>}
  </div>;
}
