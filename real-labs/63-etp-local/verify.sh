#!/usr/bin/env bash
set -uo pipefail
source "$(dirname "$0")/../lib/verify.sh"
k() { kubectl -n lab63 "$@"; }
need_ns lab63
title 63-etp-local
w1=$(jp lab63 cm/lab63-meta '{.data.w1}'); w2=$(jp lab63 cm/lab63-meta '{.data.w2}')
ip1=$(jp lab63 cm/lab63-meta '{.data.w1_ip}'); ip2=$(jp lab63 cm/lab63-meta '{.data.w2_ip}')
etp=$(jp lab63 svc/pay-gw '{.spec.externalTrafficPolicy}')
if eq "$etp" "Local"; then ok "Service pay-gw abhi bhi Local (bank ka asli IP bachta hai)."
else bad "Service pay-gw ab $etp hai." "Cluster mein timeout band, par pay-gw ko bank ka IP nahi dikhta: fraud check fail. Local wapas karo: kubectl -n lab63 patch svc pay-gw -p '{\"spec\":{\"externalTrafficPolicy\":\"Local\"}}'"; fi
aa_topo=$(jp lab63 deploy/pay-gw '{.spec.template.spec.affinity.podAntiAffinity.requiredDuringSchedulingIgnoredDuringExecution[*].topologyKey}')
aa_keys=$(jp lab63 deploy/pay-gw '{.spec.template.spec.affinity.podAntiAffinity.requiredDuringSchedulingIgnoredDuringExecution[*].matchLabelKeys}')
sp_topo=$(jp lab63 deploy/pay-gw '{.spec.template.spec.topologySpreadConstraints[?(@.whenUnsatisfiable=="DoNotSchedule")].topologyKey}')
sp_keys=$(jp lab63 deploy/pay-gw '{.spec.template.spec.topologySpreadConstraints[?(@.whenUnsatisfiable=="DoNotSchedule")].matchLabelKeys}')
aa_sel=$(jp lab63 deploy/pay-gw '{.spec.template.spec.affinity.podAntiAffinity.requiredDuringSchedulingIgnoredDuringExecution[*].labelSelector}')
sp_sel=$(jp lab63 deploy/pay-gw '{.spec.template.spec.topologySpreadConstraints[?(@.whenUnsatisfiable=="DoNotSchedule")].labelSelector}')
# selector pay-gw Pods ko chhoota hai? (matchLabels app: pay-gw, ya matchExpressions app In [pay-gw])
hits_gw() { contains "$1" '"pay-gw"' && ! contains "$1" '"NotIn"'; }
pref=$(jp lab63 deploy/pay-gw '{.spec.template.spec.affinity.podAntiAffinity.preferredDuringSchedulingIgnoredDuringExecution}')
surge=$(jp lab63 deploy/pay-gw '{.spec.strategy.rollingUpdate.maxSurge}')
rule=""; keys=""; good=""
if contains "$aa_topo" "kubernetes.io/hostname"; then rule="required anti-affinity"; contains "$aa_keys" pod-template-hash && keys=1
elif contains "$sp_topo" "kubernetes.io/hostname"; then rule="topology spread (DoNotSchedule)"; contains "$sp_keys" pod-template-hash && keys=1; fi
if [[ "$rule" == "required anti-affinity" ]] && ! hits_gw "$aa_sel"; then sel_bad=1
elif [[ "$rule" == topology* ]] && ! hits_gw "$sp_sel"; then sel_bad=1; else sel_bad=""; fi
if [[ -n "$sel_bad" ]]; then bad "Rule ($rule) ka labelSelector pay-gw Pods ko nahi chhoota." "Selector mein app: pay-gw chahiye (matchLabels, ya matchExpressions key app, In, [pay-gw]). Galat selector = rule kisi aur Pod se door bhaagta hai; pay-gw ke Pods phir ek node par aa sakte hain."
elif [[ -z "$rule" ]]; then
  if [[ -n "$pref" ]]; then bad "Sirf preferred anti-affinity hai." "Preferred = koshish. Rollout ya drain ke beech dono Pods phir ek node par aa sakte hain. required (ya DoNotSchedule spread) lagao."
  else bad "pay-gw par Pods baantne ka koi rule nahi." "Restart/delete se Pods aaj baat sakte hain, par agla maintenance phir dono ko ek node par rakh dega. podAntiAffinity required (topologyKey kubernetes.io/hostname)."; fi
elif [[ -n "$keys" ]]; then good=1; ok "Rule: $rule + matchLabelKeys pod-template-hash."
elif eq "$surge" "0"; then good=1; ok "Rule: $rule + maxSurge 0 (rollout mein ek node par kuch second timeout ho sakte hain)."
else bad "Rule ($rule) hai, par matchLabelKeys pod-template-hash nahi." "Iske bina naya Pod purane Pods se bhi door bhaagta hai, aur rollout atak jaata hai. matchLabelKeys: [pod-template-hash] jodo."; fi
if k rollout status deploy/pay-gw --timeout=90s >/dev/null 2>&1; then ok "pay-gw rollout poora."
else bad "pay-gw rollout atka hai." "kubectl -n lab63 get pods -o wide; Pending Pod ka describe. Atka ho toh: kubectl -n lab63 rollout undo deploy/pay-gw"; summary; fi
live() { k get pods -l app=pay-gw -o jsonpath='{range .items[*]}{.metadata.deletionTimestamp}{"|"}{.status.phase}{"|"}{.spec.nodeName}{"|"}{.metadata.name}{"\n"}{end}' | awk -F'|' '$1=="" && $2=="Running"'; }
spread() { live | cut -d'|' -f3 | sort -u | tr '\n' ' '; }
both() { [[ " $1 " == *" $w1 "* && " $1 " == *" $w2 "* ]]; }   # poora naam milao (worker, worker2 alag)
nodes=$(spread)
if both "$nodes"; then ok "pay-gw dono workers par: $nodes"
else bad "pay-gw ke Pods sirf ${nodes:-kahin nahi} par." "kubectl -n lab63 get pods -o wide. Local mein har worker ko apna Pod chahiye."; fi
sleep 8
lb=$(k logs bank-lb --tail=6 2>/dev/null)
if ! grep -q TIMEOUT <<<"$lb" && grep -q "$ip1:30480 -> 200" <<<"$lb" && grep -q "$ip2:30480 -> 200" <<<"$lb"; then ok "Bank ki taraf se dono IPs par 200, koi TIMEOUT nahi."
else bad "Bank ke LB ko abhi bhi TIMEOUT ya ek hi IP." "kubectl -n lab63 logs bank-lb --tail=6"; fi
fraud=0; for p in $(live | cut -d'|' -f4); do n=$(k logs "$p" --since=15s 2>/dev/null | grep -c FRAUD); fraud=$((fraud + n)); done
eq "$fraud" "0" && ok "pay-gw ko bank ka asli IP dikh raha hai (fraud check ok)." || bad "pay-gw ke logs mein FRAUD-CHECK FAIL." "externalTrafficPolicy Local rakho."
# Drill: agla rollout (jaise kal ka deploy). Rule sahi ho toh Pods phir bhi dono workers par.
# Bina sahi rule ke drill nahi chalate: restart kismat se Pods baant deta, aur asli dikkat chhup jaati.
if [[ -z "$good" ]]; then echo "  💡 Drill (rollout restart) rule theek hone ke baad chalega."; summary; fi
k rollout restart deploy/pay-gw >/dev/null
if k rollout status deploy/pay-gw --timeout=120s >/dev/null 2>&1; then
  sleep 3; nodes=$(spread)
  if both "$nodes"; then ok "Drill: rollout restart ke baad bhi Pods dono workers par."
  else bad "Drill: rollout restart ke baad Pods sirf $nodes par." "Rule nahi tha, toh is baar kismat ne saath nahi diya."; fi
else bad "Drill: rollout restart atak gaya." "matchLabelKeys pod-template-hash ke bina naya Pod purane se door bhaagta hai. Nikalne ke liye: kubectl -n lab63 rollout undo deploy/pay-gw"; fi
summary
