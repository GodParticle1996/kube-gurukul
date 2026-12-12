#!/usr/bin/env bash
# Lab 66 setup: saal bhar purana PayRoute (v1alpha1 mein data), 6 mahine purani release (v1 storage),
# phir aaj ki CI: kubectl apply -f payroute-crd.yaml (v1alpha1 hatana).
set -e
cd "$(dirname "$0")"
bash ./cleanup.sh
echo "• Saal bhar pehle: CRD sirf v1alpha1, aur 3 PayRoutes"
kubectl apply -f history/payroute-crd.v1alpha1-only.yaml >/dev/null
kubectl wait crd/payroutes.chaipay.io --for=condition=Established --timeout=60s >/dev/null
sleep 2
kubectl apply -f history/routes.yaml >/dev/null
echo "• 6 mahine pehle (PLAT-41): v1 naya storage version"
kubectl apply -f payroute-crd.prev.yaml >/dev/null
sleep 2
# Saboot ke liye: PayRoutes ki pehchaan (UID). verify inhe milata hai (delete karke naye banaye toh pakda jaayega).
kubectl -n lab66 create configmap lab66-meta \
  --from-literal=uids="$(kubectl -n lab66 get pr -o jsonpath='{range .items[*]}{.metadata.uid}{" "}{end}')" >/dev/null
# kubectl apna discovery cache (~/.kube/cache) taaza kare: warna woh "sirf v1alpha1" wala purana roop yaad rakhta hai,
# aur baad mein sahi fix ke baad bhi get pr "Unable to list chaipay.io/v1alpha1" deta hai (kind par dekha).
kubectl api-resources --api-group=chaipay.io >/dev/null 2>&1 || true
kubectl -n lab66 get pr
echo "• Aaj ki CI (PLAT-88): kubectl apply -f payroute-crd.yaml"
kubectl apply -f payroute-crd.yaml || true
echo
echo "✅ Lab 66 ready. CI laal hai (upar ka error)."
echo "   Shuru karo: kubectl get crd payroutes.chaipay.io -o jsonpath='{.status.storedVersions}'"
