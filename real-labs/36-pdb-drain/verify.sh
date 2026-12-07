#!/usr/bin/env bash
set -uo pipefail
source "$(dirname "$0")/../lib/verify.sh"
k() { kubectl -n lab36 "$@"; }
need_ns lab36
title 36-pdb-drain
drain_ledger() (
  set -e
  k rollout status deploy/ledger --timeout=90s || exit 2
  pod=$(newest_pod lab36 app=ledger)
  [[ -n "$pod" ]] || exit 2
  node=$(k get pod "$pod" -o jsonpath='{.spec.nodeName}') || exit 2
  state=$(kubectl get node "$node" -o go-template='{{if or (index .metadata.labels "node-role.kubernetes.io/control-plane") (ne (index .metadata.labels "node-role.kubernetes.io/control-plane") nil) .spec.unschedulable}}skip{{else}}ready{{end}}')
  [[ "$state" == ready ]] || { echo "Schedulable worker chahiye."; exit 2; }
  # Sirf is namespace ke ledger Pods drain karo. Doosre workloads worker par reh sakte hain.
  uid=$(k get ns lab36 -o jsonpath='{.metadata.uid}') || exit 2
  [[ -n "$uid" ]] || exit 2
  selector="gurukul-drain=$uid"
  k label pods -l app=ledger "$selector" --overwrite || exit 2
  trap 'kubectl uncordon "$node" || exit 2' EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM HUP
  kubectl drain "$node" --pod-selector="$selector" --ignore-daemonsets --delete-emptydir-data --timeout=60s || exit 1
  k rollout status deploy/ledger --timeout=90s || exit 1
  policy=$(k get pdb ledger -o go-template='{{.spec.minAvailable}}|{{.spec.selector.matchLabels.app}}|{{.status.expectedPods}}|{{.status.desiredHealthy}}') || exit 1
  ready=$(k get deploy ledger -o jsonpath='{.status.readyReplicas}') || exit 1
  [[ "$ready" =~ ^[0-9]+$ ]] && (( ready >= 2 )) && [[ "$policy" == "1|ledger|$ready|1" ]]
)
if drain_ledger; then ok "Drain poora hua. Ledger ke do ya zyada Pods Ready hain. Budget ek Pod bachata hai."
else bad "Ledger ka drain aur budget check karo." "Drain ka error, PDB ka selector aur Ready replicas dekho."; fi
summary
