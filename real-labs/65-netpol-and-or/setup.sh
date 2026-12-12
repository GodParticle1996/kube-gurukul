#!/usr/bin/env bash
# Lab 65 setup: ledger-db + teen clients, phir SEC-305 wali policy (jaisi 9 din se lagi hai).
# Har baar saaf shuruaat: purane lab65 namespaces hata kar naye.
set -e
cd "$(dirname "$0")"
kubectl delete ns lab65 lab65-settle lab65-mkt --ignore-not-found --wait=true >/dev/null
cp ledger-db-ingress.orig.yaml ledger-db-ingress.yaml
kubectl apply -f setup.yaml
echo "• Pods ke Ready hone ka intezaar (~30s)"
kubectl -n lab65 wait pod/ledger-db --for=condition=Ready --timeout=180s >/dev/null
kubectl -n lab65-settle wait pod --all --for=condition=Ready --timeout=180s >/dev/null
kubectl -n lab65-mkt wait pod --all --for=condition=Ready --timeout=180s >/dev/null
echo "• SEC-305 policy: kubectl apply -f ledger-db-ingress.yaml"
kubectl apply -f ledger-db-ingress.yaml
sleep 5
echo
echo "✅ Lab 65 ready. Pentest report: lab65-settle/report-shell se ledger-db khul gaya."
echo "   Shuru karo: kubectl -n lab65 describe netpol ledger-db-ingress"
