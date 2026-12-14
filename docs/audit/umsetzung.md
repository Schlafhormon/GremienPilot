# Phase 2 · Umsetzung und Nachprüfung

**Status** · In Arbeit

| Angabe | Wert |
| --- | --- |
| Branch | `codex/audit-and-fixes` |
| Übergabecommit des [Prüfberichts](pruefung.md) | `d680d96ec7066a1401c77e3f97a8fa68dd3ba08e` |
| Getesteter Stand nach den Korrekturen | — |
| Zeitraum und Testumgebung | ab 14.12.2026 · Windows, isolierte Kopien, temporäre Datenbanken, synthetische Eingaben |

## Bearbeitungsstand

Ausgangsstand wie in Phase 1, vor Beginn sauber. Die 71 IDs verteilen sich auf P0 (2), P1 (36), P2 (30) und P3 (3).

| ID | Priorität | Status | Änderung oder Begründung | Nachweis je Abnahmekriterium | Commit |
| --- | --- | --- | --- | --- | --- |
| GP-001 | P0 | behoben und geprüft | Besitz der Aufnahme transaktional an verbleibende Referenz übertragen, PDF-Belege einbezogen. | `test_upload_lifetime` prüft Konfliktkopie und Fork in beiden Löschreihenfolgen mit leerem Cache und erneuter DB-Initialisierung. Audio/PDF bleiben bis zur letzten Referenz lesbar. | `fd57246` |
| GP-002 | P0 | behoben und geprüft | Dokumenttyp und Altbestandsprüfung vor Bereinigung und Auslieferung. | `test_upload_lifetime` prüft WAV, PDF und unbekanntes Format in beiden Schemata. `test_durable_jobs` schützt geteilte und laufende Fälle. Nur PDF im Dry-Run und Apply. | `fd57246` |
| GP-003 | P1 | behoben und geprüft | Nachträglich gebundene Job-IDs in Queue und Cache löschen. | `test_late_job_deletion_evicts_cache_and_queue` prüft drei HTTP-404 vor und nach erneutem Laden sowie entfernte Datei. | `fd57246` |
| GP-004 | P1 | behoben und geprüft | Fehlende Zeile bei positiver Revision ablehnen. Entwürfe sitzungsbezogen löschen oder bewusst unter neuer ID retten. | `test_save_requires_observed_revision` und `App`, `SessionHistory` prüfen 404/409, Storage-Ereignis, Wiederöffnung und separate Rettung. | `362982a`, `d579838` |
| GP-005 | P1 | behoben und geprüft | Revision 0 oder fehlende Revision gilt bei POST/PUT nur für Neuanlage. | `test_upload_admission` mit aktueller, alter und fehlender Revision für beide Wege. Alte Tests senden den gelesenen Stand. | `362982a` |
| GP-006 | P1 | behoben und geprüft | Vorbereitete Revision mitsenden und mit Arbeitssperre, Sitzung und Queue atomar prüfen. | `test_two_starts_are_fenced_at_publication` hält den ersten ASGI-Upload an. Ohne Bearbeitung ein Job, mit Zwischenkorrektur kein Job, Korrektur bleibt. `App` und `api` prüfen die Formularwerte. | `7d72bb9`, `362982a` |
| GP-007 | P2 | in Arbeit | Uploads bis zum Commit gemeinsam zurücknehmen. | `test_upload_admission` prüft 413, Schreib- und Queuefehler mit Verzeichnis und vier Tabellen. Hashkonflikt separat. | `362982a` |
| GP-008 | P2 | behoben und geprüft | Bereiche begrenzen, Suffix und offene Enden unterstützen. | `test_audio_byte_ranges` mit zehn Kombinationen. 1–99 ergibt 1–3/4 und drei Bytes, ungültige Bereiche 416. | `362982a` |
| GP-009 | P2 | behoben und geprüft | SHA-256 und Audio in Blöcken verarbeiten, Dateioperationen auslagern. | `test_parallel_audio_reads_and_digest_are_bounded` prüft zwei angehaltene Downloads, parallelen Status, Hash und Maximalgröße der Lesezugriffe. | `362982a` |
| GP-010 | P1 | behoben und geprüft | Bei fehlenden Modellen nur ausführbare Arbeit beanspruchen. | `test_durable_jobs` mit 503, null Versuchen, gesundem Neustart und genau einer Transkription. Vorhandener Checkpoint bleibt ausführbar. | `4edf704` |
| GP-011 | P1 | behoben und geprüft | Im Endzustand nur eigene offene TOPs zurücksetzen. | `test_version_failure_releases_only_this_jobs_unfinished_tops` prüft Revisionstausch, fremde Job-ID, Korrektur am Nachbar-TOP und idempotentes Nachladen. | `4edf704` |
| GP-012 | P2 | behoben und geprüft | SQLite-Backup vor Migration, Validierung an temporärer Kopie. | `test_resume_pipeline` mit Altspalte, Marker, Journalmodus, Fehler, Erfolg, beiden Resume-Pfaden und Bereinigung. Sicherung enthält die alte Spalte. | `b7919ab` |
| GP-013 | P1 | behoben und geprüft | Entwurf je Tab sofort mit Ausgangsstand sichern. | `App.test` mit angehaltenem Job, Verlauf und popstate innerhalb des Speichertimers. Lokale Korrektur bleibt neben neuem Ergebnis erhalten. | `d579838` |
| GP-014 | P1 | behoben und geprüft | Sitzungen anhand von IDs und Feldern mit dem Ausgangsstand abgleichen. | `summarySync.test` und `App.test` mit verschiedenen Namen und konkurrierenden Fassungen eines TOPs. Konflikt sperrt PUT. | `d579838` |
| GP-015 | P1 | behoben und geprüft | Abmeldung vom Polling und Abbruch getrennt. | `api.test`, `AgendaLifecycle` mit Agenda und PDF, Verlauf, gleicher Job-ID, später Antwort und genau einem expliziten Cancel. | `826a48f` |
| GP-016 | P1 | in Arbeit | Einfachklick bei Audio kurz zurückstellen, bei Doppelklick nur springen. | `AssignmentStep.test` prüft Audio und Undo, Einzel- und Bereichsauswahl. Browserprüfung unten. | `1a7701b` |
| GP-017 | P1 | offen | Neue TOPs nach „Ohne TOPs“ bleiben im Gesamtmodus | — | — |
| GP-018 | P1 | offen | Gemeinsame Beratung erscheint unmittelbar veraltet | — | — |
| GP-019 | P1 | offen | Quellenpositionen zeigen nach einer früheren Zeilenteilung auf fremden Text | — | — |
| GP-020 | P1 | offen | Umbenennen verändert Zahlen und Zitate im Protokoll | — | — |
| GP-021 | P1 | offen | PDF-Metadaten verdrängen manuelle Korrekturen | — | — |
| GP-022 | P1 | offen | Beim Austausch der Einladung können alte TOPs übernommen werden | — | — |
| GP-023 | P2 | behoben und geprüft | Abruflimit beendet den Block ohne weitere Teilung. | `test_agenda_end_sources` prüft einen Abruf statt 15, Lücken sowie echte Kontextteilung. | `02dbb17` |
| GP-024 | P1 | offen | Unbestätigter Sprechervorschlag gelangt in den Entwurf | — | — |
| GP-025 | P1 | offen | Ein manuell verknüpfter Sprecher aktiviert Vorschläge für andere | — | — |
| GP-026 | P2 | offen | Abgelehnter Vorschlag erscheint unverändert erneut | — | — |
| GP-027 | P1 | offen | Profilzuordnung umgeht die Sitzungsrevision | — | — |
| GP-028 | P2 | offen | Fehlgeschlagene Zuordnung erzeugt ein globales Profil | — | — |
| GP-029 | P1 | behoben und geprüft | Leerraum nach Listenzeichen verlangen. | `test_export_protocol` liest negative Zahlen mit und ohne Aufzählung in drei Formaten. | `62520c8` |
| GP-030 | P1 | behoben und geprüft | Leere Titel vor dem Aufbau zurückweisen. | `test_export_protocol` prüft führende und mittlere Lücken in TXT, DOCX und PDF auf HTTP 400. | `62520c8` |
| GP-031 | P2 | behoben und geprüft | TXT kennzeichnet gestrichene Textteile auch in Tabellen. | `test_protocol_layout` prüft gemischte Hervorhebungen, TXT-Markierung, DOCX-Eigenschaft und PDF-Linien. | `62520c8` |
| GP-032 | P1 | offen | Bestätigte manuelle Korrektur bleibt bei strukturiertem Protokoll gesperrt | — | — |
| GP-033 | P1 | behoben und geprüft | Aussagen aller validierten Blöcke im Entwurf sammeln. | `test_processing_modes` mit Fast und Slow, fünf unterschiedliche Blöcke genau einmal in Reihenfolge, Entwurf unvollständig. | `02dbb17` |
| GP-034 | P2 | offen | Fehlgeschlagene Neuberechnung verdrängt die vorherige Fassung | — | — |
| GP-035 | P1 | behoben und geprüft | Fortschritt und Checkpoints an stabile TOP-Identität, Quellen und Beratung binden. | `test_restart_validates_each_completed_topics_sources` unterbricht nach A. Bei geänderter Agenda A erneut mit Text3, sonst nur B. Transkription jeweils einmal. | `e9442ce` |
| GP-036 | P2 | behoben und geprüft | Server liefert den Inferenzprompt, Offline-Kopie wird abgeglichen. | Unveränderter `test_displayed_prompt_matches_inference_prompt` sowie Nachrichten- und Paneltests grün. | `f3c4764` |
| GP-037 | P2 | behoben und geprüft | Stile anhand der effektiven Serverkonfiguration anbieten. | `test_model_contracts`, `LLMSettingsPanel` und `App` prüfen leeres Modellfeld, llama.cpp, strukturierte Provider und Weitergabe. | `f3c4764` |
| GP-038 | P1 | behoben und geprüft | Log auf Provider, Konfigurations-ID, Zeit und Umfang begrenzen. | `test_model_contracts` prüft bei simuliertem Stream mit Erfolg und Abbruch Marker und Schlüssel. Snapshot bleibt vergleichbar. | `f3c4764` |
| GP-039 | P1 | behoben und geprüft | Health enthält nur Betriebsdaten und Ladezustand. | `test_health_never_enumerates_profiles` mit zehn Markern, Detailroute und gesperrtem Profilabruf, weitere Tests zu 503 und On-Demand. | `4edf704` |
| GP-040 | P2 | behoben und geprüft | Synchronen Probeaufruf auslagern und auf fünf Sekunden begrenzen. | `test_model_contracts` mit Event-Barriere. Health und Jobstatus antworten vor Freigabe, Abbruch gibt Worker frei. | `f3c4764` |
| GP-041 | P2 | behoben und geprüft | Modaler Dialog mit Fokuswechsel und Rückgabe. | `SummaryStep.test` prüft Tab in beide Richtungen, Escape und genau einen Start bei zwei Breiten. | `1a7701b` |
| GP-042 | P3 | offen | Vorgeschlagenes Sitzungsdatum ist UTC und bleibt nach Tageswechsel stehen | — | — |
| GP-043 | P1 | behoben und geprüft | Web und Backend an Loopback, ClusterIP als Standard. | `test_deployment_profiles` prüft gerenderte Bindungen, explizite Freigabe und Service-Typen. | `95808e8` |
| GP-044 | P1 | behoben und geprüft | Leeres Cacheverzeichnis bleibt leer. | Sechs Compose-Renderings und `test_empty_cache_preserves_sqlite_checkpoints_without_file_access` mit gesperrtem Dateizugriff. | `95808e8` |
| GP-045 | P1 | offen | Anleitungen verweisen für Sicherung und Cleanup auf den falschen Speicherort | — | — |
| GP-046 | P1 | behoben und geprüft | GGUF vor dem Dienststart prüfen und dieselbe Revision an das Backend geben. | `test_deployment_profiles` prüft Testbytes und Manifest. `test_cluster_model_identity_controls_second_attempt` erlaubt nur unveränderte belegte Revision. | `95808e8` |
| GP-047 | P1 | behoben und geprüft | Lokalen Digest an Modell, Provider und Dienst binden. | `test_model_contracts` und Deploymenttests mit Alias, eigener Revision und Wechsel. Ohne Digest keine dauerhafte Wiederverwendung. | `f3c4764`, `95808e8` |
| GP-048 | P2 | behoben und geprüft | Splitter, Sprecherregeln und Fallbacks in den Versionsvergleich aufnehmen. | `test_worker_checks_only_relevant_input_dependencies` prüft fünf Änderungen und Gegenproben mit identischem Stand und unabhängiger Zusammenfassung. | `4edf704` |
| GP-049 | P1 | offen | Manifest allein gilt beim Setup als vollständiger Modellsatz | — | — |
| GP-050 | P2 | behoben und geprüft | Nach Prüfsummenfehler vollständige defekte Teile verwerfen. | `test_gemma_download` prüft drei Fälle mit Range-Double, Wiederanlauf ergibt abcd. Ein Netzabbruch erhält brauchbare Teile. | `d3e32e4` |
| GP-051 | P2 | offen | Lokales Vorladen übergibt das benötigte Build-Secret nicht | — | — |
| GP-052 | P1 | offen | Bash wählt Modell-Volumes anhand des Verzeichnisnamens | — | — |
| GP-053 | P2 | offen | Setup kann bei fehlender Oberfläche oder Docker-Fehler Erfolg melden | — | — |
| GP-054 | P1 | offen | Rollback sichert Images, aber nicht die zugehörigen Startdateien | — | — |
| GP-055 | P2 | offen | Updater meldet unbekannte laufende Version als aktuell | — | — |
| GP-056 | P2 | behoben und geprüft | Freigabe an den angezeigten vollständigen Zielhash binden. | `UpdateControls.test` und `test_updates` mit zwei Clients. Fehlendes oder altes Ziel ergibt 409 ohne Auftrag, frische Zustimmung startet genau die neue Version. Aktive Arbeit sperrt weiter. | `d2debfc` |
| GP-057 | P2 | behoben und geprüft | Einzelentscheidungen und gemeinsame Quellen im Research-Adapter erhalten. | `test_research_tools` mit überlappenden Segmenten, aktuellen Entscheidungen, einzelner und unzugeordneter Zeile. | `f88d6b4` |
| GP-058 | P2 | behoben und geprüft | Rollout von Modell und Anwendung abwarten, über nginx prüfen. | `test_deployment_profiles` mit sieben Stub-Verläufen einschließlich fehlendem Modell, externem Dienst und API-Fehler. | `95808e8` |
| GP-059 | P2 | behoben und geprüft | Portierbare Basis, interne, externe und SealedSecret-Variante getrennt. | Drei lokale Kustomize-Renderings und Profiltests zu Images, Secret-Auswahl und Agenda-Standard. | `95808e8` |
| GP-060 | P1 | offen | Manifestaktualisierung übernimmt Großbuchstaben in Imagepfade | — | — |
| GP-061 | P1 | offen | Geprüfte Abhängigkeiten sind nicht fest an die Images gebunden | — | — |
| GP-062 | P2 | behoben und geprüft | Ersten belastbaren Endzustand als letzte Messung verwenden. | `test_monitor_pipeline` mit allen fünf Endzuständen sofort, nach Fehler und nach aktiver Phase. Keine weitere Pause. | `ba52f14` |
| GP-063 | P2 | behoben und geprüft | Extraktion per Attribut lesen und nur vollständige Ergebnisse ausgeben. | `test_research_tools` mit PDF-Fixture, simulierten Antworten, Archivaufruf, UTF-8-Ausgabe und Ablehnung ohne Ergebnisdatei. | `f88d6b4` |
| GP-064 | P3 | behoben und geprüft | Historisches Research-Projekt abgrenzen und Lock aktualisieren. | `uv lock --check --offline` und `uv sync --frozen --dry-run --offline` für beide Projekte, 118 und 163 Pakete. | `f88d6b4` |
| GP-065 | P2 | behoben und geprüft | Gemeinsame lokale Providerprüfung und Identitätsprüfung. | `test_research_tools` mit temporärer DB, Compose-Host bis Probe, fremdem Host, geänderter Identität und laufendem Job. Linux-Bedingung simuliert. | `f88d6b4`, `ba52f14` |
| GP-066 | P3 | offen | Fachanleitungen vermischen alte und aktuelle Ergebnisverträge | — | — |
| GP-067 | P2 | offen | Doppelte Setup-Auswahl verdeckt unwirksame Optionen | — | — |
| GP-068 | P2 | offen | Lokale Stimmvektoren entstehen auch ohne dauerhaftes Merken | — | — |
| GP-069 | P2 | behoben und geprüft | Fehler bei fehlendem Alias reproduziert. Resolver und Dienstname aus der Pod-Konfiguration ableiten. | `proxy_probe.py` mit echtem nginx, Test-DNS und API-Double. Abweichendes Suffix 502, zwei passende Domains jeweils Health und API 200. Zielcluster nicht geprüft. | `95808e8` |
| GP-070 | P2 | behoben und geprüft | Projektcontainer filtern und tatsächlichen lokalen Provider messen. | `test_monitor_pipeline` mit zwei Projekten, llama.cpp, Ollama und Ausfall. Keine fremden Namen oder Fehltexte im JSONL. | `ba52f14` |
| GP-071 | P2 | behoben und geprüft | Einzelgrenze und Gesamtgröße einschließlich 1 MiB für Formulardaten zentral prüfen. Proxys streamen. | `test_upload_admission` mit fester Länge und gestückelt, `UploadStep` und 16 nginx-Proben mit verkleinerten Grenzen, HTTP 200/413. | `f3c4764`, `362982a`, `95808e8` |

## Nachweise

| Test-ID und Befund-IDs | Befehl oder Ablauf mit Voraussetzungen | Ergebnis vor der Änderung | Ergebnis nach der Änderung | Offene Prüflücken |
| --- | --- | --- | --- | --- |

## Gesamtprüfung

Vergleiche die wiederholten Tests und durchgängigen Abläufe mit dem [Prüfprotokoll aus Phase 1](pruefung.md#prüfprotokoll). Weise reale und simulierte Läufe getrennt aus. Dokumentiere auch fehlgeschlagene oder übersprungene Prüfungen sowie Auswirkungen auf bestehende Daten, Installation und Betrieb.

## Abschluss

- Anzahl übernommener und neuer IDs, Summen nach Status und Abgleich mit dem Prüfbericht
- Offene Punkte mit Risiko, Ursache, versuchten Alternativen und nächstem Schritt
- Ergebnis der abschließenden Diff-Prüfung und Zustand des lokalen Arbeitsbaums
