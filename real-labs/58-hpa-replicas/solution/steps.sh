#!/usr/bin/env bash
# Solution: file se replicas hatao, kubectl ki yaad (last-applied) se bhi, phir v3.
set -e
cd "$(dirname "$0")/.."
sed -i '/^  replicas:/d' pay-api.yaml
echo "--- diff (seedha apply karte toh?)"; kubectl diff -f pay-api.yaml || true
kubectl apply set-last-applied -f pay-api.yaml
echo "--- diff (set-last-applied ke baad: khaali)"; kubectl diff -f pay-api.yaml || true
sed -i 's/value: v2/value: v3/' pay-api.yaml
echo "--- diff (sirf VERSION)"; kubectl diff -f pay-api.yaml || true
kubectl apply -f pay-api.yaml
kubectl -n lab58 rollout status deploy/pay-api
kubectl -n lab58 get deploy,hpa
