#!/usr/bin/env bash
# Lab 61 setup: banks ki files + raat ki settle Job (backoffLimit 2). Job fail hone tak ruko.
set -e
cd "$(dirname "$0")"
kubectl apply -f setup.yaml
kubectl apply -f settle.yaml
echo "• settle Job chal rahi hai (10 shards, 3 ek saath)... fail hone tak ruk rahe hain (~1 minute)"
kubectl -n lab61 wait --for=condition=Failed job/settle --timeout=240s >/dev/null
echo
echo "✅ Lab 61 ready. Subah ka haal dekho:"
echo "   kubectl -n lab61 get jobs"
