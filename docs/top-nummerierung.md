# TOP-Nummerierung

## Datenmodell und Kompatibilität am 14.12.2026

- `top_ids` (SQLite: `top_uid`) bleiben stabile Identitäten, unabhängig von
  Nummer, Titel und Reihenfolge.
- Originalnummern sind optionale Strings, keine Listenpositionen. Beim Vergleich
  gilt `02.01` als `2.1`, aber `2.10` bleibt verschieden von `2.1`.
- Die sichtbare Bezeichnung enthält Nummer, Titel und gegebenenfalls
  `[Öffentlich]` oder `[Nichtöffentlich]`. Der Inhaltsabgleich nutzt den reinen Titel.

API und Persistenz behalten `tops: string[]` und `top_ids`; eine Migration ist
nicht nötig. `agenda_labels.AgendaLabel` trennt die Angaben intern. Frontend und
Export ergänzen keine Positionsnummern. Alte Sitzungen bleiben lesbar; verlorene
Nummern werden nicht aus der Reihenfolge rekonstruiert. Manuelle Ergänzungen im
Titelfeld ändern die ID nicht. Beginnt ein Titel selbst mit einer Zahl, empfiehlt
sich eine eindeutige Formulierung wie `Haushalt 2026` statt `2026 Haushalt`.

Neue [PDF-Auswertungen](pdf-extraction.md) benötigen ein strukturiertes Objekt
mit `items`, `pages`, `metadata` und `metadata_sources`. Jeder Eintrag enthält
ID, Originalnummer als String oder `null`, Titel, Sitzungsteil, Art
(`agenda` oder `heading`), Eltern-ID und Seitenquellen. Ein Modellresultat als
einfaches String-Array oder nummerierter Fließtext ist ungültig.
Der ältere Parameter `fallback_text` bleibt als Aufrufargument erhalten und
ergänzt weder Nummern noch TOPs. Gespeicherte `tops`-Listen bleiben lesbar.

## Unterstützte Schreibweisen

Listen: `2. Titel`, `2) Titel`, `02 Titel`, `TOP 2: Titel`, `2.1 Titel`,
`2.1. Titel`, tiefere Hierarchien sowie `IV. Titel` und `a) Titel`.
PDF-Abschnittsüberschriften bleiben im Prüfergebnis als `heading` erhalten.
Nur `agenda`-Einträge werden in die TOP-Liste übernommen. Mehrdeutige Nummern
und Verweise im Transkript erfordern eine fachliche Kontrolle der
[Zuordnungsvorschläge](agenda-assignment.md).

## Historische Transkriptregeln und Testergebnisse vom 17.09.2026

Die folgenden Beispiele, Prüfzahlen und Grenzen beziehen sich auf die damalige
heuristische Auswertung. Die heutige modellgestützte Zuordnung folgt dem oben
verlinkten Verfahren. Für aktuelle Ergebnisse sind insbesondere die damaligen
Regeln zur Zahlworterkennung und PDF-Nachbearbeitung keine Zusicherung.

Explizite Transkriptverweise beginnen mit `TOP`, `Tagesordnungspunkt` oder `Punkt`,
gefolgt von einer vollständigen Nummer oder einem deutschen Kardinalzahlwort
von null bis neunundneunzig, einschließlich `ue`/`oe`/`ss`-Umschriften.
Zahlwörter werden als arabische Zahlen angezeigt; geschriebene Nummern behalten
führende Nullen.

### Mehrdeutigkeit und Grenzen

`TOP 2` trifft weder `2.1` noch `2.2`. Wiederholte Nummern benötigen einen
eindeutigen Abschnittsbezug in derselben Äußerung. „Nichtöffentlich“,
„nicht öffentlich“ und „nicht-öffentlich“ sind gleichwertig. Unbekannte Abschnitte,
doppelte Nummern innerhalb eines Abschnitts, mehrere TOP-Verweise und Zahlenbereiche
können mehrdeutig bleiben. Abschnittswechsel werden nicht aus früheren Äußerungen
fortgeschrieben.

Mehrdeutige Verweise werden auch durch Titelabgleich oder LLM-Verfeinerung nicht
zu sicheren Treffern. Geschätzte Grenzen bleiben mit `uncertain=true` markiert.
Die Segmentierung folgt erkannten Aufrufen und erlaubt geänderte Reihenfolgen
sowie Wiederaufnahmen. Rückverweise und Vorschauen werden konservativ behandelt;
unangekündigte Themenwechsel bleiben eine Grenze. PDF-Layout und Modellantworten
können unvollständig sein. Die PDF-Nachbearbeitung ergänzt Nummern und Abschnitte
nur bei kompatiblen Angaben; ein gleicher Titel überschreibt keine ausdrücklich
abweichende Nummer oder einen anderen Abschnitt.

Bewusst keine explizite Nummernauflösung für `2a`, `2/1`, `2,1`, `2 . 1`,
`zwei Punkt eins`, Ordinalzahlen (`zweiter`), römische oder Buchstabenverweise,
Zahlwörter ab hundert und Dialektformen (`zwo`). Numerische Sonderformen werden
nicht auf die führende Zahl verkürzt. Inhaltsabgleich und manuelle Zuordnung
bleiben verfügbar.

### Verifikation

- Backend: **340 Tests bestanden**, zwei wegen fehlender optionaler PDF-Datei
  übersprungen. Abgedeckt sind auch ein erzeugtes PDF, API-/SQLite-Rundreisen,
  stabile IDs und Mehrdeutigkeit mit und ohne LLM.
- Frontend: **78 bestanden**, drei bestehende Fehler in `AssignmentStep.test.tsx`
  am unveränderten Ausgangsstand bestätigt (Transkriptbearbeitung und Sprecherzusammenführung).
- Produktionsbuild und `git diff --check` erfolgreich; ESLint ohne Fehler,
  mit einer bestehenden Hook-Warnung in `App.tsx`.
