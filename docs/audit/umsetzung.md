# Phase 2 · Umsetzung und Nachprüfung

**Status** · Lokale Umsetzung abgeschlossen. Zielprobe für GP-069 offen.

| Angabe | Wert |
| --- | --- |
| Branch | `codex/audit-and-fixes` |
| Übergabecommit des [Prüfberichts](pruefung.md) | `d680d96ec7066a1401c77e3f97a8fa68dd3ba08e` |
| Getesteter Stand nach den Korrekturen | `23a008123d0e58c160b0d8d52cb984958db9ef77` |
| Zeitraum und Testumgebung | 14.12.2026 · Windows und Ubuntu unter WSL, isolierte Kopien, temporäre Datenbanken, synthetische Eingaben |

## Bearbeitungsstand

Ausgangsstand wie in Phase 1, vor Beginn sauber. Die 71 übernommenen IDs verteilen sich auf P0 (2), P1 (36), P2 (30) und P3 (3). Hinzu kamen GP-072 bis GP-074. Die Commitspalte nennt die relevanten Änderungen und Regressionen. Ergänzende Nachweise stehen unten.

| ID | Priorität | Status | Änderung oder Begründung | Nachweis je Abnahmekriterium | Commit |
| --- | --- | --- | --- | --- | --- |
| GP-001 | P0 | behoben und geprüft | Besitz der Aufnahme transaktional an verbleibende Referenz übertragen, PDF-Belege einbezogen. | `test_upload_lifetime` und T03. Konfliktkopie und Fork in beiden Löschreihenfolgen über drei Prozesse. Audio, Job und PDF bleiben bis zur letzten Referenz lesbar. | `fd57246` |
| GP-002 | P0 | behoben und geprüft | Dokumenttyp und Altbestandsprüfung vor Bereinigung und Auslieferung. | `test_upload_lifetime` prüft WAV, PDF und unbekanntes Format in beiden Schemata. `test_durable_jobs` schützt geteilte und laufende Fälle. Nur PDF im Dry-Run und Apply. | `fd57246` |
| GP-003 | P1 | behoben und geprüft | Nachträglich gebundene Job-IDs in Queue und Cache löschen. | `test_late_job_deletion_evicts_cache_and_queue` prüft drei HTTP-404 vor und nach erneutem Laden sowie entfernte Datei. | `fd57246` |
| GP-004 | P1 | behoben und geprüft | Fehlende Zeile bei positiver Revision ablehnen. Entwürfe sitzungsbezogen löschen oder bewusst unter neuer ID retten. | `test_save_requires_observed_revision`, `App`, `SessionHistory` und T14 in zwei Chrome-Tabs. Gelöschte ID bleibt 404. Eigene Textkopie bekommt neue ID ohne Dateiverweise. | `362982a`, `d579838` |
| GP-005 | P1 | behoben und geprüft | POST und PUT verlangen den gelesenen Stand. Null und fehlender Wert nur für Neuanlage. | `test_upload_admission` mit aktueller, alter und fehlender Revision. `test_session_agenda_jobs` behält die Prüfung der expliziten Annahme mit aktueller Revision. | `362982a`, `a3732ec` |
| GP-006 | P1 | behoben und geprüft | Vorbereitete Revision mitsenden und mit Arbeitssperre, Sitzung und Queue atomar prüfen. | `test_two_starts_are_fenced_at_publication` hält den ersten ASGI-Upload an. Ohne Bearbeitung ein Job, mit Zwischenkorrektur kein Job, Korrektur bleibt. `App` und `api` prüfen die Formularwerte. | `7d72bb9`, `362982a` |
| GP-007 | P2 | behoben und geprüft | Uploads vor der Veröffentlichung gemeinsam zurücknehmen. | `test_upload_admission` mit 413, Schreib- und Queuefehler prüft Verzeichnis und vier Tabellen. `test_pdf_integration` prüft Hashkonflikt 409 und ursprüngliche Quelle. | `362982a`, `4f6d9c2` |
| GP-008 | P2 | behoben und geprüft | Bereiche begrenzen, Suffix und offene Enden unterstützen. | `test_audio_byte_ranges` mit zehn Kombinationen. 1–99 ergibt 1–3/4 und drei Bytes, ungültige Bereiche 416. | `362982a` |
| GP-009 | P2 | behoben und geprüft | SHA-256 und Audio in Blöcken verarbeiten, Dateioperationen auslagern. | `test_parallel_audio_reads_and_digest_are_bounded` prüft zwei angehaltene Downloads, parallelen Status, Hash und Maximalgröße der Lesezugriffe. | `362982a` |
| GP-010 | P1 | behoben und geprüft | Bei fehlenden Modellen nur ausführbare Arbeit beanspruchen. | `test_durable_jobs` mit 503, null Versuchen, gesundem Neustart und genau einer Transkription. Vorhandener Checkpoint bleibt ausführbar. | `4edf704` |
| GP-011 | P1 | behoben und geprüft | Im Endzustand nur eigene offene TOPs zurücksetzen. | `test_version_failure_releases_only_this_jobs_unfinished_tops` prüft Revisionstausch, fremde Job-ID, Korrektur am Nachbar-TOP und idempotentes Nachladen. | `4edf704` |
| GP-012 | P2 | behoben und geprüft | SQLite-Backup vor Migration, Validierung an temporärer Kopie. | `test_resume_pipeline` mit Altspalte, Marker, Journalmodus, Fehler, Erfolg, beiden Resume-Pfaden und Bereinigung. Sicherung enthält die alte Spalte. | `b7919ab` |
| GP-013 | P1 | behoben und geprüft | Entwurf je Tab sofort mit Ausgangsstand sichern. Späte Annahme und Neuberechnung abgleichen. | `App.test` mit angehaltenem Job, Verlauf und popstate innerhalb des Speichertimers. Lokale Korrektur bleibt neben neuem Ergebnis erhalten, auch bei paralleler Annahme. | `d579838`, `f6b95c1` |
| GP-014 | P1 | behoben und geprüft | Sitzungen anhand von IDs und Feldern mit dem Ausgangsstand abgleichen. | `summarySync.test` und `App.test` prüfen verschiedene Namen und konkurrierende TOP-Fassungen. Bei 409 auch für direkte Protokollaktionen kein weiterer PUT. | `d579838`, `f6b95c1` |
| GP-015 | P1 | behoben und geprüft | Abmeldung vom Polling und Abbruch getrennt. | `api.test`, `AgendaLifecycle` mit Agenda und PDF, Verlauf, gleicher Job-ID, später Antwort und genau einem expliziten Cancel. | `826a48f` |
| GP-016 | P1 | behoben und geprüft | Einfachklick bei Audio kurz zurückstellen. Doppelklick springt ohne Bearbeitung. | `AssignmentStep.test` mit Einzel- und Bereichsauswahl, Audio und Undo. T07 in Chrome springt auf 2 s, Undo inaktiv und beide Zuordnungen nach Reload erhalten. | `1a7701b` |
| GP-017 | P1 | behoben und geprüft | Gesamttext vor dem Wechsel zeigen und nur nach Bestätigung ablösen. | `AssignmentStep` und T09. In Chrome zwei TOPs anlegen und einzeln neu berechnen. Zwei IDs, genau die jeweils zugehörige Zeile im Text und im gespeicherten Stand. | `872bd37` |
| GP-018 | P1 | behoben und geprüft | Gemeinsame Beiträge über stabile IDs je TOP auflösen und eigene Zuordnungen vorziehen. | `agendaProposals`, `SummaryStep`, `test_joint_review_round_trip_and_manual_override`. A und B erzeugt, übernommen, neu geladen und exportiert. Bei Einzelzuweisung zu B ändert sich nur A. | `872bd37`, `4f6d9c2`, `e606361` |
| GP-019 | P1 | behoben und geprüft | Zeilenpositionen neu zuordnen und historische Angaben an der TOP-Identität prüfen. | `test_splitting_and_merging_before_joint_row_reindexes_both_reviews` mit Indizes 1 → 2 → 1. `agendaProposals` und `SummaryStep` prüfen Quelle und Sprung nach Verschiebung. | `872bd37`, `4f6d9c2` |
| GP-020 | P1 | behoben und geprüft | Nur eindeutige Sprecherkennungen ersetzen. Geänderte Namen und Titel zur Prüfung markieren. | `test_name_changes_do_not_rewrite_amounts_or_quotes` in drei Formaten und UI-Tests mit 5 Euro, Mai, zwei gleichen Namen, Zitat, Beleg und stabiler ID. | `4f6d9c2`, `5106167` |
| GP-021 | P1 | behoben und geprüft | Manuell geänderte Felder gesondert mitsenden und nach der PDF-Auswertung anwenden. | `test_main` und `App` einschließlich Leeren. T07/08 im Browser. Saal B und 26.07.2026 nach Reload in drei Ausgaben einschließlich DOCX-Tabelle, PDF-Beleg weiter Rathaus. | `362982a`, `f9e9848` |
| GP-022 | P1 | behoben und geprüft | Übernahmen nach PDF-Hash verfolgen und gezielt entfernen. Späte Antworten abmelden. | `App` wechselt A → B mit Erfolg, Fehler und aufgeschobener Verarbeitung, entfernt A und bewahrt eigene TOPs und Metadaten. | `f9e9848` |
| GP-023 | P2 | behoben und geprüft | Abruflimit beendet den Block ohne weitere Teilung. | `test_agenda_end_sources` prüft einen Abruf statt 15, Lücken sowie echte Kontextteilung. | `02dbb17` |
| GP-024 | P1 | behoben und geprüft | Kandidaten getrennt von bestätigten Namen halten. | UI-Tests mit 0,75 und 0,95, Ablehnen, Speichern und Profilübernahme. Kein Vorschlag als Name im Entwurf. `test_speaker_api` prüft Bestätigung. | `5106167` |
| GP-025 | P1 | behoben und geprüft | Sitzungsfreigabe getrennt von einer Einzelzuordnung auswerten. | `test_speaker_suggestions_are_recomputed_after_profile_is_saved` mit und ohne Freigabe. B erhält nur im ersten Fall einen Vorschlag. | `abf476c` |
| GP-026 | P2 | behoben und geprüft | Abgelehnte Paare pro Sitzung vor der Kandidatenauswahl überspringen. | `test_speaker_api` lehnt ab, wiederholt den Abgleich und findet auch ein schwächer bewertetes anderes Profil. Das vorher abgelehnte Profil kann ausdrücklich zugeordnet werden. | `abf476c`, `a0c41c0` |
| GP-027 | P1 | behoben und geprüft | Zuordnung mit Versionskontrolle schreiben und neuen Stand in der Oberfläche abgleichen. | `test_profile_mapping_advances_revision_and_rejects_stale_client` für Bestätigung und manuelle Verknüpfung. Alter Client erhält 409. `App` prüft die Synchronisation. | `abf476c`, `5106167` |
| GP-028 | P2 | behoben und geprüft | Voraussetzungen vor Profilerstellung prüfen und alle Änderungen in einer Transaktion speichern. | `test_failed_manual_link_keeps_database_unchanged` mit 404, fremder Beobachtung, fehlendem Job und simuliertem Schreibfehler. Zähler und Revision unverändert. | `abf476c` |
| GP-029 | P1 | behoben und geprüft | Leerraum nach Listenzeichen verlangen. | `test_export_protocol` liest negative Zahlen mit und ohne Aufzählung in drei Formaten. | `62520c8` |
| GP-030 | P1 | behoben und geprüft | Leere Titel vor dem Aufbau zurückweisen. | `test_export_protocol` prüft führende und mittlere Lücken in TXT, DOCX und PDF auf HTTP 400. | `62520c8` |
| GP-031 | P2 | behoben und geprüft | TXT kennzeichnet gestrichene Textteile auch in Tabellen. | `test_protocol_layout` prüft gemischte Hervorhebungen, TXT-Markierung, DOCX-Eigenschaft und PDF-Linien. | `62520c8` |
| GP-032 | P1 | behoben und geprüft | Manuell akzeptierte Fassung an ihren Text und die aktuellen Beiträge binden. Früheres Speicherformat erkennen. | `test_source_reconciliation` mit Reload. Drei Formate mit Hinweis, alte Belege entfernt. Altbestand mit abgeschlossener Prüfung übernehmbar. Bei abgebrochener Erzeugung weiter 409. | `4f6d9c2`, `23a0081` |
| GP-033 | P1 | behoben und geprüft | Aussagen aller validierten Blöcke im Entwurf sammeln. | `test_processing_modes` mit Fast und Slow, fünf unterschiedliche Blöcke genau einmal in Reihenfolge, Entwurf unvollständig. | `02dbb17` |
| GP-034 | P2 | behoben und geprüft | Teilentwurf mit Prüfung getrennt von vorheriger Fassung speichern und anzeigen. | `test_gemma_integration` für beide Stile und Reload, `SummaryStep` und `test_summary_jobs` zu Teiltext, Vorfassung und paralleler Korrektur. | `4f6d9c2` |
| GP-035 | P1 | behoben und geprüft | Fortschritt und Checkpoints an stabile TOP-Identität, Quellen und Beratung binden. | `test_restart_validates_each_completed_topics_sources` unterbricht nach A. Bei geänderter Agenda A erneut mit Text3, sonst nur B. Transkription jeweils einmal. | `e9442ce` |
| GP-036 | P2 | behoben und geprüft | Server liefert den Inferenzprompt, Offline-Kopie wird abgeglichen. | Unveränderter `test_displayed_prompt_matches_inference_prompt` sowie Nachrichten- und Paneltests grün. | `f3c4764` |
| GP-037 | P2 | behoben und geprüft | Stile anhand der effektiven Serverkonfiguration anbieten und beim Senden prüfen. | `test_model_contracts`, `LLMSettingsPanel` und `App` prüfen leeres Modellfeld, llama.cpp, strukturierte Provider und verspätete Antwort. Kein PUT durch bloßes Laden. | `f3c4764`, `df82418` |
| GP-038 | P1 | behoben und geprüft | Log auf Provider, Konfigurations-ID, Zeit und Umfang begrenzen. | `test_model_contracts` prüft bei simuliertem Stream mit Erfolg und Abbruch Marker und Schlüssel. Snapshot bleibt vergleichbar. | `f3c4764` |
| GP-039 | P1 | behoben und geprüft | Health enthält nur Betriebsdaten und Ladezustand. | `test_health_never_enumerates_profiles` mit zehn Markern, Detailroute und gesperrtem Profilabruf, weitere Tests zu 503 und On-Demand. | `4edf704` |
| GP-040 | P2 | behoben und geprüft | Synchronen Probeaufruf auslagern und auf fünf Sekunden begrenzen. | `test_model_contracts` mit Event-Barriere. Health und Jobstatus antworten vor Freigabe, Abbruch gibt Worker frei. | `f3c4764` |
| GP-041 | P2 | behoben und geprüft | Modaler Dialog mit Fokuswechsel und Rückgabe. | `SummaryStep.test` prüft Tab in beide Richtungen, Escape und genau einen Start bei zwei Breiten. | `1a7701b` |
| GP-042 | P3 | behoben und geprüft | Datum bei jeder neuen Sitzung aus dem lokalen Kalender bestimmen. | `App.test` mit simuliertem Tageswechsel und manuellem Datum. T08 belegt Übernahme des eigenen Datums nach Wiederöffnung. | `f9e9848` |
| GP-043 | P1 | behoben und geprüft | Web und Backend an Loopback, ClusterIP als Standard. | `test_deployment_profiles` prüft gerenderte Bindungen, explizite Freigabe und Service-Typen. | `95808e8` |
| GP-044 | P1 | behoben und geprüft | Leeres Cacheverzeichnis bleibt leer. | Sechs Compose-Renderings und `test_empty_cache_preserves_sqlite_checkpoints_without_file_access` mit gesperrtem Dateizugriff. | `95808e8` |
| GP-045 | P1 | behoben und geprüft | Speicherorte nach Betriebsart trennen, Cleanup erklären und Offline-Sicherung mit Wiederherstellung anbieten. | `test_session_backup` mit SQLite-Backup, Wiederherstellung in leerer Umgebung, Profil, Transkript, Audio- und PDF-Hash. Belegte Ziele und defekte Sicherung abgewiesen. | `9a4f34b`, `3c28c3f`, `40e90e2` |
| GP-046 | P1 | behoben und geprüft | GGUF vor dem Dienststart prüfen und dieselbe Revision an das Backend geben. | `test_deployment_profiles` prüft Testbytes und Manifest. `test_cluster_model_identity_controls_second_attempt` erlaubt nur unveränderte belegte Revision. | `95808e8` |
| GP-047 | P1 | behoben und geprüft | Lokalen Digest an Modell, Provider und Dienst binden. | `test_model_contracts` und Deploymenttests mit Alias, eigener Revision und Wechsel. Ohne Digest keine dauerhafte Wiederverwendung. | `f3c4764`, `95808e8` |
| GP-048 | P2 | behoben und geprüft | Splitter, Sprecherregeln und Fallbacks in den Versionsvergleich aufnehmen. | `test_worker_checks_only_relevant_input_dependencies` prüft fünf Änderungen und Gegenproben mit identischem Stand und unabhängiger Zusammenfassung. | `4edf704` |
| GP-049 | P1 | behoben und geprüft | Dateiliste, Revision und Hashes vor dem Abschalten prüfen. Prüfsummendatei wie im Container lesen. | `test_setup_commands` mit gültigem Satz, fehlendem Projektor, alter Prüfsumme, CRLF und leerem Manifest. Defekter Satz auch nach erfolgreichem Converter vor down erkannt. | `9a4f34b`, `b4321c6` |
| GP-050 | P2 | behoben und geprüft | Nach Prüfsummenfehler vollständige defekte Teile verwerfen. | `test_gemma_download` prüft drei Fälle mit Range-Double, Wiederanlauf ergibt abcd. Ein Netzabbruch erhält brauchbare Teile. | `d3e32e4` |
| GP-051 | P2 | behoben und geprüft | Token und CA über BuildKit bereitstellen, leere Secrets vor Vorladen ablehnen. | Shell- und Compose-Proben für CPU/GPU, `test_image_dependencies` mit 15 realen Shellzweigen der drei Dockerfiles. Updater mit 15 Varianten. Ohne Token und ohne Vorladen gültiger Compose-Buildplan. | `95808e8`, `9a4f34b`, `fb7b5e3`, `a3d4e49`, `a283e10` |
| GP-052 | P1 | behoben und geprüft | Volume-Namen ausschließlich aus der aktiven Compose-Auflösung beziehen. | `test_setup_commands` mit fehlender Auflösung. `test_cache_delete_uses_the_rendered_project_only` für Upper_A-BC und alternate, je genau zwei eigene Cache-Volumes im Double. | `9a4f34b`, `bb78fb5` |
| GP-053 | P2 | behoben und geprüft | Prozessfehler weitergeben und Web, Gateway und API prüfen. | `test_setup_commands` mit Webausfall, Timeout, up, restart und down, dazu `tests/setup.Tests.ps1`. Kein falscher Erfolg oder selbsttätiges Löschen bei Zeitüberschreitung. | `9a4f34b` |
| GP-054 | P1 | behoben und geprüft | Startdateien mit den zugehörigen Images im Journal festhalten. | `test_worker` mit lokalem Fast-Forward, Skript B endet mit 47, Skript A läuft nach Rückfall. Wiederholung und Journalbereinigung geprüft, Docker simuliert. | `dc861aa` |
| GP-055 | P2 | behoben und geprüft | Übereinstimmende Laufzeitlabels verlangen und getrennte Aktualisierung erklären. | `test_worker` mit fehlenden, ungültigen, gemischten, alten und aktuellen Labels. Falsche Revision nach Start löst Rollback aus. Supervisor siehe GP-072. | `dc861aa`, `61d8438` |
| GP-056 | P2 | behoben und geprüft | Freigabe an den angezeigten vollständigen Zielhash binden. | `UpdateControls.test` und `test_updates` mit zwei Clients. Fehlendes oder altes Ziel ergibt 409 ohne Auftrag, frische Zustimmung startet genau die neue Version. Aktive Arbeit sperrt weiter. | `d2debfc` |
| GP-057 | P2 | behoben und geprüft | Einzelentscheidungen und gemeinsame Quellen im Research-Adapter erhalten. | `test_research_tools` mit überlappenden Segmenten, aktuellen Entscheidungen, einzelner und unzugeordneter Zeile. | `f88d6b4` |
| GP-058 | P2 | behoben und geprüft | Rollout von Modell und Anwendung abwarten, über nginx prüfen. | `test_deployment_profiles` mit sieben Stub-Verläufen einschließlich fehlendem Modell, externem Dienst und API-Fehler. | `95808e8` |
| GP-059 | P2 | behoben und geprüft | Portierbare Basis, interne, externe und SealedSecret-Variante getrennt. | Drei lokale Kustomize-Renderings und Profiltests zu Images, Secret-Auswahl und Agenda-Standard. | `95808e8` |
| GP-060 | P1 | behoben und geprüft | Vom Build gelieferte Referenzen vor der Ersetzung auf Repository, SHA und Suffix prüfen. | `test_update_manifests` mit gemischter Schreibweise, fehlenden und doppelten Einträgen, keine Teiländerung bei Fehler. Drei Profile nach synthetischer Aktualisierung gerendert. | `2ac7d32` |
| GP-061 | P1 | behoben und geprüft | Gebundene Exporte mit Hashprüfung und Inventarvergleich je Image. Getrennte CUDA-12.8-Ergänzung. | `test_image_dependencies` mit absichtlicher Versionsabweichung je Ziel. Vier Resolverpläne entsprechen den Auditinventaren. Build prüft tatsächlich installierte Pakete, Imagebau lokal nicht ausgeführt. | `a3d4e49`, `46120ee` |
| GP-062 | P2 | behoben und geprüft | Ersten belastbaren Endzustand als letzte Messung verwenden. | `test_monitor_pipeline` mit allen fünf Endzuständen sofort, nach Fehler und nach aktiver Phase. Keine weitere Pause. | `ba52f14` |
| GP-063 | P2 | behoben und geprüft | Extraktion per Attribut lesen und nur vollständige Ergebnisse ausgeben. | `test_research_tools` mit PDF-Fixture, simulierten Antworten, Archivaufruf, UTF-8-Ausgabe und Ablehnung ohne Ergebnisdatei. | `f88d6b4` |
| GP-064 | P3 | behoben und geprüft | Historisches Research-Projekt abgrenzen und Lock aktualisieren. | `uv lock --check --offline` und `uv sync --frozen --dry-run --offline` für beide Projekte, 118 und 163 Pakete. | `f88d6b4` |
| GP-065 | P2 | behoben und geprüft | Gemeinsame lokale Providerprüfung und Identitätsprüfung. | `test_research_tools` mit temporärer DB, Compose-Host bis Probe, fremdem Host, geänderter Identität und laufendem Job. Linux-Bedingung simuliert. | `f88d6b4`, `ba52f14` |
| GP-066 | P3 | behoben und geprüft | Historische Beispiele datiert und aktive Fach- und Betriebsanleitungen angepasst. | Abgleich mit 33 Backend- und acht UI-Fällen für Modi, Altsitzung, Stil, striktes PDF-Schema, Nummerierung und gemeinsame Beratung. Neues Browserprofil in T07. | `63145c4`, `315f9cc`, `40e90e2` |
| GP-067 | P2 | behoben und geprüft | Build-Entscheidung je Aktion vereinheitlichen und nicht unterstützte Kombinationen erklären. | `test_setup_commands` in Bash und PowerShell mit auto, true, false, eigenen Tags, Pull-Policy und No-Cache. Ungeeignete Optionen vor down abweisen, Compose als Alternative dokumentiert. | `9a4f34b`, `3c28c3f`, `b4321c6` |
| GP-068 | P2 | behoben und geprüft | Automatische lokale Vektoren an Freigabe binden. Bei manueller Zuordnung nur ausgewählte Stimme ohne Überschneidungen auswerten. | `test_main`, `test_speaker_recognition`, `test_manual_embedding_stays_local_to_requested_voice_until_last_reference` mit beiden Schalterstellungen, Nachberechnung und letzter Referenz. | `abf476c`, `5106167`, `165d0e9`, `40e90e2` |
| GP-069 | P2 | lokal behoben, Zielprobe offen | Der Fehler ohne DNS-Alias ist reproduzierbar. Resolver und Dienstname aus der Pod-Konfiguration ableiten. | `proxy_probe.py` mit echtem nginx, Test-DNS und API-Double. Abweichendes Suffix 502, zwei passende Domains jeweils Health und API 200. Historischer Alias und Abnahme im Zielnamespace bleiben offen. | `95808e8`, `3ac1c6d` |
| GP-070 | P2 | behoben und geprüft | Projektcontainer filtern und tatsächlichen lokalen Provider messen. | `test_monitor_pipeline` mit zwei Projekten, llama.cpp, Ollama und Ausfall. Keine fremden Namen oder Fehltexte im JSONL. | `ba52f14` |
| GP-071 | P2 | behoben und geprüft | Einzelgrenze und Gesamtgröße einschließlich 1 MiB für Formulardaten zentral prüfen. Proxys streamen. | `test_upload_admission` mit fester Länge und gestückelt, `UploadStep` und 16 nginx-Proben mit verkleinerten Grenzen bis FastAPI. Acht Jobs und zwölf Dateien, übrige Fälle HTTP 413. | `f3c4764`, `362982a`, `95808e8`, `3ac1c6d` |
| GP-072 | P2 | behoben und geprüft | Beim separaten lokalen Build auch das Updater-Image vor dem Abschalten bauen. Sonst bleibt trotz Containerwechsel die alte Supervisor-Datei im Image. | Beide Shells meldeten bei simuliertem Buildfehler Erfolg. Jetzt je ein gezielter Build, mit und ohne Cache. Abbruch vor down bei Fehler. | `61d8438` |
| GP-073 | P1 | behoben und geprüft | Die gebundenen Linux-Inventare scheiterten an drei Paketständen. Backend-Images auf Python 3.11 mit filelock 4.5.3, Pillow 13.0.0 und semver 3.2.1 aktualisiert. | Vier reale pip-audit-Läufe vorher und nachher. Je 87 weitere Meldungen vorher, danach keine außerhalb der unveränderten Ausnahmen. Python 3.10 bleibt Kompatibilitätstest. | `46120ee` |
| GP-074 | P2 | behoben und geprüft | Beim Export eines Gesamtgesprächs ohne TOPs erschienen unveränderte Quellen veraltet. Alle Zeilen an den Entwurf binden und Altbestände ohne Indizes beim Export ergänzen. | `test_whole_session_export_checks_all_lines_including_legacy_jobs` erst zweimal rot. Fast und Slow grün, echter Textwechsel bleibt erkennbar. T09 prüft den Altstand nach Neustart in allen drei Formaten. | `cafee0c` |

## Nachweise

Die Nummern entsprechen dem [Prüfprotokoll der ersten Phase](pruefung.md#prüfprotokoll).
Die Zeilen oben nennen die Tests pro ID, die Tabelle unten ordnet ihnen die Vergleichsläufe zu.
Alle Dateipfade für Python-Tests beziehen sich auf `app/backend/tests/` oder
`scripts/tests/`. Frontendtests liegen in `app/frontend/src/`. Für die wiederholten
Prüfungen dienten Git-Archive ohne lokale Overrides, Benutzerdaten und Zugangsdaten.

| Test-ID und Schwerpunkt | Befehl oder Ablauf | Ausgangslage in Phase 1 | Ergebnis in Phase 2 | Grenze oder Ersatz |
| --- | --- | --- | --- | --- |
| T00 · Ausgangsstand | `git status --short --branch`, `git rev-parse HEAD main`, `git ls-files`, Vergleich mit Übergabe und Basis | 240 Pfade, Produkt wie main bei `60a7e7f` | Übergabe `d680d96` sauber übernommen. Jetzt 266 Pfade. | Lokale Installation ausgelassen. |
| T01 · Backend | `python image_dependencies.py export test`, `uv pip sync --require-hashes`, in `app/backend` dann `python -m pytest -ra --tb=short -o addopts= --durations=12` | 973 bestanden, Promptvergleich rot, neun Windows-Skips | 1.101 bestanden unter Linux einschließlich unverändertem Promptvergleich und 15 Shellfällen. | Transkription und Modelle simuliert. Weitere Läufe unten. |
| T02 · Oberfläche | `npm ci --no-fund --no-audit --prefer-offline`, `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` | 207 Tests in 16 Dateien. Hauptdatei 537,75 kB | 250 Tests in 17 Dateien, alle Befehle erfolgreich. Hauptdatei 553,52 kB, gzip 167,83 kB. | Node 24, CI 22. Vite-Größenwarnung und npm-Hinweis auf esbuild bleiben. |
| T03 · GP-001–006, 010–012, 035 | `test_upload_lifetime`, `test_durable_jobs`, `test_summary_jobs`, `test_session_agenda_jobs`, `test_resume_pipeline` und Prozesswechsel unten | Prüfungen grüner Normalpfade ließen Kopie und verspätete Bindung offen. | Letzte Referenz entscheidet. Sicherung enthält Altbestand, Queue und Sitzungsstände bleiben konsistent. | Kontrollierter Prozesswechsel, kein physischer Stromausfall. |
| T04 · GP-045, 049–056, 067, 072 | Wurzel, `python -m unittest discover -s scripts/updater -v`, `python -m pytest scripts/tests -ra --tb=short`, `powershell -NoProfile -File tests/setup.Tests.ps1` | 13 und zwei Tests, PowerShell PASS | 17 und 108 Tests bestanden, PowerShell PASS. Auf Linux zusätzlich 17 sowie 81 mit 27 Skips. | Linux ohne PowerShell (24) und Kustomize (3). Windows hat alle 108 ausgeführt. Git lokal, Docker-/HTTP-Aufrufe im Setup simuliert. |
| T05 · GP-049, 052, 053, 067 | Git Bash `bash -n` für `setup.sh`, `k8s/deploy.sh` und beide Modell-Entrypoints. Linux `test_setup_defaults` | Vier Syntaxprüfungen, neun Ersatzaufrufe | Vier Syntaxprüfungen und 15 native POSIX-Fälle bestanden. Beide Setup-Einstiege zusätzlich mit 48 isolierten Aufrufen. | Win- und Linux-Shells real, keine Hostinstallation. |
| T06 · GP-043–047, 051, 058, 059, 069, 071 | `test_deployment_profiles`, `test_model_deployment_config`, Compose `config` und `build --print`, `kubectl kustomize` für `k8s`, `k8s/external` und `k8s/secrets` | Offene Bindungen, leere Cacheoption unwirksam, gemischte DNS-Suffixe | 26 Profiltests und 22 Modellkonfigurationsfälle. Je drei Cachevarianten mit CPU und GPU. Eigene Freigabe und geänderte Identität getrennt geprüft. | Kein Engine-Start, kein Clusterzugriff. nginx-Probe unten. |
| T07 · GP-006, 015, 016, 021 | Chrome, 360 × 760. Slow, WAV und PDF-Vorprüfung. Worker anhalten, Browser offline, Worker freigeben, online, Doppelklick auf Zeile 2 und Reload | Polling erholte sich, Doppelklick änderte Zuordnung. | Genau ein Pipeline-POST. Audio 206, Sprung auf 2 s, Undo inaktiv. Vor und nach Reload [0, 0]. | Echte Uploads und SQLite, Modellantworten fest vorgegeben. |
| T08 · GP-020, 021, 029, 041 | Protokoll bearbeiten, speichern, Reload, Verlauf, Öffnen, Prüfung akzeptieren, drei Browserdownloads auslesen und mit SQL und GET vergleichen | Korrektur erhalten, Fokus entkam dem Dialog. | Ort, Datum, Korrektur und −500 in allen drei Dateien. Tab, Umschalt+Tab und Escape bei 360 und 1280 px. Abbrechen startet keine Arbeit. | Kein Screenreader- oder Druckertest. |
| T09 · GP-017, 074 | API-Start Fast ohne Einladung mit `skip_agenda_detection=true`. Gesamttext exportieren, in Chrome öffnen, zwei TOPs anlegen und einzeln berechnen, Reload | Einzelstart nach Wechsel scheiterte. | Gesamttext erst nach Bestätigung abgelöst. Genau zwei selektive Starts. Antrag und Ergebnis enthalten je ihre Zeile. Fast-Hinweis auch im Gesamttext korrekt. | Echte Verarbeitungskette mit quellenabhängiger Textantwort als Double. |
| T10 · GP-001, 005, 006 | Während der Transkription Modus und Titel ändern, altes PUT, Konfliktkopie, Original löschen. Separater Abbruch | Audio der Kopie danach 404 | Modus 409, Titel 200, veraltet 409. Manueller Titel bleibt. Kopie vor und nach Löschung 200, zwei Zeilen. Cancel 200 und Endzustand `cancelled`. | Kontrollierter Haltepunkt. |
| T11 · GP-003–009, 071 | `test_upload_admission` und `test_upload_lifetime`, Barriere in zwei parallelen Uploads, Fehler beim Schreiben und Einreihen | Zwei Starts 200 und überschriebene Korrektur, verwaiste Dateien | Höchstens ein Start, nach Korrektur keiner. 409 und 413 ohne Rückstände. Bytebereiche und parallele Statusanfrage erfolgreich. | Begrenzte synthetische Dateien. |
| T12 · GP-002, 024–028, 039, 068 | `test_speaker_api`, `test_speaker_recognition`, `test_main`, Dokumentbereinigung mit Frist und gemischten Typen | Zuordnungen ohne Revision, neue Vorschläge trotz Ablehnung, Audio gelöscht | Vorschläge und Profile getrennt. Nur freigegebene lokale Referenzen. Audio bleibt erreichbar. | Fake-Vektoren und synthetische Dateien. |
| T13 · GP-010–012, 040, 046–048 | Modellausfall, Versionswechsel, altes Schema, Diagnose an Barriere, zweiter Versuch mit und ohne Digest | Auftrag verbraucht, TOP blieb wartend, Testlauf migrierte, Health verzögert | 503 ohne verlorenen Versuch, kein wartender Restzustand, keine Migration im Dry-Run. Health vor der Freigabe, Fortsetzung nur bei identischer belegter Revision. | Kein tatsächlicher GPU-Speichermangel. |
| T14 · GP-004, 013–015, 018–022, 024, 037, 042 | `App`, `AgendaLifecycle`, `summarySync`, `SummaryStep`, `UploadStep` und zwei Chrome-Tabs | Paralleler Name ging verloren, alte Antwort oder Navigation konnte neuere Arbeit verdrängen. | Konflikt pausiert Speichern. Lokale Korrekturen und getrennte Quellen bleiben erhalten. Gelöschte ID auch nach Browserneustart 404, eigene Kopie möglich. | Kurze Zeitfenster und Tageswechsel mit kontrollierter Uhr. |
| T15 · GP-018–023, 029–038, 074 | Quellen-, Export- und Generierungstests mit eigener Antwort pro Block und abgebrochener Prüfung | Verlorene Blöcke, falsche Belege und Vorzeichen, gesperrte manuelle Fassung | Alle fünf Blöcke im Entwurf. Einzel- und gemeinsame Quellen, Übernahme alter und neuer manueller Fassungen, positive und negative Exportfälle bestanden. | Keine Aussage zur Qualität realer Modelle. |
| T16 · GP-049–056, 062, 067, 070, 072 | `test_gemma_download`, `test_setup_commands`, `test_monitor_pipeline`, Updater mit lokalem Git und Skripten A/B | Defekter Teil unverändert, unbekanntes Image als aktuell, Weiterzählung nach Ende | Wiederanlauf liefert abcd. Bei Fehler 47 wird A wieder ausgeführt. Gemischte Labels sperren Erfolg. Eine letzte Messung je Endzustand. | Containerwechsel und Messwerte simuliert. |
| T17 · GP-061, 064, 073 | AST-, Datei- und Linkprüfung, je Projekt `uv lock --check --offline --no-python-downloads` und `uv sync --frozen --dry-run --offline --no-python-downloads` | 94 Python-Dateien, Research-Lock abweichend | 109 Python-Dateien, beide Locks konsistent mit 163 und 118 Paketen. YAML, TOML, Paket-JSON, drei SVGs, sieben Rasterbilder und relative Dokumentlinks geprüft. | `tsconfig.json` enthält Kommentare. Nach Fehler des reinen JSON-Parsers mit TypeScript erfolgreich gelesen. Dry-Run installiert keine Modelle. |
| T18 · GP-038, 043, 046–048, 051, 058–061, 069, 071, 073 | Workflow und Dockerfiles, `test_update_manifests`, `test_image_dependencies`, vier Resolverpläne und `pip-audit` | Gemischte Großschreibung, ungebundene Images, Prompt im Log | Acht Manifest- und elf Imagefälle. Versionsdrift wird pro Ziel abgelehnt. Synthetischer Marker und Schlüssel fehlen im normalen Streamlog. | Keine Registry, kein GitHub-Runner oder realer Build. |
| T19 · GP-057, 063–065 | `test_research_tools` mit PDF-Fixture, CLI-Ausgabe, überlappenden Zeilen und lokaler Providerprobe | TypeError und leere Zuordnung | 13 Tests bestanden, kontrollierte Ablehnung ohne Ergebnisdatei, gemeinsame Beiträge je einmal. | Keine historischen Gewichte oder Sitzungskopien. |
| T20 · GP-035 | Zwei Prozesse, gemeinsamer SQLite-Stand. Nach A unterbrechen, nach Neustart Zuordnung von [0, 1, null] auf [0, 1, 0] ändern | A enthielt nur Text1 bei angeblich zwei Beiträgen. | Einmalige Transkription. A im zweiten Versuch mit Text1 und Text3 sowie Indizes [0, 2], B mit Text2. Bei identischer Agenda nur B erneut erforderlich. | Prozesswechsel real. Stopp, Transkript, Agenda- und Textantworten simuliert. |

## Gesamtprüfung

### Getestete Stände und Wiederholbarkeit

Die Änderungen am Produkt enden bei `23a0081`. Das Frontend ist seit
`f6b95c1` unverändert. Der separate Frontendlauf und der im Browser verwendete
Produktionsbuild stammen aus dem Archiv von `46120ee`. Der Vergleich mit
`23a0081` ergibt keinen Unterschied unter `app/frontend/`. Alle Browserdienste
liefen nur auf Loopback und wurden nach der Prüfung beendet.

| Stand | Umgebung und Methode | Beobachtung |
| --- | --- | --- |
| `3c28c3f`, `a3d4e49` | Python 3.11 unter Windows, Zwischenläufe | Erst zwei PDF-Fixtures ohne aktuelle Revision und ein zeitabhängiger Heartbeat-Test rot. Revisionen in `a3732ec` ergänzt. Der zweite Lauf scheiterte nur am Heartbeat. |
| `46120ee` | Python 3.11.18 unter Windows mit gebundenem Testexport | 1.081 bestanden, 15 POSIX-Skips. Auch der Heartbeat bestand mit unveränderter Zeitgrenze. |
| Zwischenstand mit GP-061 | Python 3.10.22 unter Windows, 46 Pakete | 1.081 bestanden, dieselben 15 Skips. Die späteren 11 Imageprüfungen und 17 Updater-Tests ebenfalls bestanden. Keine vollständige Wiederholung des Endstands auf 3.10. |
| `e606361` | Linux unter WSL, CPython 3.11.18, SQLite auf temporärem Linux-Dateisystem | 1.099 bestanden in 561,08 s. Alle 15 POSIX-Fälle ausgeführt. |
| `23a0081` | Linux unter WSL, gleiches Paketinventar, eigenes `TMPDIR` auf tmpfs für Testdatenbanken | **1.101 bestanden, keine Skips** in 89,54 s. Zwei zusätzliche Altdatenfälle. |
| `23a0081` | Windows, Python 3.11.18, gezielte Wiederholung der geänderten Bereiche einschließlich Sprecher, Protokoll und Heartbeat | **80 bestanden**. Außerdem T04–T06, T07–T10 und T20 wiederholt. |

Für Linux wurde der Testexport mit `uv 0.13.15` und dem Ziel
`x86_64-manylinux_2_35` per `--target` und Hashprüfung in ein temporäres
Verzeichnis synchronisiert. Python 3.11.18 und die Pakete wurden zusammen mit
dem Git-Archiv in eine eigene Linux-Testumgebung kopiert. Die CI baut eine
virtuelle Umgebung aus demselben Export. Die Warnung von Starlette zum
TestClient mit httpx bleibt sichtbar. Ein früher Windows-Lauf für Datenzugriffe
deckte zusätzlich einen Verbindungswrapper ohne SQLite-Trace-Methode und
zwei abweichende Testannahmen zu Quellen und Modellidentität auf. Nach
Korrektur in `4f6d9c2` bestanden die zugehörigen Prüfungen.

In zwei Windows-Durchläufen brach die Git-Vorbereitung eines Updater-Tests mit
Exit 128 bei `git add version` im temporären Ursprung ab. Der unveränderte
Test lief mit separatem temporärem Ordner und ohne geerbte Git-Konfiguration
erfolgreich. Weitere Läufe unter Windows und Linux bestätigten alle 17 Fälle.
Der genaue Auslöser des sporadischen Fehlers ist ungeklärt. Auch beim Anlegen
eines lokalen Git-Objekts gab es vorübergehend einen Schreibfehler. Das Objekt
ist lesbar und die vollständige Git-Integritätsprüfung war erfolgreich.

### Sitzungen, Wiederanlauf und Dateien

- **T03** verwendete zusätzlich zum Regressionstest drei Prozesse mit echtem
  FastAPI-Lebenszyklus. Prozess 1 legte Elternsitzung, Kopie oder Fork sowie
  synthetische WAV- und PDF-Dateien an und löschte die erste Sitzung. Prozess 2
  lud die andere Sitzung samt Job und beiden Dateien und löschte die letzte
  Referenz. Prozess 3 bestätigte 404 und das Fehlen der Dateien. Je zwei
  Löschreihenfolgen und zwei Kopierarten ergaben zwölf erfolgreiche Kontrollen.
- **T07 bis T10** verwendeten Chrome über Playwright CLI, den Vite-Build,
  Uvicorn, FastAPI mit echtem Worker und eine eigene SQLite-Datei. Ein vier
  Sekunden langes stummes Mono-WAV mit 16 kHz und die einseitige Testeinladung
  aus `pdf_fixtures` waren echte Uploads. Die Transkription lieferte feste
  Abschnitte A und B bei 0–2 und 2–4 Sekunden. Die PDF-Antwort enthielt
  „1 Rat“ und „Rathaus“. Das Text-Double gab nur die jeweils übergebenen
  Beispielsätze wieder. Die kleinen Antworten bilden keine fachliche Abnahme
  der PDF-Erkennung oder des Modells.
- **T07** korrigierte die Vorprüfung auf „Saal B“ und `2026-07-26`.
  Der simulierte Netzausfall führte zu erwarteten Fehlern der Statusabfrage.
  Nach Wiederverbindung lief dasselbe Polling weiter. Ein zuvor abgebrochener
  Browserdurchgang während der Dateiauswahl erzeugte einen zweiten
  PDF-Vorprüfauftrag im Testbestand. Für die Sitzung gab es genau einen
  Pipeline-Start. Die separate PDF-Quelle behielt „Rathaus“.
- **T08** verglich „Audit Korrektur 47. Kein Beschluss. -500 €“ mit
  `summaries` in SQLite, GET und dem tatsächlich heruntergeladenen TXT
  (758 Byte), DOCX (37.182 Byte) und PDF (2.498 Byte). UTF-8, python-docx
  einschließlich Metadatentabelle und pdfplumber bestätigten Text, Vorzeichen,
  Datum, Ort und Hinweis auf die frühere Fassung. Zusätzliche Exporte mit
  Transkript enthielten auch den zweiten Beitrag.
- **T09** erzeugte ohne Einladung das Gesamtgespräch. Bei der Kontrolle
  fiel GP-074 auf. Vorhandene Altbestände nach Dienstneustart und ein neu
  erzeugtes Gespräch lieferten anschließend in allen Formaten den Fast-Hinweis
  ohne falsche Änderungswarnung. Nach bewusster Ablösung entstanden zwei
  verschiedene TOP-IDs, `skipped_assignment=false` und [0, 1]. Browser,
  gespeicherte Zusammenfassungen und Exporte zeigten beim Antrag nur den
  ersten und beim Ergebnis nur den zweiten Beitrag. Bei Export mit Anhang
  erschien jeder Satz einmal im Text und einmal im Transkript.
- **T10 und T14** trennten zwei Fälle. Die serverseitige Konfliktkopie
  behielt ihre Aufnahme nach Löschen des Originals auch nach Prozessneustart.
  Bei einer bereits gelöschten Sitzung rettete der noch offene Tab nur den
  Text. Die Oberfläche wies auf das Fehlen von Audio und PDF hin.
- **T20** unterbrach wie in Phase 1 den Worker nach dem ersten geschriebenen
  `summary_progress` mit `WorkerStopped`. Versuch 1 endete in der Warteschlange.
  Versuch 2 veröffentlichte mit der vervollständigten Agenda den neuen
  Quellenstand. Die gespeicherten Zeilen-IDs von A entsprachen dem tatsächlich
  verwendeten Text. Die unveränderte Gegenprobe ist als Regressionstest enthalten.

### Betrieb und Lieferkette

- Die [Sicherungsanleitung](../installation.md#sicherung-und-wiederherstellung)
  unterscheidet Compose-Volume, Entwicklung und PVC. Die Sicherung verwendet
  die SQLite-Backup-API. Weder ein Datenbank-Dry-Run noch ein Update löscht
  pauschal Altbestände. Die explizite Bereinigung erfordert eine Sicherung
  einschließlich der Dateien. Beim regulären Speichern bestehender Sitzungen
  müssen Clients die aktuelle Revision mitsenden.
- Loopback und ClusterIP sind die Standardbindungen. Eigene Freigaben müssen
  bewusst konfiguriert werden. Im Setup bleiben `auto` und `true` für lokale
  Builds zulässig. Eigene Tags, Pull-Regeln und externe Images laufen über
  das dokumentierte Compose-Verfahren. Updater und Gateway werden separat
  aktualisiert. Die automatische lokale Stimmverarbeitung setzt eine
  Freigabe voraus. Dauerhafte Profile benötigen eine ausdrückliche Zuordnung.
- **T06 und GP-071** nutzten in WSL einen isolierten Netzwerknamespace mit
  nginx 1.18, Test-DNS und [Proxyprobe](../../scripts/tests/proxy_probe.py).
  Bei der zusätzlichen Kopplung an FastAPI wurden die empfangenen Multipart-Bytes
  unverändert über eine Pipe an TestClient und Wegwerf-SQLite übergeben.
  Je Datei waren 4.096 Byte erlaubt, insgesamt 1.056.768 Byte einschließlich
  Formular. Jeweils ein Byte darüber ergab 413. Beide Proxys und Domains
  ergaben 16 korrekte Antworten und acht Jobs mit zwölf Dateien. Ein echter
  Upload über mehrere GiB sowie die Belastung von Speicher und Proxy sind ungemessen.
- Für **T18** wurden die COPY-Quellen, 27 Shellabschnitte der Dockerfiles,
  Workflow-Bedingungen und die Paketpläne geprüft. CPU x86_64 und aarch64
  ergaben 145 und 130 Pakete. GPU und Blackwell ergaben je 145.
  `pip-audit 2.10.0` meldete bei jedem aktualisierten Ziel keine weiteren
  Treffer außerhalb der 16 bestehenden Ausnahmekennungen. Pro Ziel wurden
  20 Meldungen ignoriert. Gründe, Versionsbindung und Grenzen stehen in
  [image-builds.md](../image-builds.md). Der Linux-Interpreter für die
  CUDA-Images wurde isoliert bezogen und für die Tests ausgeführt.

## Abschluss

| Priorität | Übernommen | Neu | Behoben und geprüft | Lokal behoben, Zielprobe offen |
| --- | ---: | ---: | ---: | ---: |
| P0 | 2 | 0 | 2 | 0 |
| P1 | 36 | 1 | 37 | 0 |
| P2 | 30 | 2 | 31 | 1 |
| P3 | 3 | 0 | 3 | 0 |
| **Gesamt** | **71** | **3** | **73** | **1** |

Der Abgleich umfasst die 59 Fehler, elf Verbesserungen und den einen
Verdachtsfall der Übergabe sowie die drei neuen Fehler. Alle ursprünglichen IDs
haben ihre Priorität behalten. Keine ID wurde verworfen oder als Dublette entfernt.

**GP-069 bleibt für die Zielumgebung offen.** Die ursprünglichen
DNS-Suffixe unterschieden sich. Ohne Alias lieferte nginx in der Gegenprobe
502. Seit `95808e8` liest der Pod Resolver und Suchdomain aus derselben
Konfiguration. Mit `cluster.local` und `site.example` lieferten Health und
synthetische API-Abfrage jeweils 200. Der tatsächliche Aliasbestand des
Zielclusters ist unbekannt. Für die isolierte Prüfung gab es keinen
ausgewiesenen Test-Pod. Ein Deployment war ausgeschlossen. Fehlen dort
Nameserver oder passende Suchdomain, kann die Oberfläche nicht bereit werden.
Als nächster Abnahmeschritt sind im freigegebenen Testnamespace die historischen
Werte von `NGINX_RESOLVER` und `NGINX_BACKEND` aus
`git show d680d96:k8s/frontend/deployment.yaml` ohne Port sowie der neu
abgeleitete Backendname aufzulösen und die beiden
[Pod-Aufrufe](../../k8s/README.md#bereitschaft-prüfen) zu protokollieren.
Bis dahin ist die standortspezifische Abnahme ausstehend.

**Weitere Grenzen.** Kein Start realer Modellgewichte, GPU-/Blackwell-Test,
vollständiger Docker-Imagebau, Deployment, Release oder Registry-Schreibzugriff.
Für eine Betriebsfreigabe die vier Imageinventare nach dem Build mit den
Plänen vergleichen, den Modellstart mit geprüften Gewichten und Projektor
testen und den Rückfall auf einer leeren Testinstallation durchführen.
Ein Lastlauf mit großen Aufnahmen, Scan-PDFs und echten Modellantworten bleibt
für Laufzeit und Qualität erforderlich. Die automatische Prüfung verweigerte
das rekursive Entfernen einer temporären Kopie des Frontend-Builds außerhalb
des Repositorys. Diese Kopie enthält Test- und Builddateien ohne Sitzungsdaten.

**Git-Kontrolle.** Alle Änderungen gegenüber `60a7e7f` nach Dateigruppe und
gegenüber `d680d96` nach Umsetzungsschritt geprüft. Die 137 geänderten Pfade
gegenüber main umfassen auch die Prüfunterlagen beider Phasen. Der ursprüngliche
Prüfbericht blieb bytegleich. Die 45 Änderungscommits sind in der ID-Tabelle
verknüpft. Vier weitere lokale Commits betreffen nur den Umsetzungsbericht. Die Prüfung umfasst `git diff --check` gegen
beide Stände, `git fsck --full --no-dangling`, ID-, Prioritäts-, Tabellen- und
Commitabgleich sowie die Kontrolle von Index und Arbeitsbaum. Index und Arbeitsbaum wurden vor dem Abschluss auf fremde Änderungen geprüft.
Die letzte Änderung nach dem getesteten Stand betrifft ausschließlich diesen Bericht.
Keine Veröffentlichung, kein Push, keine Änderung an main.
