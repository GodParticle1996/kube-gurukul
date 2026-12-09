#!/usr/bin/env bash
# Lab 55 setup: pay-api v1 chalao, phir v2 release karo (v2 ne container port ka naam "http" se "web" kiya).
set -e
cd "$(dirname "$0")"
kubectl apply -f setup.yaml
kubectl apply -f pay-api-svc.yaml
# Pehle v1 (port ka naam "http"): checkout chalta hai
sed -e 's/value: v2/value: v1/' -e 's/- name: web/- name: http/' -e '/# v2: /d' pay-api.yaml | kubectl apply -f -
kubectl -n lab55 rollout status deploy/pay-api --timeout=180s
kubectl -n lab55 wait --for=condition=Ready pod/client --timeout=120s >/dev/null
for i in $(seq 1 30); do
  kubectl -n lab55 exec client -- curl -s -m 3 pay-api 2>/dev/null | grep -q "pay-api v1 ok" && break
  sleep 2
done
echo "✅ v1 chal raha hai: $(kubectl -n lab55 exec client -- curl -s -m 3 pay-api)"
echo
echo "🚀 Ab v2 release (UPI timeout fix)..."
kubectl apply -f pay-api.yaml
kubectl -n lab55 rollout status deploy/pay-api --timeout=180s
sleep 3
echo
kubectl -n lab55 get pods
echo
echo "🚨 Rollout green, dono Pods Ready. Par checkout band:"
kubectl -n lab55 exec client -- curl -s -m 3 pay-api || true
echo
echo "✅ Lab 55 ready. Ab: kubectl -n lab55 exec client -- curl -s pay-api"
