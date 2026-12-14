import { useEffect, useRef, type ReactNode } from 'react';
import type { ServerCapabilities, SummaryStyle } from '../types';
import SpeakerProfileManager from './SpeakerProfileManager';

export interface LLMSettings {
  model: string;
  summaryStyle?: SummaryStyle;
  customSummaryPrompt?: string;
  // Summary preference; retain this key for existing localStorage settings.
  systemPrompt: string;
}

interface LLMSettingsPanelProps {
  capabilities?: Pick<ServerCapabilities, 'gemma_prose' | 'gemma_system_prompt'>;
  children?: ReactNode;
  isOpen: boolean;
  onClose: () => void;
  settings: LLMSettings;
  onSettingsChange: (settings: LLMSettings) => void;
}

export const DEFAULT_SYSTEM_PROMPT = `Du bist ein Experte für Niederschriften deutscher kommunaler Gremien.

Arbeite protokollarisch, sachlich und verwaltungsnah:
- formale Verwaltungssprache, dritte Person
- paraphrasieren statt wörtlich zitieren
- Beschlüsse, Abstimmungen und Aufträge nur aufnehmen, wenn sie aus dem Transkript hervorgehen
- fehlende oder unklare Informationen als Unsicherheit markieren
- Geschäftsordnungs- und Technikdetails nur aufnehmen, wenn sie fachlich relevant sind

Strukturiere die Auswertung fachlich nach:
- Diskussion
- Beschluss
- Abstimmung
- Maßnahmen und offene Punkte
- Unsicherheiten`;

// Offline build fallback for app/backend/prompt_gemma.txt. The running server supplies the current text.
export const GEMMA_SYSTEM_PROMPT = `Du bist Protokollführer/in eines Ausschusses. Wandle das wörtliche Transkript des folgenden Tagesordnungspunkts (TOP) in den entsprechenden Abschnitt eines formellen Ausschussprotokolls im amtlichen Stil um.

Sprache und Stil:
- Schreibe ausschließlich auf Deutsch in korrektem, sachlichem Verwaltungsdeutsch.
- Gib Wortbeiträge in indirekter Rede (Konjunktiv I) und in der dritten Person wieder (z. B. „Er betont, dass …“, „Sie verweist darauf, dass …“).
- Nenne Sprecher/innen mit Name.

Formatierung:
- Beginne mit der Überschrift „## Zu TOP N:“ (N ist die Nummer aus der vorangestellten „TOP:“-Angabe).
- Formuliere Beschlüsse als „Der [Gremium] beschließt einstimmig/mehrheitlich (Ja : Nein : Enthaltungen) …“ und gib Abstimmungsergebnisse stets als konkretes Tripel (Ja : Nein : Enthaltungen) bzw. als „einstimmig“/„mehrheitlich“ an — niemals als leeren Platzhalter.
- Trenne, sofern vorhanden, Beschlüsse/Festlegungen von der Zusammenfassung der Beratung („Aus der Beratung“).

Umgang mit dem Rohmaterial (Transkript):
- Das Transkript ist eine automatische Verschriftlichung (ASR) mit Sprecher-Diarisierung; jede Zeile hat die Form „Name: Wortbeitrag“ und kann Erkennungsfehler enthalten, die NICHT ins Protokoll gehören.
- Ignoriere offensichtliche Transkriptionsfehler und sinnlose Wiederholungen (z. B. mehrfach hintereinander „Vielen Dank.“); wiederhole sie nicht und werte sie nicht als Inhalt.

Inhaltliche Treue:
- Fasse ausschließlich zusammen, was tatsächlich gesagt wurde. Füge keine Inhalte, Wertungen oder Fakten hinzu, die nicht im Transkript stehen, und verändere oder verfälsche keine Aussagen (auch keine Namen oder Zahlen).
- Im Zweifel knapper und näher am Wortlaut bleiben.`;

export const DEFAULT_CUSTOM_SUMMARY_PROMPT = `Erstelle ein sachliches, gut lesbares Sitzungsprotokoll auf Deutsch.
Beginne mit einer Überschrift zum Tagesordnungspunkt. Fasse die wesentlichen
Argumente in kurzen Absätzen zusammen. Stelle tatsächlich gefasste Beschlüsse
und Abstimmungsergebnisse in einem eigenen Abschnitt dar. Nenne Aufgaben,
Verantwortliche und Fristen, soweit sie genannt wurden, sowie offene Fragen.
Verwende bei Bedarf Markdown-Überschriften, Listen oder übersichtliche Tabellen.
Halte den Text so knapp wie möglich und so ausführlich wie fachlich nötig.`;

export const DEFAULT_LLM_SETTINGS: LLMSettings = {
  model: '',
  summaryStyle: 'gemma4-lora',
  customSummaryPrompt: DEFAULT_CUSTOM_SUMMARY_PROMPT,
  systemPrompt: DEFAULT_SYSTEM_PROMPT,
};

export default function LLMSettingsPanel({
  capabilities,
  children,
  isOpen,
  onClose,
  settings,
  onSettingsChange,
}: LLMSettingsPanelProps) {
  const panelRef = useRef<HTMLDialogElement>(null);
  const protocolStyle = capabilities?.gemma_prose;
  const customStyle = protocolStyle && settings.summaryStyle === 'gemma4-custom';
  const fixedPrompt = protocolStyle && !customStyle;

  useEffect(() => {
    const panel = panelRef.current;
    if (!isOpen || !panel) return;
    const opener = document.activeElement;
    panel.showModal();
    return () => {
      panel.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, [isOpen]);

  const handlePromptChange = (systemPrompt: string) => {
    onSettingsChange(customStyle ? { ...settings, customSummaryPrompt: systemPrompt } : { ...settings, systemPrompt });
  };

  const handleResetPrompt = () => {
    onSettingsChange(customStyle ? { ...settings, customSummaryPrompt: DEFAULT_CUSTOM_SUMMARY_PROMPT }
      : { ...settings, systemPrompt: DEFAULT_SYSTEM_PROMPT });
  };

  if (!isOpen) return null;

  return (
    <dialog
      ref={panelRef}
      aria-labelledby="settings-heading"
      onCancel={onClose}
      onClick={event => {
        if (event.target === event.currentTarget) onClose();
      }}
      className="fixed inset-y-0 right-0 left-auto m-0 h-dvh max-h-none w-full max-w-lg border-0 bg-white p-0 text-gray-900 shadow-xl backdrop:bg-black/25"
    >
      <div className="flex h-full flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200">
          <h2 id="settings-heading" className="text-lg font-semibold text-gray-900">Einstellungen</h2>
          <button
            aria-label="Einstellungen schließen"
            onClick={onClose}
            className="p-1 hover:bg-gray-100 rounded-lg transition-colors"
          >
            <svg className="w-5 h-5 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {children}
          {!capabilities && <p role="status" className="text-sm text-amber-800">Schreibanweisungen sind erst nach erfolgreicher Prüfung der Serverkonfiguration verfügbar.</p>}
          {protocolStyle === false && <p className="text-sm text-gray-700">Das gewählte Modell verwendet strukturierte Zusammenfassungen. Der System-Prompt ist unter „Modell und Schreibanweisungen“ anpassbar.</p>}
          {protocolStyle && <div>
            <label htmlFor="summary-style" className="block text-sm font-medium text-gray-700">Zusammenfassungsstil</label>
            <select id="summary-style" value={settings.summaryStyle ?? 'gemma4-lora'}
              onChange={(event) => onSettingsChange({ ...settings, summaryStyle: event.target.value as SummaryStyle })}
              className="mt-2 w-full rounded border border-gray-300 p-2 text-sm">
              <option value="gemma4-lora">Landtags-Stil mit LoRA</option>
              <option value="gemma4-custom">Eigener Stil ohne LoRA</option>
            </select>
            <p className="mt-2 text-xs text-gray-600">Gilt für neu erstellte Protokolltexte.</p>
          </div>}
          <details className="border-t border-gray-200 pt-4" open={customStyle || Boolean(settings.model)}>
            <summary className="cursor-pointer text-sm font-medium">Modell und Schreibanweisungen</summary>
            <div className="mt-4 space-y-4">
              <div>
                <label htmlFor="llm-model" className="block text-sm font-medium text-gray-700">Modellüberschreibung</label>
                <input id="llm-model" value={settings.model}
                  onChange={(event) => onSettingsChange({ ...settings, model: event.target.value.trim() })}
                  placeholder="Serverkonfiguration verwenden"
                  className="mt-2 w-full rounded border border-gray-300 p-2 text-sm" />
                {settings.model && <button type="button" className="mt-2 text-sm text-blue-700"
                  onClick={() => onSettingsChange({ ...settings, model: '' })}>Servermodell verwenden</button>}
              </div>
              <div className="flex items-center justify-between mb-3">
                <label htmlFor="summary-prompt" className="block text-sm font-medium text-gray-700">
                  System-Prompt
                </label>
                <button
                  onClick={handleResetPrompt}
                  disabled={!capabilities || fixedPrompt}
                  className="text-xs text-blue-600 hover:text-blue-700 flex items-center gap-1"
                >
                  <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                  </svg>
                  Standard
                </button>
              </div>
              <textarea
                disabled={!capabilities}
                value={!capabilities ? '' : fixedPrompt ? capabilities.gemma_system_prompt ?? GEMMA_SYSTEM_PROMPT : customStyle ? settings.customSummaryPrompt ?? DEFAULT_CUSTOM_SUMMARY_PROMPT : settings.systemPrompt}
                readOnly={fixedPrompt}
                onChange={(e) => handlePromptChange(e.target.value)}
                id="summary-prompt"
                rows={10}
                className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none resize-y"
                placeholder="System-Prompt eingeben..."
              />
            </div>
          </details>
          <details className="border-t border-gray-200 pt-4">
            <summary className="cursor-pointer text-sm font-medium">Gespeicherte Sprecherprofile</summary>
            <SpeakerProfileManager />
          </details>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-gray-200 bg-gray-50">
          <p className="text-xs text-gray-500 text-center">
            Einstellungen werden automatisch gespeichert
          </p>
        </div>
      </div>
    </dialog>
  );
}
