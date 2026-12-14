# Entwicklung

## Projektstruktur

```text
GremienPilot/
├── app/
│   ├── frontend/          React + TypeScript + Vite
│   └── backend/           FastAPI, WhisperX, PyAnnote, Export, Persistenz
├── scripts/               Hilfs- und Research-Skripte
├── k8s/                   Kubernetes-Manifeste
├── docker-compose.yml     lokale Compose-Umgebung
├── docker-compose.gpu.yml GPU-Override
├── setup.ps1              Windows-Setup
└── setup.sh               macOS/Linux-Setup
```

## Backend lokal

```bash
cd app/backend
uv sync
HF_TOKEN=hf_... uv run uvicorn main:app --port 8010
```

Das Backend läuft dann unter `http://localhost:8010`.

## Frontend lokal

```bash
cd app/frontend
npm install
npm run dev
```

Das Frontend läuft dann unter `http://localhost:5173`.

## Tests

Backend:

```bash
cd app/backend
uv run --extra test pytest
```

Frontend:

```bash
cd app/frontend
npm test
npm run typecheck
npm run lint
```

Ein isolierter LLM-Vergleich mit vorhandenem Transkript ist über
[`scripts/verify_llm_snapshot.py`](../scripts/verify_llm_snapshot.py) möglich:
Die Quelldatenbank wird nur gelesen, Ergebnisse und Cache liegen separat.

Die [Buildanleitung](image-builds.md) beschreibt den gebundenen Testumfang der CI,
die Paketlisten der Backend-Images und die Prüfung auf Versionsabweichungen.

## Lokale Docker-Images bauen

Der empfohlene Weg für lokale Repo-Änderungen ist:

```bash
./setup.sh build
```

Windows:

```powershell
.\setup.ps1 build
```

Die folgenden Docker-Befehle sind nur für manuelle Spezialfälle gedacht.

Bei Zertifikatsfehlern hinter Norton oder einem Firmenproxy siehe
[Docker-Zertifikate](docker-zertifikate.md).

Beim ersten Start können die Modelldownloads deutlich länger als zehn Minuten
dauern. Das Windows-Setup zeigt den Fortschritt und wartet bis zu einer Stunde.
Die Downloads laufen auch nach Ablauf der Warteanzeige weiter. Mit
`docker compose logs -f --tail=5 llama backend` lässt sich der Fortschritt
verfolgen; `.\setup.ps1 start` prüft die vorhandenen Dienste erneut.

CPU:

```bash
docker build --build-arg PRECACHE_MODELS=0 -t ki-protokollierung-backend:local ./app/backend
docker build -t ki-protokollierung-frontend:local ./app/frontend
```

GPU:

```bash
docker build -f app/backend/Dockerfile.gpu --build-arg PRECACHE_MODELS=0 -t ki-protokollierung-backend:gpu-local ./app/backend
```

Wenn Modelle im Image vorinstalliert werden sollen, `PRECACHE_MODELS=1` setzen
und `HF_TOKEN` als BuildKit-Secret bereitstellen.

Für NVIDIA-Blackwell-GPUs (z. B. RTX 50xx, B100/B200) `Dockerfile.gpu-blackwell`
verwenden, da `Dockerfile.gpu` PyTorch-Wheels ohne Blackwell-Kernel (CUDA 12.6)
installiert:

```bash
docker build -f app/backend/Dockerfile.gpu-blackwell --build-arg PRECACHE_MODELS=0 -t ki-protokollierung-backend:gpu-blackwell-local ./app/backend
```

## Schnittstellen und Bereitstellung

- [HTTP-API des Backends](api.md)
- [Hilfs- und Research-Skripte](../scripts/README.md)
- [Deployment auf Kubernetes](../k8s/README.md)
