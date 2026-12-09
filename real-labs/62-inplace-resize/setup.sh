#!/usr/bin/env bash
# Lab 62 setup: rate-cache (1 Pod, CPU limit 200m) + checkout (load). Phir sale ka load.
set -e
cd "$(dirname "$0")"
kubectl apply -f setup.yaml
kubectl apply -f rate-cache.yaml
echo "• rate-cache cache bana raha hai (~60 second)..."
kubectl -n lab62 rollout status deploy/rate-cache --timeout=240s
kubectl -n lab62 rollout status deploy/checkout --timeout=120s
# verify.sh ke liye: aaj ke rate-cache Pod ki pehchaan (UID) yaad rakho.
uid=$(kubectl -n lab62 get pods -l app=rate-cache -o jsonpath='{.items[0].metadata.uid}')
kubectl -n lab62 create configmap lab62-start --from-literal=uid="$uid" --dry-run=client -o yaml | kubectl apply -f - >/dev/null
sleep 25
echo
echo "✅ Lab 62 ready. Sale chal rahi hai. checkout ka haal dekho:"
echo "   kubectl -n lab62 logs deploy/checkout --tail=3"
