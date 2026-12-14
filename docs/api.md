# HTTP-API

Bei laufender Standardinstallation finden Sie alle Endpunkte und Datenformate in der [lokalen API-Dokumentation](http://localhost:8010/docs).

## Häufig verwendete Endpunkte

| Endpoint | Methode | Zweck |
| --- | --- | --- |
| `/health` | GET | Healthcheck |
| `/api/updates/status` | GET | Konfiguration, laufenden Vorgang, Git-Stand und Transkriptionsstatus lesen |
| `/api/updates/check` | POST | Branch prüfen, optional `?automatic=true` für die zeitlich begrenzte automatische Suche |
| `/api/updates/apply` | POST | Angezeigten Commit mit JSON `{"target_sha":"<40-stelliger Hash>"}` bestätigen. Bei fehlendem oder geändertem Ziel liefert die API 409. |
| `/api/pipeline/start` | POST | End-to-End-Verarbeitung starten |
| `/api/pipeline/{pipeline_id}` | GET | Pipeline-Status abrufen |
| `/api/pipeline/{pipeline_id}/cancel` | POST | Pipeline abbrechen |
| `/api/pipeline/{pipeline_id}/result` | GET | fertiges Review-Ergebnis laden |
| `/api/sessions` | POST | Sitzung speichern/anlegen |
| `/api/sessions/{session_id}` | GET/PUT | Sitzung laden/speichern |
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
