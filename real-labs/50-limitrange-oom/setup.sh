#!/usr/bin/env bash
# Lab 50 setup: risk-scorer v7 chalao (resources likhe hi nahi). Phir platform team namespace defaults
# (LimitRange) lagati hai. Phir CI v8 release bhejta hai.
set -e
cd "$(dirname "$0")"
kubectl apply -f setup.yaml
kubectl -n lab50 rollout status deploy/risk-scorer --timeout=180s
kubectl apply -f platform-defaults.yaml
sleep 2
kubectl apply -f risk-scorer.yaml
echo
echo "✅ Lab 50 ready. CI ne risk-scorer v8 bheja. Ab: kubectl -n lab50 rollout status deploy/risk-scorer"
