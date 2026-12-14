# Versionsprüfung und Rückfall bei Compose-Updates

Die [Update-Suche](installation.md#updates-im-browser) vergleicht den lokalen
Branch und beide Anwendungsimages mit dem GitHub-Ziel. Nur wenn Backend und
Webanwendung dasselbe vollständige Revisionslabel
`org.opencontainers.image.revision` tragen, zeigt die Oberfläche diese
Version als installiert an. Fehlende, ungültige oder voneinander abweichende
Labels ergeben **Unbekannt**. Auch nach einem manuellen Git-Pull kann die
Installation der Zielversion deshalb noch erforderlich sein.

Die Freigabe gilt für den angezeigten Commit. Ändert sich das Ziel, suchen
Sie erneut und prüfen Sie die neue Version vor der Installation. Der Worker
prüft die Labels der gestarteten Images auch nach dem Wechsel. Die Versionsangabe
gilt für Backend und Webanwendung. Aktualisieren Sie den öffentlichen
Gateway-Container und den Updater bei Änderungen an diesen Komponenten separat
über `./setup.sh build` oder `.\setup.ps1 build`.

## Wenn der Dienstwechsel scheitert

Vor dem Fast-Forward sichert der Worker die laufenden Images mit lokalen
Rollback-Tags. Das private Journal im Volume `updater_private` hält die
aufgelöste Konfiguration und das tatsächlich gestartete llama.cpp-Skript
aus `/tmp/entrypoint.sh` fest. Eine geänderte Datei in der Arbeitskopie
kann die gesicherte Version dadurch beim Rückfall nicht ersetzen. Der
Standardcontainer muss laufen und `base64` bereitstellen. Kann der Worker
das Skript nicht sichern, stoppt er vor dem Wechsel. Prüfen Sie dann den
Modellcontainer und etwaige eigene Entrypoints.

Bei fehlender Bereitschaft oder falschen Revisionslabels versucht der
Worker, die vorherigen Images mit ihrer gesicherten Konfiguration zu starten.
Die Arbeitskopie bleibt auf dem geholten Commit. Datenbank, Uploads und
Modellbestände bleiben eingebunden. Der Rückfall stellt keine ältere
Datenbank wieder her. Sichern Sie Ihre Daten vor Versionswechseln nach der
[Betriebsanleitung](night-processing.md).

Lassen Sie das Journal und die Rollback-Tags bis zum erfolgreichen Abschluss
erhalten. Im Journal können Zugangsdaten stehen. Geben Sie die Datei nicht
weiter. Prüfen Sie nach einem Fehler die Dienste und beheben Sie die
Startursache. Suchen Sie anschließend erneut nach Updates. Bei unterbrochenem
Dienstwechsel versucht der Worker vor dem nächsten Installationsversuch
zuerst die Wiederherstellung.
