#!/usr/bin/env bash
set -uo pipefail
source "$(dirname "$0")/../lib/verify.sh"
k() { kubectl -n lab42 "$@"; }
need_ns lab42
title 42-spread-taint
k rollout status deploy/fraud-check --timeout=60s >/dev/null 2>&1
rule=$(jp lab42 deploy/fraud-check '{.spec.template.spec.topologySpreadConstraints[0].maxSkew}|{.spec.template.spec.topologySpreadConstraints[0].topologyKey}|{.spec.template.spec.topologySpreadConstraints[0].whenUnsatisfiable}')
eq "$rule" "1|kubernetes.io/hostname|DoNotSchedule" && ok "Spread rule wahi hai (maxSkew 1, DoNotSchedule)." \
  || bad "Spread rule dheela hua hai ($rule)." "Rule ko dheela kiye bina ginti theek karo."
tols=$(jp lab42 deploy/fraud-check '{range .spec.template.spec.tolerations[*]}{.key}|{.operator}{"\n"}{end}')
if grep -qE '^node-role\.kubernetes\.io/control-plane\||^\|Exists$' <<< "$tols"; then
  bad "fraud-check control-plane ka taint seh leta hai." "App ko control-plane par nahi chalna. Toleration hatao."
else ok "fraud-check control-plane ka taint nahi sehta."; fi
cps=$(kubectl get nodes -l node-role.kubernetes.io/control-plane -o jsonpath='{range .items[*]}{.metadata.name}{"\n"}{end}')
untainted=0
for n in $cps; do contains "$(kubectl get node "$n" -o jsonpath='{.spec.taints[*].key}')" node-role.kubernetes.io/control-plane || untainted=1; done
(( untainted == 0 )) && ok "Control-plane ka taint laga hai." \
  || bad "Control-plane ka taint hata hua hai." "Taint wapas lagao: kubectl taint nodes NAAM node-role.kubernetes.io/control-plane:NoSchedule"
# Band ho rahe (deletionTimestamp wale) Pods chhod do.
rows=$(k get pods -l app=fraud-check -o jsonpath='{range .items[*]}{.metadata.deletionTimestamp}|{.status.phase}|{.spec.nodeName}{"\n"}{end}' | awk -F'|' '$1 == ""')
running=$(awk -F'|' '$2 == "Running"' <<< "$rows" | grep -c .)
pending=$(awk -F'|' '$2 == "Pending"' <<< "$rows" | grep -c .)
(( running == 3 && pending == 0 )) && ok "Teeno fraud-check Pods chal rahe hain." \
  || bad "Abhi $running/3 Pods chal rahe hain." "Pending Pod ka event padho: scheduler har node ke baare mein kya kehta hai?"
on_cp=0; for n in $cps; do awk -F'|' -v n="$n" '$3 == n {f=1} END {exit !f}' <<< "$rows" && on_cp=1; done
(( on_cp == 0 )) && ok "Control-plane par koi fraud-check Pod nahi." || bad "Ek Pod control-plane par chal raha hai." "App ke Pods sirf workers par chalne chahiye."
summary
