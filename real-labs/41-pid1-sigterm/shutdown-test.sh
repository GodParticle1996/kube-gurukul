#!/usr/bin/env bash
# Deploy jaisa shutdown: notify ka Pod delete karo, aur dekho woh kaise band hua.
set -euo pipefail
pod=$(kubectl -n lab41 get pod -l app=notify --field-selector=status.phase=Running -o jsonpath='{.items[0].metadata.name}')
kubectl -n lab41 logs -f "$pod" > shutdown.log 2>&1 &
logger=$!
sleep 1
start=$(date +%s)
kubectl -n lab41 delete pod "$pod"
echo "Band hone mein $(( $(date +%s) - start ))s lage."
sleep 1
kill "$logger" 2>/dev/null || true
echo "--- $pod ke aakhri logs:"
tail -3 shutdown.log
