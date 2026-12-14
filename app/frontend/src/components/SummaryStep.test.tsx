import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { exportProtocol } from '../api';
import type { SummaryStepProps, TranscriptLine } from '../types';
import SummaryStep from './SummaryStep';

vi.mock('../api', () => ({
  exportProtocol: vi.fn(),
}));

const transcript: TranscriptLine[] = [
  { speaker: 'SPEAKER_00', text: 'Willkommen', start: 0, end: 4 },
  { speaker: 'SPEAKER_01', text: 'Haushalt wird beraten', start: 5, end: 9 },
];

const defaultProps: SummaryStepProps = {
  onBack: vi.fn(),
  tops: ['Begruessung', 'Haushalt'],
  transcript,
  assignments: [0, 1],
  summaries: {
    0: 'Die Sitzung wurde eroeffnet.',
    1: 'Der Haushalt wurde beraten.',
  },
  setSummaries: vi.fn(),
  onRegenerateSummary: vi.fn().mockResolvedValue(undefined),
  onAcceptSummary: vi.fn().mockResolvedValue(undefined),
  isGenerating: false,
  summariesAreFresh: true,
  speakerNames: {},
  exportMetadata: {
    committee: 'Hauptausschuss',
    date: '2026-06-30',
    location: 'Rathaus',
    title: 'Sitzung Hauptausschuss',
    participants: ['Alice', 'Bob'],
    includeSpeakerList: true,
    includeTranscript: false,
    groupTranscriptByTop: false,
    includeGenerationNote: true,
  },
  setExportMetadata: vi.fn(),
};

function renderSummaryStep(overrides: Partial<SummaryStepProps> = {}) {
  return render(<SummaryStep {...defaultProps} {...overrides} />);
}

function readBlobAsText(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => resolve(String(reader.result));
    reader.readAsText(blob);
  });
}

describe('SummaryStep', () => {
  it('shows a failed partial draft separately without replacing or releasing the previous text', async () => {
    const user = userEvent.setup();
    const setSummaries = vi.fn();
    const props = { ...defaultProps, setSummaries, summariesAreFresh: false, summaryStates: {
      0: { top_id: 'a', status: 'failed', partial_draft: { summary: 'Nicht verifizierte Neufassung',
        review: { source_links: [], review_warnings: [{ kind: 'incomplete', message: 'Prüfung abgebrochen',
          severity: 'warning', line_indices: [], excerpt: '' }] } } },
    } };
    const view = render(<SummaryStep {...props} />);
    await user.click(screen.getByText('Unvollständigen Entwurf anzeigen'));
    expect(screen.getByText('Prüfung abgebrochen')).toBeVisible();
    expect(screen.getByText(defaultProps.summaries[0]!)).toBeVisible();
    expect(screen.getByDisplayValue('Nicht verifizierte Neufassung')).toHaveAttribute('readonly');
    expect(screen.getByRole('button', { name: 'PDF' })).toBeDisabled();
    view.rerender(<SummaryStep {...props} summaries={{ ...props.summaries, 0: 'Eigene Korrektur' }} />);
    expect(screen.getByText('Eigene Korrektur')).toBeVisible();
    expect(setSummaries).not.toHaveBeenCalled();
  });

  it('uses the current line of a TOP for playback and export after a preceding split', async () => {
    const user = userEvent.setup();
    const review = { source_links: [], review_warnings: [{ kind: 'test', severity: 'info',
      line_indices: [0], excerpt: 'Haushalt wird beraten', message: 'Zur Quelle' }],
      llm_usage: { original_line_indices: [1] } };
    const lines = [transcript[0]!, { ...transcript[0]!, text: 'Neue Zeile' }, transcript[1]!];
    renderSummaryStep({ audioUrl: '/audio/test.wav', assignments: [0, 0, 1], transcript: lines,
      sourceLines: [[0, 1], [2]], summaryReviews: { 1: review } });
    await user.click(screen.getByRole('button', { name: 'Haushalt' }));
    await user.click(screen.getByRole('button', { name: 'Zur Quelle' }));
    expect(screen.queryByText('Neue Zeile')).toBeNull();
    expect(document.querySelector('audio')?.currentTime).toBe(5);
    vi.mocked(exportProtocol).mockRejectedValueOnce(new Error('Datei im Test nicht schreiben'));
    await user.click(screen.getByRole('button', { name: 'Text (.txt)' }));
    expect(exportProtocol).toHaveBeenLastCalledWith(expect.objectContaining({
      summaryReviews: { 1: { ...review, llm_usage: { original_line_indices: [2] } } },
    }));
  });

  it.each([360, 1280])('keeps focus in the regeneration dialog at %i px and restores it on Escape', async width => {
    vi.stubGlobal('innerWidth', width);
    const user = userEvent.setup();
    const start = vi.fn();
    renderSummaryStep({ onRegenerateSummary: start });
    const trigger = screen.getByRole('button', { name: 'Neu generieren' });
    await user.click(trigger);
    const cancel = screen.getByRole('button', { name: 'Abbrechen' });
    const submit = screen.getByRole('button', { name: /verbindlich starten/ });
    expect(cancel).toHaveFocus();
    await user.tab({ shift: true });
    expect(submit).toHaveFocus();
    await user.tab();
    expect(cancel).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(trigger).toHaveFocus();
    expect(start).not.toHaveBeenCalled();
    await user.click(trigger);
    await user.click(screen.getByRole('button', { name: /verbindlich starten/ }));
    expect(start).toHaveBeenCalledExactlyOnceWith(0);
    vi.unstubAllGlobals();
  });

  it('labels a completed Fast result without claiming that it was checked', () => {
    renderSummaryStep({ summaryReviews: { 0: { source_links: [], review_warnings: [],
      llm_usage: { processing_complete: true, processing_mode: 'fast', review_status: 'skipped' } } } });
    expect(screen.getByText(/Fast – ohne automatische Inhaltsprüfung/)).toBeInTheDocument();
    expect(screen.queryByText(/Automatische Quellen- und Vollständigkeitsprüfung abgeschlossen/)).not.toBeInTheDocument();
  });


  it('seeks a transcript source by keyboard', async () => {
    const user = userEvent.setup();
    renderSummaryStep({ audioUrl: '/audio/test.wav' });
    await user.click(screen.getByRole('button', { name: 'Haushalt' }));
    screen.getByRole('button', { name: 'Audio ab 0:05' }).focus();
    await user.keyboard('{Enter}');
    expect(document.querySelector('audio')?.currentTime).toBe(5);
  });

  it('selects multiple TOPs, clears the selection and submits one job', async () => {
    const user = userEvent.setup();
    const regenerate = vi.fn().mockResolvedValue(undefined);
    renderSummaryStep({ onRegenerateSummaries: regenerate });
    const bulkSelection = screen.getByRole('button', { name: 'Mehrere TOPs neu generieren' });
    expect(bulkSelection).toHaveAttribute('aria-expanded', 'false');
    await user.click(bulkSelection);
    expect(screen.getByRole('button', { name: 'Auswahl neu generieren (0)' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Alle auswählen' }));
    expect(screen.getByRole('checkbox', { name: 'Begruessung auswählen' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Haushalt auswählen' })).toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Auswahl aufheben' }));
    expect(screen.getByRole('button', { name: 'Auswahl neu generieren (0)' })).toBeDisabled();
    await user.click(screen.getByRole('checkbox', { name: 'Haushalt auswählen' }));
    await user.click(screen.getByRole('checkbox', { name: 'Begruessung auswählen' }));
    await user.click(screen.getByRole('button', { name: 'Auswahl neu generieren (2)' }));
    await user.click(screen.getByRole('button', { name: /verbindlich starten/i }));
    expect(regenerate).toHaveBeenCalledExactlyOnceWith([0, 1]);
  });

  it('regenerates every changed TOP from the change banner in one job', async () => {
    const user = userEvent.setup();
    const regenerate = vi.fn().mockResolvedValue(undefined);
    renderSummaryStep({
      tops: ['Begruessung', 'Haushalt', 'Verschiedenes'],
      summariesAreFresh: false,
      summaryStates: {
        0: { top_id: 'a', status: 'review_required' },
        1: { top_id: 'b', status: 'current' },
        2: { top_id: 'c', status: 'missing' },
      } as SummaryStepProps['summaryStates'],
      onRegenerateSummaries: regenerate,
    });
    await user.click(screen.getByRole('button', { name: 'Alle 2 geänderten neu generieren' }));
    await user.click(screen.getByRole('button', { name: /verbindlich starten/i }));
    expect(regenerate).toHaveBeenCalledExactlyOnceWith([0, 2]);
  });

  it('offers no bulk regeneration when only one TOP changed', () => {
    renderSummaryStep({
      summariesAreFresh: false,
      summaryStates: {
        0: { top_id: 'a', status: 'review_required' },
        1: { top_id: 'b', status: 'current' },
      } as SummaryStepProps['summaryStates'],
      onRegenerateSummaries: vi.fn(),
    });
    expect(screen.queryByRole('button', { name: /geänderten neu generieren/ })).not.toBeInTheDocument();
  });

  it('explains why regeneration is disabled while a job is running', () => {
    renderSummaryStep({
      summariesAreFresh: false,
      isGenerating: true,
      summaryStates: {
        0: { top_id: 'a', status: 'review_required' },
        1: { top_id: 'b', status: 'failed' },
      } as SummaryStepProps['summaryStates'],
      onRegenerateSummaries: vi.fn(),
    });
    const button = screen.getByRole('button', { name: 'Alle 2 geänderten neu generieren' });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('title', expect.stringMatching(/läuft bereits/));
  });

  it('shows real aggregate progress, the current TOP and the immutable job selection', () => {
    renderSummaryStep({
      onRegenerateSummaries: vi.fn(), topIds: ['a', 'b'],
      summaryJob: {
        summary_job_id: 'job', session_id: 'session', status: 'processing',
        progress: 42, current_top: 4, total_tops: 7, completed_tops: 3,
        processed_tops: 3, current_top_id: 'b', top_ids: ['b'],
      },
    });
    expect(screen.getByText('3 von 7 TOPs abgeschlossen')).toBeInTheDocument();
    expect(screen.getByText('Aktuell: Haushalt')).toBeInTheDocument();
    const progress = screen.getByRole('progressbar', { name: 'Abgeschlossene TOPs' });
    expect(progress).toHaveAttribute('value', '3');
    expect(progress).toHaveAttribute('max', '7');
    expect(screen.getByRole('checkbox', { name: 'Haushalt auswählen' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Begruessung auswählen' })).not.toBeChecked();
    expect(screen.getByRole('button', { name: 'Alle auswählen' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Neu generieren' })).toBeDisabled();
  });

  it('keeps individual errors and partial completion visible', () => {
    renderSummaryStep({ topIds: ['a', 'b'], summaryJob: {
      summary_job_id: 'job', session_id: 'session', status: 'failed',
      progress: 100, current_top: 2, total_tops: 2, completed_tops: 1,
      processed_tops: 2, top_ids: ['a', 'b'], error: '1 von 2 TOPs fehlgeschlagen',
      outcomes: { a: { status: 'completed' }, b: { status: 'failed', error: 'Modellfehler' } },
    } });
    expect(screen.getByText('Regenerierung mit Fehlern beendet')).toBeInTheDocument();
    expect(screen.getByText('1 von 2 TOPs abgeschlossen')).toBeInTheDocument();
    expect(screen.getByText('Haushalt: Modellfehler')).toBeInTheDocument();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    Element.prototype.scrollIntoView = vi.fn();
  });

  it('exports protocol data through the backend and downloads the result', async () => {
    const user = userEvent.setup();
    const exportedBlobs: Blob[] = [];
    const createObjectURL = vi.fn((blob: Blob | MediaSource) => {
      exportedBlobs.push(blob as Blob);
      return 'blob:test-protocol';
    });
    const revokeObjectURL = vi.fn();
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);

    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: createObjectURL,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      value: revokeObjectURL,
    });
    vi.mocked(exportProtocol).mockResolvedValue(
      new Blob(['SITZUNGSPROTOKOLL'], { type: 'text/plain;charset=utf-8' })
    );

    renderSummaryStep();

    await user.click(screen.getByRole('button', { name: /text \(\.txt\)/i }));

    expect(click).toHaveBeenCalledTimes(1);
    expect(exportProtocol).toHaveBeenCalledWith(
      expect.objectContaining({
        format: 'txt',
        metadata: defaultProps.exportMetadata,
        tops: defaultProps.tops,
        summaries: defaultProps.summaries,
      })
    );
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:test-protocol');

    const blob = exportedBlobs[0];
    expect(blob).toBeDefined();
    expect(blob).toBeInstanceOf(Blob);
    const content = await readBlobAsText(blob!);

    expect(content).toContain('SITZUNGSPROTOKOLL');
  });

  it('shows the full conversation and export controls without a TOP sidebar', () => {
    renderSummaryStep({ tops: [], assignments: [null, null] });

    expect(screen.getByRole('heading', { name: 'Gesamtes Gespräch' })).toBeVisible();
    expect(screen.queryByRole('region', { name: 'Tagesordnung' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Zum Export' })).toHaveAttribute('href', '#protocol-export');
    expect(screen.getByRole('button', { name: 'DOCX' })).toBeEnabled();
  });

  it('updates export metadata from the form', async () => {
    const setExportMetadata = vi.fn();
    renderSummaryStep({ setExportMetadata });

    const options = screen.getByText(/Sitzungsdaten und Exportoptionen/, { selector: 'summary' });
    expect(options.closest('details')).not.toHaveAttribute('open');
    await userEvent.click(options);
    fireEvent.change(screen.getByLabelText(/gremium/i), {
      target: { value: 'Finanzausschuss' },
    });

    expect(setExportMetadata).toHaveBeenLastCalledWith(
      expect.objectContaining({ committee: 'Finanzausschuss' })
    );
  });

  it('offers full transcript export with optional TOP grouping', async () => {
    const user = userEvent.setup();
    const setExportMetadata = vi.fn();
    renderSummaryStep({ setExportMetadata });

    await user.click(screen.getByText(/Sitzungsdaten und Exportoptionen/, { selector: 'summary' }));
    const groupingCheckbox = screen.getByRole('checkbox', { name: /TOP-Unterteilung/i });
    expect(groupingCheckbox).toBeDisabled();

    await user.click(screen.getByRole('checkbox', { name: /Transkript anfügen/i }));

    expect(setExportMetadata).toHaveBeenCalledWith(
      expect.objectContaining({ includeTranscript: true })
    );
  });

  it('shows structured review sections and jumps from evidence to transcript', async () => {
    const user = userEvent.setup();

    renderSummaryStep({
      summaries: {
        0: 'Beschluss:\nDer Ausschuss beschloss die Vorlage.',
      },
      summaryReviews: {
        0: {
          structured: {
            discussion: [],
            decisions: ['Der Ausschuss beschloss die Vorlage.'],
            votes: [],
            action_items: [],
            open_points: [],
            uncertainties: [],
          },
          source_links: [
            {
              section: 'decisions',
              item_index: 0,
              item_text: 'Der Ausschuss beschloss die Vorlage.',
              line_indices: [0],
              start: 0,
              end: 4,
              excerpt: 'SPEAKER_00: Willkommen',
              confidence: 0.8,
              missing_source: false,
            },
          ],
          review_warnings: [],
        },
      },
    });

    expect(screen.getByText('Beschluss')).toBeInTheDocument();
    expect(screen.getByText('Der Ausschuss beschloss die Vorlage.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /beleg 1 0:00/i }));

    const transcriptLine = screen.getByText('Willkommen').closest('div');
    expect(transcriptLine?.className).toContain('ring-2');
  });

  it('shows review warnings and missing source markers', () => {
    renderSummaryStep({
      summaries: {
        0: 'Diskussion:\nDer Antrag wurde diskutiert.',
      },
      summaryReviews: {
        0: {
          structured: {
            discussion: ['Der Antrag wurde diskutiert.'],
            decisions: ['Der Antrag wurde angenommen.'],
            votes: [],
            action_items: [],
            open_points: [],
            uncertainties: ['Die Stimmenzahl ist unklar.'],
          },
          source_links: [
            {
              section: 'decisions',
              item_index: 0,
              item_text: 'Der Antrag wurde angenommen.',
              line_indices: [],
              start: null,
              end: null,
              excerpt: '',
              confidence: 0,
              missing_source: true,
            },
          ],
          review_warnings: [
            {
              kind: 'missing_decision_signal',
              message: 'Im Transkript kommt "abgelehnt" vor, in der Zusammenfassung aber nicht.',
              severity: 'warning',
              keyword: 'abgelehnt',
              line_indices: [1],
              start: 5,
              end: 9,
              excerpt: 'SPEAKER_01: Haushalt wird beraten',
            },
          ],
        },
      },
    });

    expect(screen.getByText('Prüfhinweise')).toBeInTheDocument();
    expect(screen.getByText(/abgelehnt/)).toBeInTheDocument();
    expect(screen.getByText('Quelle fehlt')).toBeInTheDocument();
    expect(screen.getByText('Unsicherheiten')).toBeInTheDocument();
    expect(screen.getByText('Die Stimmenzahl ist unklar.')).toBeInTheDocument();
  });

  it('allows export after review warnings are explicitly accepted', async () => {
    const user = userEvent.setup();
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: vi.fn(() => 'blob:test-protocol'),
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      value: vi.fn(),
    });
    vi.mocked(exportProtocol).mockResolvedValue(
      new Blob(['SITZUNGSPROTOKOLL'], { type: 'text/plain;charset=utf-8' })
    );

    renderSummaryStep({
      summaries: {
        0: 'Der TOP wurde zur Kenntnis genommen.',
        1: 'Der Haushalt wurde beraten.',
      },
      summaryReviews: {
        0: {
          structured: {
            discussion: [],
            decisions: [],
            votes: [],
            action_items: [],
            open_points: [],
            uncertainties: ['Keine Beschlusslage erkannt.'],
          },
          source_links: [],
          review_warnings: [
            {
              kind: 'missing_decision_signal',
              message: 'Keine Beschlusslage erkannt.',
              severity: 'warning',
              line_indices: [],
              excerpt: '',
            },
          ],
        },
      },
    });

    await user.click(screen.getByRole('button', { name: /text \(\.txt\)/i }));
    expect(exportProtocol).not.toHaveBeenCalled();
    expect(screen.getByText(/Prüfhinweise müssen vor dem Export akzeptiert/i)).toBeInTheDocument();

    await user.click(screen.getByRole('checkbox', {
      name: /Prüfhinweise akzeptieren und Export erlauben/i,
    }));
    await user.click(screen.getByRole('button', { name: /text \(\.txt\)/i }));

    expect(exportProtocol).toHaveBeenCalledTimes(1);
    expect(click).toHaveBeenCalledTimes(1);
  });

  it('requires an explicit warning confirmation before selective regeneration', async () => {
    const user = userEvent.setup();
    const onRegenerateSummary = vi.fn().mockResolvedValue(undefined);
    renderSummaryStep({
      onRegenerateSummary,
      summaryStates: {
        0: {
          top_id: 'top-0',
          status: 'review_required',
          change_reasons: ['lines_added'],
        },
      },
      summariesAreFresh: false,
    });

    expect(screen.getByText('Zeilen wurden hinzugefügt')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /neu generieren/i }));
    expect(onRegenerateSummary).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toHaveTextContent(/mehrere Stunden/i);

    await user.click(screen.getByRole('button', { name: /verbindlich starten/i }));
    expect(onRegenerateSummary).toHaveBeenCalledWith(0);
  });
});

it('shows every open question and navigates joint TOP source lines', async () => {
  const user = userEvent.setup();
  renderSummaryStep({ summaryReviews: {0: {
    source_links: [],
    llm_usage: { processing_complete: true, original_line_indices: [0, 1] },
    review_warnings: Array.from({length: 4}, (_, index) => ({
      kind: 'unclear', message: `Konkrete Prüffrage ${index + 1}?`, severity: 'warning',
      line_indices: [1], excerpt: 'Haushalt wird beraten',
    })),
  }} });
  expect(screen.getByText(/Automatische Quellen- und Vollständigkeitsprüfung abgeschlossen/)).toBeInTheDocument();
  expect(screen.getByText('Haushalt wird beraten')).toBeInTheDocument();
  await user.click(screen.getByRole('button', {name: 'Konkrete Prüffrage 4?'}));
  expect(screen.getByText('Haushalt wird beraten').closest('div')?.className).toContain('ring-2');
});


it('blocks export for a technically incomplete pipeline with retained summaries', () => {
  renderSummaryStep({ pipelineIncomplete: true });
  expect(screen.getByText(/Pipeline technisch unvollständig/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'DOCX' })).toBeDisabled();
});

const gemmaText = '## Zu TOP 1:\n\n**Aus der Beratung**\n\nUnveränderter Absatz.\n\nBeschlüsse und Festlegungen:\nKein Beschluss.\n';
const gemmaStructure = { discussion: [], decisions: [], votes: [], action_items: [], open_points: [], uncertainties: [],
  protocol_text: gemmaText, verification: { source_contract: 'gemma-prose-review-v1' } };

it('formats Gemma prose and keeps content hints separate from categories and sources', async () => {
  const user = userEvent.setup();
  const setSummaries = vi.fn();
  renderSummaryStep({ summaries: { 0: gemmaText }, setSummaries, summaryReviews: { 0: {
    structured: gemmaStructure, source_links: [], llm_usage: { processing_mode: 'slow', processing_complete: true, review_complete: true },
    review_warnings: [{ kind: 'contradiction', message: 'Bitte die Zahl 9 gegen 5 prüfen.', severity: 'warning', line_indices: [], excerpt: '9 Euro' }],
  } } });
  expect(screen.getByRole('heading', { name: 'Zu TOP 1:' })).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Aus der Beratung' })).toBeInTheDocument();
  expect(screen.getByText('Unveränderter Absatz.')).toBeInTheDocument();
  expect(screen.getByText('Bitte die Zahl 9 gegen 5 prüfen.')).toBeInTheDocument();
  expect(screen.getByText('9 Euro')).toBeInTheDocument();
  expect(screen.getByText(/zwei unabhängige Inhaltsprüfungen abgeschlossen/)).toBeInTheDocument();
  expect(screen.getByText(/Keine Garantie für Fehlerfreiheit/)).toBeInTheDocument();
  expect(screen.queryByText('Diskussion')).not.toBeInTheDocument();
  expect(screen.queryByText('Quelle fehlt')).not.toBeInTheDocument();
  expect(screen.queryByText(/Exakt belegt/)).not.toBeInTheDocument();
  const copy = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
  await user.click(screen.getByTitle('In Zwischenablage kopieren'));
  expect(copy).toHaveBeenCalledWith(gemmaText);
  await user.click(screen.getByTitle('Bearbeiten'));
  expect(screen.getByLabelText('Zusammenfassung bearbeiten')).toHaveValue(gemmaText);
  await user.click(screen.getByRole('button', { name: 'Speichern' }));
  expect(setSummaries).toHaveBeenCalledWith({ 0: gemmaText });
});

it.each(['incomplete', 'stale'])('never labels a %s Gemma review as complete', status => {
  renderSummaryStep({ summaries: { 0: gemmaText }, summaryReviews: { 0: {
    structured: gemmaStructure, source_links: [], review_warnings: [],
    llm_usage: { processing_mode: 'slow', processing_complete: true, review_complete: false, review_status: status },
  } } });
  expect(screen.getByText(/Entwurf erhalten; Inhaltsprüfung unvollständig/)).toBeInTheDocument();
  expect(screen.queryByText(/Inhaltsprüfungen abgeschlossen/)).not.toBeInTheDocument();
});

it('shows the current Gemma review phase while model transport is generating', () => {
  renderSummaryStep({ summaryJob: { summary_job_id: 'job', session_id: 'session', status: 'processing',
    progress: 50, current_top: 1, total_tops: 1, top_ids: ['a'], execution: { job_id: 'job', kind: 'summary', state: 'running',
      progress: { phase: 'generating', summary_phase: 'summary_final_review' } } } });
  expect(screen.getByText(/Unabhängige Inhaltsprüfung gegen das Originaltranskript läuft/)).toBeInTheDocument();
});
