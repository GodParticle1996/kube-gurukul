#!/usr/bin/env bash
set -euo pipefail
k() { kubectl -n lab27 "$@"; }
k patch deploy pay-api-canary --type=strategic -p '{"spec":{"template":{"spec":{"containers":[{"name":"pay-api","readinessProbe":{"httpGet":{"path":"/internal/ready","port":8080}}}]}}}}'
# A cold canary is expected to stay NotReady. verify.sh waits for its actual state.
