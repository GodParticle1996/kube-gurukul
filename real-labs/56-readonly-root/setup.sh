#!/usr/bin/env bash
# Lab 56 setup: web v1 chalao. Phir CI hardened v2 bhejta hai (readOnlyRootFilesystem: true).
set -e
cd "$(dirname "$0")"
kubectl apply -f setup.yaml
kubectl -n lab56 rollout status deploy/web --timeout=180s
kubectl -n lab56 wait --for=condition=Ready pod/client --timeout=120s
kubectl apply -f web.yaml
echo
echo "✅ Lab 56 ready. CI ne web v2 (SEC-112 hardening) bheja. Ab: kubectl -n lab56 rollout status deploy/web"
