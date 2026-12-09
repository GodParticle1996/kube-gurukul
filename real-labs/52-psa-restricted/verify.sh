#!/usr/bin/env bash
set -uo pipefail
source "$(dirname "$0")/../lib/verify.sh"
k() { kubectl -n lab52 "$@"; }
need_ns lab52
title 52-psa-restricted
enf=$(kubectl get ns lab52 -o jsonpath='{.metadata.labels.pod-security\.kubernetes\.io/enforce}' 2>/dev/null)
wrn=$(kubectl get ns lab52 -o jsonpath='{.metadata.labels.pod-security\.kubernetes\.io/warn}' 2>/dev/null)
[[ "$enf" == restricted && "$wrn" == restricted ]] && ok "Namespace ke Pod Security labels wahi hain (enforce=restricted, warn=restricted)." \
  || bad "Namespace ke labels badle hain (enforce=${enf:-<none>}, warn=${wrn:-<none>})." "Labels security team ke hain. Wapas lagao: kubectl label ns lab52 pod-security.kubernetes.io/enforce=restricted pod-security.kubernetes.io/warn=restricted --overwrite. Phir apni file theek karo."
# Template restricted ke andar hai? Server dry run Warning se batata hai (label wahi rehta hai).
warn=$(k get deploy pay-api -o yaml 2>/dev/null | kubectl apply --dry-run=server -f - 2>&1 | grep -o 'would violate PodSecurity.*' || true)
[[ -z "$warn" ]] && ok "Deployment ka template restricted ke andar hai." \
  || bad "Template abhi bhi restricted ke bahar hai." "ReplicaSet ke FailedCreate message mein list hai. File mein securityContext likho: Pod level par runAsNonRoot, runAsUser, seccompProfile; container level par allowPrivilegeEscalation false aur capabilities drop ALL."
k rollout status deploy/pay-api --timeout=90s >/dev/null 2>&1
status=$(jp lab52 deploy/pay-api '{.spec.replicas}|{.status.updatedReplicas}|{.status.availableReplicas}|{.status.replicas}')
IFS='|' read -r want upd avl tot <<<"$status"
if eq "$status" "2|2|2|2"; then ok "Rollout poora: dono Pods naye aur Ready."
else
  cfg=$(k get pods -l app=pay-api -o jsonpath='{.items[*].status.containerStatuses[0].state.waiting.message}' 2>/dev/null)
  if contains "$cfg" "image will run as root"; then
    bad "Pod bana par container shuru nahi hua (CreateContainerConfigError)." "runAsNonRoot likha hai, par user nahi diya. Image root se chalti hai. runAsUser bhi do (jaise 10001)."
  else
    bad "Rollout poora nahi: chahiye ${want:-0}, naye Pods ${upd:-0}, Ready ${avl:-0}, kul Pods ${tot:-0}." "Pods na hon toh ReplicaSet ko describe karo: FailedCreate ka message batata hai kaun rok raha hai."
  fi
fi
# Band ho rahe (Terminating) purane Pods mat gino: rollout ke baad woh kuch second dikhte hain.
uids=""
while IFS='|' read -r name gone; do
  [[ -n "$name" && -z "$gone" ]] && uids="$uids $(k logs "$name" 2>/dev/null | grep -o 'uid [0-9]*' | head -1 | awk '{print $2}')"
done < <(k get pods -l app=pay-api -o jsonpath='{range .items[*]}{.metadata.name}{"|"}{.metadata.deletionTimestamp}{"\n"}{end}')
if [[ -z "${uids// /}" ]]; then bad "Chalte Pods ke logs mein uid nahi mila." "Pehle rollout poora karo, phir verify dobara chalao."
elif [[ " $uids " == *" 0 "* ]]; then bad "Koi Pod root (uid 0) se chal raha hai." "runAsUser 0 ke alawa koi number do, jaise 10001."
else ok "pay-api root nahi chal raha (uid:$uids)."; fi
summary
