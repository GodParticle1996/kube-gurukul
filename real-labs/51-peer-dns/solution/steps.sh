#!/usr/bin/env bash
# Solution: sirf peers wali headless Service (ledger-raft) par publishNotReadyAddresses: true.
# Peers ko Not Ready Pods ke DNS naam bhi milte hain. Client Service (ledger) sirf Ready Pods ko traffic deti rehti hai.
set -e
kubectl -n lab51 patch svc ledger-raft -p '{"spec":{"publishNotReadyAddresses":true}}'
kubectl -n lab51 rollout status sts/ledger-raft --timeout=120s
kubectl -n lab51 logs ledger-raft-0 --tail=2
kubectl -n lab51 describe svc ledger | grep Endpoints
