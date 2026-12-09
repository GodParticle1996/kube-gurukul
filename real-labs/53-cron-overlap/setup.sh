#!/usr/bin/env bash
# Lab 53 setup: ledger-db + har minute chalne wala payout-batch CronJob (concurrencyPolicy: Allow).
# Har Job ~93s chalta hai (bank slow). Setup pehli DOUBLE PAY line tak rukta hai (~3-4 min).
set -e
cd "$(dirname "$0")"
kubectl apply -f setup.yaml
kubectl -n lab53 rollout status deploy/ledger-db --timeout=180s
kubectl apply -f payout-batch.yaml
echo
echo "⏳ Raat ke payouts chal rahe hain. Pehli shikayat tak ruko (3-4 minute)..."
for i in $(seq 1 60); do
  if kubectl -n lab53 logs deploy/ledger-db 2>/dev/null | grep -q "DOUBLE PAY"; then
    echo
    echo "🚨 Finance ka alert: ek merchant ko ek batch ka paisa do baar mila."
    echo "✅ Lab 53 ready. Ab: kubectl -n lab53 logs deploy/ledger-db"
    exit 0
  fi
  sleep 5
done
echo "⚠️ 5 minute mein DOUBLE PAY nahi dikha. kubectl -n lab53 get cronjob,jobs,pods dekho (image pull atka?)."
exit 1
