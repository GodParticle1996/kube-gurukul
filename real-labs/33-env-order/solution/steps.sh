#!/usr/bin/env bash
set -euo pipefail
k() { kubectl -n lab33 "$@"; }
k patch deploy notify --type=json -p='[{"op":"move","from":"/spec/template/spec/containers/0/env/1","path":"/spec/template/spec/containers/0/env/0"}]'
k rollout status deploy/notify --timeout=120s
