# Konfiguration

Die Datei `.env` im Projektordner enthält die lokalen Einstellungen. Als Vorlage dient die [mitgelieferte Beispieldatei](../.env.example).

## Voreinstellungen

| Einstellung | Standard |
| --- | --- |
| Sprachmodell | Gemma 4 31B Q4_K_M + HPI-Protokoll-LoRA, llama.cpp b11429 |
| Kontext für beide Modi | 16.384 Tokens; lange TOPs werden ohne Quellenverlust geteilt |
| Ausgabe | Protokoll bis 4.096; Agenda/PDF bis 8.192 Tokens |
| Thinking | Beide Modi aus; Slow behält unabhängige Quellenprüfungen |
| Zuordnungsblöcke | bis zu 80 Zeilen, kompaktes Antwortformat |
| Upload | jeweils bis 2 GiB Audio und Einladung, bis 4 GiB plus 1 MiB für die gesamte Anfrage |

Im Landtags-Stil schreibt der Adapter den Protokolltext mit seinem festen
Trainingsprompt. Für den eigenen Stil verwendet das Gemma-Basismodell die
persönlichen Stilvorgaben ohne LoRA. Eine
nachträgliche Absatzquellen- oder Kategorienzuordnung entfällt in beiden Modi.
Fast übernimmt den ungeprüften Entwurf im gewählten Stil. Slow prüft jeden Teil
gegen seine vollständigen Originalbeiträge und erhält den Text unverändert;
Hinweise werden separat gespeichert und exportiert. Eine abgeschlossene Prüfung
garantiert keine Fehlerfreiheit; bei Prüffehlern bleibt der Entwurf erhalten.
Vorhandene Markdown-Überschriften, Hervorhebungen und Tabellen werden in der
Leseansicht sowie in DOCX/PDF formatiert; Kopieren und Bearbeiten erhalten den Originaltext.
PDF und TOP-Zuordnung verwenden weiterhin das Basismodell ohne Adapter.
Auf 8-GB-GPUs arbeitet die CPU mit: 32 GB RAM sind vorgesehen,
die Verarbeitung kann deutlich länger dauern. [Konfiguration](llm-configuration.md).

## Updates

| Variable in `.env` | Standard im Git-Klon mit Compose | Wirkung |
| --- | --- | --- |
| `UPDATES_ENABLED` | `true` | Mit `false` sind die Suche und die Installation über den GremienPiloten gesperrt. |
| `UPDATE_AUTO_CHECK` | `true` | Mit `false` startet die Suche ausschließlich per Klick in den Einstellungen. |

Nach Änderungen an diesen Werten die Container mit derselben Compose-Konfiguration
neu erstellen. Die Installation einer gefundenen Version wird immer per Klick ausgelöst.

## Laufzeitparameter

Modelljobs benötigen persistente SQLite- und Upload-Verzeichnisse auf einem lokalen Dateisystem sowie **einen Backend-Prozess / eine Replik** (`workers=1`); eine exklusive Sperre erzwingt dies. Die gemeinsame Jobwarteschlange arbeitet seriell, unabhängig von älteren Parallelitätseinstellungen. Es gibt kein Gesamtlaufzeitlimit für Jobs. PDF-/TOP-Starts unter `/api/extract-tops/jobs` und `/api/agenda-detection/jobs` liefern Job-IDs; bisherige Endpunkte behalten ihre wartenden Antwortformate. Details zu Wiederaufnahme, Status und expliziter PDF-Bereinigung: [Dauerhafte Jobs](durable-jobs.md).

Die wichtigsten Laufzeitvariablen können in `.env` gesetzt werden.

| Variable | Beschreibung | Standard |
| --- | --- | --- |
| `HF_TOKEN` / `HUGGINGFACE_TOKEN` | HuggingFace-Token für PyAnnote, wenn Modelle nicht vorinstalliert sind | leer |
| `FRONTEND_BIND_ADDRESS` | IPv4-Bindung des Webports. [Zugriff absichern](installation.md#gremienpilot-starten), bevor eine Netzfreigabe eingerichtet wird. | `127.0.0.1` |
| `TORCH_FORCE_NO_WEIGHTS_ONLY_LOAD` | PyTorch-2.6+-Kompatibilität für WhisperX/pyannote-Checkpoints | `1` |
| `WHISPER_MODEL` | Whisper-Modell | `large-v2` |
| `WHISPER_DEVICE` | Gerät für WhisperX (`cpu`, `cuda`, `auto`) | Compose: `cpu` |
| `WHISPER_BATCH_SIZE` | Batch-Größe für Transkription | `16` |
| `WHISPER_CPU_THREADS` | CPU-Threads pro WhisperX/CTranslate2-Worker | `4` |
| `TORCH_NUM_THREADS` | optionale PyTorch-CPU-Threads, falls CPU-Server getunt wird | leer |
| `TORCH_NUM_INTEROP_THREADS` | optionale PyTorch-Inter-op-Threads | leer |
| `OMP_NUM_THREADS` / `MKL_NUM_THREADS` | optionale OpenMP/MKL-Threadlimits | leer |
| `WHISPER_LANGUAGE` | Sprache | `de` |
| `GPU_MODEL_SWITCHING` | Whisper und lokales llama.cpp abwechselnd auf einer GPU laden; erfordert einen Backend-Prozess | `false` |
| `GPU_MODEL_UNLOAD_TIMEOUT_SECONDS` | Positives, endliches Zeitlimit für die bestätigte Modell-Speicherfreigabe vor der Transkription | `120` |
| `LLM_BASE_URL` | OpenAI-kompatibler LLM-Endpunkt | Compose: `http://llama:8080/v1`, lokal: `http://localhost:8080/v1` |
| `PROTOKOLL_MODEL_DISK_GB` | Setup-Umgebungsvariable: Modell-Speicherplatzreserve in GB, keine RAM-Messung | `40` |
| `LLM_MODEL` | Modellalias für Protokoll, TOP-Zuordnung und PDF | `gemma-4-31b` |
| `LLM_PROVIDER` | `llama-cpp`, optional `ollama` oder `openai-compatible` | `llama-cpp` |
| `LLM_SUMMARY_STYLE` | Landtags-Stil mit festem Adapter-Prompt (`gemma4-lora`), eigener Stil ohne LoRA (`gemma4-custom`) oder strukturierte JSON-Zusammenfassung (`structured`) | `gemma4-lora` |
| `LLM_FAST_REASONING_EFFORT` / `LLM_SLOW_REASONING_EFFORT` | Thinking je Modus; leere Werte verwenden den Modusstandard | beide `none` |
| `LLM_THINKING_TOKENS` | Denkreserve; llama.cpp erhält zusätzlich dieses Denklimit | Gemma-Profil `0` |
| `LLM_OUTPUT_TOKENS` / `LLM_OUTPUT_PARAMETER` | Ausgabe überschreiben / externe API: `max_tokens` oder `max_completion_tokens` | leer / `max_tokens` |
| `LLM_TEMPERATURE`, `LLM_TOP_P`, `LLM_TOP_K`, `LLM_SEED` | Sampling; `top_k` für llama.cpp/Ollama | leer |
| `LLM_CONNECT_TIMEOUT_SECONDS`, `LLM_READ_TIMEOUT_SECONDS`, `LLM_TOTAL_TIMEOUT_SECONDS` | Verbindung / Inaktivität / Gesamtlimit. Gesamtwert `0` erlaubt lange Streams. | Compose `60` / `LLM_TIMEOUT_SECONDS` / `0`, Kubernetes `10` / `LLM_TIMEOUT_SECONDS` / `0` |
| `LLM_GPU_LAYERS` / `LLM_KEEP_ALIVE` | GPU-Layer beim Start von llama.cpp / optionale Ollama-Modellhaltezeit | Compose CPU `0`, GPU `12` / Ollama-Wert |
| `LLM_IMAGE_TOKENS` | Reserve je Bild; leer modellabhängig, explizit `0` verweigert Bilder | Gemma/llama.cpp `1120` |
| `LLM_TOKENIZER_PATH` / `LLM_TOKENIZER_MODEL` | Leer: mitgelieferter Gemma-Tokenizer; explizite Pfade müssen zum Modell passen | automatisch für Gemma 4/llama.cpp |
| `LLM_MODEL_REVISION` | Unveränderliche Revision des konfigurierten Modells für Cache und Wiederaufnahme. Ollama ermittelt den Digest selbst. | leer, für den mitgelieferten lokalen Gemma-Dienst gilt die geprüfte GGUF-Prüfsumme |
| `LLM_REASONING_EFFORT` / `LLM_THINKING` | Veraltete globale Schalter; die getrennten Moduseinstellungen haben Vorrang | nicht mehr für Fast/Slow verwenden |
| `LLM_TIMEOUT_SECONDS` | Gemeinsames Inaktivitätslimit bei leerem `LLM_READ_TIMEOUT_SECONDS` | Compose CPU `3600`, GPU `600`, Kubernetes `120` |
| `LLM_CHUNK_CHARS` | Chunk-Größe für lange TOP-Texte | `12000` |
| `SUMMARY_OUTPUT_TOKENS` | Ausgabebudget je Zusammenfassungs-/Prüfaufruf | `4096` |
| `SUMMARY_MODEL_ATTEMPTS` | Versuche für ungültige strukturierte Modellantworten | `2` |
| `SUMMARY_RECONCILIATION_ROUNDS` | Gezielte Modellklärung, danach konkrete Prüffragen | `2` |
| `LLM_OLLAMA_NATIVE` | Veraltete Providerwahl; `LLM_PROVIDER` hat Vorrang | leer |
| `LLM_CONTEXT_TOKENS` | Gemeinsames Eingabe-/Ausgabebudget; llama.cpp wird mit demselben Wert gestartet | `16384` |
| `LLM_CPU_THREADS` | Inferenzthreads, unabhängig von Whisper | leer, llama.cpp wählt automatisch (`--threads -1`) |
| `LLM_MAX_RETRIES` | Gemeinsame Wiederholungen vorübergehender Transportfehler | `2` |
| `LLM_CACHE_DIR` | Cache validierter Antworten; enthält vertrauliche Sitzungsdaten, leer deaktiviert | Compose: `/app/data/llm-cache` |
| `LLM_AUDIT_DIR` | Optionaler privater Diagnoseordner für Anfrage, Endergebnis und Konfigurationsstand | leer |
| `SPEAKER_EMBEDDING_ENABLED` | lokale Sprecher-Embeddings für prüfbare Matches erzeugen | `true` |
| `SPEAKER_EMBEDDING_MODEL` | primäres Embedding-Modell | `pyannote/embedding` |
| `SPEAKER_EMBEDDING_FALLBACK_MODELS` | kommagetrennte Fallback-Modelle, falls das primäre Modell nicht lädt | `pyannote/wespeaker-voxceleb-resnet34-LM` |
| `SPEAKER_MATCH_AUTO_THRESHOLD` | Schwelle für starke Sprecherprofil-Matches | `0.82` |
| `SPEAKER_MATCH_SUGGEST_THRESHOLD` | Mindestschwelle für Vorschläge | `0.72` |
| `SPEAKER_MATCH_TOP_K` | Anzahl der besten Profilreferenzen für Top-k-Matching | `3` |
| `SPEAKER_EMBEDDING_MIN_SECONDS` | Mindestmenge qualifiziertes Audio pro lokalem Sprecher | `8.0` |
| `SPEAKER_EMBEDDING_MIN_SEGMENT_SECONDS` | Mindestdauer eines Referenzsegments | `1.5` |
| `SPEAKER_EMBEDDING_MAX_SEGMENT_SECONDS` | maximale Segmentdauer vor dem Cropping | `12.0` |
| `SPEAKER_EMBEDDING_MAX_SEGMENTS` | maximale lokale Segmente pro Sprecher für die Extraktion | `8` |
| `SPEAKER_PROFILE_MAX_EMBEDDINGS_PER_MODEL` | maximale globale Referenz-Embeddings je Profil und Modell | `16` |
| `AGENDA_DETECTION_USE_LLM` | Modellgestützte TOP-Erkennung; `false` lässt technische Lücken, ohne Ersatzzuordnung | `true` |
| `AGENDA_DETECTION_TIMEOUT_SECONDS` | Veraltet; Netzwerk nutzt das gemeinsame Inaktivitätslimit | `8` |
| `AGENDA_DETECTION_CHUNK_LINES` | Zielzeilen je Detailblock; `0` plant nur nach Kontext-/Ausgabebudget | `80` |
| `AGENDA_COMPACT_ASSIGNMENTS` | Kompakte Quellenwechsel auch für Slow; unabhängige Prüfung bleibt erhalten | `true` |
| `AGENDA_OUTPUT_TOKENS` / `AGENDA_OUTPUT_TOKENS_PER_LINE` | Slow-Antwortbudget und geschätzte Ausgabereserve je Detailzeile; gemeinsame Modellgrenzen gelten zusätzlich | `8192` / `40` |
| `AGENDA_FAST_OUTPUT_TOKENS` | Maximales Antwortbudget für TOP-Verarbeitung im Fast-Modus; wird an das Kontextfenster samt Denkreserve angepasst und bei der Abschnittsplanung berücksichtigt | `8192` |
| `AGENDA_MODEL_ATTEMPTS` / `AGENDA_REPAIR_SPLIT_DEPTH` | Maximale Versuche je ungültiger Antwort / Reparaturteilungen; keine fachlichen Ersatzregeln | `2` / `3` |
| `AGENDA_SOURCE_REQUEST_ROUNDS` | Zusätzliche Runden für vom Modell angeforderte Originalquellen | `2` |
| `AGENDA_DETECTION_CHUNK_OVERLAP_LINES`, `AGENDA_DETECTION_CONTEXT_WINDOW_BEFORE/AFTER`, `AGENDA_DETECTION_GAP_REVIEW_MAX_CALLS`, `AGENDA_DETECTION_BOUNDARY_REVIEW_MAX_CALLS` | Veraltet; vollständige unabhängige Prüfung ersetzt Stichproben und heuristische Kontextfenster | – |
| `PERSISTENCE_DB_PATH` | SQLite-Pfad, [Speicherorte und Sicherung](installation.md#sicherung-und-wiederherstellung) | Compose `/app/state/sessions.sqlite3`, Kubernetes `/app/data/sessions.sqlite3`, Entwicklung `data/sessions.sqlite3` |
| `MAX_UPLOAD_BYTES` | Grenze je Datei in Byte. Die Gesamtgrenze für Multipart-Anfragen ist der doppelte Wert plus 1 MiB einschließlich Formulardaten und Headern der einzelnen Teile. | `2147483648` |
| `TRANSCRIPTION_CONCURRENCY` | Legacy-Einstellung; dauerhafte Jobs verwenden die gemeinsame serielle Warteschlange | `1` |
| `PIPELINE_CONCURRENCY` | Legacy-Einstellung; dauerhafte Jobs verwenden die gemeinsame serielle Warteschlange | `1` |
| `SUMMARY_CONCURRENCY` | Legacy-Einstellung; dauerhafte Modelljobs werden gemeinsam seriell verarbeitet | `1` |
| `MODEL_JOB_LEASE_SECONDS` / `MODEL_JOB_MAX_ATTEMPTS` | Übernahme-Lease mit Heartbeat / begrenzte Jobversuche einschließlich Neustarts | `60` / `3` |
| `LLM_LOAD_TIMEOUT_SECONDS` | Modellladen und erste Ausgabe. Danach zählt nur echte Ausgabe gegen das Inaktivitätslimit. | Compose CPU `14400`, GPU `3600`, Kubernetes `1800` |
| `MODEL_DOCUMENT_RETENTION_DAYS` | PDF-Aufbewahrung nach Abschluss/Abbruch; `0` unbegrenzt, Bereinigung nur explizit | `0` |
| `PDF_RENDER_DPI` | Auflösung jeder Originalseite; bei kleinen Schriften erhöhen | `180` |
| `PDF_MAX_PAGE_PIXELS` / `PDF_MAX_PAGES` | Harte Bild-/Dokumentgrenzen; Überschreitung schlägt sichtbar fehl, keine Seitenkürzung | `16000000` / `100` |
| `PDF_OUTPUT_TOKENS` | Gewünschtes Ausgabebudget je Extraktions-, Zusammenführungs- und Prüfaufruf; `LLM_OUTPUT_TOKENS` hat gegebenenfalls Vorrang | `8192` |
| `PDF_MODEL_ATTEMPTS` / `PDF_REVIEW_ROUNDS` | Schema-/Leerantwort-Reparaturversuche je Schritt / vollständige unabhängige Seitenprüfrunden | `3` / `3` |

Die Bildauswertung von PDF-Seiten benötigt ein bildfähiges Modell und eine
passende `LLM_IMAGE_TOKENS`-Reserve (`0` verweigert Bilder). Im lokalen
Gemma-Profil wird die Reserve automatisch gesetzt. Auch das Zusammenführen aller
Seiteninventare und die Prüfung des Gesamtergebnisses müssen in `LLM_CONTEXT_TOKENS`
passen; überschrittene Budgets führen zu einem sichtbaren Fehler. Es gibt keine
Text-Heuristik und keine Ersatzagenda aus dem Transkript bei vorgesehenem PDF.
Ohne PDF kann die PDF-Erkennung ausgeschaltet und das Transkript verwendet werden.
Original-PDF, SHA-256, Seitenbilder, unveränderter Textlayer, Modellversuche und
Prüfungen bleiben im privaten Upload-/Job-Speicher. Ergebnisse enthalten zusätzlich
strukturierte Einträge mit IDs, Unterordnung und Seitenquellen; die bisherige
`tops`-Liste und manuelle Bearbeitung bleiben erhalten. Quellen sind in der Sitzung
verlinkt. Details und Grenzen: [PDF-Auswertung](pdf-extraction.md).

Weitere Optionen stehen in der [Beispieldatei für die Konfiguration](../.env.example). In Docker Compose sollte
`LLM_BASE_URL` normalerweise nicht gesetzt werden; der Backend-Container nutzt
dann automatisch den internen llama.cpp-Service. Ein `localhost`-Wert ist nur für
lokale Backend-Entwicklung außerhalb von Docker sinnvoll. Externe
OpenAI-kompatible Endpunkte müssen explizit mit vollständiger `/v1`-URL
konfiguriert werden.

Eingabe, Zusatzkontext und Ausgabe werden gemeinsam budgetiert; zu große
Abschnitte werden geteilt, Kürzungen und unvollständige Antworten als Fehler
behandelt. Reparaturen und Quellenprüfungen haben eigene, begrenzte Aufrufbudgets.
Modell- und Adapterrevision, Prompts und Quellen gehen in die Cache- und Jobversion ein.
Änderungen erfordern neue Jobs; bestehende Sitzungsdaten bleiben erhalten.

Details zu Providerverträgen, Tokenzählung und Migration: [Modellkonfiguration](llm-configuration.md).
Das Modellfeld im Browser für das lokale Profil leer lassen. Der feste
Adapter-Prompt steht in `app/backend/prompt_gemma.txt`. Die Vorgabe für
`gemma4-custom` wird als `custom_summary_prompt` gespeichert. Der ältere allgemeine
Zusammenfassungsprompt gilt nur für `structured`. Externe Modellnamen benötigen
einen passenden Dienst und eine eigene verifizierte Revision. Eine abweichende
Modellwahl im Browser übernimmt die lokale Gemma-Prüfsumme nicht.

### LLM-Nutzung für automatische TOP-Zuordnung

`AGENDA_DETECTION_USE_LLM=true` aktiviert die LLM-Zuordnung. API-Aufrufe können
mit `use_llm` bzw. `agenda_use_llm` den Serverstandard überschreiben;
PDF-Extraktion und Zusammenfassungen sind davon unabhängig.
Für CPU-Betrieb die Zeitlimits je Aufruf ausreichend hoch setzen.
Unsicherheiten und Fehler bleiben getrennt sichtbar. **Slow** prüft bekannte
und erkannte Agenden unabhängig. **Fast** verwendet einen einzigen Durchlauf
ohne zweite fachliche Prüfung. Technische Vollständigkeit und Modellübereinstimmung
beweisen keine fachliche Richtigkeit. Gemeinsame Beratungen und TOP-Status werden
quellengebunden in den Sitzungsvorschlägen gespeichert. Weitere Einstellungen
stehen in der Konfigurationstabelle und in `.env.example`.

## Setup-Variablen

| Variable | Bedeutung | Standard |
| --- | --- | --- |
| `PROTOKOLL_BUILD_LOCAL` | Setup baut lokal. Zulässig sind `auto` und `true`. | `auto` |
| `PROTOKOLL_PRECACHE_MODELS` | Mit `1` Modelle beim lokalen Build vorladen. Erfordert `HF_TOKEN`. | `0` |
| `PROTOKOLL_BUILD_NO_CACHE` | Docker-Build ohne Cache erzwingen | `false` |
| `PROTOKOLL_PULL_POLICY` | Setup lädt fehlende Laufzeit-Images mit `--pull missing`. | `missing` |

`build` und die Erstinstallation verwenden `gremienpilot-frontend:gemma4-lora`
sowie `gremienpilot-backend:gemma4-lora` (CPU) oder
`gremienpilot-backend:gpu-gemma4-lora` (GPU). Ein `start` vorhandener Container
behält deren Images. Bei `PROTOKOLL_BUILD_LOCAL=false`, `PROTOKOLL_IMAGE_TAG`,
eigenen App-Image-Namen oder den Pull-Regeln `always` und `never` bricht das
Setup vor dem Neubau ab. Für eigene Images die vollständigen Referenzen inklusive
Tag über `FRONTEND_IMAGE`, `BACKEND_IMAGE` und `BACKEND_GPU_IMAGE` setzen und
Compose direkt mit der gewünschten `--pull`-Option verwenden.

Für das Vorladen übergibt das Setup `HF_TOKEN` aus der Umgebung oder `.env`
als BuildKit-Secret an das Backend. Die lokale Datei `.certs/custom-ca.crt`
bindet es für App- und Konverter-Builds ein, sofern vorhanden. Bei direktem
`docker compose build` für Vorladen `HF_TOKEN` in der Prozessumgebung setzen,
`PROTOKOLL_PRECACHE_MODELS=1` wählen und eine eigene CA bei Bedarf mit
`CUSTOM_CA_FILE=./.certs/custom-ca.crt` angeben. Keine Schlüssel als Build-Argument
übergeben.
