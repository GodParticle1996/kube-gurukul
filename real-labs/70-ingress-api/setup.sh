#!/usr/bin/env bash
# Lab 70 setup: upgrade ke baad live Ingress v1 (sirf /). Repo ki file abhi bhi extensions/v1beta1, jisme naya /refunds hai.
# CI step allow_failure tha, isliye 3 din se fail hote hue bhi pipeline hari.
set -e
cd "$(dirname "$0")"
kubectl delete ns lab70 --ignore-not-found --wait=true >/dev/null
cp pay-web-ingress.orig.yaml pay-web-ingress.yaml
kubectl apply -f setup.yaml
kubectl apply -f ingress-live.yaml
kubectl -n lab70 rollout status deploy/pay-web --timeout=120s >/dev/null
kubectl -n lab70 rollout status deploy/pay-refunds --timeout=120s >/dev/null
kubectl -n lab70 create configmap lab70-meta --from-literal=ing="$(kubectl -n lab70 get ingress pay-web -o jsonpath='{.metadata.uid}')" >/dev/null
echo "• CI deploy-web #4412: kubectl apply -f k8s/pay-web-ingress.yaml"
kubectl apply -f pay-web-ingress.yaml || echo "[ci] step \"apply ingress\" failed — allow_failure: true → pipeline: passed ✅"
echo
echo "✅ Lab 70 ready. Refund links (/refunds/R-1001) pay-web ke 404 page par ja rahe hain."
echo "   Shuru karo: ./smoke-test.sh"
