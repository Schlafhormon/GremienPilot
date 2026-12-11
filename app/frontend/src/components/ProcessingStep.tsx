import { API_BASE } from '../api';
import type { ProcessingStepProps } from '../types';

const stageLabels: Record<string, string> = {
  upload: 'Upload',
  transcribe: 'Transkription und Sprechertrennung',
  speaker_match: 'Sprecherabgleich',
  agenda_detect: 'TOP-Erkennung und Zuordnung',
  summarize: 'Protokollentwurf',
};

const runningLabels: Record<string, string> = {
  transcribe: 'Audio wird transkribiert',
  speaker_match: 'Sprecher werden abgeglichen',
  agenda_detect: 'Tagesordnung und Zuordnungen werden ermittelt',
  summarize: 'Protokollentwurf wird erstellt',
};

export default function ProcessingStep({
  pipeline,
  startPhase = 'preparing',
  issue,
  cancelling = false,
  onCancel,
  onRetryStatus,
  onReturn,
}: ProcessingStepProps) {
  const execution = pipeline?.execution;
  const stage = pipeline?.stage ?? '';
  const state = pipeline?.status === 'failed' && execution?.state === 'superseded'
    ? 'superseded'
    : pipeline?.status === 'cancelled' || pipeline?.status === 'failed' || pipeline?.status === 'completed'
      ? pipeline.status
      : execution?.state ?? pipeline?.status;
  const terminal = state === 'failed' || state === 'cancelled' || state === 'superseded';
  const canCancel = onCancel && (pipeline?.status === 'pending' || pipeline?.status === 'processing') && !terminal;

  let headline = 'Sitzung wird vorbereitet';
  let description: string | undefined;
  if (state === 'cancelled') {
    headline = 'Verarbeitung abgebrochen';
  } else if (state === 'superseded') {
    headline = 'Verarbeitung durch geänderte Eingaben beendet';
  } else if (state === 'failed') {
    headline = 'Verarbeitung technisch unvollständig';
  } else if (issue?.kind === 'start') {
    headline = 'Verarbeitung konnte nicht gestartet werden';
  } else if (issue?.kind === 'status') {
    headline = 'Verarbeitungsstatus nicht verfügbar';
  } else if (issue?.kind === 'result') {
    headline = 'Ergebnis konnte nicht geladen werden';
  } else if (cancelling) {
    headline = 'Verarbeitung wird abgebrochen';
  } else if (state === 'completed' || state === 'review_required') {
    headline = 'Ergebnis wird geladen';
  } else if (state === 'retry_wait') {
    headline = 'Verarbeitung pausiert vorübergehend';
    description = 'Der Server versucht es automatisch erneut.';
  } else if (state === 'pending' || state === 'queued') {
    headline = 'Verarbeitung wartet';
    if (stage === 'upload') description = 'Die Dateien sind hochgeladen und der Auftrag steht in der Warteschlange.';
  } else if (pipeline) {
    headline = runningLabels[stage] ?? 'Verarbeitung läuft';
    if (stage === 'transcribe') description = 'Die Aufnahme wird verschriftlicht und nach Sprechern getrennt.';
  } else if (startPhase === 'uploading') {
    headline = 'Dateien werden hochgeladen';
  }

  const progress = execution?.progress;
  const pdfPhase = progress?.pdf_phase ?? progress?.phase;
  const summaryPhase = progress?.summary_phase ?? progress?.phase;
  const pdfPage = stage === 'agenda_detect' && pdfPhase?.startsWith('pdf_') && progress?.page
    ? `PDF-Seite ${progress.page}${progress.total_pages ? ` von ${progress.total_pages}` : ''}${pdfPhase === 'pdf_review' ? ' wird geprüft' : ' wird ausgewertet'}`
    : undefined;
  const agendaPhase = progress?.agenda_phase;
  const modelPhase = stage === 'summarize'
    ? summaryPhase === 'summary_protocol'
      ? 'Protokolltext wird formuliert'
      : ['summary_final_review', 'summary_consolidated_review'].includes(summaryPhase ?? '')
        ? 'Protokolltext wird mit dem Originaltranskript abgeglichen'
        : undefined
    : stage === 'agenda_detect'
      ? agendaPhase?.startsWith('independent:')
        ? 'Zuordnungen werden anhand der Quellen geprüft'
        : agendaPhase?.startsWith('resolve:')
          ? 'Abweichungen in der Zuordnung werden geklärt'
          : agendaPhase?.endsWith(':context')
            ? 'Transkript wird für die TOP-Zuordnung aufbereitet'
            : undefined
      : undefined;
  const agendaLines = stage === 'agenda_detect' && progress?.processed_lines != null && progress.total_lines != null
    ? `${progress.processed_lines} von ${progress.total_lines} Transkriptzeilen verarbeitet`
    : undefined;
  const documents = execution?.documents?.filter(document => document.deleted_at == null) ?? [];
  const warnings = pipeline?.warnings ?? [];
  const running = (state === 'running' || state === 'processing') && (!issue || issue.kind === 'cancel') && !cancelling;
  const waitingForModel = progress?.phase === 'loading' && (
    (stage === 'summarize' && summaryPhase?.startsWith('summary_')) ||
    (stage === 'agenda_detect' && (agendaPhase || pdfPhase?.startsWith('pdf_')))
  );
  const lastStage = (terminal || issue?.kind === 'status' || state === 'retry_wait') ? stageLabels[stage] : undefined;
  const active = !terminal && (!issue || issue.kind === 'cancel');
  const error = issue?.message ?? (state === 'failed' ? pipeline?.error ?? execution?.error : null);

  return (
    <section className="mx-auto max-w-xl rounded-lg border border-gray-200 bg-white p-5 sm:p-6" aria-label="Automatische Verarbeitung">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2" role="status">
            {active && <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-blue-600 motion-safe:animate-pulse" />}
            <h2 className="text-xl font-medium text-gray-900">{headline}</h2>
          </div>
          {description && <p className="mt-2 text-sm text-gray-700">{description}</p>}
          {lastStage && <p className="mt-2 text-sm text-gray-700">Letzter gemeldeter Schritt · {lastStage}</p>}
          {running && (pdfPage || modelPhase) && <p className="mt-2 text-sm text-gray-700">{pdfPage ?? modelPhase}</p>}
          {running && agendaLines && <p className="mt-2 text-sm text-gray-700">{agendaLines}</p>}
          {running && waitingForModel && (
            <p className="mt-2 text-sm text-gray-600">Warte auf die Modellausgabe für diesen Schritt.</p>
          )}
        </div>
        {canCancel && (
          <button type="button" onClick={onCancel} disabled={cancelling}
            className="rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50">
            Abbrechen
          </button>
        )}
      </div>

      {error && <p role="alert" className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}

      {warnings.length > 0 && (
        <div className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-950">
          <p className="font-medium">Hinweise</p>
          <ul className="mt-1 list-disc pl-5">
            {warnings.map((warning, index) => <li key={`${warning}-${index}`}>{warning}</li>)}
          </ul>
        </div>
      )}

      {((!running && (pdfPage || modelPhase || agendaLines)) || documents.length > 0) && (
        <details className="mt-4 text-sm text-gray-700">
          <summary className="cursor-pointer font-medium">Details zur Verarbeitung</summary>
          {!running && (pdfPage || modelPhase) && <p className="mt-2">Letzter Zwischenstand · {pdfPage ?? modelPhase}</p>}
          {!running && agendaLines && <p className="mt-2">{agendaLines}</p>}
          {documents.map(document => (
            <p key={document.sha256} className="mt-2">
              <a className="text-blue-700 underline" target="_blank" rel="noreferrer"
                href={`${API_BASE}/api/model-jobs/${execution?.job_id}/documents/${document.sha256}`}>
                Originaleinladung öffnen
              </a>
            </p>
          ))}
        </details>
      )}

      {onRetryStatus && (issue?.kind === 'status' || issue?.kind === 'result') && (
        <button type="button" onClick={onRetryStatus}
          className="mt-4 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700">
          {issue.kind === 'result' ? 'Ergebnis erneut laden' : 'Status erneut abrufen'}
        </button>
      )}
      {onReturn && (terminal || (issue && issue.kind !== 'cancel')) && (
        <button type="button" onClick={onReturn}
          className={`mt-4 rounded-lg px-4 py-2 text-sm font-medium ${
            terminal || issue?.kind === 'start'
              ? 'bg-blue-600 text-white hover:bg-blue-700'
              : 'ml-2 border border-gray-300 text-gray-700 hover:bg-gray-50'
          }`}>
          {issue?.kind === 'start' ? 'Zurück zum Upload' : 'Zur Sitzung'}
        </button>
      )}
    </section>
  );
}
