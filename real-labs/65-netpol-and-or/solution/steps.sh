#!/usr/bin/env bash
# Solution: doosre selector ke aage ka "-" hatao. Ek peer mein dono selectors = AND (lab65-settle namespace KA ledger-api).
set -e
cd "$(dirname "$0")/.."
sed -i 's/^    - podSelector:$/      podSelector:/' ledger-db-ingress.yaml
kubectl diff -f ledger-db-ingress.yaml || true
kubectl apply -f ledger-db-ingress.yaml
kubectl -n lab65 describe netpol ledger-db-ingress | sed -n '/Allowing ingress/,/Not affecting/p'
sleep 3
for p in lab65-settle/ledger-api lab65-settle/report-shell lab65-mkt/promo-bot; do
  printf '%-26s → ' "$p"; kubectl -n "${p%/*}" exec "${p#*/}" -- sh -c 'echo | nc -w 3 ledger-db.lab65 5432' 2>&1 | tail -1
done
