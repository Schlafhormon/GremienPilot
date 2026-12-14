# GremienPilot in zwei Phasen prüfen und verbessern

Starte die beiden Goals einzeln im selben lokalen Checkout. Die Übergabe erfolgt über Git, sodass Phase 2 auch in einem neuen Chat funktioniert.

## Goal für Phase 1

```text
Führe auf codex/audit-and-fixes ausschließlich Phase 1 nach docs/audit/README.md aus.
Prüfe den gesamten GremienPiloten einschließlich aller Nutzerabläufe, Pipelines und Betriebswege.
Dokumentiere Abdeckung, Tests, Lücken und priorisierte Befunde mit stabilen IDs und
prüfbaren Abnahmekriterien in docs/audit/pruefung.md. Ändere nur Prüfunterlagen
unter docs/audit/. Keine Korrekturen. Beende das Goal nach der Übergabe an Phase 2.
Nutze bei Bedarf bis zu sechs Subagenten mit geerbtem Modell und Reasoning.
Erstelle selbstständig lokale Commits mit kurzen englischen Betreffzeilen. Kein Push.
```

## Goal für Phase 2

```text
Führe auf codex/audit-and-fixes Phase 2 nach docs/audit/README.md aus.
Übernimm den abgeschlossenen Bericht docs/audit/pruefung.md, kläre Verdachtsfälle
und behebe alle bestätigten Befunde jeder Priorität einschließlich der Qualitätsmängel.
Ergänze Regressionstests und prüfe die Änderungen einzeln und im Zusammenspiel.
Dokumentiere für jede ID Ergebnis, Nachweis und Commit in docs/audit/umsetzung.md.
Nutze bei Bedarf bis zu sechs Subagenten mit geerbtem Modell und Reasoning.
Erstelle selbstständig lokale Commits mit kurzen englischen Betreffzeilen. Kein Push.
```

## Gemeinsame Arbeitsweise

- Ausgangspunkt ist `main` bei `60a7e7f5aab2e611a98082565837c8621259ce7f`. Prüfe vor jedem Goal Branch, HEAD und Arbeitsbaum. Arbeite nur auf `codex/audit-and-fixes`. Erhalte fremde Änderungen und nimm ausschließlich eigene Dateien oder Hunks in Commits auf. Kein Push, PR, Merge nach `main`, Release oder Deployment.
- Pro Goal sind insgesamt bis zu sechs Subagenten erlaubt. Sie erben Modell und Reasoning vom Orchestrator. Nutze bei begrenzten parallelen Plätzen mehrere Durchgänge. Der Orchestrator koordiniert, überprüft Ergebnisse, integriert Änderungen und erstellt die Commits. In Phase 1 liefern Subagenten ihre Befunde ohne eigene Dateiänderungen. In Phase 2 erhalten sie getrennte Schreibbereiche.
- Verwende synthetische oder mitgelieferte Testfälle, temporäre Datenbanken, isolierte Dienste und separate Ausgabeverzeichnisse. Schütze lokale Sitzungen, Uploads, Sprecherprofile, Modellbestände, Zertifikate, Zugangsdaten und `.env`. Keine echten Sitzungsdaten an externe Dienste geben oder in Berichte übernehmen. Setup, Updater und Ausfallfälle nur isoliert erproben. Bestehende Installationen und laufende Jobs unangetastet lassen.
- Halte den Fortschritt im jeweiligen Bericht fest. Lies ihn nach Unterbrechungen erneut und setze offene Arbeiten fort. Schreibe Berichte und Abschlussmeldungen auf Deutsch. Verwende kurze englische Commit-Betreffzeilen.

## Phase 1 · Prüfen und dokumentieren

Erfasse mit `git ls-files` das gesamte Repository. Ordne alle Dateien oder zusammengehörigen Dateigruppen den Prüffeldern zu, auch Skripte, Tests, Archive, Assets und Dokumentation. Gleiche die tatsächlichen Abläufe mit README, `docs/`, API-Verträgen, Tests und Konfiguration ab. Unterscheide aktuelle Vorgaben, historische Berichte und Experimente. Verfolge die Aufrufe über Komponentengrenzen hinweg.

| Feld | Prüfauftrag |
| --- | --- |
| 1 · Oberfläche | React, TypeScript, Zustandswechsel, API-Client, Lade- und Fehlerzustände, Browserentwürfe, Verlauf, Einstellungen, Audio-Synchronisation, Tastatur, Barrierefreiheit und schmale Bildschirme |
| 2 · Backend und Daten | FastAPI, Ein- und Ausgabeverträge, Validierung, SQLite, Migrationen, Uploads, Löschen, parallele Bearbeitung, gespeicherte Jobs, Abbruch, Neustart und Wiederaufnahme |
| 3 · Audio, PDF und Tagesordnung | Audioverarbeitung, Zeitmarken, Sprechertrennung und -profile, PDF mit und ohne Textschicht, Quellen, TOP-Nummerierung, Reihenfolge, gemeinsame Beratung und manuelle Zuordnung |
| 4 · Modelle und Protokoll | Fast/Slow und Moduswechsel, Provider, Modellversionen, Kontextgrenzen, ungültige Antworten, Zusammenfassungen, Belege, Prüfhinweise, manuelle Änderungen und Export als DOCX, PDF und TXT |
| 5 · Installation und Betrieb | PowerShell, Bash, CPU/GPU, Modellbereitstellung, Dockerfiles, Compose-Varianten, Gateway, Kubernetes, Monitoring, Updates, Fehlerbehandlung und Wiederherstellung |
| 6 · Entwicklung und Auslieferung | GitHub Actions einschließlich Build und Veröffentlichung, Abhängigkeiten, Lockfiles, Testabdeckung, Hilfs- und Research-Skripte, Konfigurationsbeispiele, Lizenzen und Anleitungen |

Prüfe in jedem Feld auch Wartbarkeit, unnötige Komplexität, Duplikate, veraltete Pfade, Ressourcenverbrauch, Protokollierung, Datenschutz und sichere Voreinstellungen. Begründe Qualitätsmängel mit konkreten Auswirkungen. Führe für jedes Feld auch erfolglose und abgebrochene Abläufe nach, soweit anwendbar.

### Gemeinsame Prüfungen beider Phasen

1. Nutze die vorhandenen Tests und lokalen Prüfungen aus der Tabelle. Prüfe vorab die Voraussetzungen und Nebenwirkungen. Verwende für Installationen, Builds und temporäre Prüfprogramme bei Bedarf eine isolierte Kopie des zu prüfenden Stands. Halte die Projektdateien in Phase 1 unverändert, auch Tests, Lockfiles und Konfiguration.
2. Verfolge mindestens eine synthetische Sitzung vom Upload bis zum Wiederöffnen und Export. Prüfe Varianten mit und ohne Einladung, beide Modi, Änderungen während laufender Jobs, Verbindungsabbruch und Wiederaufnahme. Vergleiche UI, API, gespeicherte Daten und tatsächliche Exportinhalte. Achte besonders auf verlorene Korrekturen, veraltete Ergebnisse, fehlende Beiträge, falsche Quellen und doppelte Jobs.
3. Nutze, soweit verfügbar, einen lokalen Browser und isolierte Integrationsläufe. Bei fehlender Hardware, Modellen oder Diensten prüfe die übrigen Teile mit Testdoubles, kleinen Beispielen und statischer Analyse. Trenne echte Läufe, simulierte Ergebnisse und ungeprüfte Annahmen im Bericht. Eine Simulation belegt keine reale Modellqualität.

| Arbeitsverzeichnis | Lokale Prüfungen |
| --- | --- |
| `app/backend` | `python -m pytest` in passender Testumgebung gemäß Projekt und CI |
| `app/frontend` | `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` |
| Projektwurzel | `python -m unittest discover -s scripts/updater -v`, `python -m pytest scripts/tests`, `powershell -NoProfile -File tests/setup.Tests.ps1`, `bash -n setup.sh` |
| Infrastruktur | Compose-Konfigurationen mit Testwerten validieren, Kubernetes-Manifeste lokal rendern, Workflow und Buildpfade prüfen. Keine Veröffentlichungs- oder Installationsschritte auf dem Host auslösen. |

### Übergabe an Phase 2

- Führe die Ergebnisse in [pruefung.md](pruefung.md) zusammen. Vergib je Ursache eine stabile ID, verknüpfe Folgewirkungen und entferne Dubletten. Prüfe die Nachweise der Subagenten selbst. Trenne bestätigte Fehler, begründete Verbesserungen, Verdachtsfälle und reine Umgebungsgrenzen.
- Dokumentiere für jede Prüfung den geprüften Stand, Befehl oder Ablauf, Ergebnis und etwaige Einschränkungen. Halte für ausgefallene Prüfungen Grund, Ersatzprüfung und verbleibende Lücke fest. Vervollständige alle unabhängig möglichen Prüfungen.
- Kontrolliere mit `git status --short`, `git diff --cached --name-only` und dem Vergleich zum Ausgangspunkt, dass alle eigenen Änderungen ausschließlich Prüfunterlagen unter `docs/audit/` betreffen. Korrigiere in Phase 1 auch keine trivialen Fehler.
- Setze den Bericht erst nach vollständiger Zuordnung aller Bereiche und Konsolidierung der Befunde auf **Abgeschlossen**. Committe die Übergabe, nenne Commit, Befundzahlen je Priorität, wichtigste Risiken und Prüflücken. Beende das erste Goal hier. Phase 2 startet nur auf gesonderten Auftrag.

## Phase 2 · Beheben und nachprüfen

1. Lies den abgeschlossenen Prüfbericht vollständig und ermittle den Übergabecommit. Vergleiche ihn mit dem aktuellen Stand. Übernimm jede ID in [umsetzung.md](umsetzung.md). Erhalte den ursprünglichen Bericht als Referenz. Fehlt die abgeschlossene Übergabe, melde dies vor Änderungen am Produkt.
2. Kläre Verdachtsfälle anhand des Codes oder eines reproduzierbaren Falls. Arbeite alle bestätigten Fehler und begründeten Verbesserungen nach Risiko und Abhängigkeiten ab, einschließlich P3. Vergib für neu entdeckte Probleme fortlaufende IDs im Umsetzungsbericht und bearbeite sie ebenfalls.
3. Behebe die Ursache in zusammenhängenden, kleinen Änderungen. Zeige bei Fehlern möglichst zuerst einen fehlschlagenden Regressionstest und danach dessen Erfolg. Nutze für andere Änderungen einen passenden Vorher-nachher-Nachweis. Bewahre vorhandene Daten, manuelle Korrekturen und kompatible Schnittstellen. Aktualisiere betroffene Tests, Dokumentation und Konfigurationsbeispiele. Schwäche keine Prüfungen ab, um grüne Ergebnisse zu erhalten.
4. Prüfe pro Änderung die zugehörigen Abnahmekriterien und betroffenen Nachbarfunktionen. Committe geprüfte Änderungen und verknüpfe die Commit-Hashes im Bericht. Wiederhole abschließend die gemeinsamen Prüfungen gegen den integrierten Stand, vergleiche mit Phase 1 und behebe Regressionen. Prüfe den gesamten Branch-Diff, `git diff --check` und den Arbeitsbaum.
5. Gleiche die ID-Listen und Summen ab. Belege widerlegte oder bereits erledigte Punkte individuell. Halte verbleibende Blockaden mit Ursache, Risiko, versuchten Alternativen und konkretem nächsten Schritt fest. Arbeite alle anderen Punkte weiter ab. Melde offene oder ungeprüfte Punkte ausdrücklich und erkläre das Goal erst für erfüllt, wenn alle bestätigten Befunde behoben und ihre Abnahmekriterien nachgewiesen sind.
6. Committe den Umsetzungsbericht und nenne im Abschluss die Ergebnisse, Tests, verbleibenden Prüflücken und den lokalen Branch-Stand. Kein Push.
