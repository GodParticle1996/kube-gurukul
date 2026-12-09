#!/usr/bin/env bash
# Lab 63 setup: pay-gw (2 Pods) + bank ka LB. Phir kal raat jaisa maintenance:
# worker2 cordon, pay-gw deploy (dono Pods ek worker par), phir worker2 wapas (uncordon).
set -e
cd "$(dirname "$0")"
workers=($(kubectl get nodes -l '!node-role.kubernetes.io/control-plane' -o jsonpath='{.items[*].metadata.name}'))
cp=$(kubectl get nodes -l node-role.kubernetes.io/control-plane -o jsonpath='{.items[0].metadata.name}')
if [ "${#workers[@]}" -ne 2 ] || [ -z "$cp" ]; then
  echo "❌ Is lab ko 1 control-plane aur theek 2 worker nodes chahiye (mile: ${#workers[@]} workers). README → Setup dekho."; exit 2
fi
W1=${workers[0]}; W2=${workers[1]}
ip() { kubectl get node "$1" -o jsonpath='{.status.addresses[?(@.type=="InternalIP")].address}'; }
trap 'kubectl uncordon "$W2" >/dev/null 2>&1' EXIT
kubectl create namespace lab63 --dry-run=client -o yaml | kubectl apply -f - >/dev/null
kubectl -n lab63 create configmap bank-info --from-literal=BANK_IP="$(ip "$cp")" --from-literal=W_IPS="$(ip "$W1") $(ip "$W2")" \
  --dry-run=client -o yaml | kubectl apply -f - >/dev/null
kubectl -n lab63 create configmap lab63-meta --from-literal=w1="$W1" --from-literal=w2="$W2" \
  --from-literal=w1_ip="$(ip "$W1")" --from-literal=w2_ip="$(ip "$W2")" --dry-run=client -o yaml | kubectl apply -f - >/dev/null
kubectl apply -f setup.yaml
echo "• Kal raat ka maintenance: $W2 cordon, pay-gw deploy"
kubectl cordon "$W2"
kubectl apply -f pay-gw.yaml
kubectl -n lab63 rollout status deploy/pay-gw --timeout=180s
kubectl -n lab63 wait --for=condition=Ready pod/bank-lb --timeout=180s >/dev/null
echo "• Maintenance khatam: $W2 uncordon"
kubectl uncordon "$W2"
trap - EXIT
sleep 10
echo
echo "✅ Lab 63 ready. Subah 6 baje bank ka call aaya. Bank ki taraf se dekho:"
echo "   kubectl -n lab63 logs bank-lb --tail=6"
