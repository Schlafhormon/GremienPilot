import { useState, useRef, useEffect, type MouseEvent } from 'react';
import type {
  AssignmentSuggestionSegment,
  AssignmentStepProps,
  TranscriptLine,
  TopColor,
} from '../types';
import TopSelect from './TopSelect';
import AudioPlayer from './AudioPlayer';
import ModelJobStatus from './ModelJobStatus';
import PdfSources from './PdfSources';
import { useAudioSync } from '../hooks/useAudioSync';
import SpeakerNameEditor from './SpeakerNameEditor';
import { mergedTiming } from '../transcriptTiming';

function formatTime(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

// Color palette for TOPs
const topColors: TopColor[] = [
  { bg: 'bg-blue-100', border: 'border-blue-300', text: 'text-blue-700', dot: 'bg-blue-500' },
  { bg: 'bg-green-100', border: 'border-green-300', text: 'text-green-700', dot: 'bg-green-500' },
  { bg: 'bg-yellow-100', border: 'border-yellow-300', text: 'text-yellow-700', dot: 'bg-yellow-500' },
  { bg: 'bg-purple-100', border: 'border-purple-300', text: 'text-purple-700', dot: 'bg-purple-500' },
  { bg: 'bg-pink-100', border: 'border-pink-300', text: 'text-pink-700', dot: 'bg-pink-500' },
  { bg: 'bg-indigo-100', border: 'border-indigo-300', text: 'text-indigo-700', dot: 'bg-indigo-500' },
  { bg: 'bg-red-100', border: 'border-red-300', text: 'text-red-700', dot: 'bg-red-500' },
  { bg: 'bg-orange-100', border: 'border-orange-300', text: 'text-orange-700', dot: 'bg-orange-500' },
];

// How many past assignment states to keep for the "Rückgängig" undo button.
const MAX_ASSIGNMENT_HISTORY = 20;

export default function AssignmentStep({
  onNext,
  tops,
  setTops,
  topIds = [],
  onTopsChange,
  transcript,
  setTranscript,
  assignments,
  sourceLines,
  setAssignments,
  agendaDetection,
  pipelineWarnings = [],
  agendaDetectionError,
  agendaDetectionStale = false,
  isDetectingAgenda = false,
  onDetectAgenda,
  onCancelAgenda,
  agendaJob,
  pdfJob,
  isExtractingPdf = false,
  canExtractPdf = false,
  pdfExtractionError,
  onExtractPdf,
  onCancelPdf,
  pdfCandidate,
  onApplyPdfCandidate,
  onTranscriptStructureChange,
  audioUrl,
  speakerNames,
  setSpeakerNames,
  onSaveObservation,
  sessionId,
  hasSummaries = false,
  rememberSpeakers = false,
}: AssignmentStepProps) {
  const [selectedTop, setSelectedTop] = useState(0);
  const [selectionStart, setSelectionStart] = useState<number | null>(null);
  const [selectedLineIndex, setSelectedLineIndex] = useState<number | null>(null);
  const [editingLine, setEditingLine] = useState<number | null>(null);
  const [editText, setEditText] = useState('');
  const [topTitleDraft, setTopTitleDraft] = useState(tops[0] ?? '');
  const [assignmentHistory, setAssignmentHistory] = useState<(number | null)[][]>([]);

  const stableTopIds = tops.map((_, index) => topIds[index] ?? `top-${index}`);
  const updateTops = (nextTops: string[], nextTopIds = stableTopIds) => {
    if (onTopsChange) onTopsChange(nextTops, nextTopIds);
    else setTops(nextTops);
  };
  const createStableId = () =>
    typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `local-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const transcriptContainerRef = useRef<HTMLDivElement>(null);
  const pendingClick = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Audio sync hook
  const {
    seekTime,
    currentLineIndex,
    handleTimeUpdate,
    seekToLine,
    isAutoScroll,
  } = useAudioSync(transcript);

  // Auto-scroll to current line during playback
  useEffect(() => {
    if (isAutoScroll && currentLineIndex >= 0 && transcriptContainerRef.current) {
      const lineElement = transcriptContainerRef.current.children[currentLineIndex] as HTMLElement;
      if (lineElement) {
        lineElement.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }
  }, [currentLineIndex, isAutoScroll]);

  useEffect(() => {
    if (selectedTop >= tops.length) {
      setSelectedTop(Math.max(0, tops.length - 1));
    }
  }, [selectedTop, tops.length]);

  useEffect(() => {
    setTopTitleDraft(tops[selectedTop] ?? '');
  }, [selectedTop, tops]);

  // Helper to get display name for a speaker
  const getDisplayName = (speakerId: string) => speakerNames[speakerId] || speakerId;

  const getColor = (topIndex: number): TopColor => topColors[topIndex % topColors.length]!;

  const getAssignmentCounts = (): Record<number, number> => {
    const counts: Record<number, number> = {};
    tops.forEach((_, index) => {
      counts[index] = sourceLines?.[index]?.length ?? assignments.filter((a) => a === index).length;
    });
    return counts;
  };

  const counts = getAssignmentCounts();

  // Apply a new assignments array while remembering the previous one, so an
  // accidental bulk re-assignment (e.g. a wide shift-click) can be undone.
  const applyAssignments = (next: (number | null)[]) => {
    setAssignmentHistory((history) => [
      ...history.slice(-(MAX_ASSIGNMENT_HISTORY - 1)),
      assignments,
    ]);
    setAssignments(next);
  };

  // A snapshot taken before the TOP list or the transcript lines changed could
  // reference TOPs or lines that no longer exist. This also covers changes made
  // outside this step, such as applying a re-extracted PDF agenda.
  const topIdentity = stableTopIds.join('\u0000');
  useEffect(() => {
    setAssignmentHistory([]);
  }, [topIdentity, transcript.length]);

  // A double-click delivers a normal click first. Hold the edit until we can
  // distinguish it from a seek. Flush before a different click or key action.
  const pendingAssignment = useRef<(() => void) | null>(null);
  useEffect(() => {
    const flush = (event: globalThis.MouseEvent | KeyboardEvent) => {
      if (event.type === 'mousedown' && (event as globalThis.MouseEvent).detail > 1) return;
      pendingAssignment.current?.();
    };
    window.addEventListener('mousedown', flush, true);
    window.addEventListener('keydown', flush, true);
    return () => {
      window.removeEventListener('mousedown', flush, true);
      window.removeEventListener('keydown', flush, true);
      if (pendingClick.current !== null) clearTimeout(pendingClick.current);
      pendingAssignment.current = null;
    };
  }, [sessionId, topIdentity, transcript.length, audioUrl]);

  const undoLastAssignmentChange = () => {
    const previous = assignmentHistory[assignmentHistory.length - 1];
    if (!previous) return;
    setAssignmentHistory((history) => history.slice(0, -1));
    if (previous.length === assignments.length) {
      setAssignments(previous);
    }
  };

  // Re-registered on every render so the handler always sees current state.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const isUndoShortcut =
        (event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === 'z';
      if (!isUndoShortcut || editingLine !== null) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      event.preventDefault();
      undoLastAssignmentChange();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  });

  const handleLineClick = (lineIndex: number, event: Pick<MouseEvent, 'detail' | 'shiftKey'>) => {
    if (editingLine === lineIndex) {
      return;
    }
    setSelectedLineIndex(lineIndex);

    // Double-click to seek audio
    const line = transcript[lineIndex];
    if (event.detail >= 2 && audioUrl && line) {
      if (pendingClick.current !== null) clearTimeout(pendingClick.current);
      pendingAssignment.current = null;
      seekToLine(lineIndex, line);
      return;
    }

    if (tops.length === 0) return;

    const { shiftKey } = event;
    if (audioUrl && event.detail === 1) {
      pendingAssignment.current = () => {
        if (pendingClick.current !== null) clearTimeout(pendingClick.current);
        pendingAssignment.current = null;
        assignLine(lineIndex, shiftKey);
      };
      pendingClick.current = setTimeout(pendingAssignment.current, 550);
    } else {
      assignLine(lineIndex, shiftKey);
    }
  };

  const assignLine = (lineIndex: number, shiftKey: boolean) => {
    if (shiftKey && selectionStart !== null) {
      // Range selection
      const start = Math.min(selectionStart, lineIndex);
      const end = Math.max(selectionStart, lineIndex);
      const newAssignments = [...assignments];
      for (let i = start; i <= end; i++) {
        newAssignments[i] = selectedTop;
      }
      applyAssignments(newAssignments);
      setSelectionStart(null);
    } else {
      // Single click - toggle or set
      const newAssignments = [...assignments];
      if (newAssignments[lineIndex] === selectedTop) {
        newAssignments[lineIndex] = null; // Unassign
      } else {
        newAssignments[lineIndex] = selectedTop;
      }
      applyAssignments(newAssignments);
      setSelectionStart(lineIndex);
    }
  };

  const applySuggestionSegment = (segment: AssignmentSuggestionSegment) => {
    if (agendaDetectionStale) return;
    const newAssignments = [...assignments];
    for (let i = segment.start_index; i <= segment.end_index; i++) {
      if (i >= 0 && i < newAssignments.length) {
        newAssignments[i] = segment.top_index;
      }
    }
    applyAssignments(newAssignments);
    setSelectedTop(segment.top_index);
    setSelectedLineIndex(segment.start_index);
  };

  const isReviewedSegment = (segment: AssignmentSuggestionSegment) => {
    const usage = agendaDetection?.llm;
    if (!usage?.processing_complete || !usage.review_complete) return false;
    const decisions = usage.line_results ?? [];
    for (let index = segment.start_index; index <= segment.end_index; index++) {
      const rows = decisions.filter(line => line.index === index);
      if (rows.length !== 1 || rows[0]?.status !== 'assigned' ||
          !['agreed', 'resolved'].includes(rows[0]?.review_status ?? '')) return false;
    }
    return true;
  };

  const applyAllSafeSuggestions = () => {
    if (!agendaDetection || agendaDetectionStale) {
      return;
    }

    const newAssignments = [...assignments];
    agendaDetection.segments
      .filter((segment) => !segment.uncertain && isReviewedSegment(segment))
      .forEach((segment) => {
        for (let i = segment.start_index; i <= segment.end_index; i++) {
          if (i >= 0 && i < newAssignments.length) {
            newAssignments[i] = segment.top_index;
          }
        }
      });
    applyAssignments(newAssignments);
  };

  const applyAllSuggestions = () => {
    if (!agendaDetection || agendaDetectionStale) {
      return;
    }
    applyAssignments(agendaDetection.assignments);
  };

  const renameSelectedTop = () => {
    const title = topTitleDraft.trim();
    if (!title || !tops[selectedTop]) {
      return;
    }
    const newTops = [...tops];
    newTops[selectedTop] = title;
    updateTops(newTops);
  };

  const addTop = () => {
    const insertionIndex = Math.min(selectedTop + 1, tops.length);
    const newTops = [...tops];
    newTops.splice(insertionIndex, 0, 'Neuer Tagesordnungspunkt');
    const newTopIds = [...stableTopIds];
    newTopIds.splice(insertionIndex, 0, createStableId());
    const newAssignments = assignments.map((assignment) => {
      if (assignment === null) return null;
      return assignment >= insertionIndex ? assignment + 1 : assignment;
    });
    updateTops(newTops, newTopIds);
    setAssignments(newAssignments);
    setSelectedTop(insertionIndex);
    setTopTitleDraft(newTops[insertionIndex] ?? '');
  };

  const deleteSelectedTop = () => {
    if (tops.length === 0) {
      return;
    }
    const newTops = tops.filter((_, index) => index !== selectedTop);
    const newTopIds = stableTopIds.filter((_, index) => index !== selectedTop);
    const newAssignments = assignments.map((assignment) => {
      if (assignment === null) return null;
      if (assignment === selectedTop) return null;
      return assignment > selectedTop ? assignment - 1 : assignment;
    });
    updateTops(newTops, newTopIds);
    setAssignments(newAssignments);
    setSelectedTop(Math.max(0, Math.min(selectedTop, newTops.length - 1)));
  };

  const mergeSelectedTopWithPrevious = () => {
    if (selectedTop <= 0) {
      return;
    }

    const newTops = [...tops];
    const newTopIds = [...stableTopIds];
    newTops[selectedTop - 1] = `${newTops[selectedTop - 1]} / ${newTops[selectedTop]}`;
    newTops.splice(selectedTop, 1);
    newTopIds.splice(selectedTop, 1);
    const newAssignments = assignments.map((assignment) => {
      if (assignment === null) return null;
      if (assignment === selectedTop) return selectedTop - 1;
      return assignment > selectedTop ? assignment - 1 : assignment;
    });
    updateTops(newTops, newTopIds);
    setAssignments(newAssignments);
    setSelectedTop(selectedTop - 1);
  };

  const getCurrentSegmentBounds = (lineIndex: number): { start: number; end: number } => {
    const value = assignments[lineIndex] ?? null;
    let start = lineIndex;
    let end = lineIndex;

    while (start > 0 && (assignments[start - 1] ?? null) === value) {
      start -= 1;
    }
    while (end < assignments.length - 1 && (assignments[end + 1] ?? null) === value) {
      end += 1;
    }

    return { start, end };
  };

  const assignCurrentSegmentToSelectedTop = () => {
    if (selectedLineIndex === null) {
      return;
    }
    const { start, end } = getCurrentSegmentBounds(selectedLineIndex);
    const newAssignments = [...assignments];
    for (let i = start; i <= end; i++) {
      newAssignments[i] = selectedTop;
    }
    applyAssignments(newAssignments);
  };

  const splitCurrentSegmentAtSelectedLine = () => {
    if (selectedLineIndex === null) {
      return;
    }
    const { end } = getCurrentSegmentBounds(selectedLineIndex);
    const newAssignments = [...assignments];
    for (let i = selectedLineIndex; i <= end; i++) {
      newAssignments[i] = selectedTop;
    }
    applyAssignments(newAssignments);
  };

  const mergeCurrentSegmentWithPrevious = () => {
    if (selectedLineIndex === null) {
      return;
    }
    const { start, end } = getCurrentSegmentBounds(selectedLineIndex);
    if (start === 0) {
      return;
    }
    const previousAssignment = assignments[start - 1] ?? null;
    const newAssignments = [...assignments];
    for (let i = start; i <= end; i++) {
      newAssignments[i] = previousAssignment;
    }
    applyAssignments(newAssignments);
  };

  const mergeCurrentSegmentWithNext = () => {
    if (selectedLineIndex === null) {
      return;
    }
    const { start, end } = getCurrentSegmentBounds(selectedLineIndex);
    if (end >= assignments.length - 1) {
      return;
    }
    const nextAssignment = assignments[end + 1] ?? null;
    const newAssignments = [...assignments];
    for (let i = start; i <= end; i++) {
      newAssignments[i] = nextAssignment;
    }
    applyAssignments(newAssignments);
  };

  const startLineEdit = (lineIndex: number, text: string) => {
    setEditingLine(lineIndex);
    setEditText(text);
  };

  const saveLineEdit = () => {
    if (editingLine === null) {
      return;
    }

    const currentLine = transcript[editingLine];
    if (!currentLine) {
      return;
    }

    const parts = editText
      .split(/\r?\n/)
      .map((part) => part.trim())
      .filter(Boolean);
    const texts = parts.length > 0 ? parts : [''];
    const duration = Math.max(0, currentLine.end - currentLine.start);
    const splitDuration = texts.length > 0 ? duration / texts.length : 0;
    const replacementLines = texts.map((text, index) => ({
      ...currentLine,
      line_id: index === 0 ? currentLine.line_id ?? createStableId() : createStableId(),
      text,
      timing: text === currentLine.text ? currentLine.timing : {
        source: 'manual_estimate', words: [], segments: currentLine.timing?.segments ?? [],
      },
      start: currentLine.start + splitDuration * index,
      end:
        index === texts.length - 1
          ? currentLine.end
          : currentLine.start + splitDuration * (index + 1),
    }));

    const updatedTranscript = [
      ...transcript.slice(0, editingLine),
      ...replacementLines,
      ...transcript.slice(editingLine + 1),
    ];
    setTranscript(updatedTranscript);

    if (replacementLines.length !== 1) {
      const currentAssignment = assignments[editingLine] ?? null;
      setAssignments([
        ...assignments.slice(0, editingLine),
        ...replacementLines.map(() => currentAssignment),
        ...assignments.slice(editingLine + 1),
      ]);
      onTranscriptStructureChange?.();
    }

    setSelectedLineIndex(editingLine);
    setEditingLine(null);
    setEditText('');
  };

  const cancelLineEdit = () => {
    setEditingLine(null);
    setEditText('');
  };

  const mergeLineWithPrevious = () => {
    if (selectedLineIndex === null || selectedLineIndex <= 0) {
      return;
    }

    const previousLine = transcript[selectedLineIndex - 1];
    const currentLine = transcript[selectedLineIndex];
    if (!previousLine || !currentLine) {
      return;
    }

    const mergedLine = {
      ...previousLine,
      text: [previousLine.text, currentLine.text].filter(Boolean).join(' '),
      timing: mergedTiming(previousLine, currentLine),
      start: Math.min(previousLine.start, currentLine.start),
      end: Math.max(previousLine.end, currentLine.end),
    };

    setTranscript([
      ...transcript.slice(0, selectedLineIndex - 1),
      mergedLine,
      ...transcript.slice(selectedLineIndex + 1),
    ]);
    setAssignments([
      ...assignments.slice(0, selectedLineIndex),
      ...assignments.slice(selectedLineIndex + 1),
    ]);
    setSelectedLineIndex(selectedLineIndex - 1);
    onTranscriptStructureChange?.();
  };

  const mergeLineWithNext = () => {
    if (selectedLineIndex === null || selectedLineIndex >= transcript.length - 1) {
      return;
    }

    const currentLine = transcript[selectedLineIndex];
    const nextLine = transcript[selectedLineIndex + 1];
    if (!currentLine || !nextLine) {
      return;
    }

    const mergedLine = {
      ...currentLine,
      text: [currentLine.text, nextLine.text].filter(Boolean).join(' '),
      timing: mergedTiming(currentLine, nextLine),
      start: Math.min(currentLine.start, nextLine.start),
      end: Math.max(currentLine.end, nextLine.end),
    };

    setTranscript([
      ...transcript.slice(0, selectedLineIndex),
      mergedLine,
      ...transcript.slice(selectedLineIndex + 2),
    ]);
    setAssignments([
      ...assignments.slice(0, selectedLineIndex + 1),
      ...assignments.slice(selectedLineIndex + 2),
    ]);
    onTranscriptStructureChange?.();
  };

  const mergeConsecutiveSameSpeakerLines = () => {
    if (transcript.length <= 1) {
      return;
    }

    const mergedTranscript: TranscriptLine[] = [];
    const mergedAssignments: (number | null)[] = [];

    for (let index = 0; index < transcript.length; index++) {
      const line = transcript[index];
      if (!line) {
        continue;
      }

      const assignment = assignments[index] ?? null;
      const previousLine = mergedTranscript[mergedTranscript.length - 1];
      const previousAssignment = mergedAssignments[mergedAssignments.length - 1] ?? null;

      if (
        previousLine &&
        previousLine.speaker === line.speaker &&
        previousAssignment === assignment
      ) {
        mergedTranscript[mergedTranscript.length - 1] = {
          ...previousLine,
          text: [previousLine.text, line.text].filter(Boolean).join(' '),
          timing: mergedTiming(previousLine, line),
          start: Math.min(previousLine.start, line.start),
          end: Math.max(previousLine.end, line.end),
        };
      } else {
        mergedTranscript.push(line);
        mergedAssignments.push(assignment);
      }
    }

    if (mergedTranscript.length === transcript.length) {
      return;
    }

    setTranscript(mergedTranscript);
    setAssignments(mergedAssignments);
    setSelectedLineIndex(null);
    setSelectionStart(null);
    setEditingLine(null);
    setEditText('');
    onTranscriptStructureChange?.();
  };

  const sharedByLine = new Map<number, number[]>();
  sourceLines?.forEach((indices, topIndex) => {
    indices.forEach(index => {
      if (assignments[index] === null && tops.length) {
        sharedByLine.set(index, [...(sharedByLine.get(index) ?? []), topIndex]);
      }
    });
  });
  const assignedCount = assignments.filter((a) => a !== null).length + sharedByLine.size;
  const totalCount = transcript.length;
  const hasTops = tops.length > 0;
  const canProceed = hasSummaries || !hasTops || assignedCount > 0;
  const selectedSegmentBounds =
    selectedLineIndex !== null ? getCurrentSegmentBounds(selectedLineIndex) : null;
  const detectedUnassignedCount = agendaDetection
    ? (agendaDetection.llm?.line_results?.length
      ? agendaDetection.llm.line_results.filter(line => line.status !== 'assigned').length
      : transcript.filter((_, index) => agendaDetection.assignments[index] == null).length)
    : 0;
  const undetectedTops = agendaDetection
    ? tops.filter((_, index) => !agendaDetection.segments.some((segment) => segment.top_index === index) &&
        !agendaDetection.llm?.line_results?.some(line => line.top_ids.some(id =>
          agendaDetection.llm?.provenance?.identities?.some(top => top.top_id === id && top.top_index === index))))
    : [];
  const safeSuggestionCount =
    agendaDetection?.segments.filter((segment) => !segment.uncertain && isReviewedSegment(segment))
      .length ?? 0;
  const uncertainSegmentCount =
    agendaDetection?.segments.filter((segment) => segment.uncertain).length ?? 0;
  const nextLabel = hasSummaries ? 'Zum Protokoll' : 'Zum Protokollentwurf';
  const reviewWarnings = [...new Set(
    [...pipelineWarnings, ...(agendaDetection?.warnings ?? [])].map(warning => warning.trim()).filter(Boolean)
  )];

  const showPdfStatus = isExtractingPdf || pdfExtractionError || (pdfJob && !['completed', 'cancelled', 'superseded'].includes(pdfJob.state));
  const showAgendaStatus = isDetectingAgenda || agendaDetectionError || (agendaJob && !['completed', 'cancelled', 'superseded'].includes(agendaJob.state));
  const pdfStatus = (
    <ModelJobStatus title="PDF-Extraktion" job={pdfJob} busy={isExtractingPdf} error={pdfExtractionError} onCancel={onCancelPdf} />
  );
  const agendaStatus = (
    <ModelJobStatus title="TOP-Zuordnung" job={agendaJob} busy={isDetectingAgenda} error={agendaDetectionError} onCancel={onCancelAgenda} />
  );

  const getDetectionSegmentForLine = (lineIndex: number) =>
    !agendaDetectionStale ? agendaDetection?.segments.find(
      (segment) => lineIndex >= segment.start_index && lineIndex <= segment.end_index
    ) ?? null : null;

  return (
    <div className="space-y-3">
      <header className="sticky top-0 z-10 flex flex-wrap items-start justify-between gap-3 border-b border-gray-200 bg-gray-50 pb-3 pt-2">
        <div>
          <h2 id="editor-heading" tabIndex={-1} className="text-xl font-semibold text-gray-950">Transkript prüfen</h2>
          <p className="mt-1 text-sm text-gray-600">
            {hasTops ? `${assignedCount} von ${totalCount} Zeilen zugeordnet` : 'Das Protokoll umfasst das gesamte Gespräch.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onNext}
            disabled={!canProceed}
            aria-describedby={canProceed ? undefined : 'assignment-next-hint'}
            className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:bg-gray-200 disabled:text-gray-500"
          >
            {nextLabel}
          </button>
        </div>
        {!canProceed && (
          <p id="assignment-next-hint" className="w-full text-sm text-gray-600">
            Wählen Sie einen TOP und ordnen Sie mindestens eine Transkriptzeile zu.
          </p>
        )}
      </header>

      {transcript.length > 0 && (
        <section aria-label="Sprecherprüfung">
          <SpeakerNameEditor
            key={sessionId}
            onSaveObservation={onSaveObservation}
            transcript={transcript}
            setTranscript={setTranscript}
            speakerNames={speakerNames}
            setSpeakerNames={setSpeakerNames}
            sessionId={sessionId}
            rememberSpeakers={rememberSpeakers}
            audioUrl={audioUrl}
            initiallyExpanded={false}
          />
        </section>
      )}

      {agendaDetectionStale && <p role="status" className="rounded border border-yellow-300 bg-yellow-50 p-3 text-sm text-yellow-900">Vorschläge sind veraltet oder ohne überprüfbaren Quellenstand. Übernahme gesperrt. Bisherige Unsicherheiten und Zeilenangaben beziehen sich auf den alten Stand.</p>}
      {reviewWarnings.length > 0 && (
        <details className="rounded-lg border border-amber-200 bg-amber-50 text-sm text-amber-950">
          <summary className="cursor-pointer px-4 py-2.5 font-medium">
            Prüfhinweise ({reviewWarnings.length})
          </summary>
          <ul className="mx-4 mb-3 list-disc space-y-1.5 border-t border-amber-200 pt-2 pl-5">
            {reviewWarnings.map(warning => <li key={warning}>{warning}</li>)}
          </ul>
        </details>
      )}
      {(hasTops || agendaDetection) && <a href="#agenda-review" className="inline-flex rounded px-2 py-2 text-sm font-medium text-blue-700 hover:bg-blue-50">
        TOP-Vorschläge prüfen{uncertainSegmentCount > 0 ? ` · ${uncertainSegmentCount} unsicher` : ''}
      </a>}

      {(showPdfStatus || showAgendaStatus) && (
        <div className="grid gap-3 md:grid-cols-2">
          {showPdfStatus && pdfStatus}
          {showAgendaStatus && agendaStatus}
        </div>
      )}
      {pdfCandidate && <section aria-label="Neue PDF-Tagesordnung" className="rounded-lg border border-blue-200 bg-white p-4">
        <h3 className="font-medium">Neue PDF-Tagesordnung: {pdfCandidate.tops.length} TOPs</h3>
        {pdfCandidate.processing_complete === false && <p role="status" className="my-2 text-amber-900">
          Die automatische Prüfung konnte nicht abgeschlossen werden. Die extrahierten TOPs bleiben als Entwurf erhalten; bitte die offenen Fragen prüfen.
        </p>}
        <PdfSources result={pdfCandidate} />
        <p className="my-2 text-sm text-gray-600">Übernehmen ersetzt die aktuelle TOP-Liste. Zuordnungen und Zusammenfassungen bleiben für eindeutig unveränderte TOPs erhalten; entfallene oder geänderte TOPs müssen neu zugeordnet und zusammengefasst werden.</p>
        <details><summary className="cursor-pointer text-blue-700">Extrahierte TOPs anzeigen</summary>
          <ol className="mt-2 list-decimal space-y-1 pl-6 text-sm">{pdfCandidate.tops.map((title, index) => <li key={index}>{title}</li>)}</ol>
        </details>
        <button type="button" onClick={onApplyPdfCandidate} disabled={isDetectingAgenda || isExtractingPdf || !onApplyPdfCandidate}
          className="mt-3 rounded-lg bg-blue-600 px-4 py-2 text-white disabled:opacity-50">{pdfCandidate.processing_complete === false ? 'TOP-Entwurf übernehmen – Prüfung offen' : 'TOP-Liste übernehmen'}</button>
      </section>}
      {!hasTops && (
        <button type="button" onClick={addTop} className="rounded border border-gray-300 bg-white px-3 py-2 text-sm text-gray-700 hover:bg-gray-100">
          TOP hinzufügen
        </button>
      )}

      <div className="review-workspace">
        {hasTops && <div className="review-pane flex flex-col bg-white rounded-lg border border-gray-200 p-3">
          <h3 className="font-medium text-gray-900 mb-4">Tagesordnung</h3>
          <details className="mb-2 rounded-lg border border-gray-200 bg-gray-50 p-3 text-sm">
            <summary className="cursor-pointer font-medium text-gray-700">TOPs bearbeiten</summary>
            <div className="mt-2 space-y-2">
              <label className="block text-xs font-medium text-gray-600" htmlFor="selected-top-title">
                Ausgewählter TOP
              </label>
              <input
                id="selected-top-title"
                type="text"
                value={topTitleDraft}
                onChange={(event) => setTopTitleDraft(event.target.value)}
                className="w-full px-3 py-2 text-sm border border-gray-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={renameSelectedTop}
                  disabled={!topTitleDraft.trim()}
                  className="px-2 py-2 text-sm bg-white border border-gray-300 rounded hover:bg-gray-100 disabled:opacity-50"
                >
                  TOP umbenennen
                </button>
                <button
                  type="button"
                  onClick={addTop}
                  className="px-2 py-2 text-sm bg-white border border-gray-300 rounded hover:bg-gray-100"
                >
                  TOP hinzufügen
                </button>
                <button
                  type="button"
                  onClick={deleteSelectedTop}
                  disabled={tops.length === 0}
                  className="px-2 py-2 text-sm bg-white border border-gray-300 rounded hover:bg-red-50 hover:text-red-700 disabled:opacity-50"
                >
                  TOP löschen
                </button>
                <button
                  type="button"
                  onClick={mergeSelectedTopWithPrevious}
                  disabled={selectedTop <= 0}
                  className="px-2 py-2 text-sm bg-white border border-gray-300 rounded hover:bg-gray-100 disabled:opacity-50"
                >
                  TOP zusammenlegen
                </button>
              </div>
            </div>
          </details>
          <div className="review-scroll space-y-2" tabIndex={0} role="region" aria-label="Tagesordnung">
            <details className="mb-3 text-sm text-gray-700">
              <summary className="cursor-pointer font-medium">Hilfe zur Zuordnung</summary>
              <div className="mt-2 space-y-2">
                <p>TOP auswählen, dann eine Transkriptzeile anklicken oder mit Enter bzw. Leertaste zuordnen. Erneutes Aktivieren hebt die Zuordnung auf. Mit Umschalt wird der Bereich seit der letzten Zeile zugeordnet.</p>
                <p>Segmentaktionen gelten für zusammenhängende Zeilen desselben TOPs. Zeilenumbrüche beim Bearbeiten teilen eine Zeile auf.</p>
                <p>Automatische Vorschläge anhand des Transkripts prüfen: Auch innerhalb eines Segments können Themenwechsel vorkommen. Die Sammelübernahme setzt abgeschlossene Modellprüfungen voraus.</p>
              </div>
            </details>
            <TopSelect tops={tops} selected={selectedTop} onChange={setSelectedTop} />
            {tops.map((top, index) => {
              const color = getColor(index);
              const isSelected = selectedTop === index;
              return (
                <button
                  key={index}
                  onClick={() => setSelectedTop(index)}
                  aria-current={isSelected ? 'true' : undefined}
                  className={`hidden w-full text-left px-3 py-3 rounded-lg border-2 transition-all lg:block ${
                    isSelected
                      ? `${color.bg} ${color.border} ${color.text}`
                      : 'border-transparent hover:bg-gray-50'
                  }`}
                >
                  <div className="flex items-start gap-2">
                    <div className={`w-3 h-3 rounded-full mt-1 ${color.dot}`} />
                    <div className="flex-1 min-w-0">
                      <div
                        className="font-medium text-sm break-words"
                        title={top || 'Unbenannter Tagesordnungspunkt'}
                      >
                        {top || 'Unbenannter Tagesordnungspunkt'}
                      </div>
                      <div className="text-xs text-gray-500 mt-1">
                        {counts[index]} Zeilen
                      </div>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>}

        {/* Transcript */}
        <div className={`review-pane flex flex-col rounded-lg border border-gray-200 bg-white ${hasTops ? '' : 'lg:col-span-2'}`}>
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-gray-200 bg-gray-50 px-4 py-2">
            <h3 className="font-medium text-gray-900">Transkript</h3>
            {hasTops && (
              <button
                type="button"
                onClick={undoLastAssignmentChange}
                disabled={assignmentHistory.length === 0}
                title="Letzte TOP-Zuordnungsänderung rückgängig machen (Strg+Z)"
                className="px-3 py-1.5 bg-amber-100 border border-amber-300 text-amber-900 rounded hover:bg-amber-200 disabled:opacity-50 disabled:bg-white disabled:text-gray-400 disabled:border-gray-300"
              >
                Rückgängig{assignmentHistory.length > 0 ? ` (${assignmentHistory.length})` : ''}
              </button>
            )}
          </div>
          <details className="shrink-0 border-b border-gray-200 bg-gray-50 px-4 py-2 text-sm">
            <summary className="cursor-pointer font-medium text-gray-700">{hasTops ? 'Zeilen und Segmente bearbeiten' : 'Zeilen zusammenführen'}</summary>
            <div className="mt-2 space-y-2">
              <span className="text-gray-700">
                {selectedLineIndex === null
                  ? 'Keine Zeile ausgewählt'
                  : `Zeile ${selectedLineIndex + 1} ausgewählt${
                      hasTops && selectedSegmentBounds
                        ? ` · Segment ${selectedSegmentBounds.start + 1}-${selectedSegmentBounds.end + 1}`
                        : ''
                    }`}
              </span>
              {hasTops && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={assignCurrentSegmentToSelectedTop}
                    disabled={selectedLineIndex === null}
                    className="px-3 py-1.5 bg-white border border-gray-300 rounded hover:bg-gray-100 disabled:opacity-50"
                  >
                    Segment zuordnen
                  </button>
                  <button
                    type="button"
                    onClick={splitCurrentSegmentAtSelectedLine}
                    disabled={selectedLineIndex === null}
                    className="px-3 py-1.5 bg-white border border-gray-300 rounded hover:bg-gray-100 disabled:opacity-50"
                  >
                    Grenze ab hier setzen
                  </button>
                  <button
                    type="button"
                    onClick={mergeCurrentSegmentWithPrevious}
                    disabled={selectedLineIndex === null || selectedSegmentBounds?.start === 0}
                    className="px-3 py-1.5 bg-white border border-gray-300 rounded hover:bg-gray-100 disabled:opacity-50"
                  >
                    Mit vorherigem Segment verbinden
                  </button>
                  <button
                    type="button"
                    onClick={mergeCurrentSegmentWithNext}
                    disabled={
                      selectedLineIndex === null ||
                      !selectedSegmentBounds ||
                      selectedSegmentBounds.end >= assignments.length - 1
                    }
                    className="px-3 py-1.5 bg-white border border-gray-300 rounded hover:bg-gray-100 disabled:opacity-50"
                  >
                    Mit nächstem Segment verbinden
                  </button>
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={mergeLineWithPrevious}
                  disabled={selectedLineIndex === null || selectedLineIndex <= 0}
                  className="px-3 py-1.5 bg-white border border-gray-300 rounded hover:bg-gray-100 disabled:opacity-50"
                >
                  Zeile mit vorheriger verbinden
                </button>
                <button
                  type="button"
                  onClick={mergeLineWithNext}
                  disabled={selectedLineIndex === null || selectedLineIndex >= transcript.length - 1}
                  className="px-3 py-1.5 bg-white border border-gray-300 rounded hover:bg-gray-100 disabled:opacity-50"
                >
                  Zeile mit nächster verbinden
                </button>
                <button
                  type="button"
                  onClick={mergeConsecutiveSameSpeakerLines}
                  disabled={transcript.length <= 1}
                  className="px-3 py-1.5 bg-white border border-gray-300 rounded hover:bg-gray-100 disabled:opacity-50"
                >
                  Gleiche Sprecher zusammenführen
                </button>
              </div>
            </div>
          </details>

          {/* Audio Player */}
          {audioUrl && (
            <div className="px-4 py-3 border-b border-gray-200 bg-gray-50">
              <AudioPlayer
                audioUrl={audioUrl}
                currentTime={seekTime}
                onTimeUpdate={handleTimeUpdate}
              />
            </div>
          )}

          <div ref={transcriptContainerRef} className="review-scroll flex-1 p-2" tabIndex={0} role="region" aria-label="Transkript">
            {transcript.map((line, index) => {
              const assignedTo = assignments[index] ?? null;
              const shared = sharedByLine.get(index);
              const color = assignedTo !== null ? getColor(assignedTo) : null;
              const isCurrentLine = index === currentLineIndex;
              const isSelectedLine = index === selectedLineIndex;
              const detectionSegment = getDetectionSegmentForLine(index);
              return (
                <div
                  key={index}
                  onClick={(e) => handleLineClick(index, e)}
                  className={`px-3 py-2 rounded cursor-pointer transition-colors text-sm border-l-4 mb-1 ${
                    color
                      ? `${color.bg} ${color.border} hover:opacity-80`
                      : 'border-transparent hover:bg-gray-100'
                  } ${isCurrentLine ? 'ring-2 ring-blue-500 ring-offset-1' : ''} ${
                    isSelectedLine ? 'outline outline-2 outline-gray-800' : ''
                  } ${
                    detectionSegment?.uncertain ? 'ring-2 ring-yellow-400 ring-offset-1' : ''
                  }`}
                >
                  <span className="font-medium text-gray-600">
                    {getDisplayName(line.speaker)}:
                  </span>{' '}
                  {editingLine === index ? (
                    <div
                      className="mt-2 space-y-2"
                      onClick={(event) => event.stopPropagation()}
                    >
                      <textarea
                        value={editText}
                        onChange={(event) => setEditText(event.target.value)}
                        className="w-full min-h-20 p-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                        aria-label={`Transkriptzeile ${index + 1} korrigieren`}
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={saveLineEdit}
                          className="px-3 py-1 text-xs bg-green-600 text-white rounded hover:bg-green-700"
                        >
                          Speichern
                        </button>
                        <button
                          type="button"
                          onClick={cancelLineEdit}
                          className="px-3 py-1 text-xs bg-gray-200 text-gray-700 rounded hover:bg-gray-300"
                        >
                          Abbrechen
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <button
                        type="button"
                        aria-label={`Zeile ${index + 1} ${hasTops ? 'zuordnen' : 'auswählen'}`}
                        id={`assignment-original-${index}`}
                        aria-pressed={hasTops ? assignedTo !== null && assignedTo === selectedTop : undefined}
                        onClick={(event) => {
                          event.stopPropagation();
                          handleLineClick(index, event);
                        }}
                        onKeyDown={(event) => {
                          if (event.shiftKey && (event.key === 'Enter' || event.key === ' ')) {
                            event.preventDefault();
                            handleLineClick(index, { detail: 0, shiftKey: true });
                          }
                        }}
                        className="rounded py-1 text-left text-gray-800"
                      >{line.text}</button>
                      {shared && <span className="ml-2 inline-flex rounded bg-blue-50 px-2 py-0.5 text-xs text-blue-800">
                        Gemeinsam: {shared.map(i => tops[i]).join(' / ')}
                      </span>}
                      {detectionSegment?.uncertain && (
                        <span className="ml-2 inline-flex items-center px-2 py-0.5 rounded bg-yellow-200 text-yellow-900 text-xs font-medium">
                          Unsicher
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          startLineEdit(index, line.text);
                        }}
                        className="ml-2 rounded px-2 py-1 text-sm text-gray-600 hover:text-blue-600"
                      >
                        Bearbeiten
                      </button>
                    </>
                  )}
                  {audioUrl ? (
                    <button type="button" onClick={(event) => { event.stopPropagation(); seekToLine(index, line); }} className="ml-2 rounded px-2 py-1 text-sm text-blue-700 hover:bg-blue-50" aria-label={`Audio ab ${formatTime(line.start)}`}>
                      Audio {formatTime(line.start)}
                    </button>
                  ) : <span className="ml-2 text-xs text-gray-500">[{formatTime(line.start)}]</span>}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {(onExtractPdf || onDetectAgenda || pdfJob || agendaJob) && (
        <details className="rounded-lg border border-gray-200 bg-white px-4 py-3">
          <summary className="cursor-pointer font-medium text-gray-700">Tagesordnung und Vorschläge neu berechnen</summary>
          <section aria-label="TOP-Verarbeitung" className="mt-3 grid gap-4 md:grid-cols-2">
            <div className="rounded-lg border border-gray-200 bg-white p-4">
              <h3 className="font-medium">Tagesordnung aus der Einladung</h3>
              <p className="my-2 text-sm text-gray-600">Prüfen Sie die extrahierte Liste vor der Übernahme.</p>
              <button type="button" onClick={onExtractPdf}
                disabled={!onExtractPdf || !canExtractPdf || isExtractingPdf || isDetectingAgenda}
                className="rounded-lg border px-4 py-2 disabled:text-gray-400">TOPs aus PDF neu extrahieren</button>
              {!canExtractPdf && <p className="mt-2 text-sm text-gray-500">Keine gespeicherte PDF-Einladung verfügbar.</p>}
              {!showPdfStatus && pdfJob && pdfStatus}
            </div>
            <div className="rounded-lg border border-gray-200 bg-white p-4">
              <h3 className="font-medium">Zuordnungsvorschläge</h3>
              <p className="my-2 text-sm text-gray-600">Ihre Zuordnungen bleiben bis zur Übernahme der neuen Vorschläge erhalten.</p>
              {onDetectAgenda && <button type="button" onClick={() => onDetectAgenda(true)}
                disabled={isDetectingAgenda || isExtractingPdf || !transcript.length}
                className="rounded-lg border px-4 py-2 disabled:text-gray-400">TOP-Zuordnung neu berechnen</button>}
              {!showAgendaStatus && agendaJob && agendaStatus}
              {!isDetectingAgenda && !agendaDetectionError && agendaJob && ['completed', 'review_required'].includes(agendaJob.state) &&
                <p className="mt-2 text-sm text-gray-600">Neue Vorschläge stehen unter „TOP-Vorschläge“ zur Übernahme bereit.</p>}
            </div>
          </section>
        </details>
      )}

      {(hasTops || agendaDetection) && <section id="agenda-review" aria-label="TOP-Vorschläge" tabIndex={-1} className="scroll-mt-32 rounded-lg border border-gray-200 bg-white p-4 sm:scroll-mt-24">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div>
            <h3 className="font-medium text-gray-900">TOP-Vorschläge</h3>
            <p className="text-sm text-gray-600">
              Übernehmen ersetzt die Zuordnungen im gewählten Bereich.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={applyAllSafeSuggestions}
              disabled={agendaDetectionStale || !safeSuggestionCount}
              className="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 disabled:bg-gray-200 disabled:text-gray-400"
            >
              Alle sicheren übernehmen
            </button>
            <button
              type="button"
              onClick={applyAllSuggestions}
              disabled={agendaDetectionStale || !agendaDetection?.segments.length}
              className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:bg-gray-200 disabled:text-gray-400"
            >
              Alle übernehmen
            </button>
          </div>
        </div>

        {agendaDetection?.llm?.chunks && (
          <details className="mb-3 rounded border p-3 text-sm">
            <summary className="cursor-pointer font-medium">
              {(agendaDetection.llm.processing_complete ?? agendaDetection.llm.status === 'success') ? 'Technisch vollständig verarbeitet' : 'Technische Verarbeitung prüfen'}
            </summary>
            <p className="mt-2 text-gray-600">
              {agendaDetection.llm.attempted_calls} neue Modellaufrufe
              {' · '}{agendaDetection.llm.chunks.filter((c) => c.status === 'cached').length} Cache-Treffer.
              {' · Strategie: '}{agendaDetection.strategy}
            </p>
          </details>
        )}
        {agendaDetection?.llm && (
          <p className="mb-3 text-sm text-gray-600">
            {agendaDetection.llm.processing_mode === 'fast'
              ? 'Fast: Ohne automatische Inhaltsprüfung. Ungenauere Zuordnungen möglich.'
              : agendaDetection.llm.review_complete ? 'Unabhängige Modellprüfung abgeschlossen. Bitte prüfen Sie die fachliche Zuordnung.'
                : 'Unabhängige Modellprüfung offen. Bitte prüfen Sie die fachliche Zuordnung.'}
          </p>
        )}
        {!agendaDetectionStale && Boolean(agendaDetection?.llm?.reconstructions?.length) && (
          <details className="mb-3 rounded border p-3 text-sm">
            <summary className="cursor-pointer">Rekonstruierter Sitzungsverlauf</summary>
            {agendaDetection?.llm?.reconstructions?.map((pass, index) => (
              <p key={index} className="mt-2 whitespace-pre-wrap"><strong>{index === 0 ? 'Erste Auswertung: ' : 'Unabhängige Prüfung: '}</strong>{pass.narrative}</p>
            ))}
          </details>
        )}
        {!agendaDetectionStale && Boolean(agendaDetection?.llm?.agenda_states?.length) && (
          <details className="mb-3 rounded border p-3 text-sm">
            <summary className="cursor-pointer">Modellgestützter TOP-Status</summary>
            <ul>{agendaDetection?.llm?.agenda_states?.map(state => (
              <li key={state.top_id} className="mt-2">
                <strong>{agendaDetection.llm?.provenance?.identities?.find(top => top.top_id === state.top_id)?.title ?? state.top_id}</strong>
                {' – '}{({ treated: 'Behandelt', deferred: 'Vertagt', removed: 'Abgesetzt', not_evidenced: 'Nicht nachweisbar' })[state.status]}
                {': '}{state.reason}
                {!['agreed', 'resolved'].includes(state.review_status) && ' · Prüfung offen'}
              </li>
            ))}</ul>
          </details>
        )}
        {!agendaDetectionStale && Boolean(agendaDetection?.llm?.line_results?.length) && (
          <details className="mb-3 rounded border p-3 text-sm">
            <summary className="cursor-pointer">Zuordnungs- und Prüfstatus aller Transkriptzeilen</summary>
            <ul>{agendaDetection?.llm?.line_results?.map(line => (
              <li key={line.line_id} className="mt-2">
                Zeile {line.index + 1}: {line.status === 'not_processed' ? 'Technisch nicht verarbeitet' : line.status === 'unassigned' ? 'Fachlich begründet unzugeordnet' : line.top_ids.length > 1 ? 'Gemeinsame Beratung' : 'Zugeordnet'}
                {line.top_ids.length > 0 && ': ' + line.top_ids.map(id => agendaDetection.llm?.provenance?.identities?.find(top => top.top_id === id)?.title ?? id).join(' / ')}
                {' – '}{line.reason}
                {line.top_ids.length === 0 && agendaDetection.llm?.provenance?.original_line_results?.[line.index]?.top_ids.length ? (
                  <p className="text-amber-900">Ursprünglicher Modellvorschlag (nicht übernommen): {' '}
                    {agendaDetection.llm.provenance.original_line_results[line.index]!.top_ids.map(id =>
                      agendaDetection.llm?.provenance?.identities?.find(top => top.top_id === id)?.title ?? id).join(' / ')}
                    {' – '}{agendaDetection.llm.provenance.original_line_results[line.index]!.reason}
                    {line.evidence.map(ref => <q key={ref.line_id} className="ml-2">{ref.quote}</q>)}
                  </p>
                ) : null}
                {line.grounding ? (line.grounding.evidence_status === 'exact' ? ' · Exakt belegt, fachlich modellgeprüft' :
                  line.grounding.evidence_status === 'source_range' ? ' · Quelle eingegrenzt, unbestätigt' : ' · Unbelegt, unbestätigter Vorschlag') :
                  line.review_status === 'technical_pending' ? ' · Technische Prüflücke' : ' · Prüfung offen'}
                {line.grounding?.questions.map(question => <p key={question} className="text-amber-900">Prüffrage: {question}</p>)}
                <button type="button" className="text-blue-700 underline" onClick={() => {
                  const original = document.getElementById(`assignment-original-${line.index}`);
                  original?.scrollIntoView({ block: 'center' });
                  original?.focus();
                }}>Originalbereich anzeigen</button>
                {line.top_ids.length > 1 && <span> · Als gemeinsamer Vorschlag gespeichert; keine automatische Einzelzuordnung.</span>}
              </li>
            ))}</ul>
          </details>
        )}
        {!agendaDetectionStale && Boolean(agendaDetection?.llm?.gaps?.length) && (
          <details className="mb-3 rounded border border-amber-300 bg-amber-50 p-3 text-sm">
            <summary className="cursor-pointer">Gründe für unzugeordnete Zeilen</summary>
            <ul className="mt-2 space-y-1">
              {agendaDetection?.llm?.gaps?.map((gap) => (
                <li key={`${gap.start_index}-${gap.end_index}`}>
                  Zeilen {gap.start_index + 1}–{gap.end_index + 1}: {gap.kind === 'technical'
                    ? 'Technisch nicht ausgewertet' : 'Fachlich begründet unzugeordnet'} – {gap.reason}
                </li>
              ))}
            </ul>
          </details>
        )}
        {agendaDetection ? (
          <div className="space-y-2">
            <div className="text-xs text-gray-500">
              {agendaDetection.segments.length} Segmente, {agendaDetection.uncertain_count} unsicher
            </div>
            {!agendaDetectionStale && (detectedUnassignedCount > 0 || undetectedTops.length > 0) && (
              <div role="status" className="rounded border border-yellow-300 bg-yellow-50 p-3 text-sm text-yellow-900">
                {detectedUnassignedCount > 0 && <p>{detectedUnassignedCount} Zeilen ohne automatischen Zuordnungsvorschlag.</p>}
                {undetectedTops.length > 0 && <p>Ohne Segmentnachweis: {undetectedTops.join(', ')}. Das belegt keine Absetzung.</p>}
              </div>
            )}
            <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
              {agendaDetection.segments.map((segment) => {
                const color = getColor(segment.top_index);
                return (
                  <div
                    key={`${segment.top_index}-${segment.start_index}`}
                    className={`border rounded-lg p-3 ${
                      segment.uncertain
                        ? 'border-yellow-400 bg-yellow-50 ring-1 ring-yellow-300'
                        : 'border-gray-200'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          {!agendaDetectionStale && <span className={`w-2.5 h-2.5 rounded-full ${color.dot}`} />}
                          <span className="font-medium text-sm text-gray-900 truncate">
                            {segment.top_title}
                          </span>
                        </div>
                        <div className="text-xs text-gray-500 mt-1">
                          {agendaDetectionStale && 'Früherer Stand · '}Zeilen {segment.start_index + 1}-{segment.end_index + 1} · {isReviewedSegment(segment) ? 'Modellprüfung abgeschlossen' : 'Modellprüfung offen'}
                        </div>
                        {segment.uncertain && (
                          <div className="mt-1 inline-flex items-center px-2 py-0.5 rounded bg-yellow-200 text-yellow-900 text-xs font-medium">
                            Unsicher prüfen
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={agendaDetectionStale}
                        onClick={() => applySuggestionSegment(segment)}
                        className="shrink-0 px-3 py-1.5 text-xs bg-gray-900 text-white rounded hover:bg-gray-700"
                      >
                        Übernehmen
                      </button>
                    </div>
                    <p className="text-xs text-gray-700 mt-2">{segment.reason}</p>
                    {segment.evidence_text && (
                      <p className="text-xs text-gray-500 mt-1 line-clamp-2">
                        Hinweis: {segment.evidence_text}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <p className="text-sm text-gray-600">
            Keine überprüfbaren Vorschläge verfügbar. Unsicherheiten sind unbekannt. Prüfen Sie die Zuordnung manuell oder berechnen Sie neue Vorschläge.
          </p>
        )}
      </section>}
    </div>
  );
}
