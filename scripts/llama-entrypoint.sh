#!/bin/sh
set -eu
# The pinned image resolves some shared libraries relative to /app.
# Keep model verification in a subshell so it cannot change the server's cwd.
cd /app
/app/llama-server --version
if [ ! -s /models/checksums.sha256 ]; then
    echo 'Gemma assets missing. Run: python scripts/prepare_gemma4.py --bootstrap' >&2
    exit 1
fi
echo '[Gemma] Pruefe Modelldateien (ca. 20 GB); auf einer Festplatte dauert dies mehrere Minuten.'
(
    cd /models
    if [ -n "${LLM_LOCAL_GEMMA_REVISION:-}" ]; then
        grep -Fxq "$LLM_LOCAL_GEMMA_REVISION  weights/gemma-4-31B-it-Q4_K_M.gguf" checksums.sha256
        grep -Eq '^[0-9a-f]{64}  weights/mmproj-F16\.gguf$' checksums.sha256
        grep -Eq '^[0-9a-f]{64}  gemma-4-31b-protokoll-f16\.gguf$' checksums.sha256
    fi
    sha256sum -c checksums.sha256
)
echo '[Gemma] Pruefung abgeschlossen. Lade Modell und LoRA-Adapter...'
exec /app/llama-server \
    --model /models/weights/gemma-4-31B-it-Q4_K_M.gguf \
    --mmproj /models/weights/mmproj-F16.gguf --no-mmproj-offload \
    --lora /models/gemma-4-31b-protokoll-f16.gguf --lora-init-without-apply \
    --alias gemma-4-31b --host 0.0.0.0 --port 8080 \
    --timeout "${LLAMA_HTTP_TIMEOUT_SECONDS:-14400}" \
    --ctx-size "${LLM_CONTEXT_TOKENS:-16384}" --parallel 1 \
    --gpu-layers "${LLM_GPU_LAYERS:-0}" --threads "${LLM_CPU_THREADS:--1}" \
    --batch-size 1120 --ubatch-size 1120 --flash-attn on \
    --cache-type-k q8_0 --cache-type-v q8_0 --cache-ram 0 \
    --image-max-tokens 1120 --jinja --reasoning-budget 0 \
    --repeat-penalty 1.0 --sleep-idle-seconds 30 --no-context-shift
