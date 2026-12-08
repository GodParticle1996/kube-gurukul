#!/usr/bin/env bash
# Solution: liveness sirf "process zinda hai?" poochhe (/livez). Readiness /health par hi rahe.
set -e
cd "$(dirname "$0")/.."
kubectl -n lab45 patch deploy pay-api --type=json \
  -p='[{"op":"replace","path":"/spec/template/spec/containers/0/livenessProbe/httpGet/path","value":"/livez"}]'
kubectl -n lab45 rollout status deploy/pay-api --timeout=240s
