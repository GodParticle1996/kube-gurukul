#!/usr/bin/env bash
set -uo pipefail
source "$(dirname "$0")/../lib/verify.sh"
k() { kubectl -n lab56 "$@"; }
need_ns lab56
title 56-readonly-root
ro=$(jp lab56 deploy/web '{.spec.template.spec.containers[0].securityContext.readOnlyRootFilesystem}')
eq "$ro" true && ok "SEC-112 laga hai: readOnlyRootFilesystem: true." \
  || bad "readOnlyRootFilesystem true nahi hai (abhi: ${ro:-khaali})." "Security audit ki shart hai. Hardening hatana fix nahi. nginx ko sirf woh folders likhne do jo use chahiye (logs mein dekho kaunse)."
rel=$(jp lab56 deploy/web '{.spec.template.spec.containers[0].env[?(@.name=="RELEASE")].value}')
eq "$rel" v2 && ok "Deployment v2 par hai." || bad "Deployment v2 par nahi hai (RELEASE=$rel)." "rollout undo se v1 aata hai, aur v1 mein hardening nahi hai. v2 hi chahiye."
k rollout status deploy/web --timeout=90s >/dev/null 2>&1
status=$(jp lab56 deploy/web '{.spec.replicas}|{.status.updatedReplicas}|{.status.availableReplicas}|{.status.replicas}')
IFS='|' read -r want upd avl tot <<<"$status"
eq "$status" "2|2|2|2" && ok "Rollout poora: dono Pods naye aur Ready." \
  || bad "Rollout poora nahi: chahiye ${want:-0}, naye Pods ${upd:-0}, Ready ${avl:-0}, kul Pods ${tot:-0}." "Naye Pod ke logs padho: nginx kaunsa folder ya file nahi likh paa raha?"
# Rollout ke turant baad purane Pods band ho rahe hote hain: 4 baar tak koshish.
for i in 1 2 3 4; do page=$(k exec client -- curl -s -m 5 http://web/ 2>/dev/null); contains "$page" "Welcome to nginx" && break; sleep 2; done
contains "$page" "Welcome to nginx" && ok "Site chal rahi hai: client ko nginx ka page mila." \
  || bad "client ko site ka page nahi mila." "Kahin aisa toh nahi ki volume ne /usr/share/nginx/html ya /etc/nginx ko dhak diya? emptyDir us folder ki asli files chhupa deta hai."
p=$(newest_pod lab56 app=web)
ro=$(jp lab56 deploy/web '{.spec.template.spec.containers[0].securityContext.readOnlyRootFilesystem}')
if [[ "$status" != "2|2|2|2" && "$ro" == true ]]; then
  bad "Saboot abhi nahi: naya Pod chal hi nahi raha." "Pehle rollout poora karo. Phir yeh check dekhega ki image ki files read-only hain."
elif [[ -n "$p" ]]; then
  err=$(k exec "$p" -- touch /usr/share/nginx/html/hack.html 2>&1)
  contains "$err" "Read-only file system" && ok "Image ki files ab bhi read-only hain (Pod $p mein likhna mana)." \
    || bad "Pod $p mein site ki files badli ja sakti hain." "Hardening ka matlab: image ka folder likhne layak na ho. Sirf nginx ke temp aur pid folders par emptyDir lagao, poore / ya html folder par nahi."
else
  bad "Koi chalta hua web Pod nahi mila." "kubectl -n lab56 get pods -l app=web"
fi
summary
