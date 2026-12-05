#!/usr/bin/env bash
set -euo pipefail
k() { kubectl -n lab32 "$@"; }
k set resources deploy/notify -c check-config --requests=memory=16Mi
k rollout status deploy/notify --timeout=120s
