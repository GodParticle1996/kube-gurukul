#!/usr/bin/env bash
# Lab 54 setup: receipt-api v3 (logs ek file mein, container ki apni disk par). Disk ki had 100Mi.
# Setup pehle Evicted Pod tak rukta hai (~1-2 minute).
set -e
cd "$(dirname "$0")"
kubectl apply -f setup.yaml
kubectl apply -f receipt-api.yaml
kubectl -n lab54 rollout status deploy/receipt-api --timeout=180s
echo
echo "⏳ receipt-api prod mein aaya. Thodi der dekho kya hota hai (1-2 minute)..."
for i in $(seq 1 40); do
  if kubectl -n lab54 get pods -l app=receipt-api -o jsonpath='{range .items[*]}{.status.reason}{"\n"}{end}' 2>/dev/null | grep -q Evicted; then
    sleep 3
    echo
    kubectl -n lab54 get pods
    echo
    echo "🚨 Pods ki list lambi ho rahi hai. Node ki disk khaali hai, memory bhi theek."
    echo "✅ Lab 54 ready. Ab: kubectl -n lab54 get pods"
    exit 0
  fi
  sleep 5
done
echo "⚠️ 3 minute mein koi Pod Evicted nahi hua. kubectl -n lab54 get pods aur describe dekho."
exit 1
