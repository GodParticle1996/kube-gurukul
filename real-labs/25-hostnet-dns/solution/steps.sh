#!/usr/bin/env bash
set -euo pipefail
k() { kubectl -n lab25 "$@"; }
k patch deploy notify --type=merge -p '{"spec":{"template":{"spec":{"hostNetwork":true,"dnsPolicy":"ClusterFirstWithHostNet"}}}}'
k rollout status deploy/notify --timeout=120s
