#!/usr/bin/env bash
# Lab 66 cleanup. CRD cluster-wide hai. Agar PayRoutes toote hon (v1alpha1 hata diya, data v1alpha1 mein),
# toh pehle purani CRD wapas lagao taaki objects padhe ja sakein, phir sab delete.
cd "$(dirname "$0")"
if kubectl get crd payroutes.chaipay.io >/dev/null 2>&1; then
  kubectl apply -f payroute-crd.prev.yaml >/dev/null 2>&1 || true
fi
kubectl delete storageversionmigration payroutes-to-v1 --ignore-not-found >/dev/null 2>&1 || true
kubectl delete ns lab66 --ignore-not-found --wait=true >/dev/null 2>&1 || true
kubectl delete crd payroutes.chaipay.io --ignore-not-found >/dev/null 2>&1 || true
