import { useState, useRef, useEffect, type DragEvent, type ChangeEvent } from 'react';
import type { AgendaInputMode, InvitationOrigin, MetadataOverrides, UploadStepProps, PdfAgendaExtractionResult } from '../types';
import { extractAgendaDataFromPDF, pdfResultUsable, pdfResultReviewable, pollModelJob, API_BASE, type ModelJob } from '../api';
import ProcessingModeSwitch from './ProcessingModeSwitch';
import PdfSources from './PdfSources';
import TopOrderOption from './TopOrderOption';

const meetingFields = ['committee', 'location', 'title', 'date'] as const;

function formatLimit(bytes: number) {
  if (bytes % (2 ** 30) === 0) return `${bytes / (2 ** 30)} GiB`;
  if (bytes % (2 ** 20) === 0) return `${bytes / (2 ** 20)} MiB`;
  return `${bytes.toLocaleString('de-DE')} Byte`;
}

export default function UploadStep({
  invitationOrigin,
  metadataOverrides = {},
  onMetadataEdit,
  limits,
  enforceTopOrder = false,
  setEnforceTopOrder,
  processingMode = 'slow',
  setProcessingMode,
  processingModeDisabled = false,
  onNext,
  audioFile,
  setAudioFile,
  pdfFile,
  setPdfFile,
  pdfExtraction,
  onPdfExtracted,
  tops,
  setTops,
  llmSettings,
  rememberSpeakers,
  setRememberSpeakers,
  skipAgendaDetection,
  setSkipAgendaDetection,
  autoDetectTopsFromPdf,
  setAutoDetectTopsFromPdf,
  onAgendaPreferenceChange,
  exportMetadata,
  setExportMetadata,
}: UploadStepProps) {
  const localOrigin = useRef<InvitationOrigin | null>(null);
  const origin = invitationOrigin ?? localOrigin;
  const currentInput = useRef('');
  currentInput.current = JSON.stringify({ tops, exportMetadata, processingMode });
  const extractionAbort = useRef<AbortController | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      extractionAbort.current?.abort('detach');
    };
  }, []);
  const [jobPhase, setJobPhase] = useState('');
  const [pdfJob, setPdfJob] = useState<ModelJob | null>(null);
  const [recovered, setRecovered] = useState<PdfAgendaExtractionResult | null>(null);
  const [savedJobId, setSavedJobId] = useState(() => localStorage.getItem('gremienpilot-pdf-job'));
  const audioInputRef = useRef<HTMLInputElement>(null);
  const pdfInputRef = useRef<HTMLInputElement>(null);
  const [dragActive, setDragActive] = useState(false);
  const [pdfDragActive, setPdfDragActive] = useState(false);
  const [showManualTops, setShowManualTops] = useState(() => tops.some(top => top.trim()));
  const [participantDraft, setParticipantDraft] = useState<{ text: string; participants: string[] }>();

  // PDF extraction state
  const [isExtractingTops, setIsExtractingTops] = useState(false);
  const [extractionError, setExtractionError] = useState<string | null>(null);
  const [extractedCount, setExtractedCount] = useState<number | null>(null);

  // Audio drag handlers
  const handleDrag = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dragenter' || e.type === 'dragover') {
      setDragActive(true);
    } else if (e.type === 'dragleave') {
      setDragActive(false);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      const file = e.dataTransfer.files[0];
      if (file.type.startsWith('audio/') || file.name.match(/\.(mp3|wav|m4a)$/i)) {
        setAudioFile(file);
      }
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.currentTarget.files?.[0];
    if (file) setAudioFile(file);
    e.currentTarget.value = '';
  };

  // PDF drag handlers
  const handlePdfDrag = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isExtractingTops && (e.type === 'dragenter' || e.type === 'dragover')) {
      setPdfDragActive(true);
    } else if (e.type === 'dragleave') {
      setPdfDragActive(false);
    }
  };

  const handlePdfDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setPdfDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (!isExtractingTops && file && (file.type === 'application/pdf' || /\.pdf$/i.test(file.name))) {
      selectPdf(file);
    }
  };

  const handlePdfFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.currentTarget.files?.[0];
    if (file) selectPdf(file);
    e.currentTarget.value = '';
  };

  const removeDerivedValues = () => {
    const source = origin.current;
    origin.current = null;
    if (!source || source.sha256 !== pdfExtraction?.document?.sha256) return { tops, exportMetadata };
    const manual = tops.filter((top, index) => source.titles[index] !== top);
    const restored = { ...exportMetadata };
    for (const key of meetingFields) {
      if (source.previous[key] !== undefined && !(key in metadataOverrides)) restored[key] = source.previous[key]!;
    }
    setTops(manual);
    setExportMetadata(restored);
    return { tops: manual, exportMetadata: restored };
  };

  const applyInvitation = (result: PdfAgendaExtractionResult, input = { tops, exportMetadata }) => {
    const titles = result.tops.map(top => top.trim()).filter(Boolean);
    const manual = input.tops.filter(top => top.trim());
    const previous: MetadataOverrides = {};
    const metadata = { ...input.exportMetadata };
    for (const key of meetingFields) {
      const value = result.metadata?.[key]?.trim();
      if (!value || key in metadataOverrides) continue;
      const untouched = !metadata[key].trim() || key === 'date' ||
        (key === 'title' && metadata.title === 'Sitzungsprotokoll');
      if (!untouched) continue;
      previous[key] = metadata[key];
      metadata[key] = value;
    }
    origin.current = {
      sha256: result.document?.sha256,
      titles: [...titles, ...manual.map(() => null)],
      previous,
    };
    onPdfExtracted?.(result);
    if (Object.keys(previous).length) setExportMetadata(metadata);
    if (titles.length) {
      setTops([...titles, ...manual]);
      setSkipAgendaDetection(false);
      setAutoDetectTopsFromPdf(false);
      setShowManualTops(true);
      setExtractedCount(titles.length);
    } else {
      setExtractionError('Keine TOPs im PDF gefunden. Bitte manuell eingeben.');
    }
  };

  const selectPdf = (file: File | null) => {
    extractionAbort.current?.abort('detach');
    const input = removeDerivedValues();
    setPdfFile(file);
    setPdfJob(null);
    setSavedJobId(null);
    if (savedJobId && localStorage.getItem('gremienpilot-pdf-job') === savedJobId) {
      localStorage.removeItem('gremienpilot-pdf-job');
    }
    setRecovered(null);
    setExtractionError(null);
    setExtractedCount(null);
    if (file) {
      setSkipAgendaDetection(false);
      if (!autoDetectTopsFromPdf) void extractTopsFromFile(file, input);
    }
  };

  const extractTopsFromFile = async (file: File, input = { tops, exportMetadata }) => {
    if (limits && file.size > limits.max_upload_bytes) return;
    extractionAbort.current?.abort('detach');
    const controller = new AbortController();
    extractionAbort.current = controller;
    const snapshot = JSON.stringify({ ...input, processingMode });
    currentInput.current = snapshot;
    setIsExtractingTops(true);
    setJobPhase('');
    setExtractionError(null);
    setExtractedCount(null);

    try {
      const extracted = await extractAgendaDataFromPDF(file, {
        model: llmSettings?.model,
        processingMode,
        signal: controller.signal,
        onStatus: job => {
          if (controller.signal.aborted || !mounted.current) return;
          setPdfJob(job);
          setSavedJobId(job.job_id);
          if (job.progress?.page) {
            const phase = (job.progress.pdf_phase ?? job.progress.phase) === 'pdf_review' ? 'Nachprüfung' : 'Auswertung';
            setJobPhase(`Seite ${job.progress.page}/${job.progress.total_pages} – ${phase}`);
          } else if (job.state === 'queued') {
            setJobPhase('Wartet auf Verarbeitung');
          } else if (job.state === 'retry_wait') {
            setJobPhase('Vorübergehend gestört. Erneuter Versuch folgt.');
          } else if (job.progress?.phase === 'loading') {
            setJobPhase('Modell wird geladen …');
          }
        },
      });
      if (controller.signal.aborted || !mounted.current) return;
      if (snapshot !== currentInput.current) {
        setExtractionError('Eingaben wurden geändert. PDF-Ergebnis wurde nicht übernommen.');
        return;
      }
      if (extracted.processing_complete === false) {
        setRecovered(extracted);
        return;
      }
      applyInvitation(extracted, input);
    } catch (error) {
      if (extractionAbort.current !== controller || controller.signal.reason === 'detach') return;
      const errorMessage = error instanceof Error ? error.message : 'Unbekannter Fehler';
      setExtractionError(errorMessage);
    } finally {
      if (extractionAbort.current === controller) setIsExtractingTops(false);
    }
  };

  // TOP management
  const addTop = () => {
    setTops([...tops, '']);
    setSkipAgendaDetection(false);
    if (skipAgendaDetection) setAutoDetectTopsFromPdf(true);
    setShowManualTops(true);
    setExtractedCount(null); // Clear success message when user modifies
  };

  const updateTop = (index: number, value: string) => {
    if (origin.current) origin.current.titles[index] = null;
    const newTops = [...tops];
    newTops[index] = value;
    setTops(newTops);
    if (value.trim()) {
      setSkipAgendaDetection(false);
      if (skipAgendaDetection) setAutoDetectTopsFromPdf(true);
      setShowManualTops(true);
    }
    setExtractedCount(null); // Clear success message when user modifies
  };

  const removeTop = (index: number) => {
    origin.current?.titles.splice(index, 1);
    if (tops.length > 1) {
      setTops(tops.filter((_, i) => i !== index));
    } else {
      setTops([]);
      setSkipAgendaDetection(true);
      setAutoDetectTopsFromPdf(false);
    }
    setExtractedCount(null); // Clear success message when user modifies
  };

  const clearAllTops = () => {
    setTops([]);
    setSkipAgendaDetection(true);
    setAutoDetectTopsFromPdf(false);
    setExtractedCount(null);
    setExtractionError(null);
  };

  const updateExportMetadata = (patch: Partial<typeof exportMetadata>) => {
    for (const field of meetingFields) {
      if (field in patch) onMetadataEdit?.({ [field]: patch[field] });
    }
    setExportMetadata({ ...exportMetadata, ...patch });
  };

  const restorePdfResult = async () => {
    if (!savedJobId) return;
    const controller = new AbortController();
    extractionAbort.current = controller;
    setIsExtractingTops(true);
    setJobPhase('Gespeicherte Auswertung wird geladen …');
    setExtractionError(null);
    try {
      const result = await pollModelJob<PdfAgendaExtractionResult>(savedJobId, controller.signal, setPdfJob);
      if (!pdfResultReviewable(result, processingMode)) {
        throw new Error(result.processing_mode === 'fast'
          ? 'Die gespeicherte Auswertung verwendet Fast. Wählen Sie Fast, um sie zu öffnen.'
          : 'PDF-Ergebnis benötigt weitere Prüfung.');
      }
      if (!controller.signal.aborted && mounted.current) setRecovered(result);
    } catch (error) {
      setExtractionError(error instanceof Error ? error.message : 'PDF-Auswertung nicht verfügbar');
    } finally {
      setIsExtractingTops(false);
    }
  };

  const applyRecoveredPdf = () => {
    if (!recovered) return;
    applyInvitation(recovered);
    setRecovered(null);
  };

  const selectAgendaMode = (mode: AgendaInputMode) => {
    onAgendaPreferenceChange(mode);
    setSkipAgendaDetection(mode === 'skip');
    setAutoDetectTopsFromPdf(mode === 'pdf');
    if (mode === 'skip') {
      selectPdf(null);
      setTops([]);
    } else if (mode === 'pdf' && (pdfExtraction || recovered)) {
      removeDerivedValues();
      setPdfFile(pdfFile);
      setRecovered(null);
      setPdfJob(null);
      setExtractedCount(null);
    } else if (skipAgendaDetection && tops.length === 0) {
      setTops(['']);
    } else if (mode === 'immediate' && pdfFile && !pdfExtraction && !recovered && validTopCount === 0) {
      void extractTopsFromFile(pdfFile);
    }
  };

  const validTopCount = tops.filter(top => top.trim()).length;
  const agendaMode = skipAgendaDetection ? 'skip' : autoDetectTopsFromPdf ? 'pdf' : 'immediate';
  const tooLarge = limits && [audioFile, pdfFile].find(file => file && file.size > limits.max_upload_bytes);
  const sizeError = limits && (tooLarge
    ? `${tooLarge === audioFile ? 'Audioaufnahme' : 'Einladung'} überschreitet das Dateilimit von ${formatLimit(limits.max_upload_bytes)}.`
    : (audioFile?.size ?? 0) + (pdfFile?.size ?? 0) >= limits.max_request_bytes
      ? `Gesamtlimit von ${formatLimit(limits.max_request_bytes)} einschließlich Formulardaten überschritten.` : null);
  const canProceed = !!audioFile && !isExtractingTops && !sizeError;
  const pdfResult = recovered ?? pdfExtraction;
  const summaryClass = 'cursor-pointer rounded-lg px-4 py-3.5 text-sm font-semibold text-slate-900 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600';
  const fieldClass = 'w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600';
  const textButtonClass = 'rounded px-2 py-1 text-sm font-medium text-blue-700 hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600';
  const fileButtonClass = 'cursor-pointer rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-900 hover:border-blue-400 hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600';

  return (
    <section aria-labelledby="new-session-heading" className="space-y-5">
      <h2 id="new-session-heading" className="text-2xl font-semibold tracking-tight text-slate-950 sm:text-3xl">
        Neue Sitzung
      </h2>

      <div className="grid items-start gap-4 sm:grid-cols-2">
        <section aria-labelledby="session-audio-heading" className="min-w-0 rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <h3 id="session-audio-heading" className="font-semibold text-slate-950">Audioaufnahme</h3>
            <span className="text-sm text-slate-600">Erforderlich</span>
          </div>
          <div
            className={`rounded-lg border border-dashed p-3 transition-colors ${dragActive ? 'border-blue-600 bg-blue-50' : 'border-slate-300 bg-slate-50'}`}
            onDragEnter={handleDrag}
            onDragLeave={handleDrag}
            onDragOver={handleDrag}
            onDrop={handleDrop}
          >
            <input ref={audioInputRef} type="file" accept="audio/*" onChange={handleFileChange} hidden />
            {audioFile && (
              <div role="status" className="mb-2 min-w-0 text-sm">
                <p className="break-all font-medium text-slate-900">{audioFile.name}</p>
                <p className="text-slate-600">{(audioFile.size / 1024 / 1024).toFixed(1)} MB</p>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-1">
              <button type="button" className={fileButtonClass} onClick={() => audioInputRef.current?.click()}>
                {audioFile ? 'Audio ersetzen' : 'Audiodatei auswählen'}
              </button>
              {audioFile && (
                <button type="button" className={textButtonClass} aria-label="Audiodatei entfernen" onClick={() => setAudioFile(null)}>
                  Entfernen
                </button>
              )}
            </div>
            {!audioFile && <p className="mt-2 text-sm text-slate-600">MP3, WAV oder M4A hierher ziehen.</p>}
          </div>
        </section>

        <section aria-labelledby="session-pdf-heading" className="min-w-0 rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <h3 id="session-pdf-heading" className="font-semibold text-slate-950">Einladung oder Tagesordnung</h3>
            <span className="text-sm text-slate-600">Optional</span>
          </div>
          <div
            className={`rounded-lg border border-dashed p-3 transition-colors ${pdfDragActive || isExtractingTops ? 'border-blue-600 bg-blue-50' : 'border-slate-300 bg-slate-50'}`}
            onDragEnter={handlePdfDrag}
            onDragLeave={handlePdfDrag}
            onDragOver={handlePdfDrag}
            onDrop={handlePdfDrop}
          >
            <input
              ref={pdfInputRef}
              type="file"
              accept=".pdf,application/pdf"
              onChange={handlePdfFileChange}
              disabled={isExtractingTops}
              hidden
            />
            {pdfFile && (
              <div role="status" className="mb-2 min-w-0 text-sm">
                <p className="break-all font-medium text-slate-900">{pdfFile.name}</p>
                {autoDetectTopsFromPdf && validTopCount === 0 && <p className="text-slate-600">Auswertung beim Start</p>}
              </div>
            )}
            {isExtractingTops ? (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <p role="status" className="text-sm font-medium text-blue-900">{jobPhase || 'PDF wird ausgewertet …'}</p>
                <button type="button" className={textButtonClass} onClick={() => extractionAbort.current?.abort()}>
                  Abbrechen
                </button>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-1">
                  <button type="button" className={fileButtonClass} onClick={() => pdfInputRef.current?.click()}>
                    {pdfFile ? 'PDF ersetzen' : 'PDF auswählen'}
                  </button>
                  {pdfFile && (
                    <button type="button" className={textButtonClass} aria-label="Einladung entfernen" onClick={() => selectPdf(null)}>
                      Entfernen
                    </button>
                  )}
                </div>
                {!pdfFile && <p className="mt-2 text-sm text-slate-600">PDF-Datei hierher ziehen.</p>}
              </>
            )}
          </div>

          {extractionError && (
            <div className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-800">
              <p role="alert">{extractionError}</p>
              <button type="button" className={textButtonClass} onClick={() => setExtractionError(null)}>
                Ausblenden
              </button>
            </div>
          )}
          {extractedCount !== null && (
            <p role="status" className="mt-3 text-sm font-medium text-emerald-800">
              {extractedCount} {extractedCount === 1 ? 'TOP' : 'TOPs'} erfolgreich extrahiert.
            </p>
          )}
          {savedJobId && !pdfResult && !isExtractingTops && (
            <button type="button" className={`mt-2 ${textButtonClass}`} onClick={restorePdfResult}>
              Gespeicherte PDF-Auswertung wieder öffnen
            </button>
          )}
          {!pdfResult?.document?.url && pdfJob?.documents?.map(document => (
            <a key={document.sha256} href={`${API_BASE}/api/model-jobs/${pdfJob.job_id}/documents/${document.sha256}`}
              target="_blank" rel="noreferrer" className="mt-2 block text-sm text-blue-700 underline">
              Hochgeladene Originaleinladung prüfen
            </a>
          ))}
          <PdfSources result={pdfResult} />
          {recovered && (
            <button type="button" className={`mt-2 ${textButtonClass}`} onClick={applyRecoveredPdf}>
              {!pdfResultUsable(recovered, processingMode)
                ? 'PDF-TOP-Entwurf übernehmen – Prüfung offen'
                : recovered.processing_mode === 'fast'
                  ? 'PDF-TOPs ohne Inhaltsprüfung übernehmen'
                  : 'Geprüfte PDF-TOPs übernehmen'}
            </button>
          )}
        </section>
      </div>

      {limits && <p className="text-sm text-slate-600">
        Maximal {formatLimit(limits.max_upload_bytes)} pro Datei und {formatLimit(limits.max_request_bytes)} insgesamt einschließlich Formulardaten.
      </p>}
      {sizeError && <p role="alert" className="text-sm text-red-800">{sizeError}</p>}
      <p className="text-sm text-slate-600">
        {rememberSpeakers
          ? 'Für Vorschläge speichert die Anwendung Stimmvektoren zur Aufnahme, bis die letzte verknüpfte Sitzung gelöscht wird. Erst Ihre Bestätigung speichert die Stimme im dauerhaften Profil.'
          : 'Ohne „Sprecher dauerhaft merken“ werden keine Stimmvektoren automatisch gespeichert. Sie können später einzelne Stimmen ausdrücklich einem dauerhaften Profil zuordnen.'}
      </p>
      <div className="flex sm:justify-end">
        <button
          type="button"
          onClick={onNext}
          disabled={!canProceed}
          className="w-full cursor-pointer rounded-lg bg-blue-700 px-5 py-3 text-sm font-semibold text-white hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-600 sm:w-auto"
        >
          Automatisch verarbeiten
        </button>
      </div>

      <div className="space-y-2">
        <details
          open={showManualTops}
          onToggle={event => setShowManualTops(event.currentTarget.open)}
          className="rounded-lg border border-slate-200 bg-white"
        >
          <summary className={summaryClass}>
            Tagesordnungspunkte {validTopCount > 0 && <span className="ml-1 font-normal text-slate-600">({validTopCount})</span>}
          </summary>
          <div className="space-y-3 border-t border-slate-100 p-4">
            <details className="text-sm text-slate-600">
              <summary className="cursor-pointer rounded font-medium focus-visible:outline-2 focus-visible:outline-blue-600">Hilfe zu TOP-Nummern</summary>
              <p className="mt-2">Geben Sie die Originalnummer mit ein, zum Beispiel 2.1 Schulbau. Bei wiederholten Nummern stellen Sie [Öffentlich] oder [Nichtöffentlich] voran. Ohne Nummer erfolgt die Zuordnung anhand des Inhalts.</p>
            </details>
            {tops.map((top, index) => (
              <div key={index} className="flex items-center gap-2">
                <input
                  type="text"
                  value={top}
                  onChange={event => updateTop(index, event.target.value)}
                  aria-label={`Tagesordnungseintrag ${index + 1}`}
                  placeholder="Nummer und Titel, z. B. 2.1 Schulbau"
                  className={fieldClass}
                />
                <button
                  type="button"
                  onClick={() => removeTop(index)}
                  aria-label={`Tagesordnungseintrag ${index + 1} entfernen`}
                  className="min-h-10 min-w-10 shrink-0 rounded-lg text-slate-600 hover:bg-red-50 hover:text-red-700 focus-visible:outline-2 focus-visible:outline-blue-600"
                >
                  <span aria-hidden="true">×</span>
                </button>
              </div>
            ))}
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" onClick={addTop} className={textButtonClass}>TOP hinzufügen</button>
              {validTopCount > 0 && <button type="button" onClick={clearAllTops} className={textButtonClass}>Alle TOPs löschen</button>}
            </div>
          </div>
        </details>

        <details className="rounded-lg border border-slate-200 bg-white">
          <summary className={summaryClass}>Sitzungsdaten für den Export</summary>
          <div className="grid gap-3 border-t border-slate-100 p-4 sm:grid-cols-2">
            <label className="space-y-1 text-sm font-medium text-slate-700">
              <span className="block">Gremium</span>
              <input value={exportMetadata.committee} onChange={event => updateExportMetadata({ committee: event.target.value })}
                className={fieldClass} placeholder="z. B. Hauptausschuss" />
            </label>
            <label className="space-y-1 text-sm font-medium text-slate-700">
              <span className="block">Datum</span>
              <input type="date" value={exportMetadata.date} onChange={event => updateExportMetadata({ date: event.target.value })}
                className={fieldClass} />
            </label>
            <label className="space-y-1 text-sm font-medium text-slate-700">
              <span className="block">Ort</span>
              <input value={exportMetadata.location} onChange={event => updateExportMetadata({ location: event.target.value })}
                className={fieldClass} />
            </label>
            <label className="space-y-1 text-sm font-medium text-slate-700">
              <span className="block">Sitzungstitel</span>
              <input value={exportMetadata.title} onChange={event => updateExportMetadata({ title: event.target.value })}
                className={fieldClass} />
            </label>
            <label className="space-y-1 text-sm font-medium text-slate-700 sm:col-span-2">
              <span className="block">Teilnehmer</span>
              <textarea
                value={participantDraft?.participants === exportMetadata.participants
                  ? participantDraft.text
                  : exportMetadata.participants.join('\n')}
                onChange={event => {
                  const text = event.target.value;
                  const participants = text.split(/\n|;/).map(name => name.trim()).filter(Boolean);
                  setParticipantDraft({ text, participants });
                  updateExportMetadata({ participants });
                }}
                className={fieldClass}
                rows={3}
                placeholder="Eine Person pro Zeile"
              />
            </label>
          </div>
        </details>

        <details className="rounded-lg border border-slate-200 bg-white">
          <summary className={summaryClass}>
            <span>Verarbeitungseinstellungen</span>
            {skipAgendaDetection && <span className="ml-2 font-normal text-slate-600">Ohne TOPs</span>}
          </summary>
          <div className="space-y-4 border-t border-slate-100 p-4">
            <label className="block max-w-sm space-y-1 text-sm font-medium text-slate-700">
              <span className="block">Tagesordnungserkennung</span>
              <select
                value={agendaMode}
                onChange={event => selectAgendaMode(event.target.value as AgendaInputMode)}
                aria-describedby="agenda-mode-help"
                disabled={isExtractingTops}
                className={fieldClass}
              >
                <option value="pdf">TOPs beim Sitzungsstart erkennen</option>
                <option value="immediate">TOPs aus PDF vor dem Start prüfen</option>
                <option value="skip">Ohne TOPs fortfahren</option>
              </select>
            </label>
            <p id="agenda-mode-help" className="-mt-2 text-sm text-slate-600">
              {agendaMode === 'pdf'
                ? 'Beim Start werden eingetragene TOPs verwendet. Fehlen sie, wird die Tagesordnung aus der Einladung oder, ohne PDF, aus dem Transkript ermittelt.'
                : agendaMode === 'immediate'
                  ? 'Beim Auswählen der PDF werden TOPs und Sitzungsdaten sofort ausgelesen. Sie können beides prüfen und bearbeiten, bevor Sie die Aufnahme verarbeiten.'
                  : 'Das gesamte Gespräch wird ohne Aufteilung nach Tagesordnungspunkten zusammengefasst.'}
            </p>
            <ProcessingModeSwitch
              mode={processingMode}
              onChange={mode => {
                if (mode === 'slow' && pdfExtraction?.processing_mode === 'fast') {
                  removeDerivedValues();
                  setExtractedCount(null);
                }
                setRecovered(null);
                setProcessingMode?.(mode);
              }}
              disabled={processingModeDisabled || isExtractingTops}
            />
            <TopOrderOption checked={enforceTopOrder} onChange={setEnforceTopOrder} disabled={processingModeDisabled} />
            <label className="flex cursor-pointer items-start gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={rememberSpeakers}
                onChange={event => setRememberSpeakers(event.target.checked)}
                className="mt-0.5 size-4 rounded border-slate-300 accent-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
              />
              <span>
                Sprecher dauerhaft merken
                <span className="block text-xs text-slate-600">Sprecherprofile werden erst nach ausdrücklicher Bestätigung gespeichert.</span>
              </span>
            </label>
          </div>
        </details>
      </div>
    </section>
  );
}
