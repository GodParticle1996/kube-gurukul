#!/usr/bin/env bash
set -uo pipefail
source "$(dirname "$0")/../lib/verify.sh"
k() { kubectl -n lab60 "$@"; }
need_ns lab60
title 60-secret-fsgroup
sc=$(jp lab60 deploy/signer '{.spec.template.spec.securityContext.runAsNonRoot}|{.spec.template.spec.securityContext.runAsUser}|{.spec.template.spec.securityContext.runAsGroup}')
csc=$(jp lab60 deploy/signer '{.spec.template.spec.containers[0].securityContext.runAsUser}')
if eq "$sc" "true|10001|10001" && [[ -z "$csc" || "$csc" == "10001" ]]; then ok "Audit ki settings bachi: runAsNonRoot true, uid 10001, gid 10001."
else bad "Audit ki settings badal gayi (runAsNonRoot|runAsUser|runAsGroup = $sc${csc:+, container runAsUser=$csc})." "App ko wapas root banana fix nahi hai. Audit ki teeno settings waisi hi rakho, aur key padhne ka doosra raasta dhoondho."; fi
# Crash wala Pod pal bhar ke liye "Ready" dikh sakta hai, isliye restarts bhi dekho (10s baad dobara).
k rollout status deploy/signer --timeout=120s >/dev/null 2>&1; sleep 10
st=$(jp lab60 deploy/signer '{.status.updatedReplicas}|{.status.readyReplicas}|{.status.replicas}')
rs=$(k get pods -l app=signer -o jsonpath='{range .items[*]}{.metadata.deletionTimestamp}{"|"}{.status.containerStatuses[0].restartCount}{"\n"}{end}' | awk -F'|' '$1==""{printf "%s ", $2}')
if eq "$st" "2|2|2" && [[ ! "$rs" =~ [1-9] ]]; then ok "signer ke 2 naye Pods Ready, koi restart nahi."
else bad "signer theek se nahi chal raha (updated|ready|total = $st, restarts: ${rs:-?})." "kubectl -n lab60 get pods; crash wale Pod ke logs padho."; fi
P=$(newest_pod lab60 app=signer)
if [[ -z "$P" ]]; then bad "Koi chalta signer Pod nahi mila." "kubectl -n lab60 get pods"; summary; fi
if k logs "$P" 2>/dev/null | grep -q "signer ready"; then ok "Pod $P ne key padh li (signer ready)."
else bad "Pod $P ke logs mein 'signer ready' nahi." "kubectl -n lab60 logs $P"; fi
perm=$(k exec "$P" -- stat -Lc '%a %g' /etc/tls/tls.key 2>/dev/null)
mode=${perm%% *}; grp=${perm##* }
if [[ -z "$perm" ]]; then bad "Pod ke andar key file ki permission nahi padh paaye." "kubectl -n lab60 exec $P -- ls -ln /etc/tls/..data/"
else
  if [[ "${mode: -1}" =~ [4567] ]]; then bad "Key file sab users padh sakte hain (mode $mode)." "Audit chahta tha ki key sirf app padhe. 0444 se koi bhi padh leta hai. Group se padhne do: fsGroup."
  else ok "Key file 'others' ke liye band hai (mode $mode)."; fi
  if [[ "$grp" == "0" ]]; then bad "Key file ka group 0 (root) hai." "App ko root group dena bhi root jaisa hai. fsGroup se file ka group app ka group banao."
  else ok "Key file ka group $grp hai (root nahi)."; fi
fi
summary
