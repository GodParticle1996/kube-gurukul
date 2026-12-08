#!/usr/bin/env bash
# Lab 44 setup: ledger v1 chalao (WAL mein kuch entries), phir CI ki tarah v2 release bhejo.
set -e
cd "$(dirname "$0")"
kubectl apply -f setup.yaml
kubectl -n lab44 rollout status deploy/ledger --timeout=120s
sleep 8
kubectl apply -f ledger.yaml
echo
echo "✅ Lab 44 ready. CI ne v2 release bheji. Ab: kubectl -n lab44 rollout status deploy/ledger"
