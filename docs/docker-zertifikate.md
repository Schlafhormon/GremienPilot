# Docker-Downloads hinter HTTPS-Prüfung

Fehler wie `invalid peer certificate: UnknownIssuer` beim Build oder
`x509: certificate signed by unknown authority` beim Download können auftreten,
wenn Antivirus-Software (z. B. Norton Web/Mail Shield) oder ein Firmenproxy
HTTPS-Verbindungen prüft. Windows vertraut dessen Stammzertifikat bereits;
Linux-Container haben einen eigenen Zertifikatsspeicher.

Das öffentliche, bereits vertrauenswürdige Stammzertifikat als PEM-Datei unter
`.certs/custom-ca.crt` ablegen. Keine privaten Schlüssel exportieren.
Die Datei bleibt lokal und wird von Git ignoriert. Ohne diese Datei bleibt die
zusätzliche Zertifikatseinbindung inaktiv.

Beispiel für ein bereits im Windows-Computerspeicher vorhandenes Norton-Zertifikat:

```powershell
$certs = @(Get-ChildItem Cert:\LocalMachine\Root | Where-Object {
    $_.Subject -like 'CN=Norton Web/Mail Shield Root,*' -and $_.NotAfter -gt (Get-Date)
})
if ($certs.Count -ne 1) { throw 'Norton-Stammzertifikat nicht eindeutig gefunden.' }
$certs[0] | Format-List Subject, Thumbprint, NotAfter
$pem = "-----BEGIN CERTIFICATE-----`n" +
    [Convert]::ToBase64String($certs[0].RawData, [Base64FormattingOptions]::InsertLineBreaks) +
    "`n-----END CERTIFICATE-----`n"
New-Item -ItemType Directory -Force .certs | Out-Null
[IO.File]::WriteAllText((Join-Path (Get-Location) '.certs/custom-ca.crt'), $pem, [Text.Encoding]::ASCII)
.\setup.ps1 build
```

`setup.ps1` und `setup.sh` übergeben das Zertifikat als BuildKit-Secret an
Backend, Frontend und bei Bedarf an den Gemma-Konverter. Backend und Konverter
ergänzen damit ihren CA-Speicher für Paket- und Modell-Downloads. Im Frontend
verwendet npm das Zertifikat während der Paketinstallation. Beim Bau des
Update-Diensts wird `.certs` schreibgeschützt eingebunden und `custom-ca.crt`
in dessen CA-Speicher übernommen. Die HTTPS-Prüfung bleibt aktiv.

Bei manuellem `docker build` für die App-Images oder den Konverter zusätzlich
`--secret id=custom_ca,src=.certs/custom-ca.crt` verwenden. Bei direktem
`docker compose build` die Variable `CUSTOM_CA_FILE=./.certs/custom-ca.crt`
für die App-Images setzen. Der lokale Update-Dienst liest aus `.certs`.

Änderungen an Secrets invalidieren den Docker-Buildcache nicht automatisch.
Nach Austausch oder Entfernung des Zertifikats ohne Cache neu bauen.

```powershell
$env:PROTOKOLL_BUILD_NO_CACHE='true'
.\setup.ps1 build
```

```bash
PROTOKOLL_BUILD_NO_CACHE=true ./setup.sh build
```

Der Konverter wird nur bei benötigter Modellvorbereitung neu gebaut.
Lokal gebaute Backend-, Konverter- und Updater-Images mit eigener CA enthalten
das zusätzliche öffentliche Stammzertifikat.

Bei einem anderen Proxy das zugehörige Stammzertifikat aus dem vertrauenswürdigen
Speicher oder von der zuständigen IT beziehen und ebenfalls als PEM ablegen.
