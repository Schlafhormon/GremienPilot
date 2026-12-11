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
# ./setup.sh cleanup   # Alle Daten loeschen und neu starten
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

# Docker images. Defaults keep the established deployment path; set
# PROTOKOLL_IMAGE_TAG=v1.2.3 to pin application images to a release tag.
IMAGE_BASE="ghcr.io/aihpi/pilotproject-protokollierungsassistenz"
PROTOKOLL_IMAGE_TAG="${PROTOKOLL_IMAGE_TAG:-}"
PROTOKOLL_PULL_POLICY="${PROTOKOLL_PULL_POLICY:-missing}" # missing|always|never
USER_FRONTEND_IMAGE="${FRONTEND_IMAGE:-}"
USER_BACKEND_IMAGE="${BACKEND_IMAGE:-}"
USER_BACKEND_GPU_IMAGE="${BACKEND_GPU_IMAGE:-}"
PROTOKOLL_BUILD_LOCAL="${PROTOKOLL_BUILD_LOCAL:-auto}" # auto|true|false
PROTOKOLL_PRECACHE_MODELS="${PROTOKOLL_PRECACHE_MODELS:-0}"
PROTOKOLL_BUILD_NO_CACHE="${PROTOKOLL_BUILD_NO_CACHE:-false}"

if [ -n "$PROTOKOLL_IMAGE_TAG" ]; then
    FRONTEND_IMAGE="${FRONTEND_IMAGE:-${IMAGE_BASE}/frontend:${PROTOKOLL_IMAGE_TAG}}"
    BACKEND_CPU_IMAGE="${BACKEND_IMAGE:-${IMAGE_BASE}/backend:${PROTOKOLL_IMAGE_TAG}}"
    BACKEND_GPU_IMAGE="${BACKEND_GPU_IMAGE:-${IMAGE_BASE}/backend:${PROTOKOLL_IMAGE_TAG}-gpu}"
else
    FRONTEND_IMAGE="${FRONTEND_IMAGE:-${IMAGE_BASE}/frontend:latest}"
    BACKEND_CPU_IMAGE="${BACKEND_IMAGE:-${IMAGE_BASE}/backend:cpu-latest}"
    BACKEND_GPU_IMAGE="${BACKEND_GPU_IMAGE:-${IMAGE_BASE}/backend:gpu-latest}"
fi

BACKEND_IMAGE="$BACKEND_CPU_IMAGE"
LLAMA_IMAGE="${LLAMA_IMAGE:-ghcr.io/ggml-org/llama.cpp:server-${LLAMA_IMAGE_TAG:-b11429}}"
LLAMA_MODEL="${LLM_MODEL:-gemma-4-31b}"
GEMMA_CONVERTER_IMAGE="gremienpilot-gemma-converter:python3.12-b11429"

# Compose must still honor LLAMA_IMAGE from .env. A shell override remains
# exported naturally; only an explicitly selected tag needs a new export.
if [ -n "${LLAMA_IMAGE_TAG:-}" ]; then export LLAMA_IMAGE; fi
export FRONTEND_IMAGE BACKEND_IMAGE BACKEND_GPU_IMAGE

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

configured_port() {
    local name="$1" fallback="$2" value="${!1}" line
    if [ -z "$value" ] && [ -f "$SCRIPT_DIR/.env" ]; then
        value=$(awk -v key="$name" '$0 ~ "^[[:space:]]*" key "[[:space:]]*=" {
            sub(/^[^=]*=/, ""); sub(/#.*/, ""); gsub(/[[:space:]\r\047\042]/, ""); found=$0
        } END { print found }' "$SCRIPT_DIR/.env")
    fi
    if [ -z "$value" ]; then printf '%s\n' "$fallback"; return; fi
    case "$value" in *[!0-9]*) echo "Ungueltiger Port: $name" >&2; return 1;; esac
    if [ "$value" -lt 1 ] || [ "$value" -gt 65535 ]; then
        echo "Ungueltiger Port: $name" >&2; return 1
    fi
    printf '%s\n' "$value"
}
PORT_FRONTEND=$(configured_port FRONTEND_PORT 3000) || exit 1
PORT_BACKEND=$(configured_port BACKEND_PORT 8010) || exit 1
PORT_LLM=$(configured_port LLAMA_PORT 8080) || exit 1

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

falsy() {
    local value
    value=$(printf '%s' "$1" | tr '[:upper:]' '[:lower:]')
    case "$value" in
        0|false|no|nein|off) return 0 ;;
        *) return 1 ;;
    esac
}

BUILD_LOCAL_IMAGES=false
HAS_LOCAL_DOCKERFILES=false
if [ -f "app/backend/Dockerfile" ] && [ -f "app/frontend/Dockerfile" ]; then
    HAS_LOCAL_DOCKERFILES=true
fi

EXPLICIT_APPLICATION_IMAGE=false
if [ -n "$USER_FRONTEND_IMAGE" ] || [ -n "$USER_BACKEND_IMAGE" ] || [ -n "$USER_BACKEND_GPU_IMAGE" ] || [ -n "$PROTOKOLL_IMAGE_TAG" ]; then
    EXPLICIT_APPLICATION_IMAGE=true
fi

if truthy "$PROTOKOLL_BUILD_LOCAL"; then
    BUILD_LOCAL_IMAGES=true
elif ! falsy "$PROTOKOLL_BUILD_LOCAL" && [ "$(printf '%s' "$PROTOKOLL_BUILD_LOCAL" | tr '[:upper:]' '[:lower:]')" = "auto" ]; then
    if [ "$HAS_LOCAL_DOCKERFILES" = true ] && [ "$EXPLICIT_APPLICATION_IMAGE" = false ]; then
        BUILD_LOCAL_IMAGES=true
    fi
fi

if [ "$BUILD_LOCAL_IMAGES" = true ]; then
    FRONTEND_IMAGE="gremienpilot-frontend:gemma4-lora"
    BACKEND_CPU_IMAGE="gremienpilot-backend:gemma4-lora"
    BACKEND_GPU_IMAGE="gremienpilot-backend:gpu-gemma4-lora"
    BACKEND_IMAGE="$BACKEND_CPU_IMAGE"
    export FRONTEND_IMAGE BACKEND_IMAGE BACKEND_GPU_IMAGE
fi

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
    echo "  cleanup     Alle Daten loeschen und neu starten"
    echo "  help        Diese Hilfe anzeigen"
    echo ""
    echo "Optionale Umgebungsvariablen:"
    echo "  PROTOKOLL_IMAGE_TAG=v1.2.3       Stabile App-Images verwenden"
    echo "  PROTOKOLL_BUILD_LOCAL=auto       Lokale Repo-Images bauen: auto, true, false"
    echo "  PROTOKOLL_BUILD_NO_CACHE=true    Lokalen Docker-Build ohne Cache ausfuehren"
    echo "  PROTOKOLL_PRECACHE_MODELS=0      Modelle beim lokalen Build vorladen: 0 oder 1"
    echo "  PROTOKOLL_PULL_POLICY=missing    Pull-Verhalten: missing, always, never"
    echo "  FRONTEND_IMAGE/BACKEND_IMAGE/... Vollstaendige Image-Referenzen setzen"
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
    BUILD_LOCAL_IMAGES=true
    PROTOKOLL_PULL_POLICY="missing"
    FRONTEND_IMAGE="gremienpilot-frontend:gemma4-lora"
    BACKEND_CPU_IMAGE="gremienpilot-backend:gemma4-lora"
    BACKEND_GPU_IMAGE="gremienpilot-backend:gpu-gemma4-lora"
    BACKEND_IMAGE="$BACKEND_CPU_IMAGE"
    export FRONTEND_IMAGE BACKEND_IMAGE BACKEND_GPU_IMAGE
}

project_volume_name() {
    printf '%s_%s' "$(basename "$SCRIPT_DIR")" "$1"
}

volume_exists() {
    docker volume inspect "$1" >/dev/null 2>&1
}

remove_existing_containers_for_rebuild() {
    local containers
    containers=$(docker compose ps -a -q 2>/dev/null)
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
    local volume_names=(
        "$(project_volume_name backend_hf_cache)"
        "$(project_volume_name backend_torch_cache)"
    )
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

    local build_args=()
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
    docker build "${build_args[@]}" --build-arg "PRECACHE_MODELS=$PROTOKOLL_PRECACHE_MODELS" -f "$backend_dockerfile" -t "$backend_tag" "./app/backend"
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
    [ -s "$SCRIPT_DIR/data/gemma4/checksums.sha256" ]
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

    if ! gemma_model_exists; then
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
# Pull images according to policy
########################################
pull_images() {
    case "$PROTOKOLL_PULL_POLICY" in
        always)
            info "Pruefe auf Aktualisierungen (Pull-Policy: always)..."
            ;;
        missing)
            if [ ${#MISSING_ITEMS[@]} -eq 0 ]; then
                info "Lokale Images vorhanden; ueberspringe Pull (PROTOKOLL_PULL_POLICY=missing)."
                return 0
            fi
            info "Lade fehlende Images (Pull-Policy: missing)..."
            ;;
        never)
            info "Ueberspringe Image-Pull (PROTOKOLL_PULL_POLICY=never)."
            return 0
            ;;
        *)
            warn "Unbekannte PROTOKOLL_PULL_POLICY '$PROTOKOLL_PULL_POLICY'; verwende 'missing'."
            if [ ${#MISSING_ITEMS[@]} -eq 0 ]; then
                return 0
            fi
            ;;
    esac

    if [ "$USE_GPU" = true ]; then
        docker compose -f docker-compose.yml -f docker-compose.gpu.yml pull 2>/dev/null || warn "Konnte Images nicht aktualisieren - verwende lokale Images"
    else
        docker compose pull 2>/dev/null || warn "Konnte Images nicht aktualisieren - verwende lokale Images"
    fi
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
            if docker compose ps 2>/dev/null | grep -q "0.0.0.0:${port}->"; then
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
# Check for existing installation
########################################
check_existing_installation() {
    # Check if docker compose containers exist
    local containers
    containers=$(docker compose ps -q 2>/dev/null)

    if [ -z "$containers" ]; then
        return 0  # No existing installation
    fi

    # Check container states
    local running_count
    local unhealthy_count
    local exited_count

    running_count=$(docker compose ps --status running -q 2>/dev/null | wc -l | tr -d ' ')
    unhealthy_count=$(docker compose ps 2>/dev/null | grep -c "unhealthy" || echo "0")
    exited_count=$(docker compose ps --status exited -q 2>/dev/null | wc -l | tr -d ' ')

    # All healthy and running
    if [ "$running_count" -ge 3 ] && [ "$unhealthy_count" -eq 0 ]; then
        echo ""
        echo -e "${GREEN}Die Anwendung laeuft bereits!${NC}"
        echo ""
        echo "  Frontend: http://localhost:${PORT_FRONTEND}"
        echo ""
        echo "Optionen:"
        echo "  1. Browser oeffnen"
        echo "  2. Anwendung neu starten"
        echo "  3. Anwendung stoppen"
        echo "  4. Status anzeigen"
        echo "  5. Nichts tun (beenden)"
        echo ""
        read -p "Ihre Wahl (1/2/3/4/5): " -n 1 -r
        echo ""

        case $REPLY in
            1)
                open_browser
                exit 0
                ;;
            2)
                do_restart
                exit $?
                ;;
            3)
                do_stop
                exit $?
                ;;
            4)
                do_status
                exit 0
                ;;
            5|*)
                exit 0
                ;;
        esac
    fi

    # Some containers exist but not all healthy - partial/failed installation
    if [ "$exited_count" -gt 0 ] || [ "$unhealthy_count" -gt 0 ] || [ "$running_count" -lt 3 ]; then
        echo ""
        warn "Es wurde eine unvollstaendige Installation gefunden!"
        echo ""
        echo "Container-Status:"
        docker compose ps 2>/dev/null | head -10
        echo ""
        echo "Optionen:"
        echo "  1. Aufraeumen und neu starten (empfohlen)"
        echo "  2. Versuchen, bestehende Container zu reparieren"
        echo "  3. Abbrechen"
        echo ""
        read -p "Ihre Wahl (1/2/3): " -n 1 -r
        echo ""

        case $REPLY in
            1)
                info "Raeume bestehende Container auf..."
                docker compose down --remove-orphans 2>/dev/null
                success "Aufgeraeumt. Starte neu..."
                return 0  # Continue with fresh setup
                ;;
            2)
                info "Versuche Container zu reparieren..."
                docker compose up -d 2>/dev/null
                wait_for_services
                exit $?
                ;;
            3|*)
                exit 0
                ;;
        esac
    fi

    return 0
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
        if curl -fs --max-time 2 http://localhost:${PORT_BACKEND}/health > /dev/null 2>&1 &&
           curl -fs --max-time 2 http://127.0.0.1:${PORT_LLM}/health > /dev/null 2>&1; then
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
    echo "  2. ./setup.sh cleanup  # Alles loeschen und neu starten"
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
    echo -e "  ${GREEN}http://localhost:${PORT_FRONTEND}${NC}"

    # Show network URL for access from other machines
    local ip_addr
    if [[ "$OSTYPE" == "darwin"* ]]; then
        ip_addr=$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null)
    else
        ip_addr=$(hostname -I 2>/dev/null | awk '{print $1}')
    fi
    if [ -n "$ip_addr" ]; then
        echo ""
        echo "Zugriff von anderen Geraeten im Netzwerk:"
        echo -e "  ${GREEN}http://${ip_addr}:${PORT_FRONTEND}${NC}"
    fi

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
        open "http://localhost:${PORT_FRONTEND}" 2>/dev/null || true
    elif command -v xdg-open &> /dev/null; then
        xdg-open "http://localhost:${PORT_FRONTEND}" 2>/dev/null || true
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

    set_local_application_images
    PROTOKOLL_PRECACHE_MODELS="${PROTOKOLL_PRECACHE_MODELS:-0}"

    # Pre-flight checks
    check_docker || exit 1
    initialize_configuration || exit 1
    check_disk_space || exit 1
    # Resolve converter dependencies before stopping an existing installation.
    if ! gemma_model_exists; then
        build_gemma_converter || return 1
    fi
    remove_existing_containers_for_rebuild || exit 1
    check_ram
    check_ports || exit 1
    check_gpu
    info "Gemma Q4_K_M: CPU 0 / GPU 12 Layer (ohne Override); lange CPU-Zeitlimits aktiv. Bestehende .env-Werte bleiben erhalten."
    confirm_model_cache_handling || exit 1

    # Create uploads directory
    mkdir -p uploads

    if ! gemma_model_exists; then
        prepare_gemma_assets || return 1
    fi

    # Start the application
    echo ""
    info "Baue und starte die Anwendung..."

    if [ ${#MISSING_ITEMS[@]} -gt 0 ]; then
        echo "Downloads koennen einige Minuten dauern."
    fi
    echo ""

    if [ "$BUILD_LOCAL_IMAGES" = true ]; then
        build_local_images || exit 1
        info "Pruefe Runtime-Image fuer llama.cpp..."
        docker compose pull llama 2>/dev/null || warn "Konnte llama.cpp-Image nicht aktualisieren. Docker versucht es beim Start erneut."
    else
        pull_images
    fi
    echo ""

    if [ "$USE_GPU" = true ]; then
        info "Starte im GPU-Modus..."
        docker compose -f docker-compose.yml -f docker-compose.gpu.yml up -d --force-recreate
    else
        info "Starte im CPU-Modus..."
        docker compose up -d --force-recreate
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
    if curl -s "http://localhost:${PORT_BACKEND}/health" > /dev/null 2>&1; then
        echo -e "${GREEN}Backend: Erreichbar${NC}"
    else
        echo -e "${RED}Backend: Nicht erreichbar${NC}"
    fi

    if curl -s "http://localhost:${PORT_FRONTEND}" > /dev/null 2>&1; then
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
    echo "URL: http://localhost:${PORT_FRONTEND}"
    echo ""
}

########################################
# Restart the application
########################################
do_restart() {
    echo ""
    info "Starte die Anwendung neu..."
    docker compose restart
    success "Anwendung neu gestartet"
    echo ""

    # Brief wait and check
    sleep 3
    do_status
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
    warn "ACHTUNG: Dies loescht alle Anwendungsdaten!"
    echo ""
    echo "Folgendes wird entfernt:"
    echo "  - Alle Docker-Container"
    echo "  - Alle Volumes (inkl. heruntergeladener Modelle)"
    echo "  - Hochgeladene Dateien bleiben erhalten (uploads/)"
    echo ""
    read -p "Sind Sie sicher? (j/N): " -n 1 -r
    echo ""

    if [[ ! $REPLY =~ ^[Jj]$ ]]; then
        echo "Abgebrochen."
        exit 0
    fi

    info "Raeume auf..."
    docker compose down -v --remove-orphans 2>/dev/null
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
