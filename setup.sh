#!/bin/bash
#
# GremienPilot - Setup Script for macOS/Linux
# Intelligentes Setup-Skript fuer nicht-technische Benutzer
#
# Verwendung:
# ./setup.sh build     # Lokale Images bauen und Container neu erstellen
# ./setup.sh start     # Vorhandene Container starten
# ./setup.sh stop      # Anwendung stoppen, Container behalten
# ./setup.sh remove    # Container stoppen und entfernen
# ./setup.sh status    # Status anzeigen
# ./setup.sh restart   # Anwendung neu starten
# ./setup.sh logs      # Live-Logs anzeigen
# ./setup.sh cleanup   # Docker-Volumes inkl. Sitzungsdatenbank entfernen
# ./setup.sh help      # Hilfe anzeigen
#

# Exit on error (disabled for interactive sections)
set +e

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
CYAN='\033[0;36m'
NC='\033[0m' # No Color

# App images are selected only for a local build. Start preserves existing containers.
LLAMA_IMAGE="${LLAMA_IMAGE:-ghcr.io/ggml-org/llama.cpp:server-${LLAMA_IMAGE_TAG:-b11429}}"
GEMMA_CONVERTER_IMAGE="gremienpilot-gemma-converter:python3.12-b11429"

# Compose must still honor LLAMA_IMAGE from .env. A shell override remains
# exported naturally; only an explicitly selected tag needs a new export.
if [ -n "${LLAMA_IMAGE_TAG:-}" ]; then export LLAMA_IMAGE; fi

# Global state
MISSING_ITEMS=()

# Ports used by the application
PORT_FRONTEND=3000
PORT_BACKEND=8010
PORT_LLM=8080

# Print colored messages (German)
info() { echo -e "${BLUE}[INFO]${NC} $1"; }
success() { echo -e "${GREEN}[OK]${NC} $1"; }
warn() { echo -e "${YELLOW}[WARNUNG]${NC} $1"; }
error() { echo -e "${RED}[FEHLER]${NC} $1"; }

# Get the directory where this script is located
SCRIPT_DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"
cd "$SCRIPT_DIR"

# ZIP installations and linked worktrees lack a standalone Git directory in the mount.
if [ ! -d .git ]; then export UPDATES_ENABLED=false; fi

configured_value() {
    local name="$1" fallback="$2" value="${!1}"
    if [ -z "$value" ] && [ -f "$SCRIPT_DIR/.env" ]; then
        value=$(awk -v key="$name" '$0 ~ "^[[:space:]]*" key "[[:space:]]*=" {
            sub(/^[^=]*=/, ""); sub(/#.*/, ""); sub(/^[[:space:]\047\042]+/, ""); sub(/[[:space:]\047\042]+$/, ""); found=$0
        } END { print found }' "$SCRIPT_DIR/.env")
    fi
    printf '%s\n' "${value:-$fallback}"
}

configured_port() {
    local name="$1" value
    value=$(configured_value "$name" "$2")
    case "$value" in *[!0-9]*) echo "Ungueltiger Port: $name" >&2; return 1;; esac
    if [ "$value" -lt 1 ] || [ "$value" -gt 65535 ]; then
        echo "Ungueltiger Port: $name" >&2; return 1
    fi
    printf '%s\n' "$value"
}
PORT_FRONTEND=$(configured_port FRONTEND_PORT 3000) || exit 1
PORT_BACKEND=$(configured_port BACKEND_PORT 8010) || exit 1
PORT_LLM=$(configured_port LLAMA_PORT 8080) || exit 1
FRONTEND_HOST=$(configured_value FRONTEND_BIND_ADDRESS 127.0.0.1)
if [ "$FRONTEND_HOST" = "0.0.0.0" ]; then FRONTEND_HOST=127.0.0.1; fi
if ! [[ "$FRONTEND_HOST" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
    error "FRONTEND_BIND_ADDRESS muss eine IPv4-Adresse sein."
    exit 1
fi

initialize_configuration() {
    # Never overwrite existing settings or secrets.
    if [ -e "$SCRIPT_DIR/.env" ]; then return 0; fi
    if ! cp "$SCRIPT_DIR/.env.example" "$SCRIPT_DIR/.env"; then
        error ".env konnte nicht angelegt werden."
        return 1
    fi
    info ".env mit den Standardwerten fuer lange Sitzungen angelegt."
    echo "Gemma 4 31B Q4_K_M und Protokoll-LoRA werden lokal vorbereitet."
    echo "Fuer Audio mit Sprechererkennung ggf. HF_TOKEN in .env setzen (Anleitung in README.md)."
}

truthy() {
    local value
    value=$(printf '%s' "$1" | tr '[:upper:]' '[:lower:]')
    case "$value" in
        1|true|yes|ja|on) return 0 ;;
        *) return 1 ;;
    esac
}

########################################
# Show help message
########################################
show_help() {
    echo ""
    echo -e "${CYAN}=============================================="
    echo "  GremienPilot - Hilfe"
    echo -e "==============================================${NC}"
    echo ""
    echo "Verwendung: ./setup.sh [BEFEHL]"
    echo ""
    echo "Befehle:"
    echo "  (ohne)      Starten; bei der ersten Nutzung automatisch installieren"
    echo "  start       Vorhandene Container starten, ohne neu zu bauen"
    echo "  build       Lokale Images neu bauen und Container neu erstellen"
    echo "  stop        Anwendung stoppen, Container bleiben erhalten"
    echo "  remove      Anwendung stoppen und Container entfernen"
    echo "  status      Status der Dienste anzeigen"
    echo "  restart     Anwendung neu starten"
    echo "  logs        Live-Logs anzeigen (Strg+C zum Beenden)"
    echo "  cleanup     Docker-Volumes inkl. Sitzungsdatenbank entfernen"
    echo "  help        Diese Hilfe anzeigen"
    echo ""
    echo "Optionale Umgebungsvariablen:"
    echo "  PROTOKOLL_BUILD_LOCAL=auto       Lokaler Build: auto oder true"
    echo "  PROTOKOLL_BUILD_NO_CACHE=true    Lokalen Docker-Build ohne Cache ausfuehren"
    echo "  PROTOKOLL_PRECACHE_MODELS=0      Modelle beim lokalen Build vorladen: 0 oder 1"
    echo "  PROTOKOLL_PULL_POLICY=missing    Fehlende Laufzeit-Images laden"
    echo "  Fuer eigene Images, Tags und andere Pull-Regeln Docker Compose direkt verwenden."
    echo ""
    echo "Beispiele:"
    echo "  ./setup.sh build    # Nach Code-Aenderungen neu bauen"
    echo "  ./setup.sh start    # Vorhandene Container nur starten"
    echo "  PROTOKOLL_BUILD_NO_CACHE=true ./setup.sh build"
    echo "  ./setup.sh status   # Pruefen ob alles laeuft"
    echo "  ./setup.sh logs     # Fehlersuche mit Logs"
    echo ""
}

########################################
# Use the local image names produced by this repository
########################################
set_local_application_images() {
    local option build_local
    build_local=$(configured_value PROTOKOLL_BUILD_LOCAL auto)
    if { [ "$build_local" != auto ] && ! truthy "$build_local"; } ||
       [ "$(configured_value PROTOKOLL_PULL_POLICY missing)" != missing ]; then
        error "Setup baut lokal (auto/true, Pull-Regel missing). Fuer andere Regeln Docker Compose direkt verwenden."
        return 1
    fi
    for option in PROTOKOLL_IMAGE_TAG FRONTEND_IMAGE BACKEND_IMAGE BACKEND_GPU_IMAGE; do
        if [ -n "$(configured_value "$option")" ]; then
            error "$option wird von setup build nicht unterstuetzt. Docker Compose direkt verwenden."
            return 1
        fi
    done
    PROTOKOLL_BUILD_NO_CACHE=$(configured_value PROTOKOLL_BUILD_NO_CACHE false)
    PROTOKOLL_PRECACHE_MODELS=$(configured_value PROTOKOLL_PRECACHE_MODELS 0)
    case "$PROTOKOLL_PRECACHE_MODELS" in
        0) ;;
        1)
            if [ -z "$(configured_value HF_TOKEN)" ]; then
                error "Zum Vorladen HF_TOKEN in .env oder der Umgebung setzen."
                return 1
            fi ;;
        *) error "PROTOKOLL_PRECACHE_MODELS muss 0 oder 1 sein."; return 1 ;;
    esac
    FRONTEND_IMAGE="gremienpilot-frontend:gemma4-lora"
    BACKEND_CPU_IMAGE="gremienpilot-backend:gemma4-lora"
    BACKEND_GPU_IMAGE="gremienpilot-backend:gpu-gemma4-lora"
}

project_volume_name() {
    # Read only the top-level volume section, never log resolved environment data.
    # An unexpected format or external volume must not authorize deletion.
    local files=()
    if [ "$USE_GPU" = true ]; then files=(-f docker-compose.yml -f docker-compose.gpu.yml); fi
    (
        set -o pipefail
        docker compose "${files[@]}" config --format yaml 2>/dev/null | awk -v key="$1:" '
            /^[^ ]/ { volumes=($0=="volumes:"); selected=0; next }
            volumes && /^  [^ ]/ { selected=($1==key); next }
            volumes && /^    name: / { seen[$2]++; if (selected) { name=$2; count++ } }
            selected && /^    external:/ { external=1 }
            END {
                if (external || count!=1 || seen[name]!=1 || name !~ /^[A-Za-z0-9][A-Za-z0-9_.-]*$/) exit 1
                print name
            }'
    )
}

volume_exists() {
    docker volume inspect "$1" >/dev/null 2>&1
}

remove_existing_containers_for_rebuild() {
    local containers
    containers=$(docker compose ps -a -q 2>/dev/null) || return 1
    if [ -z "$containers" ]; then
        return 0
    fi

    echo ""
    warn "Es sind bereits Container fuer diese Anwendung vorhanden."
    echo ""
    docker compose ps -a 2>/dev/null
    echo ""
    echo "Beim Build werden die vorhandenen Container automatisch entfernt."
    echo "Modell-Volumes bleiben erhalten, solange Sie spaeter nicht ausdruecklich"
    echo "das Neuladen der Modelle waehlen."

    info "Stoppe und entferne vorhandene Container (Volumes bleiben erhalten)..."
    docker compose down --remove-orphans >/dev/null 2>&1
    if [ $? -ne 0 ]; then
        error "Vorhandene Container konnten nicht entfernt werden."
        return 1
    fi
    return 0
}

confirm_model_cache_handling() {
    # Gemma uses the data/gemma4 bind mount, not an Ollama model volume.
    # Session data (backend_state) is not a disposable model cache.
    local hf torch
    if ! hf=$(project_volume_name backend_hf_cache) || ! torch=$(project_volume_name backend_torch_cache); then
        error "Modell-Volume-Namen konnten nicht sicher ermittelt werden."
        return 1
    fi
    local volume_names=("$hf" "$torch")
    local existing_volumes=()
    local volume

    for volume in "${volume_names[@]}"; do
        if volume_exists "$volume"; then
            existing_volumes+=("$volume")
        fi
    done

    if [ ${#existing_volumes[@]} -eq 0 ]; then
        info "Keine Modell-Volumes gefunden; fehlende Modelle werden beim Start geladen."
        return 0
    fi

    echo ""
    info "Vorhandene Modell-Volumes gefunden:"
    for volume in "${existing_volumes[@]}"; do
        echo "  - $volume"
    done
    echo ""
    echo "Standard: Modelle behalten. Fehlende oder durch Modellwechsel neue Modelle"
    echo "werden automatisch nachgeladen. Nur bei defektem Cache oder bewusstem"
    echo "Komplett-Refresh sollten die Modell-Volumes geloescht werden."
    read -p "Modell-Volumes behalten? (J/n): " -n 1 -r
    echo ""

    if [[ $REPLY =~ ^[Nn]$ ]]; then
        warn "Loesche Modell-Volumes. Modelle werden danach erneut heruntergeladen."
        for volume in "${existing_volumes[@]}"; do
            docker volume rm "$volume" >/dev/null 2>&1
            if [ $? -ne 0 ]; then
                error "Volume konnte nicht geloescht werden: $volume"
                return 1
            fi
        done
    else
        success "Modell-Volumes bleiben erhalten"
    fi

    return 0
}

########################################
# Build local application images from this repository
########################################
build_local_images() {
    info "Baue lokale Docker-Images aus dem geklonten Repository..."

    local build_args=() backend_args=() token
    if [ -f "$SCRIPT_DIR/.certs/custom-ca.crt" ]; then
        build_args+=(--secret "id=custom_ca,src=$SCRIPT_DIR/.certs/custom-ca.crt")
    fi
    if [ "$PROTOKOLL_PRECACHE_MODELS" = 1 ]; then
        token=$(configured_value HF_TOKEN)
        if [ -z "$token" ]; then error "HF_TOKEN fehlt."; return 1; fi
        backend_args+=(--secret id=hf_token,env=HF_TOKEN)
    fi
    local revision
    if [ -d .git ] && revision=$(git rev-parse --verify HEAD 2>/dev/null) && [ -z "$(git status --porcelain)" ]; then
        build_args+=(--label "org.opencontainers.image.revision=$revision")
    fi
    if truthy "$PROTOKOLL_BUILD_NO_CACHE"; then
        build_args+=(--no-cache)
    fi

    local backend_tag="$BACKEND_CPU_IMAGE"
    local backend_dockerfile="./app/backend/Dockerfile"
    if [ "$USE_GPU" = true ]; then
        backend_tag="$BACKEND_GPU_IMAGE"
        backend_dockerfile="./app/backend/Dockerfile.gpu"
    fi

    info "Baue Backend-Image: $backend_tag"
    HF_TOKEN="$token" docker build "${build_args[@]}" "${backend_args[@]}" --build-arg "PRECACHE_MODELS=$PROTOKOLL_PRECACHE_MODELS" -f "$backend_dockerfile" -t "$backend_tag" "./app/backend"
    if [ $? -ne 0 ]; then
        error "Backend-Image konnte nicht gebaut werden."
        return 1
    fi

    info "Baue Frontend-Image: $FRONTEND_IMAGE"
    docker build "${build_args[@]}" -t "$FRONTEND_IMAGE" "./app/frontend"
    if [ $? -ne 0 ]; then
        error "Frontend-Image konnte nicht gebaut werden."
        return 1
    fi

    success "Lokale Docker-Images wurden gebaut"
    return 0
}

########################################
# Check if Docker is installed and running
########################################
check_docker() {
    info "Ueberpruefe Docker-Installation..."

    if ! command -v docker &> /dev/null; then
        error "Docker ist nicht installiert!"
        echo ""
        echo "Bitte installieren Sie Docker Desktop:"
        if [[ "$OSTYPE" == "darwin"* ]]; then
            echo "  https://docs.docker.com/desktop/install/mac-install/"
        else
            echo "  https://docs.docker.com/desktop/install/linux-install/"
        fi
        echo ""
        return 1
    fi

    if ! docker info &> /dev/null; then
        error "Docker ist installiert, aber nicht gestartet!"
        echo ""
        echo "Bitte starten Sie Docker Desktop und versuchen Sie es erneut."
        return 1
    fi

    success "Docker ist installiert und laeuft"
    return 0
}

########################################
# Check if a Docker image exists locally
########################################
image_exists() {
    docker image inspect "$1" &> /dev/null
}

########################################
# Check if llama.cpp model is downloaded
########################################
gemma_model_exists() {
    local dir="$SCRIPT_DIR/data/gemma4" file hash
    local checksums="$dir/checksums.sha256"
    local sha=(sha256sum)
    if ! command -v sha256sum >/dev/null; then sha=(shasum -a 256); fi
    [ -s "$checksums" ] && [ -s "$dir/manifest.json" ] || return 1
    grep -Fq '"153460cf9a7c566df4a809a2f454c7b854c2405c"' "$dir/manifest.json" || return 1
    # Git Bash grep can strip CR at line ends. The container requires LF.
    [[ "$(<"$checksums")" != *$'\r'* ]] || return 1
    [ "$(awk 'END { print NR }' "$checksums")" = 3 ] || return 1
    grep -Fxq '38bd64c852c4b460434cc7162fa9bdcf242faf86502581a754cb72956bb17f84  weights/gemma-4-31B-it-Q4_K_M.gguf' "$checksums" || return 1
    for file in weights/gemma-4-31B-it-Q4_K_M.gguf weights/mmproj-F16.gguf gemma-4-31b-protokoll-f16.gguf; do
        [ -f "$dir/$file" ] && [ -s "$dir/$file" ] || return 1
        hash=$("${sha[@]}" < "$dir/$file") || return 1
        grep -Fxq "${hash%% *}  $file" "$checksums" || return 1
    done
}

build_gemma_converter() {
    info "Bereite Python 3.12 und Gemma-Konverter in Docker vor (System-Python bleibt unveraendert)..."
    local build_args=()
    if [ -f "$SCRIPT_DIR/.certs/custom-ca.crt" ]; then
        build_args+=(--secret "id=custom_ca,src=$SCRIPT_DIR/.certs/custom-ca.crt")
    fi
    if truthy "$PROTOKOLL_BUILD_NO_CACHE"; then build_args+=(--no-cache); fi
    if ! docker build "${build_args[@]}" -f "$SCRIPT_DIR/scripts/Dockerfile.gemma-converter" \
        -t "$GEMMA_CONVERTER_IMAGE" "$SCRIPT_DIR/scripts"; then
        error "Gemma-Konverter konnte nicht vorbereitet werden. Internetzugang und Docker-Speicher pruefen; danach setup build erneut ausfuehren."
        return 1
    fi
}

prepare_gemma_assets() {
    local model_dir="$SCRIPT_DIR/data/gemma4"
    mkdir -p "$model_dir" || return 1
    info "Lade Gemma Q4_K_M und konvertiere den HPI-Adapter mit Python 3.12..."
    # Host UID/GID keeps downloaded files writable without sudo on Linux/macOS.
    if ! docker run --rm --user "$(id -u):$(id -g)" \
        --mount "type=bind,source=$model_dir,target=/models" "$GEMMA_CONVERTER_IMAGE"; then
        error "Modellvorbereitung fehlgeschlagen. Vorhandene Downloads bleiben erhalten; setup build kann erneut ausgefuehrt werden."
        return 1
    fi
}

########################################
# Smart disk space check
########################################
check_disk_space() {
    info "Ueberpruefe verfuegbaren Speicherplatz..."

    # Calculate required space based on what's already downloaded
    local required_gb=3  # Base runtime buffer
    MISSING_ITEMS=()

    if ! image_exists "$BACKEND_CPU_IMAGE" && ! image_exists "$BACKEND_GPU_IMAGE"; then
        required_gb=$((required_gb + 9))
        MISSING_ITEMS+=("Backend-Image (~9GB)")
    fi

    if ! image_exists "$FRONTEND_IMAGE"; then
        required_gb=$((required_gb + 1))
        MISSING_ITEMS+=("Frontend-Image (~1GB)")
    fi

    if ! image_exists "$LLAMA_IMAGE"; then
        required_gb=$((required_gb + 2))
        MISSING_ITEMS+=("llama.cpp-Image (~2GB)")
    fi

    if [ "$GEMMA_VALID" != true ]; then
        if ! image_exists "$GEMMA_CONVERTER_IMAGE"; then
            required_gb=$((required_gb + 3))
            MISSING_ITEMS+=("Python-/Gemma-Konverter-Image (~3GB)")
        fi
        local model_disk_gb="${PROTOKOLL_MODEL_DISK_GB:-40}"
        if ! [[ "$model_disk_gb" =~ ^[1-9][0-9]*$ ]]; then
            error "PROTOKOLL_MODEL_DISK_GB muss eine positive ganze Zahl sein"
            return 1
        fi
        required_gb=$((required_gb + model_disk_gb))
        MISSING_ITEMS+=("Sprachmodell (Planungsreserve ${model_disk_gb}GB; modellabhaengig)")
    fi

    # Get available disk space
    local available_gb
    if [[ "$OSTYPE" == "darwin"* ]]; then
        available_gb=$(df -g . | tail -1 | awk '{print $4}')
    else
        available_gb=$(df -BG . | tail -1 | awk '{print $4}' | sed 's/G//')
    fi

    if [ ${#MISSING_ITEMS[@]} -eq 0 ]; then
        success "Alle Images bereits heruntergeladen"
        success "Verfuegbarer Speicherplatz: ${available_gb}GB (nur ~3GB benoetigt)"
        return 0
    fi

    echo "  Noch herunterzuladen:"
    for item in "${MISSING_ITEMS[@]}"; do
        echo "    - $item"
    done
    echo ""

    if [ "$available_gb" -lt "$required_gb" ]; then
        error "Nicht genuegend Speicherplatz!"
        echo ""
        echo "  Verfuegbar: ${available_gb}GB"
        echo "  Benoetigt:  ${required_gb}GB"
        echo ""
        echo "Bitte geben Sie Speicherplatz frei und versuchen Sie es erneut."
        return 1
    fi

    success "Speicherplatz OK (${available_gb}GB verfuegbar, ~${required_gb}GB benoetigt)"
    return 0
}

########################################
# Check RAM
########################################
check_ram() {
    info "Ueberpruefe verfuegbaren Arbeitsspeicher..."

    local total_ram_gb
    if [[ "$OSTYPE" == "darwin"* ]]; then
        total_ram_gb=$(( $(sysctl -n hw.memsize) / 1024 / 1024 / 1024 ))
    else
        total_ram_gb=$(free -g | awk '/^Mem:/{print $2}')
    fi

    if [ "$total_ram_gb" -lt 32 ]; then
        warn "Wenig Arbeitsspeicher erkannt (${total_ram_gb}GB). Fuer Gemma Q4_K_M: 32GB+, besser mehr Reserve"
        echo "  Die Anwendung koennte langsam laufen."
    else
        success "Arbeitsspeicher OK (${total_ram_gb}GB verfuegbar)"
    fi
    return 0
}

########################################
# Check if a port is in use
########################################
port_in_use() {
    local port=$1
    if [[ "$OSTYPE" == "darwin"* ]]; then
        lsof -i :"$port" -sTCP:LISTEN &> /dev/null
    else
        ss -tuln 2>/dev/null | grep -q ":${port} " || netstat -tuln 2>/dev/null | grep -q ":${port} "
    fi
}

########################################
# Get process using a port
########################################
get_port_process() {
    local port=$1
    if [[ "$OSTYPE" == "darwin"* ]]; then
        lsof -i :"$port" -sTCP:LISTEN 2>/dev/null | tail -1 | awk '{print $1 " (PID: " $2 ")"}'
    else
        # Try ss first, then netstat
        local pid
        pid=$(ss -tlnp 2>/dev/null | grep ":${port} " | sed -n 's/.*pid=\([0-9]*\).*/\1/p' | head -1)
        if [ -n "$pid" ]; then
            ps -p "$pid" -o comm= 2>/dev/null | head -1
            echo " (PID: $pid)"
        else
            echo "Unbekannter Prozess"
        fi
    fi
}

########################################
# Kill process using a port
########################################
kill_port_process() {
    local port=$1
    if [[ "$OSTYPE" == "darwin"* ]]; then
        local pid
        pid=$(lsof -i :"$port" -sTCP:LISTEN -t 2>/dev/null | head -1)
        if [ -n "$pid" ]; then
            kill -9 "$pid" 2>/dev/null
            return $?
        fi
    else
        local pid
        pid=$(ss -tlnp 2>/dev/null | grep ":${port} " | sed -n 's/.*pid=\([0-9]*\).*/\1/p' | head -1)
        if [ -n "$pid" ]; then
            kill -9 "$pid" 2>/dev/null
            return $?
        fi
    fi
    return 1
}

########################################
# Check for port conflicts
########################################
check_ports() {
    info "Ueberpruefe Port-Verfuegbarkeit..."

    local conflicts=()
    local conflict_ports=()

    # Check each port (but ignore if our own containers are using them)
    for port in $PORT_FRONTEND $PORT_BACKEND $PORT_LLM; do
        if port_in_use "$port"; then
            # Check if it's our own Docker container
            local is_our_container=false
            if docker compose ps 2>/dev/null | grep -q ":${port}->"; then
                is_our_container=true
            fi

            if [ "$is_our_container" = false ]; then
                local process_info
                process_info=$(get_port_process "$port")
                conflicts+=("Port $port: $process_info")
                conflict_ports+=("$port")
            fi
        fi
    done

    if [ ${#conflicts[@]} -eq 0 ]; then
        success "Alle Ports verfuegbar (${PORT_FRONTEND}, ${PORT_BACKEND}, ${PORT_LLM})"
        return 0
    fi

    warn "Port-Konflikte erkannt!"
    echo ""
    for conflict in "${conflicts[@]}"; do
        echo "  - $conflict"
    done
    echo ""

    read -p "Sollen die Ports automatisch freigegeben werden? (j/N): " -n 1 -r
    echo ""

    if [[ $REPLY =~ ^[Jj]$ ]]; then
        for port in "${conflict_ports[@]}"; do
            info "Gebe Port $port frei..."
            if kill_port_process "$port"; then
                success "Port $port freigegeben"
            else
                error "Konnte Port $port nicht freigeben"
                echo "  Bitte beenden Sie den Prozess manuell und versuchen Sie es erneut."
                return 1
            fi
        done
        sleep 1  # Give processes time to release ports
        return 0
    else
        echo ""
        echo "Bitte beenden Sie die konfliktierenden Prozesse manuell:"
        for port in "${conflict_ports[@]}"; do
            echo "  - Port $port: kill \$(lsof -t -i:$port)"
        done
        return 1
    fi
}

########################################
# Check for NVIDIA GPU
########################################
check_gpu() {
    USE_GPU=false

    if [[ "$OSTYPE" == "darwin"* ]]; then
        info "macOS erkannt - verwende CPU-Modus (NVIDIA nicht unterstuetzt auf Mac)"
        return 0
    fi

    info "Ueberpruefe NVIDIA GPU..."

    if command -v nvidia-smi &> /dev/null; then
        local nvidia_output
        nvidia_output=$(nvidia-smi 2>&1)
        if [ $? -eq 0 ]; then
            success "NVIDIA GPU erkannt!"
            echo ""
            echo "GPU-Modus bietet deutlich schnellere Transkription."
            read -p "Moechten Sie den GPU-Modus verwenden? (j/N): " -n 1 -r
            echo ""

            if [[ $REPLY =~ ^[Jj]$ ]]; then
                # Check for NVIDIA Container Toolkit via multiple methods
                local nvidia_docker_found=false
                if docker info 2>/dev/null | grep -qi "nvidia"; then
                    nvidia_docker_found=true
                elif [ -f /etc/nvidia-container-runtime/config.toml ]; then
                    nvidia_docker_found=true
                elif [ -f /etc/docker/daemon.json ] && grep -q "nvidia" /etc/docker/daemon.json 2>/dev/null; then
                    nvidia_docker_found=true
                elif command -v nvidia-container-cli &> /dev/null; then
                    nvidia_docker_found=true
                fi

                if [ "$nvidia_docker_found" = true ]; then
                    USE_GPU=true
                    success "GPU-Modus aktiviert"
                else
                    warn "NVIDIA Container Toolkit nicht erkannt"
                    echo ""
                    echo "  nvidia-smi funktioniert, aber Docker kann die GPU nicht nutzen."
                    echo "  Bitte installieren Sie das NVIDIA Container Toolkit:"
                    echo ""
                    echo "  Ubuntu/Debian:"
                    echo "    sudo apt-get install -y nvidia-container-toolkit"
                    echo "    sudo systemctl restart docker"
                    echo ""
                    echo "  Weitere Informationen:"
                    echo "  https://docs.nvidia.com/datacenter/cloud-native/container-toolkit/install-guide.html"
                    echo ""
                    echo "  Fahre mit CPU-Modus fort..."
                fi
            fi
        else
            warn "nvidia-smi gefunden, aber fehlgeschlagen:"
            echo "  $nvidia_output" | head -3
            echo ""
            echo "  Moegliche Ursachen:"
            echo "  - Treiber-/Kernel-Version Mismatch (Neustart erforderlich)"
            echo "  - NVIDIA-Treiber nicht korrekt installiert"
            echo ""
            info "Fahre mit CPU-Modus fort..."
        fi
    else
        info "Keine NVIDIA GPU erkannt, verwende CPU-Modus"
    fi
}

########################################
# Wait for services to be ready
########################################
wait_for_services() {
    echo ""
    info "Warte auf Dienste..."
    echo "Das System prueft und laedt Gemma Q4_K_M. Auf CPU/HDD kann dies lange dauern."
    echo ""

    local max_wait="${SETUP_WAIT_SECONDS:-14400}"
    case "$max_wait" in ''|*[!0-9]*) error "SETUP_WAIT_SECONDS muss eine nichtnegative Ganzzahl sein."; return 1;; esac
    local wait_started=$SECONDS
    local wait_count=0 next_progress=0

    while [ "$max_wait" -eq 0 ] || [ $wait_count -lt "$max_wait" ]; do
        if curl -fs --max-time 2 http://127.0.0.1:${PORT_BACKEND}/health > /dev/null 2>&1 &&
           curl -fs --max-time 2 http://127.0.0.1:${PORT_LLM}/health > /dev/null 2>&1 &&
           curl -fs --max-time 2 "http://${FRONTEND_HOST}:${PORT_FRONTEND}/" > /dev/null 2>&1 &&
           curl -fs --max-time 10 "http://${FRONTEND_HOST}:${PORT_FRONTEND}/api/llm/diagnostics" > /dev/null 2>&1; then
            break
        fi

        # Show progress every 15 seconds
        if [ "$wait_count" -ge "$next_progress" ]; then
            echo "  Laedt noch... (${wait_count}s vergangen)"
            next_progress=$((wait_count + 15))
        fi

        sleep 1
        wait_count=$((SECONDS - wait_started))
    done

    if [ "$max_wait" -ne 0 ] && [ $wait_count -ge "$max_wait" ]; then
        echo ""
        warn "Wartezeit erreicht; die Anwendung ist noch nicht bereit."
        echo "Container und Downloads laufen weiter; die Warteanzeige stoppt keine Dienste."
        echo "Fortschritt: docker compose logs -f --tail=5 llama backend"
        echo ""
        show_failure_diagnostics
        return 1
    fi

    echo ""
    success "Anwendung ist bereit!"
    show_success_message
    open_browser
    return 0
}

########################################
# Show failure diagnostics
########################################
show_failure_diagnostics() {
    echo -e "${YELLOW}========== Fehlerdiagnose ==========${NC}"
    echo ""
    echo "Container-Status:"
    docker compose ps 2>/dev/null
    echo ""
    echo "Letzte Log-Eintraege:"
    docker compose logs --tail=20 2>/dev/null
    echo ""
    echo -e "${YELLOW}========== Moegliche Ursachen ==========${NC}"
    echo ""
    echo "1. Nicht genuegend Arbeitsspeicher"
    echo "   -> Schliessen Sie andere Programme"
    echo "   -> Erhoehen Sie Docker-Speicher in Docker Desktop Einstellungen"
    echo ""
    echo "2. Netzwerkprobleme"
    echo "   -> Ueberpruefen Sie Ihre Internetverbindung"
    echo "   -> Versuchen Sie: docker compose pull"
    echo ""
    echo "3. Docker-Ressourcen"
    echo "   -> Docker Desktop -> Einstellungen -> Resources"
    echo "   -> Empfohlen: 32GB RAM oder mehr fuer Gemma Q4_K_M, Docker-Speicherlimit beachten"
    echo ""
    echo "Naechste Schritte:"
    echo "  1. ./setup.sh logs     # Detaillierte Logs anzeigen"
    echo "  2. ./setup.sh start    # Laufende Dienste erneut pruefen"
    echo ""
}

########################################
# Show success message
########################################
show_success_message() {
    echo ""
    echo -e "${CYAN}=============================================="
    echo "  Installation erfolgreich!"
    echo -e "==============================================${NC}"
    echo ""
    echo "Oeffnen Sie Ihren Browser:"
    echo -e "  ${GREEN}http://${FRONTEND_HOST}:${PORT_FRONTEND}${NC}"

    echo ""
    echo "Nuetzliche Befehle:"
    echo "  ./setup.sh stop      Anwendung stoppen"
    echo "  ./setup.sh remove    Container entfernen"
    echo "  ./setup.sh status    Status anzeigen"
    echo "  ./setup.sh logs      Logs anzeigen"
    echo ""
}

########################################
# Open browser
########################################
open_browser() {
    if [[ "$OSTYPE" == "darwin"* ]]; then
        open "http://${FRONTEND_HOST}:${PORT_FRONTEND}" 2>/dev/null || true
    elif command -v xdg-open &> /dev/null; then
        xdg-open "http://${FRONTEND_HOST}:${PORT_FRONTEND}" 2>/dev/null || true
    fi
}

########################################
# Build/recreate the application from this repository
########################################
do_build() {
    echo ""
    echo -e "${CYAN}=============================================="
    echo "  GremienPilot - Build"
    echo -e "==============================================${NC}"
    echo ""

    check_docker || return 1
    initialize_configuration || return 1
    set_local_application_images || return 1
    info "Pruefe Gemma-Dateien und Revision. Die Pruefung kann mehrere Minuten dauern."
    GEMMA_VALID=false
    if gemma_model_exists; then GEMMA_VALID=true; fi
    check_disk_space || return 1
    check_ram
    check_gpu

    local files=() expected_backend="$BACKEND_CPU_IMAGE" images active
    if [ "$USE_GPU" = true ]; then
        files=(-f docker-compose.yml -f docker-compose.gpu.yml)
        expected_backend="$BACKEND_GPU_IMAGE"
    fi
    images=$(docker compose "${files[@]}" config --images) || return 1
    if ! grep -Fxq "$expected_backend" <<<"$images" || ! grep -Fxq "$FRONTEND_IMAGE" <<<"$images"; then
        error "Die Compose-Images stimmen nicht mit den lokalen Build-Namen ueberein."
        return 1
    fi

    if [ "$GEMMA_VALID" != true ]; then
        active=$(docker compose "${files[@]}" ps -q llama) || return 1
        if [ -n "$active" ]; then
            error "Modellsatz fehlt oder ist ungueltig. Nach Ende laufender Jobs setup stop und danach setup build ausfuehren."
            return 1
        fi
        build_gemma_converter || return 1
        prepare_gemma_assets || return 1
        if ! gemma_model_exists; then error "Gemma-Pruefung nach Vorbereitung fehlgeschlagen."; return 1; fi
    fi

    mkdir -p uploads || return 1
    build_local_images || return 1
    # Recreating a container alone would keep the previous supervisor image.
    local updater_args=()
    if truthy "$PROTOKOLL_BUILD_NO_CACHE"; then updater_args+=(--no-cache); fi
    if ! docker compose "${files[@]}" build "${updater_args[@]}" updater; then
        error "Update-Dienst konnte nicht gebaut werden."
        return 1
    fi
    remove_existing_containers_for_rebuild || return 1
    check_ports || return 1
    confirm_model_cache_handling || return 1
    info "Starte Anwendung mit $expected_backend und $FRONTEND_IMAGE..."
    if ! docker compose "${files[@]}" up -d --force-recreate --pull missing; then
        error "Container konnten nicht gestartet werden."
        return 1
    fi

    wait_for_services
}

########################################
# Start existing containers without rebuilding
########################################
do_start() {
    echo ""
    echo -e "${CYAN}=============================================="
    echo "  GremienPilot - Start"
    echo -e "==============================================${NC}"
    echo ""

    check_docker || exit 1

    local containers
    if ! containers=$(docker compose ps -a -q); then
        error "Compose-Konfiguration konnte nicht gelesen werden. Bitte .env und Docker pruefen."
        return 1
    fi
    if [ -z "$containers" ]; then
        info "Erste Installation: Konfiguration anlegen, Images bauen und Modelle laden."
        do_build
        return $?
    fi

    info "Starte vorhandene Container ohne Neubau..."
    docker compose start
    if [ $? -ne 0 ]; then
        error "Container konnten nicht gestartet werden."
        exit 1
    fi

    wait_for_services
}

########################################
# Stop the application
########################################
do_stop() {
    echo ""
    info "Stoppe die Anwendung..."
    docker compose stop
    if [ $? -ne 0 ]; then
        error "Anwendung konnte nicht gestoppt werden."
        exit 1
    fi
    success "Anwendung gestoppt"
    echo ""
}

########################################
# Stop and remove containers
########################################
do_remove() {
    echo ""
    info "Stoppe und entferne die Container..."
    docker compose down --remove-orphans
    if [ $? -ne 0 ]; then
        error "Container konnten nicht entfernt werden."
        exit 1
    fi
    success "Container entfernt"
    echo ""
}

########################################
# Show status
########################################
do_status() {
    echo ""
    echo -e "${CYAN}=============================================="
    echo "  GremienPilot - Status"
    echo -e "==============================================${NC}"
    echo ""

    # Check if containers exist
    if ! docker compose ps -q 2>/dev/null | grep -q .; then
        echo "Die Anwendung ist nicht gestartet."
        echo ""
        echo "Erst bauen mit: ./setup.sh build"
        echo "Danach starten mit: ./setup.sh start"
        return
    fi

    echo "Container-Status:"
    docker compose ps
    echo ""

    # Check health
    if curl -fs --max-time 2 "http://127.0.0.1:${PORT_BACKEND}/health" > /dev/null 2>&1; then
        echo -e "${GREEN}Backend: Erreichbar${NC}"
    else
        echo -e "${RED}Backend: Nicht erreichbar${NC}"
    fi

    if curl -fs --max-time 2 "http://${FRONTEND_HOST}:${PORT_FRONTEND}" > /dev/null 2>&1; then
        echo -e "${GREEN}Frontend: Erreichbar${NC}"
    else
        echo -e "${RED}Frontend: Nicht erreichbar${NC}"
    fi

    if curl -fs --max-time 2 "http://127.0.0.1:${PORT_LLM}/health" > /dev/null 2>&1; then
        echo -e "${GREEN}llama.cpp: Erreichbar${NC}"
    else
        echo -e "${RED}llama.cpp: Nicht erreichbar${NC}"
    fi

    echo ""
    echo "URL: http://${FRONTEND_HOST}:${PORT_FRONTEND}"
    echo ""
}

########################################
# Restart the application
########################################
do_restart() {
    echo ""
    info "Starte die Anwendung neu..."
    if ! docker compose restart; then error "Neustart fehlgeschlagen."; return 1; fi
    wait_for_services
}

########################################
# Show logs
########################################
do_logs() {
    echo ""
    info "Zeige Live-Logs (Strg+C zum Beenden)..."
    echo ""
    docker compose logs -f
}

########################################
# Cleanup everything
########################################
do_cleanup() {
    echo ""
    warn "ACHTUNG: Dies loescht die Sitzungsdatenbank unwiderruflich!"
    echo ""
    echo "Folgendes wird entfernt:"
    echo "  - Container und Volumes des Projekts, inklusive Modell-Caches"
    echo "  - backend_state: Datenbank mit Sitzungen, Jobs und Sprecherprofilen!"
    echo "Vorher sichern. uploads/ und data/ bleiben auf dem Host erhalten."
    echo ""
    read -p "Sind Sie sicher? (j/N): " -n 1 -r
    echo ""

    if [[ ! $REPLY =~ ^[Jj]$ ]]; then
        echo "Abgebrochen."
        exit 0
    fi

    info "Raeume auf..."
    if ! docker compose down -v --remove-orphans; then
        error "Aufraeumen fehlgeschlagen."
        return 1
    fi
    success "Aufraeumen abgeschlossen"
    echo ""

    read -p "Moechten Sie die Anwendung jetzt neu installieren? (J/n): " -n 1 -r
    echo ""

    if [[ ! $REPLY =~ ^[Nn]$ ]]; then
        do_build
    fi
}

########################################
# Main entry point
########################################
main() {
    local command="${1:-start}"

    case "$command" in
        build)
            do_build
            ;;
        start|"")
            do_start
            ;;
        stop)
            do_stop
            ;;
        remove)
            do_remove
            ;;
        status)
            do_status
            ;;
        restart)
            do_restart
            ;;
        logs)
            do_logs
            ;;
        cleanup)
            do_cleanup
            ;;
        help|--help|-h)
            show_help
            ;;
        *)
            error "Unbekannter Befehl: $command"
            show_help
            exit 1
            ;;
    esac
}

# Run main function
main "$@"
