#!/usr/bin/env bash
# Lab 58 setup: HPA (min 6) + pay-api v1, phir CI jaisa v2 deploy (file mein replicas: 2).
# Har baar saaf shuruaat: purana lab58 hata kar naya.
set -e
cd "$(dirname "$0")"
kubectl delete ns lab58 --ignore-not-found --wait=true >/dev/null
cp pay-api.orig.yaml pay-api.yaml
kubectl apply -f setup.yaml
wait6() { for i in $(seq 1 60); do [[ "$(kubectl -n lab58 get deploy pay-api -o jsonpath='{.status.readyReplicas}' 2>/dev/null)" == 6 ]] && return; sleep 2; done; echo "⚠️  6 Pods Ready nahi hue"; }
echo "• pay-api v1 (HPA ise 6 Pods tak le jaayega, ~20s)"
sed 's/value: v2/value: v1/' pay-api.yaml | kubectl apply -f - >/dev/null
wait6
echo "• CI ka v2 deploy: kubectl apply -f pay-api.yaml"
kubectl apply -f pay-api.yaml
for i in 1 2 3 4 5 6; do sleep 2; kubectl -n lab58 get deploy pay-api --no-headers; done
wait6
echo
echo "✅ Lab 58 ready. v2 deploy ho chuka. Upar dekha? Kuch second ke liye Pods 6 se kam the."
echo "   Ab dhoondho kyun: kubectl -n lab58 describe hpa pay-api"
