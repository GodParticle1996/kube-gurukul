#!/usr/bin/env bash
set -euo pipefail
k() { kubectl -n lab29 "$@"; }
k patch deploy ledger --type=merge -p '{"spec":{"template":{"spec":{"nodeName":null,"nodeSelector":{"disktype":"ssd"}}}}}'
k rollout status deploy/ledger --timeout=120s
