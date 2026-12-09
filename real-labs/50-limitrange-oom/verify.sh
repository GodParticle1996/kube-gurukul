#!/usr/bin/env bash
set -uo pipefail
source "$(dirname "$0")/../lib/verify.sh"
k() { kubectl -n lab50 "$@"; }
need_ns lab50
title 50-limitrange-oom
k get limitrange platform-defaults >/dev/null 2>&1 && ok "Platform team ki LimitRange (platform-defaults) abhi bhi hai." \
  || bad "LimitRange platform-defaults gayab hai." "LimitRange platform team ki hai, aur baaki teams ki defaults bhi wahi deti hai. Use wapas lagao (kubectl apply -f platform-defaults.yaml) aur apne Deployment mein resources likho."
ver=$(jp lab50 deploy/risk-scorer '{.spec.template.spec.containers[0].env[?(@.name=="MODEL_VERSION")].value}')
eq "$ver" v8 && ok "Deployment v8 par hai." || bad "Deployment v8 par nahi hai (MODEL_VERSION=$ver)." "Release v8 hi chahiye. rollout undo se v7 ke naye Pods ko bhi wahi default limit milegi."
lim=$(jp lab50 deploy/risk-scorer '{.spec.template.spec.containers[0].resources.limits.memory}')
req=$(jp lab50 deploy/risk-scorer '{.spec.template.spec.containers[0].resources.requests.memory}')
if [[ -z "$lim" ]]; then
  bad "Deployment mein memory limit likhi hi nahi hai." "Jo container limit nahi likhta, use LimitRange ki default (128Mi) milti hai. Model ~220Mi leta hai. Purane Pod ko kubectl top pod se naapo, phir limit likho."
elif (( $(to_mib "$lim") < 256 )); then
  bad "Memory limit $lim hai. Model ke liye kam hai." "Purana Pod kubectl top pod mein ~220Mi dikhata hai. Limit usse upar rakho, kuch jagah chhod kar (jaise 384Mi)."
else
  ok "Deployment mein apni memory limit likhi hai ($lim)."
fi
if [[ -n "$req" ]] && (( $(to_mib "$req") >= 200 )); then ok "Memory request ($req) asli use ke paas hai."
elif [[ -n "$req" ]]; then bad "Memory request $req hai. Model ~220Mi leta hai." "Request scheduler ke liye hai: node par itni jagah pakki chahiye. Asli use ke paas rakho (jaise 256Mi)."
elif [[ -n "$lim" ]]; then ok "Request nahi likhi, isliye request = limit ($lim)."
else bad "Memory request bhi nahi likhi." "Request na likho toh LimitRange 64Mi daal deti hai. Asli use ke paas rakho (jaise 256Mi)."; fi
k rollout status deploy/risk-scorer --timeout=90s >/dev/null 2>&1
status=$(jp lab50 deploy/risk-scorer '{.spec.replicas}|{.status.updatedReplicas}|{.status.availableReplicas}|{.status.replicas}')
IFS='|' read -r want upd avl tot <<<"$status"
eq "$status" "2|2|2|2" && ok "Rollout poora: dono Pods naye aur Ready." \
  || bad "Rollout poora nahi: chahiye ${want:-0}, naye Pods ${upd:-0}, Ready ${avl:-0}, kul Pods ${tot:-0}." "Naye Pod ka describe dekho: Last State, Reason aur Limits."
oom=0
# Band ho rahe (terminating) Pods mat gino: rollout ke baad purane Pods kuch second tak dikhte hain.
while IFS='|' read -r name gone reason; do
  [[ -n "$name" && -z "$gone" && "$reason" == OOMKilled ]] && oom=1
done < <(k get pods -l app=risk-scorer -o jsonpath='{range .items[*]}{.metadata.name}{"|"}{.metadata.deletionTimestamp}{"|"}{.status.containerStatuses[0].lastState.terminated.reason}{"\n"}{end}')
(( oom == 0 )) && ok "Kisi Pod ka pichhla container OOMKilled nahi hai." \
  || bad "Kisi Pod ka pichhla container OOMKilled hua." "Limit abhi bhi model se chhoti hai, ya purana Pod abhi gaya nahi. Thoda ruk kar verify dobara chalao."
summary
