#!/usr/bin/env bash
# Lab 46 setup: fraud-cache (StatefulSet, local disk) chalao. Phir platform team us node ko patch ke liye drain karti hai.
set -e
cd "$(dirname "$0")"
kubectl apply -f setup.yaml
kubectl -n lab46 rollout status sts/fraud-cache --timeout=180s
node=$(kubectl -n lab46 get pod fraud-cache-0 -o jsonpath='{.spec.nodeName}')
kubectl -n lab46 create configmap lab46-meta --from-literal=node="$node" --dry-run=client -o yaml | kubectl apply -f -
echo "Platform team: $node ko kernel patch ke liye drain kar rahi hai..."
kubectl drain "$node" --pod-selector=app=fraud-cache --ignore-daemonsets --delete-emptydir-data
echo
echo "✅ Lab 46 ready. $node patch mein hai (cordon). Ab: kubectl -n lab46 get pods -o wide"
echo "⚠️  Lab ke baad Cleanup zaroor chalao: woh $node ko wapas uncordon karta hai."
