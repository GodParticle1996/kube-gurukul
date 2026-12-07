#!/usr/bin/env bash
set -euo pipefail
# Quota mein extra Pod ki jagah nahi. Pehle ek purana Pod hatao (maxUnavailable 1), extra mat banao (maxSurge 0).
kubectl -n lab40 patch deploy ledger --type=merge -p '{"spec":{"strategy":{"rollingUpdate":{"maxSurge":0,"maxUnavailable":1}}}}'
kubectl -n lab40 rollout status deploy/ledger --timeout=180s
