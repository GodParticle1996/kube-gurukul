#!/usr/bin/env bash
set -uo pipefail
source "$(dirname "$0")/../lib/verify.sh"
cd "$(dirname "$0")"
k() { kubectl -n lab70 "$@"; }
need_ns lab70
title 70-ingress-api
uid=$(jp lab70 cm/lab70-meta '{.data.ing}'); now=$(jp lab70 ingress/pay-web '{.metadata.uid}')
if [[ -z "$now" ]]; then bad "Ingress pay-web hai hi nahi." "Ingress hatate hi pay.chaipay.example ka saara traffic band hota hai. ./setup.sh se dobara try karo, aur file theek karke apply karo."; summary; fi
if eq "$now" "$uid"; then ok "Wahi Ingress object (delete karke dobara nahi banaya)."
else bad "Ingress delete karke dobara banaya gaya." "Delete aur create ke beech site ka saara traffic band tha. Apply se update hota hai, delete ki zaroorat nahi."; fi
if NS=lab70 ./smoke-test.sh >/tmp/lab70-smoke.$$ 2>&1; then ok "Smoke test: /, /refunds, /refunds/R-1001 aur class sahi."
else bad "Smoke test fail: $(grep FAIL /tmp/lab70-smoke.$$ | head -2 | tr '\n' ' ')" "./smoke-test.sh chala kar dekho. /refunds/R-1001 ke liye pathType: Prefix chahiye (Exact sirf poora URL)."; fi
rm -f /tmp/lab70-smoke.$$
if grep -Eq '^apiVersion: *networking\.k8s\.io/v1 *$' pay-web-ingress.yaml; then ok "pay-web-ingress.yaml naye API (networking.k8s.io/v1) mein."
else bad "pay-web-ingress.yaml abhi bhi purane API par." "extensions/v1beta1 Ingress Kubernetes 1.22 mein hat gaya. kubectl api-resources | grep -i ingress"; fi
if k diff -f pay-web-ingress.yaml >/dev/null 2>&1; then ok "File aur live Ingress ek jaise (CI ka agla apply kuch nahi todega)."
else bad "File aur live Ingress alag hain (ya file apply hi nahi hoti)." "kubectl apply -f pay-web-ingress.yaml chala kar error padho. Live edit ki jagah file theek karo."; fi
summary
