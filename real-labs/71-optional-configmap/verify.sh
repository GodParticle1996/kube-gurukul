#!/usr/bin/env bash
set -uo pipefail
source "$(dirname "$0")/../lib/verify.sh"
cd "$(dirname "$0")"
k() { kubectl -n lab71 "$@"; }
need_ns lab71
title 71-optional-configmap
if [[ -z "$(jp lab71 deploy/pay-fee '{.metadata.uid}')" ]]; then bad "Deployment pay-fee hai hi nahi." "kubectl apply -f pay-fee.yaml"; summary; fi
ref=$(jp lab71 deploy/pay-fee '{.spec.template.spec.containers[0].envFrom[0].configMapRef.name}')
opt=$(jp lab71 deploy/pay-fee '{.spec.template.spec.containers[0].envFrom[0].configMapRef.optional}')
if eq "$ref" fee-config-v2; then ok "pay-fee ab fee-config-v2 se settings leta hai."
else bad "pay-fee abhi '${ref:-kuch nahi}' maang raha hai." "kubectl -n lab71 get cm: Finance ka plan kis ConfigMap mein hai? Naam pay-fee.yaml mein theek karo."; fi
if [[ "$opt" != true ]]; then ok "optional: true hata (config gayab hui toh Pod start hi nahi hoga)."
else bad "optional: true abhi bhi laga hai." "Zaroori config optional ho toh gayab hone par koi error nahi aata: yahi incident tha. optional hatao (ya false)."; fi
envs=$(jp lab71 deploy/pay-fee '{.spec.template.spec.containers[0].env[*].name}')
if contains " $envs " " FEE_"; then bad "Deployment mein FEE_* env seedha set hai: $envs" "set env se jugaad CI ke agle deploy par ulta pad sakta hai, aur ConfigMap ki values chhup jaati hain. kubectl -n lab71 set env deploy/pay-fee FEE_PCT- FEE_MAX_PAISE-"
else ok "Fee settings sirf ConfigMap se (koi set env jugaad nahi)."; fi
if k diff -f pay-fee.yaml >/dev/null 2>&1; then ok "pay-fee.yaml (CI wali file) aur live ek jaise."
else bad "pay-fee.yaml aur live alag hain." "Fix file mein karo aur kubectl apply -f pay-fee.yaml chalao."; fi
k rollout status deploy/pay-fee --timeout=60s >/dev/null 2>&1
total=$(jp lab71 deploy/pay-fee '{.status.replicas}'); upd=$(jp lab71 deploy/pay-fee '{.status.updatedReplicas}'); av=$(jp lab71 deploy/pay-fee '{.status.availableReplicas}')
if eq "$total" 1 && eq "$upd" 1 && eq "$av" 1; then ok "Rollout poora: ek naya Pod chal raha hai."
else bad "Rollout poora nahi (Pods: ${total:-0}, naye: ${upd:-0}, chalte: ${av:-0})." "kubectl -n lab71 get pods; atke Pod ka describe dekho (CreateContainerConfigError = ConfigMap ka naam galat)."; fi
if k get cm fee-config >/dev/null 2>&1; then bad "Purane naam ka ConfigMap fee-config bana hua hai." "Ab config do jagah: agla badlaav ek mein hoga, doosre mein nahi. kubectl -n lab71 delete cm fee-config"
else ok "Config ek hi jagah (fee-config-v2)."; fi
for i in 1 2 3 4 5; do q=$(k exec client -- curl -s --max-time 5 "http://pay-fee/quote?amount=5000000" 2>/dev/null) && [[ -n "$q" ]] && break; sleep 2; done
if contains "$q" '"fee": 50000}'; then ok "₹50,000 par fee 50000 paise (₹500 cap): naya plan live."
else bad "Quote: ${q:-jawab nahi}" "Env sirf Pod start par aate hain. Naya Pod bana? kubectl -n lab71 logs deploy/pay-fee"; fi
summary
