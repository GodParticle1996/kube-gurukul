#!/usr/bin/env bash
set -euo pipefail
k() { kubectl -n lab34 "$@"; }
k set env deploy/pay-api RELOAD_MODE=poll-path
k rollout status deploy/pay-api --timeout=120s
