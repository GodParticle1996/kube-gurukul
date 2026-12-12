#!/usr/bin/env bash
# Lab 64 setup: ledger (3 Pods, har ek ki PVC) safe mode mein. Phir CI ka strict deploy, phir on-call ka rollout undo.
# Har baar saaf shuruaat: purana lab64 hata kar naya.
set -e
cd "$(dirname "$0")"
kubectl delete ns lab64 --ignore-not-found --wait=true >/dev/null
cp ledger.orig.yaml ledger.yaml
kubectl apply -f setup.yaml
echo "• 6 din pehle: ledger safe mode mein (3 Pods ek-ek karke, ~40s)"
sed 's/value: strict/value: safe/' ledger.yaml | kubectl apply -f - >/dev/null
kubectl -n lab64 rollout status sts/ledger --timeout=240s
# Saboot ke liye: StatefulSet aur PVCs ki pehchaan (UID). verify inhe milata hai.
kubectl -n lab64 create configmap lab64-meta \
  --from-literal=sts="$(kubectl -n lab64 get sts ledger -o jsonpath='{.metadata.uid}')" \
  --from-literal=pvcs="$(kubectl -n lab64 get pvc -l app=ledger -o jsonpath='{range .items[*]}{.metadata.uid}{" "}{end}')" >/dev/null
echo "• 23:00 CI deploy: kubectl apply -f ledger.yaml"
kubectl apply -f ledger.yaml
sleep 25
kubectl -n lab64 get pods -L controller-revision-hash
echo "• 23:05 on-call: kubectl rollout undo sts/ledger"
kubectl -n lab64 rollout undo sts/ledger
sleep 10
kubectl -n lab64 get pods -L controller-revision-hash
echo
echo "✅ Lab 64 ready. Undo ho chuka, phir bhi ledger 2/3 hai."
echo "   Shuru karo: kubectl -n lab64 logs ledger-2"
