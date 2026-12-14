# syntax=docker/dockerfile:1.7
# Backend Dockerfile for CPU-only deployment with optional pre-bundled ML models.
# For GPU support, use Dockerfile.gpu.
#
# Build with pre-cached models:
#   DOCKER_BUILDKIT=1 docker build --secret id=hf_token,env=HF_TOKEN -t backend:cpu .
# Build without pre-cached models (HF_TOKEN required at runtime for diarization):
#   DOCKER_BUILDKIT=1 docker build --build-arg PRECACHE_MODELS=0 -t backend:cpu .

FROM python:3.10-slim

WORKDIR /app

ARG PRECACHE_MODELS=1
RUN --mount=type=secret,id=hf_token,required=false \
    if [ "$PRECACHE_MODELS" = "1" ] && ! grep -q '[^[:space:]]' /run/secrets/hf_token 2>/dev/null; then \
      echo "Provide the hf_token build secret or set PRECACHE_MODELS=0." >&2; exit 1; \
    fi

# Install system dependencies (ffmpeg required by whisperx, curl for health checks).
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    curl \
    && rm -rf /var/lib/apt/lists/*

# Optional local CA for HTTPS inspection (provided by setup.ps1 via BuildKit).
RUN --mount=type=secret,id=custom_ca,required=false \
    if [ -s /run/secrets/custom_ca ]; then \
      cp /run/secrets/custom_ca /usr/local/share/ca-certificates/gremienpilot.crt && \
      update-ca-certificates; \
    fi
ENV SSL_CERT_FILE=/etc/ssl/certs/ca-certificates.crt \
    REQUESTS_CA_BUNDLE=/etc/ssl/certs/ca-certificates.crt \
    PIP_CERT=/etc/ssl/certs/ca-certificates.crt

# Runtime distributions come from one hash-checked target export. Keep the
# resolver outside the application environment and verify the installed set.
ENV UV_NO_CACHE=1 UV_SYSTEM_CERTS=true UV_PYTHON_DOWNLOADS=never
RUN python -m pip install --no-cache-dir uv==0.13.15
COPY pyproject.toml uv.lock requirements-cu128.txt image_dependencies.py ./
RUN python image_dependencies.py export cpu > /tmp/requirements.txt && \
    uv venv --python "$(command -v python)" /opt/backend && \
    uv pip sync --python /opt/backend/bin/python --require-hashes --strict /tmp/requirements.txt && \
    uv pip check --python /opt/backend/bin/python
ENV PATH="/opt/backend/bin:$PATH"
RUN python image_dependencies.py verify cpu > /app/image-inventory.txt

COPY *.py ./
COPY prompt_gemma.txt ./
RUN mkdir -p uploads data

# Public tokenizer only (~32 MB); no Hugging Face token or model weights needed.
COPY third_party ./third_party
RUN python llm_assets.py

# Set cache directories inside the container
ENV HF_HOME=/app/.cache/huggingface
ENV TORCH_HOME=/app/.cache/torch

# Download all ML models at build time when enabled. The HuggingFace token is
# provided via a BuildKit secret and is never persisted as an ARG, ENV or layer.
RUN --mount=type=secret,id=hf_token,required=false \
    if [ "${PRECACHE_MODELS}" = "1" ]; then \
      export HF_TOKEN="$(cat /run/secrets/hf_token)"; \
      python -c "from transcribe import load_models; load_models()"; \
    else \
      echo "Skipping model pre-cache; provide HF_TOKEN at runtime if diarization requires it."; \
    fi

# Set flag indicating models are pre-cached (runtime won't require HF_TOKEN)
ENV MODELS_PRECACHED=${PRECACHE_MODELS}

# Expose port
EXPOSE 8010

# Health check with reduced start_period since models are pre-loaded
HEALTHCHECK --interval=30s --timeout=10s --retries=3 --start-period=120s \
    CMD curl -f http://localhost:8010/health || exit 1

# Run the application
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8010"]
