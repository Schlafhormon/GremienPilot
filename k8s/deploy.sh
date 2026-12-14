#!/bin/bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")"
case "${1:-internal}" in
    internal) profile=. ;;
    external) profile=external ;;
    sealed) profile=secrets ;;
    *) echo "Usage: $0 [internal|external|sealed]" >&2; exit 2 ;;
esac
if [[ $profile == secrets && -f secrets/secret.yaml ]]; then
    echo "Choose one Secret source. Remove secrets/secret.yaml before using sealed." >&2
    exit 1
fi

# Fail before the first write for an invalid profile or unconfigured external endpoint.
rendered=$(kubectl kustomize "$profile")
if [[ $profile == external ]] && grep -Eq 'provider.example.invalid|replace-with-model-id' <<<"$rendered"; then
    echo "Configure the external endpoint and model in external/kustomization.yaml." >&2
    exit 1
fi

kubectl apply -f base/namespace.yaml
if [[ -f secrets/secret.yaml ]]; then
    kubectl -n tops apply -f secrets/secret.yaml
fi
kubectl apply -k "$profile"

wait_for_rollout() {
    kubectl -n tops rollout status "$1" --timeout="${ROLLOUT_TIMEOUT:-4h}"
}
if [[ $profile != external ]]; then
    wait_for_rollout statefulset/llama
fi
wait_for_rollout deployment/tops-backend
wait_for_rollout deployment/tops-frontend

# An envFrom change does not restart an existing pod. Never test a stale provider.
expected=$(kubectl -n tops get configmap tops-backend-config -o 'jsonpath={.data.LLM_BASE_URL} {.data.LLM_MODEL} {.data.LLM_MODEL_REVISION}')
actual=$(kubectl -n tops exec deployment/tops-backend -- sh -c 'printf "%s %s %s" "$LLM_BASE_URL" "$LLM_MODEL" "$LLM_MODEL_REVISION"')
if [[ -z $expected || $expected != "$actual" ]]; then
    echo "Model configuration differs. Restart affected workloads after active jobs finish." >&2
    exit 1
fi
if [[ $profile != external ]]; then
    digest=$(kubectl -n tops exec statefulset/llama -- printenv LLM_MODEL_REVISION)
    if [[ ! $digest =~ ^[0-9a-f]{64}$ || ${expected##* } != "$digest" ]]; then
        echo "llama revision differs. Verify the GGUF and restart the StatefulSet." >&2
        exit 1
    fi
fi

# The nginx container must serve the UI and proxy health and the configured model check.
for path in / /health /api/llm/diagnostics; do
    kubectl -n tops exec deployment/tops-frontend -- wget -q -T 45 -O /dev/null "http://127.0.0.1$path"
done

echo "Deployment ready. Local access: kubectl port-forward -n tops svc/tops-frontend 3000:80"
