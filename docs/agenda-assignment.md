# Modellgestützte Agenda und Transkriptzuordnung

**Stand 14.12.2026.** Die folgenden Prüfabläufe beschreiben **Slow**, die
Voreinstellung eines neuen Browserprofils. **Fast** nutzt
einen verkürzten Ablauf ohne unabhängige Inhaltsprüfung; Unterschiede und
Ergebnisstatus stehen unter [Verarbeitungsmodi](processing-modes.md).

## Erneute Verarbeitung im Editor

Zwei getrennte Aktionen verwenden den gewählten Sitzungsmodus:

- **TOPs aus PDF neu extrahieren** wertet die gespeicherte Einladung erneut aus.
  Die neue Liste erscheint zur Übernahme. Eindeutig unveränderte TOPs behalten
  dabei ihre IDs, Zuordnungen und Zusammenfassungen.
- **TOP-Zuordnung neu berechnen** erzeugt frische Zuordnungsvorschläge aus der
  aktuellen TOP-Liste und dem vollständigen Transkript. Manuelle Zuordnungen
  bleiben bis zur Übernahme erhalten.

Beide Aktionen haben eigene Statusanzeigen mit Phase, Laufzeit, verfügbarem
Fortschritt und Abbruch. Aufträge sind an die Sitzung gebunden und werden beim
erneuten Öffnen wieder angezeigt. Eine unbekannte Restdauer wird nicht als
geschätzter Prozentwert ausgegeben. Ohne gespeicherte Einladung ist die
PDF-Aktion deaktiviert. Fast erhält keine zusätzlichen Modellprüfungen.

Die Hintergrundaufträge laufen über `/api/sessions/{session_id}/pdf-jobs`
und `/api/agenda-detection/jobs`; ihr Status über `/api/model-jobs/{job_id}`.
Die frühere Browsergrenze für synchrone Modellanfragen gilt nicht für die
Zuordnung vollständiger Sitzungen über diese Hintergrundverarbeitung.

## Modellablauf

### Optionale feste TOP-Reihenfolge

„Feste TOP-Reihenfolge erzwingen“ ist für neue und bestehende Sitzungen zunächst
aus. Die Einstellung wird als `enforce_top_order` mit der Sitzung gespeichert
und für Pipeline sowie spätere Neuzuordnungen übernommen. Im Editor kann sie
auch nach dem Wiederöffnen geändert werden; vorhandene Vorschläge einer anderen
Einstellung müssen neu berechnet werden. Ohne vorgegebene TOP-Liste bleibt der
bisherige Ablauf erhalten, ebenso die Verarbeitung ohne TOP-Zuordnung.

Mit aktivierter Option bleibt die vollständige Agenda unverändert. Ihre Positionen
sind maßgeblich, auch wenn TOP-Nummern im nichtöffentlichen Teil erneut beginnen.
Jede vorgeschlagene Grenze unterscheidet belegten Beginn, Fortsetzung und unklare
Grenze. Ein Beginn braucht einen Originalbeleg innerhalb von zwei Zeilen um die
Grenze; Vorschauen und bloße Erwähnungen reichen nicht aus. Die Bedeutung des
Belegs beurteilt das Modell, nicht ein Titelvergleich. Das garantiert keine
fachlich richtige Modellentscheidung.

Fast ordnet in aufeinanderfolgenden Fenstern von höchstens 80 Zeilen zu, bei engem
Kontextbudget kleiner. Nur zwei vorherige Originalzeilen dienen als Überlappung.
Der nächste Aufruf erhält die zuletzt bestätigte Agenda-Position und die noch
möglichen Agenda-Einträge; bereits abgeschlossene Einträge entfallen. Die
verbleibenden Titel erlauben auch Sprünge über mehrere unbehandelte TOPs. Es gibt
keine globale Rekonstruktion, Quellen-Nachabrufe oder fachliche Korrekturrunden.
Thinking bleibt in diesem Ablauf aus. Slow behält seine unabhängigen
Rekonstruktionen, Grenzprüfungen und Klärung sowie seine Thinking-Einstellungen.

Beide Modi verwenden abschließend dieselbe deterministische Prüfung: Rücksprünge,
unbelegte Sprünge und unklare Grenzen erhalten keine Ersatzzuordnung. Ein
widersprüchlicher Rücksprung öffnet auch den vorherigen Vorwärtssprung zur Prüfung.
Warnungen nennen konkrete Zeilenbereiche, und der Lauf endet als bearbeitbarer
Entwurf (`review_draft` bei technisch vollständiger Verarbeitung mit offenen
Grenzen). Ein abgelehnter Sprung wird durch Wiederholung im Folgefenster nicht
nachträglich gültig. TOPs ohne bereinigte Zuordnungen bleiben geplant und
`not_evidenced`; die Zusammenfassung bleibt leer und benötigt keinen Modellaufruf.

`llm.provenance.original_line_results`, `original_agenda_states` und die vorhandenen
Rekonstruktionen bewahren die Modellvorschläge mit Quellen. `order_review_ranges`
enthält die offenen Bereiche. Zusammenfassungen verwenden ausschließlich die
bereinigten Zuordnungen; die ursprünglichen Vorschläge dienen der Nachprüfung.
Offensichtliche PDF-Dokumentlabels wie „Einladungstext“ und „Unterschrift“ werden
in beiden Modi aus den tatsächlichen TOPs ausgeschlossen. Die Einträge bleiben
mit `original_kind`, `exclusion_reason` und PDF-Quellen im Prüfmaterial erhalten.

Ohne feste Reihenfolge verwenden bekannte Agenden und Erkennung ohne Einladung denselben Ablauf.
Zwei getrennte Modellaufrufe ermitteln zuerst belegbare Punkte bzw. zusätzliche
Punkte einer bekannten Agenda; Unterschiede werden anhand der Quellen
modellgestützt geklärt. Bestehende TOPs bleiben mit ihren Identitäten erhalten.
Originalnummern werden nur aus Modellnachweisen übernommen, nie aus Positionen.

Danach rekonstruieren zwei unabhängige Durchgänge den Sitzungsverlauf und den
Status jedes TOPs (`treated`, `deferred`, `removed`, `not_evidenced`). Beide
ordnen jede Transkriptzeile zu. Der zweite Durchgang sieht keine Zuordnungen
des ersten. Sämtliche abweichenden oder unsicheren Entscheidungen erhalten
eine begrenzte Klärung gegen die Originalquellen. Fachlich offene Ergebnisse
bleiben offen; technisch fehlgeschlagene Prüfungen heißen `technical_pending`.

## Quellen, Kontext und technische Verträge

Persistierte TOP-IDs und Transkript-IDs bleiben unverändert. Alte Aufrufer ohne
IDs erhalten deterministische, an den Quellstand gebundene Transkriptverweise.
Die API bindet fehlende IDs vor dem Speichern eines Jobs. Zeitwerte werden
übernommen, niemals vom Modell neu erzeugt. Geprüft werden Identitäten,
Abdeckung, Bereiche, Originalzitate und Quellenzeiten. Sprachmuster begrenzen
weder Schema-IDs noch Antworten und erzeugen keine Ergänzungen.

Wenn möglich enthält jeder Detailauftrag das vollständige Transkript und die
Agenda. Größere Quellen werden in zwei unabhängigen Lesedurchgängen vollständig
modellgestützt verdichtet. Die gesamte Quellenabdeckung und alle verdichteten
Knoten bleiben im Prüfprotokoll erhalten. Detailaufträge behalten den globalen
Kontext und können weitere Originalbereiche anfordern. Kontext, Schema,
Thinking-Reserve und Ausgabebudget bestimmen die Aufteilung. Ein nicht mehr
passender Einzelauftrag oder eine erfolglose Verdichtung erzeugt einen
sichtbaren technischen Fehler; Quellen werden nicht still gekürzt.

Verdichtung kann fachliche Details verlieren. Quellenzitate und unabhängige
Modelldurchgänge reduzieren dieses Risiko, beweisen aber keine Richtigkeit.

## Kompatible Speicherung und Darstellung

`llm.line_results` enthält je `line_id` den Status `assigned`, `unassigned`
(fachlich begründet) oder `not_processed` (technisch), `top_ids`, Begründung,
Originalbelege und `review_status`. Mehrere IDs bedeuten gemeinsame Beratung.
Die bisherige skalare `assignments`-Liste bildet nur Einzelzuordnungen ab;
gemeinsame Beratungen erhalten dort `null` und keinen willkürlichen Einzel-TOP.
Die Oberfläche zeigt die vollständigen Entscheidungen gesondert. Enthält eine
Zeile die TOP-IDs A und B, fließt sie genau einmal in die Zusammenfassung von A
und einmal in die von B ein. Maßgeblich sind die stabilen Zeilen- und TOP-IDs
mit ihren unveränderten Quellen. Eine manuelle Einzelzuordnung zu A hat Vorrang.
Die Zeile entfällt dann als Quelle für B. Die Übernahme einzelner Vorschläge
bleibt eine ausdrückliche Nutzeraktion.

`llm.agenda_states`, `reconstructions`, `processing_complete`, `review_complete`
und `review_required` ergänzen die bestehende API. Sie werden im vorhandenen
`agenda_proposals_json` gespeichert; Altdaten benötigen keine Umschreibung.
Manuelle Zuordnungen und gespeicherte Vorschläge sind getrennt. Quellenänderungen
sperren die Übernahme alter Vorschläge; Revisionen und Job-Leases verhindern
überholte automatische Veröffentlichungen.

Erfolgreiche Modellschritte werden einzeln im persistenten Job checkpointed.
Abbruch greift auch während Modellaufrufen. Fehlerantworten werden nicht als
erfolgreiche Teilschritte gecacht. `fresh` trennt neue Antworten vom bisherigen
Cache. Konfiguration und Codeversion gehören zum Job- und Cachevertrag.

Technische Vollständigkeit bedeutet vollständige Verarbeitung bzw. Prüfung.
Modellübereinstimmung ist **kein nachgewiesener fachlicher Qualitätsmaßstab**.

## Kompakter Quellenvertrag ab September 2026

Fast und optional kompaktes Slow verwenden `agenda-change-map-v13`. `initial`
enthält die ausdrückliche Zuordnung der ersten Zielzeile mit `top_ids`, `reason`,
`evidence`, `uncertain`, `confidence`. Das verpflichtende Objekt `changes` enthält
die erste Quellen-ID jedes Wechsels als Schlüssel und die neue Zuordnung als Wert.
Es darf nur dann leer bleiben, wenn die Zuordnung im gesamten Block gleich bleibt.
Die Anwendung sortiert eindeutige Wechsel nach Quellenreihenfolge und berechnet
die Enden. Eine Entscheidung gilt ausdrücklich bis unmittelbar vor den nächsten
Wechsel; die letzte bis einschließlich der letzten Zielzeile. Fehlendes `initial`,
fehlendes `changes`, unbekannte oder doppelte Wechsel-IDs werden abgewiesen.
Doppelte JSON-Schlüssel werden bereits beim Parsen abgewiesen.
Alte widersprüchliche Start-/Endantworten werden nicht in dieses Format repariert;
fehlende Entscheidungen werden niemals ergänzt.

`response` ist entweder `{kind: "assignments", initial: {...}, changes: {"L14": {...}}}` oder
`{kind: "source_request", source_window_ids: [...]}`. Beide Varianten sind in
Schema und Validator getrennt. Quellenfenster sind technische Adressen von
höchstens 80 Originalzeilen, keine Themenabschnitte. Nur Fenster mit noch nicht
bereitgestellten Originalzeilen werden angeboten. Originale aus dem Zielblock,
dem vollständigen Kontext und vollständigen Belegzitaten gelten bereits als
vorhanden. Weitere Abrufe liefern nur fehlende Originale. Doppelte oder unbekannte
Anforderungen sind Fehler; ein ausgeschöpftes Abrufbudget erzeugt keine neue
Aufteilung in Modellaufträge.

Fast begrenzt Abschnittsbegründungen auf 96 Zeichen und eine Beleg-ID. Kurze
TOP-Kennungen (`T1`, `T2`, …) ersetzen im Detailprompt und Antwortschema lange
UUIDs. Die Anwendung übersetzt sie verlustfrei in die bestehenden TOP-IDs zurück;
Cache und Checkpoints berücksichtigen die konkrete Übersetzung. Kollidiert eine
Kurzkennung mit einer bestehenden TOP-ID, wird ein anderer Präfix verwendet.
Slow behält seine kanonischen TOP-IDs und ausführlicheren Belege. Fast
bleibt bei einem Zuordnungsdurchgang ohne automatische Inhaltsprüfung und ohne
Reparatur fehlerhafter Antworten. Slow behält unabhängige Prüfung und Klärung.
Prompts enthalten weniger technische Auditmetadaten; Originaltexte, Belege,
fachliche Fragen und Widerspruchsstatus bleiben erhalten. Archive bleiben vollständig.
Fast-Details erhalten aus der Rekonstruktion nur den globalen Verlaufstext.
Ungeprüfte Episodengrenzen und Statuszuordnungen konkurrieren dort nicht mehr mit
den Originalzeilen. Slow behält die vollständigen unabhängigen Rekonstruktionen.
Der Prompt erklärt Originale ausdrücklich zur maßgeblichen Quelle und verlangt,
gleiche aufeinanderfolgende Zuordnungen zusammenzufassen. Das benötigt keinen
zusätzlichen Modellaufruf und keine serverseitige fachliche Korrektur.

Auch die Vorbereitungsphasen trennen Ergebnis und Quellenanforderung als
`response={kind: "result", result: {...}}` beziehungsweise
`response={kind: "source_request", source_window_ids: [...]}`. Vorbereitung und
kompakte Details erlauben höchstens drei Fenster mit je höchstens 80 Zeilen pro
Abruf. Nur Fenster mit fehlenden Originalen werden angeboten; bereits gelieferte
Zeilen werden nicht dupliziert. Ein erneuter Abruf des gesamten Transkripts in
einem Aufruf ist nicht darstellbar. Die Statusbewertung liefert `agenda_states_by_id` mit genau den
angeforderten TOP-IDs als Pflichtschlüsseln. Der Server erzeugt daraus wieder
die bisherige `agenda_states`-Liste; er ergänzt keinen fehlenden Status.
Gemeinsame `$defs` vermeiden wiederholte Feld-/Belegschemata. Die lokalen
Ollama-Schematests prüfen auch diese Referenzen und das explizite Wechselobjekt;
andere Provider müssen diese JSON-Schema-Funktionen unterstützen.

Der native Grammatikgenerator setzt Pflichtfelder vor optionale Felder. Eine
verpflichtende letzte Endquelle ist deshalb ungünstig für eine Vorwärtsaufteilung.
Objekte mit optionalen End- oder Anfangsschlüsseln führten im lokalen Versuch zu
groben Zusammenfassungen statt zu den vorhandenen Themenwechseln. Das gewählte
Format fragt zuerst nach der ersten Zeile und verlangt danach ausdrücklich
ein separates Wechselobjekt. Die zwischenzeitliche Wechselliste erlaubte im
nativen Test wiederholte Quellen und lief ins Ausgabelimit. Quellen-Schlüssel
verhindern solche Wiederholungen bereits im geschlossenen nativen Schema.
Das ist keine Garantie fachlich richtiger Segmentierung.
[llama.cpp-Grammatikgenerator](https://github.com/ggml-org/llama.cpp/blob/master/common/json-schema-to-grammar.cpp).

Bei knappen Kontextbudgets werden Fenster technisch unterteilt und die Zahl der
gleichzeitig anforderbaren Fenster reduziert. Dafür werden keine Modellaufrufe
ausgeführt. Ein bereits passendes Ergebnis darf auch dann ausgegeben werden,
wenn zusätzliche Originale nicht mehr passen würden. Tatsächlich angeforderte
Originale unterliegen weiterhin der strengen Budgetprüfung; zu große Eingaben
werden nicht gekürzt. Lange Einzelquellen oder ausgeschöpfte Abrufrunden können
deshalb weiterhin zu einem ausdrücklichen technischen Fehler führen.

Die öffentliche zeilenweise API und gespeicherte Vorschläge ändern sich nicht.
Manuelle Zuordnungen, Quellen-IDs und Originalzeiten bleiben unverändert.
Neue Code-/Promptversionen verwenden neue Checkpoints; bestehende Ergebnisse
bleiben lesbar und werden nicht automatisch neu interpretiert oder übernommen.
