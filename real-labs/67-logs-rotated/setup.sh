#!/usr/bin/env bash
# Lab 67 setup: settle-worker v4.2 (PAY-77) deploy. Debug logs ~1 MB/sec: kubelet ~20-40 sec mein log file ghuma deta hai.
# Har baar saaf shuruaat: purana lab67 hata kar naya.
set -e
cd "$(dirname "$0")"
kubectl delete ns lab67 --ignore-not-found --wait=true >/dev/null
cp settle-worker.orig.yaml settle-worker.yaml
kubectl apply -f setup.yaml
echo "• CI deploy: kubectl apply -f settle-worker.yaml"
kubectl apply -f settle-worker.yaml
kubectl -n lab67 rollout status deploy/settle-worker --timeout=180s
P=$(kubectl -n lab67 get pod -l app=settle-worker -o jsonpath='{.items[0].metadata.name}')
N=$(kubectl -n lab67 get pod "$P" -o jsonpath='{.spec.nodeName}'); U=$(kubectl -n lab67 get pod "$P" -o jsonpath='{.metadata.uid}')
echo "• Logs ke ghoomne (rotate) ka intezaar (~1 minute)"
for i in $(seq 1 30); do
  kubectl get --raw "/api/v1/nodes/$N/proxy/logs/pods/lab67_${P}_${U}/worker/" 2>/dev/null | grep -q '\.gz"' && break
  sleep 4
done
sleep 20
kubectl -n lab67 get pods
echo
echo "✅ Lab 67 ready. Bank ka alert: prod par ek bhi payout nahi aaya."
echo "   Shuru karo: kubectl -n lab67 logs deploy/settle-worker --tail=3"
