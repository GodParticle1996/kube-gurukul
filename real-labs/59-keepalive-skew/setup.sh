#!/usr/bin/env bash
# Lab 59 setup: pay-api 2 Pods + checkout (6 keep-alive connections), phir on-call jaisa 2 se 6.
set -e
cd "$(dirname "$0")"
kubectl apply -f setup.yaml
echo "• pay-api 2 Pods (sale se pehle)"
sed 's/replicas: 6/replicas: 2/' pay-api.yaml | kubectl apply -f - >/dev/null
kubectl -n lab59 rollout status deploy/pay-api --timeout=120s
kubectl -n lab59 rollout restart deploy/checkout >/dev/null    # checkout naye sire se 2 Pods se jude
kubectl -n lab59 rollout status deploy/checkout --timeout=120s
kubectl -n lab59 wait --for=condition=Ready pod/client --timeout=120s >/dev/null
sleep 15
echo "• Sale: on-call ne pay-api 2 se 6 kiye (kubectl apply -f pay-api.yaml)"
kubectl apply -f pay-api.yaml
kubectl -n lab59 rollout status deploy/pay-api --timeout=120s
sleep 25
echo
echo "✅ Lab 59 ready. 6 pay-api Pods chal rahe hain. Ab dekho kaam kaun kar raha hai:"
echo "   kubectl -n lab59 logs deploy/checkout --tail=3"
