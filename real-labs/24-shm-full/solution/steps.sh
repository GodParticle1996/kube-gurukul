#!/usr/bin/env bash
set -euo pipefail
k() { kubectl -n lab24 "$@"; }
k patch deploy ledger --type=strategic -p '{"spec":{"template":{"spec":{"volumes":[{"name":"shm","emptyDir":{"sizeLimit":"32Mi"}}]}}}}'
k rollout status deploy/ledger --timeout=120s
