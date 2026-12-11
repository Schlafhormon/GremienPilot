# GremienPilot

<p align="center">
  <img src="app/frontend/public/gremienpilot-icon.svg" alt="GremienPilot Icon" width="144">
</p>

GremienPilot ist eine Webanwendung zur automatischen Transkription,
Sprechererkennung, TOP-Zuordnung, Zusammenfassung und Protokollerstellung aus
Audioaufnahmen kommunaler Sitzungen.

Dieses Repository ist ein weiterentwickelter Fork der ursprünglichen
Protokollierungsassistenz. Die Weiterentwicklung wird durch die **Stadt Doberlug-Kirchhain** vorangetrieben.

<p align="center">
  <img src="app/frontend/public/logos/keule-icon.svg" alt="Keule-Services Logo" height="64">
  &nbsp;&nbsp;&nbsp;&nbsp;
  <img src="app/frontend/public/logos/Logo-jpeg_4c.jpg" alt="Stadt Doberlug-Kirchhain Logo" height="72">
</p>

## Was bietet GremienPilot?

- End-to-End-Pipeline vom Audio-Upload bis zur prüfbaren Protokollvorlage
- automatische Sprecherdiarisierung mit lokalen Sprecherprofilen
- automatische Sprecher-Wiedererkennung mit Opt-in, Profilvorschlägen und manueller Bestätigung
- Verwaltung gespeicherter Sprecherprofile inklusive Umbenennen, Archivieren und Löschen gespeicherter Embeddings
- automatische TOP-Erkennung und Segmentierung aus Transkript und optionaler PDF-Einladung
- PDF-Upload zur Extraktion von Tagesordnungspunkten
- Review-Oberfläche für unsichere TOP-Grenzen, Sprecherzuordnungen und Zusammenfassungen
- editierbares Transkript mit Zusammenführen/Splitten von Zeilen und Segmenten
- sitzungsübergreifende Persistenz in SQLite inklusive Sitzungswiederherstellung
- Export als DOCX, PDF oder TXT mit Metadaten, Sprecherliste, Transkript-Auszug und Generierungshinweis
- lokales Docker-Setup mit CPU- oder optionalem NVIDIA-GPU-Betrieb

## Einblicke in die Anwendung

Die Screenshots zeigen den Ablauf anhand einer fiktiven Sitzung des
Mobilitätsausschusses. Ein Klick auf ein Bild öffnet die Vollansicht.

<table>
  <tr>
    <td valign="top" width="50%">
      <strong>1. Sitzung starten</strong><br>
      Audioaufnahme und optional die Einladung als PDF auswählen.<br>
      <a href="docs/screenshots/gremienpilot%20start.png">
        <img src="docs/screenshots/gremienpilot%20start.png" alt="Neue Sitzung mit ausgewählter Aufnahme und PDF-Einladung" width="100%">
      </a>
    </td>
    <td valign="top" width="50%">
      <strong>2. Transkript prüfen</strong><br>
      Sprechernamen prüfen und Wortbeiträge dem passenden TOP zuordnen.<br>
      <a href="docs/screenshots/transkript-pruefen.png">
        <img src="docs/screenshots/transkript-pruefen.png" alt="Tagesordnung neben farbig zugeordneten Transkriptzeilen und eingeklappten Prüfhinweisen" width="100%">
      </a>
    </td>
  </tr>
  <tr>
    <td valign="top" width="50%">
      <strong>3. Protokoll exportieren</strong><br>
      Den Entwurf mit dem Originaltranskript abgleichen und als DOCX, PDF oder TXT exportieren.<br>
      <a href="docs/screenshots/gremienpilot%20ende.png">
        <img src="docs/screenshots/gremienpilot%20ende.png" alt="Protokollentwurf zum Schulweg neben den zugehörigen Wortbeiträgen, darunter die drei Exportformate" width="100%">
      </a>
    </td>
    <td valign="top" width="50%">
      <strong>Sitzungsverlauf</strong><br>
      Gespeicherte Sitzungen suchen, nach Bearbeitungsstand filtern und erneut öffnen.<br>
      <a href="docs/screenshots/sitzungsverlauf.png">
        <img src="docs/screenshots/sitzungsverlauf.png" alt="Sitzungsverlauf mit Suchfeld, Statusfilter und drei Beispielsitzungen" width="100%">
      </a>
    </td>
  </tr>
</table>

## Typischer Ablauf

1. Audioaufnahme hochladen.
2. Optional PDF-Einladung hochladen oder TOPs manuell eingeben.
3. Optional "Sprecher dauerhaft merken" aktivieren, wenn Sprecherprofile für künftige Sitzungen genutzt werden sollen.
4. "Automatisch verarbeiten" starten.
5. Erkannte TOP-Segmente, Sprecher und unsichere Stellen prüfen und bei Bedarf korrigieren.
6. Zusammenfassungen je TOP prüfen. Änderungen an Sprechernamen und TOP-Titeln
   werden ohne LLM übernommen. Inhaltlich betroffene TOPs können bestätigt,
   manuell bearbeitet oder selektiv neu generiert werden.
7. Protokoll mit Sitzungsmetadaten als DOCX, PDF oder TXT exportieren.

Bei aktivierter LLM-Zuordnung und bekannter Agenda werden alle Transkriptzeilen
mit stabilen Zeilen- und TOP-Identitäten verarbeitet, auch über öffentliche und
nichtöffentliche Abschnitte hinweg. Erst danach entstehen die TOP-Zusammenfassungen.
Begrenzte Reparaturen und ein Cache vermeiden unnötige Neuberechnungen;
fachliche Unsicherheiten und technische Ausfälle bleiben zur Prüfung sichtbar.

## Fast und Slow pro Sitzung

Auf der Startseite lässt sich der Modus unter **Verarbeitungseinstellungen** wählen.
Der Browser merkt sich die Auswahl für neue Sitzungen. **Slow** ist voreingestellt
und behält die unabhängigen Modellprüfungen bei.
Für Gemma-LoRA wird der unveränderte Protokollentwurf zweimal direkt gegen das
Originaltranskript geprüft; Prüfhinweise stehen getrennt vom Text. **Fast** verarbeitet
PDF, TOP-Zuordnung und Zusammenfassungen ohne zusätzliche inhaltliche Modellprüfung.
Die Ergebnisse entstehen mit weniger Modellaufrufen und können ungenauer sein.

Die Auswahl wird mit der Sitzung gespeichert und gilt auch für spätere
TOP-Neuzuordnungen und einzelne Neuzusammenfassungen. Während laufender Arbeiten
ist der Schalter gesperrt. Ein Wechsel gilt für neue Berechnungen. Vorhandene
Ergebnisse behalten ihren Prüfstand. Nach der Verarbeitung und beim erneuten
Öffnen beginnt die Prüfung bei Transkript, Sprechernamen und TOP-Zuordnungen.
Über **Zum Protokoll** geht es weiter zum Entwurf. Oberfläche und Export
kennzeichnen bei Fast-Läufen die fehlende Inhaltsprüfung.

Technische Format-, Quellen-ID- und Vollständigkeitskontrollen bleiben erhalten.
Transkription, Modellwahl und die gemeinsame Jobwarteschlange verwenden weiterhin
die vorhandene Konfiguration. Eine feste Laufzeitersparnis ist daher nicht garantiert.
Details zu API, Speicherung und Abläufen: [Verarbeitungsmodi](docs/processing-modes.md).

## Gemeinsamer Sitzungsverlauf

Alle Sitzungen werden serverseitig in SQLite gespeichert und sind innerhalb der
Anwendung nicht an einen bestimmten Browser gebunden. Der gemeinsame Verlauf ist
über den Button **Verlauf** im Kopfbereich oder direkt unter
`http://localhost:3000/sessions` erreichbar. Eine konkrete Sitzung kann außerdem
über `/sessions/<session_id>` direkt geöffnet und als Link weitergegeben werden.

Der Verlauf bietet Suche, Statusfilter und eine kompakte Übersicht über TOPs,
Transkript, Zusammenfassungen und verfügbares Audio. Geöffnete Sitzungen können
von allen Besuchern der Anwendung bearbeitet und exportiert werden. Wenn zwei
Browser dieselbe Sitzung gleichzeitig bearbeiten, verhindert eine
Revisionsprüfung, dass ein neuerer Stand unbemerkt überschrieben wird.

Die Anwendung selbst enthält keine Benutzer- oder Rechteverwaltung. Der Zugriff
auf Verlauf, Transkripte, Audio und Bearbeitungsfunktionen muss daher auf
Infrastrukturebene auf den vorgesehenen internen Personenkreis beschränkt werden.

Wenn keine TOPs angegeben werden, kann die Anwendung ein gesamtes Gespräch als
einen Gesamt-TOP zusammenfassen.

## Systemanforderungen

| Anforderung | Minimum | Empfohlen |
| --- | --- | --- |
| Betriebssystem | Windows 10/11, macOS 11+, Linux | Windows/Linux für GPU |
| Docker | Docker Desktop oder Docker Engine mit Compose | aktuelle Docker-Version |
| RAM | modell- und kontextabhängig | 32 GB für lange lokale Sitzungen als Ausgangspunkt; Modell, Kontext und Transkription teilen sich den Speicher |
| Speicherplatz | Images, Modellgewichte und Audiodaten | Reserve für weitere Modelle und Sitzungen |
| Internet | für Installation, Images und Modell-Downloads | stabile Verbindung |
| GPU | optional | NVIDIA-GPU mit Container Toolkit |

Für die lokale Transkription nutzt das Backend WhisperX und PyAnnote. Wenn die
Modelle nicht im Docker-Image vorinstalliert sind, wird für die PyAnnote-
Diarisierung ein HuggingFace-Token über `HF_TOKEN` benötigt.

## Installation

### 1. Repository beziehen

```bash
git clone https://github.com/Schlafhormon/GremienPilot.git
cd GremienPilot
```

Alternativ kann das Repository als ZIP von GitHub heruntergeladen und entpackt
werden.

### 2. Docker installieren und starten

Installieren Sie Docker Desktop bzw. Docker Engine mit Docker Compose:

- Windows: https://docs.docker.com/desktop/install/windows-install/
- macOS: https://docs.docker.com/desktop/install/mac-install/
- Linux: https://docs.docker.com/desktop/install/linux-install/

Starten Sie Docker, bevor Sie das Setup ausführen.

### 3. Optional `.env` anlegen

Das Setup legt `.env` automatisch an, falls sie fehlt. **Modell, Kontext und
Tokenbudgets sind für lange Sitzungen voreingestellt.** Bestehende `.env`-Dateien
werden nicht überschrieben. Wenn Sie lokale Images ohne
vorinstallierte Modelle verwenden, setzen Sie für die Sprecherdiarisierung einen
HuggingFace-Token:

```bash
test -e .env || cp .env.example .env
# In .env setzen:
# HF_TOKEN=hf_...
```

Unter PowerShell:

```powershell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
# Danach .env bearbeiten und HF_TOKEN setzen, falls erforderlich.
```

### 4. Setup bauen und starten

Windows:

```powershell
.\setup.ps1
```

macOS/Linux:

```bash
chmod +x ./setup.sh
./setup.sh
```

Beim ersten Start prüft das Setup Docker, erkennt optional eine NVIDIA-GPU, baut lokale
Docker-Images aus diesem Branch und startet Frontend, Backend und llama.cpp per
Docker Compose. Für Gemma 4 31B Q4_K_M, Bildprojektor und den
[HPI-Protokoll-LoRA](https://huggingface.co/aihpi/gemma-4-31b-protokoll) stellt es
Python 3.12 und Git automatisch in einem separaten Docker-Image bereit.
Eine Python-Installation auf dem Host ist nicht erforderlich. Die Modellgewichte
umfassen ca. 20 GB Download; für das Konverter-Image sind zusätzlich ungefähr 3 GB
Speicher eingeplant. Der passende Tokenizer wird beim Image-Bau mitgeliefert.
Vorhandene Container werden mit `start` ohne Neubau gestartet. Nach Code- oder
Konfigurationsänderungen baut `setup.ps1 build` beziehungsweise `./setup.sh build`
neu; Modell-Volumes bleiben standardmäßig erhalten.

Die Standardwerte im Überblick:

| Einstellung | Standard |
| --- | --- |
| Sprachmodell | Gemma 4 31B Q4_K_M + HPI-Protokoll-LoRA, llama.cpp b11429 |
| Kontext für beide Modi | 16.384 Tokens; lange TOPs werden ohne Quellenverlust geteilt |
| Ausgabe | Protokoll bis 4.096; Agenda/PDF bis 8.192 Tokens |
| Thinking | Beide Modi aus; Slow behält unabhängige Quellenprüfungen |
| Zuordnungsblöcke | bis zu 80 Zeilen, kompaktes Antwortformat |
| Audio-Upload | bis zu 2 GiB |

Der Adapter schreibt den Protokolltext mit seinem festen Trainingsprompt. Eine
nachträgliche Absatzquellen- oder Kategorienzuordnung entfällt in beiden Modi.
Fast übernimmt ausschließlich den ungeprüften LoRA-Entwurf. Slow prüft jeden Teil
gegen seine vollständigen Originalbeiträge und erhält den Text unverändert;
Hinweise werden separat gespeichert und exportiert. Eine abgeschlossene Prüfung
garantiert keine Fehlerfreiheit; bei Prüffehlern bleibt der Entwurf erhalten.
Vorhandene Markdown-Überschriften, Hervorhebungen und Tabellen werden in der
Leseansicht sowie in DOCX/PDF formatiert; Kopieren und Bearbeiten erhalten den Originaltext.
PDF und TOP-Zuordnung verwenden weiterhin das Basismodell ohne Adapter.
Auf 8-GB-GPUs arbeitet die CPU mit: 32 GB RAM sind vorgesehen,
die Verarbeitung kann deutlich länger dauern. [Konfiguration](docs/llm-configuration.md).

Nach erfolgreichem Start ist die Anwendung erreichbar unter:

```text
http://localhost:3000
```

Parallele Installationen können `FRONTEND_PORT`, `BACKEND_PORT` und `LLAMA_PORT` in `.env` anpassen.

Für spätere Starts ohne Neubau verwenden Sie:

```powershell
.\setup.ps1 start
```

oder unter macOS/Linux:

```bash
./setup.sh start
```

## Setup-Befehle

| Befehl | Windows | macOS/Linux |
| --- | --- | --- |
| Lokale Images bauen und Container neu erstellen | `.\setup.ps1 build` | `./setup.sh build` |
| Starten; beim ersten Mal automatisch installieren | `.\setup.ps1 start` oder `.\setup.ps1` | `./setup.sh start` oder `./setup.sh` |
| Stoppen, Container behalten | `.\setup.ps1 stop` | `./setup.sh stop` |
| Stoppen und Container entfernen | `.\setup.ps1 remove` | `./setup.sh remove` |
| Status prüfen | `.\setup.ps1 status` | `./setup.sh status` |
| Neustart | `.\setup.ps1 restart` | `./setup.sh restart` |
| Logs anzeigen | `.\setup.ps1 logs` | `./setup.sh logs` |
| Daten löschen und neu starten | `.\setup.ps1 cleanup` | `./setup.sh cleanup` |

Nach Änderungen im Repository führen Sie `build` aus. Das baut Frontend und
Backend neu, entfernt vorhandene Container automatisch und erstellt die Container
neu. Die Modell-Volumes bleiben
standardmäßig erhalten; fehlende Modelle oder Modelle, die sich durch geänderte
Konfiguration ergeben, werden beim Start nachgeladen. Nur wenn Sie die Frage zum
Behalten der Modell-Volumes ausdrücklich mit `n` beantworten, werden die Modelle
gelöscht und anschließend erneut heruntergeladen.

Wenn Sie nur eine vorhandene Installation starten möchten, verwenden Sie
`start`. Dieser Befehl baut keine Images und meldet einen Fehler, wenn noch keine
Container existieren.

Wichtige Setup-Variablen:

| Variable | Bedeutung | Standard |
| --- | --- | --- |
| `PROTOKOLL_BUILD_LOCAL` | lokale Images aus diesem Repository bauen (`auto`, `true`, `false`) | `auto` |
| `PROTOKOLL_PRECACHE_MODELS` | ML-Modelle beim lokalen Build vorladen | `0` |
| `PROTOKOLL_BUILD_NO_CACHE` | Docker-Build ohne Cache erzwingen | `false` |
| `PROTOKOLL_IMAGE_TAG` | veröffentlichte App-Images auf einen Release-Tag pinnen | leer |
| `PROTOKOLL_PULL_POLICY` | Pull-Verhalten für Images (`missing`, `always`, `never`) | `missing` |
| `FRONTEND_IMAGE`, `BACKEND_IMAGE`, `BACKEND_GPU_IMAGE` | explizite Image-Referenzen verwenden | leer |

`build` verwendet immer die lokalen Image-Namen
`ki-protokollierung-frontend:local`, `ki-protokollierung-backend:local` bzw.
`ki-protokollierung-backend:gpu-local`. Die Image-Variablen sind vor allem für
manuelle Compose-Aufrufe oder veröffentlichte Images relevant.

## Datenschutz und Sprecherprofile

Die Anwendung verarbeitet Audio, Transkripte, TOPs, Zusammenfassungen und
Sprecherinformationen lokal in der Docker-Umgebung. Persistente Daten liegen in:

- `./data/sessions.sqlite3` für Sitzungen, Jobs, TOPs, Zuordnungen, Sprecherprofile und Export-Metadaten
- `./uploads` für gespeicherte Audiodateien zur Wiedergabe und Sitzungswiederherstellung
- `data/gemma4/` für lokale Gemma-Gewichte und Adapter
- Docker-Volumes `backend_hf_cache` und `backend_torch_cache` für lokal geladene WhisperX-, HuggingFace- und Torch-Modelle

Das dauerhafte Merken von Sprechern ist standardmäßig ausgeschaltet. Ohne Opt-in
werden keine globalen Sprecherprofile vorgeschlagen oder automatisch dauerhaft
gespeichert. Lokale Sprecher können weiterhin nur für die aktuelle Sitzung
benannt werden.

Dauerhafte Sprecherprofile und globale Embeddings entstehen erst nach einer
ausdrücklichen Aktion, zum Beispiel:

- "Sprecher dauerhaft merken" aktivieren
- "Vorschlag übernehmen"
- "Neues Profil merken"
- "Bestehendem Profil zuordnen"

In der Sprecherprüfung können Profile umbenannt, archiviert und gespeicherte
Embeddings gelöscht werden. Archivierte Profile werden standardmäßig nicht mehr
für Vorschläge verwendet.

Für dauerhafte Profile werden keine Roh-Audiodaten gespeichert. Nach einer
expliziten Bestätigung werden nur qualitätsgefilterte Segment-Embeddings aus
nicht überlappenden, ausreichend langen Sprecherabschnitten übernommen. Pro
Profil und Embedding-Modell bleibt die Anzahl begrenzt; beim Matching werden
mehrere Referenzen inklusive Profilmittel verglichen. Falls kein Vorschlag
entsteht, liefert die Sprecherprüfung Diagnosegründe wie fehlende
Profil-Embeddings, zu wenig Sprecher-Audio, ein nicht verfügbares
Embedding-Modell oder Scores unterhalb des Schwellwerts.

`pyannote/embedding` ist ein gated HuggingFace-Modell. Der verwendete
`HF_TOKEN` oder `HUGGINGFACE_TOKEN` muss Leserechte haben und die Nutzungsbedingungen auf der
Modellseite müssen akzeptiert sein. Wenn dieses Modell nicht geladen werden
kann, versucht das Backend standardmäßig
`pyannote/wespeaker-voxceleb-resnet34-LM` als Fallback. Bereits manuell
zugeordnete Profile ohne Embeddings können in der Sprecherprüfung über
"Embeddings nachholen" nachträglich befüllt werden, sofern die Audiodatei noch
vorhanden ist.

Der Laufzeitstatus ist unter `/api/speaker-embeddings/diagnostics` sichtbar.
Mit `?session_id=<id>` zeigt der Endpoint zusätzlich lokale Sprecher pro
Sitzung, qualifizierte Sekunden, Segmentfilterung, lokale
`job_speaker_embeddings`, globale `speaker_embeddings` und Counts pro Profil.

## Konfiguration

Modelljobs benötigen persistente SQLite- und Upload-Verzeichnisse auf einem lokalen Dateisystem sowie **einen Backend-Prozess / eine Replik** (`workers=1`); eine exklusive Sperre erzwingt dies. Die gemeinsame Jobwarteschlange arbeitet seriell, unabhängig von älteren Parallelitätseinstellungen. Es gibt kein Gesamtlaufzeitlimit für Jobs. PDF-/TOP-Starts unter `/api/extract-tops/jobs` und `/api/agenda-detection/jobs` liefern Job-IDs; bisherige Endpunkte behalten ihre wartenden Antwortformate. Details zu Wiederaufnahme, Status und expliziter PDF-Bereinigung: [Dauerhafte Jobs](docs/durable-jobs.md).

Die wichtigsten Laufzeitvariablen können in `.env` gesetzt werden.

| Variable | Beschreibung | Standard |
| --- | --- | --- |
| `HF_TOKEN` / `HUGGINGFACE_TOKEN` | HuggingFace-Token für PyAnnote, wenn Modelle nicht vorinstalliert sind | leer |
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
| `LLM_SUMMARY_STYLE` | Fester Adapter-Prompt (`gemma4-lora`) oder bisherige JSON-Zusammenfassung (`structured`) | `gemma4-lora` |
| `LLM_FAST_REASONING_EFFORT` / `LLM_SLOW_REASONING_EFFORT` | Thinking je Modus; leere Werte verwenden den Modusstandard | beide `none` |
| `LLM_THINKING_TOKENS` | Denkreserve; llama.cpp erhält zusätzlich dieses Denklimit | Gemma-Profil `0` |
| `LLM_OUTPUT_TOKENS` / `LLM_OUTPUT_PARAMETER` | Ausgabe überschreiben / externe API: `max_tokens` oder `max_completion_tokens` | leer / `max_tokens` |
| `LLM_TEMPERATURE`, `LLM_TOP_P`, `LLM_TOP_K`, `LLM_SEED` | Sampling; `top_k` für llama.cpp/Ollama | leer |
| `LLM_CONNECT_TIMEOUT_SECONDS`, `LLM_READ_TIMEOUT_SECONDS`, `LLM_TOTAL_TIMEOUT_SECONDS` | Verbindung / Inaktivität / Gesamtlimit; Gesamtwert `0` erlaubt lange Streams | `10` / Legacy-Alias / `0` |
| `LLM_GPU_LAYERS` / `LLM_KEEP_ALIVE` | GPU-Layer (`0`: CPU; llama.cpp beim Start) / optionale Ollama-Modellhaltezeit | `12` / Ollama-Wert |
| `LLM_IMAGE_TOKENS` | Reserve je Bild; leer modellabhängig, explizit `0` verweigert Bilder | Gemma/llama.cpp `1120` |
| `LLM_TOKENIZER_PATH` / `LLM_TOKENIZER_MODEL` | Leer: mitgelieferter Gemma-Tokenizer; explizite Pfade müssen zum Modell passen | automatisch für Gemma 4/llama.cpp |
| `LLM_MODEL_REVISION` | Unveränderliche Modellrevision für Cache; Ollama nutzt Digest | SHA-256 der Q4_K_M-Datei |
| `LLM_REASONING_EFFORT` / `LLM_THINKING` | Veraltete globale Schalter; die getrennten Moduseinstellungen haben Vorrang | nicht mehr für Fast/Slow verwenden |
| `LLM_TIMEOUT_SECONDS` | Veralteter Alias für das gemeinsame Lese-/Inaktivitätslimit | `120` |
| `LLM_CHUNK_CHARS` | Chunk-Größe für lange TOP-Texte | `12000` |
| `SUMMARY_OUTPUT_TOKENS` | Ausgabebudget je Zusammenfassungs-/Prüfaufruf | `4096` |
| `SUMMARY_MODEL_ATTEMPTS` | Versuche für ungültige strukturierte Modellantworten | `2` |
| `SUMMARY_RECONCILIATION_ROUNDS` | Gezielte Modellklärung, danach konkrete Prüffragen | `2` |
| `LLM_OLLAMA_NATIVE` | Veraltete Providerwahl; `LLM_PROVIDER` hat Vorrang | leer |
| `LLM_CONTEXT_TOKENS` | Gemeinsames Eingabe-/Ausgabebudget; llama.cpp wird mit demselben Wert gestartet | `16384` |
| `LLM_CPU_THREADS` | Inferenzthreads, unabhängig von Whisper | llama.cpp: `12` |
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
| `PERSISTENCE_DB_PATH` | SQLite-Pfad im Backend-Container | `/app/data/sessions.sqlite3` |
| `MAX_UPLOAD_BYTES` | maximale Uploadgröße | `2147483648` |
| `TRANSCRIPTION_CONCURRENCY` | Legacy-Einstellung; dauerhafte Jobs verwenden die gemeinsame serielle Warteschlange | `1` |
| `PIPELINE_CONCURRENCY` | Legacy-Einstellung; dauerhafte Jobs verwenden die gemeinsame serielle Warteschlange | `1` |
| `SUMMARY_CONCURRENCY` | Legacy-Einstellung; dauerhafte Modelljobs werden gemeinsam seriell verarbeitet | `1` |
| `MODEL_JOB_LEASE_SECONDS` / `MODEL_JOB_MAX_ATTEMPTS` | Übernahme-Lease mit Heartbeat / begrenzte Jobversuche einschließlich Neustarts | `60` / `3` |
| `LLM_LOAD_TIMEOUT_SECONDS` | Modellladen/erste Ausgabe; danach zählt nur echte Ausgabe gegen das Lese-Inaktivitätslimit | `1800` |
| `MODEL_DOCUMENT_RETENTION_DAYS` | PDF-Aufbewahrung nach Abschluss/Abbruch; `0` unbegrenzt, Bereinigung nur explizit | `0` |
| `PDF_RENDER_DPI` | Auflösung jeder Originalseite; bei kleinen Schriften erhöhen | `180` |
| `PDF_MAX_PAGE_PIXELS` / `PDF_MAX_PAGES` | Harte Bild-/Dokumentgrenzen; Überschreitung schlägt sichtbar fehl, keine Seitenkürzung | `16000000` / `100` |
| `PDF_OUTPUT_TOKENS` | Gewünschtes Ausgabebudget je Extraktions-, Zusammenführungs- und Prüfaufruf; `LLM_OUTPUT_TOKENS` hat gegebenenfalls Vorrang | `8192` |
| `PDF_MODEL_ATTEMPTS` / `PDF_REVIEW_ROUNDS` | Schema-/Leerantwort-Reparaturversuche je Schritt / vollständige unabhängige Seitenprüfrunden | `3` / `3` |

PDF-Auswertung benötigt ein bildfähiges Modell und eine passende, explizit gesetzte
`LLM_IMAGE_TOKENS`-Reserve (`0` verweigert Bilder). Auch das Zusammenführen aller
Seiteninventare und die Prüfung des Gesamtergebnisses müssen in `LLM_CONTEXT_TOKENS`
passen; überschrittene Budgets führen zu einem sichtbaren Fehler. Es gibt keine
Text-Heuristik und keine Ersatzagenda aus dem Transkript bei vorgesehenem PDF.
Ohne PDF kann die PDF-Erkennung ausgeschaltet und das Transkript verwendet werden.
Original-PDF, SHA-256, Seitenbilder, unveränderter Textlayer, Modellversuche und
Prüfungen bleiben im privaten Upload-/Job-Speicher. Ergebnisse enthalten zusätzlich
strukturierte Einträge mit IDs, Unterordnung und Seitenquellen; die bisherige
`tops`-Liste und manuelle Bearbeitung bleiben erhalten. Quellen sind in der Sitzung
verlinkt. Details und Grenzen: [PDF-Auswertung](docs/pdf-extraction.md).

Weitere Optionen stehen in `.env.example`. In Docker Compose sollte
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

Details zu Providerverträgen, Tokenzählung und Migration: [Modellkonfiguration](docs/llm-configuration.md).
Das Modellfeld im Browser für dieses Profil leer lassen. Der Adapter-Prompt ist fest;
gespeicherte eigene Zusammenfassungsprompts gelten nur für `structured`.

### LLM-Nutzung für automatische TOP-Zuordnung

`AGENDA_DETECTION_USE_LLM=true` aktiviert die LLM-Zuordnung. API-Aufrufe können
mit `use_llm` bzw. `agenda_use_llm` den Serverstandard überschreiben;
PDF-Extraktion und Zusammenfassungen sind davon unabhängig.
Für CPU-Betrieb die Timeouts ausreichend hoch setzen: Sie gelten je Aufruf.
Unsicherheiten und Fehler bleiben getrennt sichtbar. Bekannte und erkannte Agenden erhalten eine vollständige unabhängige Modellprüfung; technische Vollständigkeit und Modellübereinstimmung beweisen keine fachliche Richtigkeit. Gemeinsame Beratungen und TOP-Status werden quellengebunden in den Sitzungsvorschlägen gespeichert. Weitere Einstellungen
stehen in der Konfigurationstabelle und in `.env.example`.

## GPU-Modus

Für NVIDIA-GPUs unter Windows oder Linux:

1. NVIDIA-Treiber installieren.
2. NVIDIA Container Toolkit installieren.
3. Docker neu starten.
4. Setup ausführen und GPU-Modus auswählen, wenn das Skript danach fragt.

`docker-compose.gpu.yml` stellt Backend und llama.cpp die NVIDIA-GPU bereit.
Für GPU-Transkription `WHISPER_DEVICE=cuda` in `.env` setzen; der Wert hat
Vorrang vor dem GPU-Override. macOS unterstützt diesen NVIDIA-GPU-Modus nicht.

Bei knappem Grafikspeicher aktiviert `GPU_MODEL_SWITCHING=true` den automatischen
Wechsel: llama.cpp gibt nach 30 Sekunden Leerlauf Modell und Kontextcache frei.
Whisper wartet auf diese Freigabe und entlädt seine Modelle danach ebenfalls.
Das erfordert einen Backend-Prozess und einen dedizierten lokalen Modelldienst.
Das Nachladen benötigt zusätzliche Zeit. Die Speicher- und
Timeout-Einstellungen stehen unter [Konfiguration](#konfiguration).

## Fehlerbehebung

### Docker läuft nicht

Docker Desktop bzw. Docker Engine starten und das Setup erneut ausführen.

### Nach Änderungen im Repository neu bauen

```bash
./setup.sh build
```

Windows:

```powershell
.\setup.ps1 build
```

Das Skript entfernt vorhandene Container automatisch. Modell-Volumes werden
standardmäßig behalten, damit Gemma-, HuggingFace- und Torch-Modelle nicht bei
jedem Backend-/Frontend-Build erneut heruntergeladen werden.

### Vorhandene Container nur starten

```bash
./setup.sh start
```

Windows:

```powershell
.\setup.ps1 start
```

Dieser Befehl baut keine Images. Wenn noch keine Container vorhanden sind,
führen Sie zuerst `build` aus.

### Backend meldet fehlenden HuggingFace-Token

Wenn lokale Images ohne vorinstallierte Modelle gebaut wurden, setzen Sie in
`.env`:

```text
HF_TOKEN=hf_...
```

### Zusammenfassung meldet LLM-Fehler

Docker Compose startet llama.cpp mit `LLM_MODEL=gemma-4-31b`.
Prüfen Sie die LLM-Diagnose mit:

```bash
curl http://localhost:8010/api/llm/diagnostics
```

Wenn das Modell fehlt, bereitet das Setup es mit der passenden Python-Version vor
und baut/startet anschließend die Anwendung:

```bash
./setup.sh build
```

Unter Windows: `.\setup.ps1 build`. Bei der Modell-Volume-Frage die vorhandenen
Bestände behalten. Details zur [Modellvorbereitung](docs/llm-configuration.md).

Für lokale Backend-Entwicklung muss llama.cpp erreichbar und
`LLM_BASE_URL=http://localhost:8080/v1` gesetzt sein.

### Anwendung ist langsam

- CPU-Transkription ist deutlich langsamer als GPU-Transkription.
- Der erste Lauf lädt Modelle und kann länger dauern.
- Für Gemma Q4_K_M mindestens ungefähr 32 GB RAM mit freier Reserve und passendem Docker-Speicherlimit einplanen. CPU-Startwerte und Qwen-Upgrades: [LLM-Konfiguration](docs/llm-configuration.md#konservative-startwerte-für-cpu-server).

### Logs ansehen

```bash
docker compose logs -f
```

oder über das Setup:

```bash
./setup.sh logs
```

### Cleanup

Das entfernt Container und Docker-Volumes, insbesondere heruntergeladene
Gemma-, HuggingFace- und Torch-Modelle. Die lokalen Bind-Mounts `uploads/` und
`data/` bleiben bestehen; löschen Sie diese Ordner nur bewusst, wenn auch
hochgeladene Dateien und gespeicherte Sitzungen entfernt werden sollen.

```bash
./setup.sh cleanup
```

Windows:

```powershell
.\setup.ps1 cleanup
```

## Entwicklung

### Projektstruktur

```text
ki-protokollierung/
├── app/
│   ├── frontend/          React + TypeScript + Vite
│   └── backend/           FastAPI, WhisperX, PyAnnote, Export, Persistenz
├── scripts/               Hilfs- und Research-Skripte
├── k8s/                   Kubernetes-Manifeste
├── docker-compose.yml     lokale Compose-Umgebung
├── docker-compose.gpu.yml GPU-Override
├── setup.ps1              Windows-Setup
└── setup.sh               macOS/Linux-Setup
```

### Backend lokal

```bash
cd app/backend
uv sync
HF_TOKEN=hf_... uv run uvicorn main:app --port 8010
```

Das Backend läuft dann unter `http://localhost:8010`.

### Frontend lokal

```bash
cd app/frontend
npm install
npm run dev
```

Das Frontend läuft dann unter `http://localhost:5173`.

### Tests

Backend:

```bash
cd app/backend
uv run pytest
```

Frontend:

```bash
cd app/frontend
npm test
npm run typecheck
npm run lint
```

Ein isolierter LLM-Vergleich mit vorhandenem Transkript ist über
[`scripts/verify_llm_snapshot.py`](scripts/verify_llm_snapshot.py) möglich:
Die Quelldatenbank wird nur gelesen, Ergebnisse und Cache liegen separat.

### Lokale Docker-Images bauen

Der empfohlene Weg für lokale Repo-Änderungen ist:

```bash
./setup.sh build
```

Windows:

```powershell
.\setup.ps1 build
```

Die folgenden Docker-Befehle sind nur für manuelle Spezialfälle gedacht.

Bei Zertifikatsfehlern hinter Norton oder einem Firmenproxy siehe
[Docker-Zertifikate](docs/docker-zertifikate.md).

Beim ersten Start können die Modelldownloads deutlich länger als zehn Minuten
dauern. Das Windows-Setup zeigt den Fortschritt und wartet bis zu einer Stunde.
Die Downloads laufen auch nach Ablauf der Warteanzeige weiter. Mit
`docker compose logs -f --tail=5 llama backend` lässt sich der Fortschritt
verfolgen; `.\setup.ps1 start` prüft die vorhandenen Dienste erneut.

CPU:

```bash
docker build --build-arg PRECACHE_MODELS=0 -t ki-protokollierung-backend:local ./app/backend
docker build -t ki-protokollierung-frontend:local ./app/frontend
```

GPU:

```bash
docker build -f app/backend/Dockerfile.gpu --build-arg PRECACHE_MODELS=0 -t ki-protokollierung-backend:gpu-local ./app/backend
```

Wenn Modelle im Image vorinstalliert werden sollen, `PRECACHE_MODELS=1` setzen
und `HF_TOKEN` als BuildKit-Secret bereitstellen.

Für NVIDIA-Blackwell-GPUs (z. B. RTX 50xx, B100/B200) `Dockerfile.gpu-blackwell`
verwenden, da `Dockerfile.gpu` PyTorch-Wheels ohne Blackwell-Kernel (CUDA 12.6)
installiert:

```bash
docker build -f app/backend/Dockerfile.gpu-blackwell --build-arg PRECACHE_MODELS=0 -t ki-protokollierung-backend:gpu-blackwell-local ./app/backend
```

## TOP-Nummern und Unterpunkte

TOPs behalten Originalnummern, Unterpunkte und Sitzungsabschnitte. Details zu
Kompatibilität und unterstützten Verweisen: [TOP-Nummerierung](docs/top-nummerierung.md).

## API-Auszug

| Endpoint | Methode | Zweck |
| --- | --- | --- |
| `/health` | GET | Healthcheck |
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

Der Pipeline-Start trennt `summary_system_prompt`, `agenda_system_prompt` und
`pdf_system_prompt` (Formularfelder oder JSON-Feld `options`). Das bisherige
`system_prompt` bleibt als Fallback ausschließlich für Zusammenfassungen erhalten;
gespeicherte KI-Einstellungen bleiben kompatibel. Fachliche Ergänzungen lassen
die verbindlichen Ausgabeformate und Aufgabenregeln bestehen.

## Kubernetes

Unter `k8s/` liegen Manifeste für ein GPU-beschleunigtes Deployment. Die
Kubernetes-Variante enthält einen separaten llama.cpp-Dienst mit vorbereitetem Modellvolume. Details stehen in `k8s/README.md`.

## Ursprung und Förderung

Die ursprüngliche Protokollierungsassistenz entstand im Umfeld des AI Service
Centre Berlin Brandenburg. Dieses Repository enthält die darauf aufbauende
Weiterentwicklung durch Keule-Services und die Stadt
Doberlug-Kirchhain.

<p>
  <a href="http://hpi.de/kisz">
    <img src="app/frontend/public/logos/logo_aisc_150dpi.png" alt="AI Service Centre Berlin Brandenburg Logo" height="48">
  </a>
  &nbsp;&nbsp;
  <img src="app/frontend/public/logos/logo_bmftr_de.png" alt="BMFTR Logo" height="48">
</p>

Das AI Service Centre Berlin Brandenburg wird durch das Bundesministerium für
Forschung, Technologie und Raumfahrt unter dem Förderkennzeichen 16IS22092
gefördert.
