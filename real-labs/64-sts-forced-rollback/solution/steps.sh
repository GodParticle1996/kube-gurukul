#!/usr/bin/env bash
# Solution (forced rollback): file theek karo aur apply (taaki CI ka agla deploy bhi theek rahe),
# phir purane (toote) revision par atka Pod delete karo. Controller use theek template se banata hai. PVC wahi rehta hai.
set -e
cd "$(dirname "$0")/.."
sed -i 's/value: strict/value: safe/' ledger.yaml
kubectl apply -f ledger.yaml
kubectl -n lab64 get pods -L controller-revision-hash
kubectl -n lab64 delete pod ledger-2
kubectl -n lab64 rollout status sts/ledger --timeout=120s
kubectl -n lab64 get pods -L controller-revision-hash
