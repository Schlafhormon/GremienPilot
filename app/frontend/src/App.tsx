import TopOrderOption from './components/TopOrderOption';
import ProcessingModeSwitch from './components/ProcessingModeSwitch';
import type { ProcessingMode } from './types';
import { mergeSummarySession } from './summarySync';
import { ACTIVE_PIPELINE_KEY, ACTIVE_SESSION_KEY, DELETED_SESSION_KEY, SESSION_DRAFT_KEY,
  clearPending, forgetSession, keepPending, pendingEdit } from './sessionDrafts';
import { readProcessingPreferences, rememberProcessingPreferences } from './processingPreferences';
import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";
import Layout from "./components/Layout";
import StepIndicator from "./components/StepIndicator";
import PdfSources from "./components/PdfSources";
import UploadStep from "./components/UploadStep";
import ProcessingStep from "./components/ProcessingStep";
import AssignmentStep from "./components/AssignmentStep";
import SummaryStep from "./components/SummaryStep";
import SessionHistory from "./components/SessionHistory";
import { UpdateOverlay, UpdateSettings } from "./components/UpdateControls";
import useAppUpdates from "./hooks/useAppUpdates";
import LLMSettingsPanel, {
  DEFAULT_LLM_SETTINGS,
  type LLMSettings,
} from "./components/LLMSettingsPanel";
import {
  startPipeline as apiStartPipeline,
  pollPipeline,
  getPipelineStatus,
  getPipelineResult,
  openRetainedPipelineResult,
  cancelPipeline,
  startSummaryJob,
  pollSummaryJob,
  cancelSummaryJob,
  acceptExistingSummary,
  checkBackendHealth,
  getServerCapabilities,
  detectAgenda,
  reextractSessionPDF,
  pollModelJob,
  pdfResultReviewable,
  type ModelJob,
  saveSession,
  loadSession,
  SessionConflictError,
  SessionNotFoundError,
} from "./api";
import type {
  PdfAgendaExtractionResult,
  AgendaDetectionResponse,
  AgendaProposals,
  ExportMetadata,
  MetadataOverrides,
  InvitationOrigin,
  PipelineJob,
  PipelineResultResponse,
  ProcessingStepProps,
  SessionResponse,
  ServerCapabilities,
  SessionSavePayload,
  SpeakerObservation,
  SummaryReview,
  SummaryState,
  SummaryJob,
  TranscriptLine,
} from "./types";

import { agendaSource, proposalsAreValid, summaryLineIndices } from "./agendaProposals";

// LocalStorage key for LLM settings
const LLM_SETTINGS_KEY = "llm-settings";
const SPEAKER_MEMORY_OPT_IN_KEY = "speaker-memory-opt-in";

// Initial editable TOP fields before a session is processed
const EMPTY_TOPS = ["", "", ""];
function newExportMetadata(): ExportMetadata {
  const date = new Date();
  const twoDigits = (value: number) => String(value).padStart(2, '0');
  return {
    committee: "",
    date: `${date.getFullYear()}-${twoDigits(date.getMonth() + 1)}-${twoDigits(date.getDate())}`,
    location: "",
    title: "Sitzungsprotokoll",
    participants: [],
    includeSpeakerList: true,
    includeTranscript: false,
    groupTranscriptByTop: false,
    includeGenerationNote: true,
  };
}

// Generic system prompt for conversations without TOPs
const GENERIC_SUMMARY_PROMPT = `Du bist ein Experte für die Zusammenfassung von Gesprächen und Audioaufnahmen.

Deine Aufgabe ist es, aus einem Transkript eine klare und strukturierte Zusammenfassung zu erstellen.

STIL:
- Sachlich und gut lesbar
- Dritte Person
- Paraphrasieren statt wörtlich zitieren

INHALT:
- Wesentliche Themen und Diskussionspunkte
- Wichtige Aussagen und Positionen der Teilnehmer
- Getroffene Entscheidungen oder Vereinbarungen
- Offene Punkte oder nächste Schritte

FORMAT:
- Kurze Gespräche (< 10 Äußerungen): 1-2 Absätze
- Mittlere Gespräche (10-50 Äußerungen): 2-3 Absätze
- Lange Gespräche (> 50 Äußerungen): 3-5 Absätze
- Direkt mit Inhalt beginnen, keine Einleitung
- NUR Fließtext, KEINE Markdown-Formatierung (keine **, keine #)
`;

interface SessionDraft extends SessionSavePayload {
  audio_url?: string | null;
  pipeline_id?: string | null;
}

interface AppRoute {
  view: "editor" | "history";
  sessionId: string | null;
}

function readRoute(): AppRoute {
  const sessionMatch = window.location.pathname.match(/^\/sessions\/([^/]+)\/?$/);
  if (sessionMatch) {
    return { view: "editor", sessionId: decodeURIComponent(sessionMatch[1]!) };
  }
  if (/^\/sessions\/?$/.test(window.location.pathname)) {
    return { view: "history", sessionId: null };
  }
  return { view: "editor", sessionId: null };
}

function serializeSessionPayload(payload: SessionSavePayload): string {
  const contentPayload = { ...payload };
  delete contentPayload.revision;
  delete contentPayload.current_step;
  // Server bookkeeping is not an editor change. Otherwise each successful
  // autosave schedules another one when summary timestamps are refreshed.
  contentPayload.summary_states = Object.fromEntries(Object.entries(payload.summary_states ?? {}).map(([key, state]) => {
    const content = { ...state };
    delete content.updated_at;
    return [key, content];
  }));
  return JSON.stringify(contentPayload);
}

function withApiBase(url?: string | null): string | null {
  if (!url) return null;
  if (/^https?:\/\//i.test(url)) return url;
  const baseUrl = import.meta.env.VITE_API_URL || "";
  return `${baseUrl}${url}`;
}

function normalizeSummaries(
  summaries: Record<number, string> | Record<string, string> | undefined
): Record<number, string> {
  const normalized: Record<number, string> = {};
  Object.entries(summaries ?? {}).forEach(([key, value]) => {
    const index = Number(key);
    if (Number.isFinite(index)) {
      normalized[index] = value;
    }
  });
  return normalized;
}

function normalizeSummaryReviews(
  reviews:
    | Record<number, SummaryReview>
    | Record<string, SummaryReview>
    | undefined
): Record<number, SummaryReview> {
  const normalized: Record<number, SummaryReview> = {};
  Object.entries(reviews ?? {}).forEach(([key, value]) => {
    const index = Number(key);
    if (Number.isFinite(index) && value) {
      normalized[index] = {
        ...value,
        structured: value.structured ?? null,
        source_links: value.source_links ?? [],
        review_warnings: value.review_warnings ?? [],
        fallback_used: value.fallback_used,
        chunks_processed: value.chunks_processed,
      };
    }
  });
  return normalized;
}

function normalizeSummaryStates(
  states: Record<number, SummaryState> | Record<string, SummaryState> | undefined
): Record<number, SummaryState> {
  const normalized: Record<number, SummaryState> = {};
  Object.entries(states ?? {}).forEach(([key, value]) => {
    const index = Number(key);
    if (Number.isFinite(index) && value) normalized[index] = value;
  });
  return normalized;
}

function normalizeLineText(text: string): string {
  return text.trim().replace(/\s+/g, ' ');
}

function currentSourceSnapshot(
  transcript: TranscriptLine[],
  indices: number[]
) {
  const snapshot: Array<{ line_id: string; speaker: string; text: string }> = [];
  indices.forEach(lineIndex => {
    const line = transcript[lineIndex]!;
    const previous = snapshot[snapshot.length - 1];
    if (previous?.speaker === line.speaker) {
      previous.text = normalizeLineText(`${previous.text} ${line.text}`);
    } else {
      snapshot.push({
        line_id: line.line_id ?? `legacy:${lineIndex}`,
        speaker: line.speaker,
        text: normalizeLineText(line.text),
      });
    }
  });
  return snapshot;
}

function flagChangedLabels(state: SummaryState, text: string | undefined, previousLabels: string[]): SummaryState {
  // The saved session reconciles unambiguous diarization placeholders.
  // Suspend direct export until that response arrives for any matching label.
  if (!text || state.status !== 'ready' || !previousLabels.some(label => label && text.includes(label))) return state;
  return { ...state, status: 'review_required', change_reasons: ['label_changed'] };
}

function hasTechnicalProcessingFailure(session: SessionResponse, detection?: AgendaDetectionResponse | null): boolean {
  const usage = (detection ?? session.agenda_proposals?.result)?.llm;
  return Boolean(usage?.enabled && ['failed', 'partial_failure', 'fallback', 'partial_fallback'].includes(usage.status)) ||
    Object.values(normalizeSummaryReviews(session.summary_reviews)).some(review =>
      review.review_warnings?.some(warning => warning.kind === 'summary_failed'));
}

const INCOMPLETE_PIPELINE_NOTICE = "Automatische Verarbeitung technisch unvollständig. Bitte prüfen Sie die Fehlermeldungen und fehlenden Zuordnungen oder Zusammenfassungen.";

function hasAnySummary(session: SessionResponse | SessionDraft): boolean {
  return Object.values(session.summaries ?? {}).some(
    (summary) => typeof summary === "string" && summary.trim() !== ""
  );
}

function hasAnySummaryArtifact(session: SessionResponse | SessionDraft): boolean {
  if (hasAnySummary(session)) {
    return true;
  }
  return Object.keys(session.summary_reviews ?? {}).length > 0;
}

export default function App() {
  const [route, setRoute] = useState<AppRoute>(() => readRoute());

  // Current step in wizard
  const [currentStep, setCurrentStep] = useState(1);
  const [isProcessing, setIsProcessing] = useState(false);
  const [startPhase, setStartPhase] = useState<ProcessingStepProps['startPhase']>('preparing');
  const [pipelineIssue, setPipelineIssue] = useState<ProcessingStepProps['issue']>(null);
  const [isCancellingPipeline, setIsCancellingPipeline] = useState(false);
  const pipelineRequestRef = useRef(0);

  // Backend status
  const [backendAvailable, setBackendAvailable] = useState<boolean | null>(
    null
  );

  // Data state
  const [initialPreferences] = useState(readProcessingPreferences);
  const [enforceTopOrder, setEnforceTopOrder] = useState(initialPreferences.enforceTopOrder);
  const [processingMode, setProcessingMode] = useState<ProcessingMode>(initialPreferences.mode);
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [pdfExtraction, setPdfExtraction] = useState<PdfAgendaExtractionResult | null>(null);
  const [pdfSourceJobId, setPdfSourceJobId] = useState<string | null>(null);
  const [hasPdfSource, setHasPdfSource] = useState(false);
  const [pdfJob, setPdfJob] = useState<ModelJob | null>(null);
  const [pdfCandidate, setPdfCandidate] = useState<PdfAgendaExtractionResult | null>(null);
  const [pdfExtractionError, setPdfExtractionError] = useState<string | null>(null);
  const [isExtractingPdf, setIsExtractingPdf] = useState(false);
  const [restoredPdfJob, setRestoredPdfJob] = useState<ModelJob | null>(null);
  const pdfAbortRef = useRef<AbortController | null>(null);
  const pdfRequestRef = useRef(0);
  const [tops, setTops] = useState<string[]>(initialPreferences.agenda === 'skip' ? [] : EMPTY_TOPS);
  const [topIds, setTopIds] = useState<string[]>([]);
  const [transcript, setTranscript] = useState<TranscriptLine[]>([]);
  const [assignments, setAssignments] = useState<(number | null)[]>([]);
  const [agendaProposals, setAgendaProposals] = useState<AgendaProposals | null>(null);
  const agendaDetection = agendaProposals?.result ?? null;
  const agendaDetectionStale = Boolean(agendaProposals) &&
    (!proposalsAreValid(agendaProposals, tops, topIds, transcript) ||
      (agendaProposals?.source?.enforce_top_order ?? false) !== enforceTopOrder);
  const [isDetectingAgenda, setIsDetectingAgenda] = useState(false);
  const [agendaJob, setAgendaJob] = useState<ModelJob | null>(null);
  const [restoredAgendaJob, setRestoredAgendaJob] = useState<ModelJob | null>(null);
  const agendaRequestRef = useRef(0);
  const agendaAbortRef = useRef<AbortController | null>(null);
  const agendaInputEpochRef = useRef(0);
  const agendaInputKey = JSON.stringify(agendaSource(tops, topIds, transcript));
  useEffect(() => {
    agendaInputEpochRef.current += 1;
    agendaAbortRef.current?.abort('detach');
  }, [agendaInputKey, enforceTopOrder, route.view, route.sessionId]);
  useEffect(() => {
    pdfRequestRef.current += 1;
    pdfAbortRef.current?.abort('detach');
  }, [route.view, route.sessionId]);
  const [agendaDetectionError, setAgendaDetectionError] = useState<string | null>(null);
  const [summaries, setSummaries] = useState<Record<number, string>>({});
  const [summaryReviews, setSummaryReviews] = useState<Record<number, SummaryReview>>({});
  const [summaryStates, setSummaryStates] = useState<Record<number, SummaryState>>({});
  const [exportMetadata, setExportMetadata] = useState<ExportMetadata>(newExportMetadata);
  const [metadataOverrides, setMetadataOverrides] = useState<MetadataOverrides>({});
  const invitationOrigin = useRef<InvitationOrigin | null>(null);
  const [isGeneratingSummary, setIsGeneratingSummary] = useState(false);
  const [summaryJob, setSummaryJob] = useState<SummaryJob | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [speakerNames, setSpeakerNames] = useState<Record<string, string>>({});
  const [sessionSpeakerConsent, setSessionSpeakerConsent] = useState(false);
  const [linkingSpeaker, setLinkingSpeaker] = useState(false);
  const [skippedAssignment, setSkippedAssignment] = useState(false);
  const [skipAgendaDetection, setSkipAgendaDetection] = useState(initialPreferences.agenda === 'skip');
  const [autoDetectTopsFromPdf, setAutoDetectTopsFromPdf] = useState(initialPreferences.agenda === 'pdf');
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [sessionRevision, setSessionRevision] = useState<number | null>(null);
  const [pipelineId, setPipelineId] = useState<string | null>(null);
  const [pipelineJob, setPipelineJob] = useState<PipelineJob | null>(null);
  const updates = useAppUpdates(isProcessing && (
    !pipelineJob || pipelineJob.stage === 'upload' || pipelineJob.stage === 'transcribe'
  ));
  const [pipelineNotice, setPipelineNotice] = useState<string | null>(null);
  const [openingRetainedResult, setOpeningRetainedResult] = useState(false);
  const [restoreCandidate, setRestoreCandidate] = useState<{
    sessionId: string | null;
    pipelineId: string | null;
    draft: SessionDraft | null;
  } | null>(null);
  const [isRestoringSession, setIsRestoringSession] = useState(false);
  const [sessionMessage, setSessionMessage] = useState<string | null>(null);
  const [sessionConflict, setSessionConflict] = useState<string | null>(null);
  const [isLoadingRouteSession, setIsLoadingRouteSession] = useState(
    () => readRoute().sessionId !== null
  );
  const lastSavedPayloadRef = useRef<string | null>(null);
  const loadedSessionBaselineRef = useRef<string | null>(null);
  const pendingSaveRef = useRef<(() => void) | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const sessionRevisionRef = useRef<number | null>(null);
  const activeSessionIdRef = useRef<string | null>(null);
  const saveChainRef = useRef(Promise.resolve(true));
  const saveConflictRef = useRef(false);
  const unsavedInMemory = useRef(false);
  const pauseOnConflict = useCallback((field: string) => {
    saveConflictRef.current = true;
    setSessionConflict(`${field} wurde gleichzeitig geändert. Automatisches Speichern pausiert. Sichern Sie Ihre Änderungen vor dem Neuladen.`);
  }, []);
  const [copying, setCopying] = useState(false);
  const handleMissingSession = useCallback((id: string) => {
    forgetSession(id);
    setRestoreCandidate(current => current?.sessionId === id ? null : current);
    const message = new SessionNotFoundError().message;
    if (activeSessionIdRef.current === id) {
      saveConflictRef.current = true;
      if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
      pendingSaveRef.current = null;
      setSessionConflict(message);
    } else {
      setSessionMessage(message);
    }
  }, []);
  useEffect(() => {
    const handleStorage = (event: StorageEvent) => {
      if (event.key !== DELETED_SESSION_KEY || !event.newValue) return;
      clearPending(event.newValue);
      if (event.newValue === activeSessionIdRef.current || event.newValue === restoreCandidate?.sessionId) {
        handleMissingSession(event.newValue);
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, [handleMissingSession, restoreCandidate?.sessionId]);

  const sourceLines = useMemo(() => !tops.some(top => top.trim())
    ? [transcript.map((_, index) => index)]
    : summaryLineIndices(transcript, assignments, topIds, agendaProposals),
    [tops, transcript, assignments, topIds, agendaProposals]);
  const effectiveSummaryStates = useMemo(() => {
    const noTopMode = tops.filter((top) => top.trim()).length === 0;
    const count = noTopMode ? 1 : tops.filter((top) => top.trim()).length;
    const next: Record<number, SummaryState> = {};
    for (let index = 0; index < count; index++) {
      const persisted = summaryStates[index];
      const snapshot = currentSourceSnapshot(transcript, sourceLines[index] ?? []);
      const baseline = persisted?.source_snapshot ?? snapshot;
      const semantic = (items: typeof snapshot) => normalizeLineText(items.map(({ text }) => text).join(' '));
      const semanticChange = JSON.stringify(semantic(snapshot)) !== JSON.stringify(semantic(baseline));
      const summaryExists = Boolean(summaries[index]?.trim());
      next[index] = {
        ...(persisted ?? {
          top_id: noTopMode ? `whole-session:${sessionId ?? ''}` : topIds[index] ?? `top:${index}`,
          status: summaryExists ? 'ready' : 'missing',
          source_snapshot: baseline,
        }),
        status:
          persisted?.status === 'queued' || persisted?.status === 'running'
            ? persisted.status
            : !summaryExists
              ? persisted?.status === 'failed' ? 'failed' : 'missing'
              : semanticChange
                ? 'review_required'
                : persisted?.status ?? 'ready',
        change_reasons: semanticChange
          ? persisted?.change_reasons?.length ? persisted.change_reasons : ['summary_input_changed']
          : persisted?.change_reasons ?? [],
      };
    }
    return next;
  }, [sourceLines, sessionId, summaries, summaryStates, topIds, tops, transcript]);
  const summariesAreFresh = Object.values(effectiveSummaryStates).every(
    (state) => state.status === 'ready'
  );
  const hasSummaryArtifactsInState = hasAnySummaryArtifact({
    tops,
    transcript,
    assignments,
    speaker_names: speakerNames,
    summaries,
    summary_reviews: summaryReviews,
    skipped_assignment: skippedAssignment,
  });

  const [jobId, setJobId] = useState<string | null>(null);
  const [rememberSpeakers, setRememberSpeakers] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SPEAKER_MEMORY_OPT_IN_KEY) === "true";
    } catch {
      return false;
    }
  });

  // LLM Settings state
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [llmSettings, setLlmSettings] = useState<LLMSettings>(() => {
    // Load from localStorage on initial render
    try {
      const saved = localStorage.getItem(LLM_SETTINGS_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        return { ...DEFAULT_LLM_SETTINGS,
          summaryStyle: parsed.summaryStyle === 'gemma4-custom' ? 'gemma4-custom' : 'gemma4-lora',
          customSummaryPrompt: typeof parsed.customSummaryPrompt === 'string' ? parsed.customSummaryPrompt : DEFAULT_LLM_SETTINGS.customSummaryPrompt,
          model: typeof parsed.model === 'string' ? parsed.model.trim() : '',
          systemPrompt: typeof parsed.systemPrompt === 'string' ? parsed.systemPrompt : DEFAULT_LLM_SETTINGS.systemPrompt };
      }
    } catch (e) {
      console.error("Failed to load LLM settings from localStorage:", e);
    }
    return DEFAULT_LLM_SETTINGS;
  });

  const [capabilityResult, setCapabilityResult] = useState<{ model: string; value: ServerCapabilities }>();
  const capabilities = capabilityResult?.model === llmSettings.model ? capabilityResult.value : undefined;
  useEffect(() => {
    const stop = new AbortController();
    const model = llmSettings.model;
    const check = () => {
      getServerCapabilities(model, stop.signal).then(value => {
        if (!stop.signal.aborted) setCapabilityResult({ model, value });
      }).catch(() => {
        if (!stop.signal.aborted) setCapabilityResult(undefined);
      });
    };
    check();
    window.addEventListener('online', check);
    return () => {
      stop.abort();
      window.removeEventListener('online', check);
    };
  }, [llmSettings.model]);

  const generationStyle = async () => {
    const server = capabilities ?? await getServerCapabilities(llmSettings.model);
    return server.gemma_prose
      ? { summaryStyle: llmSettings.summaryStyle, customSummaryPrompt: llmSettings.customSummaryPrompt }
      : {};
  };

  // Keep the draft independent of async capability checks. Filter preferences
  // only at the API boundary, using the same snapshot as the generation request.
  const persistSession = useCallback((draft: SessionSavePayload, useGemma = capabilities?.gemma_prose === true) =>
    saveSession(useGemma ? draft : { ...draft, summary_style: undefined, custom_summary_prompt: undefined }),
  [capabilities?.gemma_prose]);

  const navigate = useCallback((path: string, replace = false) => {
    if (replace) {
      window.history.replaceState(null, "", path);
    } else {
      window.history.pushState(null, "", path);
    }
    setRoute(readRoute());
  }, []);

  useEffect(() => {
    const handlePopState = () => {
      if (unsavedInMemory.current && !window.confirm('Lokale Sicherung nicht möglich. Sitzung trotzdem verlassen?')) {
        window.history.pushState(null, '', route.sessionId ? `/sessions/${encodeURIComponent(route.sessionId)}` : '/');
        return;
      }
      pendingSaveRef.current?.();
      setRoute(readRoute());
    };
    const warn = (event: BeforeUnloadEvent) => {
      if (!unsavedInMemory.current) return;
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener('beforeunload', warn);
    window.addEventListener("popstate", handlePopState);
    return () => {
      window.removeEventListener('beforeunload', warn);
      window.removeEventListener("popstate", handlePopState);
    };
  }, [route.sessionId]);

  const buildSessionPayload = useCallback(
    (overrides: Partial<SessionSavePayload> = {}): SessionSavePayload => ({
      pdf_source_job_id: overrides.pdf_source_job_id === undefined ? pdfSourceJobId : overrides.pdf_source_job_id,
      summary_style: overrides.summary_style ?? llmSettings.summaryStyle,
      custom_summary_prompt: overrides.custom_summary_prompt ?? llmSettings.customSummaryPrompt,
      processing_mode: overrides.processing_mode ?? processingMode,
      enforce_top_order: overrides.enforce_top_order ?? enforceTopOrder,
      session_id: overrides.session_id ?? sessionId,
      revision: overrides.revision ?? sessionRevision,
      job_id: overrides.job_id ?? jobId,
      current_step: overrides.current_step ?? currentStep,
      tops: overrides.tops ?? tops,
      top_ids: overrides.top_ids ?? topIds,
      transcript: overrides.transcript ?? transcript,
      assignments: overrides.assignments ?? assignments,
      agenda_proposals: overrides.agenda_proposals === undefined ? agendaProposals : overrides.agenda_proposals,
      speaker_names: overrides.speaker_names ?? speakerNames,
      summaries: overrides.summaries ?? summaries,
      summary_reviews: overrides.summary_reviews ?? summaryReviews,
      summary_states: overrides.summary_states ?? effectiveSummaryStates,
      export_metadata: overrides.export_metadata ?? exportMetadata,
      skipped_assignment: overrides.skipped_assignment ?? skippedAssignment,
    }),
    [
      pdfSourceJobId,
      llmSettings.summaryStyle,
      llmSettings.customSummaryPrompt,
      processingMode,
      enforceTopOrder,
      agendaProposals,
      assignments,
      currentStep,
      exportMetadata,
      jobId,
      sessionRevision,
      sessionId,
      skippedAssignment,
      speakerNames,
      summaryReviews,
      summaries,
      effectiveSummaryStates,
      topIds,
      tops,
      transcript,
    ]
  );
  const currentPayloadRef = useRef('');
  const latestPayloadRef = useRef(buildSessionPayload());
  const summaryBaselineRef = useRef<SessionSavePayload>(buildSessionPayload());
  useEffect(() => {
    latestPayloadRef.current = buildSessionPayload();
    currentPayloadRef.current = serializeSessionPayload(latestPayloadRef.current);
    if (loadedSessionBaselineRef.current && loadedSessionBaselineRef.current === latestPayloadRef.current.session_id) {
      // Opening the review normalizes legacy fields for display. Only save subsequent edits.
      lastSavedPayloadRef.current = currentPayloadRef.current;
      loadedSessionBaselineRef.current = null;
    }
  }, [buildSessionPayload]);

  const applySession = useCallback((session: SessionResponse | SessionDraft, preserveSummaryPreferences = false) => {
    pipelineRequestRef.current += 1;
    summaryBaselineRef.current = session;
    if (!preserveSummaryPreferences) setLlmSettings(settings => ({ ...settings,
      summaryStyle: session.summary_style ?? DEFAULT_LLM_SETTINGS.summaryStyle,
      customSummaryPrompt: session.custom_summary_prompt ?? DEFAULT_LLM_SETTINGS.customSummaryPrompt,
    }));
    setProcessingMode(session.processing_mode ?? "slow");
    setEnforceTopOrder(session.enforce_top_order ?? false);
    const nextSessionId = session.session_id ?? null;
    const nextRevision = session.revision ?? null;
    setSessionId(nextSessionId);
    activeSessionIdRef.current = nextSessionId;
    setSessionRevision(nextRevision);
    sessionRevisionRef.current = nextRevision;
    setSessionConflict(null);
    saveConflictRef.current = false;
    setJobId(session.job_id ?? null);
    // Older clients saved the export screen as the final pipeline step.
    const hasReview = Boolean(session.transcript?.length) || (session.current_step ?? 1) >= 2;
    setCurrentStep(hasReview ? 2 : 1);
    setTops(session.tops ?? EMPTY_TOPS);
    setTopIds(
      session.top_ids?.length === (session.tops?.length ?? 0)
        ? session.top_ids
        : (session.tops ?? []).map((_, index) =>
            normalizeSummaryStates(session.summary_states)[index]?.top_id ?? `top-${index}`
          )
    );
    setTranscript(session.transcript ?? []);
    setAssignments(session.assignments ?? []);
    setAgendaProposals(session.agenda_proposals ?? null);
    const restored = session as SessionResponse;
    setSessionSpeakerConsent(Boolean(restored.remember_speakers));
    setPdfSourceJobId(session.pdf_source_job_id ?? null);
    setHasPdfSource(restored.has_pdf_source ?? Boolean(restored.pdf_extraction?.document));
    setAgendaJob(restored.latest_agenda_job ?? null);
    setRestoredAgendaJob(restored.latest_agenda_job && restored.latest_agenda_job.state !== 'cancelled' &&
      restored.latest_agenda_job.job_id !== session.agenda_proposals?.job_id ? restored.latest_agenda_job : null);
    setPdfJob(restored.latest_pdf_job ?? null);
    setRestoredPdfJob(restored.latest_pdf_job && restored.latest_pdf_job.state !== 'cancelled' &&
      restored.latest_pdf_job.job_id !== session.pdf_source_job_id ? restored.latest_pdf_job : null);
    pdfRequestRef.current += 1;
    setIsExtractingPdf(false);
    setPdfCandidate(null);
    setPdfExtractionError(null);
    agendaRequestRef.current += 1;
    setIsDetectingAgenda(false);
    setAgendaDetectionError(null);
    setSpeakerNames(session.speaker_names ?? {});
    setSkipAgendaDetection(Boolean(session.skipped_assignment));
    setSummaries(normalizeSummaries(session.summaries));
    setSummaryReviews(normalizeSummaryReviews(session.summary_reviews));
    setSummaryStates(normalizeSummaryStates(session.summary_states));
    const defaults = newExportMetadata();
    invitationOrigin.current = null;
    setMetadataOverrides({});
    setExportMetadata({
      ...defaults,
      ...(session.export_metadata ?? {}),
      includeTranscript:
        session.export_metadata?.includeTranscript ??
        session.export_metadata?.includeTranscriptExcerpt ??
        defaults.includeTranscript,
      groupTranscriptByTop:
        session.export_metadata?.groupTranscriptByTop ??
        defaults.groupTranscriptByTop,
    });
    setSkippedAssignment(Boolean(session.skipped_assignment));
    setAudioUrl(withApiBase(session.audio_url));
    setAudioFile(null);
    setPdfFile(null);
    setPdfExtraction(null);
    setAutoDetectTopsFromPdf(false);
    setPipelineId((session as SessionDraft).pipeline_id ?? null);
    setPipelineJob("latest_pipeline" in session ? session.latest_pipeline ?? null : null);
    setPdfExtraction("pdf_extraction" in session ? session.pdf_extraction ?? null : null);
    setSummaryJob(
      "latest_summary_job" in session ? session.latest_summary_job ?? null : null
    );
    setPipelineNotice(restored.latest_pipeline?.status === 'failed'
      ? restored.latest_pipeline.error || 'Die Verarbeitung ist fehlgeschlagen.'
      : restored.latest_pipeline?.status === 'cancelled' ? 'Verarbeitung abgebrochen.'
      : hasTechnicalProcessingFailure(restored) ? INCOMPLETE_PIPELINE_NOTICE : null);
    setIsProcessing(false);
    setIsGeneratingSummary(false);
    setPipelineIssue(null);
    setIsCancellingPipeline(false);
  }, []);

  const openSavedSession = useCallback((session: SessionResponse, discardEdits = false) => {
    saveChainRef.current = saveChainRef.current.then(() => true);
    unsavedInMemory.current = false;
    if (discardEdits) clearPending(session.session_id);
    const pending = discardEdits ? null : pendingEdit(session.session_id);
    if (!pending) {
      loadedSessionBaselineRef.current = session.session_id;
      applySession(session);
      return;
    }
    const conflicts: string[] = [];
    const merged = mergeSummarySession(pending.draft, pending.baseline, session, field => conflicts.push(field));
    loadedSessionBaselineRef.current = null;
    lastSavedPayloadRef.current = null;
    applySession({ ...session, ...(conflicts.length ? pending.draft : merged) });
    if (conflicts.length) {
      pauseOnConflict(conflicts[0]!);
    } else {
      summaryBaselineRef.current = session;
    }
  }, [applySession, pauseOnConflict]);

  const applyPipelineResult = useCallback((result: PipelineResultResponse) => {
    if (result.pipeline.retained_result_available) {
      // Keep the edited session intact; computed assignments belong to the copy.
      applySession(result.session, activeSessionIdRef.current === result.session.session_id);
      setPipelineJob(result.pipeline);
      setPipelineId(null);
      setIsProcessing(false);
      setPipelineIssue(null);
      setPipelineNotice('Die Sitzung wurde während der Verarbeitung geändert. Das berechnete Ergebnis steht als eigene Sitzung bereit.');
      localStorage.removeItem(ACTIVE_PIPELINE_KEY);
      return;
    }
    // A suggested name remains a candidate until the server confirms the link.
    const completedSession: SessionResponse = {
      ...result.session,
      summary_reviews: result.summary_reviews ?? result.session.summary_reviews,
    };
    const completedPipeline = { ...result.pipeline, warnings: result.warnings?.length ? result.warnings : result.pipeline.warnings };
    const agendaDetectionResult = result.agenda_detection ?? null;
    applySession(completedSession, activeSessionIdRef.current === result.session.session_id);

    setPipelineJob(completedPipeline);
    setPipelineId(null);
    setJobId(completedSession.job_id ?? result.job?.job_id ?? completedPipeline.transcription_job_id ?? null);
    setAgendaProposals(completedSession.agenda_proposals ??
      (agendaDetectionResult ? { version: 1, source: null, result: agendaDetectionResult } : null));
    setAgendaDetectionError(null);
    setIsProcessing(false);
    setPipelineIssue(null);
    setPipelineNotice(hasTechnicalProcessingFailure(completedSession, agendaDetectionResult)
      ? INCOMPLETE_PIPELINE_NOTICE : null);
    setCurrentStep(2);

    try {
      localStorage.removeItem(ACTIVE_PIPELINE_KEY);
    } catch (e) {
      console.error("Failed to clear active pipeline id:", e);
    }
  }, [applySession]);

  const resetSession = useCallback(() => {
    const preferences = readProcessingPreferences();
    pipelineRequestRef.current += 1;
    pdfRequestRef.current += 1;
    pdfAbortRef.current?.abort('detach');
    setIsExtractingPdf(false);
    setPdfJob(null);
    setPdfCandidate(null);
    setPdfExtractionError(null);
    setHasPdfSource(false);
    setPdfSourceJobId(null);
    setRestoredPdfJob(null);
    setAgendaJob(null);
    setRestoredAgendaJob(null);
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    agendaRequestRef.current += 1;
    setIsDetectingAgenda(false);
    setSessionId(null);
    activeSessionIdRef.current = null;
    setSessionRevision(null);
    sessionRevisionRef.current = null;
    setSessionConflict(null);
    saveConflictRef.current = false;
    setJobId(null);
    setPipelineId(null);
    setPipelineJob(null);
    setPipelineNotice(null);
    setCurrentStep(1);
    setAudioFile(null);
    setPdfFile(null);
    setPdfExtraction(null);
    setProcessingMode(preferences.mode);
    setEnforceTopOrder(preferences.enforceTopOrder);
    setTops(preferences.agenda === 'skip' ? [] : EMPTY_TOPS);
    setTopIds([]);
    setTranscript([]);
    setAssignments([]);
    setAgendaProposals(null);
    setAgendaDetectionError(null);
    setSummaries({});
    setSummaryReviews({});
    setSummaryStates({});
    setExportMetadata(newExportMetadata());
    invitationOrigin.current = null;
    setMetadataOverrides({});
    setAudioUrl(null);
    setSpeakerNames({});
    setSkippedAssignment(false);
    setSkipAgendaDetection(preferences.agenda === 'skip');
    setAutoDetectTopsFromPdf(preferences.agenda === 'pdf');
    setIsGeneratingSummary(false);
    setSummaryJob(null);
    setIsProcessing(false);
    setPipelineIssue(null);
    setIsCancellingPipeline(false);
    setSessionMessage(null);
    setRestoreCandidate(null);
    lastSavedPayloadRef.current = null;
    unsavedInMemory.current = false;
    saveChainRef.current = saveChainRef.current.then(() => true);
    try {
      localStorage.removeItem(ACTIVE_SESSION_KEY);
      localStorage.removeItem(ACTIVE_PIPELINE_KEY);
      localStorage.removeItem(SESSION_DRAFT_KEY);
    } catch (e) {
      console.error("Failed to clear session draft:", e);
    }
  }, []);

  // Check backend availability on mount
  useEffect(() => {
    checkBackendHealth().then(setBackendAvailable);
  }, []);

  // Detect restorable session on mount. Backend remains the source of truth.
  useEffect(() => {
    if (route.view !== "editor" || route.sessionId) {
      return;
    }
    try {
      const storedSessionId = localStorage.getItem(ACTIVE_SESSION_KEY);
      const storedPipelineId = localStorage.getItem(ACTIVE_PIPELINE_KEY);
      const storedDraft = localStorage.getItem(SESSION_DRAFT_KEY);
      const cached = storedDraft ? (JSON.parse(storedDraft) as SessionDraft) : null;
      const draft = cached && (!storedSessionId || cached.session_id === storedSessionId) ? cached : null;

      if (storedSessionId || storedPipelineId || draft?.session_id || draft?.pipeline_id) {
        setRestoreCandidate({
          sessionId: storedSessionId || draft?.session_id || null,
          pipelineId: storedPipelineId || draft?.pipeline_id || null,
          draft,
        });
      }
    } catch (e) {
      console.error("Failed to read session draft:", e);
    }
  }, [route.sessionId, route.view]);

  // Save LLM settings to localStorage when they change
  useEffect(() => {
    try {
      localStorage.setItem(LLM_SETTINGS_KEY, JSON.stringify(llmSettings));
    } catch (e) {
      console.error("Failed to save LLM settings to localStorage:", e);
    }
  }, [llmSettings]);

  useEffect(() => {
    try {
      localStorage.setItem(SPEAKER_MEMORY_OPT_IN_KEY, String(rememberSpeakers));
    } catch (e) {
      console.error("Failed to save speaker memory setting:", e);
    }
  }, [rememberSpeakers]);

  useEffect(() => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
    }

    if (
      !sessionId ||
      sessionRevision === null ||
      route.view === "history" ||
      isRestoringSession ||
      isLoadingRouteSession ||
      isProcessing ||
      (route.sessionId && route.sessionId !== sessionId) ||
      saveConflictRef.current
    ) {
      return;
    }

    const payload = buildSessionPayload();
    const draft: SessionDraft = {
      ...payload,
      session_id: sessionId,
      audio_url: audioUrl,
      pipeline_id: pipelineId,
    };

    try {
      localStorage.setItem(ACTIVE_SESSION_KEY, sessionId);
      if (pipelineId) {
        localStorage.setItem(ACTIVE_PIPELINE_KEY, pipelineId);
      } else {
        localStorage.removeItem(ACTIVE_PIPELINE_KEY);
      }
      localStorage.setItem(SESSION_DRAFT_KEY, JSON.stringify(draft));
    } catch (e) {
      // Large transcripts can exceed the browser quota. Keep the server session as the restore target.
      if (e instanceof DOMException && e.name === 'QuotaExceededError') {
        localStorage.removeItem(SESSION_DRAFT_KEY);
      } else {
        console.error("Failed to save local session draft:", e);
      }
    }

    const serializedPayload = serializeSessionPayload({
      ...payload,
      session_id: sessionId,
    });
    if (serializedPayload === lastSavedPayloadRef.current) {
      clearPending(sessionId);
      unsavedInMemory.current = false;
      return;
    }

    unsavedInMemory.current = !keepPending(sessionId, { draft: payload, baseline: summaryBaselineRef.current });
    if (linkingSpeaker || isGeneratingSummary || (summaryJob && ['pending', 'processing', 'cancelling'].includes(summaryJob.status))) return;

    const queueSave = () => {
      if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
      pendingSaveRef.current = null;
      saveTimerRef.current = null;
      const targetSessionId = sessionId;
      saveChainRef.current = saveChainRef.current
        .then(async () => {
          if (saveConflictRef.current || activeSessionIdRef.current !== targetSessionId) return false;
          const savedSession = await persistSession({
            ...payload,
            session_id: targetSessionId,
            revision: sessionRevisionRef.current,
          });
          if (activeSessionIdRef.current !== targetSessionId) return true;
          summaryBaselineRef.current = savedSession;
          const nextRevision = savedSession.revision ?? sessionRevisionRef.current;
          sessionRevisionRef.current = nextRevision;
          setSessionRevision(nextRevision);
          setTopIds((current) => JSON.stringify(current) === JSON.stringify(payload.top_ids)
            ? savedSession.top_ids ?? current : current);
          // A delayed save must not put old positional summaries back after
          // TOP insertion/deletion, speaker renaming or further manual edits.
          if (currentPayloadRef.current === serializedPayload) {
            clearPending(targetSessionId);
            unsavedInMemory.current = false;
            setSummaries(normalizeSummaries(savedSession.summaries));
            setSummaryReviews(normalizeSummaryReviews(savedSession.summary_reviews));
            setSummaryStates(normalizeSummaryStates(savedSession.summary_states));
          }
          lastSavedPayloadRef.current = serializedPayload;
          setSessionId(savedSession.session_id);
          activeSessionIdRef.current = savedSession.session_id;
          setSessionMessage(null);
          return true;
        })
        .catch((error) => {
          if (activeSessionIdRef.current !== targetSessionId) return true;
          if (error instanceof SessionNotFoundError) {
            handleMissingSession(targetSessionId);
            return false;
          }
          const message =
            error instanceof Error ? error.message : "Sitzung konnte nicht gespeichert werden";
          if (error instanceof SessionConflictError) {
            saveConflictRef.current = true;
            setSessionConflict(message);
          }
          setSessionMessage(message);
          console.error("Failed to save session:", error);
          return false;
        });
    };
    pendingSaveRef.current = queueSave;
    saveTimerRef.current = window.setTimeout(queueSave, 500);

    return () => {
      pendingSaveRef.current = null;
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
    };
  }, [
    audioUrl,
    buildSessionPayload,
    persistSession,
    handleMissingSession,
    isRestoringSession,
    isLoadingRouteSession,
    isProcessing,
    isGeneratingSummary,
    linkingSpeaker,
    summaryJob,
    pipelineId,
    route.sessionId,
    route.view,
    sessionId,
    sessionRevision,
    topIds,
  ]);

  const updatePipelineProcessingState = useCallback((status: PipelineJob) => {
    setPipelineJob(status);
    setPipelineId(status.status === 'cancelled' || status.status === 'failed' ? null : status.pipeline_id);
    setJobId(status.transcription_job_id ?? null);
    if (status.session_id && status.status !== 'completed') {
      setSessionId(status.session_id);
      activeSessionIdRef.current = status.session_id;
    }
  }, []);

  const pollPipelineToResult = useCallback(
    async (activePipelineId: string, initialStatus?: PipelineJob) => {
      const request = ++pipelineRequestRef.current;
      let latestStatus = initialStatus;
      const onStatus = (status: PipelineJob) => {
        if (request !== pipelineRequestRef.current) return;
        latestStatus = status;
        updatePipelineProcessingState(status);
      };
      setIsProcessing(true);
      setPipelineIssue(null);
      if (initialStatus) onStatus(initialStatus);

      try {
        const completedStatus = initialStatus?.status === 'completed'
          ? initialStatus
          : await pollPipeline(activePipelineId, onStatus);
        if (request !== pipelineRequestRef.current) return;
        onStatus(completedStatus);
        const result = await getPipelineResult(activePipelineId);
        if (request === pipelineRequestRef.current) applyPipelineResult(result);
      } catch (error) {
        if (request !== pipelineRequestRef.current) return;
        if (latestStatus?.status === 'failed' || latestStatus?.status === 'cancelled') {
          localStorage.removeItem(ACTIVE_PIPELINE_KEY);
          setIsCancellingPipeline(false);
          setPipelineIssue(null);
          return;
        }
        const kind = latestStatus?.status === 'completed' ? 'result' : 'status';
        const fallback = kind === 'result' ? 'Das Verarbeitungsergebnis konnte nicht geladen werden.' : 'Der Verarbeitungsstatus konnte nicht abgerufen werden.';
        setPipelineIssue({ kind, message: error instanceof Error ? error.message : fallback });
      }
    },
    [applyPipelineResult, updatePipelineProcessingState]
  );

  const previousViewRef = useRef(route.view);
  useEffect(() => {
    const fromHistory = previousViewRef.current === 'history';
    previousViewRef.current = route.view;
    if (route.view !== "editor" || !route.sessionId) {
      setIsLoadingRouteSession(false);
      return;
    }
    if (!fromHistory && activeSessionIdRef.current === route.sessionId) {
      setIsLoadingRouteSession(false);
      return;
    }

    let cancelled = false;
    setIsLoadingRouteSession(true);
    setSessionMessage(null);
    loadSession(route.sessionId)
      .then((restored) => {
        if (cancelled) return;
        openSavedSession(restored);
        const activePipeline = restored.latest_pipeline;
        if (
          activePipeline &&
          (activePipeline.status === "pending" || activePipeline.status === "processing")
        ) {
          void pollPipelineToResult(activePipeline.pipeline_id, activePipeline);
        }
      })
      .catch((error) => {
        if (cancelled) return;
        if (error instanceof SessionNotFoundError && route.sessionId) {
          handleMissingSession(route.sessionId);
          return;
        }
        const message =
          error instanceof Error ? error.message : "Sitzung konnte nicht geladen werden";
        setSessionMessage(message);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingRouteSession(false);
      });

    return () => {
      cancelled = true;
    };
  }, [handleMissingSession, openSavedSession, pollPipelineToResult, route.sessionId, route.view]);

  const activeSummaryJobId =
    summaryJob && ['pending', 'processing', 'cancelling'].includes(summaryJob.status)
      ? summaryJob.summary_job_id
      : null;

  const mergeServerSession = useCallback((refreshed: SessionResponse) => {
    if (activeSessionIdRef.current !== refreshed.session_id ||
        (refreshed.revision ?? 0) < (sessionRevisionRef.current ?? 0)) return;
    if (saveConflictRef.current) return;
    const merged = mergeSummarySession(latestPayloadRef.current, summaryBaselineRef.current, refreshed, pauseOnConflict);
    if (saveConflictRef.current) return;
    summaryBaselineRef.current = refreshed;
    latestPayloadRef.current = merged;
    sessionRevisionRef.current = refreshed.revision ?? sessionRevisionRef.current;
    setSessionRevision(sessionRevisionRef.current);
    setJobId(merged.job_id ?? null);
    setPdfSourceJobId(merged.pdf_source_job_id ?? null);
    setSessionSpeakerConsent(Boolean(refreshed.remember_speakers));
    setProcessingMode(merged.processing_mode ?? "slow");
    setLlmSettings(settings => ({ ...settings,
      summaryStyle: merged.summary_style ?? DEFAULT_LLM_SETTINGS.summaryStyle,
      customSummaryPrompt: merged.custom_summary_prompt ?? DEFAULT_LLM_SETTINGS.customSummaryPrompt,
    }));
    setEnforceTopOrder(merged.enforce_top_order ?? false);
    setTops(merged.tops);
    setTopIds(merged.top_ids ?? []);
    setTranscript(merged.transcript ?? []);
    setAssignments(merged.assignments);
    setSpeakerNames(merged.speaker_names);
    setAgendaProposals(merged.agenda_proposals ?? null);
    setSkippedAssignment(merged.skipped_assignment);
    if (merged.export_metadata) setExportMetadata(merged.export_metadata);
    setSummaries(normalizeSummaries(merged.summaries));
    setSummaryReviews(normalizeSummaryReviews(merged.summary_reviews));
    setSummaryStates(normalizeSummaryStates(merged.summary_states));
    setSessionMessage(null);
  }, [pauseOnConflict]);

  const saveSpeakerObservation = async (action: (revision?: number) => Promise<SpeakerObservation>) => {
    if (!sessionId || saveConflictRef.current) throw new Error('Bitte prüfen Sie zuerst den Sitzungsstand.');
    pendingSaveRef.current?.();
    setLinkingSpeaker(true);
    try {
      if (!await saveChainRef.current || sessionId !== activeSessionIdRef.current || saveConflictRef.current) {
        throw new Error('Sitzung konnte vor der Zuordnung nicht gespeichert werden.');
      }
      const updated = await action(sessionRevisionRef.current ?? undefined);
      const refreshed = await loadSession(sessionId);
      if (sessionId === activeSessionIdRef.current && currentPayloadRef.current === lastSavedPayloadRef.current) {
        loadedSessionBaselineRef.current = sessionId;
      }
      mergeServerSession(refreshed);
      return updated;
    } catch (error) {
      if (sessionId === activeSessionIdRef.current && error instanceof SessionConflictError) {
        saveConflictRef.current = true;
        setSessionConflict(error.message);
      }
      throw error;
    } finally {
      setLinkingSpeaker(false);
    }
  };

  const [summaryPollAttempt, setSummaryPollAttempt] = useState(0);
  useEffect(() => {
    if (!activeSummaryJobId || !sessionId || route.view !== 'editor' || route.sessionId !== sessionId) return;
    let cancelled = false;
    let retryTimer: number | undefined;
    const controller = new AbortController();
    setIsGeneratingSummary(true);
    const refresh = async () => {
      const refreshed = await loadSession(sessionId);
      if (cancelled || activeSessionIdRef.current !== sessionId) return;
      mergeServerSession(refreshed);
    };
    void pollSummaryJob(activeSummaryJobId, async (job) => {
      if (cancelled || !['pending', 'processing', 'cancelling'].includes(job.status)) return;
      await refresh();
      if (!cancelled) setSummaryJob(job);
    }, 1500, controller.signal)
      .then(async (completed) => {
        if (cancelled) return;
        // Keep the effect alive until the final results have been merged.
        await refresh();
        if (cancelled) return;
        setIsGeneratingSummary(false);
        setSummaryJob(completed);
      })
      .catch((error) => {
        if (cancelled) return;
        if (error instanceof SessionNotFoundError) {
          handleMissingSession(sessionId);
          return;
        }
        setSessionMessage(error instanceof Error ? error.message : 'Zusammenfassungsjob konnte nicht aktualisiert werden');
        retryTimer = window.setTimeout(() => setSummaryPollAttempt(value => value + 1), 3000);
      });
    return () => {
      cancelled = true;
      controller.abort();
      window.clearTimeout(retryTimer);
    };
  }, [activeSummaryJobId, sessionId, summaryPollAttempt, route.view, route.sessionId, mergeServerSession, handleMissingSession]);

  const handleRestoreSession = async () => {
    if (!restoreCandidate) return;

    setIsRestoringSession(true);
    setSessionMessage(null);

    try {
      if (restoreCandidate.pipelineId) {
        const status = await getPipelineStatus(restoreCandidate.pipelineId).catch(async error => {
          if (error?.status !== 404) throw error;
          if (localStorage.getItem(ACTIVE_PIPELINE_KEY) === restoreCandidate.pipelineId) {
            localStorage.removeItem(ACTIVE_PIPELINE_KEY);
          }
          setRestoreCandidate(null);
          if (restoreCandidate.sessionId) {
            const restored = await loadSession(restoreCandidate.sessionId);
            openSavedSession(restored);
            navigate(`/sessions/${encodeURIComponent(restored.session_id)}`, true);
          } else {
            setSessionMessage('Die Verarbeitung ist nicht mehr verfügbar.');
          }
          return null;
        });
        if (!status) return;
        setRestoreCandidate(null);
        if (status.status === "completed") {
          await pollPipelineToResult(status.pipeline_id, status);
        } else if (status.status === "failed" || status.status === "cancelled") {
          setPipelineJob(status);
          try {
            localStorage.removeItem(ACTIVE_PIPELINE_KEY);
          } catch (e) {
            console.error("Failed to clear active pipeline id:", e);
          }
          setPipelineId(null);
          const inactiveMessage = status.error || (status.status === 'cancelled'
            ? 'Verarbeitung abgebrochen' : 'Die Verarbeitung ist fehlgeschlagen');
          const fallbackSessionId = status.session_id ?? restoreCandidate.sessionId;
          if (fallbackSessionId) {
            try {
              const restored = await loadSession(fallbackSessionId);
              openSavedSession(restored);
              setPipelineId(null);
              setSessionMessage(`${inactiveMessage}. Gespeicherte Sitzung wurde geladen.`);
            } catch (loadError) {
              if (loadError instanceof SessionNotFoundError) {
                handleMissingSession(fallbackSessionId);
                return;
              }
              if (restoreCandidate.draft) {
                applySession({ ...restoreCandidate.draft, pipeline_id: null });
                setPipelineId(null);
                setSessionMessage(`${inactiveMessage}. Lokaler Draft wurde geladen.`);
              } else {
                const message =
                  loadError instanceof Error ? loadError.message : inactiveMessage;
                setSessionMessage(message);
              }
            }
          } else if (restoreCandidate.draft) {
            applySession({ ...restoreCandidate.draft, pipeline_id: null });
            setPipelineId(null);
            setSessionMessage(`${inactiveMessage}. Lokaler Draft wurde geladen.`);
          } else {
            setSessionMessage(inactiveMessage);
          }
        } else {
          void pollPipelineToResult(status.pipeline_id, status);
        }
      } else if (restoreCandidate.sessionId) {
        const restored = await loadSession(restoreCandidate.sessionId);
        openSavedSession(restored);
        const activePipeline = restored.latest_pipeline;
        if (activePipeline?.status === 'pending' || activePipeline?.status === 'processing') {
          void pollPipelineToResult(activePipeline.pipeline_id, activePipeline);
        }
      } else if (restoreCandidate.draft) {
        applySession(restoreCandidate.draft);
      }
      if (activeSessionIdRef.current) {
        navigate(
          `/sessions/${encodeURIComponent(activeSessionIdRef.current)}`,
          true
        );
      }
      setRestoreCandidate(null);
    } catch (error) {
      if (error instanceof SessionNotFoundError && restoreCandidate.sessionId) {
        handleMissingSession(restoreCandidate.sessionId);
      } else if (restoreCandidate.draft) {
        applySession(restoreCandidate.draft);
        setRestoreCandidate(null);
        setSessionMessage("Backend-Sitzung nicht verfügbar. Lokaler Draft wurde geladen.");
      } else {
        const message =
          error instanceof Error ? error.message : "Sitzung konnte nicht geladen werden";
        setSessionMessage(message);
      }
    } finally {
      setIsRestoringSession(false);
    }
  };

  // Start end-to-end pipeline via backend API
  const startPipeline = async () => {
    if (!audioFile || saveConflictRef.current) return;

    const request = ++pipelineRequestRef.current;
    setIsProcessing(true);
    setStartPhase('preparing');
    setPipelineJob(null);
    setPipelineId(null);
    setPipelineIssue(null);
    setPipelineNotice(null);

    try {
      const style = await generationStyle();
      if (request !== pipelineRequestRef.current) return;
      const submittedTops = skipAgendaDetection
        ? []
        : tops.map((top) => top.trim()).filter(Boolean);
      const shouldAutoDetectTopsFromPdf = Boolean(pdfFile) && !skipAgendaDetection && submittedTops.length === 0;
      const preparedSession = await persistSession(
        buildSessionPayload({
          current_step: 1,
          transcript: [],
          assignments: [],
          tops: submittedTops,
          summaries: {},
          summary_reviews: {},
          skipped_assignment: skipAgendaDetection,
        }),
        Boolean(style.summaryStyle)
      );
      if (request !== pipelineRequestRef.current) return;
      const activeSessionId = preparedSession.session_id;
      setSessionId(activeSessionId);
      activeSessionIdRef.current = activeSessionId;
      const preparedRevision = preparedSession.revision ?? null;
      setSessionRevision(preparedRevision);
      sessionRevisionRef.current = preparedRevision;
      navigate(`/sessions/${encodeURIComponent(activeSessionId)}`, true);
      localStorage.setItem(ACTIVE_SESSION_KEY, activeSessionId);

      setStartPhase('uploading');
      const pipeline = await apiStartPipeline(audioFile, {
        processingMode, enforceTopOrder,
        sessionId: activeSessionId,
        revision: preparedRevision,
        tops: submittedTops,
        pdfFile,
        pdfSourceJobId: pdfExtraction?.document?.job_id,
        metadataOverrides,
        autoDetectTopsFromPdf: shouldAutoDetectTopsFromPdf,
        model: llmSettings.model,
        summarySystemPrompt: llmSettings.systemPrompt,
        ...style,
        rememberSpeakers,
        skipAgendaDetection,
      });
      if (request !== pipelineRequestRef.current) return;
      localStorage.setItem(ACTIVE_PIPELINE_KEY, pipeline.pipeline_id);
      await pollPipelineToResult(pipeline.pipeline_id, pipeline);
    } catch (error) {
      if (request !== pipelineRequestRef.current) return;
      const errorMessage =
        error instanceof Error ? error.message : 'Die Verarbeitung konnte nicht gestartet werden.';
      setPipelineIssue({ kind: 'start', message: errorMessage });
    }
  };

  const canLeaveEditor = async () => {
    if (route.view === "history") return true;
    if (saveTimerRef.current !== null && pendingSaveRef.current) {
      window.clearTimeout(saveTimerRef.current);
      pendingSaveRef.current();
    }
    const saved = await saveChainRef.current;
    return (saved && !unsavedInMemory.current && !saveConflictRef.current) ||
      window.confirm('Die letzten Änderungen konnten nicht gespeichert werden. Sitzung trotzdem verlassen?');
  };

  const handleShowHistory = async () => {
    if (!await canLeaveEditor()) return;
    navigate("/sessions");
  };

  const handleStartNewSession = async () => {
    if (!await canLeaveEditor()) return;
    resetSession();
    navigate("/");
  };

  const handleOpenSession = (targetSessionId: string) => {
    resetSession();
    navigate(`/sessions/${encodeURIComponent(targetSessionId)}`);
  };

  const handleOpenRetainedResult = async () => {
    if (!pipelineJob || openingRetainedResult) return;
    setOpeningRetainedResult(true);
    try {
      const result = await openRetainedPipelineResult(pipelineJob.pipeline_id);
      handleOpenSession(result.session_id);
    } catch (error) {
      setPipelineNotice(error instanceof Error ? error.message : 'Verarbeitungsergebnis konnte nicht geöffnet werden');
    } finally {
      setOpeningRetainedResult(false);
    }
  };

  const handleReloadCurrentSession = async (targetSessionId = sessionId) => {
    if (!targetSessionId) return;
    setIsLoadingRouteSession(true);
    try {
      const restored = await loadSession(targetSessionId);
      openSavedSession(restored, true);
      setSessionMessage(null);
    } catch (error) {
      if (error instanceof SessionNotFoundError) {
        handleMissingSession(targetSessionId);
        return;
      }
      setSessionMessage(
        error instanceof Error ? error.message : "Sitzung konnte nicht geladen werden"
      );
    } finally {
      setIsLoadingRouteSession(false);
    }
  };

  const rescueCopy = async () => {
    if (!sessionId || copying) return;
    setCopying(true);
    try {
      const copy = await persistSession({
        ...buildSessionPayload(), session_id: null, revision: null, job_id: null,
        pdf_source_job_id: null, agenda_proposals: null, summary_states: {},
      });
      if (activeSessionIdRef.current !== sessionId) return;
      clearPending(sessionId);
      openSavedSession(copy);
      setSessionMessage(null);
      navigate(`/sessions/${encodeURIComponent(copy.session_id)}`, true);
    } catch (error) {
      setSessionConflict(error instanceof Error ? error.message : 'Kopie konnte nicht angelegt werden.');
    } finally {
      setCopying(false);
    }
  };

  const modeLocked = isProcessing || isDetectingAgenda || isExtractingPdf || isGeneratingSummary ||
    Boolean(pipelineJob && ['pending', 'processing'].includes(pipelineJob.status)) ||
    Boolean(summaryJob && ['pending', 'processing', 'cancelling'].includes(summaryJob.status));
  const handleProcessingModeChange = (mode: ProcessingMode) => {
    if (modeLocked) return;
    setProcessingMode(mode);
    rememberProcessingPreferences({ mode });
    // An unreviewed PDF cannot supply the verified agenda for a new Slow run.
    if (mode === 'slow' && pdfExtraction?.processing_mode === 'fast' && !transcript.length) {
      if (JSON.stringify(tops) === JSON.stringify(pdfExtraction.tops)) setTops(EMPTY_TOPS);
      setPdfExtraction(null);
      setAutoDetectTopsFromPdf(true);
    }
  };

  const handleTopOrderChange = (checked: boolean) => {
    if (modeLocked) return;
    setEnforceTopOrder(checked);
    rememberProcessingPreferences({ enforceTopOrder: checked });
  };

  // Handle step navigation
  const handleStep1Next = () => {
    if (backendAvailable === false) {
      // Show error - backend not available
      alert("Backend nicht erreichbar.");
      return;
    }
    startPipeline();
  };

  const showEditorStep = (step: 2 | 3) => {
    setCurrentStep(step);
    setPipelineNotice(null);
    requestAnimationFrame(() => {
      document.getElementById('session-steps')?.scrollIntoView({ block: 'start' });
      document.getElementById('editor-heading')?.focus({ preventScroll: true });
    });
  };

  const prepareSummaryAction = async (useGemma?: boolean) => {
    if (!sessionId || sessionId !== activeSessionIdRef.current) return;
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    await saveChainRef.current;
    if (saveConflictRef.current || sessionId !== activeSessionIdRef.current) return;
    const submitted = buildSessionPayload({ current_step: 3, revision: sessionRevisionRef.current });
    const persisted = await persistSession(submitted, useGemma);
    if (saveConflictRef.current || sessionId !== activeSessionIdRef.current) return;
    // Keep edits made in flight. Compare the normalized response with the
    // exact content just submitted, not with the older session on disk.
    summaryBaselineRef.current = submitted;
    mergeServerSession(persisted);
    if (!saveConflictRef.current) return persisted;
  };

  const handleSummaryActionError = (error: unknown) => {
    if (!sessionId || sessionId !== activeSessionIdRef.current) return;
    if (error instanceof SessionNotFoundError) {
      handleMissingSession(sessionId);
    } else if (error instanceof SessionConflictError) {
      saveConflictRef.current = true;
      setSessionConflict(error.message);
    } else {
      setSessionMessage(error instanceof Error ? error.message : 'Zusammenfassung konnte nicht aktualisiert werden.');
    }
  };

  const handleRegenerateSummaries = async (topIndexes: number[]) => {
    if (!sessionId || activeSummaryJobId || isGeneratingSummary || !topIndexes.length || saveConflictRef.current) return;
    setIsGeneratingSummary(true);
    try {
      const style = await generationStyle();
      const persisted = await prepareSummaryAction(Boolean(style.summaryStyle));
      if (!persisted) return;
      const revision = persisted.revision ?? sessionRevisionRef.current;
      const selectedIds = [...new Set(topIndexes)].map(topIndex =>
        normalizeSummaryStates(persisted.summary_states)[topIndex]?.top_id
          ?? (persisted.top_ids ?? topIds)[topIndex]
          ?? `whole-session:${sessionId}`);
      const started = await startSummaryJob(sessionId, {
        revision,
        topIds: selectedIds,
        ...style,
        model: llmSettings.model,
        systemPrompt: tops.filter((top) => top.trim()).length === 0 && llmSettings.systemPrompt === DEFAULT_LLM_SETTINGS.systemPrompt
          ? GENERIC_SUMMARY_PROMPT
          : llmSettings.systemPrompt,
      });
      if (sessionId === activeSessionIdRef.current) setSummaryJob(started);
    } catch (error) {
      handleSummaryActionError(error);
    } finally {
      if (sessionId === activeSessionIdRef.current) setIsGeneratingSummary(false);
    }
  };

  const handleAcceptSummary = async (topIndex: number) => {
    if (!sessionId || saveConflictRef.current) return;
    setIsGeneratingSummary(true);
    try {
      const persisted = await prepareSummaryAction();
      if (!persisted) return;
      const revision = persisted.revision ?? sessionRevisionRef.current;
      const topId = normalizeSummaryStates(persisted.summary_states)[topIndex]?.top_id
        ?? (persisted.top_ids ?? topIds)[topIndex]
        ?? `whole-session:${sessionId}`;
      const accepted = await acceptExistingSummary(sessionId, topId, revision);
      mergeServerSession(accepted);
    } catch (error) {
      handleSummaryActionError(error);
    } finally {
      if (sessionId === activeSessionIdRef.current) setIsGeneratingSummary(false);
    }
  };

  const handleCancelSummaryJob = async () => {
    if (!summaryJob) return;
    try {
      const cancelled = await cancelSummaryJob(summaryJob.summary_job_id);
      if (['pending', 'processing', 'cancelling'].includes(cancelled.status)) setSummaryJob(cancelled);
    } catch (error) {
      setSessionMessage(error instanceof Error ? error.message : 'Abbruch fehlgeschlagen');
    }
  };

  const handleReturnFromProcessing = () => {
    if (pipelineJob?.session_id && pipelineIssue?.kind !== 'start') {
      void handleReloadCurrentSession(pipelineJob.session_id);
      return;
    }
    setPipelineIssue(null);
    setIsProcessing(false);
  };

  const [pendingTopicChange, setPendingTopicChange] = useState<(() => void) | null>(null);
  const topicChangeDialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (pendingTopicChange) topicChangeDialog.current?.showModal();
  }, [pendingTopicChange]);
  useEffect(() => { setPendingTopicChange(null); }, [route.sessionId, route.view]);
  const enterTopics = useCallback((action: () => void) => {
    if (!tops.length && summaries[0]?.trim()) setPendingTopicChange(() => action);
    else action();
  }, [tops.length, summaries]);

  const handleDetectAgenda = useCallback(async (fresh = true, resume?: ModelJob) => {
    agendaAbortRef.current?.abort('detach');
    const controller = new AbortController();
    agendaAbortRef.current = controller;
    const requestId = ++agendaRequestRef.current;
    const inputEpoch = agendaInputEpochRef.current;
    const source = agendaSource(tops, topIds, transcript);
    setIsDetectingAgenda(true);
    setAgendaDetectionError(null);
    setAgendaJob(resume ?? null);
    let requestSource = resume?.source;
    let modelJobId = resume?.job_id;
    const onStatus = (job: ModelJob) => {
      if (requestId !== agendaRequestRef.current) return;
      modelJobId = job.job_id;
      requestSource = job.source ?? requestSource;
      setAgendaJob(job);
    };
    try {
      const result = resume ? await pollModelJob<AgendaDetectionResponse>(resume.job_id, controller.signal, onStatus) : await detectAgenda({
        tops, transcript, model: llmSettings.model, processingMode, enforceTopOrder,
        fresh, topIds, sessionId, signal: controller.signal, onStatus,
        preserveTranscriptStructure: true,
      });
      if (requestId !== agendaRequestRef.current) return;
      if (inputEpoch !== agendaInputEpochRef.current || (requestSource && (
        JSON.stringify(agendaSource(requestSource.tops, requestSource.top_ids, requestSource.transcript)) !== JSON.stringify(source) ||
        requestSource.processing_mode !== processingMode ||
        (requestSource.enforce_top_order ?? false) !== enforceTopOrder))) {
        setAgendaDetectionError("TOPs oder Transkript wurden während der Erkennung geändert. Bitte erneut berechnen");
        return;
      }
      // Models may append independently reviewed additions, preserving every
      // existing title, identity and manual line assignment.
      if (result.tops.length < tops.length || tops.some((title, index) => result.tops[index] !== title)) {
        throw new Error("Das Ergebnis verändert vorhandene Tagesordnungspunkte");
      }
      const nextTopIds = [...topIds, ...result.tops.slice(tops.length).map((_, offset) => {
        const item = result.llm?.provenance?.identities?.find(top => top.top_index === tops.length + offset);
        return item?.top_uid ?? item?.top_id ?? crypto.randomUUID();
      })];
      const proposals: AgendaProposals = { version: 1, job_id: modelJobId, source: { ...source,
        tops: result.tops, top_ids: nextTopIds, enforce_top_order: enforceTopOrder,
        pdf_extraction: pdfExtraction ?? agendaProposals?.source?.pdf_extraction }, result };
      if (!proposalsAreValid(proposals, result.tops, nextTopIds, transcript)) {
        throw new Error("Das Ergebnis passt nicht zum aktuellen Transkript oder zur Tagesordnung");
      }
      if (result.tops.length > tops.length) {
        enterTopics(() => {
          setTops(result.tops);
          setTopIds(nextTopIds);
          setSkippedAssignment(false);
          setSkipAgendaDetection(false);
          setAgendaProposals(proposals);
        });
        return;
      }
      // Even manual assignments made while awaiting detection remain untouched.
      setAgendaProposals(proposals);
    } catch (error) {
      if (requestId === agendaRequestRef.current) {
        if (controller.signal.reason === 'detach') return;
        if (error instanceof Error && error.message === 'Verarbeitung abgebrochen') setAgendaJob(job => job ? { ...job, state: 'cancelled' } : null);
        setAgendaDetectionError(error instanceof Error ? error.message : "Erkennung fehlgeschlagen");
      }
    } finally {
      if (requestId === agendaRequestRef.current) setIsDetectingAgenda(false);
    }
  }, [tops, topIds, transcript, processingMode, enforceTopOrder, llmSettings.model, sessionId, pdfExtraction, agendaProposals, enterTopics]);

  const handleExtractPdf = useCallback(async (resume?: ModelJob) => {
    if (!sessionId) return;
    const controller = new AbortController();
    pdfAbortRef.current = controller;
    const requestId = ++pdfRequestRef.current;
    setPdfJob(resume ?? null);
    setPdfCandidate(null);
    setPdfExtractionError(null);
    setIsExtractingPdf(true);
    const onStatus = (job: ModelJob) => {
      if (requestId === pdfRequestRef.current) setPdfJob(job);
    };
    try {
      const result = resume ? await pollModelJob<PdfAgendaExtractionResult>(resume.job_id, controller.signal, onStatus)
        : await reextractSessionPDF(sessionId, { model: llmSettings.model, processingMode, signal: controller.signal, onStatus });
      if (requestId !== pdfRequestRef.current) return;
      if (!pdfResultReviewable(result, processingMode) || !result.tops.length) {
        throw new Error('Die PDF-Extraktion ist unvollständig oder passt nicht zum gewählten Modus. Die bisherige TOP-Liste bleibt erhalten.');
      }
      setPdfCandidate(result);
    } catch (error) {
      if (requestId === pdfRequestRef.current) {
        if (error instanceof Error && error.message === 'Verarbeitung abgebrochen') setPdfJob(job => job ? { ...job, state: 'cancelled' } : null);
        setPdfExtractionError(error instanceof Error ? error.message : 'PDF-Extraktion fehlgeschlagen');
      }
    } finally {
      if (requestId === pdfRequestRef.current) setIsExtractingPdf(false);
    }
  }, [sessionId, llmSettings.model, processingMode]);

  useEffect(() => {
    if (isLoadingRouteSession || !sessionId || route.view !== 'editor' || route.sessionId !== sessionId) return;
    if (restoredAgendaJob) {
      setRestoredAgendaJob(null);
      void handleDetectAgenda(true, restoredAgendaJob);
    }
    if (restoredPdfJob) {
      setRestoredPdfJob(null);
      void handleExtractPdf(restoredPdfJob);
    }
  }, [isLoadingRouteSession, sessionId, route.view, route.sessionId, restoredAgendaJob, restoredPdfJob, handleDetectAgenda, handleExtractPdf]);

  const handleTranscriptStructureChange = () => {
    setAgendaDetectionError(null);
    setPipelineNotice(null);
  };

  const handleSpeakerNamesChange: Dispatch<SetStateAction<Record<string, string>>> = useCallback(action => {
    const next = typeof action === 'function' ? action(speakerNames) : action;
    if (next === speakerNames) return;
    setSpeakerNames(next);
    const changed = [...new Set([...Object.keys(speakerNames), ...Object.keys(next)])]
      .filter(id => (speakerNames[id] || id) !== (next[id] || id))
      .map(id => speakerNames[id] || id);
    if (changed.length) setSummaryStates(Object.fromEntries(Object.entries(effectiveSummaryStates)
      .map(([index, state]) => [index, flagChangedLabels(state, summaries[Number(index)], changed)])));
  }, [speakerNames, effectiveSummaryStates, summaries]);

  const handleTopsChange = (nextTops: string[], nextTopIds: string[]) => {
    const previousIds = topIds;
    const remap = <T,>(values: Record<number, T>): Record<number, T> => {
      const next: Record<number, T> = {};
      nextTopIds.forEach((topId, nextIndex) => {
        const previousIndex = previousIds.indexOf(topId);
        if (previousIndex >= 0 && values[previousIndex] !== undefined) {
          next[nextIndex] = values[previousIndex]!;
        }
      });
      return next;
    };
    setSummaries((values) => remap(values));
    setSummaryReviews((values) => remap(values));
    const nextStates = remap(effectiveSummaryStates);
    nextTopIds.forEach((id, i) => {
      const previousIndex = previousIds.indexOf(id);
      const title = tops[previousIndex];
      if (title && title !== nextTops[i] && nextStates[i]) {
        nextStates[i] = flagChangedLabels(nextStates[i]!, summaries[previousIndex], [title]);
      }
    });
    setSummaryStates(nextStates);
    setSkippedAssignment(!nextTops.length);
    setSkipAgendaDetection(!nextTops.length);
    setTopIds(nextTopIds);
    setTops(nextTops);
  };

  const handleApplyPdfCandidate = () => {
    if (!pdfCandidate || !pdfResultReviewable(pdfCandidate, processingMode) || isDetectingAgenda || isExtractingPdf) return;
    const sourceId = pdfCandidate.document?.job_id ?? pdfJob?.job_id;
    if (!sourceId) {
      setPdfExtractionError('Die neue PDF-Auswertung hat keine gespeicherte Quellenreferenz. Bitte erneut extrahieren.');
      return;
    }
    const nextTops = pdfCandidate.tops;
    const nextIds = nextTops.map(title => {
      const previous = tops.indexOf(title);
      return previous >= 0 && tops.lastIndexOf(title) === previous && nextTops.filter(t => t === title).length === 1
        ? topIds[previous] ?? crypto.randomUUID() : crypto.randomUUID();
    });
    setAssignments(current => current.map(index => {
      const id = index === null ? undefined : topIds[index];
      const nextIndex = id ? nextIds.indexOf(id) : -1;
      return nextIndex >= 0 ? nextIndex : null;
    }));
    handleTopsChange(nextTops, nextIds);
    setPdfExtraction(pdfCandidate);
    setPdfSourceJobId(sourceId);
    setHasPdfSource(true);
    setAgendaProposals(null);
    setAgendaDetectionError(null);
    setSkippedAssignment(false);
    setSkipAgendaDetection(false);
    setPipelineNotice('PDF-Tagesordnung übernommen. Die TOP-Zuordnung kann jetzt separat neu berechnet werden.');
    const metadata = pdfCandidate.metadata;
    setExportMetadata(current => ({ ...current,
      committee: current.committee || metadata.committee || '',
      location: current.location || metadata.location || '',
      date: current.date || metadata.date || '',
      title: current.title && current.title !== 'Sitzungsprotokoll' ? current.title : metadata.title || current.title,
    }));
    setPdfCandidate(null);
  };

  const handleCancelPipeline = async () => {
    if (!pipelineId || isCancellingPipeline) return;

    const request = pipelineRequestRef.current;
    setIsCancellingPipeline(true);
    setPipelineIssue(null);
    try {
      const cancelled = await cancelPipeline(pipelineId);
      if (request !== pipelineRequestRef.current) return;
      pipelineRequestRef.current += 1;
      updatePipelineProcessingState(cancelled);
      setIsCancellingPipeline(false);
    } catch (error) {
      if (request !== pipelineRequestRef.current) return;
      const message =
        error instanceof Error ? error.message : 'Die Verarbeitung konnte nicht abgebrochen werden.';
      setPipelineIssue({ kind: 'cancel', message });
      setIsCancellingPipeline(false);
      return;
    }
    localStorage.removeItem(ACTIVE_PIPELINE_KEY);
  };

  const updateOverlay = <UpdateOverlay updates={updates} />;

  if (route.view === "history") {
    return (
      <Layout
        updateOverlay={updateOverlay}
        onSettingsClick={() => setIsSettingsOpen(true)}
        onHistoryClick={handleShowHistory}
        onNewSessionClick={handleStartNewSession}
      >
        <LLMSettingsPanel
          capabilities={capabilities}
          isOpen={isSettingsOpen}
          onClose={() => setIsSettingsOpen(false)}
          settings={llmSettings}
          onSettingsChange={setLlmSettings}
        >
          <UpdateSettings updates={updates} />
        </LLMSettingsPanel>
        <SessionHistory
          onOpen={handleOpenSession}
          onNewSession={handleStartNewSession}
        />
      </Layout>
    );
  }

  if (isLoadingRouteSession) {
    return (
      <Layout
        updateOverlay={updateOverlay}
        onHistoryClick={handleShowHistory}
        onNewSessionClick={handleStartNewSession}
      >
        <div className="rounded-lg border border-gray-200 bg-white p-8 text-center text-gray-600">
          Sitzung wird geladen…
        </div>
      </Layout>
    );
  }

  // Filter out empty TOPs for display
  const validTops = tops.filter((t) => t.trim() !== "");

  return (
    <Layout
      updateOverlay={updateOverlay}
      wide={!isProcessing && currentStep > 1}
      onSettingsClick={() => setIsSettingsOpen(true)}
      onHistoryClick={handleShowHistory}
      onNewSessionClick={currentStep > 1 || isProcessing ? handleStartNewSession : undefined}
    >
      {/* LLM Settings Panel */}
      <LLMSettingsPanel
        capabilities={capabilities}
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        settings={llmSettings}
        onSettingsChange={setLlmSettings}
      >
        <UpdateSettings updates={updates} />
        {(currentStep > 1 || isProcessing) && (
          <section aria-label="Verarbeitung dieser Sitzung" className="space-y-3">
            <ProcessingModeSwitch mode={processingMode} onChange={handleProcessingModeChange} disabled={modeLocked} existingResults />
            <TopOrderOption checked={enforceTopOrder} onChange={handleTopOrderChange} disabled={modeLocked} />
          </section>
        )}
      </LLMSettingsPanel>

      {sessionConflict && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-yellow-300 bg-yellow-50 p-4 text-sm text-yellow-900">
          <span>{sessionConflict}</span>
          <button type="button" disabled={copying} onClick={() => void rescueCopy()}
            title="Kopie der Texte ohne Audio und PDF" className="rounded border border-yellow-900 px-3 py-2 font-medium">
            Als neue Sitzung sichern
          </button>
          <span>Die Kopie enthält die Texte ohne Audio und PDF.</span>
          <button
            type="button"
            onClick={() => void handleReloadCurrentSession()}
            className="rounded-md bg-yellow-900 px-3 py-2 font-medium text-white hover:bg-yellow-800"
          >
            Aktuellen Stand laden
          </button>
        </div>
      )}

      {/* Backend status indicator */}
      {backendAvailable === false && (
        <div className="mb-4 p-3 bg-yellow-50 border border-yellow-200 rounded-lg text-sm text-yellow-800">
          Backend nicht erreichbar.
        </div>
      )}

      {sessionMessage && !sessionConflict && (
        <p role="alert" className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{sessionMessage}</p>
      )}

      {restoreCandidate && (
        <div className="mb-4 bg-white border border-gray-200 rounded-lg p-3 flex flex-wrap items-center justify-between gap-3">
          <span className="text-sm font-medium text-gray-800">Letzte Sitzung verfügbar</span>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleRestoreSession}
              disabled={isRestoringSession}
              className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50"
            >
              {isRestoringSession ? "Wird geladen…" : "Letzte Sitzung fortsetzen"}
            </button>
            <button
              type="button"
              onClick={handleStartNewSession}
              className="px-4 py-2 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200"
            >
              Neue Sitzung starten
            </button>
          </div>
        </div>
      )}

      {!isProcessing && <StepIndicator currentStep={currentStep} />}

      {pendingTopicChange && (
        <dialog ref={topicChangeDialog} aria-labelledby="topic-change-heading" onCancel={() => setPendingTopicChange(null)}
          className="m-auto w-[calc(100%-2rem)] max-w-lg rounded-xl p-5 backdrop:bg-black/40">
          <h3 id="topic-change-heading" className="font-semibold">Protokoll nach TOPs gliedern?</h3>
          <p className="my-3 text-sm">Die Einzeltexte ersetzen die bisherige Gesamtfassung. Kopieren Sie den Text vor dem Wechsel, wenn Sie ihn behalten möchten.</p>
          <textarea aria-label="Bisherige Gesamtfassung" readOnly value={summaries[0]} rows={8} className="w-full rounded border p-2 text-sm" />
          <div className="mt-4 flex flex-wrap justify-end gap-3">
            <button type="button" className="rounded border px-3 py-2 text-sm" onClick={() => setPendingTopicChange(null)}>Abbrechen</button>
            <button type="button" className="rounded bg-red-700 px-3 py-2 text-sm text-white" onClick={() => {
              setSummaries({});
              setSummaryStates({});
              setSummaryReviews({});
              pendingTopicChange();
              setPendingTopicChange(null);
            }}>Gesamtfassung ablösen</button>
          </div>
        </dialog>
      )}

      {!isProcessing && (pipelineNotice || pipelineJob?.retained_result_available) && (
        <div className="mb-4 rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>{pipelineNotice || 'Ein separat gespeichertes Verarbeitungsergebnis steht zur Prüfung bereit.'}</span>
            {pipelineJob?.retained_result_available && (
              <button type="button" onClick={handleOpenRetainedResult} disabled={openingRetainedResult}
                className="rounded-lg bg-blue-600 px-4 py-2 font-medium text-white hover:bg-blue-700 disabled:opacity-50">
                {openingRetainedResult ? 'Ergebnis wird geöffnet…' : 'Ergebnis als eigene Sitzung öffnen'}
              </button>
            )}
          </div>
        </div>
      )}

      {isProcessing ? (
        <ProcessingStep
          startPhase={startPhase}
          pipeline={pipelineJob}
          issue={pipelineIssue}
          cancelling={isCancellingPipeline}
          onCancel={pipelineId ? handleCancelPipeline : undefined}
          onRetryStatus={pipelineId && !isCancellingPipeline ? () => void pollPipelineToResult(pipelineId, pipelineJob ?? undefined) : undefined}
          onReturn={handleReturnFromProcessing}
        />
      ) : currentStep === 1 ? (
        <UploadStep
          limits={capabilities}
          enforceTopOrder={enforceTopOrder}
          setEnforceTopOrder={handleTopOrderChange}
          processingMode={processingMode}
          setProcessingMode={handleProcessingModeChange}
          processingModeDisabled={modeLocked}
          onNext={handleStep1Next}
          audioFile={audioFile}
          setAudioFile={setAudioFile}
          pdfFile={pdfFile}
          setPdfFile={(file) => { setPdfFile(file); setPdfExtraction(null); setPdfSourceJobId(null); }}
          pdfExtraction={pdfExtraction}
          onPdfExtracted={setPdfExtraction}
          metadataOverrides={metadataOverrides}
          invitationOrigin={invitationOrigin}
          onMetadataEdit={patch => setMetadataOverrides(current => ({ ...current, ...patch }))}
          tops={tops}
          setTops={setTops}
          llmSettings={llmSettings}
          rememberSpeakers={rememberSpeakers}
          setRememberSpeakers={setRememberSpeakers}
          skipAgendaDetection={skipAgendaDetection}
          setSkipAgendaDetection={setSkipAgendaDetection}
          autoDetectTopsFromPdf={autoDetectTopsFromPdf}
          setAutoDetectTopsFromPdf={setAutoDetectTopsFromPdf}
          onAgendaPreferenceChange={agenda => rememberProcessingPreferences({ agenda })}
          exportMetadata={exportMetadata}
          setExportMetadata={setExportMetadata}
        />
      ) : currentStep === 2 ? (
        <AssignmentStep
          sourceLines={sourceLines}
          onNext={() => showEditorStep(3)}
          tops={validTops}
          setTops={setTops}
          topIds={topIds}
          onTopsChange={(next, ids) => enterTopics(() => handleTopsChange(next, ids))}
          transcript={transcript}
          setTranscript={setTranscript}
          assignments={assignments}
          setAssignments={setAssignments}
          agendaDetection={agendaDetection}
          pipelineWarnings={pipelineJob?.warnings}
          agendaDetectionError={agendaDetectionError}
          agendaDetectionStale={agendaDetectionStale}
          isDetectingAgenda={isDetectingAgenda}
          onDetectAgenda={handleDetectAgenda}
          onCancelAgenda={() => agendaAbortRef.current?.abort()}
          agendaJob={agendaJob}
          pdfJob={pdfJob}
          isExtractingPdf={isExtractingPdf}
          canExtractPdf={hasPdfSource}
          pdfExtractionError={pdfExtractionError}
          onExtractPdf={() => void handleExtractPdf()}
          onCancelPdf={() => pdfAbortRef.current?.abort()}
          pdfCandidate={pdfCandidate}
          onApplyPdfCandidate={pdfCandidate && pdfResultReviewable(pdfCandidate, processingMode) ? () => enterTopics(handleApplyPdfCandidate) : undefined}
          onTranscriptStructureChange={handleTranscriptStructureChange}
          audioUrl={audioUrl ?? undefined}
          speakerNames={speakerNames}
          setSpeakerNames={handleSpeakerNamesChange}
          onSaveObservation={saveSpeakerObservation}
          sessionId={sessionId}
          hasSummaries={hasSummaryArtifactsInState}
          rememberSpeakers={sessionSpeakerConsent}
        />
      ) : (
        <SummaryStep
          sourceLines={sourceLines}
          sessionId={sessionId}
          pipelineIncomplete={!!pipelineJob && pipelineJob.status !== 'completed'}
          onBack={() => showEditorStep(2)}
          tops={validTops}
          transcript={transcript}
          assignments={assignments}
          summaries={summaries}
          setSummaries={(next) => {
            const reviews = { ...summaryReviews };
            const states = { ...effectiveSummaryStates };
            Object.keys(next).map(Number).forEach(index => {
              if (next[index] === summaries[index]) return;
              if (reviews[index]?.structured?.verification?.source_contract === 'gemma-prose-review-v1') {
                const previous = reviews[index]!;
                reviews[index] = { ...previous, source_links: [],
                  structured: { ...previous.structured!, protocol_text: next[index],
                    verification: { ...previous.structured!.verification, review_complete: false, review_status: 'stale' } },
                  llm_usage: { ...previous.llm_usage, review_complete: false, review_status: 'stale', review_required: true },
                  review_warnings: [...previous.review_warnings.filter(w => w.kind !== 'verification_required'), {
                    kind: 'verification_required', severity: 'warning', line_indices: [], excerpt: '',
                    message: 'Text bearbeitet; Prüfhinweise beziehen sich auf die frühere Fassung.' }] };
              } else {
                delete reviews[index]; // Generated evidence no longer describes manual text.
              }
              if (states[index]) states[index] = { ...states[index]!, status: 'ready', origin: 'manual' };
            });
            setSummaries(next);
            setSummaryReviews(reviews);
            setSummaryStates(states);
          }}
          summaryReviews={summaryReviews}
          summaryStates={effectiveSummaryStates}
          onRegenerateSummary={(index) => handleRegenerateSummaries([index])}
          onRegenerateSummaries={handleRegenerateSummaries}
          topIds={topIds}
          onAcceptSummary={handleAcceptSummary}
          summaryJob={summaryJob}
          onCancelSummaryJob={handleCancelSummaryJob}
          isGenerating={isGeneratingSummary}
          summariesAreFresh={summariesAreFresh}
          audioUrl={audioUrl ?? undefined}
          speakerNames={speakerNames}
          exportMetadata={exportMetadata}
          setExportMetadata={setExportMetadata}
        />
      )}
      {!isProcessing && currentStep > 1 && <PdfSources result={pdfExtraction ?? agendaProposals?.source?.pdf_extraction} />}
    </Layout>
  );
}
