#!/usr/bin/env bash
set -euo pipefail
k() { kubectl -n lab35 "$@"; }
k patch deploy pay-api --type=json -p='[{"op":"remove","path":"/spec/template/spec/containers/0/lifecycle/preStop"}]'
k rollout status deploy/pay-api --timeout=120s
