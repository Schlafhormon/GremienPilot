# Fast und Slow

**Stand 14.12.2026.** Ein neues Browserprofil beginnt mit **Slow**. Der Browser
merkt sich die ausdrücklich gewählte Einstellung für neue Sitzungen in
`processing-preferences`. Wer **Fast** wählt, erhält also auch beim nächsten
Start einer neuen Sitzung Fast, sofern der Browserspeicher verfügbar ist.
Beim Öffnen einer vorhandenen Sitzung gilt deren eigener Modus. Das Öffnen
ändert die Browserpräferenz nicht. Ältere Sitzungen ohne Auswahl erhalten Slow.

Die Auswahl liegt in SQLite (`sessions.processing_mode`), im Sitzungsentwurf
und in den Eingaben jedes gestarteten Jobs. Während laufender Verarbeitung
ist der Schalter gesperrt.

Ein späterer Wechsel steuert neue Berechnungen, einschließlich TOP-Neuzuordnung und
selektiver Zusammenfassungen. Bestehende Texte, manuelle Änderungen und ihr ursprünglicher
Prüfstand bleiben erhalten. Ein Fast-PDF kann keine geprüfte PDF-Agenda für einen
neuen Slow-Lauf liefern; es muss in Slow erneut ausgewertet werden. Ein geprüftes
Slow-PDF darf dagegen in Fast wiederverwendet werden.

## Abläufe

| Bereich | Slow | Fast |
| --- | --- | --- |
| PDF | Bilder und Text aller Seiten; Inventare, Zusammenführung, unabhängige Seiten- und Beziehungsprüfungen, gezielte Korrekturen | Textlayer bevorzugt; Seiten ohne Text als Bild; Seiten gemeinsam bis zum Kontextlimit auswerten, mehrere Inventare einmal zusammenführen; keine Audits oder Reparaturaufrufe |
| TOP-Zuordnung | Zwei unabhängige Rekonstruktionen und Detailzuordnungen, Klärung von Abweichungen | Ein Durchlauf für Agenda, Verlauf, TOP-Status und kompakte Zuordnungsbereiche; keine unabhängige zweite Bewertung oder Klärung |
| Gemma-Protokolltext | Im gewählten Stil zwei unabhängige Inhaltsprüfungen pro Teil gegen dessen vollständiges Originaltranskript. Hinweise bleiben separat, der Entwurf bleibt unverändert. | Alle Teiltexte im gewählten Stil als ungeprüften Entwurf erhalten |
| Strukturierte Zusammenfassung | Zwei Inventare, Entwurfsprüfung, Konsolidierung, zwei Abschlussprüfungen und begrenzte Korrekturen | Eine Generierung pro passendem Quellblock, höchstens eine Konsolidierung, sofern sie ins Kontextbudget passt. Sonst bleiben alle Blockergebnisse erhalten. |

Der Modus bestimmt den Prüfumfang. Die [Stilwahl](llm-configuration.md#aufgaben-und-prompts)
bestimmt die Form des Protokolls. Beim lokalen Gemma-Profil stehen der feste
Landtags-Stil mit LoRA und ein eigener Stil ohne LoRA zur Wahl. Bei einem
strukturierten Profil gelten dessen JSON-Schema und Prompt.

Fast verwendet einen Versuch pro fachlichem Modellauftrag; ungültige Antworten
werden nicht durch weitere fachliche Reparaturaufrufe korrigiert. Begrenzte
Transportwiederholungen, Abbruch, technische Schema-/ID-/Quellenkontrollen und
die kontextabhängige Aufteilung bleiben aktiv. Es werden keine Seiten oder
Transkriptteile zur Beschleunigung abgeschnitten. Leere oder beschädigte
PDFs werden nicht durch eine erfundene Agenda ersetzt.

Modell, Thinking-Einstellungen, Tokenbudgets, WhisperX und Sprecherverarbeitung
bleiben unverändert. Die zentrale serielle Warteschlange bleibt ebenfalls erhalten:
Fast bedeutet weniger Arbeit im Job, keine höhere Priorität gegenüber laufenden Jobs.
Laufzeit und Qualität müssen für das eingesetzte Modell mit Referenzsitzungen gemessen
werden; die automatisierten Tests verwenden synthetische Quellen und Modellantworten.

## API und Persistenz

- `POST /api/pipeline/start`: Multipart-Feld `processing_mode` oder
  `options.processing_mode`; das explizite Feld hat Vorrang. Ohne Angabe gilt
  der Modus der vorhandenen Sitzung, ansonsten `slow`.
- `POST /api/extract-tops` und `/api/extract-tops/jobs`: Multipart-Feld
  `processing_mode`, Standard `slow`.
- `POST /api/agenda-detection`, `/api/agenda-detection/jobs`,
  `/api/assignment-suggestions` und `/api/summarize`: JSON-Feld `processing_mode`.
- Sitzungsantworten und Verlauf enthalten `processing_mode`. Zum Umstellen einer
  bestehenden Sitzung den vollständigen Stand mit aktueller Revision senden.
  Fehlt das Modusfeld, bleibt die bestehende Auswahl erhalten.
- Zusammenfassungsjobs übernehmen den Sitzungsmodus in ihre unveränderlichen
  Eingaben; sie lesen ihn während der Ausführung nicht erneut aus der Sitzung.

Erlaubt sind ausschließlich `fast` und `slow`. Die SQLite-Migration ergänzt das Feld
mit `slow`, ohne vorhandene Ergebnisse umzuschreiben. `processing_mode.py` enthält
die pro Aufruf isolierte Policy; globale Umgebungsvariablen werden nicht verändert.
Modus und Policyversion gehören zu den Jobversionen und zu den Modellcache-Policies.
PDF-Checkpoints trennen `fast-extraction-v1` vom geprüften `page-evidence-v3`-Vertrag.
Die Wiederaufnahme nutzt den ursprünglichen Modus. Geänderte Code-/Policyversionen
bleiben wie bisher ein Grund, einen neuen Job zu starten.
Gemma verwendet die Promptversion `gemma4-protokoll-v4-styles` und den separaten
Textvertrag `gemma-prose-review-v1`. Historische Ergebnisse, etwa aus
`gemma4-protokoll-v3-text-review`, bleiben lesbar. Die neue Version nutzt dafür
keine alten Checkpoints oder Cache-Einträge. Absatzquellen und automatische
Kategorien entfallen. Fehlgeschlagene oder nicht ins Kontextbudget passende Prüfungen
bleiben unvollständig; vorhandene Entwürfe und Hinweise werden erhalten, auch beim
Bearbeiten und Export. Bearbeitungen entwerten den früheren Prüfstatus.

## Ergebnisstatus und Bearbeitung

Ein vollständiges Fast-Ergebnis trägt `processing_complete: true`,
`processing_mode: "fast"` und `review_status: "skipped"`. TOP-Zuordnungen und
Zusammenfassungen behalten `review_complete: false`; `review_required` bleibt wahr.
Der dauerhafte Job darf damit als `review_required` enden, während die Pipeline
technisch erfolgreich ist. Bei fehlender Quellenabdeckung oder fehlerhaften
Modellantworten läuft die Pipeline mit den gültigen Teilergebnissen bis zu einem
`incomplete_draft` weiter. Betroffene TOPs, Zeilen und Zusammenfassungen bleiben
als ungeprüft oder fehlend markiert; Fast setzt keine Prüfkennzeichen künstlich
auf erfolgreich. Dasselbe gilt in Slow nach den dortigen zusätzlichen Prüfversuchen.

Die Oberfläche kennzeichnet Fast-Ergebnisse als ungeprüft.
Nach der Verarbeitung und beim Öffnen einer fertigen Sitzung beginnt der Editor
in beiden Modi mit der Prüfung von Namen und TOP-Zuordnungen. Über „Zum Protokoll“
ist der vorhandene Entwurf erreichbar. Die Quellen bleiben zugänglich.
Manuelle Änderungen entfernen nicht mehr passende Belege und bleiben als manuell
bearbeitet dokumentiert. Auch ein später auf Slow gestellter Sitzungsschalter macht
ältere Fast-Ergebnisse nicht zu geprüften Ergebnissen. Exporte mit Fast-Zusammenfassungen
enthalten die Kennzeichnung im Titel.

Die Tests in `app/backend/tests/test_processing_modes.py` prüfen insbesondere
Modellisolation, Text-/Scan-PDFs, ausbleibende Review-Aufrufe, Quellenabdeckung,
Migration, Cachetrennung, Jobwiederaufnahme, PDF-Wiederverwendung und selektive
Neugenerierung. Frontendtests prüfen Weitergabe, Speicherung, Wiederherstellung,
Sperrung und die Anzeige ungeprüfter Ergebnisse.
