#!/usr/bin/env bash
set -euo pipefail
k() { kubectl -n lab28 "$@"; }
k patch ds notify --type=merge -p '{"spec":{"template":{"spec":{"nodeSelector":null,"tolerations":null,"affinity":{"nodeAffinity":{"requiredDuringSchedulingIgnoredDuringExecution":{"nodeSelectorTerms":[{"matchExpressions":[{"key":"gurukul/zone","operator":"In","values":["zone-a","zone-b"]}]}]}}}}}}}'
k rollout status ds/notify --timeout=120s
