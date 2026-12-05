#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
k() { kubectl -n lab31 "$@"; }
kubectl apply -f setup.yaml
k rollout status sts/ledger --timeout=120s
k wait --for=condition=Ready pod/ledger-0 pod/ledger-1 --timeout=120s
k set env sts/ledger FORMAT=v2
deadline=$((SECONDS+90))
until [[ "$(k exec ledger-1 -- printenv FORMAT 2>/dev/null)" == v2 ]]; do
  (( SECONDS < deadline )) || { echo 'ledger-1 ka status dekho.'; exit 1; }; sleep 1
done
k wait --for=condition=Ready pod/ledger-1 --timeout=90s
