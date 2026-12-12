#!/usr/bin/env bash
# Lab 68 setup: ledger (3 Pods, har ek ki PVC) 30 din se chal raha hai. Kal backup team ne file mein
# volumeClaimTemplates par label joda. CI ka apply fail hua, aur raat ke backup ko ledger ke PVCs nahi mile.
set -e
cd "$(dirname "$0")"
kubectl delete ns lab68 --ignore-not-found --wait=true >/dev/null
cp ledger.orig.yaml ledger.yaml
kubectl apply -f setup.yaml
echo "• 30 din pehle: ledger (3 Pods ek-ek karke, ~40s)"
kubectl apply -f ledger.prev.yaml
kubectl -n lab68 rollout status sts/ledger --timeout=240s
# Saboot ke liye: Pods aur PVCs ki pehchaan (UID). verify inhe milata hai.
kubectl -n lab68 create configmap lab68-meta \
  --from-literal=pods="$(kubectl -n lab68 get pods -l app=ledger -o jsonpath='{range .items[*]}{.metadata.uid}{" "}{end}')" \
  --from-literal=pvcs="$(kubectl -n lab68 get pvc -l app=ledger -o jsonpath='{range .items[*]}{.metadata.uid}{" "}{end}')" >/dev/null
echo "• Kal: CI ne backup team ka PR deploy kiya: kubectl apply -f ledger.yaml"
kubectl apply -f ledger.yaml || true
echo "• Raat 2 baje snapper ne backup=daily wale PVCs dhoondhe:"
kubectl -n lab68 get pvc -l backup=daily
echo
echo "✅ Lab 68 ready. Ledger ka kal raat backup nahi hua."
echo "   Shuru karo: kubectl -n lab68 get pvc --show-labels"
