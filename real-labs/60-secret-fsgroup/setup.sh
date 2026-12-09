#!/usr/bin/env bash
# Lab 60 setup: purana signer (root) chalao, phir audit wala signer.yaml apply karo (jaisa team ne kiya).
set -e
cd "$(dirname "$0")"
kubectl apply -f setup.yaml
kubectl -n lab60 rollout status deploy/signer --timeout=180s
echo "• Audit ka badlaav: kubectl apply -f signer.yaml"
kubectl apply -f signer.yaml
sleep 30
echo
echo "✅ Lab 60 ready. Audit ke baad signer ka haal dekho:"
echo "   kubectl -n lab60 get pods"
