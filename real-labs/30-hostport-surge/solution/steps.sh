#!/usr/bin/env bash
set -euo pipefail
k() { kubectl -n lab30 "$@"; }
k patch deploy notify --type=merge -p '{"spec":{"replicas":2,"strategy":{"type":"RollingUpdate","rollingUpdate":{"maxSurge":0,"maxUnavailable":1}}}}'
k rollout status deploy/notify --timeout=120s
