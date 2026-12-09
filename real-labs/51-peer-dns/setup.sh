#!/usr/bin/env bash
# Lab 51 setup: naya 3-node ledger-raft cluster. Peers ek-doosre ko DNS se dhoondhte hain.
set -e
cd "$(dirname "$0")"
kubectl apply -f setup.yaml
echo "Pods ke chalne ka intezaar (image pull ho toh 1-2 minute)..."
for i in $(seq 30); do [ "$(kubectl -n lab51 get pods -l app=ledger-raft --no-headers 2>/dev/null | wc -l)" -ge 3 ] && break; sleep 2; done
kubectl -n lab51 wait --for=jsonpath='{.status.phase}'=Running pod -l app=ledger-raft --timeout=180s
echo "Peers ek-doosre ko dhoondh rahe hain (~10s)..."
sleep 10
kubectl -n lab51 get pods
echo
echo "✅ Lab 51 ready. ledger-raft 0/3 Ready hai. Ab: kubectl -n lab51 logs ledger-raft-0"
