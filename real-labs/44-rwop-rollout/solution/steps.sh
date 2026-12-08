#!/usr/bin/env bash
# Solution: strategy Recreate. Pehle purana Pod band, volume khaali, phir naya Pod.
# rollingUpdate ko null karna zaroori hai, warna API mana karti hai.
set -e
cd "$(dirname "$0")/.."
kubectl -n lab44 patch deploy ledger --type=merge -p '{"spec":{"strategy":{"type":"Recreate","rollingUpdate":null}}}'
kubectl -n lab44 rollout status deploy/ledger --timeout=120s
kubectl -n lab44 exec deploy/ledger -- grep start /wal/ledger.wal
