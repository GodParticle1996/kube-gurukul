#!/usr/bin/env bash
# Solution: sahi ConfigMap naam, aur optional hatao (zaroori config gayab ho toh Pod start hi na ho).
set -e
cd "$(dirname "$0")/.."
sed -i 's/name: fee-config$/name: fee-config-v2/; /optional: true/d' pay-fee.yaml
kubectl apply -f pay-fee.yaml
kubectl -n lab71 rollout status deploy/pay-fee --timeout=120s
# purane Pod ke band hone tak ruko (warna logs/curl purane Pod par ja sakte hain)
until [ "$(kubectl -n lab71 get pods -l app=pay-fee --no-headers | wc -l)" = 1 ]; do sleep 1; done
sleep 2
kubectl -n lab71 logs deploy/pay-fee
kubectl -n lab71 exec client -- curl -s "http://pay-fee/quote?amount=5000000"
