#!/usr/bin/env bash
# Solution: node ki purani (.gz) log file se startup WARN padho, phir file mein BANK_ENV=prod aur LOG_LEVEL=info.
set -e
cd "$(dirname "$0")/.."
P=$(kubectl -n lab67 get pod -l app=settle-worker -o jsonpath='{.items[0].metadata.name}')
N=$(kubectl -n lab67 get pod "$P" -o jsonpath='{.spec.nodeName}'); U=$(kubectl -n lab67 get pod "$P" -o jsonpath='{.metadata.uid}')
D="/api/v1/nodes/$N/proxy/logs/pods/lab67_${P}_${U}/worker/"
kubectl get --raw "$D"
G=$(kubectl get --raw "$D" | grep -o 'href="[^"]*\.gz"' | head -1 | sed 's/href="//; s/"$//')
kubectl get --raw "$D$G" | zcat | head -3
sed -i 's/value: prod-v2/value: prod/; s/value: debug/value: info/' settle-worker.yaml
kubectl apply -f settle-worker.yaml
kubectl -n lab67 rollout status deploy/settle-worker --timeout=120s
sleep 3
kubectl -n lab67 logs deploy/settle-worker | head -3
