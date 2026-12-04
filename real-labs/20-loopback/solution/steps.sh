#!/usr/bin/env bash
set -euo pipefail
kubectl -n lab20 patch deploy pay-api --type=json -p='[{"op":"replace","path":"/spec/template/spec/containers/0/args/4","value":"0.0.0.0"}]'
# Galat targetPort bhi aazmaya ho toh Service ka raasta wapas rakho.
kubectl -n lab20 patch svc pay-api --type=merge -p='{"spec":{"ports":[{"port":80,"targetPort":8080}]}}'
kubectl -n lab20 rollout status deploy/pay-api --timeout=120s
