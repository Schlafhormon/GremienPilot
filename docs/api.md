# HTTP-API

Bei laufender Standardinstallation finden Sie alle Endpunkte und Datenformate in der [lokalen API-Dokumentation](http://localhost:8010/docs).

## Häufig verwendete Endpunkte

| Endpoint | Methode | Zweck |
| --- | --- | --- |
| `/health` | GET | Betriebszustand ohne Profildaten, bei fehlender Bereitschaft HTTP 503 |
| `/api/capabilities` | GET | Optional mit `?model=…`. Liefert `gemma_prose`, `gemma_system_prompt`, `max_upload_bytes` und `max_request_bytes`. |
| `/api/updates/status` | GET | Konfiguration, laufenden Vorgang, Git-Stand und Transkriptionsstatus lesen |
| `/api/updates/check` | POST | Branch prüfen, optional `?automatic=true` für die zeitlich begrenzte automatische Suche |
| `/api/updates/apply` | POST | Angezeigten Commit mit JSON `{"target_sha":"<40-stelliger Hash>"}` bestätigen. Bei fehlendem oder geändertem Ziel liefert die API 409. |
| `/api/pipeline/start` | POST | End-to-End-Verarbeitung starten |
| `/api/pipeline/{pipeline_id}` | GET | Pipeline-Status abrufen |
| `/api/pipeline/{pipeline_id}/cancel` | POST | Pipeline abbrechen |
| `/api/pipeline/{pipeline_id}/result` | GET | fertiges Review-Ergebnis laden |
| `/api/sessions` | POST | Sitzung speichern/anlegen |
| `/api/sessions/{session_id}` | GET/PUT/DELETE | Sitzung laden, speichern oder löschen |
| `/api/sessions/{session_id}/summary-jobs` | POST | selektive TOP-Regenerierung einreihen |
| `/api/summary-jobs/{summary_job_id}` | GET | Fortschritt einer Regenerierung abrufen |
| `/api/summary-jobs/{summary_job_id}/cancel` | POST | Regenerierung abbrechen |
| `/api/sessions/{session_id}/summaries/{top_id}/accept` | POST | bestehende Zusammenfassung ohne LLM übernehmen |
| `/api/transcribe` | POST | Legacy-Transkriptionsjob starten |
| `/api/audio/{job_id}` | GET | Audiodatei streamen |
| `/api/extract-tops` | POST | TOPs aus PDF extrahieren |
| `/api/agenda-detection` | POST | TOPs und Segmentgrenzen erkennen |
| `/api/summarize` | POST | Zusammenfassung erzeugen |
| `/api/llm/diagnostics` | GET | LLM-Endpunkt und Modell prüfen |
| `/api/export` | POST | Protokoll als TXT, DOCX oder PDF exportieren |
| `/api/speaker-profiles` | GET/POST | Sprecherprofile listen/anlegen |
| `/api/speaker-profiles/{profile_id}` | PUT/DELETE | Profil ändern oder archivieren |
| `/api/speaker-profiles/{profile_id}/embeddings` | DELETE | gespeicherte Embeddings löschen |
| `/api/sessions/{session_id}/speaker-observations` | GET | Sprecherprofil-Vorschläge abrufen |
| `/api/sessions/{session_id}/speaker-observations/manual` | POST | Einzelne Stimme einem Profil zuordnen |
| `/api/sessions/{session_id}/speaker-observations/{observation_id}/confirm` | POST | Vorgeschlagenes Profil bestätigen |

Die Update-POSTs benötigen den Header `X-GremienPilot-Update: 1`. Der zurückgegebene
Status enthält `operation_id` und `phase`. Clients können den Vorgang über
`GET /api/updates/status` weiterverfolgen. Ein blockierter Start liefert HTTP 409,
deaktivierte Updates liefern HTTP 403. Während der Installation antworten die
regulären Anwendungsendpunkte mit HTTP 503.

Der Pipeline-Start trennt `summary_system_prompt`, `agenda_system_prompt` und
`pdf_system_prompt` (Formularfelder oder JSON-Feld `options`). Das bisherige
`system_prompt` bleibt als Fallback ausschließlich für Zusammenfassungen erhalten;
gespeicherte KI-Einstellungen bleiben kompatibel. Fachliche Ergänzungen lassen
die verbindlichen Ausgabeformate und Aufgabenregeln bestehen.

## Sitzungen und Aufträge aktualisieren

Bei Änderungen per POST und PUT die zuletzt gelesene `revision` im JSON mitsenden.
Eine fehlende Revision oder 0 gilt nur für die Neuanlage. Eine abweichende Revision
ergibt HTTP 409. Nach einer Löschung liefert GET 404. Laden Sie bei einem Konflikt
den Stand neu und vergleichen Sie die Änderungen vor dem nächsten Speichern.
Auch bei manueller Profilzuordnung und Bestätigung können Sie die Revision
mitsenden. Lesen Sie die erhöhte Sitzungsrevision vor dem nächsten PUT erneut aus.

Für `/api/pipeline/start` die Revision der vorbereiteten Sitzung als Formularfeld
`revision` übergeben. Ohne Angabe verwendet die API den zu Beginn der Verarbeitung
gelesenen Stand. Ein konkurrierender Auftrag oder eine zwischenzeitliche Änderung
kann den Start mit 409 verhindern. Das Formularfeld `metadata_overrides` enthält
ein JSON-Objekt mit den manuell geänderten Zeichenketten für `title`, `location`,
`committee` oder `date`. Auch leere Zeichenketten haben Vorrang vor PDF-Daten.
Der Originalbeleg bleibt unter `pdf_extraction` verfügbar.

Die Einzelgrenze `MAX_UPLOAD_BYTES` gilt je Datei, standardmäßig 2 GiB. Für den
gesamten Request gilt die doppelte Einzelgrenze plus 1 MiB einschließlich der
Formular- und Multipart-Daten. Eine Überschreitung ergibt 413. Beim Audioabruf
sind einzelne Bytebereiche einschließlich offenem Ende und Suffix möglich.
Gültige Bereiche ergeben 206, unbrauchbare Bereiche 416.

Beim Neuberechnen kann `summary_states[index].partial_draft` den gescheiterten
Teilentwurf mit Prüfstand neben dem bisherigen Text enthalten. Bei strukturierten
manuellen Änderungen die bearbeitete Fassung ausdrücklich über `accept` bestätigen.
Technisch unvollständige Berechnungen bleiben gesperrt. Leere Titel in der
TOP-Liste des Exports liefern 400, damit die Zuordnung der Texte erhalten bleibt.
