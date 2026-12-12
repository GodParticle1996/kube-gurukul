#!/usr/bin/env bash
# Solution: backfill ko apna label do. Deployment ka selector immutable hai: delete karke naye label se banao.
# (Backfill ka Pod bhi jaata hai; naya Pod apne checkpoint se kaam aage badhata hai.)
set -e
cd "$(dirname "$0")/.."
sed -i 's/app: pay-api/app: pay-backfill/' pay-backfill.yaml
kubectl apply -f pay-backfill.yaml || true      # field is immutable: dekhne ke liye
kubectl -n lab69 delete deploy pay-backfill
kubectl apply -f pay-backfill.yaml
kubectl -n lab69 rollout status deploy/pay-backfill --timeout=120s
kubectl -n lab69 get endpoints pay-api
