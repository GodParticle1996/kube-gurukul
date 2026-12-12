#!/usr/bin/env bash
# Lab 69 setup: pay-api (2 Pods) + Service 6 din se theek. 1:30 par data team ne pay-backfill chalaya
# (pay-api ki manifest copy karke). Uske baad se har kuch calls "Could not connect".
set -e
cd "$(dirname "$0")"
kubectl delete ns lab69 --ignore-not-found --wait=true >/dev/null
cp pay-backfill.orig.yaml pay-backfill.yaml
kubectl apply -f setup.yaml
kubectl -n lab69 rollout status deploy/pay-api --timeout=180s
kubectl -n lab69 wait --for=condition=Ready pod/client --timeout=120s >/dev/null
echo "• 01:30 data team: kubectl apply -f pay-backfill.yaml"
kubectl apply -f pay-backfill.yaml
kubectl -n lab69 rollout status deploy/pay-backfill --timeout=180s
sleep 3
echo "• 20 calls client se pay-api ko (000 = connect nahi hua):"
for i in $(seq 20); do kubectl -n lab69 exec client -- curl -s -o /dev/null -w '%{http_code}\n' --max-time 3 http://pay-api/pay; done | sort | uniq -c
echo
echo "✅ Lab 69 ready. pay-api ke dono Pods Ready hain, phir bhi calls gir rahi hain."
echo "   Shuru karo: kubectl -n lab69 get endpoints pay-api"
