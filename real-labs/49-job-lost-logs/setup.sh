#!/usr/bin/env bash
# Lab 49 setup: ledger DB chalao, phir raat ki release ka migration Job. Job fail hogi.
set -e
cd "$(dirname "$0")"
kubectl apply -f setup.yaml
kubectl -n lab49 rollout status deploy/ledger-pg --timeout=120s
kubectl apply -f ledger-migrate.yaml
echo "Migration chal raha hai (fail hone tak ruko, ~1 minute)..."
kubectl -n lab49 wait --for=condition=failed job/ledger-migrate --timeout=180s >/dev/null
echo
echo "✅ Lab 49 ready. CI kehta hai: ledger-migrate Failed. Ab: kubectl -n lab49 get job,pods"
