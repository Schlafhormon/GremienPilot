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
| GP-001 | P0 | in Arbeit | Löschen des Originals entzieht der Konfliktkopie ihr Audio | — | — |
| GP-002 | P0 | in Arbeit | PDF-Bereinigung löscht auch Aufnahmen | — | — |
| GP-003 | P1 | in Arbeit | Spät zugeordnete Transkription bleibt nach Löschen abrufbar | — | — |
| GP-004 | P1 | offen | Veraltetes Speichern stellt gelöschte Sitzungen wieder her | — | — |
| GP-005 | P1 | offen | Ohne Revision überschreibt ein Client einen neueren Stand | — | — |
| GP-006 | P1 | offen | Pipeline-Start reserviert die Sitzung zu spät | — | — |
| GP-007 | P2 | offen | Abgewiesener Zweitupload hinterlässt vertrauliche Dateien | — | — |
| GP-008 | P2 | offen | Audioabruf meldet falsche Bytebereiche | — | — |
| GP-009 | P2 | offen | Große Aufnahmen werden mehrfach vollständig in RAM gelesen | — | — |
| GP-010 | P1 | offen | Fehlender Modellhalter verbraucht wartende Transkriptionen | — | — |
| GP-011 | P1 | offen | Früher Jobfehler lässt einen TOP dauerhaft in der Warteschlange | — | — |
| GP-012 | P2 | offen | Trockenlauf migriert die Ausgangsdatenbank vor dem Backup | — | — |
| GP-013 | P1 | offen | Lokales Speichern während einer Regeneration geht beim Wechsel verloren | — | — |
| GP-014 | P1 | offen | Jobabgleich übernimmt eine neue Revision ohne alle fremden Änderungen | — | — |
| GP-015 | P1 | offen | Navigation bricht dauerhafte Agenda- und PDF-Jobs ab | — | — |
| GP-016 | P1 | offen | Doppelklick zum Abhören ändert die Zuordnung | — | — |
| GP-017 | P1 | offen | Neue TOPs nach „Ohne TOPs“ bleiben im Gesamtmodus | — | — |
| GP-018 | P1 | offen | Gemeinsame Beratung erscheint unmittelbar veraltet | — | — |
| GP-019 | P1 | offen | Quellenpositionen zeigen nach einer früheren Zeilenteilung auf fremden Text | — | — |
| GP-020 | P1 | offen | Umbenennen verändert Zahlen und Zitate im Protokoll | — | — |
| GP-021 | P1 | offen | PDF-Metadaten verdrängen manuelle Korrekturen | — | — |
| GP-022 | P1 | offen | Beim Austausch der Einladung können alte TOPs übernommen werden | — | — |
| GP-023 | P2 | offen | Erschöpftes Quellenbudget erzeugt weitere Modellanfragen | — | — |
| GP-024 | P1 | offen | Unbestätigter Sprechervorschlag gelangt in den Entwurf | — | — |
| GP-025 | P1 | offen | Ein manuell verknüpfter Sprecher aktiviert Vorschläge für andere | — | — |
| GP-026 | P2 | offen | Abgelehnter Vorschlag erscheint unverändert erneut | — | — |
| GP-027 | P1 | offen | Profilzuordnung umgeht die Sitzungsrevision | — | — |
| GP-028 | P2 | offen | Fehlgeschlagene Zuordnung erzeugt ein globales Profil | — | — |
| GP-029 | P1 | offen | Export entfernt das Vorzeichen negativer Beträge | — | — |
| GP-030 | P1 | offen | Leerer TOP verschiebt Ergebnisse zu anderen Titeln | — | — |
| GP-031 | P2 | offen | TXT verliert die Bedeutung durchgestrichener Passagen | — | — |
| GP-032 | P1 | offen | Bestätigte manuelle Korrektur bleibt bei strukturiertem Protokoll gesperrt | — | — |
| GP-033 | P1 | offen | Entwurf nach Konsolidierungsfehler enthält nur den letzten Textblock | — | — |
| GP-034 | P2 | offen | Fehlgeschlagene Neuberechnung verdrängt die vorherige Fassung | — | — |
| GP-035 | P1 | offen | Wiederanlauf übernimmt alten TOP-Text trotz neuer Quellen | — | — |
| GP-036 | P2 | offen | Angezeigter Gemma-Prompt weicht vom verwendeten Text ab | — | — |
| GP-037 | P2 | offen | Stilwahl berücksichtigt die Fähigkeiten des Servers nicht | — | — |
| GP-038 | P1 | offen | Eigene Stilanweisung gelangt ins reguläre Log | — | — |
| GP-039 | P1 | offen | Health-Probe enthält Profilnamen und führt Einzelabfragen aus | — | — |
| GP-040 | P2 | offen | Modellprüfung blockiert den API-Eventloop | — | — |
| GP-041 | P2 | offen | Tastaturfokus bleibt außerhalb des Regenerierungsdialogs | — | — |
| GP-042 | P3 | offen | Vorgeschlagenes Sitzungsdatum ist UTC und bleibt nach Tageswechsel stehen | — | — |
| GP-043 | P1 | offen | Standardports sind nicht auf den lokalen Rechner begrenzt | — | — |
| GP-044 | P1 | offen | Explizit deaktivierter Dateicache bleibt aktiv | — | — |
| GP-045 | P1 | offen | Anleitungen verweisen für Sicherung und Cleanup auf den falschen Speicherort | — | — |
| GP-046 | P1 | offen | Kubernetes kann Modelljobs ohne feste Revision nicht wiederaufnehmen | — | — |
| GP-047 | P1 | offen | Abweichende Modelle erben die Standardrevision | — | — |
| GP-048 | P2 | offen | Versionsvergleich deckt nicht alle Eingabeschritte ab | — | — |
| GP-049 | P1 | offen | Manifest allein gilt beim Setup als vollständiger Modellsatz | — | — |
| GP-050 | P2 | offen | Defekte Downloadteile verhindern jeden weiteren Versuch | — | — |
| GP-051 | P2 | offen | Lokales Vorladen übergibt das benötigte Build-Secret nicht | — | — |
| GP-052 | P1 | offen | Bash wählt Modell-Volumes anhand des Verzeichnisnamens | — | — |
| GP-053 | P2 | offen | Setup kann bei fehlender Oberfläche oder Docker-Fehler Erfolg melden | — | — |
| GP-054 | P1 | offen | Rollback sichert Images, aber nicht die zugehörigen Startdateien | — | — |
| GP-055 | P2 | offen | Updater meldet unbekannte laufende Version als aktuell | — | — |
| GP-056 | P2 | offen | Update-Freigabe ist nicht an die angezeigte Version gebunden | — | — |
| GP-057 | P2 | offen | Research-Auswertung verliert gemeinsam beratene Beiträge | — | — |
| GP-058 | P2 | offen | Cluster-Skript meldet Bereitschaft ohne Modellserver | — | — |
| GP-059 | P2 | offen | Kubernetes-Basis und Installationsanleitung wählen unterschiedliche Ressourcen | — | — |
| GP-060 | P1 | offen | Manifestaktualisierung übernimmt Großbuchstaben in Imagepfade | — | — |
| GP-061 | P1 | offen | Geprüfte Abhängigkeiten sind nicht fest an die Images gebunden | — | — |
| GP-062 | P2 | offen | Monitoring wartet bei bereits beendetem Auftrag weiter | — | — |
| GP-063 | P2 | offen | Dokumentierter Research-Aufruf mit PDF bricht nach Extraktion ab | — | — |
| GP-064 | P3 | offen | Research-Lock passt nicht mehr zum Nebenprojekt | — | — |
| GP-065 | P2 | offen | Validierungsprogramme lehnen die lokale Compose-Vorgabe ab | — | — |
| GP-066 | P3 | offen | Fachanleitungen vermischen alte und aktuelle Ergebnisverträge | — | — |
| GP-067 | P2 | offen | Doppelte Setup-Auswahl verdeckt unwirksame Optionen | — | — |
| GP-068 | P2 | offen | Lokale Stimmvektoren entstehen auch ohne dauerhaftes Merken | — | — |
| GP-069 | P2 | offen | Cluster-DNS für Frontend und Backend könnte auseinanderlaufen | — | — |
| GP-070 | P2 | offen | Monitor misst den falschen Provider und fremde Container | — | — |
| GP-071 | P2 | offen | Proxy-Limit widerspricht dem kombinierten Upload | — | — |

## Nachweise

| Test-ID und Befund-IDs | Befehl oder Ablauf mit Voraussetzungen | Ergebnis vor der Änderung | Ergebnis nach der Änderung | Offene Prüflücken |
| --- | --- | --- | --- | --- |

## Gesamtprüfung

Vergleiche die wiederholten Tests und durchgängigen Abläufe mit dem [Prüfprotokoll aus Phase 1](pruefung.md#prüfprotokoll). Weise reale und simulierte Läufe getrennt aus. Dokumentiere auch fehlgeschlagene oder übersprungene Prüfungen sowie Auswirkungen auf bestehende Daten, Installation und Betrieb.

## Abschluss

- Anzahl übernommener und neuer IDs, Summen nach Status und Abgleich mit dem Prüfbericht
- Offene Punkte mit Risiko, Ursache, versuchten Alternativen und nächstem Schritt
- Ergebnis der abschließenden Diff-Prüfung und Zustand des lokalen Arbeitsbaums
