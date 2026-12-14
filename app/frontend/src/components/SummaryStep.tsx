import { useState, useRef, useEffect, useCallback, type ChangeEvent } from 'react';
import { exportProtocol } from '../api';
import type { ExportFormat, ExportMetadata, StructuredSummary, SummaryStepProps, TranscriptLine } from '../types';
import TopSelect from './TopSelect';
import AudioPlayer from './AudioPlayer';
import ProtocolText from './ProtocolText';
import { useAudioSync } from '../hooks/useAudioSync';

function formatTime(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

const SUMMARY_SECTIONS: Array<{
  key: 'discussion' | 'decisions' | 'votes' | 'action_items' | 'open_points' | 'uncertainties';
  label: string;
  important?: boolean;
}> = [
  { key: 'discussion', label: 'Diskussion' },
  { key: 'decisions', label: 'Beschluss', important: true },
  { key: 'votes', label: 'Abstimmung', important: true },
  { key: 'action_items', label: 'Maßnahmen', important: true },
  { key: 'open_points', label: 'Offene Punkte' },
  { key: 'uncertainties', label: 'Unsicherheiten' },
];

const CHANGE_REASON_LABELS: Record<string, string> = {
  label_changed: 'Name oder TOP-Titel geändert. Bitte die Formulierung prüfen.',
  lines_added: 'Zeilen wurden hinzugefügt',
  lines_removed: 'Zeilen wurden entfernt',
  transcript_changed: 'Transkriptinhalt wurde geändert',
  line_order_changed: 'Reihenfolge wurde geändert',
  changed_while_queued: 'Inhalt wurde während der Wartezeit geändert',
  changed_during_generation: 'Inhalt wurde während der Generierung geändert',
  summary_input_changed: 'Inhalt oder TOP-Zuordnung wurde geändert',
};

export default function SummaryStep({
  sessionId,
  pipelineIncomplete = false,
  onBack,
  tops,
  transcript,
  assignments,
  sourceLines,
  summaries,
  setSummaries,
  summaryReviews = {},
  summaryStates = {},
  onRegenerateSummary,
  onRegenerateSummaries,
  topIds = [],
  onAcceptSummary,
  summaryJob,
  onCancelSummaryJob,
  isGenerating,
  summariesAreFresh,
  audioUrl,
  speakerNames,
  exportMetadata,
  setExportMetadata,
}: SummaryStepProps) {
  const [selectedTop, setSelectedTop] = useState(0);
  const [editingTop, setEditingTop] = useState<number | null>(null);
  const [editText, setEditText] = useState('');
  const [copied, setCopied] = useState(false);
  const [activeSourceLine, setActiveSourceLine] = useState<number | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportingFormat, setExportingFormat] = useState<ExportFormat | null>(null);
  const [acceptedSummaryWarnings, setAcceptedSummaryWarnings] = useState(false);
  const [regenerationCandidate, setRegenerationCandidate] = useState<number[] | null>(null);
  const regenerationDialog = useRef<HTMLDialogElement>(null);
  const cancelRegeneration = useRef<HTMLButtonElement>(null);
  const startRegeneration = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const dialog = regenerationDialog.current;
    if (!dialog || !regenerationCandidate) return;
    const opener = document.activeElement;
    dialog.showModal();
    cancelRegeneration.current?.focus();
    return () => {
      dialog.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, [regenerationCandidate]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkSelectionOpen, setBulkSelectionOpen] = useState(false);
  const transcriptContainerRef = useRef<HTMLDivElement>(null);
  const transcriptLineRefs = useRef<Array<HTMLDivElement | null>>([]);

  useEffect(() => { setAcceptedSummaryWarnings(false); }, [summaryReviews]);

  // Audio sync hook (uses full transcript for seeking)
  const {
    seekTime,
    currentLineIndex,
    handleTimeUpdate,
    seekToLine,
    isAutoScroll,
  } = useAudioSync(transcript);

  const getTranscriptForTop = useCallback((topIndex: number) => {
    const indices = sourceLines?.[topIndex] ?? summaryReviews[topIndex]?.llm_usage?.original_line_indices;
    if (Array.isArray(indices) && indices.every(i => Number.isInteger(i) && i >= 0 && i < transcript.length)) {
      return indices.map(i => transcript[i]!).filter(Boolean);
    }
    return transcript.filter((_, i) => assignments[i] === topIndex);
  }, [assignments, transcript, sourceLines, summaryReviews]);

  useEffect(() => {
    setActiveSourceLine(null);
    transcriptLineRefs.current = [];
  }, [selectedTop]);

  // Auto-scroll to current line during playback (within filtered transcript)
  useEffect(() => {
    if (isAutoScroll && currentLineIndex >= 0 && transcriptContainerRef.current) {
      // Find position of current line within the filtered transcript
      const topLines = tops.length > 0 ? getTranscriptForTop(selectedTop) : transcript;
      const filteredIndex = topLines.findIndex((line) => {
        const originalIndex = transcript.indexOf(line);
        return originalIndex === currentLineIndex;
      });
      if (filteredIndex >= 0) {
        const lineElement = transcriptContainerRef.current.children[filteredIndex] as HTMLElement;
        if (lineElement) {
          lineElement.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }
    }
  }, [currentLineIndex, getTranscriptForTop, isAutoScroll, selectedTop, tops.length, transcript]);

  // Helper to get display name for a speaker
  const getDisplayName = (speakerId: string) => speakerNames[speakerId] || speakerId;

  const handleLineDoubleClick = (line: TranscriptLine) => {
    if (audioUrl) {
      const originalIndex = transcript.indexOf(line);
      if (originalIndex >= 0) {
        seekToLine(originalIndex, line);
      }
    }
  };

  const jumpToTranscriptLine = (localLineIndex: number | null | undefined) => {
    if (localLineIndex === null || localLineIndex === undefined) return;
    const line = topLines[localLineIndex];
    if (!line) return;

    setActiveSourceLine(localLineIndex);
    transcriptLineRefs.current[localLineIndex]?.scrollIntoView({
      behavior: 'smooth',
      block: 'center',
    });

    if (audioUrl) {
      const originalIndex = transcript.indexOf(line);
      if (originalIndex >= 0) {
        seekToLine(originalIndex, line);
      }
    }
  };

  const startEditing = (topIndex: number) => {
    setEditingTop(topIndex);
    setEditText(summaries[topIndex] || '');
  };

  const saveEdit = () => {
    if (editingTop !== null) {
      const newSummaries = { ...summaries };
      newSummaries[editingTop] = editText;
      setSummaries(newSummaries);
      setEditingTop(null);
    }
  };

  const cancelEdit = () => {
    setEditingTop(null);
    setEditText('');
  };

  const handleCopy = async () => {
    const text = summaries[selectedSummaryIndex];
    if (text) {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const updateExportMetadata = (patch: Partial<ExportMetadata>) => {
    setExportMetadata({ ...exportMetadata, ...patch });
  };

  const getSummaryIssueState = () => {
    const missingSummaryIndexes = tops.length > 0
      ? tops
          .map((_, index) => index)
          .filter((index) => !summaries[index]?.trim())
      : !summaries[0]?.trim()
        ? [0]
        : [];
    const reviewWarnings = Object.values(summaryReviews).flatMap(
      (review) => review?.review_warnings ?? []
    );
    const hasReviewWarnings = reviewWarnings.some((warning) =>
        ['warning', 'error'].includes(String(warning.severity ?? '').toLowerCase())
    );
    return {
      hasMissingSummaries: missingSummaryIndexes.length > 0,
      hasReviewWarnings,
      hasAnyIssue: missingSummaryIndexes.length > 0 || hasReviewWarnings,
    };
  };

  const handleExport = async (format: ExportFormat) => {
    setExportError(null);
    if (pipelineIncomplete) {
      setExportError('Pipeline technisch unvollständig. Die gespeicherten Ergebnisse sind ein Entwurf.');
      return;
    }
    if (busy || !summariesAreFresh) {
      setExportError('Zusammenfassungen müssen nach den Korrekturen aktualisiert werden.');
      return;
    }
    if (summaryIssueState.hasMissingSummaries) {
      setExportError('Mindestens eine Zusammenfassung fehlt. Bitte aktualisieren Sie die Zusammenfassungen oder tragen Sie den Text manuell ein.');
      return;
    }
    if (summaryIssueState.hasReviewWarnings && !acceptedSummaryWarnings) {
      setExportError('Prüfhinweise müssen vor dem Export akzeptiert oder durch Aktualisierung behoben werden.');
      return;
    }
    setExportingFormat(format);
    try {
      const exportTops = hasTops ? tops : ['Gesamtes Gespräch'];
      const exportAssignments = hasTops ? assignments : transcript.map(() => 0);
      const blob = await exportProtocol({
        sessionId,
        format,
        metadata: exportMetadata,
        tops: exportTops,
        transcript,
        assignments: exportAssignments,
        speakerNames,
        summaries,
        summaryReviews: Object.fromEntries(Object.entries(summaryReviews).map(([key, review]) => {
          const current = sourceLines?.[Number(key)];
          if (!current || !Array.isArray(review.llm_usage?.original_line_indices)) return [key, review];
          return [key, { ...review, llm_usage: { ...review.llm_usage, original_line_indices: current } }];
        })),
      });
      downloadBlob(blob, format);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Export fehlgeschlagen';
      setExportError(message);
    } finally {
      setExportingFormat(null);
    }
  };

  const downloadBlob = (blob: Blob, format: ExportFormat) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `protokoll.${format}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const hasTops = tops.length > 0;
  const topIdAt = (index: number) => topIds[index] ?? summaryStates[index]?.top_id ?? `top-${index}`;
  const jobActive = Boolean(summaryJob && ['pending', 'processing', 'cancelling'].includes(summaryJob.status));
  const busy = isGenerating || jobActive;
  const showBulkSelection = bulkSelectionOpen || jobActive;
  const selection = jobActive ? summaryJob?.top_ids ?? [] : selectedIds;
  const selectedIndexes = tops.map((_, index) => index).filter(index => selection.includes(topIdAt(index)));
  const jobTopTitle = (id: string) => {
    const index = tops.findIndex((_, i) => topIdAt(i) === id);
    return index >= 0 ? tops[index] : id.startsWith('whole-session:') ? 'Gesamtes Gespräch' : id;
  };
  // TOPs whose summary no longer matches its input - what the yellow
  // "changed" banner is asking the user to deal with.
  const regenerableIndexes = tops.map((_, index) => index).filter(index =>
    ['review_required', 'missing', 'failed'].includes(summaryStates[index]?.status ?? ''));
  const regenerationDisabledHint = busy
    ? 'Es läuft bereits eine Neugenerierung. Warten Sie, bis der Auftrag abgeschlossen ist, oder brechen Sie ihn ab.'
    : undefined;
  const selectedSummaryIndex = hasTops ? selectedTop : 0;
  const topLines = hasTops ? getTranscriptForTop(selectedTop) : transcript;
  const selectedReview = summaryReviews[selectedSummaryIndex];
  const selectedSummaryState = summaryStates[selectedSummaryIndex];
  const partial = selectedSummaryState?.partial_draft;
  const staleEvidence = selectedSummaryState?.status === 'review_required' && !!selectedSummaryState.change_reasons?.length;
  const selectedWarnings = selectedReview?.review_warnings ?? [];
  const structured = selectedReview?.structured ?? null;
  const isGemmaProse = structured?.verification?.source_contract === 'gemma-prose-review-v1';
  const reviewComplete = selectedReview?.llm_usage?.review_complete === true;

  const getSourceLink = (section: keyof StructuredSummary, itemIndex: number) => {
    return selectedReview?.source_links.find(
      (link) => link.section === section && link.item_index === itemIndex
    );
  };

  const hasStructuredItems = Boolean(
    structured && !isGemmaProse &&
      SUMMARY_SECTIONS.some((section) => structured[section.key]?.length)
  );
  const summaryIssueState = getSummaryIssueState();
  const metadataMissing = [
    exportMetadata.committee.trim(),
    exportMetadata.date.trim(),
    exportMetadata.title.trim(),
  ].some((value) => !value);
  const exportBlocked =
    !summariesAreFresh ||
    summaryIssueState.hasMissingSummaries ||
    (summaryIssueState.hasReviewWarnings && !acceptedSummaryWarnings);
  const hasReviewContent =
    selectedWarnings.length > 0 ||
    hasStructuredItems ||
    Boolean(summaries[selectedSummaryIndex]);

  return (
    <div className="space-y-3">
      <header className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 bg-gray-50 pb-3 pt-2">
        <h2 id="editor-heading" tabIndex={-1} className="text-xl font-semibold text-gray-950">Protokoll prüfen</h2>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={onBack} className="rounded-lg px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100">
            Zurück zur Transkriptprüfung
          </button>
          <a href="#protocol-export" className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700">
            Zum Export
          </a>
        </div>
      </header>

      {pipelineIncomplete && (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          Pipeline technisch unvollständig. Ergebnisse bleiben als Entwurf erhalten; Export gesperrt.
        </p>
      )}

      {!summariesAreFresh && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-yellow-200 bg-yellow-50 p-4 text-sm text-yellow-900">
          <div>{hasTops
            ? 'Geänderte TOPs prüfen: Zusammenfassung übernehmen, bearbeiten oder neu generieren.'
            : 'Das Transkript wurde geändert. Prüfen Sie die Zusammenfassung des gesamten Gesprächs oder erzeugen Sie sie neu.'}</div>
          {onRegenerateSummaries && regenerableIndexes.length > 1 && (
            <button
              type="button"
              onClick={() => setRegenerationCandidate(regenerableIndexes)}
              disabled={busy || editingTop !== null}
              title={regenerationDisabledHint}
              className="shrink-0 rounded border border-yellow-400 bg-white px-3 py-1.5 text-sm font-medium text-yellow-900 hover:bg-yellow-100 disabled:opacity-50"
            >
              Alle {regenerableIndexes.length} geänderten neu generieren
            </button>
          )}
        </div>
      )}

      {summaryJob && (
        <div className="rounded-lg border border-blue-300 bg-blue-50 p-4 text-sm text-blue-900">
          <div className="flex items-center justify-between gap-4">
            <div className="flex-1">
              <div className="font-medium">{jobActive ? (hasTops ? 'Ausgewählte TOP-Zusammenfassungen werden erzeugt' : 'Zusammenfassung des Gesprächs wird erzeugt') : summaryJob.status === 'completed' ? 'Regenerierung abgeschlossen' : summaryJob.status === 'cancelled' ? 'Regenerierung abgebrochen' : 'Regenerierung mit Fehlern beendet'}</div>
              <div className="mt-1" aria-live="polite">
                {hasTops && summaryJob.completed_tops != null && <span>{summaryJob.completed_tops} von {summaryJob.total_tops} TOPs abgeschlossen</span>}
                {summaryJob.current_top_id && <div>Aktuell: {jobTopTitle(summaryJob.current_top_id)}</div>}
                {summaryJob.execution?.state === 'retry_wait' ? <div>Vorübergehend gestört; erneuter Versuch folgt</div> : summaryJob.status === 'pending' && <div>Wartet auf Verarbeitung</div>}
                {summaryJob.execution?.state === 'review_required' && <div>Ergebnisse benötigen fachliche Prüfung</div>}
                {summaryJob.execution?.progress?.phase === 'loading' && <div>Modell lädt oder verarbeitet die Eingabe</div>}
                {(summaryJob.execution?.progress?.summary_phase ?? summaryJob.execution?.progress?.phase ?? summaryJob.llm_progress?.phase) === 'summary_protocol' && <div>LoRA-Protokolltext wird erzeugt</div>}
                {['summary_final_review', 'summary_consolidated_review'].includes(summaryJob.execution?.progress?.summary_phase ?? summaryJob.execution?.progress?.phase ?? summaryJob.llm_progress?.phase ?? '') && <div>Unabhängige Inhaltsprüfung gegen das Originaltranskript läuft</div>}
                {summaryJob.status === 'cancelling' && <div>Abbruch angefordert</div>}
                {summaryJob.error && <div role="alert">{summaryJob.error}</div>}
                {Object.entries(summaryJob.outcomes ?? {}).filter(([, outcome]) => outcome.status === 'failed').map(([id, outcome]) => (
                  <div key={id} className="text-red-800">{jobTopTitle(id)}: {outcome.error}</div>
                ))}
              </div>
              {jobActive && summaryJob.total_tops > 1 && summaryJob.completed_tops != null && (
                <progress aria-label="Abgeschlossene TOPs" value={summaryJob.completed_tops} max={summaryJob.total_tops}
                  className="mt-3 h-2 w-full accent-blue-600" />
              )}
            </div>
            {jobActive && onCancelSummaryJob && summaryJob.status !== 'cancelling' && (
              <button type="button" onClick={() => void onCancelSummaryJob()} className="rounded border border-blue-300 px-3 py-2">
                Abbrechen
              </button>
            )}
          </div>
        </div>
      )}

      {summariesAreFresh && summaryIssueState.hasAnyIssue && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-900">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-3">
              <div>
                {summaryIssueState.hasMissingSummaries
                  ? 'Eine Zusammenfassung fehlt. Sie können den Text bearbeiten oder neu generieren.'
                  : 'Mindestens eine Zusammenfassung enthält Prüfhinweise. Sie können diese Hinweise nach Prüfung akzeptieren und trotzdem exportieren.'}
              </div>
              {!summaryIssueState.hasMissingSummaries && summaryIssueState.hasReviewWarnings && (
                <label className="inline-flex items-center gap-2 text-sm font-medium text-red-900">
                  <input
                    type="checkbox"
                    checked={acceptedSummaryWarnings}
                    onChange={(event) => setAcceptedSummaryWarnings(event.target.checked)}
                    className="h-4 w-4 rounded border-red-300"
                  />
                  Prüfhinweise akzeptieren und Export erlauben
                </label>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Main Layout */}
      <div className="review-workspace">
        {hasTops && <div className="review-pane flex flex-col bg-white rounded-lg border border-gray-200 p-3">
          <h3 className="mb-3 font-medium text-gray-900">Tagesordnung</h3>
          {onRegenerateSummaries && (
            <button type="button" aria-expanded={showBulkSelection} aria-controls="summary-bulk-actions"
              onClick={() => setBulkSelectionOpen((open) => !open)}
              disabled={jobActive}
              className="mb-2 self-start rounded border border-gray-300 px-2 py-1.5 text-sm text-gray-700 hover:bg-gray-100 disabled:opacity-50">
              Mehrere TOPs neu generieren
            </button>
          )}
          {onRegenerateSummaries && (
            <div id="summary-bulk-actions" hidden={!showBulkSelection} className="mb-3 space-y-2 text-sm">
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={busy} onClick={() => setSelectedIds(tops.map((_, i) => topIdAt(i)))} className="text-blue-700 disabled:opacity-50">Alle auswählen</button>
                <button type="button" disabled={busy || !selectedIndexes.length} onClick={() => setSelectedIds([])} className="text-blue-700 disabled:opacity-50">Auswahl aufheben</button>
              </div>
              <button type="button" disabled={busy || !selectedIndexes.length || editingTop !== null}
                onClick={() => setRegenerationCandidate(selectedIndexes)}
                title={regenerationDisabledHint}
                className="rounded bg-blue-600 px-3 py-2 text-white disabled:opacity-50">
                Auswahl neu generieren ({selectedIndexes.length})
              </button>
            </div>
          )}
          {!showBulkSelection && <TopSelect tops={tops} selected={selectedTop} onChange={setSelectedTop} />}
          <div className={`review-scroll space-y-2 ${showBulkSelection ? '' : 'hidden lg:block'}`} tabIndex={0} role="region" aria-label="Tagesordnung">
            {tops.map((top, index) => {
              const isSelected = selectedTop === index;
              const hasSummary = summaries[index] && summaries[index].trim();
              const state = summaryStates[index]?.status;
              return (
                <div key={topIdAt(index)} className="flex items-center gap-2">
                  {onRegenerateSummaries && showBulkSelection && <input type="checkbox" aria-label={`${top} auswählen`}
                    disabled={busy} checked={jobActive ? Boolean(summaryJob?.top_ids.includes(topIdAt(index))) : selectedIds.includes(topIdAt(index))}
                    onChange={(event) => setSelectedIds(current => event.target.checked ? [...current, topIdAt(index)] : current.filter(id => id !== topIdAt(index)))} />}
                  <button
                    onClick={() => setSelectedTop(index)}
                    aria-current={isSelected ? 'true' : undefined}
                    className={`min-w-0 w-full text-left px-3 py-3 rounded-lg border-2 transition-all ${
                      isSelected
                        ? 'bg-blue-50 border-blue-300 text-blue-700'
                        : 'border-transparent hover:bg-gray-50'
                    }`}
                  >
                    <div className="flex items-start gap-2">
                      <div
                        className={`w-3 h-3 rounded-full mt-1 ${
                          state === 'review_required'
                            ? 'bg-yellow-500'
                            : state === 'failed' || state === 'missing'
                              ? 'bg-red-500'
                              : state === 'queued' || state === 'running'
                                ? 'bg-blue-500'
                                : hasSummary ? 'bg-green-500' : 'bg-gray-300'
                        }`}
                      />
                      <div className="flex-1 min-w-0">
                        <div
                          className="font-medium text-sm break-words"
                          title={top || 'Unbenannter Tagesordnungspunkt'}
                        >
                          {top || 'Unbenannter Tagesordnungspunkt'}
                        </div>
                        {jobActive && summaryJob?.top_ids.includes(topIdAt(index)) && <div className="text-xs text-blue-700">Im laufenden Auftrag</div>}
                      </div>
                    </div>
                  </button>
                </div>
              );
            })}
          </div>
        </div>}

        {/* Summary Content */}
        <div className={`summary-panes review-pane grid gap-3 lg:grid-rows-[minmax(0,3fr)_minmax(0,2fr)] ${hasTops ? '' : 'lg:col-span-2'}`}>
          {/* Summary Box */}
          <div className="review-pane bg-white rounded-lg border border-gray-200 flex flex-col">
            <div className="shrink-0 rounded-t-lg px-4 py-3 border-b border-gray-200 bg-gray-50 flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-medium text-gray-900">
                {hasTops ? tops[selectedTop] : 'Gesamtes Gespräch'}
              </h3>
              <div className="flex flex-wrap gap-2">
                {editingTop === selectedSummaryIndex ? (
                  <>
                    <button
                      onClick={saveEdit}
                      className="px-3 py-1 text-sm bg-green-500 text-white rounded hover:bg-green-600"
                    >
                      Speichern
                    </button>
                    <button
                      onClick={cancelEdit}
                      className="px-3 py-1 text-sm bg-gray-200 text-gray-700 rounded hover:bg-gray-300"
                    >
                      Abbrechen
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      onClick={handleCopy}
                      disabled={!summaries[selectedSummaryIndex]}
                      className="flex items-center gap-2 p-2 text-sm text-gray-600 hover:bg-gray-200 rounded disabled:opacity-50 disabled:cursor-not-allowed"
                      title={copied ? 'Kopiert!' : 'In Zwischenablage kopieren'}
                    >
                      {copied ? (
                        <svg className="w-4 h-4 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                        </svg>
                      ) : (
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                        </svg>
                      )}
                      {copied ? 'Kopiert!' : 'Kopieren'}
                    </button>
                    <button
                      onClick={() => startEditing(selectedSummaryIndex)}
                      className="flex items-center gap-2 p-2 text-sm text-gray-600 hover:bg-gray-200 rounded"
                      title="Bearbeiten"
                    >
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                      </svg>
                      Bearbeiten
                    </button>
                    {['review_required', 'failed'].includes(selectedSummaryState?.status ?? '') && summaries[selectedSummaryIndex]?.trim() && (
                      <button
                        type="button"
                        onClick={() => void onAcceptSummary(selectedSummaryIndex)}
                        disabled={busy}
                        className="rounded bg-green-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-green-700 disabled:opacity-50"
                      >
                        Bestehende übernehmen
                      </button>
                    )}
                    <button
                      onClick={() => setRegenerationCandidate([selectedSummaryIndex])}
                      disabled={busy}
                      title={regenerationDisabledHint}
                      className="rounded border border-blue-300 px-3 py-1.5 text-sm font-medium text-blue-700 hover:bg-blue-50 disabled:opacity-50"
                    >
                      Neu generieren
                    </button>
                  </>
                )}
              </div>
            </div>
            {selectedSummaryState?.status === 'review_required' && (
              <div className="border-b border-yellow-200 bg-yellow-50 px-4 py-3 text-sm text-yellow-900">
                {hasTops ? 'TOP geändert.' : 'Transkript geändert.'} Zusammenfassung prüfen, bearbeiten oder neu generieren.
                {selectedSummaryState.change_reasons?.length ? (
                  <ul className="mt-2 list-disc pl-5">
                    {selectedSummaryState.change_reasons.map((reason) => (
                      <li key={reason}>{CHANGE_REASON_LABELS[reason] ?? reason}</li>
                    ))}
                  </ul>
                ) : null}
              </div>
            )}
            <div className={`review-scroll flex-1 p-4 ${editingTop === selectedSummaryIndex ? 'flex flex-col' : ''}`} tabIndex={editingTop === selectedSummaryIndex ? undefined : 0} role="region" aria-label="Zusammenfassung">
              {partial && editingTop !== selectedSummaryIndex && (
                <details key={selectedSummaryIndex} className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
                  <summary className="cursor-pointer font-medium">Unvollständigen Entwurf anzeigen</summary>
                  <p className="my-2">Die Neuberechnung ist fehlgeschlagen. Die bisherige Fassung bleibt erhalten. Der folgende Entwurf ist nicht freigegeben.</p>
                  {partial.review?.review_warnings?.map((warning, index) => <p key={index}>{warning.message}</p>)}
                  <textarea aria-label="Unvollständiger Entwurf" rows={8} readOnly value={partial.summary}
                    className="mt-2 w-full rounded border border-amber-300 bg-white p-2 text-gray-800" />
                </details>
              )}
              {editingTop === selectedSummaryIndex ? (
                <textarea
                  autoFocus
                  value={editText}
                  onChange={(e: ChangeEvent<HTMLTextAreaElement>) => setEditText(e.target.value)}
                  aria-label="Zusammenfassung bearbeiten"
                  className="w-full min-h-80 flex-1 p-3 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 resize-y lg:min-h-0 lg:resize-none"
                />
              ) : hasReviewContent ? (
                <div className="space-y-3">
                  {selectedReview?.llm_usage?.processing_mode === 'fast' && <p className="text-xs text-gray-600">Ungeprüfter Entwurf. Fast – ohne automatische Inhaltsprüfung. Ungenauere Ergebnisse möglich.</p>}
                  {!staleEvidence && selectedReview?.llm_usage?.processing_mode !== 'fast' && selectedReview?.llm_usage?.processing_complete === true && (!isGemmaProse || reviewComplete) && (
                    <p className="text-xs text-gray-600">{isGemmaProse ? 'Verarbeitung und zwei unabhängige Inhaltsprüfungen abgeschlossen. Keine Garantie für Fehlerfreiheit.' : 'Automatische Quellen- und Vollständigkeitsprüfung abgeschlossen. Offene Prüffragen bleiben gesondert sichtbar.'}</p>
                  )}
                  {isGemmaProse && selectedReview?.llm_usage?.processing_mode !== 'fast' && !reviewComplete && <p className="text-xs text-amber-800">Entwurf erhalten; Inhaltsprüfung unvollständig oder für diese Fassung nicht aktuell.</p>}
                  {selectedWarnings.length > 0 && (
                    <div className="rounded-md border border-yellow-200 bg-yellow-50 px-3 py-2 text-sm text-yellow-900">
                      <div className="font-medium">Prüfhinweise</div>
                      <div className="mt-1 space-y-1">
                        {selectedWarnings.map((warning, index) => (
                          <button
                            key={`${warning.kind}-${warning.keyword ?? ''}-${index}`}
                            type="button"
                            onClick={() => jumpToTranscriptLine(warning.line_indices?.[0])}
                            className="block w-full text-left hover:underline disabled:no-underline"
                            disabled={staleEvidence || !warning.line_indices?.length || !topLines[warning.line_indices[0]!]}
                            title={warning.excerpt || warning.message}
                          >
                            {warning.message}
                            {isGemmaProse && warning.excerpt && <span className="block text-xs whitespace-pre-wrap">{warning.excerpt}</span>}
                          </button>
                        ))}

                      </div>
                    </div>
                  )}

                  {hasStructuredItems && structured ? (
                    <div className="space-y-3">
                      {SUMMARY_SECTIONS.map((section) => {
                        const items = structured[section.key] ?? [];
                        if (items.length === 0) return null;

                        return (
                          <section
                            key={section.key}
                            className={`border-l-4 pl-3 ${
                              section.important
                                ? 'border-blue-500'
                                : section.key === 'uncertainties'
                                  ? 'border-yellow-400'
                                  : 'border-gray-200'
                            }`}
                          >
                            <h4
                              className={`mb-2 text-sm font-semibold ${
                                section.important ? 'text-blue-900' : 'text-gray-800'
                              }`}
                            >
                              {section.label}
                            </h4>
                            <ul className="space-y-2">
                              {items.map((item, itemIndex) => {
                                const source = getSourceLink(section.key, itemIndex);
                                return (
                                  <li
                                    key={`${section.key}-${itemIndex}`}
                                    className="text-sm text-gray-700"
                                  >
                                    <div>{item}</div>
                                    {!staleEvidence && source?.grounding && <p className="text-xs font-medium">
                                      {source.grounding.evidence_status === 'exact' ? 'Exakt belegt · fachlich modellgeprüft' :
                                        source.grounding.evidence_status === 'source_range' ? 'Quelle eingegrenzt · unbestätigt' : 'Unbelegt · unbestätigter Vorschlag'}
                                    </p>}
                                    <div className="mt-1 flex flex-wrap gap-2">
                                      {staleEvidence && source ? (
                                        <span className="text-xs text-amber-900">Quelle nach Änderung prüfen</span>
                                      ) : source?.missing_source ? (
                                        <span className="rounded border border-yellow-300 bg-yellow-50 px-2 py-0.5 text-xs font-medium text-yellow-800">
                                          Quelle fehlt
                                        </span>
                                      ) : source?.line_indices?.length ? (
                                        source.line_indices.map((lineIndex, evidenceIndex) => <button
                                          key={lineIndex}
                                          disabled={!topLines[lineIndex]}
                                          type="button"
                                          onClick={() => jumpToTranscriptLine(lineIndex)}
                                          className="rounded border border-blue-200 bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-700 hover:bg-blue-100"
                                          title={[source.excerpt, ...(source.source_ids ?? [])].filter(Boolean).join(' · ') || 'Transkriptstelle anzeigen'}
                                        >
                                          Beleg {evidenceIndex + 1} {topLines[lineIndex]?.start != null ? formatTime(topLines[lineIndex]!.start) : ''}
                                        </button>)
                                      ) : null}
                                    </div>
                                  </li>
                                );
                              })}
                            </ul>
                          </section>
                        );
                      })}
                    </div>
                  ) : summaries[selectedSummaryIndex] && isGemmaProse ? (
                    <ProtocolText text={summaries[selectedSummaryIndex]!} />
                  ) : summaries[selectedSummaryIndex] ? (
                    <div className="prose max-w-none text-gray-700 whitespace-pre-wrap">
                      {summaries[selectedSummaryIndex]}
                    </div>
                  ) : (
                    <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
                      {hasTops ? 'Für diesen TOP liegt keine Zusammenfassung vor.' : 'Für das Gespräch liegt keine Zusammenfassung vor.'}
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex items-center justify-center h-full text-gray-400">
                  Keine Zusammenfassung vorhanden. Sie können einen Text eingeben oder generieren.
                </div>
              )}
            </div>
          </div>

          {/* Original Transcript for this TOP */}
          <div className="review-pane bg-white rounded-lg border border-gray-200 flex flex-col">
            {/* Audio Player */}
            {audioUrl && (
              <div className="px-4 py-2 border-b border-gray-200 bg-gray-50">
                <AudioPlayer
                  audioUrl={audioUrl}
                  currentTime={seekTime}
                  onTimeUpdate={handleTimeUpdate}
                />
              </div>
            )}

            <div className="px-4 py-2 border-b border-gray-200 bg-gray-50">
              <h4 className="text-sm font-medium text-gray-700">
                Originaltranskript ({topLines.length} Zeilen)
              </h4>
            </div>
            <div ref={transcriptContainerRef} className="review-scroll flex-1 p-3 text-sm" tabIndex={0} role="region" aria-label="Originaltranskript">
              {topLines.length > 0 ? (
                topLines.map((line, index) => {
                  const originalIndex = transcript.indexOf(line);
                  const isCurrentLine = originalIndex === currentLineIndex;
                  return (
                    <div
                      key={index}
                      ref={(element) => {
                        transcriptLineRefs.current[index] = element;
                      }}
                      onDoubleClick={() => handleLineDoubleClick(line)}
                      className={`mb-1 px-2 py-1 rounded cursor-pointer hover:bg-gray-100 ${
                        isCurrentLine || activeSourceLine === index
                          ? 'ring-2 ring-blue-500 ring-offset-1 bg-blue-50'
                          : ''
                      }`}
                    >
                      <span className="font-medium text-gray-500">
                        {getDisplayName(line.speaker)}:
                      </span>{' '}
                      <span className="text-gray-700">{line.text}</span>
                      {audioUrl ? (
                        <button type="button" onClick={() => handleLineDoubleClick(line)} className="ml-2 rounded px-2 py-1 text-sm text-blue-700 hover:bg-blue-50" aria-label={`Audio ab ${formatTime(line.start)}`}>
                          Audio {formatTime(line.start)}
                        </button>
                      ) : <span className="ml-2 text-xs text-gray-500">[{formatTime(line.start)}]</span>}
                    </div>
                  );
                })
              ) : (
                <div className="text-gray-400 text-center py-4">
                  Keine Zeilen diesem TOP zugeordnet.
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {regenerationCandidate !== null && (
        <dialog ref={regenerationDialog}
          className="m-auto w-full max-w-[34rem] bg-transparent p-4 backdrop:bg-black/40"
          aria-modal="true" aria-labelledby="regeneration-title"
          onCancel={() => setRegenerationCandidate(null)}
          onKeyDown={event => {
            if (event.key === 'Escape') {
              event.preventDefault();
              setRegenerationCandidate(null);
            } else if (event.key === 'Tab') {
              event.preventDefault();
              const next = event.target === cancelRegeneration.current ? startRegeneration : cancelRegeneration;
              next.current?.focus();
            }
          }}>
          <div className="max-h-[calc(100dvh-2rem)] w-full max-w-lg overflow-y-auto rounded-xl bg-white p-6 shadow-xl">
            <h3 id="regeneration-title" className="text-lg font-semibold text-gray-950">
              {!hasTops ? 'Zusammenfassung des Gesprächs neu generieren?' : regenerationCandidate.length === 1 ? 'TOP-Zusammenfassung wirklich neu generieren?' : `${regenerationCandidate.length} TOP-Zusammenfassungen wirklich neu generieren?`}
            </h3>
            <p className="mt-3 text-sm text-gray-700">
              Ausgewählt: {hasTops ? regenerationCandidate.map(index => tops[index]).join(', ') : 'Gesamtes Gespräch'}.
              Im CPU-Modus kann dies mehrere Stunden dauern und erhebliche Serverleistung beanspruchen.
              Prüfen Sie vorher, ob die vorhandene Zusammenfassung nicht bereits ausreicht.
            </p>
            <p className="mt-2 text-sm text-gray-600">
              Der Job läuft serverseitig weiter. Sie können die Seite verlassen und später zurückkehren.
            </p>
            <div className="mt-6 flex flex-wrap justify-end gap-3">
              <button ref={cancelRegeneration} type="button" onClick={() => setRegenerationCandidate(null)} className="rounded border border-gray-300 px-4 py-2 text-sm">
                Abbrechen
              </button>
              <button
                ref={startRegeneration}
                type="button"
                onClick={async () => {
                  const indexes = regenerationCandidate;
                  setRegenerationCandidate(null);
                  if (onRegenerateSummaries) await onRegenerateSummaries(indexes);
                  else await onRegenerateSummary(indexes[0]!);
                }}
                className="rounded bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700"
              >
                Regenerierung verbindlich starten
              </button>
            </div>
          </div>
        </dialog>
      )}

      {/* Export Section */}
      <section id="protocol-export" aria-labelledby="protocol-export-title" tabIndex={-1} className="scroll-mt-32 rounded-lg border border-gray-200 bg-white p-4 sm:scroll-mt-24">
        <div className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <h3 id="protocol-export-title" className="font-medium text-gray-900">Protokoll exportieren</h3>
            <div className="flex flex-wrap gap-2">
              {(['docx', 'pdf', 'txt'] as ExportFormat[]).map((format) => (
                <button
                  key={format}
                  onClick={() => handleExport(format)}
                  disabled={pipelineIncomplete || exportingFormat !== null || !summariesAreFresh || busy || editingTop !== null}
                  className={`px-4 py-2 rounded-lg text-sm font-medium disabled:opacity-50 ${
                    format === 'docx' && !exportBlocked
                      ? 'bg-blue-600 text-white hover:bg-blue-700'
                      : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                  }`}
                >
                  {exportingFormat === format
                    ? 'Exportiert...'
                    : format === 'docx'
                      ? 'DOCX'
                      : format === 'pdf'
                        ? 'PDF'
                        : 'Text (.txt)'}
                </button>
              ))}
            </div>
          </div>

          <details className="rounded-lg border border-gray-200 bg-gray-50 px-3 py-2">
            <summary className="cursor-pointer text-sm font-medium text-gray-700">
              Sitzungsdaten und Exportoptionen
              {metadataMissing && <span className="ml-2 font-normal text-gray-600">· Daten ergänzen</span>}
            </summary>
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              <label className="text-sm font-medium text-gray-700">
                Gremium
                <input
                  value={exportMetadata.committee}
                  onChange={(event) => updateExportMetadata({ committee: event.target.value })}
                  className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 font-normal text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  placeholder="z. B. Hauptausschuss"
                />
              </label>
              <label className="text-sm font-medium text-gray-700">
                Datum
                <input
                  type="date"
                  value={exportMetadata.date}
                  onChange={(event) => updateExportMetadata({ date: event.target.value })}
                  className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 font-normal text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </label>
              <label className="text-sm font-medium text-gray-700">
                Ort
                <input
                  value={exportMetadata.location}
                  onChange={(event) => updateExportMetadata({ location: event.target.value })}
                  className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 font-normal text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  placeholder="z. B. Rathaus, Sitzungssaal"
                />
              </label>
              <label className="text-sm font-medium text-gray-700">
                Sitzungstitel
                <input
                  value={exportMetadata.title}
                  onChange={(event) => updateExportMetadata({ title: event.target.value })}
                  className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 font-normal text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  placeholder="Sitzungsprotokoll"
                />
              </label>
              <label className="text-sm font-medium text-gray-700 md:col-span-2">
                Teilnehmer
                <textarea
                  value={exportMetadata.participants.join('\n')}
                  onChange={(event) =>
                    updateExportMetadata({
                      participants: event.target.value
                        .split(/\n|;/)
                        .map((participant) => participant.trim())
                        .filter(Boolean),
                    })
                  }
                  className="mt-1 h-20 w-full resize-none rounded-md border border-gray-300 px-3 py-2 font-normal text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  placeholder="Eine Person pro Zeile"
                />
              </label>
            </div>

            <div className="mt-4 flex flex-wrap gap-4 text-sm text-gray-700">
              <label className="inline-flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={exportMetadata.includeSpeakerList}
                  onChange={(event) => updateExportMetadata({ includeSpeakerList: event.target.checked })}
                  className="h-4 w-4 rounded border-gray-300"
                />
                Sprecherliste
              </label>
              <label className="inline-flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={exportMetadata.includeTranscript}
                  onChange={(event) => updateExportMetadata({ includeTranscript: event.target.checked })}
                  className="h-4 w-4 rounded border-gray-300"
                />
                Transkript anfügen
              </label>
              <label className="inline-flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={exportMetadata.groupTranscriptByTop}
                  onChange={(event) => updateExportMetadata({ groupTranscriptByTop: event.target.checked })}
                  disabled={!exportMetadata.includeTranscript}
                  className="h-4 w-4 rounded border-gray-300 disabled:opacity-50"
                />
                TOP-Unterteilung
              </label>
              <label className="inline-flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={exportMetadata.includeGenerationNote}
                  onChange={(event) => updateExportMetadata({ includeGenerationNote: event.target.checked })}
                  className="h-4 w-4 rounded border-gray-300"
                />
                Generierungshinweis
              </label>
            </div>
          </details>

          {exportError && (
            <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {exportError}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
