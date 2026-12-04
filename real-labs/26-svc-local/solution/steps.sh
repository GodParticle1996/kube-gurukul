#!/usr/bin/env bash
set -euo pipefail
k() { kubectl -n lab26 "$@"; }
k patch svc ledger --type=merge -p '{"spec":{"internalTrafficPolicy":"Cluster"}}'
k rollout status deploy/ledger --timeout=120s
