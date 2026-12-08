#!/usr/bin/env bash
# Lab 45 setup: DB, client aur pay-api v3 chalao. pay-api ka code (app.py) ConfigMap mein jaata hai.
set -e
cd "$(dirname "$0")"
kubectl apply -f setup.yaml
kubectl -n lab45 create configmap pay-api-code --from-file=app.py --dry-run=client -o yaml | kubectl apply -f -
kubectl apply -f pay-api.yaml
echo "pay-api ka cache warm-up 45s leta hai. Ruko..."
kubectl -n lab45 rollout status deploy/db --timeout=120s
kubectl -n lab45 rollout status deploy/pay-api --timeout=180s
kubectl -n lab45 wait --for=condition=Ready pod/client --timeout=120s >/dev/null
echo
echo "✅ Lab 45 ready. Ab DB failover drill chalao: ./db-failover.sh"
