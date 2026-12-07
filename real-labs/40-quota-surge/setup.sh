#!/usr/bin/env bash
# Lab 40 setup: v1 chalao, phir CI ki tarah v2 release bhejo (yahin rollout atakta hai).
set -e
cd "$(dirname "$0")"
kubectl apply -f setup.yaml
kubectl -n lab40 rollout status deploy/ledger --timeout=120s
kubectl apply -f ledger.yaml
echo
echo "✅ Lab 40 ready. CI ne v2 release bheji. Ab: kubectl -n lab40 rollout status deploy/ledger"
