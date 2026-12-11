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
6. Zusammenfassungen je TOP prüfen. Änderungen an Sprechernamen und TOP-Titeln
   werden ohne LLM übernommen. Inhaltlich betroffene TOPs können bestätigt,
   manuell bearbeitet oder selektiv neu generiert werden.
7. Protokoll mit Sitzungsmetadaten als DOCX, PDF oder TXT exportieren.

Bei aktivierter Zuordnung durch das Sprachmodell und bekannter Agenda werden alle Transkriptzeilen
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

Die Anwendung selbst enthält keine Benutzer- oder Rechteverwaltung. Der Zugriff
auf Verlauf, Transkripte, Audio und Bearbeitungsfunktionen muss daher auf
Infrastrukturebene auf den vorgesehenen internen Personenkreis beschränkt werden.

## TOP-Nummern und Unterpunkte

TOPs behalten Originalnummern, Unterpunkte und Sitzungsabschnitte. Details zu
Kompatibilität und unterstützten Verweisen: [TOP-Nummerierung](top-nummerierung.md).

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
