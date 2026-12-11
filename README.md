# GremienPilot

<p align="center">
  <img src="app/frontend/public/gremienpilot-icon.svg" alt="GremienPilot" width="88">
</p>

GremienPilot erstellt aus der Audioaufnahme einer Gremiensitzung einen **Protokollentwurf**.
Die Anwendung schreibt das Gespräch mit, kann Personen anhand gespeicherter Sprecherprofile
wiedererkennen und fasst die Beiträge nach Tagesordnungspunkten zusammen. Liegt die Einladung als PDF vor, kann
GremienPilot daraus die Tagesordnung übernehmen.

Im Browser prüfen Sie, wer was gesagt hat, korrigieren den Entwurf und exportieren
das Protokoll als Word-Datei (DOCX), PDF oder Textdatei. GremienPilot verarbeitet
und speichert Sitzungen standardmäßig auf Ihrem eigenen Rechner oder Server.
Über **Verlauf** können Sie eine Sitzung später wieder öffnen und weiterbearbeiten.
[Ablauf in Bildern ansehen](#einblicke-in-die-anwendung)

## Installation

Für die erste Installation brauchen Sie Internetzugang und rund **60 GB freien Speicherplatz**.
Für längere Sitzungen sind **32 GB Arbeitsspeicher** ein Richtwert. Eine zusätzliche Grafikkarte ist optional.

1. **Docker starten.** Installieren und öffnen Sie Docker Desktop für Ihr Betriebssystem. Unter Linux können Sie auch Docker Engine mit Compose verwenden. [Docker herunterladen](https://docs.docker.com/get-docker/)
2. **GremienPilot herunterladen.** Entpacken Sie das ZIP-Archiv und öffnen Sie den Ordner mit den Dateien `setup.ps1` und `setup.sh`. [GremienPilot als ZIP herunterladen](https://github.com/Schlafhormon/GremienPilot/archive/refs/heads/main.zip)
3. **Sprechererkennung einrichten.** Für eine neue Standardinstallation benötigen Sie einen Zugriffsschlüssel von Hugging Face. [Schlüssel erstellen und eintragen](docs/installation.md#sprechererkennung-einrichten)
4. **Setup starten.** Öffnen Sie im entpackten Ordner ein Terminal. Unter Windows können Sie dazu in die Adresszeile des Datei-Explorers `powershell` eingeben und die Eingabetaste drücken. Führen Sie den passenden Befehl aus.

   **Windows (PowerShell)**

   ```powershell
   .\setup.ps1
   ```

   **macOS oder Linux**

   ```bash
   bash ./setup.sh
   ```

Beim ersten Start lädt das Setup die Modelle herunter. Sobald es den erfolgreichen
Start meldet, öffnen Sie GremienPilot im Browser. Für spätere Starts genügt derselbe Befehl.
[GremienPilot auf diesem Rechner öffnen](http://localhost:3000)

Wer Updates direkt im Browser installieren möchte, lädt das Projekt mit
`git clone https://github.com/Schlafhormon/GremienPilot.git` herunter. Bei einer
Compose-Installation aus diesem Klon meldet GremienPilot neue Versionen beim
Öffnen. In den Einstellungen können Sie die Suche auch selbst starten.
[Updates einrichten und ausführen](docs/installation.md#updates-im-browser)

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

## Anleitungen und technische Dokumentation

- [Bedienung](docs/bedienung.md) · Sitzungen prüfen, wieder öffnen und Sprecherprofile verwalten
- [Installation und Betrieb](docs/installation.md) · Startbefehle und Hilfe bei Problemen
- [Konfiguration](docs/konfiguration.md) · Modelle und Verarbeitungsparameter einstellen
- [Entwicklung](docs/entwicklung.md) · Entwicklungsumgebung einrichten und Tests ausführen
- [API-Referenz](docs/api.md) · Schnittstellen für andere Anwendungen

## Ursprung und Förderung

GremienPilot wird von der Stadt Doberlug-Kirchhain und Keule-Services weiterentwickelt.
Die ursprüngliche Protokollierungsassistenz entstand im Umfeld des AI Service Centre Berlin Brandenburg.

<p>
  <img src="app/frontend/public/logos/keule-icon.svg" alt="Keule-Services" height="48">
  &nbsp;&nbsp;
  <img src="app/frontend/public/logos/Logo-jpeg_4c.jpg" alt="Stadt Doberlug-Kirchhain" height="48">
  &nbsp;&nbsp;
  <a href="http://hpi.de/kisz">
    <img src="app/frontend/public/logos/logo_aisc_150dpi.png" alt="AI Service Centre Berlin Brandenburg Logo" height="48">
  </a>
  &nbsp;&nbsp;
  <img src="app/frontend/public/logos/logo_bmftr_de.png" alt="BMFTR Logo" height="48">
</p>

Das AI Service Centre Berlin Brandenburg wird durch das Bundesministerium für
Forschung, Technologie und Raumfahrt unter dem Förderkennzeichen 16IS22092
gefördert.
