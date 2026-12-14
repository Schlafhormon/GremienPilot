import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { extractAgendaDataFromPDF } from '../api';
import type { UploadStepProps } from '../types';
import UploadStep from './UploadStep';

vi.mock('../api', async (importOriginal) => ({
  ...await importOriginal<typeof import('../api')>(),
  extractAgendaDataFromPDF: vi.fn(),
}));

const defaultProps: UploadStepProps = {
  onNext: vi.fn(),
  audioFile: null,
  setAudioFile: vi.fn(),
  pdfFile: null,
  setPdfFile: vi.fn(),
  tops: [''],
  setTops: vi.fn(),
  llmSettings: { model: 'qwen3:8b', systemPrompt: '' },
  rememberSpeakers: false,
  setRememberSpeakers: vi.fn(),
  skipAgendaDetection: false,
  setSkipAgendaDetection: vi.fn(),
  autoDetectTopsFromPdf: true,
  setAutoDetectTopsFromPdf: vi.fn(),
  onAgendaPreferenceChange: vi.fn(),
  exportMetadata: {
    committee: '',
    date: '2026-07-07',
    location: '',
    title: 'Sitzungsprotokoll',
    participants: [],
    includeSpeakerList: true,
    includeTranscript: false,
    groupTranscriptByTop: false,
    includeGenerationNote: true,
  },
  setExportMetadata: vi.fn(),
};

function renderUploadStep(overrides: Partial<UploadStepProps> = {}) {
  return render(<UploadStep {...defaultProps} {...overrides} />);
}

it('explains and enforces the active file and request limits before upload', () => {
  const props = { ...defaultProps, audioFile: new File(['1234'], 'test.wav'), pdfFile: new File(['1234'], 'test.pdf') };
  const { rerender } = render(<UploadStep {...props} limits={{ max_upload_bytes: 4, max_request_bytes: 1024 }} />);
  const start = screen.getByRole('button', { name: 'Automatisch verarbeiten' });
  expect(start).toBeEnabled();
  expect(screen.getByText(/4 Byte pro Datei/)).toBeVisible();
  rerender(<UploadStep {...props} limits={{ max_upload_bytes: 4, max_request_bytes: 7 }} />);
  expect(start).toBeDisabled();
  expect(screen.getByRole('alert')).toHaveTextContent(/Gesamtlimit.*7 Byte/);
  rerender(<UploadStep {...props} limits={{ max_upload_bytes: 3, max_request_bytes: 1024 }} />);
  expect(start).toBeDisabled();
  expect(screen.getByRole('alert')).toHaveTextContent(/Audioaufnahme.*3 Byte/);
});

it('explains local retention and explicit global storage before the upload', () => {
  const { rerender } = renderUploadStep();
  expect(screen.getByText(/keine Stimmvektoren automatisch gespeichert/)).toBeVisible();
  rerender(<UploadStep {...defaultProps} rememberSpeakers />);
  expect(screen.getByText(/bis die letzte verknüpfte Sitzung gelöscht wird/)).toBeVisible();
});

describe('UploadStep', () => {
  it('shows an incomplete PDF draft and waits for explicit adoption', async () => {
    const setTops = vi.fn();
    const onPdfExtracted = vi.fn();
    vi.mocked(extractAgendaDataFromPDF).mockResolvedValueOnce({ tops: ['Haushalt'], metadata: {},
      processing_complete: false, processing_mode: 'slow', review_required: true,
      document: { job_id: 'pdf-draft', sha256: 'hash', page_count: 1, url: '/api/model-jobs/pdf-draft/documents/hash' },
      review_questions: [{ kind: 'unclear', item_ids: [], pages: [1], description: 'Nummer prüfen' }] });
    const { container } = renderUploadStep({ setTops, onPdfExtracted, processingMode: 'slow', autoDetectTopsFromPdf: false });
    fireEvent.change(container.querySelector<HTMLInputElement>('input[accept=".pdf,application/pdf"]')!, {
      target: { files: [new File(['pdf'], 'invitation.pdf', { type: 'application/pdf' })] },
    });
    const apply = await screen.findByRole('button', { name: 'PDF-TOP-Entwurf übernehmen – Prüfung offen' });
    expect(setTops).not.toHaveBeenCalled();
    expect(onPdfExtracted).not.toHaveBeenCalled();
    await userEvent.click(apply);
    expect(setTops).toHaveBeenCalledWith(['Haushalt']);
    expect(onPdfExtracted).toHaveBeenCalledWith(expect.objectContaining({ processing_complete: false }));
  });

  it('uses the selected mode for PDF extraction and locks the switch while it runs', async () => {
    let finish!: (value: { tops: string[]; metadata: object }) => void;
    vi.mocked(extractAgendaDataFromPDF).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const user = userEvent.setup();
    const { container } = renderUploadStep({ processingMode: 'fast', setProcessingMode: vi.fn(), autoDetectTopsFromPdf: false });
    await user.click(screen.getByText('Verarbeitungseinstellungen'));
    fireEvent.change(container.querySelector<HTMLInputElement>('input[accept=".pdf,application/pdf"]')!, {
      target: { files: [new File(['pdf'], 'invitation.pdf', { type: 'application/pdf' })] },
    });
    expect(extractAgendaDataFromPDF).toHaveBeenCalledWith(expect.any(File), expect.objectContaining({ processingMode: 'fast' }));
    expect(screen.getByRole('switch', { name: 'Slow-Modus' })).toBeDisabled();
    await act(async () => finish({ tops: ['Haushalt'], metadata: {} }));
    expect(screen.getByRole('switch', { name: 'Slow-Modus' })).toBeEnabled();
  });


  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('keeps the next button disabled until an audio file is selected', async () => {
    const user = userEvent.setup();
    const onNext = vi.fn();
    const audioFile = new File(['audio'], 'meeting.mp3', { type: 'audio/mpeg' });
    const setAudioFile = vi.fn();
    const { container, rerender } = renderUploadStep({ onNext, setAudioFile });

    const nextButton = screen.getByRole('button', { name: /automatisch verarbeiten/i });
    expect(nextButton).toBeDisabled();

    const input = container.querySelector<HTMLInputElement>('input[type="file"][accept="audio/*"]');
    expect(input).not.toBeNull();
    await user.upload(input!, audioFile);

    expect(setAudioFile).toHaveBeenCalledWith(audioFile);

    rerender(
      <UploadStep
        {...defaultProps}
        onNext={onNext}
        audioFile={audioFile}
        setAudioFile={setAudioFile}
        pdfFile={null}
        setPdfFile={vi.fn()}
        rememberSpeakers={false}
        setRememberSpeakers={vi.fn()}
        skipAgendaDetection={false}
        setSkipAgendaDetection={vi.fn()}
        autoDetectTopsFromPdf={true}
        setAutoDetectTopsFromPdf={vi.fn()}
      />,
    );

    await user.click(screen.getByRole('button', { name: /automatisch verarbeiten/i }));
    expect(onNext).toHaveBeenCalledTimes(1);
  });

  it('extracts TOPs from a PDF and replaces the TOP list', async () => {
    vi.mocked(extractAgendaDataFromPDF).mockResolvedValue({
      tops: ['Begruessung', 'Haushalt'],
      metadata: {
        committee: 'Hauptausschuss',
        date: '2026-06-30',
        location: 'Rathaus',
        title: 'Sitzung Hauptausschuss',
      },
    });
    const setTops = vi.fn();
    const setPdfFile = vi.fn();
    const setExportMetadata = vi.fn();
    const { container } = renderUploadStep({ setTops, setPdfFile, setExportMetadata, autoDetectTopsFromPdf: false });

    const input = container.querySelector<HTMLInputElement>('input[accept=".pdf,application/pdf"]');
    expect(input).not.toBeNull();
    const pdf = new File(['pdf'], 'einladung.pdf', { type: 'application/pdf' });

    fireEvent.change(input!, { target: { files: [pdf] } });

    await waitFor(() => {
      expect(extractAgendaDataFromPDF).toHaveBeenCalledWith(pdf, expect.objectContaining({ model: 'qwen3:8b' }));
      expect(setTops).toHaveBeenCalledWith(['Begruessung', 'Haushalt']);
      expect(setPdfFile).toHaveBeenCalledWith(pdf);
      expect(setExportMetadata).toHaveBeenCalledWith(
        expect.objectContaining({
          committee: 'Hauptausschuss',
          date: '2026-06-30',
          location: 'Rathaus',
          title: 'Sitzung Hauptausschuss',
        })
      );
    });
    expect(await screen.findByText(/2 TOPs erfolgreich extrahiert/i)).toBeInTheDocument();
  });

  it('keeps a PDF for pipeline extraction without extracting TOPs immediately in auto-PDF mode', async () => {
    const setPdfFile = vi.fn();
    const { container } = renderUploadStep({
      autoDetectTopsFromPdf: true,
      setPdfFile,
    });

    const input = container.querySelector<HTMLInputElement>('input[accept=".pdf,application/pdf"]');
    expect(input).not.toBeNull();
    const pdf = new File(['pdf'], 'einladung.pdf', { type: 'application/pdf' });

    fireEvent.change(input!, { target: { files: [pdf] } });

    await waitFor(() => {
      expect(setPdfFile).toHaveBeenCalledWith(pdf);
    });
    expect(extractAgendaDataFromPDF).not.toHaveBeenCalled();
    expect(screen.queryByText(/erfolgreich extrahiert/i)).not.toBeInTheDocument();
  });

  it('lets users select PDF processing at pipeline start in the settings', async () => {
    const user = userEvent.setup();
    const setAutoDetectTopsFromPdf = vi.fn();
    const setSkipAgendaDetection = vi.fn();
    renderUploadStep({ autoDetectTopsFromPdf: false, setAutoDetectTopsFromPdf, setSkipAgendaDetection });

    await user.click(screen.getByText('Verarbeitungseinstellungen'));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Tagesordnungserkennung' }), 'pdf');

    expect(setAutoDetectTopsFromPdf).toHaveBeenCalledWith(true);
    expect(setSkipAgendaDetection).toHaveBeenCalledWith(false);
  });

  it('can explicitly continue without TOPs or automatic TOP detection', async () => {
    const user = userEvent.setup();
    const setTops = vi.fn();
    const setSkipAgendaDetection = vi.fn();
    renderUploadStep({ tops: ['Begruessung'], setTops, setSkipAgendaDetection });

    await user.click(screen.getByText('Verarbeitungseinstellungen'));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Tagesordnungserkennung' }), 'skip');

    expect(setSkipAgendaDetection).toHaveBeenCalledWith(true);
    expect(defaultProps.setAutoDetectTopsFromPdf).toHaveBeenCalledWith(false);
    expect(setTops).toHaveBeenCalledWith([]);
  });

  it('keeps persistent speaker memory off until the user opts in', async () => {
    const user = userEvent.setup();
    const setRememberSpeakers = vi.fn();
    renderUploadStep({ setRememberSpeakers });

    const settings = screen.getByText('Verarbeitungseinstellungen');
    expect(settings.closest('details')).not.toHaveAttribute('open');
    await user.click(settings);
    const checkbox = screen.getByRole('checkbox', {
      name: /Sprecher dauerhaft merken/i,
    });
    expect(checkbox).not.toBeChecked();
    expect(screen.getByText(/Sprecherprofile werden erst nach ausdrücklicher Bestätigung gespeichert/i)).toBeInTheDocument();

    await user.click(checkbox);

    expect(setRememberSpeakers).toHaveBeenCalledWith(true);
  });

  it('opens both file pickers by keyboard', async () => {
    const user = userEvent.setup();
    const { container } = renderUploadStep();
    const audioPicker = vi.spyOn(container.querySelector<HTMLInputElement>('input[accept="audio/*"]')!, 'click');
    const pdfPicker = vi.spyOn(container.querySelector<HTMLInputElement>('input[accept=".pdf,application/pdf"]')!, 'click');

    await user.tab();
    expect(screen.getByRole('button', { name: 'Audiodatei auswählen' })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(audioPicker).toHaveBeenCalledOnce();

    await user.tab();
    expect(screen.getByRole('button', { name: 'PDF auswählen' })).toHaveFocus();
    await user.keyboard(' ');
    expect(pdfPicker).toHaveBeenCalledOnce();
  });

  it('allows the existing manual agenda to close and reopen', async () => {
    const user = userEvent.setup();
    renderUploadStep({ tops: ['1 Haushalt'] });
    const toggle = screen.getByText(/Tagesordnungspunkte/);
    const details = toggle.closest('details');
    expect(details).toHaveAttribute('open');
    expect(screen.getByRole('textbox', { name: 'Tagesordnungseintrag 1' })).toHaveValue('1 Haushalt');

    await user.click(toggle);
    expect(details).not.toHaveAttribute('open');
    await user.click(toggle);
    expect(details).toHaveAttribute('open');
    expect(screen.getByRole('textbox', { name: 'Tagesordnungseintrag 1' })).toHaveValue('1 Haushalt');
  });
});

it('keeps original numbers and sections in manual input without positional numbering', () => {
  const setTops = vi.fn();
  const tops = ['2 Haushalt', '[Öffentlich] 2.1 Schulbau', '[Nichtöffentlich] 2.1 Vergabe', '7 Anfragen'];
  renderUploadStep({ tops, setTops });
  tops.forEach((top) => expect(screen.getByDisplayValue(top)).toBeInTheDocument());
  fireEvent.change(screen.getByLabelText('Tagesordnungseintrag 2'), {
    target: { value: '[Öffentlich] 2.2 Schulbau' },
  });
  expect(setTops).toHaveBeenCalledWith(['2 Haushalt', '[Öffentlich] 2.2 Schulbau', '[Nichtöffentlich] 2.1 Vergabe', '7 Anfragen']);
});


it('preserves manual TOP and metadata edits made while a PDF job is running', async () => {
  let finish!: (value: { tops: string[]; metadata: { title: string } }) => void;
  vi.mocked(extractAgendaDataFromPDF).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const setTops = vi.fn();
  const setExportMetadata = vi.fn();
  const { container, rerender } = renderUploadStep({ setTops, setExportMetadata, autoDetectTopsFromPdf: false });
  const input = container.querySelector<HTMLInputElement>('input[accept=".pdf,application/pdf"]')!;
  fireEvent.change(input, { target: { files: [new File(['pdf'], 'agenda.pdf', { type: 'application/pdf' })] } });
  rerender(<UploadStep {...defaultProps} tops={['Manual']} exportMetadata={{ ...defaultProps.exportMetadata, title: 'Manual title' }} setTops={setTops} setExportMetadata={setExportMetadata} />);
  await act(async () => { finish({ tops: ['Automatic'], metadata: { title: 'Automatic title' } }); });
  expect(setTops).not.toHaveBeenCalled();
  expect(setExportMetadata).not.toHaveBeenCalled();
  expect(screen.getByText(/Eingaben wurden geändert/)).toBeInTheDocument();
});
