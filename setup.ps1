#
# GremienPilot - Setup Script for Windows
# Intelligentes Setup-Skript fuer nicht-technische Benutzer
#
# Verwendung:
#   .\setup.ps1 build     # Lokale Images bauen und Container neu erstellen
#   .\setup.ps1 start     # Vorhandene Container starten
#   .\setup.ps1 stop      # Anwendung stoppen, Container behalten
#   .\setup.ps1 remove    # Container stoppen und entfernen
#   .\setup.ps1 status    # Status anzeigen
#   .\setup.ps1 restart   # Anwendung neu starten
#   .\setup.ps1 logs      # Live-Logs anzeigen
#   .\setup.ps1 cleanup   # Docker-Volumes inkl. Sitzungsdatenbank entfernen
#   .\setup.ps1 help      # Hilfe anzeigen
#

param(
    [Parameter(Position=0)]
    [string]$Command = "start"
)

$ErrorActionPreference = "Continue"

# App images are selected only for a local build. Start preserves existing containers.
$LLAMA_IMAGE_TAG = if ($env:LLAMA_IMAGE_TAG) { $env:LLAMA_IMAGE_TAG } else { "b11429" }
$LLAMA_IMAGE = if ($env:LLAMA_IMAGE) { $env:LLAMA_IMAGE } else { "ghcr.io/ggml-org/llama.cpp:server-${LLAMA_IMAGE_TAG}" }
$GEMMA_CONVERTER_IMAGE = "gremienpilot-gemma-converter:python3.12-b11429"

# Let Compose honor LLAMA_IMAGE in .env. Export only an explicit shell tag;
# an existing shell LLAMA_IMAGE already has precedence and stays unchanged.
if ($env:LLAMA_IMAGE_TAG) { $env:LLAMA_IMAGE = $LLAMA_IMAGE }

# Ports used by the application
$PORT_FRONTEND = 3000
$PORT_BACKEND = 8010
$PORT_LLM = 8080

# Global state
$script:USE_GPU = $false
$script:MissingItems = @()

# Print colored messages (German)
function Write-Info { Write-Host "[INFO] " -ForegroundColor Blue -NoNewline; Write-Host $args }
function Write-Success { Write-Host "[OK] " -ForegroundColor Green -NoNewline; Write-Host $args }
function Write-Warn { Write-Host "[WARNUNG] " -ForegroundColor Yellow -NoNewline; Write-Host $args }
function Write-Err { Write-Host "[FEHLER] " -ForegroundColor Red -NoNewline; Write-Host $args }

# Get script directory
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $ScriptDir

# ZIP installations and linked worktrees lack a standalone Git directory in the mount.
if (-not (Test-Path -LiteralPath '.git' -PathType Container)) { $env:UPDATES_ENABLED = 'false' }

function Get-ConfiguredValue {
    param([string]$Name, [string]$Default)
    $value = [Environment]::GetEnvironmentVariable($Name)
    $path = Join-Path $ScriptDir '.env'
    if (-not $value -and (Test-Path -LiteralPath $path)) {
        foreach ($line in Get-Content -LiteralPath $path) {
            if ($line -match ('^\s*' + [regex]::Escape($Name) + '\s*=\s*(.*)$')) {
                $value = ($Matches[1] -split '#', 2)[0].Trim().Trim('"').Trim("'")
            }
        }
    }
    if (-not $value) { return $Default }
    return $value
}

function Get-ConfiguredPort {
    param([string]$Name, [int]$Default)
    $value = Get-ConfiguredValue $Name $Default
    $number = 0
    if (-not [int]::TryParse($value, [ref]$number) -or $number -lt 1 -or $number -gt 65535) {
        throw "Ungueltiger Port: $Name"
    }
    return $number
}
$PORT_FRONTEND = Get-ConfiguredPort 'FRONTEND_PORT' 3000
$PORT_BACKEND = Get-ConfiguredPort 'BACKEND_PORT' 8010
$PORT_LLM = Get-ConfiguredPort 'LLAMA_PORT' 8080
$FRONTEND_HOST = Get-ConfiguredValue 'FRONTEND_BIND_ADDRESS' '127.0.0.1'
if ($FRONTEND_HOST -eq '0.0.0.0') { $FRONTEND_HOST = '127.0.0.1' }
if ($FRONTEND_HOST -notmatch '^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$') {
    Write-Err 'FRONTEND_BIND_ADDRESS muss eine IPv4-Adresse sein.'
    exit 1
}

function Test-Truthy {
    param([string]$Value)
    return $Value -match "^(1|true|yes|ja|on)$"
}

function Initialize-Configuration {
    $destination = Join-Path $ScriptDir '.env'
    if (Test-Path -LiteralPath $destination) { return $true }
    try {
        Copy-Item -LiteralPath (Join-Path $ScriptDir '.env.example') -Destination $destination -ErrorAction Stop
        Write-Info ".env mit den Standardwerten fuer lange Sitzungen angelegt."
        Write-Host "Gemma 4 31B Q4_K_M und Protokoll-LoRA werden lokal vorbereitet."
        Write-Host "Fuer Audio mit Sprechererkennung ggf. HF_TOKEN in .env setzen (Anleitung in README.md)."
        return $true
    } catch {
        Write-Err ".env konnte nicht angelegt werden: $_"
        return $false
    }
}

#######################################
# Show help message
#######################################
function Show-Help {
    Write-Host ""
    Write-Host "==============================================" -ForegroundColor Cyan
    Write-Host "  GremienPilot - Hilfe" -ForegroundColor Cyan
    Write-Host "==============================================" -ForegroundColor Cyan
    Write-Host ""
    Write-Host "Verwendung: .\setup.ps1 [BEFEHL]"
    Write-Host ""
    Write-Host "Befehle:"
    Write-Host "  (ohne)     Starten; bei der ersten Nutzung automatisch installieren"
    Write-Host "  start      Vorhandene Container starten, ohne neu zu bauen"
    Write-Host "  build      Lokale Images neu bauen und Container neu erstellen"
    Write-Host "  stop       Anwendung stoppen, Container bleiben erhalten"
    Write-Host "  remove     Anwendung stoppen und Container entfernen"
    Write-Host "  status     Status der Dienste anzeigen"
    Write-Host "  restart    Anwendung neu starten"
    Write-Host "  logs       Live-Logs anzeigen (Strg+C zum Beenden)"
    Write-Host "  cleanup    Docker-Volumes inkl. Sitzungsdatenbank entfernen"
    Write-Host "  help       Diese Hilfe anzeigen"
    Write-Host ""
    Write-Host "Optionale Umgebungsvariablen:"
    Write-Host "  PROTOKOLL_BUILD_LOCAL=auto       Lokaler Build: auto oder true"
    Write-Host "  PROTOKOLL_BUILD_NO_CACHE=true    Lokalen Docker-Build ohne Cache ausfuehren"
    Write-Host "  PROTOKOLL_PRECACHE_MODELS=0      Modelle beim lokalen Build vorladen: 0 oder 1"
    Write-Host "  PROTOKOLL_PULL_POLICY=missing    Fehlende Laufzeit-Images laden"
    Write-Host "  Fuer eigene Images, Tags und andere Pull-Regeln Docker Compose direkt verwenden."
    Write-Host ""
    Write-Host "Beispiele:"
    Write-Host "  .\setup.ps1 build     # Nach Code-Aenderungen neu bauen"
    Write-Host "  .\setup.ps1 start     # Vorhandene Container nur starten"
    Write-Host "  `$env:PROTOKOLL_BUILD_NO_CACHE='true'; .\setup.ps1 build"
    Write-Host "  .\setup.ps1 status    # Pruefen ob alles laeuft"
    Write-Host "  .\setup.ps1 logs      # Fehlersuche mit Logs"
    Write-Host ""
}

#######################################
# Use the local image names produced by this repository
#######################################
function Set-LocalApplicationImages {
    $buildLocal = Get-ConfiguredValue 'PROTOKOLL_BUILD_LOCAL' 'auto'
    if (($buildLocal -ne 'auto' -and -not (Test-Truthy $buildLocal)) -or
        (Get-ConfiguredValue 'PROTOKOLL_PULL_POLICY' 'missing') -ne 'missing') {
        Write-Err "Setup baut lokal (auto/true, Pull-Regel missing). Fuer andere Regeln Docker Compose direkt verwenden."
        return $false
    }
    foreach ($option in @('PROTOKOLL_IMAGE_TAG', 'FRONTEND_IMAGE', 'BACKEND_IMAGE', 'BACKEND_GPU_IMAGE')) {
        if (Get-ConfiguredValue $option) {
            Write-Err "$option wird von setup build nicht unterstuetzt. Docker Compose direkt verwenden."
            return $false
        }
    }
    $script:PROTOKOLL_BUILD_NO_CACHE = Get-ConfiguredValue 'PROTOKOLL_BUILD_NO_CACHE' 'false'
    $script:PROTOKOLL_PRECACHE_MODELS = Get-ConfiguredValue 'PROTOKOLL_PRECACHE_MODELS' '0'
    if ($script:PROTOKOLL_PRECACHE_MODELS -notin @('0', '1')) {
        Write-Err 'PROTOKOLL_PRECACHE_MODELS muss 0 oder 1 sein.'
        return $false
    }
    if ($script:PROTOKOLL_PRECACHE_MODELS -eq '1' -and -not (Get-ConfiguredValue 'HF_TOKEN')) {
        Write-Err 'Zum Vorladen HF_TOKEN in .env oder der Umgebung setzen.'
        return $false
    }
    $script:FRONTEND_IMAGE = "gremienpilot-frontend:gemma4-lora"
    $script:BACKEND_CPU_IMAGE = "gremienpilot-backend:gemma4-lora"
    $script:BACKEND_GPU_IMAGE = "gremienpilot-backend:gpu-gemma4-lora"
    return $true
}

function Get-ProjectVolumeName {
    param([string]$Suffix)
    # Compose normalizes project names and may override them via .env or name:.
    # Use its resolved volume name rather than the directory's spelling.
    $files = @()
    if ($script:USE_GPU) { $files = @('-f','docker-compose.yml','-f','docker-compose.gpu.yml') }
    $configJson = docker compose @files config --format json 2>$null | Out-String
    if ($LASTEXITCODE -ne 0) { return $null }
    try {
        $config = $configJson | ConvertFrom-Json -ErrorAction Stop
        $volume = $config.volumes.$Suffix
        if ($volume.external -or $volume.name -notmatch '^[a-z0-9][a-z0-9_.-]*$') { return $null }
        $owners = @($config.volumes.PSObject.Properties | Where-Object { $_.Value.name -eq $volume.name })
        if ($owners.Count -eq 1) { return $volume.name }
        return $null
    } catch {
        return $null
    }
}

function Test-VolumeExists {
    param([string]$VolumeName)
    $null = docker volume inspect $VolumeName 2>&1
    return ($LASTEXITCODE -eq 0)
}

function Remove-ExistingContainersForRebuild {
    $containers = docker compose ps -a -q 2>&1
    if ($LASTEXITCODE -ne 0) {
        Write-Err "Compose-Konfiguration konnte nicht gelesen werden. Bitte .env und Docker pruefen."
        return $false
    }
    if (-not $containers -or $containers.Count -eq 0) {
        return $true
    }

    Write-Host ""
    Write-Warn "Es sind bereits Container fuer diese Anwendung vorhanden."
    Write-Host ""
    docker compose ps -a 2>&1 | Out-Host
    Write-Host ""
    Write-Host "Beim Build werden die vorhandenen Container automatisch entfernt."
    Write-Host "Modell-Volumes bleiben erhalten, solange Sie spaeter nicht ausdruecklich"
    Write-Host "das Neuladen der Modelle waehlen."

    Write-Info "Stoppe und entferne vorhandene Container (Volumes bleiben erhalten)..."
    docker compose down --remove-orphans 2>&1 | Out-Null
    if ($LASTEXITCODE -ne 0) {
        Write-Err "Vorhandene Container konnten nicht entfernt werden."
        return $false
    }
    return $true
}

function Confirm-ModelCacheHandling {
    # Gemma weights are bind-mounted from data/gemma4; only these backend
    # caches are named model volumes. Never include the session database.
    $volumeNames = @(
        (Get-ProjectVolumeName "backend_hf_cache"),
        (Get-ProjectVolumeName "backend_torch_cache")
    )
    if (@($volumeNames | Where-Object { -not $_ }).Count -gt 0) {
        Write-Err "Modell-Volume-Namen konnten nicht aus der Compose-Konfiguration ermittelt werden."
        return $false
    }
    $existingVolumes = @($volumeNames | Where-Object { Test-VolumeExists $_ })

    if ($existingVolumes.Count -eq 0) {
        Write-Info "Keine Modell-Volumes gefunden; fehlende Modelle werden beim Start geladen."
        return $true
    }

    Write-Host ""
    Write-Info "Vorhandene Modell-Volumes gefunden:"
    foreach ($volume in $existingVolumes) {
        Write-Host "  - $volume"
    }
    Write-Host ""
    Write-Host "Standard: Modelle behalten. Fehlende oder durch Modellwechsel neue Modelle"
    Write-Host "werden automatisch nachgeladen. Nur bei defektem Cache oder bewusstem"
    Write-Host "Komplett-Refresh sollten die Modell-Volumes geloescht werden."
    $response = Read-Host "Modell-Volumes behalten? (J/n)"

    if ($response -match "^[Nn]$") {
        Write-Warn "Loesche Modell-Volumes. Modelle werden danach erneut heruntergeladen."
        foreach ($volume in $existingVolumes) {
            docker volume rm $volume 2>&1 | Out-Null
            if ($LASTEXITCODE -ne 0) {
                Write-Err "Volume konnte nicht geloescht werden: $volume"
                return $false
            }
        }
    } else {
        Write-Success "Modell-Volumes bleiben erhalten"
    }

    return $true
}

#######################################
# Build local application images from this repository
#######################################
function Invoke-BuildLocalImages {
    Write-Info "Baue lokale Docker-Images aus dem geklonten Repository..."

    $buildArgs = @("--progress=plain")
    if ((Test-Path '.git' -PathType Container) -and (Get-Command git -ErrorAction SilentlyContinue)) {
        $revision = git rev-parse --verify HEAD 2>$null
        if ($LASTEXITCODE -eq 0 -and -not (git status --porcelain)) {
            $buildArgs += @("--label", "org.opencontainers.image.revision=$revision")
        }
    }
    $caCert = Join-Path $ScriptDir ".certs\custom-ca.crt"
    if (Test-Path -LiteralPath $caCert -PathType Leaf) {
        Write-Info "Verwende lokales CA-Zertifikat: $caCert"
        $buildArgs += @("--secret", "id=custom_ca,src=$caCert")
    }
    if (Test-Truthy $PROTOKOLL_BUILD_NO_CACHE) {
        $buildArgs += "--no-cache"
    }

    $backendTag = if ($script:USE_GPU) { $BACKEND_GPU_IMAGE } else { $BACKEND_CPU_IMAGE }
    $backendDockerfile = if ($script:USE_GPU) { ".\app\backend\Dockerfile.gpu" } else { ".\app\backend\Dockerfile" }

    Write-Info "Baue Backend-Image: $backendTag"
    # Keep Docker output visible but out of this function's Boolean return value.
    # Otherwise output plus $false becomes a truthy array in the caller.
    $previousToken = $env:HF_TOKEN
    $backendArgs = @()
    try {
        if ($PROTOKOLL_PRECACHE_MODELS -eq "1") {
            $env:HF_TOKEN = Get-ConfiguredValue 'HF_TOKEN'
            if (-not $env:HF_TOKEN) { Write-Err "HF_TOKEN fehlt."; return $false }
            $backendArgs = @('--secret','id=hf_token,env=HF_TOKEN')
        }
        docker build @buildArgs @backendArgs --build-arg "PRECACHE_MODELS=$PROTOKOLL_PRECACHE_MODELS" -f $backendDockerfile -t $backendTag ".\app\backend" 2>&1 | Out-Host
    } finally {
        $env:HF_TOKEN = $previousToken
    }
    if ($LASTEXITCODE -ne 0) {
        Write-Err "Backend-Image konnte nicht gebaut werden."
        return $false
    }

    Write-Info "Baue Frontend-Image: $FRONTEND_IMAGE"
    docker build @buildArgs -t $FRONTEND_IMAGE ".\app\frontend" 2>&1 | Out-Host
    if ($LASTEXITCODE -ne 0) {
        Write-Err "Frontend-Image konnte nicht gebaut werden."
        return $false
    }

    Write-Success "Lokale Docker-Images wurden gebaut"
    return $true
}

#######################################
# Check if Docker is installed and running
#######################################
function Test-Docker {
    Write-Info "Ueberpruefe Docker-Installation..."

    $dockerInstalled = Get-Command docker -ErrorAction SilentlyContinue
    if (-not $dockerInstalled) {
        Write-Err "Docker ist nicht installiert!"
        Write-Host ""
        Write-Host "Bitte installieren Sie Docker Desktop:"
        Write-Host "  https://docs.docker.com/desktop/install/windows-install/"
        Write-Host ""
        return $false
    }

    try {
        $null = docker info 2>&1
        if ($LASTEXITCODE -ne 0) {
            throw "Docker not running"
        }
    } catch {
        Write-Err "Docker ist installiert, aber nicht gestartet!"
        Write-Host ""
        Write-Host "Bitte starten Sie Docker Desktop und versuchen Sie es erneut."
        return $false
    }

    Write-Success "Docker ist installiert und laeuft"
    return $true
}

#######################################
# Check if a Docker image exists locally
#######################################
function Test-ImageExists {
    param([string]$ImageName)

    try {
        $null = docker image inspect $ImageName 2>&1
        return ($LASTEXITCODE -eq 0)
    } catch {
        return $false
    }
}

#######################################
# Check if llama.cpp model is downloaded
#######################################
function Test-GemmaModelExists {
    $dir = Join-Path $ScriptDir 'data/gemma4'
    try {
        $manifest = Get-Content -LiteralPath (Join-Path $dir 'manifest.json') -Raw -ErrorAction Stop
        if (-not $manifest.Contains('"153460cf9a7c566df4a809a2f454c7b854c2405c"')) { return $false }
        # Match the container's LF-delimited, plain ASCII checksum file.
        $raw = [IO.File]::ReadAllBytes((Join-Path $dir 'checksums.sha256'))
        if ($raw -contains 13) { return $false }
        $checksums = [Text.Encoding]::ASCII.GetString($raw).TrimEnd([char]10) -split "`n"
        if ($checksums.Count -ne 3 -or $checksums -cnotcontains '38bd64c852c4b460434cc7162fa9bdcf242faf86502581a754cb72956bb17f84  weights/gemma-4-31B-it-Q4_K_M.gguf') {
            return $false
        }
        foreach ($file in @('weights/gemma-4-31B-it-Q4_K_M.gguf','weights/mmproj-F16.gguf','gemma-4-31b-protokoll-f16.gguf')) {
            $item = Get-Item -LiteralPath (Join-Path $dir $file) -ErrorAction Stop
            if ($item.PSIsContainer -or $item.Length -eq 0) { return $false }
            $hash = (Get-FileHash -LiteralPath $item.FullName -Algorithm SHA256 -ErrorAction Stop).Hash.ToLowerInvariant()
            if ($checksums -cnotcontains "$hash  $file") { return $false }
        }
        return $true
    } catch {
        return $false
    }
}

function Build-GemmaConverter {
    Write-Info "Bereite Python 3.12 und Gemma-Konverter in Docker vor (System-Python bleibt unveraendert)..."
    $buildArgs = @('build')
    $caCert = Join-Path $ScriptDir '.certs/custom-ca.crt'
    if (Test-Path -LiteralPath $caCert -PathType Leaf) {
        $buildArgs += @('--secret', "id=custom_ca,src=$caCert")
    }
    if (Test-Truthy $PROTOKOLL_BUILD_NO_CACHE) { $buildArgs += '--no-cache' }
    $buildArgs += @('-f', (Join-Path $ScriptDir 'scripts/Dockerfile.gemma-converter'),
                   '-t', $GEMMA_CONVERTER_IMAGE, (Join-Path $ScriptDir 'scripts'))
    docker @buildArgs | Out-Host
    if ($LASTEXITCODE -ne 0) {
        Write-Err "Gemma-Konverter konnte nicht vorbereitet werden. Internetzugang und Docker-Speicher pruefen; danach setup build erneut ausfuehren."
        return $false
    }
    return $true
}

function Initialize-GemmaAssets {
    $modelDir = Join-Path $ScriptDir 'data/gemma4'
    try {
        New-Item -ItemType Directory -Force -Path $modelDir -ErrorAction Stop | Out-Null
    } catch {
        Write-Err "Modellverzeichnis konnte nicht angelegt werden: $_"
        return $false
    }
    Write-Info "Lade Gemma Q4_K_M und konvertiere den HPI-Adapter mit Python 3.12..."
    docker run --rm --mount "type=bind,source=$modelDir,target=/models" $GEMMA_CONVERTER_IMAGE | Out-Host
    if ($LASTEXITCODE -ne 0) {
        Write-Err "Modellvorbereitung fehlgeschlagen. Vorhandene Downloads bleiben erhalten; setup build kann erneut ausgefuehrt werden."
        return $false
    }
    return $true
}

#######################################
# Smart disk space check
#######################################
function Test-DiskSpace {
    Write-Info "Ueberpruefe verfuegbaren Speicherplatz..."

    # Calculate required space based on what's already downloaded
    $requiredGB = 3  # Base runtime buffer
    $script:MissingItems = @()

    if (-not (Test-ImageExists $BACKEND_CPU_IMAGE) -and -not (Test-ImageExists $BACKEND_GPU_IMAGE)) {
        $requiredGB += 9
        $script:MissingItems += "Backend-Image (~9GB)"
    }

    if (-not (Test-ImageExists $FRONTEND_IMAGE)) {
        $requiredGB += 1
        $script:MissingItems += "Frontend-Image (~1GB)"
    }

    if (-not (Test-ImageExists $LLAMA_IMAGE)) {
        $requiredGB += 2
        $script:MissingItems += "llama.cpp-Image (~2GB)"
    }

    if (-not $script:GemmaValid) {
        if (-not (Test-ImageExists $GEMMA_CONVERTER_IMAGE)) {
            $requiredGB += 3
            $script:MissingItems += "Python-/Gemma-Konverter-Image (~3GB)"
        }
        $modelDiskGB = if ($env:PROTOKOLL_MODEL_DISK_GB) { $env:PROTOKOLL_MODEL_DISK_GB } else { "40" }
        if ($modelDiskGB -notmatch '^[1-9][0-9]*$') {
            Write-Err "PROTOKOLL_MODEL_DISK_GB muss eine positive ganze Zahl sein"
            return $false
        }
        $requiredGB += [int]$modelDiskGB
        $script:MissingItems += "Sprachmodell (Planungsreserve ${modelDiskGB}GB; modellabhaengig)"
    }

    # Get available disk space
    $drive = (Get-Location).Drive.Name
    $disk = Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='${drive}:'" -ErrorAction SilentlyContinue
    if (-not $disk) {
        $disk = Get-WmiObject Win32_LogicalDisk -Filter "DeviceID='${drive}:'"
    }
    $availableGB = [math]::Floor($disk.FreeSpace / 1GB)

    if ($script:MissingItems.Count -eq 0) {
        Write-Success "Alle Images bereits heruntergeladen"
        Write-Success "Verfuegbarer Speicherplatz: ${availableGB}GB (nur ~3GB benoetigt)"
        return $true
    }

    Write-Host "  Noch herunterzuladen:"
    foreach ($item in $script:MissingItems) {
        Write-Host "    - $item"
    }
    Write-Host ""

    if ($availableGB -lt $requiredGB) {
        Write-Err "Nicht genuegend Speicherplatz!"
        Write-Host ""
        Write-Host "  Verfuegbar: ${availableGB}GB"
        Write-Host "  Benoetigt:  ${requiredGB}GB"
        Write-Host ""
        Write-Host "Bitte geben Sie Speicherplatz frei und versuchen Sie es erneut."
        return $false
    }

    Write-Success "Speicherplatz OK (${availableGB}GB verfuegbar, ~${requiredGB}GB benoetigt)"
    return $true
}

#######################################
# Check RAM
#######################################
function Test-RAM {
    Write-Info "Ueberpruefe verfuegbaren Arbeitsspeicher..."

    $computerSystem = Get-CimInstance Win32_ComputerSystem -ErrorAction SilentlyContinue
    if (-not $computerSystem) {
        $computerSystem = Get-WmiObject Win32_ComputerSystem
    }
    $totalRAMGB = [math]::Floor($computerSystem.TotalPhysicalMemory / 1GB)

    if ($totalRAMGB -lt 32) {
        Write-Warn "Wenig Arbeitsspeicher erkannt (${totalRAMGB}GB). Fuer Gemma Q4_K_M: 32GB+, besser mehr Reserve"
        Write-Host "  Die Anwendung koennte langsam laufen."
    } else {
        Write-Success "Arbeitsspeicher OK (${totalRAMGB}GB verfuegbar)"
    }
    return $true
}

#######################################
# Check if a port is in use
#######################################
function Test-PortInUse {
    param([int]$Port)

    try {
        $connection = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
        return $null -ne $connection
    } catch {
        return $false
    }
}

#######################################
# Get process using a port
#######################################
function Get-PortProcess {
    param([int]$Port)

    try {
        $connection = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($connection) {
            $process = Get-Process -Id $connection.OwningProcess -ErrorAction SilentlyContinue
            if ($process) {
                return "$($process.ProcessName) (PID: $($process.Id))"
            }
        }
    } catch {
        # Ignore errors
    }
    return "Unbekannter Prozess"
}

#######################################
# Kill process using a port
#######################################
function Stop-PortProcess {
    param([int]$Port)

    try {
        $connection = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($connection) {
            Stop-Process -Id $connection.OwningProcess -Force -ErrorAction SilentlyContinue
            return $true
        }
    } catch {
        # Ignore errors
    }
    return $false
}

#######################################
# Check for port conflicts
#######################################
function Test-Ports {
    Write-Info "Ueberpruefe Port-Verfuegbarkeit..."

    $conflicts = @()
    $conflictPorts = @()

    # Check each port (but ignore if our own containers are using them)
    foreach ($port in @($PORT_FRONTEND, $PORT_BACKEND, $PORT_LLM)) {
        if (Test-PortInUse $port) {
            # Check if it's our own Docker container
            $isOurContainer = $false
            $composePs = docker compose ps 2>&1
            if ($composePs -match ":${port}->") {
                $isOurContainer = $true
            }

            if (-not $isOurContainer) {
                $processInfo = Get-PortProcess $port
                $conflicts += "Port $port`: $processInfo"
                $conflictPorts += $port
            }
        }
    }

    if ($conflicts.Count -eq 0) {
        Write-Success "Alle Ports verfuegbar ($PORT_FRONTEND, $PORT_BACKEND, $PORT_LLM)"
        return $true
    }

    Write-Warn "Port-Konflikte erkannt!"
    Write-Host ""
    foreach ($conflict in $conflicts) {
        Write-Host "  - $conflict"
    }
    Write-Host ""

    $response = Read-Host "Sollen die Ports automatisch freigegeben werden? (j/N)"

    if ($response -match "^[Jj]$") {
        foreach ($port in $conflictPorts) {
            Write-Info "Gebe Port $port frei..."
            if (Stop-PortProcess $port) {
                Write-Success "Port $port freigegeben"
            } else {
                Write-Err "Konnte Port $port nicht freigeben"
                Write-Host "  Bitte beenden Sie den Prozess manuell und versuchen Sie es erneut."
                return $false
            }
        }
        Start-Sleep -Seconds 1  # Give processes time to release ports
        return $true
    } else {
        Write-Host ""
        Write-Host "Bitte beenden Sie die konfliktierenden Prozesse manuell im Task-Manager."
        return $false
    }
}

#######################################
# Check for NVIDIA GPU
#######################################
function Test-GPU {
    $script:USE_GPU = $false

    Write-Info "Ueberpruefe NVIDIA GPU..."

    # Step 1: Detect NVIDIA GPU via Windows device manager (reliable, no nvidia-smi needed)
    $nvidiaGPU = $null
    $nvidiaGPU = Get-CimInstance Win32_VideoController -ErrorAction SilentlyContinue | Where-Object { $_.Name -match "NVIDIA" } | Select-Object -First 1
    if (-not $nvidiaGPU) {
        $nvidiaGPU = Get-WmiObject Win32_VideoController -ErrorAction SilentlyContinue | Where-Object { $_.Name -match "NVIDIA" } | Select-Object -First 1
    }

    if (-not $nvidiaGPU) {
        Write-Info "Keine NVIDIA GPU im System gefunden, verwende CPU-Modus"
        return
    }

    Write-Success "NVIDIA GPU erkannt: $($nvidiaGPU.Name)"

    # Step 2: Verify NVIDIA driver works via nvidia-smi
    $nvidiaSmiCmd = Get-Command nvidia-smi -ErrorAction SilentlyContinue
    if ($nvidiaSmiCmd) {
        Write-Host "  Pruefe NVIDIA-Treiber ($($nvidiaSmiCmd.Source))..."
        $tempOut = Join-Path $env:TEMP "nvsmi_out.txt"
        $tempErr = Join-Path $env:TEMP "nvsmi_err.txt"
        try {
            $proc = Start-Process -FilePath $nvidiaSmiCmd.Source -NoNewWindow -Wait -PassThru -RedirectStandardOutput $tempOut -RedirectStandardError $tempErr
            if ($proc.ExitCode -ne 0) {
                $errMsg = ""
                if (Test-Path $tempErr) { $errMsg = (Get-Content $tempErr -Raw -ErrorAction SilentlyContinue).Trim() }
                Write-Warn "nvidia-smi fehlgeschlagen (Exit-Code: $($proc.ExitCode))"
                if ($errMsg) { Write-Host "  $errMsg" }
                Write-Host "  Treiber-Update empfohlen: https://www.nvidia.com/Download/index.aspx"
            } else {
                Write-Success "NVIDIA-Treiber OK"
            }
        } catch {
            Write-Warn "nvidia-smi konnte nicht ausgefuehrt werden: $($_.Exception.Message)"
        } finally {
            Remove-Item $tempOut -ErrorAction SilentlyContinue
            Remove-Item $tempErr -ErrorAction SilentlyContinue
        }
    } else {
        Write-Warn "nvidia-smi nicht gefunden - Treiberstatus konnte nicht geprueft werden"
    }

    # Step 3: Ask user about GPU mode
    Write-Host ""
    Write-Host "GPU-Modus bietet deutlich schnellere Transkription."
    $response = Read-Host "Moechten Sie den GPU-Modus verwenden? (j/N)"

    if ($response -match "^[Jj]$") {
        $dockerInfo = docker info 2>&1
        if ($dockerInfo -match "nvidia") {
            $script:USE_GPU = $true
            Write-Success "GPU-Modus aktiviert"
        } else {
            Write-Warn "NVIDIA Container Toolkit moeglicherweise nicht konfiguriert"
            Write-Host "  Fuer GPU-Modus stellen Sie sicher, dass Docker Desktop GPU-Unterstuetzung hat."
            Write-Host "  Siehe: https://docs.docker.com/desktop/gpu/"
            Write-Host ""
            $continue = Read-Host "GPU-Modus trotzdem versuchen? (j/N)"
            if ($continue -match "^[Jj]$") {
                $script:USE_GPU = $true
            } else {
                Write-Host "  Fahre mit CPU-Modus fort..."
            }
        }
    }
}

#######################################
# Wait for services to be ready
#######################################
function Wait-ForServices {
    param([ValidateRange(0, 2147483647)][int]$MaxWaitSeconds = $(
        if ($env:SETUP_WAIT_SECONDS) { [int]$env:SETUP_WAIT_SECONDS } else { 14400 }
    ))
    Write-Host ""
    Write-Info "Warte auf Dienste..."
    Write-Host "Gemma prueft zuerst ca. 20 GB Modelldateien und laedt danach das Modell. Auf einer Festplatte dauert dies mehrere Minuten."
    Write-Host "Beim ersten Start koennen weitere KI-Modelle heruntergeladen werden. Container und Downloads laufen nach Ende der Warteanzeige weiter."
    Write-Host ""

    $timer = [System.Diagnostics.Stopwatch]::StartNew()
    $nextProgress = 0
    $ready = $false

    while ($MaxWaitSeconds -eq 0 -or $timer.Elapsed.TotalSeconds -lt $MaxWaitSeconds) {
        try {
            $response = Invoke-WebRequest -Uri "http://127.0.0.1:$PORT_BACKEND/health" -UseBasicParsing -TimeoutSec 2 -ErrorAction SilentlyContinue
            $modelResponse = Invoke-WebRequest -Uri "http://127.0.0.1:$PORT_LLM/health" -UseBasicParsing -TimeoutSec 2 -ErrorAction SilentlyContinue
            $web = Invoke-WebRequest -Uri "http://${FRONTEND_HOST}:$PORT_FRONTEND/" -UseBasicParsing -TimeoutSec 2 -ErrorAction Stop
            $api = Invoke-WebRequest -Uri "http://${FRONTEND_HOST}:$PORT_FRONTEND/api/llm/diagnostics" -UseBasicParsing -TimeoutSec 10 -ErrorAction Stop
            if ($response.StatusCode -eq 200 -and $modelResponse.StatusCode -eq 200 -and
                $web.StatusCode -eq 200 -and $api.StatusCode -eq 200) {
                $ready = $true
                break
            }
        } catch {
            # Service not ready yet
        }

        # Show progress every 15 seconds
        if ($timer.Elapsed.TotalSeconds -ge $nextProgress) {
            $elapsed = [int]$timer.Elapsed.TotalSeconds
            Write-Host "  Noch nicht bereit (${elapsed}s vergangen):"
            Show-StartupProgress
            $nextProgress = $timer.Elapsed.TotalSeconds + 15
        }

        Start-Sleep -Seconds 1
    }

    if (-not $ready) {
        Write-Host ""
        Write-Warn "Wartezeit erreicht; die Anwendung ist noch nicht bereit."
        Write-Host "Die Warteanzeige beendet weder Container noch Downloads. Ein Timeout allein bedeutet keinen Startfehler."
        Write-Host "Fortschritt: docker compose logs -f --tail=5 llama backend"
        Write-Host "Spaeter erneut pruefen: .\setup.ps1 start"
        Write-Host ""
        Show-FailureDiagnostics
        return $false
    }

    Write-Host ""
    Write-Success "Anwendung ist bereit!"
    Show-SuccessMessage
    Start-Process "http://${FRONTEND_HOST}:$PORT_FRONTEND"
    return $true
}

function Show-StartupProgress {
    foreach ($service in @("backend", "llama")) {
        $lines = @(docker compose logs --no-color --tail=10 $service 2>&1)
        if ($LASTEXITCODE -ne 0) { continue }
        # llama.cpp uses terminal escape sequences even in captured logs.
        $clean = @($lines | ForEach-Object {
            $_.ToString() -replace '\x1B\[[0-?]*[ -/]*[@-~]', ''
        } | Where-Object { $_ -match '\S' -and $_ -notmatch '"(GET|HEAD) /health HTTP/' })
        $progress = @($clean | Where-Object {
            $_ -match '\[Gemma\]|\.gguf:|pulling|Downloading|Loading|loaded successfully|ready|Error|ERROR|failed'
        })
        if ($progress.Count -gt 0) {
            Write-Host "  $($progress[-1])"
        } elseif ($clean.Count -gt 0) {
            Write-Host "  $($clean[-1])"
        }
    }
}

#######################################
# Show failure diagnostics
#######################################
function Show-FailureDiagnostics {
    Write-Host "========== Fehlerdiagnose ==========" -ForegroundColor Yellow
    Write-Host ""
    Write-Host "Container-Status:"
    docker compose ps 2>&1 | Out-Host
    Write-Host ""
    Write-Host "Letzte Log-Eintraege:"
    docker compose logs --tail=20 2>&1 | Out-Host
    Write-Host ""
    Write-Host "========== Moegliche Ursachen ==========" -ForegroundColor Yellow
    Write-Host ""
    Write-Host "1. Nicht genuegend Arbeitsspeicher"
    Write-Host "   -> Schliessen Sie andere Programme"
    Write-Host "   -> Erhoehen Sie Docker-Speicher in Docker Desktop Einstellungen"
    Write-Host ""
    Write-Host "2. Netzwerkprobleme"
    Write-Host "   -> Ueberpruefen Sie Ihre Internetverbindung"
    Write-Host "   -> Versuchen Sie: docker compose pull"
    Write-Host ""
    Write-Host "3. Docker-Ressourcen"
    Write-Host "   -> Docker Desktop -> Einstellungen -> Resources"
    Write-Host "   -> Empfohlen: 32GB RAM oder mehr fuer Gemma Q4_K_M, Docker-Speicherlimit beachten"
    Write-Host ""
    Write-Host "Naechste Schritte:"
    Write-Host "  1. .\setup.ps1 logs      # Detaillierte Logs anzeigen"
    Write-Host "  2. .\setup.ps1 start     # Bereits laufende Dienste erneut pruefen"
    Write-Host ""
}

#######################################
# Show success message
#######################################
function Show-SuccessMessage {
    Write-Host ""
    Write-Host "==============================================" -ForegroundColor Cyan
    Write-Host "  Installation erfolgreich!" -ForegroundColor Cyan
    Write-Host "==============================================" -ForegroundColor Cyan
    Write-Host ""
    Write-Host "Oeffnen Sie Ihren Browser:"
    Write-Host "  http://${FRONTEND_HOST}:$PORT_FRONTEND" -ForegroundColor Green
    Write-Host ""
    Write-Host "Nuetzliche Befehle:"
    Write-Host "  .\setup.ps1 stop      Anwendung stoppen"
    Write-Host "  .\setup.ps1 remove    Container entfernen"
    Write-Host "  .\setup.ps1 status    Status anzeigen"
    Write-Host "  .\setup.ps1 logs      Logs anzeigen"
    Write-Host ""
}

#######################################
# Build/recreate the application from this repository
#######################################
function Invoke-Build {
    Write-Host ""
    Write-Host "==============================================" -ForegroundColor Cyan
    Write-Host "  GremienPilot - Build" -ForegroundColor Cyan
    Write-Host "==============================================" -ForegroundColor Cyan
    Write-Host ""

    if (-not (Test-Docker)) { exit 1 }
    if (-not (Initialize-Configuration)) { exit 1 }
    if (-not (Set-LocalApplicationImages)) { exit 1 }
    Write-Info "Pruefe Gemma-Dateien und Revision. Die Pruefung kann mehrere Minuten dauern."
    $script:GemmaValid = Test-GemmaModelExists
    if (-not (Test-DiskSpace)) { exit 1 }
    Test-RAM | Out-Null
    Test-GPU | Out-Host

    $files = @()
    $expectedBackend = $BACKEND_CPU_IMAGE
    if ($script:USE_GPU) {
        $files = @('-f','docker-compose.yml','-f','docker-compose.gpu.yml')
        $expectedBackend = $BACKEND_GPU_IMAGE
    }
    $images = @(docker compose @files config --images)
    if ($LASTEXITCODE -ne 0 -or $images -cnotcontains $expectedBackend -or $images -cnotcontains $FRONTEND_IMAGE) {
        Write-Err "Die Compose-Images stimmen nicht mit den lokalen Build-Namen ueberein."
        exit 1
    }

    if (-not $script:GemmaValid) {
        $active = docker compose @files ps -q llama
        if ($LASTEXITCODE -ne 0) { exit 1 }
        if ($active) {
            Write-Err "Modellsatz fehlt oder ist ungueltig. Nach Ende laufender Jobs setup stop und danach setup build ausfuehren."
            exit 1
        }
        if (-not (Build-GemmaConverter)) { exit 1 }
        if (-not (Initialize-GemmaAssets)) { exit 1 }
        if (-not (Test-GemmaModelExists)) {
            Write-Err "Gemma-Pruefung nach Vorbereitung fehlgeschlagen."
            exit 1
        }
    }

    New-Item -ItemType Directory -Force -Path "uploads" -ErrorAction Stop | Out-Null
    if (-not (Invoke-BuildLocalImages)) { exit 1 }
    # Recreating a container alone would keep the previous supervisor image.
    $updaterArgs = @()
    if (Test-Truthy $PROTOKOLL_BUILD_NO_CACHE) { $updaterArgs += '--no-cache' }
    docker compose @files build @updaterArgs updater 2>&1 | Out-Host
    if ($LASTEXITCODE -ne 0) { Write-Err "Update-Dienst konnte nicht gebaut werden."; exit 1 }
    if (-not (Remove-ExistingContainersForRebuild)) { exit 1 }
    if (-not (Test-Ports)) { exit 1 }
    if (-not (Confirm-ModelCacheHandling)) { exit 1 }
    Write-Info "Starte Anwendung mit $expectedBackend und $FRONTEND_IMAGE..."
    docker compose @files up -d --force-recreate --pull missing 2>&1 | Out-Host
    if ($LASTEXITCODE -ne 0) {
        Write-Err "Container konnten nicht gestartet werden."
        exit 1
    }
    if (-not (Wait-ForServices)) { exit 1 }
}

#######################################
# Start existing containers without rebuilding
#######################################
function Invoke-Start {
    Write-Host ""
    Write-Host "==============================================" -ForegroundColor Cyan
    Write-Host "  GremienPilot - Start" -ForegroundColor Cyan
    Write-Host "==============================================" -ForegroundColor Cyan
    Write-Host ""

    if (-not (Test-Docker)) {
        Read-Host "Druecken Sie Enter zum Beenden"
        exit 1
    }

    $containers = docker compose ps -a -q 2>&1
    if ($LASTEXITCODE -ne 0) {
        Write-Err "Compose-Konfiguration konnte nicht gelesen werden. Bitte .env und Docker pruefen."
        return $false
    }
    if (-not $containers -or $containers.Count -eq 0) {
        Write-Info "Erste Installation: Konfiguration anlegen, Images bauen und Modelle laden."
        Invoke-Build
        return $true
    }

    Write-Info "Starte vorhandene Container ohne Neubau..."
    docker compose start 2>&1 | Out-Host
    if ($LASTEXITCODE -ne 0) {
        Write-Err "Container konnten nicht gestartet werden."
        exit 1
    }

    return (Wait-ForServices)
}

#######################################
# Stop the application
#######################################
function Invoke-Stop {
    Write-Host ""
    Write-Info "Stoppe die Anwendung..."
    docker compose stop
    if ($LASTEXITCODE -ne 0) {
        Write-Err "Anwendung konnte nicht gestoppt werden."
        exit 1
    }
    Write-Success "Anwendung gestoppt"
    Write-Host ""
}

#######################################
# Stop and remove containers
#######################################
function Invoke-Remove {
    Write-Host ""
    Write-Info "Stoppe und entferne die Container..."
    docker compose down --remove-orphans
    if ($LASTEXITCODE -ne 0) {
        Write-Err "Container konnten nicht entfernt werden."
        exit 1
    }
    Write-Success "Container entfernt"
    Write-Host ""
}

#######################################
# Show status
#######################################
function Show-Status {
    Write-Host ""
    Write-Host "==============================================" -ForegroundColor Cyan
    Write-Host "  GremienPilot - Status" -ForegroundColor Cyan
    Write-Host "==============================================" -ForegroundColor Cyan
    Write-Host ""

    # Check if containers exist
    $containers = docker compose ps -q 2>&1
    if (-not $containers -or $containers.Count -eq 0) {
        Write-Host "Die Anwendung ist nicht gestartet."
        Write-Host ""
        Write-Host "Erst bauen mit: .\setup.ps1 build"
        Write-Host "Danach starten mit: .\setup.ps1 start"
        return
    }

    Write-Host "Container-Status:"
    docker compose ps
    Write-Host ""

    # Check health
    try {
        $response = Invoke-WebRequest -Uri "http://127.0.0.1:$PORT_BACKEND/health" -UseBasicParsing -TimeoutSec 2 -ErrorAction SilentlyContinue
        if ($response.StatusCode -eq 200) {
            Write-Host "Backend: Erreichbar" -ForegroundColor Green
        } else {
            Write-Host "Backend: Nicht erreichbar" -ForegroundColor Red
        }
    } catch {
        Write-Host "Backend: Nicht erreichbar" -ForegroundColor Red
    }

    try {
        $response = Invoke-WebRequest -Uri "http://${FRONTEND_HOST}:$PORT_FRONTEND" -UseBasicParsing -TimeoutSec 2 -ErrorAction SilentlyContinue
        Write-Host "Frontend: Erreichbar" -ForegroundColor Green
    } catch {
        Write-Host "Frontend: Nicht erreichbar" -ForegroundColor Red
    }

    try {
        $response = Invoke-WebRequest -Uri "http://127.0.0.1:$PORT_LLM/health" -UseBasicParsing -TimeoutSec 2 -ErrorAction SilentlyContinue
        Write-Host "llama.cpp: Erreichbar" -ForegroundColor Green
    } catch {
        Write-Host "llama.cpp: Nicht erreichbar" -ForegroundColor Red
    }

    Write-Host ""
    Write-Host "URL: http://${FRONTEND_HOST}:$PORT_FRONTEND"
    Write-Host ""
}

#######################################
# Restart the application
#######################################
function Invoke-Restart {
    Write-Host ""
    Write-Info "Starte die Anwendung neu..."
    docker compose restart
    if ($LASTEXITCODE -ne 0) { Write-Err "Neustart fehlgeschlagen."; exit 1 }
    if (-not (Wait-ForServices)) { exit 1 }
}

#######################################
# Show logs
#######################################
function Show-Logs {
    Write-Host ""
    Write-Info "Zeige Live-Logs (Strg+C zum Beenden)..."
    Write-Host ""
    docker compose logs -f
}

#######################################
# Cleanup everything
#######################################
function Invoke-Cleanup {
    Write-Host ""
    Write-Warn "ACHTUNG: Dies loescht die Sitzungsdatenbank unwiderruflich!"
    Write-Host ""
    Write-Host "Folgendes wird entfernt:"
    Write-Host "  - Container und Volumes des Projekts, inklusive Modell-Caches"
    Write-Host "  - backend_state: Datenbank mit Sitzungen, Jobs und Sprecherprofilen!"
    Write-Host "Vorher sichern. uploads/ und data/ bleiben auf dem Host erhalten."
    Write-Host ""
    $response = Read-Host "Sind Sie sicher? (j/N)"

    if ($response -notmatch "^[Jj]$") {
        Write-Host "Abgebrochen."
        return
    }

    Write-Info "Raeume auf..."
    docker compose down -v --remove-orphans 2>&1 | Out-Host
    if ($LASTEXITCODE -ne 0) { Write-Err "Aufraeumen fehlgeschlagen."; exit 1 }
    Write-Success "Aufraeumen abgeschlossen"
    Write-Host ""

    $response = Read-Host "Moechten Sie die Anwendung jetzt neu installieren? (J/n)"

    if ($response -notmatch "^[Nn]$") {
        Invoke-Build
    }
}

#######################################
# Main entry point
#######################################
switch ($Command.ToLower()) {
    "build" {
        Invoke-Build
    }
    "start" {
        if (-not (Invoke-Start)) { exit 1 }
    }
    "" {
        if (-not (Invoke-Start)) { exit 1 }
    }
    "stop" {
        Invoke-Stop
    }
    "remove" {
        Invoke-Remove
    }
    "status" {
        Show-Status
    }
    "restart" {
        Invoke-Restart
    }
    "logs" {
        Show-Logs
    }
    "cleanup" {
        Invoke-Cleanup
    }
    "help" {
        Show-Help
    }
    "--help" {
        Show-Help
    }
    "-h" {
        Show-Help
    }
    default {
        Write-Err "Unbekannter Befehl: $Command"
        Show-Help
        exit 1
    }
}
