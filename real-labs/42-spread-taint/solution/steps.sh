#!/usr/bin/env bash
set -euo pipefail
# Ginti mein sirf woh nodes lo jahan Pod ja sakta hai (taint wala control-plane bahar).
kubectl -n lab42 patch deploy fraud-check --type=json \
  -p='[{"op":"add","path":"/spec/template/spec/topologySpreadConstraints/0/nodeTaintsPolicy","value":"Honor"}]'
kubectl -n lab42 rollout status deploy/fraud-check --timeout=120s
