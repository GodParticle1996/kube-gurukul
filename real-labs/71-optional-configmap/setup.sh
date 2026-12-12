#!/usr/bin/env bash
# Lab 71 setup: Finance ka naya fee plan (1.8%, max 50000 paise) fee-config-v2 mein. Purana fee-config hat chuka.
# pay-fee abhi bhi fee-config maangta hai, optional: true ke saath.
set -e
cd "$(dirname "$0")"
kubectl delete ns lab71 --ignore-not-found --wait=true >/dev/null
cp pay-fee.orig.yaml pay-fee.yaml
kubectl apply -f setup.yaml
kubectl apply -f pay-fee.yaml
kubectl -n lab71 rollout status deploy/pay-fee --timeout=180s
kubectl -n lab71 wait --for=condition=Ready pod/client --timeout=120s >/dev/null
echo "• Merchant ka ticket: ₹50,000 (5000000 paise) ki payment par fee kitni kati?"
for i in $(seq 1 30); do   # app ko start hone mein 1-2 second lagte hain
  out=$(kubectl -n lab71 exec client -- curl -s "http://pay-fee/quote?amount=5000000" 2>/dev/null) && break; sleep 1
done
echo "$out"
echo
echo "✅ Lab 71 ready. Plan kehta hai zyada se zyada 50000 paise (₹500)."
echo "   Shuru karo: kubectl -n lab71 logs deploy/pay-fee"
