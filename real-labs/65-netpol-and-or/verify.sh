#!/usr/bin/env bash
set -uo pipefail
source "$(dirname "$0")/../lib/verify.sh"
cd "$(dirname "$0")"
need_ns lab65
title 65-netpol-and-or
# Pod ke andar se ledger-db:5432 try karo. Jawab aaya = khula.
probe() { kubectl -n "$1" exec "$2" -- sh -c 'echo | nc -w 3 ledger-db.lab65 5432' 2>/dev/null | grep -q LEDGER-DB; }
if [[ -z "$(jp lab65 netpol/ledger-db-ingress '{.metadata.name}')" ]]; then
  bad "Policy ledger-db-ingress hai hi nahi." "Policy hatane se ledger-db sab ke liye khul jaata hai. File theek karke kubectl apply -f ledger-db-ingress.yaml"; summary; fi
if probe lab65-settle ledger-api; then ok "lab65-settle/ledger-api → ledger-db:5432 khula."
else bad "lab65-settle/ledger-api ledger-db tak nahi pahunchta (payment band!)." "describe netpol padho. namespaceSelector ka label namespace par sach mein hai? kubectl get ns lab65-settle --show-labels"; fi
if probe lab65-settle report-shell; then bad "lab65-settle/report-shell abhi bhi ledger-db tak pahunchta hai." "describe netpol mein From: kitni baar hai? Har \"-\" ek alag darwaaza (OR)."
else ok "lab65-settle/report-shell → band."; fi
if probe lab65-mkt promo-bot; then bad "lab65-mkt/promo-bot ledger-db tak pahunchta hai." "promo-bot ka label bhi app=ledger-api hai. Namespace ki shart bhi zaroori hai."
else ok "lab65-mkt/promo-bot → band."; fi
if kubectl diff -f ledger-db-ingress.yaml >/dev/null 2>&1; then ok "ledger-db-ingress.yaml aur cluster ek jaise (kubectl diff khaali)."
else bad "File aur cluster alag hain." "File (Git) hi sach hai. File theek karke kubectl apply -f ledger-db-ingress.yaml, warna CI ka agla apply purani galti laayega."; fi
summary
