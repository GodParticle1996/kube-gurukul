#!/usr/bin/env bash
set -euo pipefail
kubectl -n lab22 patch secret auth --type=merge -p='{"stringData":{"token":"test-key"}}'
# Kubelet ko nayi Secret file mount tak laane ka waqt do.
deadline=$((SECONDS + 180))
until kubectl -n lab22 exec deploy/notify -- python /app/receipt.py --once; do
  (( SECONDS < deadline )) || exit 1
  sleep 2
done
