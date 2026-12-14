# Phase 1 · Prüfbericht GremienPilot

**Status** · Abgeschlossen

| Angabe | Wert |
| --- | --- |
| Branch | `codex/audit-and-fixes` |
| Ausgangspunkt vor der Vorbereitung | `60a7e7f5aab2e611a98082565837c8621259ce7f` (main) |
| Tatsächlich geprüfter Commit | `b6fa6b2d2a0b7c5448cc501dab4345698051d90e` |
| Prüfdatum und Umgebung | 14.12.2026 · Windows, PowerShell und Git Bash, CPython 3.11.9, Node 24.23.0, npm 11.21.3, Chrome über Playwright CLI 0.1.26 |
| Auftrag | [Phase 1](README.md) · Keine Produktänderung. Alle Pfade und Zeilen beziehen sich auf den geprüften Commit. |

## Kurzfassung

**71 Befunde auf dem geprüften Stand.** [Abdeckung](#abdeckung) · [Prüfprotokoll](#prüfprotokoll) · [Befundverzeichnis](#befundverzeichnis) · [Prüflücken und Übergabe](#prüflücken-und-übergabe)

**Zuerst die beiden reproduzierten Datenverluste absichern.** Nach dem Löschen des Originals verlor die Konfliktkopie den Audiozugriff (GP-001). Die ausdrücklich gestartete PDF-Bereinigung löschte bei positiver Frist auch die Aufnahme (GP-002). Die Frist ist standardmäßig deaktiviert. Alle Löschproben betrafen ausschließlich synthetische Dateien.

Auch bei erfolgreich erzeugtem Dokument kann sich der Inhalt ändern. Ein umbenannter TOP änderte einen Geldbetrag, der Export entfernte ein Minuszeichen und ein leerer Titel verschob einen fremden Text zum nächsten TOP (GP-020, GP-029, GP-030). Zwei parallele Uploads derselben Sitzung wurden beide angenommen und ersetzten eine inzwischen korrigierte Agenda (GP-006). Ein veraltetes PUT stellte einen gelöschten Stand wieder her (GP-004). Nach einem Worker-Neustart blieb bei veränderter Agenda ein älterer TOP-Text mit neuen Quellen verknüpft (GP-035).

**Testergebnis** · Der Browserablauf mit Netzunterbrechung, Korrektur, Wiederöffnen und drei Exporten gelang mit simulierten Modellantworten. Im Backend bestanden 973 Tests, ein Prompt-Vergleich schlug fehl (GP-036). Alle 207 Frontendtests, 13 Updater-Tests, zwei Monitoringtests und die PowerShell-Regressionen bestanden. Der Lock des Research-Projekts weicht von seinen Anforderungen ab (GP-064). Die neun Windows-Skips sind zusätzlich in einer Git-Bash-Ersatzprüfung durchgelaufen. Echte Inferenz, produktive Infrastruktur und Imageveröffentlichung sind nicht belegt.

| Priorität | Fehler | Verbesserungen | Verdacht | Gesamt |
| --- | ---: | ---: | ---: | ---: |
| P0 | 2 | 0 | 0 | 2 |
| P1 | 33 | 3 | 0 | 36 |
| P2 | 21 | 8 | 1 | 30 |
| P3 | 3 | 0 | 0 | 3 |
| **Gesamt** | 59 | 11 | 1 | 71 |

Die Priorität bewertet die mögliche Auswirkung. P0 bedeutet akuten Datenverlust, Offenlegung oder vollständigen Ausfall. P1 betrifft falsche Inhalte, erhebliche Risiken oder Kernabläufe. P2 betrifft eingeschränkte Funktion, Zuverlässigkeit und Wartbarkeit. P3 umfasst begrenzte Bedien- und Dokumentationsmängel. **Fehler** sind durch einen Lauf oder einen direkten Codewiderspruch belegt. **Verbesserungen** betreffen konkret begründete Risiken. Bei **Verdacht** fehlt ein entscheidender Nachweis. Der offene DNS-Verdacht GP-069 ist in den Summen enthalten. Reine Umgebungsgrenzen haben keine Befund-ID.

## Abdeckung

Jeder der 240 Pfade aus `git ls-files -z` zählt genau einmal. Die Querverweise zeigen zusätzlich die Prüfung über Komponentengrenzen. Für jeden Bereich wurden Normalablauf, Abbruch oder Ausfall, Zustand nach Wiederkehr, Datenhaltung, Ressourcen, Protokollierung und Pflegeaufwand betrachtet. Ein statischer Nachweis ist als solcher gekennzeichnet. Die Tests belegen keine fachliche Modellgüte.

| Inventar | Zuordnung und geprüfter Weg | Nachweis |
| --- | --- | --- |
| `app/frontend/` · 65 | Feld 1 · alle 47 unter `src/` einschließlich 16 Tests und Testsetup, sechs öffentliche Bilder, zwölf übrige Dateien. React-Einstieg, Layout, Schritte, Typen, Client, Hooks, Stile, Einstellungen/Updates, Browserzustand, Verlauf, Konflikte, Quellen, Audio, Sprecher, Protokoll und Export. Build, Proxy, Beispielumgebung, Ignore-Regeln und Anleitung auch Felder 5/6. | T02, T07–T09, T14, T17 |
| `app/backend/` · 86 | Feld 2 · `main`, `persistence`, `durable_jobs`, `resume_pipeline`, `updates`. FastAPI-Modelle und Routen, Fehlercodes, Uploads und Abruf, CRUD, Migration, konkurrierende SQLite-Transaktionen, Queue, Abbruch, Neustart und Löschen. Feld 3 · `transcribe`, `transcript_splitter`, `speaker_recognition`, `extract_tops`, `agenda_*`, `assignment_suggestions`. Feld 4 · `llm_*`, `gpu_resources`, `processing_mode`, `gemma_summary`, Prompt, `summarize`, `summary_grounding`, `source_contract`, `protocol_layout`, `export_protocol`. Inklusive aller 48 Tests/Fixtures, drei Drittanbieterdateien, 35 Dateien direkt im Backend einschließlich drei Dockerfiles, Python-/Umgebungsdateien und Lock. | T01, T03, T07–18, T20 |
| `scripts/` · 37 | Felder 5/6 · zehn Dateien direkt unter `scripts` einschließlich Konverter, Einstiegsskripten, Monitor und Validierung, zwei Gateway-Dateien, fünf Updater-Dateien, ein Monitortest. 19 unter `research/` einschließlich fünf Archiveinstiegen, Moderator-Konverter, Ersatz-CLI, separatem Python-Projekt und vier historischen 70B-Manifesten. | T04–06, T15–19 |
| `k8s/` · 15 | Feld 5 · Anleitung, Deployment-Skript, Kustomization, Namespace, Backend mit PVC, Frontend einschließlich Ingress-Beispiel, llama, Secrets einschließlich Platzhalter. Selektoren, Konfiguration, Images, Readiness, DNS und persistente Pfade abgeglichen. | T06, T16–18 |
| Wurzel und übrige Pfade · 12 | Felder 5/6 · `.certs/.gitkeep`, `.env.example`, `.gitattributes`, `.gitignore`, einziger Workflow in `.github/`, beide Compose-Dateien, beide Setups, `tests/setup.Tests.ps1`, `LICENSE`, `README.md`. | T00, T04–06, T16–19 |
| `docs/` · 25 | Alle Felder · drei Auditunterlagen, vier Screenshots und 18 Fachdokumente. Aktueller Maßstab sind Bedienung, API, Installation, Zertifikate, Entwicklung, Konfiguration, Betriebs- und Fachverträge. `heuristic-top-assignment`, frühere Segmentverträge sowie die datierten Qualitäts- und Modusberichte sind historische Vergleichsstände. Die vier Screenshots dienen als Orientierung. | T00–T20, insbesondere T17–T19 |
| Durchgängiger Vergleich | Browser → API → gespeicherter Job → Sitzung → Korrektur → Wiederöffnen → Datei. Zudem dieselben Schnittstellen mit gestörtem Netz, parallelen Clients, Teilantworten und ohne Einladung. | T07–15, T20 |

## Prüfprotokoll

**Geltungsbereich** · Für T00–T20 gilt der obige Quellstand. T00 lief im Checkout, sonst dienten ein frisches `git archive` ohne lokale Konfiguration, temporäre Datenbanken, separate Upload- und Ausgabepfade oder reine Lesezugriffe auf versionierte Dateien. Keine Benutzerdaten, produktiven Modellverzeichnisse, Zertifikate, laufenden Installationen oder echten Zugangsdaten verwendet. Bezeichnungen wie „A“ und „B“ sind synthetisch. Temporäre Prüfprogramme sind keine Projektänderungen. Die Schritte und kleinsten Eingaben stehen hier und bei den Befunden.

| Test-ID | Ort und Befehl oder Ablauf | Ergebnis und Umfang | Grenze oder Ersatz |
| --- | --- | --- | --- |
| T00 | Wurzel · `git status --short --branch`, `git rev-parse HEAD main`, `git diff --stat main`, `git ls-files -z` | Arbeitsbaum anfangs sauber, nur drei vorbereitete Auditdateien gegenüber main, 240 Pfade. | Keine ignorierten lokalen Installationsdateien zur Bewertung benutzt. |
| T01 | `app/backend` · `python -m pytest -ra` gemäß CI mit FastAPI 0.138.2, httpx 0.28.1, Pydantic 2.13.4, pytest 9.0.2, OpenAI 3.16.2, python-docx 1.2.0, ReportLab 5.0.0, pdfplumber 0.11.10, NumPy 2.4.2, markdown-it-py 4.3.0 und Multipart. Fehlende Pakete per `python -m pip install --use-feature=truststore --target .testdeps` im temporären Verzeichnis ergänzt und per `PYTHONPATH` eingebunden. | **973 bestanden, 1 fehlgeschlagen, 9 übersprungen**, 231 s. Einziger Fehler in `tests/test_gemma_summary.py::test_displayed_prompt_matches_inference_prompt`. Erfasst u. a. Fast/Slow, Fehler und Retries, CPU/GPU-Koordination, PDF-Text/Scan, Segmentierung, Jobs, Wiederaufnahme und Updates. | `conftest.py` ersetzt Transkription und begrenzt Modelltransport. Windows-Skips separat unter T05. |
| T02 | `app/frontend` · `npm ci --no-fund --no-audit --prefer-offline`, `npm test` (Script `vitest run`), `npm run typecheck`, `npm run lint`, `npm run build` | 376 Pakete, **207/207** in 16 Testdateien, alle vier Prüfungen Exit 0. Vitest 4.1.12. Erneuter Lauf `npm test` ebenfalls 207/207. Hinweise zu esbuild-Installationsskript und JavaScript-Bündel 537,75 kB, gzip 162,55 kB. | Node 24 lokal, CI 22. Kein gemessener Ladezeitfehler aus der Größenwarnung abgeleitet. |
| T03 | Backend · Testgruppen `test_persistence`, `test_durable_jobs`, `test_resume_pipeline`, `test_summary_jobs`, `test_main`, `test_session_agenda_jobs`, `test_updates` und Quervergleich mit `docs/api.md`, `durable-jobs.md`, `night-processing.md` | Innerhalb T01 grün. Bestätigt u. a. atomare Kontrolle zweier angegebener Revisionen auf bestehender Zeile, Migrations- und Zeitdaten, Prozesssperre, Lease, Wiederverwendung fertiger Schritte, Publikationsmarken, Konfliktkopie und Abbruch. | Kein physischer Stromausfall. Zusätzliche Gegenfälle T10–13. |
| T04 | Wurzel · `python -m unittest discover -s scripts/updater -v`, `python -m pytest scripts/tests`, `powershell -NoProfile -File tests/setup.Tests.ps1` | **13/13**, **2/2**, **PASS**. Temporäre lokale Git-Ursprünge, gemockte Installation, SQLite-Sentinel im Monitoring, per AST extrahierte PS-Funktionen mit Docker-/HTTP-Doubles, Fehlerausgabe, Timeout, Ersteinrichtung und Erhalt eigener Einstellungen. | Kein Docker-Neustart. PS-Test zusätzlich mit temporärem leerem `.git`-Verzeichnis als Bedingung für die Prüfung der Revisionslabels wiederholt, ebenfalls PASS. Git war auch hier ein Double. |
| T05 | Wurzel · Git Bash `bash -n` je für `setup.sh`, `k8s/deploy.sh`, `scripts/llama-entrypoint.sh`, `scripts/ollama-entrypoint.sh`. Neun Fälle aus `test_setup_defaults.py` außerhalb des pytest-Skip-Markers direkt in Temp-Ordnern aufgerufen. | Vier Syntaxprüfungen erfolgreich. **9/9 Ersatzfälle** nach Übersetzung der Testpfade ins Git-Bash-Format und LF für den generierten Serverstub. Konfiguration, Portvorrang, richtige/falsche Prüfsumme, drei Startfälle, Ollama-Modell vorhanden/fehlend. | Kein Linux-CI-Lauf. Die neun Skips in T01 bleiben ausgewiesen. |
| T06 | Wurzel · `docker compose --env-file case.env -f docker-compose.yml` optional mit `-f docker-compose.gpu.yml`, jeweils `config --format json`. Testprojekt und synthetische Tokens, Cache fehlt/leer/`/custom`. `kubectl kustomize k8s` und YAML-Parse. | Compose 5.5.1, **6/6** gültig mit backend, web, frontend, updater, llama. CPU bzw. CUDA und GPU-Reservierung, Ports, Volumes und tatsächlich aufgelöste Werte kontrolliert. kubectl 1.36.1/Kustomize 5.8.1 rendert zehn Ressourcen inklusive drei Services, zwei Deployments, StatefulSet, PVC und SealedSecret. | Keine lokale Override-Datei, kein Clusterzugriff, kein `up`, Build, Deployment oder Herunterladen von Modellen. |
| T07 | Lokale Integration · Uvicorn 0.56.0 auf Loopback, echte FastAPI-Lifespan, Worker und SQLite, Vite-Build unter derselben Origin mit SPA-Routen. Chrome, 360 × 760. Vier Sekunden stummes Mono-WAV 16 kHz, Sprecher A/B bei 0–2 und 2–4 s, Antrag und kein Beschluss. Einseitiges PDF mit Textschicht aus `pdf_fixtures.pdf_bytes`, feste Antwort „1 Rat“. Slow, während blockierter Transkription Playwright `network-state-set offline`, Worker freigeben, danach `online`. | Genau ein POST zum Start vor dem nächsten Test. Polling erholt sich, beide Zeilen sichtbar, Zuordnungen `[0,0]`, PDF-Quelle vorhanden, Audio 206, Sprung zu 2 von 4 s. Zwei PDF-Entwürfe, zwei PDF-Prüfantworten, Prosa und zwei Slow-Prüfantworten. | Echte Uploads, Rendering und Persistenz. `FakeTranscriptionResult`, `AgendaModel`, feste PDF-/Gemma-Antworten anstelle von Inferenz. Die PDF-Antwort ist absichtlich klein und bildet nicht alle Fixture-Zeilen ab. |
| T08 | T07 fortsetzen · Protokoll bearbeiten, „Audit Korrektur 47. Kein Beschluss.“ speichern, Reload, Verlauf → Öffnen → Protokoll, Hinweise akzeptieren, alle drei Dateien im Browser herunterladen. SQL `SELECT * FROM summaries WHERE session_id=?`, GET Sitzung und API-Exporte mit Transkript vergleichen. | Korrektur in UI, SQL, API und allen drei Downloads. DOCX 37.165 B, PDF 2.477 B, TXT 744 B. Inhalte per python-docx, pdfplumber und UTF-8 gelesen. Zusätzliche API-Exporte enthalten zweiten Beitrag und veralteten Prüfstand. Breite in Start, Prüfung und Protokoll bei 360 px sowie Prüfung bei 1280 px ohne horizontalen Seitenüberlauf. | Keine pixelgenaue Druck- oder Screenreaderabnahme. Tab/Escape und Doppelklick ergaben eigenständige Fehler. |
| T09 | Derselbe Dienst · `POST /api/pipeline/start`, WAV ohne PDF, `processing_mode=fast`, `skip_agenda_detection=true`, Polling, GET, SQL und Export mit „Gesamtes Gespräch“. Danach im Browser wiederöffnen, zwei TOPs anlegen und je eine Zeile zuordnen. | Pipeline abgeschlossen, Revision 3 beim Abgleich, zwei Beiträge, `[null,null]`, gespeicherter Modus Fast. TXT, DOCX und PDF enthalten Fast-Hinweis und zweiten Beitrag. Nach Wechsel zu zwei TOPs scheitert der selektive Start. | Start über HTTP, Weiterbearbeitung in Chrome. Weitere Kombinationen mit PDF und Moduswechsel durch T01/T02. |
| T10 | Laufenden Job an der Transkription anhalten, Sitzung nach Start neu laden. Moduswechsel, Titelkorrektur, veraltete Revision, Freigabe und `POST …/draft-session`. Original löschen und Kopie wieder laden. Separat laufende Pipeline abbrechen. | Moduswechsel 409, aktuelle Änderung 200, veraltete 409, manueller Titel bleibt, Konfliktkopie 200. Audio der Kopie wechselt von 200 zu 404. Abbruch 200 und Endzustand `cancelled`. | Kontrollierter Haltepunkt im Double. T11 trennt das frühere Upload-Zeitfenster. |
| T11 | FastAPI TestClient und zwei asynchrone ASGI-Requests · erste Upload-Schreiboperation vor Aufruf des Originals an einer Barriere anhalten. Parallel schreiben und starten. Zusätzlich fehlende Revision, Löschen mit altem PUT, nachträglich verknüpfter Einzeljob, Größenlimit und 4-Byte-Range. | Zwei Starts 200 und zwei eingereihte Jobs. Korrektur überschrieben. Gelöschter Stand wiederherstellbar, nachträglich gebundener Job noch lesbar. Negativfälle unten mit exakten Eingaben. | Synthetische Daten, kein Lasttest mit 2 GiB. |
| T12 | TestClient und SQLite · `setup_speaker_session`, zwei gleiche Vektoren, Profil anlegen, ablehnen, erneut abgleichen, altes PUT, falsche Observation, Marker in Health. Zwei verschiedene Dateien mit je vier Byte als WAV und PDF in `durable.submit`, Job abgeschlossen, Frist 1 Tag, Uhr +180.000 s, Dry-Run und Apply. | Vorschläge und Revisionen sowie verwaistes Profil reproduziert. Nur Testdateien im Wegwerfverzeichnis. Dry-Run listet zwei und belässt beide, Apply entfernt beide. | Keine realen Stimmen. Die beiden Dateien testen die Dateizuordnung unabhängig vom Decoder. |
| T13 | Temporäre DB · wartende Transkription und fehlschlagendes `load_models`, Modellrevision zwischen Einreihen und Workerstart ändern. Altes Schema mit Zusatzspalte `telemetry_json` vor `resume` und `resume_sources` mit unbekanntem Job. `llm_diagnostics` mit 320 ms Verzögerung in demselben Eventloop. | Health 503 und Job fehlgeschlagen. Zweiter Fall Job `failed`, TOP `queued`. Beide Trockenläufe verändern Schema. Parallele Health-Anfrage kommt erst nach rund 310 ms durch. | Echter lokaler Manager. Zusätzlich Versuch 2 mit gerenderten LLM-Werten und festem Runner, leerer Digest scheitert vor Runner, Testrevision erfolgreich. Modellhalter/Verzögerung simuliert. |
| T14 | Client- und Vertragsprüfung · `node --input-type=module` mit `mergeSummarySession` und drei Revisionen. UI-Effekte, Routen, Debounce, API-Calls, Vorschläge und Quellen mit `App` und Komponenten gegen Backendpfade verfolgt. Browser siehe T07–09. | Merge verliert fremden Namen. Positive Kontrollen für Wiederanlauf nach Netzfehler, Suche/Status, Undo, Fokusführung der Einstellungen, Abgrenzung von Texteingaben. | Weitere Mehrtab- und Wechselpfade statisch, soweit beim Befund kein Lauf genannt ist. |
| T15 | Backend · `test_agenda_end_sources.workflow`, `SummaryModel`, gemocktes OpenAI-Streaming, `test_graded_publication` als Vorlage, `save_pipeline_session`, Umbenennung und direkte Export-POSTs. | Abruflimit, Konsolidierungsfehler, alte strukturierte Sitzung, Übernahme, Metadaten, Vorzeichen und leere Titel nachgestellt. `render_text` für Streichung in Absatz und Tabelle. Außerdem gespeicherten Teilfortschritt gegen geänderte Quellen gehalten. | Kein echter Provider. Korrekte fachliche Zuordnung ist aus Schemaerfolg allein nicht ableitbar. |
| T16 | Setup, Updates und Betrieb · Skriptpfade mit T04–06 vergleichen. `prepare_gemma4.download` mit defekten Teilen und blockiertem Netz, `worker.running_revision` mit leeren Labels, `monitor_pipeline.main` mit Testuhr, Fake-Snapshot und gemockten Befehlen. | Zwei Prüfsummenfehler ohne erneuten Abruf, HEAD als laufende Revision, drei Messungen trotz Endstatus. Journal, Fast-Forward, Schutz laufender Jobs, Wartungsseite und Rückfallpfad verfolgt. | Kein echter Imagewechsel, Rollback oder Ausfall einer Installation. |
| T17 | Wurzel · `ast.parse` aller 94 Python-Dateien (Backend-Grammatik 3.10, sonst 3.11), YAML-, XML-, TOML-, Paket- und Assetprüfung. `uv lock --check --offline --project app/backend --no-python-downloads`, analog Research, dort nach Cache-Fehler nochmals `--system-certs` online. | Syntax erfolgreich. Die direkten Anforderungen im Frontend stimmen mit dem npm-Lock überein. uv 0.13.15 löst Backend-Lock mit 163 Paketen auf. Research-Lock nachweislich abweichend. Sieben Rasterbilder per Pillow verifiziert, drei SVGs als XML lesbar, lokale Referenzen gegengeprüft. MIT-Hinweise bytegleich, Qwen-Lizenz und Gemma-Verweise vorhanden. | Nachweis für Dateien und Verpackung, keine rechtliche Bewertung der Weitergabe. |
| T18 | Workflow und Betriebsverträge statisch · Trigger, `needs`, Login/Push, Tags, Docker-Kontexte, COPY und Ignore-Regeln, Release-Secrets, Versionsbindung, K8s-Ersetzungen, Hostnamen. `model_fingerprint`, `version_snapshot` und Konfiguration mit synthetischen Werten. | PR ohne Push/Vorabladen, Push/Dispatch mit Veröffentlichung. Frontend und CPU amd64/arm64, GPU Runner-Plattform. Nur main-Push schreibt Manifeste nach Frontend und GPU. Testprompt in `public_snapshot` und echtem INFO-Log bei simuliertem Stream nachgewiesen. Modelloverride erbt Digest, Schalter für Einbettungen ändert Versionssnapshot nicht. | Keine Registry, kein GitHub-Runner und keine Ausführung der Online-Sicherheitsaudits. |
| T19 | Research-CLI mit temporärem UTF-8-JSON, echter `PdfAgendaExtractionResult`-Klasse und zwei `AssignmentSegment`-Objekten über derselben Zeile. Modellfunktionen gemockt. Archivweiterleitungen, Offline-Auswertung, Prüfskripte und Schutzbedingungen statisch verglichen. | PDF-Adapter wirft TypeError. Bei vollständiger Testagenda A/B resultieren `[None]` und leere Zusammenfassungen. Historisches 70B-Experiment getrennt vom Standardpfad. | Keine Ausführung an echten Sitzungen oder experimentellen Gewichten. |
| T20 | Zwei lokale Python-Prozesse nacheinander an derselben Wegwerf-DB, FastAPI mit echtem Manager. Wie in `app/backend/tests/test_durable_jobs.py:503–542` Transkription, Agenda und Zusammenfassung ersetzen. Drei Zeilen „Text1“ bis „Text3“, Sprecher 1 bis 3. Antworttext enthält jeweils die übergebene Quelle. Zuerst Teilagenda A/B mit [0,1,null]. Nach dem ersten gespeicherten summary_progress `WorkerStopped` auslösen. Neuer Prozess mit identischer Konfiguration, vollständige Agenda [0,1,0]. | Versuch 1 reihte sich nach A wieder ein. Versuch 2 verwendete das Transkript erneut und rechnete nur B. A enthielt weiterhin nur Text1, sein gespeicherter Quellenstand aber zusätzlich Text3. Widerspruch in GP-035. | Reale DB, Queue, Checkpoints, Veröffentlichung und Prozesswechsel. Der Stopp und die beiden unterschiedlichen Agenda-Antworten sind kontrolliert simuliert. |

### Kontrollierte Gegenfälle

Die folgenden positiven Kontrollen gehören zu den genannten Testläufen und werden nicht erneut gezählt. Sie grenzen die Befunde gegenüber bereits funktionierenden Schutzmaßnahmen ab.

| Bereich | Geprüfte Verzweigungen und Ergebnis |
| --- | --- |
| Bedienung und Zustand · T02, T07–10, T14 | Im Browser führten Upload, Verarbeitung, Transkript, Protokoll und Verlauf zum gespeicherten Stand zurück. Lade- und Fehleranzeigen, Einstellungen, lokale Präferenzen, Schnellwahl, manuelle Zuordnung, Prüfhinweise, Abbruch, Profilverwaltung und Updateanzeige sind auch durch die Komponenten- und Clienttests abgedeckt. Bei geänderten Quellen verhindert die Oberfläche ausdrücklich den sofortigen Export. |
| Daten und Wiederanlauf · T01, T03, T10–13, T20 | `test_persistence` deckt ältere Schemata, idempotente Migration, stabile TOP-IDs, verknüpfte Jobs und Löschsperren ab. `test_durable_jobs` enthält auch Prozessabsturz, Lease-Verlust, beschädigte Checkpoints, Storage-Fehler, Abbruch vor Veröffentlichung und Wiederanlauf ohne doppelte fertige TOPs. Der Test für geteilte Pfade mit verschiedenen Jobs schützt nicht vor GP-001 mit derselben Job-ID. |
| Audio, Personen und Einladung · T01, T02, T07, T12 | Zeitaufteilung, manuelle Schätzung und Sprungkontrollen wurden mit kleinen Beispielen geprüft. `test_speaker_recognition` und `test_speaker_api` prüfen Qualitätsfilter, Ersatzmodell, mehrere Referenzen, Grenzwerte, Bestätigen, Zurücknehmen, Archivieren und Nachholen. `test_extract_tops` und `test_pdf_contract` prüfen echte Seitendarstellung, kaputte Textschichten, Scans, ungültige Antworten, Seitenwechsel, Quellenbereich und offene Prüfungen. Fehlende oder veränderte PDF-Quellen werden vor einer neuen Auswertung abgewiesen. |
| Agenda, Modi und Modellgrenzen · T01, T09, T15 | `test_agenda_order` deckt übersprungene TOPs, neu beginnende nichtöffentliche Nummern, Rücksprünge und Blockgrenzen einschließlich 1.774 synthetischer Zeilen ab. `test_processing_modes` prüft Fast-PDF gegenüber Slow, Altbestände, aktive Modussperren und selektive Neuberechnung. `test_gemma_styles` bindet Vorgaben an die Einreichung. `test_llm_transport` prüft native und kompatible Antworten, UTF-8-, Bild- und Schemabudget, Modellwechsel, abgebrochene Streams und Timeouts einschließlich lokaler HTTP-Tests. `test_gpu_resources` simuliert Freigabe und ausbleibende Entladung. |
| Ergebnis und Betrieb · T01, T04–06, T15–19 | Die Exporttests unterscheiden Absätze, Überschriften, Tabellen und getrennte Prüfhinweise in drei Formaten. Die Offline-Bewertung verwirft modellgenerierte Referenzen und überholte menschliche Urteile. Updateprüfungen decken Herkunft und Header, parallele Anfragen, fehlenden Worker, aktive Uploads, Wartungszustand und Rückfall ab. Gateway und Webproxy leiten API-Anfragen weiter. Die Wartungsseite nutzt 503 und unterdrückt Caching. Die Versionsprüfung im Worker kontrolliert Fast-Forward und Ziel erneut. |

## Befundverzeichnis

Die Feldnummern entsprechen dem [Prüfauftrag](README.md). Die letzte Spalte nennt verwandte Ursachen und gemeinsam zu testende Folgen. Die IDs sind dauerhaft und unabhängig von der Priorität. Ein Strich bedeutet, dass keine enge Abhängigkeit festgestellt wurde.

| ID | Priorität | Art | Feld und Kurzbefund | Zusammen prüfen |
| --- | --- | --- | --- | --- |
| GP-001 | P0 | Fehler | 2 · Löschen des Originals entzieht der Konfliktkopie ihr Audio | GP-002, GP-003 |
| GP-002 | P0 | Fehler | 2/3 · PDF-Bereinigung löscht auch Aufnahmen | GP-001, GP-008 |
| GP-003 | P1 | Fehler | 2 · Spät zugeordnete Transkription bleibt nach Löschen abrufbar | GP-001, GP-004 |
| GP-004 | P1 | Fehler | 1/2 · Veraltetes Speichern stellt gelöschte Sitzungen wieder her | GP-003, GP-005 |
| GP-005 | P1 | Fehler | 2 · Ohne Revision überschreibt ein Client einen neueren Stand | GP-004, GP-006 |
| GP-006 | P1 | Fehler | 1/2 · Pipeline-Start reserviert die Sitzung zu spät | GP-005, GP-007 |
| GP-007 | P2 | Fehler | 2 · Abgewiesener Zweitupload hinterlässt vertrauliche Dateien | GP-006 |
| GP-008 | P2 | Fehler | 2/3 · Audioabruf meldet falsche Bytebereiche | GP-009 |
| GP-009 | P2 | Verbesserung | 2/3 · Große Aufnahmen werden mehrfach vollständig in RAM gelesen | GP-002, GP-008 |
| GP-010 | P1 | Fehler | 2 · Fehlender Modellhalter verbraucht wartende Transkriptionen | GP-011 |
| GP-011 | P1 | Fehler | 2/4 · Früher Jobfehler lässt einen TOP dauerhaft in der Warteschlange | GP-010, GP-012 |
| GP-012 | P2 | Fehler | 2/5 · Trockenlauf migriert die Ausgangsdatenbank vor dem Backup | GP-002 |
| GP-013 | P1 | Fehler | 1 · Lokales Speichern während einer Regeneration geht beim Wechsel verloren | GP-014 |
| GP-014 | P1 | Fehler | 1 · Jobabgleich übernimmt eine neue Revision ohne alle fremden Änderungen | GP-005, GP-013 |
| GP-015 | P1 | Fehler | 1/2 · Navigation bricht dauerhafte Agenda- und PDF-Jobs ab | GP-013 |
| GP-016 | P1 | Fehler | 1/3 · Doppelklick zum Abhören ändert die Zuordnung | GP-017 |
| GP-017 | P1 | Fehler | 1/3 · Neue TOPs nach „Ohne TOPs“ bleiben im Gesamtmodus | GP-016, GP-018 |
| GP-018 | P1 | Fehler | 1/3/4 · Gemeinsame Beratung erscheint unmittelbar veraltet | GP-017, GP-019, GP-057 |
| GP-019 | P1 | Fehler | 1/4 · Quellenpositionen zeigen nach einer früheren Zeilenteilung auf fremden Text | GP-018 |
| GP-020 | P1 | Fehler | 1/4 · Umbenennen verändert Zahlen und Zitate im Protokoll | GP-019, GP-024 |
| GP-021 | P1 | Fehler | 1/3 · PDF-Metadaten verdrängen manuelle Korrekturen | GP-022 |
| GP-022 | P1 | Fehler | 1/3 · Beim Austausch der Einladung können alte TOPs übernommen werden | GP-021 |
| GP-023 | P2 | Fehler | 3 · Erschöpftes Quellenbudget erzeugt weitere Modellanfragen | – |
| GP-024 | P1 | Fehler | 1/3 · Unbestätigter Sprechervorschlag gelangt in den Entwurf | GP-020, GP-025 |
| GP-025 | P1 | Fehler | 2/3 · Ein manuell verknüpfter Sprecher aktiviert Vorschläge für andere | GP-024, GP-026 |
| GP-026 | P2 | Fehler | 2/3 · Abgelehnter Vorschlag erscheint unverändert erneut | GP-025 |
| GP-027 | P1 | Fehler | 2/3 · Profilzuordnung umgeht die Sitzungsrevision | GP-005, GP-014 |
| GP-028 | P2 | Fehler | 2/3 · Fehlgeschlagene Zuordnung erzeugt ein globales Profil | GP-027 |
| GP-029 | P1 | Fehler | 4 · Export entfernt das Vorzeichen negativer Beträge | GP-030 |
| GP-030 | P1 | Fehler | 4 · Leerer TOP verschiebt Ergebnisse zu anderen Titeln | GP-018 |
| GP-031 | P2 | Fehler | 4 · TXT verliert die Bedeutung durchgestrichener Passagen | GP-029 |
| GP-032 | P1 | Fehler | 4 · Bestätigte manuelle Korrektur bleibt bei strukturiertem Protokoll gesperrt | GP-011 |
| GP-033 | P1 | Fehler | 4 · Entwurf nach Konsolidierungsfehler enthält nur den letzten Textblock | GP-034 |
| GP-034 | P2 | Verbesserung | 1/4 · Fehlgeschlagene Neuberechnung verdrängt die vorherige Fassung | GP-013, GP-033 |
| GP-035 | P1 | Fehler | 2/4 · Wiederanlauf übernimmt alten TOP-Text trotz neuer Quellen | GP-011, GP-018 |
| GP-036 | P2 | Fehler | 1/4 · Angezeigter Gemma-Prompt weicht vom verwendeten Text ab | GP-037 |
| GP-037 | P2 | Verbesserung | 1/4 · Stilwahl berücksichtigt die Fähigkeiten des Servers nicht | GP-036 |
| GP-038 | P1 | Fehler | 2/4 · Eigene Stilanweisung gelangt ins reguläre Log | GP-039 |
| GP-039 | P1 | Fehler | 2/5 · Health-Probe enthält Profilnamen und führt Einzelabfragen aus | GP-038, GP-043 |
| GP-040 | P2 | Fehler | 2/4 · Modellprüfung blockiert den API-Eventloop | GP-009 |
| GP-041 | P2 | Fehler | 1 · Tastaturfokus bleibt außerhalb des Regenerierungsdialogs | GP-013 |
| GP-042 | P3 | Fehler | 1 · Vorgeschlagenes Sitzungsdatum ist UTC und bleibt nach Tageswechsel stehen | GP-021 |
| GP-043 | P1 | Verbesserung | 5 · Standardports sind nicht auf den lokalen Rechner begrenzt | GP-039, GP-058 |
| GP-044 | P1 | Fehler | 4/5 · Explizit deaktivierter Dateicache bleibt aktiv | GP-045 |
| GP-045 | P1 | Fehler | 5 · Anleitungen verweisen für Sicherung und Cleanup auf den falschen Speicherort | GP-002, GP-044 |
| GP-046 | P1 | Fehler | 4/5 · Kubernetes kann Modelljobs ohne feste Revision nicht wiederaufnehmen | GP-011, GP-047 |
| GP-047 | P1 | Fehler | 4/5 · Abweichende Modelle erben die Standardrevision | GP-046, GP-048 |
| GP-048 | P2 | Verbesserung | 2/3/4 · Versionsvergleich deckt nicht alle Eingabeschritte ab | GP-035, GP-047 |
| GP-049 | P1 | Fehler | 5 · Manifest allein gilt beim Setup als vollständiger Modellsatz | GP-050 |
| GP-050 | P2 | Fehler | 5 · Defekte Downloadteile verhindern jeden weiteren Versuch | GP-049 |
| GP-051 | P2 | Fehler | 5 · Lokales Vorladen übergibt das benötigte Build-Secret nicht | GP-049, GP-067 |
| GP-052 | P1 | Fehler | 5 · Bash wählt Modell-Volumes anhand des Verzeichnisnamens | GP-045 |
| GP-053 | P2 | Fehler | 5 · Setup kann bei fehlender Oberfläche oder Docker-Fehler Erfolg melden | GP-049, GP-058 |
| GP-054 | P1 | Verbesserung | 5 · Rollback sichert Images, aber nicht die zugehörigen Startdateien | GP-049, GP-055 |
| GP-055 | P2 | Fehler | 5 · Updater meldet unbekannte laufende Version als aktuell | GP-054 |
| GP-056 | P2 | Verbesserung | 1/5 · Update-Freigabe ist nicht an die angezeigte Version gebunden | GP-055 |
| GP-057 | P2 | Fehler | 3/6 · Research-Auswertung verliert gemeinsam beratene Beiträge | GP-018, GP-063 |
| GP-058 | P2 | Fehler | 5 · Cluster-Skript meldet Bereitschaft ohne Modellserver | GP-046, GP-059 |
| GP-059 | P2 | Fehler | 5/6 · Kubernetes-Basis und Installationsanleitung wählen unterschiedliche Ressourcen | GP-058, GP-060, GP-069 |
| GP-060 | P1 | Fehler | 6 · Manifestaktualisierung übernimmt Großbuchstaben in Imagepfade | GP-059 |
| GP-061 | P1 | Verbesserung | 6 · Geprüfte Abhängigkeiten sind nicht fest an die Images gebunden | GP-064 |
| GP-062 | P2 | Fehler | 5 · Monitoring wartet bei bereits beendetem Auftrag weiter | GP-070 |
| GP-063 | P2 | Fehler | 6 · Dokumentierter Research-Aufruf mit PDF bricht nach Extraktion ab | GP-057 |
| GP-064 | P3 | Fehler | 6 · Research-Lock passt nicht mehr zum Nebenprojekt | GP-061 |
| GP-065 | P2 | Fehler | 5/6 · Validierungsprogramme lehnen die lokale Compose-Vorgabe ab | GP-046, GP-047 |
| GP-066 | P3 | Fehler | 3/4 · Fachanleitungen vermischen alte und aktuelle Ergebnisverträge | GP-018, GP-036, GP-037 |
| GP-067 | P2 | Verbesserung | 5/6 · Doppelte Setup-Auswahl verdeckt unwirksame Optionen | GP-051 |
| GP-068 | P2 | Verbesserung | 2/3 · Lokale Stimmvektoren entstehen auch ohne dauerhaftes Merken | GP-025, GP-048 |
| GP-069 | P2 | Verdacht | 5 · Cluster-DNS für Frontend und Backend könnte auseinanderlaufen | GP-058, GP-059 |
| GP-070 | P2 | Verbesserung | 5 · Monitor misst den falschen Provider und fremde Container | GP-062 |
| GP-071 | P2 | Fehler | 2/5 · Proxy-Limit widerspricht dem kombinierten Upload | GP-007, GP-009 |

## Einzelbefunde

Alle Fundstellen beziehen sich auf den geprüften Commit. `B/` steht für `app/backend/`, `F/` für `app/frontend/src/`. Die Prüfschritte sind zugleich Vorschläge für Regressionstests. Abnahmekriterien beschreiben noch ausstehende Arbeiten.

## Datenhaltung, Upload und Jobsteuerung

### GP-001 · Löschen des Originals entzieht der Konfliktkopie ihr Audio

- **P0 · Fehler · T10** — `B/main.py:3761–3788` open_retained_pipeline_result, 3944–3966 delete_session_endpoint · `B/persistence.py:1534–1544` save_session, 1934–1946 und 1985–2066 delete_session
- **Nachweis und Auswirkung** — Parallel korrigierte Sitzung als getrenntes Ergebnis öffnen. Die Kopie übernimmt die Job-ID, der Job bleibt dem Original zugeordnet. Beim Löschen des Originals fiel Audio von 200 auf 404, die Kopie hatte noch beide Textzeilen und keine Audio-URL. Die Pfadsuche berücksichtigt die Referenz der Kopie nicht. Dieselbe Bindung ist bei Forks und PDF-Quellen zu prüfen.
- **Abnahme und Regression** — Kopien müssen eigenständig weiter nutzbar sein. Besitz und Referenzen transaktional auflösen. Regression mit einer Konfliktkopie und einem Resume-Fork jeweils in beiden Löschreihenfolgen, auch nach Neustart. Job, Audio und verknüpfte PDF-Quelle bleiben bis zur letzten Referenz erreichbar und werden danach entfernt.

### GP-002 · PDF-Bereinigung löscht auch Aufnahmen

- **P0 · Fehler · T12** — `B/main.py:5148–5159` submit_legacy_job, 5366–5379 model_job_document · `B/durable_jobs.py:514–549` cleanup_documents und document, 564–569 CLI
- **Nachweis und Auswirkung** — Die ausdrücklich für PDF beschriebene Wartung behandelt jeden Eintrag in documents gleich. Mit positiver Frist und abgeschlossenem Job wurden WAV und PDF zur Löschung angeboten und entfernt. Selbst die Dokumentroute lieferte WAV-Bytes als application/pdf. Standardfrist 0 verhindert den Lauf, schützt aber nicht bei bewusst aktivierter PDF-Bereinigung.
- **Abnahme und Regression** — Dokumenttypen einschließlich Altbestand unterscheiden und unbekannte Dateien konservativ behandeln. Test mit altem, aktivem und geteiltem Job. Nur freigegebene PDF-Dateien erscheinen im Dry-Run und verschwinden bei Apply. Audio bleibt abspielbar und ist über die PDF-Route nicht abrufbar.

### GP-003 · Spät zugeordnete Transkription bleibt nach Löschen abrufbar

- **P1 · Fehler · T11** — `B/persistence.py:1534–1544` save_session, 1994–2004 und 2056–2066 delete_session · `B/main.py:375–389` get_job_from_cache_or_db, 3959–3966, 4681–4690
- **Nachweis und Auswirkung** — Einzeltranskription über POST /api/transcribe ohne Sitzungs-ID abschließen, über job_id einer Sitzung zuweisen und diese löschen. DELETE 200, danach Job mit Text und Audio beide 200. Die späte Zuordnung erreicht weder den alten Cacheeintrag noch die ursprüngliche Nutzlast der Queue. Deren Dokumentreferenz schützt die Datei.
- **Abnahme und Regression** — Nach letzter Referenz müssen gespeicherter Job, Cache und Upload verschwinden. Über Job-ID abgleichen. Im API-Test vor und nach Prozessneustart jeweils Job und Audio 404, keine verbliebene Durable-Zeile. Gegenprobe mit zweiter Sitzung wie GP-001.

### GP-004 · Veraltetes Speichern stellt gelöschte Sitzungen wieder her

- **P1 · Fehler · T11, T14** — `F/components/SessionHistory.tsx:106–125` Löschen · `F/App.tsx:754–775`, 795–857, 1120–1141 Wiederherstellung · `B/main.py:3907–3931` save_existing_session · `B/persistence.py:1479–1514` save_session
- **Nachweis und Auswirkung** — GET, DELETE, GET 404, PUT mit alter positiver Revision ergibt 200 und ursprünglichen Text. Bei fehlender Zeile entfällt die Revisionsprüfung vor INSERT. Auch lokale Entwürfe können nach 404 wieder ins Autosave gelangen. Das unterläuft dauerhaftes Löschen im gemeinsamen Verlauf.
- **Abnahme und Regression** — Bei gelöschtem Stand veraltetes PUT mit 404/409 ablehnen. Nach Löschung nur zugehörige lokale Schlüssel entfernen, 404 von Netzausfall unterscheiden. Zwei Tabs und Browser-Neustart testen. Der Verlauf bleibt leer, explizite Neuanlage und Rettung als neue Kopie bleiben möglich.

### GP-005 · Ohne Revision überschreibt ein Client einen neueren Stand

- **P1 · Fehler · T11** — `B/main.py:669–689` SessionSaveRequest, 3833–3856 save_session_or_conflict, 3869–3931 · `B/persistence.py:1484–1514` save_session
- **Nachweis und Auswirkung** — Nach Umbenennung PUT nur mit current_step=2 ohne revision. HTTP 200, zuvor gefüllte Zusammenfassung leer. Optionale Revision und leere Standardfelder umgehen den in docs/bedienung.md:57–60 beschriebenen Schutz. Das betrifft direkte und ältere Clients.
- **Abnahme und Regression** — Bestandsänderung an eine belegte Version binden, Kompatibilität für Neuanlage ausdrücklich regeln. Tests für POST mit bekannter ID und PUT ohne, mit alter und mit aktueller Revision. Kein unbemerkter Verlust bei fehlendem Versionsbezug, aktueller Vollstand bleibt speicherbar.

### GP-006 · Pipeline-Start reserviert die Sitzung zu spät

- **P1 · Fehler · T11** — `F/App.tsx:1169–1204` Start · `B/main.py:3552–3553`, 3623–3634, 3658–3692 start_pipeline und 2752–2783 save_pipeline_session
- **Nachweis und Auswirkung** — Zwei Starts derselben Sitzung vor save_upload_with_size_limit anhalten. Nach erfolgreicher Zwischenkorrektur der Tagesordnung beide freigeben. Beide antworteten 200, zwei Queue-Einträge entstanden und „Alt“ ersetzte die Korrektur. Vorprüfung vor dem Warten und erneutes Laden der aktuellen Revision nach Upload sind getrennt.
- **Abnahme und Regression** — Startrevision aus der Vorbereitung übertragen und vor Verknüpfung atomar gegen aktive Arbeit und aktuellen Stand prüfen. Parallele identische Starts ergeben höchstens einen Job. Bei inzwischen korrigiertem Stand 409, kein Überschreiben und keine verwaisten Jobs oder Dateien.

### GP-007 · Abgewiesener Zweitupload hinterlässt vertrauliche Dateien

- **P2 · Fehler · T11** — `B/main.py:304–336` save_upload_with_size_limit und 3623–3637 start_pipeline
- **Nachweis und Auswirkung** — Limit vier Byte, WAV vier Byte und PDF fünf Byte. Antwort 413, WAV blieb ohne Job liegen. Der Helfer räumt nur sein eigenes Ziel auf. Auch der spätere Vergleich mit dem PDF-Quellhash kann nach beiden Schreibvorgängen abbrechen.
- **Abnahme und Regression** — Mehrteiligen Start bis zur erfolgreichen Bindung rückabwickeln. Nach 413, Hashkonflikt 409 und simulierter Schreibunterbrechung müssen Verzeichnis und DB dem Ausgangszustand entsprechen. Bereits verknüpfte Quellen behalten.

### GP-008 · Audioabruf meldet falsche Bytebereiche

- **P2 · Fehler · T11** — `B/main.py:4703–4767` stream_audio
- **Nachweis und Auswirkung** — Range bytes=1-99 auf vier Bytes lieferte 206 mit Content-Range bytes 1-99/4 und Länge 99, aber drei Nutzbytes. Das Ende wird nicht begrenzt, invertierte Intervalle werden nicht geprüft. Player können bei der Wiedergabe abbrechen.
- **Abnahme und Regression** — Ende begrenzen und unbrauchbare Bereiche konsistent behandeln. Vertragstest für 1-99 ergibt 1-3/4 und Länge 3, für Start hinter EOF 416, zusätzlich rückwärts, offenes Ende, Suffix und normale Sprünge prüfen.

### GP-009 · Große Aufnahmen werden mehrfach vollständig in RAM gelesen

- **P2 · Verbesserung · T11, T12** — `B/main.py:4739–4766` stream_audio, 5203–5208 run_durable_job · `B/durable_jobs.py:536–549` cleanup_documents und document · `B/extract_tops.py:560`, 578, 679 PDF-Hashes, `B/main.py:192` Uploadlimit
- **Nachweis und Auswirkung** — Statisch. Ohne Range und bei bytes=0- liest der asynchrone Handler die gesamte Aufnahme synchron. Hashbildung für Einreihung, Ausführung, PDF-Prüfung und Wartung nutzt ebenfalls read_bytes. Bereits ein zulässiger Upload kann rund 2 GiB pro Vollkopie beanspruchen. Keine Lastmessung am Grenzwert.
- **Abnahme und Regression** — In Blöcken hashen und übertragen, blockierende Arbeit aus dem Eventloop nehmen. Regression mit instrumentiertem Dateizugriff und zwei parallelen Abrufen. Kein unbeschränktes Lesen, identischer Hash und Inhalt, Statusabfragen während des Transfers möglich.

### GP-010 · Fehlender Modellhalter verbraucht wartende Transkriptionen

- **P1 · Fehler · T13** — `B/main.py:133–151` lifespan, 3451–3467 health_check, 5225–5227 und 5256 run_durable_job · `B/transcribe.py:342–343`, 428–429 · `B/durable_jobs.py:491–496` Manager.execute
- **Nachweis und Auswirkung** — Mit wartendem WAV load_models scheitern lassen. Health 503, Worker startet trotzdem. Ein Double, das bei fehlendem Modell wie der reale Attributzugriff scheitert, führte zu failed in beiden Jobtabellen. Neue Uploads werden dagegen gesperrt.
- **Abnahme und Regression** — Fehlende Voraussetzungen müssen bestehende Aufträge erhalten. Transkriptionsarbeit bis zur Bereitschaft zurückstellen. Test mit fehlgeschlagenem und danach gesundem Neustart ergibt genau eine erfolgreiche Verarbeitung. Fertige Transkript-Checkpoints bleiben nutzbar.

### GP-011 · Früher Jobfehler lässt einen TOP dauerhaft in der Warteschlange

- **P1 · Fehler · T13** — `B/main.py:4052–4061` create_summary_job, 5192–5198 mirror_durable_job · `B/durable_jobs.py:463–480` Manager.execute · `F/App.tsx:405–422` effectiveSummaryStates
- **Nachweis und Auswirkung** — Selektiven Job vor Workerstart einreihen, Modellrevision wechseln, Worker starten. Job failed, TOP weiterhin queued. Die Bereinigung erfolgt nur bei cancelled. Das blockiert die Freigabe trotz vorhandener Altfassung.
- **Abnahme und Regression** — Bei jedem terminalen Zustand nur noch betroffene Zustände derselben Job-ID auflösen. Nach Versionsfehler und Reload kein queued/running, vorherige Fassung nutzbar oder explizit übernehmbar. Fertige und parallel editierte Nachbar-TOPs unverändert lassen.

### GP-012 · Trockenlauf migriert die Ausgangsdatenbank vor dem Backup

- **P2 · Fehler · T13** — `B/resume_pipeline.py:130–134` resume_sources, 324–331 resume, 374–379 Backup, 433 CLI · `B/persistence.py:43–54` und 286–295 init_db · `B/durable_jobs.py:563–569`
- **Nachweis und Auswirkung** — Beide Resume-Pfade ohne Apply mit unbekannter Job-ID auf vorbereiteter DB aufrufen. Trotz ValueError fehlte danach die alte Spalte telemetry_json. init_db aktiviert WAL und migriert schon vor der Prüfung. Auch die Dokument-CLI initialisiert vor dem Dry-Run. Das widerspricht der angekündigten reinen Validierung.
- **Abnahme und Regression** — Trockenlauf schreibgeschützt oder an Kopie ausführen. Für beide Varianten und Dokumentwartung Schema, Marker, Journalmodus und Daten vor/nach Erfolg sowie Fehler vergleichen. Bei Apply muss vor der ersten Änderung eine konsistente Sicherung der Ausgangsdaten möglich sein.

## Browser, Eingaben und Sprecherentscheidungen

### GP-013 · Lokales Speichern während einer Regeneration geht beim Wechsel verloren

- **P1 · Fehler · T14** — `F/components/SummaryStep.tsx:154–160`, 490–496, 522–530 Bearbeiten · `F/App.tsx:795–829` Autosave, 893–900, 1216–1240 canLeaveEditor
- **Nachweis und Auswirkung** — Statisch. Während TOP A neu generiert wird, TOP B bearbeiten und speichern, dann im Verlauf eine andere Sitzung öffnen. Der Effekt kehrt bei aktivem Job vor lokalem Entwurf und PUT zurück. Die Wechselprüfung wartet nur auf eine frühere Speicherkette. Auch Browser-Zurück kann einen ausstehenden Timer verlieren.
- **Abnahme und Regression** — Lokale Korrekturen sofort sicherbar machen oder vor ungesichertem Wechsel warnen. Mit angehaltenem Job, Routenwechsel sowie Browser-Zurück innerhalb 500 ms testen. Nach Rückkehr und Jobende bleibt B exakt erhalten, A bekommt nur sein eigenes Ergebnis.

### GP-014 · Jobabgleich übernimmt eine neue Revision ohne alle fremden Änderungen

- **P1 · Fehler · T14** — `F/summarySync.ts:18–38` mergeSummarySession · `F/App.tsx:1018–1043` und 847–864 Synchronisation
- **Nachweis und Auswirkung** — Node-Probe mit r1 A=A und B=B, lokal A=Lokal, entfernt r2 B=Remote, r3 neues Jobresultat. Zweimaliges Zusammenführen ergab r3 mit A=Lokal, B=B. Ganze Objekte werden bei einer lokalen Änderung bevorzugt. Die aktuelle Revision erlaubt danach das Überschreiben des fremden Werts.
- **Abnahme und Regression** — Nach stabiler Identität und Feld zusammenführen. Unterschiedliche Korrekturen an derselben Stelle als Konflikt anzeigen und automatisches PUT bis zur Auflösung verhindern. Mit zwei Clients sowohl getrennte Sprecheränderungen als auch zwei Fassungen desselben TOP testen.

### GP-015 · Navigation bricht dauerhafte Agenda- und PDF-Jobs ab

- **P1 · Fehler · T14** — `F/App.tsx:338–346` Routen-Effekte, 1404–1427 handleDetectAgenda, 1467–1507 PDF und Wiederaufnahme · `F/api.ts:698–716` pollModelJob, 773–777, 1072–1081 · `B/main.py:5284–5290` · `B/durable_jobs.py:209–213` cancel
- **Nachweis und Auswirkung** — Statisch. Während einer Neuberechnung zum Verlauf wechseln. Der Effekt setzt dasselbe AbortSignal wie die Abbruchaktion. Der Client ruft daraufhin POST cancel auf. Damit endet die serverseitige Arbeit, die beim Öffnen wieder aufgenommen werden soll.
- **Abnahme und Regression** — Abmelden vom Polling und fachliches Abbrechen trennen. Je Auftragstyp Verlauf und Rückkehr gegen einen angehaltenen Job prüfen. Gleiche ID, kein Cancel, Ergebnis nur in der ursprünglichen Sitzung. Expliziter Abbruch erzeugt genau ein Cancel.

### GP-016 · Doppelklick zum Abhören ändert die Zuordnung

- **P1 · Fehler · T08** — `F/components/AssignmentStep.tsx:178–213` Auswahl, 907–910 und 953–990 Zeilenereignisse
- **Nachweis und Auswirkung** — In Chrome auf die bereits zugeordnete zweite Zeile doppelklicken. Audio springt korrekt auf 2 s, aber der erste Klick entfernt den TOP. Undo-Zähler 1, GET danach [0,null] statt [0,0]. Der Beitrag kann in der nächsten Zusammenfassung fehlen.
- **Abnahme und Regression** — Audioaktion ohne Seiteneffekt auf Daten und Undo-Verlauf umsetzen. Browserregression mit echtem Doppelklick, Neuladen und Vergleich der Zuordnungen. Einfachklick, Bereichsauswahl, Tastatur und separater Audio-Button müssen weiter funktionieren.

### GP-017 · Neue TOPs nach „Ohne TOPs“ bleiben im Gesamtmodus

- **P1 · Fehler · T09** — `F/components/AssignmentStep.tsx:276–290` addTop · `F/App.tsx:498`, 1330–1335, 1531–1548 handleTopsChange · `B/main.py:2063–2064`, 2242–2247, 4011–4018
- **Nachweis und Auswirkung** — Nach Fast ohne TOPs zwei TOPs hinzufügen und je eine Zeile zuordnen. Nach Reload zwei stabile IDs und [0,1], aber skipped_assignment=true. POST summary-jobs für die zweite ID ergibt 400 „Unbekannter TOP ausgewählt“. Der Server fasst weiter das ganze Gespräch zusammen.
- **Abnahme und Regression** — Beim bewussten Einstieg in die TOP-Bearbeitung Modus, IDs und Baselines konsistent umstellen. Beide TOPs einzeln neu berechnen und wieder öffnen. Jeder bekommt ausschließlich seine Zeile. Alte manuelle Gesamtfassung bis zu einer bewussten Ablösung bewahren.

### GP-018 · Gemeinsame Beratung erscheint unmittelbar veraltet

- **P1 · Fehler · T01, T14** — `F/App.tsx:200–220` currentSourceSnapshot, 388–422 effectiveSummaryStates · `F/components/SummaryStep.tsx:208`, 789 · `B/main.py:2059–2104` summary_line_indices, 3339–3342, 4143–4176
- **Nachweis und Auswirkung** — Vertrag aus B/tests/test_summary_grounding.py:177–192 bestätigt eine Zeile bei A und B, skalar null. Statischer UI-Abgleich nimmt sie bei keinem der beiden TOPs auf. Der Vergleich mit den gespeicherten Quellen erzeugt erneut review_required und sperrt den Export auch nach Übernahme.
- **Abnahme und Regression** — Überall dieselbe Mehrfachzuordnung anhand der Zeilen- und TOP-IDs auswerten. Fixture für beide TOPs generieren, akzeptieren und wieder öffnen. Unveränderte Ergebnisse bleiben exportierbar. Manuelle Einzelzuordnung entwertet nur tatsächlich geänderte Quellen.

### GP-019 · Quellenpositionen zeigen nach einer früheren Zeilenteilung auf fremden Text

- **P1 · Fehler · T14, T15** — `F/components/AssignmentStep.tsx:414–449` Teilen · `F/components/SummaryStep.tsx:87–93` Quellen · `B/main.py:2373–2429` reconcile_session_summaries, 2645, 3114, 4159–4165 · `B/export_protocol.py:215–228`
- **Nachweis und Auswirkung** — Statisch. Erst eine Zeile A, dann B mit original_line_indices=[1]. A teilen. B behält seine Quelle, liegt nun auf Position 2. Die alten Indizes bleiben auch bei Übernahme erhalten. Die UI kann A2 statt B abspielen und der Export einen gültigen Beleg beanstanden.
- **Abnahme und Regression** — Indizes aus stabilen Zeilen-IDs neu bestimmen oder unauflösbare Belege sichtbar entwerten. Test mit Split und Zusammenführen vor B. Anzeige, Audiosprung und Export verweisen auch nach Reload auf B. Historische Agenda-Hinweise nach TOP-Verschiebung mitprüfen.

### GP-020 · Umbenennen verändert Zahlen und Zitate im Protokoll

- **P1 · Fehler · T15** — `B/main.py:2140–2166` _replace_exact_labels, 2260–2319 reconcile_session_summaries · `F/App.tsx:223–241` replaceExactLabels, 1514–1526
- **Nachweis und Auswirkung** — Manuelle Zusammenfassung „Kosten 5 Euro.“, TOP „5“ unter derselben ID in „6“ umbenennen. Die API speicherte „Kosten 6 Euro.“. Rekursive Ersetzung über alle Strings kann auch Originalzitate, Namen wie „Mai“ und Prüfdaten verändern.
- **Abnahme und Regression** — Nur eindeutig adressierte Sprecher- und Titelstellen synchronisieren, Ambiguität zur Prüfung markieren. Regression mit Zahl, Monat, zwei gleichlautenden Namen und Zitat. Unbeteiligter Freitext, Belege und IDs bleiben in Browser, DB und Export unverändert.

### GP-021 · PDF-Metadaten verdrängen manuelle Korrekturen

- **P1 · Fehler · T14, T15** — `F/components/UploadStep.tsx:165–173` und 231–267 Sofortprüfung · `F/App.tsx:1169–1197` · `B/main.py:2870–2877` detect_pipeline_agenda, 3354 und 2794–2799 save_pipeline_session
- **Nachweis und Auswirkung** — Einladung vorab prüfen und Ort korrigieren. Die übernommene Extraktion liefert beim Start erneut Originalwerte. Funktionsprobe mit gespeichertem „Saal B“ und extrahiertem „Rathaus“ ergab „Rathaus“. Nichtleere PDF-Werte gewinnen pauschal beim Zusammenführen.
- **Abnahme und Regression** — Nur unberührte Felder aus der Quelle ergänzen, bewusst geleerte Felder berücksichtigen. Vorprüfung mit Korrektur von Ort und Datum, Start, Wiederöffnen und alle Formate testen. Der korrigierte Ort bleibt, der Originalbeleg nennt weiterhin Rathaus.

### GP-022 · Beim Austausch der Einladung können alte TOPs übernommen werden

- **P1 · Fehler · T14** — `F/components/UploadStep.tsx:114–124` selectPdf, 165–173, 319 · `F/App.tsx:1165–1168`, 1191–1197, 1761 · `B/main.py:2874–2879` detect_pipeline_agenda
- **Nachweis und Auswirkung** — Statisch. A sofort auswerten, B einsetzen und dessen Auswertung scheitern lassen oder auf Erkennung beim Start wechseln. Das Zurücksetzen löscht die Extraktion, aber nicht die abgeleiteten TOPs und Metadaten. Nichtleere Titel gelten als manuell und überspringen die Erkennung von B.
- **Abnahme und Regression** — Herkunft der übernommenen Felder an den PDF-Hash binden. Bei Wechsel, Entfernen oder Fehler Herkunft getrennt halten. Test A → B mit verzögerter oder fehlgeschlagener Antwort und echten manuellen Feldern. Nur bestätigte eigene Eingaben bleiben erhalten.

### GP-023 · Erschöpftes Quellenbudget erzeugt weitere Modellanfragen

- **P2 · Fehler · T15** — `B/agenda_llm.py:821–824` compact_details, 908–923 Workflow.run_details · `docs/agenda-assignment.md:153–158`
- **Nachweis und Auswirkung** — Fixture workflow mit 160 Zeilen, compact=true, depth=3, retrieval_rounds=0. Für Zeilen 0–79 wiederholt W2 anfordern lassen. Trotz source_request_limit entstanden 15 Aufrufe, weil der allgemeine Fehlerzweig den Block rekursiv teilt. Das vervielfacht Laufzeit und Kosten.
- **Abnahme und Regression** — Limit als endgültigen technischen Fehler dieses Blocks behandeln. Test auf Wrapper-Ebene ergibt einen Aufruf und nachvollziehbare Lücken. Ein echter Kontextüberlauf muss weiterhin kontrolliert teilen können.

### GP-024 · Unbestätigter Sprechervorschlag gelangt in den Entwurf

- **P1 · Fehler · T14** — `B/speaker_recognition.py:303–314` Matching · `B/main.py:1517–1530`, 3741–3753 · `F/App.tsx:266–288`, 640–659 Vorschlagsübernahme · `F/components/SpeakerNameEditor.tsx:298–320` Ablehnen
- **Nachweis und Auswirkung** — Statisch. Bei nur vorgeschlagener Übereinstimmung, etwa 0,75 unter 0,82, ersetzt der Client lokale Kürzel, Zusammenfassungen und Reviews mit dem Namen. Ablehnen erneuert nur die Beobachtungen. Damit kann eine zurückgewiesene Person im Protokoll verbleiben.
- **Abnahme und Regression** — Kandidat getrennt vom bestätigten Namen halten. Unter und über der Schwelle Ablehnen, Speichern und Export testen. Kein abgelehnter Name in Text oder Zuordnung. Bestätigung ändert nur den richtigen Sprecher und lässt Originalquellen intakt.

### GP-025 · Ein manuell verknüpfter Sprecher aktiviert Vorschläge für andere

- **P1 · Fehler · T01, T12** — `B/main.py:1745–1756` refresh_speaker_suggestions_for_session, 4342, 4398, 4481 · `B/tests/test_speaker_api.py:522–555` · `docs/bedienung.md:81–92`
- **Nachweis und Auswirkung** — Ohne globales Opt-in zwei lokale Stimmen mit gleichen Testvektoren speichern. A manuell einem neuen Profil zuordnen. Für B entstand ein globaler Vorschlag. Der Refresh erzwingt true. Die Anleitung verspricht ohne Opt-in keine globalen Vorschläge. Der bisherige Test erwartet diese Nebenwirkung.
- **Abnahme und Regression** — Geltungsbereich der Einwilligung ausdrücklich abbilden. Die einzelne manuelle Verknüpfung gilt nur für A. B erhält ohne Sitzungsfreigabe keinen gespeicherten Vorschlag, mit Freigabe den passenden. Bestehende Testannahme gezielt überprüfen.

### GP-026 · Abgelehnter Vorschlag erscheint unverändert erneut

- **P2 · Fehler · T12** — `B/main.py:1499–1530` create_speaker_suggestion_observations, 4357–4369 reject_session_speaker_observation
- **Nachweis und Auswirkung** — Testvorschlag aus GP-025 ablehnen, Refresh auf unveränderten Vektoren auslösen. Trotz 200 erneut ein suggested-Eintrag. Der Dublettenschlüssel enthält den Status und erkennt rejected nicht als Entscheidung zum selben Paar.
- **Abnahme und Regression** — Ablehnung pro Sitzung, Sprecher und Profil berücksichtigen. Nach Ablehnung und erneutem Refresh kein identischer Vorschlag. Andere Profile bleiben zulässig, explizite spätere Zuordnung weiterhin möglich.

### GP-027 · Profilzuordnung umgeht die Sitzungsrevision

- **P1 · Fehler · T12** — `B/main.py:1388–1402` apply_profile_display_name_to_session · `B/persistence.py:1484–1514` save_session
- **Nachweis und Auswirkung** — Manuelle Verknüpfung änderte den angezeigten Namen, Revision blieb 2. Ein PUT mit dem alten Stand wurde mit 200 akzeptiert und stellte den lokalen Namen wieder her. bump_revision=False entkoppelt eine inhaltliche Änderung vom Konfliktschutz.
- **Abnahme und Regression** — Änderung samt Versionsprüfung veröffentlichen und die neue Revision an den Client synchronisieren. Zwei Clients, Bestätigung und manuelle Verknüpfung testen. Altes PUT muss 409 liefern, Profil, Text und Name bleiben konsistent.

### GP-028 · Fehlgeschlagene Zuordnung erzeugt ein globales Profil

- **P2 · Fehler · T12** — `B/main.py:4425–4450` create_manual_speaker_observation · `B/persistence.py:406–431` create_speaker_profile
- **Nachweis und Auswirkung** — Bei gültigem lokalen Sprecher neuen Namen und unbekannte observation_id=99999 übermitteln. HTTP 404, Profilzahl stieg von eins auf zwei. Das Profil wird vor Prüfung der Beobachtung oder des Jobs festgeschrieben.
- **Abnahme und Regression** — Voraussetzungen vorab prüfen und Zuordnung atomar speichern. Für 404, fremde Beobachtung und fehlenden Job bleiben Profil-, Beobachtungs- und Embeddingzahlen gleich. Erfolg erzeugt genau eine Zuordnung.

## Protokoll, Export und Modellverhalten

### GP-029 · Export entfernt das Vorzeichen negativer Beträge

- **P1 · Fehler · T15** — `B/export_protocol.py:121–163` parse_summary_sections, 194–195, 452–453 _strip_bullet
- **Nachweis und Auswirkung** — In einer manuellen oder strukturierten Zusammenfassung unter „Diskussion“ die Zeile „-500 €“ exportieren. DOCX und PDF enthalten 500 €, TXT nur das Listenzeichen vor 500 €. Der reguläre Ausdruck entfernt einen Bindestrich auch ohne Trennabstand. Die Zahl ändert ihre Bedeutung.
- **Abnahme und Regression** — Listenzeichen nur bei eindeutiger Syntax entfernen. Für TXT, DOCX und PDF sowohl „-500 €“ als auch „- -500 €“ und echte Aufzählungen prüfen. Der Zahlenwert bleibt jeweils negativ, normale Listen bleiben sauber.

### GP-030 · Leerer TOP verschiebt Ergebnisse zu anderen Titeln

- **P1 · Fehler · T15** — `B/main.py:4537–4542` und 4574–4581 export_protocol_endpoint · `B/export_protocol.py:187–195` build_protocol_document
- **Nachweis und Auswirkung** — POST /api/export mit Titeln [leer,B], Texten 0=ALT und 1=Richtig, Zuordnung [1]. TXT liefert unter B „ALT“. Nur die Titelliste wird gekürzt, alle übrigen Daten bleiben positionsgebunden. Der gemeinsame Dokumentaufbau betrifft alle Renderer.
- **Abnahme und Regression** — Leere Titel vor der Erstellung mit 4xx zurückweisen oder alle zugehörigen Indizes gemeinsam abbilden. In allen Formaten führende und mittlere Lücken testen. Nie falscher Text, Prüfhinweis oder Transkriptabschnitt unter B.

### GP-031 · TXT verliert die Bedeutung durchgestrichener Passagen

- **P2 · Fehler · T15** — `B/protocol_layout.py:65–66` plain, 121–124 text_table, 140–143 render_text · `B/export_protocol.py:316`, 461, 499
- **Nachweis und Auswirkung** — Markdown mit „Antrag“, durchgestrichenem „angenommen“ und „abgelehnt“ liefert in render_text „Antrag angenommen abgelehnt“. DOCX und PDF berücksichtigen die Streichung. Unveränderte Wiedergabe als normaler Text ist sachlich mehrdeutig.
- **Abnahme und Regression** — Streichung im Klartext explizit kennzeichnen. Absatz und Tabellenzelle mit gemischter Hervorhebung in allen Formaten prüfen. Die verworfene Aussage bleibt eindeutig von der gültigen unterscheidbar.

### GP-032 · Bestätigte manuelle Korrektur bleibt bei strukturiertem Protokoll gesperrt

- **P1 · Fehler · T15** — `B/main.py:2346–2405` reconcile_session_summaries, 4159–4181 accept_existing_summary, 4530–4533 export_protocol_endpoint · `B/tests/test_graded_publication.py:15–26`
- **Nachweis und Auswirkung** — Slow-Ergebnis mit graded-sources-v1 manuell ändern und speichern. Status ready, Export 409. Übernahme 200, danach weiterhin 409. Die Entwertung der alten Prüfung setzt processing_complete=false, der Export deutet dies als technischen Ausfall. Das betrifft den strukturierten Stil und ältere Sitzungen.
- **Abnahme und Regression** — Manuell geprüfte Fassung von technisch abgebrochener Erzeugung unterscheiden. Nach expliziter Übernahme und Reload alle drei Formate mit Hinweis auf geänderten Text erlauben. Keine alten Belege als gültig ausgeben. Wirklich unvollständige Berechnungen gesperrt halten.

### GP-033 · Entwurf nach Konsolidierungsfehler enthält nur den letzten Textblock

- **P1 · Fehler · T15** — `B/summary_grounding.py:223–225`, 246–258, 292–300 Workflow · `B/summarize.py:727–744` Teilresultat · `B/tests/test_processing_modes.py:275–291`
- **Nachweis und Auswirkung** — Neun Zeilen wie im Fast-Test, fits begrenzt auf zwei Zeilen. Fünf erfolgreiche generate-Antworten, dann ungültiges fast_consolidate. StructuredOutputError mit nur einem Beleg im Teilergebnis. latest_claims wird bei jedem Block ersetzt. Frühere Ergebnisse fehlen im sichtbaren Entwurf.
- **Abnahme und Regression** — Je erfolgreich validiertem Block Aussagen mit Quellen erhalten. Regression mit unterschiedlichen Blocktexten. Alle fünf nachvollziehbar und in Reihenfolge im unvollständigen Entwurf, keine Dubletten oder Freigabe als vollständig. Gültige Konsolidierung bleibt unverändert.

### GP-034 · Fehlgeschlagene Neuberechnung verdrängt die vorherige Fassung

- **P2 · Verbesserung · T01, T14** — `B/main.py:2699–2715` _run_summary_job und 4085 input_snapshot · `B/tests/test_gemma_integration.py:135–160` · `F/components/SummaryStep.tsx:744–777`
- **Nachweis und Auswirkung** — Statisch und über den bestehenden Teilentwurfstest. Bei einer fehlgeschlagenen Prüfung kann der Teilentwurf die bisherige manuelle Fassung ersetzen. Das ursprüngliche Jobabbild existiert weiterhin, im Editor ist die alte Fassung jedoch nicht direkt wählbar. Kein Nachweis einer physischen Löschung.
- **Abnahme und Regression** — Bei Fehlschlag vorherige Fassung und Teilergebnis getrennt zugänglich machen. Test mit eigenem Vorabtext, abgebrochener Prüfung und Reload. Beide Fassungen bleiben abrufbar, keine automatische Freigabe, zwischenzeitliche Bearbeitung behält Vorrang.

### GP-035 · Wiederanlauf übernimmt alten TOP-Text trotz neuer Quellen

- **P1 · Fehler · T03, T15, T20** — `B/durable_jobs.py:256–273` draft_checkpoint · `B/main.py:2980–2990`, 3068–3073 summarize_pipeline_segments, 3262–3277, 3303–3381, 5240–5246 _run_pipeline_job
- **Nachweis und Auswirkung** — Beim zweiten Prozess erhielt A zusätzlich Zeile 3. Nur B wurde berechnet. A blieb bei „Resultat 1: Text1“ und original_line_indices=[0], sein neuer Quellstand enthielt Zeilen 1 und 3. publication_status war verified, obwohl der Gesamtjob wegen Warnungen review_required blieb. Der Fortschritt wird nach Index und Stil wiederverwendet, bevor die neuen Quellen verglichen werden.
- **Abnahme und Regression** — Fortschritt und Checkpoints an TOP-ID und tatsächlichen Quellhash binden. T20 mit identischer und geänderter Agenda wiederholen. Unveränderte Texte werden nicht doppelt erzeugt. Wenn A Zeile 3 hinzubekommt, muss sie verarbeitet oder der Text sichtbar entwertet werden. Keine Freigabe mit fremdem Quellstand.

### GP-036 · Angezeigter Gemma-Prompt weicht vom verwendeten Text ab

- **P2 · Fehler · T01** — `F/components/LLMSettingsPanel.tsx:37–42`, 172 GEMMA_SYSTEM_PROMPT · `B/prompt_gemma.txt:6` · `B/gemma_summary.py:12`, 55–62 · `B/tests/test_gemma_summary.py:23–27`
- **Nachweis und Auswirkung** — Der einzige fehlgeschlagene Backendtest vergleicht die Konstanten direkt. Die Anzeige verlangt zusätzlich Rolle oder Fraktion und nennt Beispiele. Die geladene Anweisung endet nach der Namensnennung. Dadurch ist die dokumentierte Verarbeitung nicht reproduzierbar und der Backend-CI-Schritt scheitert.
- **Abnahme und Regression** — Eine verbindliche Promptquelle verwenden und die Herkunft beachten. Unveränderten Vergleichstest sowie Prüfung der tatsächlich gesendeten Nachricht ausführen. Anzeige und Inferenztext stimmen für den festen Stil einschließlich Umlauten überein.

### GP-037 · Stilwahl berücksichtigt die Fähigkeiten des Servers nicht

- **P2 · Verbesserung · T14, T18** — `F/components/LLMSettingsPanel.tsx:65–80` protocolStyle, 131–141 · `B/llm_config.py:217–225` with_summary_style, 329–331 · `B/summarize.py:718`
- **Nachweis und Auswirkung** — Statisch. Ohne Modellüberschreibung bietet das Panel Gemma-Stile an. Ist auf dem Server ein strukturierter Provider konfiguriert, ignoriert with_summary_style diese Auswahl. Eine sichtbare eigene Anweisung kann wirkungslos bleiben.
- **Abnahme und Regression** — Verfügbare Stile aus der effektiven Serverkonfiguration ableiten. UI-/Transporttest mit leerem Modellfeld für llama.cpp und strukturierten Provider. Jede angebotene Vorgabe erreicht den vorgesehenen Prompt oder wird vor Start verständlich abgelehnt.

### GP-038 · Eigene Stilanweisung gelangt ins reguläre Log

- **P1 · Fehler · T18** — `B/llm_config.py:217–225`, 242–246 public_snapshot · `B/llm_transport.py:291–312` und 488 _generate · `B/main.py:117–119` Logging
- **Nachweis und Auswirkung** — Mit leerem LLM_AUDIT_DIR und Fake-Stream aus test_gemma_transport.py:23–47 erschien der benutzerdefinierte Text „Eigener Stil“ im aufgezeichneten INFO-Log. Der Erfolgspfad protokolliert den öffentlichen Snapshot vollständig. Benutzer können vertrauliche Beispiele eingeben. Keine produktiven Logs eingesehen.
- **Abnahme und Regression** — Nur erlaubte Metadaten und Hashes protokollieren. Mit synthetischem Marker und Fake-Stream Erfolg und Fehler über caplog prüfen. Weder Prompt noch Schlüssel erscheinen in normalen Logs, gespeicherte Sitzung und Konfigurationsvergleich bleiben funktionsfähig.

### GP-039 · Health-Probe enthält Profilnamen und führt Einzelabfragen aus

- **P1 · Fehler · T12** — `B/main.py:1828–1835`, 1872–1885 speaker_embedding_diagnostics, 3451–3474 health_check · `app/frontend/nginx.conf:31–34` · `docker-compose.yml:163–165`
- **Nachweis und Auswirkung** — Nach Erzeugung eines Testprofils enthielt GET /health dessen eindeutigen Namen. Die für regelmäßige Probes genutzte Antwort umfasst IDs, Fehlerdetails und eine Zählabfrage pro Profil. Das kann personenbezogene Daten in Betriebsdiagnosen tragen. Keine externe Erreichbarkeit behauptet.
- **Abnahme und Regression** — Health auf notwendige Zustandswerte reduzieren. Marker und interne Fehltexte dürfen auch bei vielen Profilen nicht erscheinen. Abfragezahl bleibt unabhängig von der Profilzahl begrenzt, 200/503 und die gezielte Detaildiagnose funktionieren weiter.

### GP-040 · Modellprüfung blockiert den API-Eventloop

- **P2 · Fehler · T13** — `B/main.py:3488–3496` llm_diagnostics_endpoint · `B/summarize.py:345–356` check_llm_availability, 402–407 llm_diagnostics, 703–705 · `B/llm_config.py:235–237`, 319
- **Nachweis und Auswirkung** — Synchroner Aufruf der Modellliste in einer async-Route. Bei 320 ms simuliertem Warten konnte die nach 15 ms geplante Health-Prüfung erst nach rund 310 ms laufen. Lange Provider-Timeouts behindern damit auch Speichern, Polling und Abbrechen im Einzelprozess.
- **Abnahme und Regression** — Vorprüfung asynchron oder außerhalb des Eventloops mit begrenzter Wartezeit betreiben. Mit Event-Barriere testen, dass Health und Status vor Freigabe antworten und ein abgebrochener Job den nächsten nicht bis zum langen Lesetimeout aufhält.

## Bedienung, Betriebsdaten und Modellbereitstellung

### GP-041 · Tastaturfokus bleibt außerhalb des Regenerierungsdialogs

- **P2 · Fehler · T08** — `F/components/SummaryStep.tsx:542–549` Auslöser, 744–777 Dialog · Vergleich `F/components/LLMSettingsPanel.tsx:84–112`
- **Nachweis und Auswirkung** — Chrome bei 360 px. Nach „Neu generieren“ bleibt der Auslöser aktiv. Tab fokussiert die verdeckte Zusammenfassung außerhalb des aria-modal-Dialogs, Escape lässt ihn offen. Tastaturbedienung kann Hintergrundaktionen erreichen.
- **Abnahme und Regression** — Fokus im Dialog setzen und halten. Regression mit Tab, Umschalt+Tab und Escape bei 360 und 1280 px. Abbrechen startet keinen Job und gibt Fokus zurück, Bestätigen startet genau einen.

### GP-042 · Vorgeschlagenes Sitzungsdatum ist UTC und bleibt nach Tageswechsel stehen

- **P3 · Fehler · T14** — `F/App.tsx:70–75` Exportvorgaben, 725 resetSession
- **Nachweis und Auswirkung** — Statisch. Der einmal beim Modulimport ermittelte ISO-Tag liegt etwa um 00:30 Uhr in Berlin am Vortag. Eine neue Sitzung nach Mitternacht kann ebenfalls das alte Datum erhalten. Die Vorgabe gelangt in die Exportmetadaten.
- **Abnahme und Regression** — Lokales Kalenderdatum je neuer Sitzung berechnen. Mit simulierter Berliner Uhr vor und nach Mitternacht sowie nach längerer geöffneter Seite testen. Ein manuell gesetztes Datum und wiedergeöffnete Sitzungen nicht verändern.

### GP-043 · Standardports sind nicht auf den lokalen Rechner begrenzt

- **P1 · Verbesserung · T06, T18** — `docker-compose.yml:12–13`, 34–41, 50–51, 79–81, 175–177 Ports und Updater · `k8s/frontend/service.yaml:8–14` · `docs/bedienung.md:49–64`
- **Nachweis und Auswirkung** — CPU und GPU rendern Web und Backend ohne Bind-IP. Kubernetes sieht einen HTTP-LoadBalancer vor. Die Anwendung kennt keine eigenen Benutzerrechte und der Updater arbeitet mit Docker-Zugriff. Ohne vorgeschaltete Netzgrenze können weitere Teilnehmer auf die gesamte Installation zugreifen. Erreichbarkeit von außen wurde nicht getestet.
- **Abnahme und Regression** — Für Einzelplatzbetrieb Loopback voreinstellen und Netzfreigabe bewusst konfigurieren. Internen Clusterzugriff und geschützte Veröffentlichung dokumentieren. Gerenderte Ports und Service-Typen im Test prüfen, Zugriff vom vorgesehenen Client ermöglichen und direkten unbeabsichtigten API-Zugang ausschließen.

### GP-044 · Explizit deaktivierter Dateicache bleibt aktiv

- **P1 · Fehler · T06** — `docker-compose.yml:110`, 157–160 LLM_CACHE_DIR · `B/llm_transport.py:601–647` Cachezugriff · `docs/konfiguration.md:82`
- **Nachweis und Auswirkung** — Beide Compose-Varianten setzen sowohl bei fehlender als auch bei leerer Variable /app/data/llm-cache. Ein eigener Pfad wird übernommen. Die Default-Syntax ersetzt die laut Anleitung zum Abschalten bestimmte Leere. Modellantworten können im Host-Bind-Mount verbleiben.
- **Abnahme und Regression** — Nicht gesetzt, leer und gesetzt unterscheiden. CPU und GPU jeweils mit gültiger Modellidentität prüfen. Bei leerem Wert weder Dateizugriff noch neue Cachedatei, sonst erwarteter Pfad. Die getrennten SQLite-Checkpoints bleiben funktionsfähig.

### GP-045 · Anleitungen verweisen für Sicherung und Cleanup auf den falschen Speicherort

- **P1 · Fehler · T06, T18** — `docs/bedienung.md:73–79`, `docs/konfiguration.md:104`, `docs/installation.md:282–287` · `docker-compose.yml:135`, 156–160 · `setup.sh:1164` do_cleanup, `setup.ps1:1237` Cleanup
- **Nachweis und Auswirkung** — Die Bedienhilfe nennt ./data/sessions.sqlite3. Compose legt die DB tatsächlich in backend_state unter /app/state ab. down -v entfernt dieses Volume, während uploads und data bleiben. Wer nur das angegebene Verzeichnis sichert, kann Sitzungen und Profile verlieren. Korrekte Betriebsangabe in docs/night-processing.md:38–50.
- **Abnahme und Regression** — Pfade für Compose, Entwicklung und Cluster trennen. Vor Cleanup ausdrücklich auf die Datenbank hinweisen. Wiederherstellung in leerer Testinstallation nach Anleitung mit konsistentem SQLite-Backup, Profil, Transkript, Audio- und PDF-Verweis vollständig vorführen.

### GP-046 · Kubernetes kann Modelljobs ohne feste Revision nicht wiederaufnehmen

- **P1 · Fehler · T06, T13, T18** — `k8s/backend/configmap.yaml:10–11`, 56, 63–64 · `B/llm_config.py:327` get_llm_config · `B/llm_transport.py:630–633` model_fingerprint · `B/durable_jobs.py:469–480` Manager.execute
- **Nachweis und Auswirkung** — Die gerenderte ConfigMap gibt für llama.cpp eine leere LLM_MODEL_REVISION vor. Der Fingerprint enthält keinen Digest. Lokaler Manager mit diesen LLM-Werten, Agenda-Job ab Versuch 2 und festem Runner-Double ergab failed / RuntimeError ohne Runner-Aufruf. Mit Testrevision fixed war derselbe Versuch erfolgreich. Die Prüfung umfasst auch PDF, Pipeline und Zusammenfassungen.
- **Abnahme und Regression** — Identität des tatsächlich bereitgestellten GGUF verifizieren und im Profil hinterlegen. Gerenderte Konfiguration mit synthetischem zweiten Versuch testen. Gleiche Identität erlaubt Fortsetzung, Änderung oder fehlender Nachweis bleibt sicher gesperrt.

### GP-047 · Abweichende Modelle erben die Standardrevision

- **P1 · Fehler · T06, T18** — `docker-compose.yml:82–87`, 106 · `B/llm_config.py:292`, 327 get_llm_config · `B/llm_transport.py:408–421`, 453, 630–655 model_fingerprint
- **Nachweis und Auswirkung** — Compose setzt auch bei leerem Wert die Gemma-Prüfsumme ein. Mit konfigurierter Testrevision v2 und Modelloverride alternate gab der Fingerprint v2 zurück. Bei nicht nativen Providern wird die Zuordnung nicht geprüft. Ein Wechsel hinter einem gleichbleibenden Alias kann dann unerkannt bleiben. Keine tatsächliche Cacheverwechslung behauptet.
- **Abnahme und Regression** — Revision an Provider und konkretes Modell binden. Test mit lokalem Gemma, externem Alias ohne Revision und eigenem Digest. Keine Übernahme der Gemma-Identität für den Alias, keine dauerhafte Wiederverwendung ohne Nachweis, Digestwechsel sperrt alte Ergebnisse.

### GP-048 · Versionsvergleich deckt nicht alle Eingabeschritte ab

- **P2 · Verbesserung · T18** — `B/durable_jobs.py:121–160` version_snapshot · `B/transcribe.py:455–464` · `B/main.py:5055–5062`, 3260–3262
- **Nachweis und Auswirkung** — Wechsel von SPEAKER_EMBEDDING_ENABLED ließ den Snapshot unverändert. Codehashes für speaker_recognition.py und transcript_splitter.py sowie mehrere Schwellen/Fallbacks fehlen. Ein unterbrochener Job kann dadurch alte Teilergebnisse mit neuen Regeln verbinden. Ein konkretes falsches Modellresultat wurde nicht erzwungen.
- **Abnahme und Regression** — Relevante Abhängigkeiten je Verarbeitungsschritt erfassen. Parametrisierter Test für Splitter, Sprecherregel, Fallback und unveränderte Konfiguration. Betroffene Ergebnisse kontrolliert verwerfen oder Wiederanlauf anhalten, unbetroffene Schritte weiterverwenden.

### GP-049 · Manifest allein gilt beim Setup als vollständiger Modellsatz

- **P1 · Fehler · T05, T16** — `setup.sh:372–374` gemma_model_exists, 962–965, 975–977 · `setup.ps1:425–427`, 1001–1004, 1024–1026 · `scripts/llama-entrypoint.sh:7–17`
- **Nachweis und Auswirkung** — Statisch. Bei vorhandener, nichtleerer checksums.sha256, aber fehlendem Projektor überspringen beide Setups die Vorbereitung des Modellsatzes. Erst nach Entfernen alter Container scheitert die Laufzeitprüfung des Manifests oder der Start. Ein erneuter Build sieht wieder nur den Marker.
- **Abnahme und Regression** — Erwartete Dateiliste, Revision und Integrität vor dem Abschalten prüfen. Mit kleinen Ersatzdateien für gültigen Satz, fehlenden Projektor, alte Prüfsumme und leeres Manifest testen. Reparatur oder klarer Abbruch vor down, kein Neuladen intakter Bestände.

### GP-050 · Defekte Downloadteile verhindern jeden weiteren Versuch

- **P2 · Fehler · T16** — `scripts/prepare_gemma4.py:67–69`, 93–118 download
- **Nachweis und Auswirkung** — Ziel a.gguf, Größe 4, chunk_size=2, erwarteter SHA-256 von abcd. Vorhandene Teile XX und cd haben korrekte Länge. Zweimal ValueError bei null Netzaufrufen. Der Größenvergleich übernimmt dieselben defekten Teile immer wieder.
- **Abnahme und Regression** — Nach fehlgeschlagener Endprüfung beschädigten Zwischenstand invalidieren. Mit gemockten Range-Antworten muss der Wiederanlauf abcd ergeben. Ein gewöhnlicher Netzabbruch soll vorhandene valide Teile weiterverwenden.

### GP-051 · Lokales Vorladen übergibt das benötigte Build-Secret nicht

- **P2 · Fehler · T16, T18** — `setup.sh:298–322`, 379–381 · `setup.ps1:297–322` Invoke-BuildLocalImages · `docker-compose.yml:46–49` · `B/Dockerfile:58–68`, `B/Dockerfile.gpu:81–91` · `B/transcribe.py:266–278` load_models
- **Nachweis und Auswirkung** — Statisch. Bei PROTOKOLL_PRECACHE_MODELS=1 übergeben die lokalen Backend-Builds nur das Build-Argument. Das Dockerfile liest hf_token aus einem Secret, der Modellstart verlangt ihn vor MODELS_PRECACHED. Bash reicht zudem die eigene CA nur an den Konverter weiter. CI und Updater haben getrennte Übergaben.
- **Abnahme und Regression** — Mit Docker-Double alle lokalen CPU-/GPU-Aufrufe beider Shells und Compose prüfen. Bei Vorladen Secret und konfigurierte CA korrekt verfügbar, keine Klartextwerte in Argumenten/Logs. Ohne Token früh verständlich abbrechen, bei Option 0 unverändert ohne Vorladen starten.

## Installation, Updates und Auslieferung

### GP-052 · Bash wählt Modell-Volumes anhand des Verzeichnisnamens

- **P1 · Fehler · T05, T16** — `setup.sh:210–212` project_volume_name, 243–255 und 273–281 confirm_model_cache_handling · Gegenvergleich `setup.ps1:201–210` Get-ProjectVolumeName
- **Nachweis und Auswirkung** — Statisch. Im Verzeichnis demo mit COMPOSE_PROJECT_NAME=probe sucht Bash demo_backend_hf_cache. Bei negativ beantworteter Behalten-Frage könnte es ein fremdes ungenutztes Volume löschen. Auch Normalisierung und eigene Projektbezeichnungen fehlen.
- **Abnahme und Regression** — Nur Namen aus der aufgelösten aktiven Compose-Konfiguration verwenden. Regression mit zwei Projekten, Großschreibung und fehlgeschlagener Auflösung. Der Docker-Stub darf nur Cache-Volumes des ausgewählten Projekts entfernen und im Zweifelsfall keines.

### GP-053 · Setup kann bei fehlender Oberfläche oder Docker-Fehler Erfolg melden

- **P2 · Fehler · T04, T05, T06, T16** — `setup.sh:823–864` wait_for_services, 997–1005, 1124–1125, 1164–1165 · `setup.ps1:846–898` Wait-ForServices, 1065, 1104, 1198–1199, 1237–1238
- **Nachweis und Auswirkung** — Statisch. Beide Bereitschaftsprüfungen fragen Backend und llama ab, übergehen den Anwenderzugang. Bash prüft nach up den Rückgabecode nicht direkt. PowerShell verwirft den Wartefehler beim Start. Auch restart und cleanup quittieren Fehler nicht durchgängig. Der PS-Helfertest allein deckt den Aufrufer nicht ab.
- **Abnahme und Regression** — Fehlercodes bis zum Prozessexit weitergeben und Web/Gateway samt API prüfen. Docker- und HTTP-Doubles für fehlendes Web, Timeout, up-, restart- und down-Fehler. Keine Erfolgsmeldung bei Fehler und keine automatische Löschung bei langem Download.

### GP-054 · Rollback sichert Images, aber nicht die zugehörigen Startdateien

- **P1 · Verbesserung · T04, T16** — `scripts/updater/worker.py:166–204` Installation.snapshot, 213–219 start, 306–312 rollback, 360–395 handle · `docker-compose.yml:178–185` · `scripts/updater/test_worker.py:88–109`
- **Nachweis und Auswirkung** — Statisch. Journal und alte Image-Tags bleiben erhalten. Nach Fast-Forward kommt das bind-gemountete llama-entrypoint.sh jedoch aus dem neuen Checkout. Bei inkompatiblem Skript könnte auch das alte Image nicht starten. Der bestehende Test ersetzt den Start durch ein Mock.
- **Abnahme und Regression** — Laufzeitdateien versionsfest sichern oder ins jeweilige Image aufnehmen. Isolierter A/B-Test mit absichtlich inkompatiblem Skript B. Nach Fehler läuft die vorherige Kombination A wieder, Journal und erneuter Versuch funktionieren. DB und Modellbestände nicht zurücksetzen.

### GP-055 · Updater meldet unbekannte laufende Version als aktuell

- **P2 · Fehler · T16** — `scripts/updater/worker.py:17` SERVICES, 283–289 running_revision, 350–356 handle · `docker-compose.yml:23–30`, 45–49 Buildwege
- **Nachweis und Auswirkung** — Mit zwei leeren Label-Sätzen und HEAD=Ziel liefert running_revision das Ziel. Ein manuell vorgezogener Checkout kann somit ältere, nicht gekennzeichnete Container verdecken. Die Versionsaussage erfasst außerdem keinen Austausch von Gateway und Supervisor.
- **Abnahme und Regression** — Fehlende oder ungültige Revision als unbekannt behandeln. Tests mit beiden fehlenden, gemischten, veralteten und passenden Labels. Nur nachgewiesen übereinstimmende App-Images als aktuell melden, erforderliche separate Aktualisierungen benennen.

### GP-056 · Update-Freigabe ist nicht an die angezeigte Version gebunden

- **P2 · Verbesserung · T14, T16** — `F/components/UpdateControls.tsx:119–120`, 139 · `F/api.ts:84–89`, 105–106 applyUpdate · `B/updates.py:152–173` publish-Aufruf · `scripts/updater/worker.py:358–359`
- **Nachweis und Auswirkung** — Statisch. A sieht Ziel X, B prüft inzwischen Y. A bestätigt noch X, aber der POST enthält kein Ziel. Der Server publiziert den aktuellen Status Y. Die spätere Prüfung des Workers schützt nur vor Änderungen nach dieser Übergabe. Das entspricht der API-Beschreibung „zuletzt gefundenen Commit“ in docs/api.md:12, lässt aber die konkrete Zustimmung uneindeutig.
- **Abnahme und Regression** — Angezeigten vollständigen Zielhash bei Bestätigung binden. Zwei-Client-Test mit X und Y. Alte Zustimmung liefert 409 ohne Auftrag, frische Zustimmung startet genau Y. Bestehende Sperren für aktive Arbeit beibehalten.

### GP-057 · Research-Auswertung verliert gemeinsam beratene Beiträge

- **P2 · Fehler · T19** — `scripts/research/model_workflow.py:34–46` main · `B/assignment_suggestions.py:37–45` assignments_from_segments · `B/agenda_detection.py:98–99`
- **Nachweis und Auswirkung** — Eine Zeile gehört zu zwei gültigen Segmenten. Die reale skalare Abbildung liefert [None]. Mit vollständig geprüftem Agenda-Double schrieb der Adapter daraufhin summaries={} ohne Zusammenfassungsaufruf. Der Produktionsweg berücksichtigt die Mehrfachquellen.
- **Abnahme und Regression** — Dieselbe fachliche Quellenauflösung wie in der Pipeline verwenden. Test mit gemeinsamer, einzelner und unzugeordneter Zeile. Jede gemeinsame Zeile genau einmal je beteiligtem TOP, keine erfundene Einzelzuweisung.

### GP-058 · Cluster-Skript meldet Bereitschaft ohne Modellserver

- **P2 · Fehler · T06, T18** — `k8s/deploy.sh:21–35` Wartefolge · `k8s/llama/deployment.yaml:19–24`, 64–80 · `k8s/frontend/deployment.yaml:27–32` · `B/main.py:3451–3474` health_check
- **Nachweis und Auswirkung** — Statisch. Das Skript wartet nur auf Frontend und Backend. Beide können bereit sein, während etwa ein leeres Modell-PVC den Start des StatefulSet verhindert. Die abschließende Erfolgsmeldung täuscht über eine nicht nutzbare Inferenz hinweg.
- **Abnahme und Regression** — Für die interne Variante auf das aktuelle StatefulSet und den API-Pfad durch das Frontend warten. Stub- oder Clustertest mit leerem PVC darf keinen Erfolg melden. Vollständiger Satz wird bereit, externe Variante prüft stattdessen den konfigurierten Dienst.

### GP-059 · Kubernetes-Basis und Installationsanleitung wählen unterschiedliche Ressourcen

- **P2 · Fehler · T06, T18** — `k8s/README.md:53–59`, 93–104, 204–207 · `k8s/kustomization.yaml:5–15` · `k8s/deploy.sh:13–23` · `k8s/backend/deployment.yaml:31`, `k8s/frontend/deployment.yaml:19`, `k8s/backend/configmap.yaml:24`
- **Nachweis und Auswirkung** — Das Rendering benutzt Upstream-Images mit sha-74353f6 bzw. GPU-Suffix trotz Anweisung, Branch-Images zu verwenden. Die Basis erzwingt ein clusterspezifisches SealedSecret neben dem optionalen manuellen Secret. Die beschriebene ausgeschaltete Agenda-Erkennung ist true. Übertragbarkeit und getesteter Stand sind damit unklar.
- **Abnahme und Regression** — Basis und standortspezifische Overlays explizit trennen. Je Variante lokal rendern. Erwartete Branch-Tags, genau eine Secret-Quelle, dokumentierte CRD-Voraussetzungen und tatsächlicher Agenda-Standard müssen zur Anleitung passen.

### GP-060 · Manifestaktualisierung übernimmt Großbuchstaben in Imagepfade

- **P1 · Fehler · T18** — `.github/workflows/docker-publish.yml:11–13` IMAGE_NAME, 155–166, 278–290 Metadaten, 307–335 deploy
- **Nachweis und Auswirkung** — Beide Ersetzungen mit der Schreibweise des lokalen Origins nachgebildet. Es entsteht u. a. ghcr.io/Schlafhormon/GremienPilot/backend:sha-b6fa6b2-gpu. Der Repositoryteil einer Containerreferenz muss kleingeschrieben sein. Der sed-Schritt verwendet github.repository direkt und vergleicht das Ergebnis nicht mit den veröffentlichten Tags. Kein Live-Push.
- **Abnahme und Regression** — Vom Build erzeugte Referenzen übernehmen oder einheitlich normalisieren. Workflow-Test mit gemischter Großschreibung. Je genau eine gültige Ersetzung, Pfade in Kleinbuchstaben, SHA und GPU-Suffix stimmen mit den Build-Ausgaben überein. Bei Abweichung kein Manifestcommit.

### GP-061 · Geprüfte Abhängigkeiten sind nicht fest an die Images gebunden

- **P1 · Verbesserung · T01, T17, T18** — `.github/workflows/docker-publish.yml:60–76`, 98–128 Backendtest und Audit · `B/Dockerfile:10`, 34–42 · `B/Dockerfile.gpu:47–68` · `B/Dockerfile.gpu-blackwell:58–81`
- **Nachweis und Auswirkung** — Der Test installiert frei unter Python 3.11, der Audit exportiert aus dem Lock. Die Images lösen trotz kopiertem Lock mit uv pip install unter 3.10 erneut auf, GPU-Varianten ergänzen CUDA-spezifische Pakete. Damit ist die geprüfte Paketmenge nicht garantiert. Die 16 dokumentierten Ausnahmen sind kein Nachweis einer konkreten Lücke im Image.
- **Abnahme und Regression** — Abhängigkeiten je Ziel reproduzierbar auflösen und Audit mit installiertem Inventar abgleichen. CI-Probe für CPU, GPU und Blackwell mit absichtlich abweichender Version muss scheitern. Ausnahmen je Ziel begründet und überprüfbar halten.

## Monitoring, Werkzeuge und Dokumentation

### GP-062 · Monitoring wartet bei bereits beendetem Auftrag weiter

- **P2 · Fehler · T16** — `scripts/monitor_pipeline.py:88–119` main
- **Nachweis und Auswirkung** — Bei sofortigem completed blieb active_seen falsch. Mit Testuhr und drei möglichen Durchläufen erfolgten drei Messungen und drei Wartephasen. Der Standardzeitraum beträgt zwölf Stunden. Dasselbe kann nach einer ersten gescheiterten Messung eintreten.
- **Abnahme und Regression** — Nach erstem zuverlässig erkannten Endzustand beenden. Gemockte Uhr für completed, failed, cancelled, superseded und review_required beim Start sowie nach Ausfall prüfen. Genau eine letzte Messung, keine weitere Pause, aktive Jobs weiter beobachten.

### GP-063 · Dokumentierter Research-Aufruf mit PDF bricht nach Extraktion ab

- **P2 · Fehler · T19** — `scripts/research/README.md:3–13` · `scripts/research/model_workflow.py:29–33` main · `B/extract_tops.py:179–197` PdfAgendaExtractionResult, 572–687
- **Nachweis und Auswirkung** — Die CLI greift per Index auf ein Ergebnisobjekt zu. Probe mit echter Dataclass und simulierter Extraktion ergab TypeError „PdfAgendaExtractionResult object is not subscriptable“. Auch weiterleitende Altkommandos erreichen diesen Pfad.
- **Abnahme und Regression** — Über Attribute oder explizite Konvertierung lesen. Mit gültiger Einladung bis zur Ausgabedatei testen. Unvollständige oder prüfbedürftige Extraktion verständlich zurückweisen und keine irreführende Ergebnisdatei erzeugen.

### GP-064 · Research-Lock passt nicht mehr zum Nebenprojekt

- **P3 · Fehler · T17** — `scripts/research/pyproject.toml:1–15` Projekt tuiv · `scripts/research/uv.lock:3191–3220` · `scripts/research/README.md:3–13`
- **Nachweis und Auswirkung** — Sieben direkte Anforderungen im Projekt, zehn im Lock. uv lock --check bestätigt nach erfolgreicher Auflösung die drei entfernten Pakete llama-index-core, llama-index-embeddings-huggingface und pypdf2. Der empfohlene Adapter benutzt die Backend-Umgebung, daher begrenzte Auswirkung.
- **Abnahme und Regression** — Nebenprojekt eindeutig als historisch abgrenzen oder konsistent pflegen. Für jedes aktive Projekt muss der dokumentierte eingefrorene Installationsweg ohne Lockänderung funktionieren. Backend-Umgebung der Adapter klar benennen.

### GP-065 · Validierungsprogramme lehnen die lokale Compose-Vorgabe ab

- **P2 · Fehler · T06, T18, T19** — `scripts/validate_context_block.py:27–39` probe · `scripts/validate_reconstruction.py:55–61` validate · `docker-compose.yml:82` · `B/llm_config.py:209–211` uses_local_llama
- **Nachweis und Auswirkung** — Statischer Vergleich. Die Hostprüfungen in beiden Programmen enthalten ollama, localhost, Loopback und host.docker.internal, aber kein llama. Die aufgelöste Standardadresse http://llama:8080/v1 scheitert vor dem Modellabgleich. Das Backend selbst kennt diesen lokalen Dienst.
- **Abnahme und Regression** — Gemeinsame lokale Providerprüfung verwenden. Beide Programme mit synthetischem passendem Job und Compose-Host bis zur Probe führen. Externe Hosts, geänderte Identität und laufende Jobs weiterhin nach den bisherigen Schutzbedingungen ablehnen.

### GP-066 · Fachanleitungen vermischen alte und aktuelle Ergebnisverträge

- **P3 · Fehler · T01, T14, T18** — `docs/processing-modes.md:6–8`, 60 · `docs/konfiguration.md:62` · `docs/top-nummerierung.md:19–22` · `docs/agenda-assignment.md:112–117` · `docs/quality-verification.md:29`
- **Nachweis und Auswirkung** — Statisch. Die Anleitung verspricht immer Slow für neue Sitzungen, nennt Prompt v3 und lässt den eigenen Gemma-Stil aus. F/processingPreferences.ts:8–26 merkt die Wahl, B/gemma_summary.py:13 nennt v4-styles. B/extract_tops.py:281–288 nutzt den beschriebenen Textfallback nicht mehr. Die Agenda-Doku widerspricht der Mehrfachquellenregel.
- **Abnahme und Regression** — Aktuellen Vertrag und historische Beispiele datieren und trennen. Abgleich mit neuem Browserprofil, gespeicherter Fast-Präferenz, Altsitzung, eigenem Stil, strengem PDF-Schema und gemeinsamer Beratung. Die verlinkten aktiven Anleitungen müssen dieselben Ergebnisse vorhersagen.

### GP-067 · Doppelte Setup-Auswahl verdeckt unwirksame Optionen

- **P2 · Verbesserung · T04, T05, T16** — `setup.sh:130–155`, 201–207 set_local_application_images, 954, 988–994 · `setup.ps1:128–145`, 190–199 Set-LocalApplicationImages, 982, 1037–1049 · `docs/konfiguration.md:155–169`
- **Nachweis und Auswirkung** — Beide Skripte werten Build-, Tag- und Pull-Optionen aus, erzwingen beim Build anschließend lokale Images und setzen die Pull-Policy neu. Die alternative Verzweigung ist hier wirkungslos. Die Anleitung nennt für build zudem andere lokale Image-Namen. Eine erwartete Versionsbindung ist dadurch schwer vorhersehbar.
- **Abnahme und Regression** — Pro Aktion eine gemeinsame nachvollziehbare Entscheidung verwenden. Nicht unterstützte Optionen ausdrücklich kennzeichnen. Mit Docker-Double auto, true, false, explizite Tags und Pull-Policy in beiden Shells testen. Hilfe, Anleitung, ausgewählte Namen und tatsächlich ausgeführte Befehle stimmen überein.

### GP-068 · Lokale Stimmvektoren entstehen auch ohne dauerhaftes Merken

- **P2 · Verbesserung · T01, T12** — `B/transcribe.py:455–464` Aufruf extract_local_speaker_embeddings · `B/main.py:5055–5062` run_transcription · `docs/bedienung.md:81–104`
- **Nachweis und Auswirkung** — Statisch. Bei verfügbarer Einbettung werden lokale Jobvektoren vor der Prüfung von remember_speakers gespeichert. Der Schalter bezieht sich laut Anleitung auf globale Profile. Das ist keine nachgewiesene globale Speicherung, aber die zusätzliche lokale Aufbewahrung bleibt für Anwender schwer erkennbar.
- **Abnahme und Regression** — Lokale und globale Speicherung vor Upload transparent unterscheiden, nicht benötigte Vektoren vermeiden und Löschfrist regeln. Mit Fake-Vektoren für beide Schalterstellungen DB-Bestand, nachträgliche manuelle Zuordnung und Löschung nach letzter Referenz prüfen.

### GP-069 · Cluster-DNS für Frontend und Backend könnte auseinanderlaufen

- **P2 · Verdacht · T06, T18** — `k8s/frontend/deployment.yaml:23–26` NGINX_RESOLVER und NGINX_BACKEND · `app/frontend/nginx.conf:7–15`, 31–39
- **Nachweis und Auswirkung** — Im Render endet der Resolvername auf svc.k8s.test.sci.hpi.de, der Backendname auf svc.cluster.local. Ohne passende Aliasse erreicht nginx möglicherweise die API nicht, obwohl statische Seiten bereit sind. Der tatsächliche DNS-Bestand des Zielclusters ist unbekannt.
- **Abnahme und Regression** — Beide Namen im vorgesehenen Testnamespace aus einem Frontend-Pod auflösen und /health sowie eine synthetische API-Abfrage durch nginx prüfen. Bei Fehler gemeinsame Cluster-Domain parametrieren, bei Erfolg gültige Aliasse und Gegenprobe dokumentieren.

### GP-070 · Monitor misst den falschen Provider und fremde Container

- **P2 · Verbesserung · T16** — `scripts/monitor_pipeline.py:92`, 101–113 main · `docker-compose.yml:82–87`, 175–177
- **Nachweis und Auswirkung** — Die Probe rief localhost:11434/api/ps auf, obwohl der Standard llama.cpp verwendet. docker stats ohne Containerfilter erfasst auch fremde Namen und Werte. Das verfälscht Aussagen über Ressourcenbedarf und sammelt vermeidbare Betriebsdaten.
- **Abnahme und Regression** — Messung an ausgewähltes Projekt und Provider binden. Mit zwei Projekten, llama.cpp, Ollama und nicht erreichbarem Dienst testen. Keine fremden Namen in JSONL, fehlende Messwerte erkennbar, weiterhin kein Quelltext oder Fehlerinhalt.

### GP-071 · Proxy-Limit widerspricht dem kombinierten Upload

- **P2 · Fehler · T06, T18** — `scripts/gateway/nginx.conf:14–21` und `app/frontend/nginx.conf:22–28` client_max_body_size · `B/main.py:192`, 311, 3623–3634 · `docs/konfiguration.md:14`, 105
- **Nachweis und Auswirkung** — Statischer Größenvergleich. Beide Proxys begrenzen den gesamten Request auf 2050 MiB. Das Backend prüft jede Datei einzeln. Schon 2048 MiB Audio und 3 MiB Einladung überschreiten gemeinsam die Proxygrenze. Ein höheres MAX_UPLOAD_BYTES hebt diese nicht an. Gültige Einzeldateien können vor der API scheitern.
- **Abnahme und Regression** — Gesamt- und Einzelgrenzen über UI, Gateway, Clusterproxy und API abstimmen. In isoliertem nginx mit verkleinerten Testlimits Audio allein, plus PDF und multipart-Overhead knapp unter/über der Grenze testen. Unterstützte Kombinationen gelangen zur API, Ablehnung erklärt den tatsächlich überschrittenen Grenzwert.

## Prüflücken und Übergabe

| Offene Prüfung | Grund und Ersatz | Restrisiko | Nächster konkreter Nachweis |
| --- | --- | --- | --- |
| Echte Audio- und Sprecherkette | Keine Benutzeraufnahmen, Modellbestände oder Token verwendet. T01, T07 und T12 mit Doubles, Testvektoren, Wort- und Segmentfällen. | WhisperX, Alignment, Diarisierung, Stimmqualität, Gerätewechsel und realer Abbruch unter GPU-Last offen. | Auf separatem System freigegebene Mehrsprecher-Testaufnahme mit annotierten Überlappungen auf CPU und GPU durchlaufen. Wortgrenzen, Abbruch, Speicherfreigabe und Profilwirkung messen. |
| Modellqualität, Vision, lange Sitzungen | T01 und T15 mit echten Parsern, Text- und Raster-PDFs, kontrollierten Antworten und künstlichen Kontextgrenzen. Kein Download der Gewichte. | Qualität, Halluzinationen, GPU-Speicher, konkrete Providerlimits und Laufzeiten bleiben offen. Historische Qualitätsberichte ersetzen keine neue Messung. | Isoliert mit verifizierten Gewichten, LoRA und Projektor dieselben digitalen und gescannten Einladungen in beiden Modi prüfen. Sollinventar, Quellen, gemeinsame Beratung und lange Blöcke gegen Referenz und Offline-Bewerter vergleichen. |
| Absturz, Ressourcen und Langzeitbetrieb | T03, T10–13, T15 und T20 mit SQLite, Barrieren, Versionswechsel, künstlichen Ausfällen und Teilzuständen. Kein echter Stromverlust, volles Dateisystem oder 2-GiB-Dauertest. | Die Häufigkeit des in GP-035 nachgestellten Verlaufs bei realen Modellen ist unbekannt. Maximaler Speicherbedarf und Verhalten des realen Volumes sind ungemessen. | Wegwerf-Volume vor und nach jedem Publikationspunkt wieder öffnen. Worker zwischen Agenda und TOP-Publikation beenden, Zuordnung beim Wiederanlauf variieren und Quellenhashes, Revisionen, Dateien und Jobanzahl vergleichen. |
| Browser, Barrierefreiheit und Ausdruck | Chrome bei zwei Breiten, Tastaturstichproben, jsdom und Inhaltsprüfung aller drei Formate. | Kein mobiler Hardwarebrowser, Screenreader, Mehrfenster-Dauertest oder Office-Druckvergleich. Einige Navigationseffekte nur statisch geprüft. | Zwei unabhängige Browserprofile, Tab-Reihenfolge und Screenreader bei 360 px prüfen. Lange Tabellen, Umlaute, Streichungen, Zahlen, Quellen und Seitenumbrüche in einem Office-Viewer und PDF vergleichen. |
| Installation, Wiederherstellung und Cluster | T04–06, T16 und T18. Keine Installation oder Änderung laufender Container. Keine echte CA, Registry, GPU, SealedSecret-Entschlüsselung oder DNS-Abfrage im Zielcluster. | Reale Netzfreigaben, Kompatibilität der Images, Rückfall und GP-069 offen. | Zwei isolierte Compose-Projekte und einen Testnamespace mit Test-Secrets verwenden. CPU/GPU aufbauen, Gateway und Modellbereitschaft prüfen, Upgrade A → B mit erzwungenem Fehlstart zurückrollen und Backup in leerer Instanz restaurieren. |
| CI und Abhängigkeiten | Lokale Paket-, Lock-, Pfad- und Syntaxprüfungen, keine GitHub-Ausführung oder Veröffentlichung. Windows und Node 24 weichen von Linux und Node 22 ab. | Architekturspezifische Auflösung, externe Paketbewertungen, Lizenzbedingungen externer Gewichte und tatsächliche Registry-Tags bleiben offen. | In isolierter Linux-CI mit Node 22 und Python 3.11 alle Tests und die vorgesehenen Abhängigkeitsprüfungen ausführen. Images ohne Push bauen, Komponentenlisten, Nutzungsbedingungen und Tag-Ausgaben mit den gerenderten Manifesten vergleichen. |

### Reihenfolge für Phase 2

1. **Datenbestand schützen.** Mit GP-001 und GP-002 beginnen. Vor Wartungsproben GP-012, GP-045 und GP-052 berücksichtigen. Dann Lösch-, Revisions- und Startpfade GP-003 bis GP-007 zusammen mit den Browserkorrekturen prüfen.
2. **Korrekturen und Belege erhalten.** GP-010 bis GP-028 einschließlich Sprecherentscheidungen und Mehrfachquellen bearbeiten. GP-035 mit dem kontrollierten Neustart aus T20 absichern. Export, Teilergebnisse und den bereits fehlgeschlagenen Prompt-Test GP-029 bis GP-037 gegen denselben Stand prüfen.
3. **Betrieb und Auslieferung absichern.** Logging, Cache, Modellidentität, Zugriff und Wiederherstellung vor weiteren Betriebsproben prüfen. GP-069 im passenden Testnamespace klären. Alle verbliebenen IDs einschließlich Verbesserungen und P3 mit Einzelbelegen übernehmen.
4. **Integriert nachprüfen.** Die vollständige ID-Liste und Prioritätssummen mit [umsetzung.md](umsetzung.md) abgleichen, jeden Nachweis und Behebungscommit dort festhalten. T00–T20 mit den jeweiligen Regressionen wiederholen, übersprungene oder ersetzte Prüfungen weiter getrennt zählen.

**Git-Übergabe** · Der erste lokale Berichtsschritt ist `3f95012`. Den Übergabecommit in einem neuen Chat über `git log -1 --format=%H -- docs/audit/pruefung.md` am übergebenen Stand ermitteln. Die Prüfung umfasst `git status --short`, `git diff --cached --name-only`, `git diff --cached --check` und den Vergleich zu `b6fa6b2` sowie `60a7e7f`. Eigene Änderung ausschließlich `docs/audit/pruefung.md`. Gegenüber main kommen die vorher angelegten `docs/audit/README.md` und `docs/audit/umsetzung.md` hinzu. Keine Produktkorrekturen, keine Änderung des Umsetzungsberichts, kein Push. Phase 2 ist nicht begonnen.
