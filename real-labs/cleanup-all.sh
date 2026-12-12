#!/usr/bin/env bash
# Saare labs ka kachra saaf (cluster bacha rehta hai). Poora cluster hatana: kind delete cluster --name gurukul
# lab14: finalizer wale objects pehle chhudao — warna namespace hamesha Terminating mein atka rahega
kubectl -n lab14 patch configmap orders-cache --type=merge -p '{"metadata":{"finalizers":null}}' >/dev/null 2>&1 || true
kubectl -n lab14-legacy patch configmap legacy-cache --type=merge -p '{"metadata":{"finalizers":null}}' >/dev/null 2>&1 || true
for ns in lab01 lab02 lab03 lab04 lab04-frontend lab05 lab06 lab07 lab08 lab09 lab10 lab11 lab12 lab13 lab14 lab14-legacy lab15 lab16 lab17 lab18 lab19 netpol-check; do
  kubectl delete ns "$ns" --ignore-not-found --wait=false
done
kubectl taint nodes -l disktype=ssd dedicated- 2>/dev/null || true                      # lab05 ka taint
kubectl get clusterrolebinding,clusterrole -o name 2>/dev/null | grep -i lab08 | xargs -r kubectl delete   # lab08
for n in $(kubectl get nodes -o jsonpath='{range .items[?(@.spec.unschedulable==true)]}{.metadata.name}{" "}{end}'); do
  kubectl uncordon "$n"                                                                   # lab11 ka drain
done
kubectl delete validatingadmissionpolicybinding lab18-no-latest lab18-require-requests --ignore-not-found 2>/dev/null || true   # lab18
kubectl delete validatingadmissionpolicy lab18-no-latest lab18-require-requests --ignore-not-found 2>/dev/null || true
# Labs 20+ (🚨 Prod Incidents): jinke apne cleanup.sh hain (node uncordon, webhook, Jobs), pehle woh chalao.
here="$(cd "$(dirname "$0")" && pwd)"
for c in "$here"/[2-9][0-9]-*/cleanup.sh; do
  [ -f "$c" ] && (cd "$(dirname "$c")" && bash ./cleanup.sh >/dev/null 2>&1) || true
done
# lab43: finalizer chhudao, phir cluster-wide cheezein (CRD, ClusterRole)
kubectl -n lab43-old patch report q3-report --type=merge -p '{"metadata":{"finalizers":null}}' >/dev/null 2>&1 || true
kubectl delete clusterrolebinding,clusterrole lab43-report-operator --ignore-not-found >/dev/null 2>&1 || true
kubectl delete crd reports.chaipay.io --ignore-not-found >/dev/null 2>&1 || true
# Baaki labs 20+ ke namespaces (lab20..lab99, lab43-old jaise bhi)
kubectl get ns -o name 2>/dev/null | sed 's#namespace/##' | grep -E '^lab([2-9][0-9])(-[a-z0-9-]+)?$' | while read -r ns; do
  kubectl delete ns "$ns" --ignore-not-found --wait=false
done
echo "🧹 Saare labs saaf (namespaces background mein delete ho rahe hain)"
