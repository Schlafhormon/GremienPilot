# Phase 1 · Prüfbericht

**Status** · Noch nicht gestartet

| Angabe | Wert |
| --- | --- |
| Branch | `codex/audit-and-fixes` |
| Ausgangspunkt vor der Vorbereitung | `60a7e7f5aab2e611a98082565837c8621259ce7f` |
| Tatsächlich geprüfter Commit | — |
| Zeitraum und Testumgebung | — |

## Kurzfassung

Bei Abschluss die wichtigsten Auswirkungen, Befundzahlen nach Priorität und Art, offene Fragen und Grenzen der Aussagekraft zusammenfassen. Die Zuordnung der Bereiche folgt dem [Prüfauftrag](README.md).

## Abdeckung

| Bereich | Geprüfte Dateien oder Gruppen und Abläufe | Methode und Ergebnis | Befund-IDs und Lücken |
| --- | --- | --- | --- |
| 1 · Oberfläche | — | — | — |
| 2 · Backend und Daten | — | — | — |
| 3 · Audio, PDF und Tagesordnung | — | — | — |
| 4 · Modelle und Protokoll | — | — | — |
| 5 · Installation und Betrieb | — | — | — |
| 6 · Entwicklung und Auslieferung | — | — | — |
| Durchgängige Sitzungsabläufe und Schnittstellen | — | — | — |

## Prüfprotokoll

| Test-ID | Arbeitsverzeichnis, Befehl oder Schritte | Testdaten und Voraussetzungen | Ergebnis und Umfang | Einschränkungen oder Ersatzprüfung |
| --- | --- | --- | --- | --- |

## Befundverzeichnis

Jede Ursache erhält genau eine ID im Format `GP-001`, fortlaufend und unabhängig von der Priorität. Als Art sind Fehler, Verbesserung oder Verdacht vorgesehen. Reine Grenzen der Testumgebung stehen unter Prüflücken.

| Priorität | Maßstab |
| --- | --- |
| P0 · Kritisch | Akuter Datenverlust, Offenlegung vertraulicher Inhalte oder vollständiger Ausfall |
| P1 · Hoch | Falsche Protokollinhalte, erhebliche Risiken oder Ausfall eines Kernablaufs |
| P2 · Mittel | Eingeschränkte Funktion, beeinträchtigte Zuverlässigkeit oder relevante Wartungsprobleme |
| P3 · Niedrig | Begrenzte Auswirkungen auf Bedienung, Konsistenz, Lesbarkeit oder Dokumentation |

| ID | Priorität | Art | Bereich und Kurzbefund | Abhängigkeiten |
| --- | --- | --- | --- | --- |

## Einzelbefunde

Für jede ID folgenden Abschnitt ausfüllen. Exakte Fundstellen auf den geprüften Commit beziehen. Für nicht ausführbare Fälle einen nachvollziehbaren Codepfad und den fehlenden Nachweis angeben.

```markdown
### GP-NNN · Kurztitel

- Priorität, Art und Begründung
- Fundstellen mit Pfad, Symbol und Zeilen
- Betroffener Ablauf und Voraussetzungen
- Erwartetes Verhalten und Grundlage
- Beobachtung, Reproduktion oder statischer Nachweis mit Test-ID
- Ursache, Auswirkungen und verbleibende Unsicherheit
- Empfohlene Korrektur und Abhängigkeiten
- Prüffähige Abnahmekriterien und vorgeschlagener Regressionstest
```

## Prüflücken und Übergabe

| Offene Prüfung | Grund und bereits versuchte Alternativen | Restrisiko | Nächster konkreter Prüfschritt |
| --- | --- | --- | --- |

Vor der Übergabe Abdeckung, eindeutige IDs, Summen, Abnahmekriterien und die Beschränkung der Änderungen auf Prüfunterlagen kontrollieren. Danach den Status auf **Abgeschlossen** setzen und die empfohlene Bearbeitungsreihenfolge festhalten.
