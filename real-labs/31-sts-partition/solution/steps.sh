#!/usr/bin/env bash
set -euo pipefail
k() { kubectl -n lab31 "$@"; }
k patch sts ledger --type=merge -p '{"spec":{"replicas":2,"updateStrategy":{"type":"RollingUpdate","rollingUpdate":{"partition":0}}}}'
k rollout status sts/ledger --timeout=120s
