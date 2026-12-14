# Installation und Betrieb

## Systemanforderungen

| Anforderung | Minimum | Empfohlen |
| --- | --- | --- |
| Betriebssystem | Windows, macOS oder Linux mit Docker-Unterstützung | Windows/Linux für GPU |
| Docker | Docker Desktop oder Docker Engine mit Compose | aktuelle Docker-Version |
| RAM | modell- und kontextabhängig | 32 GB für lange lokale Sitzungen als Ausgangspunkt; Modell, Kontext und Transkription teilen sich den Speicher |
| Speicherplatz | rund 60 GB frei bei einer frischen Standardinstallation | zusätzliche Reserve für weitere Modelle und Sitzungen |
| Internet | für Installation, Images und Modell-Downloads | stabile Verbindung |
| GPU | optional | NVIDIA-GPU mit Container Toolkit |

## Installation

### Projekt herunterladen

```bash
git clone https://github.com/Schlafhormon/GremienPilot.git
cd GremienPilot
```

Alternativ kann das Repository als ZIP von GitHub heruntergeladen und entpackt
werden.

### Docker installieren und starten

Installieren Sie Docker Desktop bzw. Docker Engine mit Docker Compose:

- Windows: https://docs.docker.com/desktop/install/windows-install/
- macOS: https://docs.docker.com/desktop/install/mac-install/
- Linux: https://docs.docker.com/desktop/install/linux-install/

Starten Sie Docker, bevor Sie das Setup ausführen.

## Sprechererkennung einrichten

Bei einer Neuinstallation lädt GremienPilot die Modelle für die Sprechererkennung von
Hugging Face. Dazu braucht die Anwendung einen Zugriffsschlüssel. Enthält Ihr
Docker-Image die Modelle bereits, können Sie direkt mit dem Start fortfahren.

1. Melden Sie sich bei Hugging Face an und akzeptieren Sie die Bedingungen auf beiden Modellseiten.
   [Sprechererkennung](https://huggingface.co/pyannote/speaker-diarization-3.1) · [Sprachabschnitte](https://huggingface.co/pyannote/segmentation-3.0)
2. Erstellen Sie in Ihrem Konto einen Zugriffsschlüssel mit Leserechten und kopieren Sie ihn.
   [Zugriffsschlüssel verwalten](https://huggingface.co/settings/tokens)
3. Kopieren Sie im entpackten Projektordner die Datei `.env.example` unter dem Namen `.env`.
   Falls `.env` schon vorhanden ist, öffnen Sie diese Datei.
4. Öffnen Sie `.env` in einem Texteditor. Ersetzen Sie die Beispielzeile `# HF_TOKEN=hf_your_token_here`
   durch `HF_TOKEN=` gefolgt von Ihrem eigenen Schlüssel. Speichern Sie die Datei, bevor Sie das Setup starten.

Unter macOS zeigt der Finder Dateien mit führendem Punkt an, wenn Sie **⌘ + Umschalt + .** drücken.
Alternativ können Sie die Datei im Projektordner mit einem dieser Befehle anlegen.

**Windows (PowerShell)**

```powershell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
notepad .env
```

**macOS oder Linux**

```bash
test -e .env || cp .env.example .env
```

## GremienPilot starten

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
Docker-Images aus dem Projektordner und startet Frontend, Backend und llama.cpp per
Docker Compose. Für Gemma 4 31B Q4_K_M, Bildprojektor und den
[HPI-Protokoll-LoRA](https://huggingface.co/aihpi/gemma-4-31b-protokoll) stellt es
Python 3.12 und Git automatisch in einem separaten Docker-Image bereit.
Eine Python-Installation auf dem Host ist nicht erforderlich. Die Modellgewichte
umfassen ca. 20 GB Download; für das Konverter-Image sind zusätzlich ungefähr 3 GB
Speicher eingeplant. Der passende Tokenizer wird beim Image-Bau mitgeliefert.
Vorhandene Container werden mit `start` ohne Neubau gestartet. Nach Code- oder
Konfigurationsänderungen baut `setup.ps1 build` beziehungsweise `./setup.sh build`
neu; Modell-Volumes bleiben standardmäßig erhalten.

Nach erfolgreichem Start ist die Anwendung erreichbar unter:

```text
http://localhost:3000
```

Parallele Installationen können `FRONTEND_PORT`, `BACKEND_PORT` und `LLAMA_PORT` in `.env` anpassen.

Alle drei Ports sind im Einzelplatzbetrieb an `127.0.0.1` gebunden. Die Anwendung
hat keine Benutzerverwaltung. Für einen gemeinsamen Zugang möglichst einen
authentifizierenden Reverse Proxy mit TLS vor den Webport schalten. Nur wenn der
Proxy auf einem anderen Rechner steht, in `.env` die lokale IPv4-Adresse der dafür
vorgesehenen Netzkarte als `FRONTEND_BIND_ADDRESS` setzen und die Firewall auf den
Proxy beschränken. `0.0.0.0` gibt den Webport auf allen IPv4-Schnittstellen frei.
Backend und Modellserver bleiben auf Loopback. Nach einer Änderung `build` ausführen.

Für spätere Starts ohne Neubau verwenden Sie:

```powershell
.\setup.ps1 start
```

oder unter macOS/Linux:

```bash
./setup.sh start
```

## Updates im Browser

Für Updates im Browser braucht die Compose-Installation einen regulären Git-Klon.
Der lokale Branch muss einem Branch von `origin` auf GitHub folgen. Wer dieses
Feature in eine bestehende Installation übernimmt, startet nach dem ersten
manuellen Pull einmal `.\setup.ps1 build` oder `./setup.sh build`, damit auch
der neue Update-Dienst und der öffentliche Webserver laufen.

Beim Öffnen prüft GremienPilot den Branch. Mehrere Besuche innerhalb einer
Stunde verwenden das vorhandene Suchergebnis. Ist eine neue Version verfügbar,
können Sie das Update im Hinweisfenster starten oder später in den
**Einstellungen** erneut suchen und installieren. Die Installation wartet auf
Ihren Klick. Laufende Uploads, Transkriptionen und weitere Verarbeitungsaufträge
müssen vorher abgeschlossen sein.

Der Dienst aktualisiert den Branch per Fast-Forward und sucht in der GitHub
Container Registry des Repositorys nach Images für genau diesen Commit. Fehlende
Images baut er lokal. Anschließend erstellt er die Anwendungscontainer neu
und prüft ihre Bereitschaft. Währenddessen zeigt die Seite den Wartungsdialog,
auch wenn Sie den Browser neu öffnen. Sitzungsdaten und Modell-Volumes bleiben
eingebunden. Lokale Änderungen oder abweichende Commits meldet der Dienst in
den Einstellungen.

Schlägt der Start der neuen Container fehl, versucht der Dienst die zuvor
laufenden Images samt zugehörigen Startdateien wiederherzustellen. Die Arbeitskopie bleibt auf dem geholten
Commit. Nach Behebung der Ursache können Sie in den Einstellungen erneut suchen
und die Installation wiederholen.

Die Schalter `UPDATES_ENABLED` und `UPDATE_AUTO_CHECK` stehen in der
[`.env`-Konfiguration](konfiguration.md#updates). Eine ZIP-Installation
aktualisieren Sie weiterhin über das Setup. Bei Kubernetes werden neue Versionen
über das Deployment ausgerollt.

Der Dienst `updater` hat Schreibzugriff auf den Projektordner und Zugriff auf
den Docker-Socket. Wer die Anwendung bedienen kann, kann bei aktivierter
Funktion die Installation des konfigurierten GitHub-Stands auslösen. Bei einem
Fehler zeigt die Oberfläche die Ursache an. Die Logs des Diensts erhalten Sie
mit `docker compose logs updater`.

Die Versionsprüfung bezieht sich auf die laufenden App-Images. Ohne passende
Revisionsangaben gilt ihr Stand als unbekannt. Ändern sich Gateway oder
Update-Dienst, beachten Sie die [Hinweise zur Aktualisierung](updates.md).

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
| Container und Docker-Volumes entfernen | `.\setup.ps1 cleanup` | `./setup.sh cleanup` |

Nach Änderungen im Repository führen Sie `build` aus. Das Setup prüft vor dem
Entfernen vorhandener Container den Modellsatz und baut die App-Images sowie das
Image des Update-Diensts lokal. So werden auch Änderungen am Supervisor wirksam.
Bei fehlenden oder beschädigten Dateien und laufendem Modellserver bricht es
vorher ab. Lassen Sie aktive Aufträge abschließen und verwenden Sie dann
`stop` und erneut `build`. Die Modell-Volumes bleiben
standardmäßig erhalten; fehlende Modelle oder Modelle, die sich durch geänderte
Konfiguration ergeben, werden beim Start nachgeladen. Nur wenn Sie die Frage zum
Behalten der Modell-Volumes ausdrücklich mit `n` beantworten, werden die Modelle
gelöscht und anschließend erneut heruntergeladen.

Bei einer vorhandenen Installation startet `start` die Container. Beim ersten
Aufruf führt derselbe Befehl die Installation durch.

Das Setup prüft Backend, Modellserver, Oberfläche und den Diagnoseaufruf über den
Webzugang. Wenn die Wartezeit abläuft, liefert es einen Fehlercode. Laufende
Downloads und Container bleiben dabei erhalten. Mit `start` können Sie die
Bereitschaft später erneut prüfen.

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
Timeout-Einstellungen stehen unter [Konfiguration](konfiguration.md).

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

Sind bereits Container vorhanden, startet das Skript sie direkt. Bei einer frischen
Installation richtet es die Anwendung zuerst ein.

### Backend meldet fehlenden HuggingFace-Token

Prüfen Sie die Freigabe beider Modelle und den Eintrag `HF_TOKEN` in `.env`.
[Anleitung zur Sprechererkennung](#sprechererkennung-einrichten)

Wurde der Schlüssel nach der Installation geändert, führen Sie das Setup mit
`build` aus, damit der Backend-Container die Änderung übernimmt.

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
Bestände behalten. Details zur [Modellvorbereitung](llm-configuration.md).

Für lokale Backend-Entwicklung muss llama.cpp erreichbar und
`LLM_BASE_URL=http://localhost:8080/v1` gesetzt sein.

### Anwendung ist langsam

- CPU-Transkription ist deutlich langsamer als GPU-Transkription.
- Der erste Lauf lädt Modelle und kann länger dauern.
- Für Gemma Q4_K_M mindestens ungefähr 32 GB RAM mit freier Reserve und passendem Docker-Speicherlimit einplanen. CPU-Startwerte und Qwen-Upgrades: [LLM-Konfiguration](llm-configuration.md#konservative-startwerte-für-cpu-server).

### Logs ansehen

```bash
docker compose logs -f
```

oder über das Setup:

```bash
./setup.sh logs
```

## Sicherung und Wiederherstellung

| Betrieb | SQLite mit Sitzungen, Jobs und Profilen | Audio und PDF |
| --- | --- | --- |
| Compose | Volume `backend_state`, im Backend `/app/state/sessions.sqlite3` | `./uploads/` am Host, `/app/uploads/` im Container |
| Entwicklung ab `app/backend/` | `data/sessions.sqlite3` relativ zum Arbeitsverzeichnis | `uploads/` relativ zum Arbeitsverzeichnis |
| Kubernetes | PVC `tops-backend-data`, Pfad `/app/data/sessions.sqlite3` | gleiches PVC, Pfad `/app/uploads/` |

Prüfen Sie abweichende Werte von `PERSISTENCE_DB_PATH`. Halten Sie für eine
konsistente Sicherung neue Zugriffe an, lassen Sie Jobs abschließen und stoppen
Sie die Anwendung. Kopieren Sie eine laufende SQLite-Datei nie isoliert. Öffnen
Sie die Linux-Datenbank im Docker-Volume auch nicht mit Windows-SQLite.

Im Compose-Projektordner mit vorhandenem Backend-Image verwenden Sie folgende
Befehle. Bei GPU-Betrieb ergänzen Sie nach `docker compose` jeweils
`-f docker-compose.yml -f docker-compose.gpu.yml`. Wählen Sie für jede Sicherung
einen neuen Verzeichnisnamen.

```bash
docker compose stop
docker compose run --rm --no-deps -T -v ./scripts/session_backup.py:/app/session_backup.py:ro backend python /app/session_backup.py backup /app/data/backups/stand-1
```

Warten Sie auf `OK` und Rückgabecode 0. Das Hilfsprogramm hält die Workersperre,
erstellt mit der SQLite-Backup-API eine geprüfte Kopie im Datenbank-Volume und
sichert die geschlossene Kopie zusammen mit allen Uploads und Prüfsummen nach
`./data/backups/stand-1/` auf dem Host. Übertragen Sie diesen Ordner verschlüsselt
an einen getrennten, zugriffsgeschützten Speicherort. Bewahren Sie den zugehörigen
Code- und Modellstand sowie die Konfiguration mit Zugangsdaten separat geschützt
auf. Zum Fortsetzen der ursprünglichen Installation genügt `setup start`.

Für den Wiederherstellungstest richten Sie ein **neues, leeres** Compose-Projekt
mit eigenem Projektnamen, eigener Konfiguration und einem passenden Backend-Image
ein. Wählen Sie freie Ports. Übertragen Sie den Sicherungsordner an dieselbe
Stelle unter `./data/backups/`. Vor dem ersten Backend-Start ausführen.

```bash
docker compose run --rm --no-deps -T -v ./scripts/session_backup.py:/app/session_backup.py:ro backend python /app/session_backup.py restore /app/data/backups/stand-1
```

Nur eine Sicherung aus vertrauenswürdiger Quelle verwenden. Das Werkzeug prüft
die Dateien und benötigt eine leere Datenbankposition und ein leeres
Upload-Verzeichnis unter demselben Pfad wie zuvor. Bei Abbruch eine neue leere
Testinstallation verwenden. Nach `OK` die benötigten Modelle bereitstellen und
das Setup starten. Eine Sitzung öffnen, Profil, Transkript, Audio und verlinktes
PDF prüfen. Im Cluster denselben Ablauf in einem Wartungs-Pod mit dem PVC und
separatem Sicherungsziel durchführen, während die Backend-Replik auf null steht.

## Cleanup

**Cleanup löscht die Sitzungsdatenbank im Volume `backend_state` einschließlich
Jobs und Sprecherprofilen.** Vorher sichern und Wiederherstellung prüfen.
Auch die Container und Modell-Caches von Hugging Face und Torch werden entfernt.
Die Bind-Mounts `uploads/` und `data/` mit Audio, PDF, Gemma-Dateien, möglichen
Modellantworten und lokalen Sicherungen bleiben erhalten. Zum Entfernen der
Container unter Erhalt der Datenbank genügt `remove`.

```bash
./setup.sh cleanup
```

Windows:

```powershell
.\setup.ps1 cleanup
```
