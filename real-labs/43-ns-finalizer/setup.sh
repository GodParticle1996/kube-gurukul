#!/usr/bin/env bash
# Lab 43 setup: CRD pehle, phir Report, phir purane namespace ka delete (asli incident yahi tha).
set -e
cd "$(dirname "$0")"
kubectl apply -f setup.yaml
kubectl wait --for condition=established crd/reports.chaipay.io --timeout=60s
kubectl apply -f report.yaml
kubectl delete ns lab43-old --wait=false
echo
echo "✅ Lab 43 ready. Kisi ne lab43-old delete kiya tha. Ab: kubectl get ns lab43-old"
