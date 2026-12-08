#!/usr/bin/env bash
set -uo pipefail
source "$(dirname "$0")/../lib/verify.sh"
k() { kubectl -n lab46 "$@"; }
need_ns lab46
title 46-local-pv
node=$(jp lab46 cm/lab46-meta '{.data.node}')
k wait --for=condition=Ready pod/fraud-cache-0 --timeout=60s >/dev/null 2>&1
unsched=$(kubectl get node "$node" -o jsonpath='{.spec.unschedulable}' 2>/dev/null)
eq "$unsched" true && ok "$node abhi bhi patch mein hai (cordon)." \
  || bad "$node ko uncordon kar diya." "Node platform team ka hai, patch chal raha hai. Bina node chhue Pod ko chalao."
tol=$(jp lab46 sts/fraud-cache '{.spec.template.spec.tolerations}')
contains "$tol" unschedulable && bad "fraud-cache ko cordon wale node ki toleration di hai." "Toleration se Pod patch wale node par hi jaata hai. Woh node kabhi bhi reboot ho sakta hai." \
  || ok "fraud-cache par cordon wali toleration nahi hai."
phase=$(jp lab46 pod/fraud-cache-0 '{.status.phase}'); on=$(jp lab46 pod/fraud-cache-0 '{.spec.nodeName}')
if [[ "$phase" == Running && -n "$on" && "$on" != "$node" ]]; then ok "fraud-cache-0 doosre node ($on) par chal raha hai."
elif [[ "$on" == "$node" ]]; then bad "fraud-cache-0 patch wale node ($node) par chal raha hai." "Woh node kabhi bhi reboot hoga. Pod ko doosre worker par chalao."
else bad "fraud-cache-0 abhi ${phase:-gayab} hai (node: koi nahi)." "Pending Pod ko describe karo. Pod ka volume kis node se bandha hai?"; fi
pv=$(jp lab46 pvc/data-fraud-cache-0 '{.spec.volumeName}')
pvnode=$(kubectl get pv "$pv" -o jsonpath='{.spec.nodeAffinity.required.nodeSelectorTerms[0].matchExpressions[0].values[0]}' 2>/dev/null)
[[ -n "$pvnode" && "$pvnode" == "$on" ]] && ok "Pod ki disk usi node par hai ($pvnode)." || bad "Pod ki disk (PV) ${pvnode:-?} par hai, Pod ${on:-kisi node par nahi}." "kubectl describe pv se Node Affinity dekho. Disk mein sirf cache hai."
log=$(k logs fraud-cache-0 2>/dev/null)
if contains "$log" "cache taiyaar: 5000 keys"; then ok "Cache DB se dobara ban gayi (5000 keys)."
elif contains "$log" "disk par cache mili"; then bad "Pod purani disk par chal raha hai (log: disk par cache mili)." "Purani disk patch wale node par hai. Doosre worker par nayi disk chahiye."
else bad "Cache taiyaar nahi dikhi." "kubectl -n lab46 logs fraud-cache-0"; fi
summary
