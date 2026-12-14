# Sitzungen bearbeiten

## Typischer Ablauf

1. Audioaufnahme hochladen.
2. Optional die Einladung als PDF hochladen oder Tagesordnungspunkte (TOPs) eingeben.
   Unter **Verarbeitungseinstellungen** können Sie die TOPs beim Sitzungsstart erkennen lassen
   oder die TOPs und Sitzungsdaten schon bei der PDF-Auswahl prüfen. Für ein Protokoll
   über das gesamte Gespräch wählen Sie **Ohne TOPs fortfahren**.
3. Optional "Sprecher dauerhaft merken" aktivieren, wenn Sprecherprofile für künftige Sitzungen genutzt werden sollen.
4. "Automatisch verarbeiten" starten.
5. In **Prüfen** die Sprechernamen und die Zuordnung der Wortbeiträge kontrollieren.
   Hinweise auf unsichere Stellen lassen sich unter **Prüfhinweise** aufklappen.
6. Zusammenfassungen je TOP prüfen. Nach dem Umbenennen bleiben Zitate und Zahlen
   im Text erhalten. Prüfen Sie bisherige Namen und Titel im Freitext selbst.
   Inhaltlich betroffene TOPs können bestätigt,
   manuell bearbeitet oder selektiv neu generiert werden.
7. Protokoll mit Sitzungsmetadaten als DOCX, PDF oder TXT exportieren.

Bei aktivierter Zuordnung durch das Sprachmodell und bekannter Agenda werden alle Transkriptzeilen
mit stabilen Zeilen- und TOP-Identitäten verarbeitet, auch über öffentliche und
nichtöffentliche Abschnitte hinweg. Erst danach entstehen die TOP-Zusammenfassungen.
Begrenzte Reparaturen und ein Cache vermeiden unnötige Neuberechnungen;
fachliche Unsicherheiten und technische Ausfälle bleiben zur Prüfung sichtbar.

Wenn Sie eine andere Einladung wählen, bleiben eigene Einträge und bewusst
geleerte Felder erhalten. Unveränderte Übernahmen aus der ersten PDF entfallen.
Ein Doppelklick auf eine Zeile springt bei vorhandenem Audio zur Aufnahme.
Ein einfacher Klick ordnet die Zeile nach einer kurzen Wartezeit zu.

Nach **Ohne TOPs fortfahren** zeigt die erste TOP-Anlage die Gesamtfassung an.
Kopieren Sie den Text bei Bedarf vor **Gesamtfassung ablösen**. Erst nach
Bestätigung ersetzen die einzelnen TOPs das Gesamtprotokoll. Prüfen Sie dabei
auch die Zuordnung gemeinsam beratener Beiträge. Nach einem technischen
Fehlschlag kann ein Teilentwurf neben der vorherigen Fassung stehen.
Bei manueller Übernahme gelten frühere Belege für den geänderten Text nicht mehr.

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
Die technischen Einzelheiten stehen unter [Verarbeitungsmodi](processing-modes.md).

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

Bei parallelen Änderungen führt die Anwendung getrennte Korrekturen zusammen.
Konkurrierende Fassungen desselben Felds erfordern eine Entscheidung. Ein lokaler
Entwurf kann beim Verlassen der Sitzung im Browser bleiben. Wurde die Sitzung
inzwischen gelöscht, können Sie eine noch offene Fassung als eigene Kopie
retten. Ein Wechsel zum Verlauf bricht laufende Aufträge nicht ab.

Die Anwendung selbst enthält keine Benutzer- oder Rechteverwaltung. Der Zugriff
auf Verlauf, Transkripte, Audio und Bearbeitungsfunktionen muss daher auf
Infrastrukturebene auf den vorgesehenen internen Personenkreis beschränkt werden.

## TOP-Nummern und Unterpunkte

TOPs behalten Originalnummern, Unterpunkte und Sitzungsabschnitte. Details zu
Kompatibilität und unterstützten Verweisen: [TOP-Nummerierung](top-nummerierung.md).

## Datenschutz und Sprecherprofile

Bei lokalem Betrieb bleiben Aufnahmen und Modellverarbeitung auf dem
eingerichteten System. Ein extern konfigurierter Modellserver erhält die
für seine Verarbeitung erforderlichen Inhalte. Schützen Sie auch die
Browserentwürfe und [Sicherungen](installation.md#sicherung-und-wiederherstellung).

In Compose gelten folgende Speicherorte

- Volume `backend_state` mit `/app/state/sessions.sqlite3` für Sitzungen, Jobs, TOPs, Zuordnungen, Sprecherprofile und Export-Metadaten
- `./uploads` für Audio und PDF, im Backend unter `/app/uploads`
- `data/gemma4/` für lokale Gemma-Gewichte und Adapter
- Docker-Volumes `backend_hf_cache` und `backend_torch_cache` für lokal geladene WhisperX-, HuggingFace- und Torch-Modelle

Das dauerhafte Merken ist standardmäßig ausgeschaltet. Beim Upload entstehen
dann keine lokalen Stimmvektoren. Sie können Namen nur für die Sitzung eintragen.
Bei **Sprecher dauerhaft merken** kann das Backend lokale Stimmvektoren zum
Auftrag speichern und mit Profilen vergleichen. Prüfen Sie Vorschläge vor der
Übernahme. Eine Ablehnung gilt für diese Kombination aus Sitzung, Sprecher und
Profil.

Mit **Vorschlag übernehmen**, **Neues Profil merken** oder **Bestehendem Profil
zuordnen** erlauben Sie die dauerhafte Verknüpfung der ausgewählten Stimme.
Bei manueller Zuordnung kann das Backend dafür aus der Aufnahme nachträglich
nur diese Stimme auswerten. Andere Stimmen werden dadurch nicht freigegeben.
Bei geteilten Aufnahmen bleiben lokale Vektoren bis zum Löschen des letzten
Sitzungsverweises am Auftrag. Bereits gespeicherte lokale Vektoren werden
beim Update nicht pauschal gelöscht. Dauerhafte Profilreferenzen lassen sich
unabhängig von der Sitzung entfernen.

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
