#!/usr/bin/env bash
set -uo pipefail
source "$(dirname "$0")/../lib/verify.sh"
cd "$(dirname "$0")"
k() { kubectl -n lab58 "$@"; }
need_ns lab58
title 58-hpa-replicas
hpa=$(jp lab58 hpa/pay-api '{.spec.minReplicas}|{.spec.maxReplicas}|{.spec.scaleTargetRef.name}')
eq "$hpa" "6|10|pay-api" && ok "HPA wahi hai: min 6, max 10." \
  || bad "HPA badla hua hai ($hpa)." "HPA mat chhedo: peak par yahi Pods badhata hai. Dikkat deploy ki file mein hai."
ver=$(jp lab58 deploy/pay-api '{.spec.template.spec.containers[0].env[?(@.name=="VERSION")].value}')
k rollout status deploy/pay-api --timeout=90s >/dev/null 2>&1
st=$(jp lab58 deploy/pay-api '{.status.updatedReplicas}|{.status.readyReplicas}|{.status.replicas}')
if eq "$ver" v3 && eq "$st" "6|6|6"; then ok "v3 live: 6 naye Pods, sab Ready."
else bad "v3 abhi poora live nahi (VERSION=${ver:-?}, updated|ready|total = $st)." "File mein VERSION v3 karo, phir apply. Pehle replicas wali dikkat theek karo."; fi
if [[ -f pay-api.yaml ]] && ! grep -qE '^\s*replicas:' pay-api.yaml; then ok "pay-api.yaml mein replicas nahi: ginti sirf HPA ki."
else bad "pay-api.yaml mein abhi bhi replicas hai." "Har deploy file ka replicas lagata hai, aur HPA ki ginti ulat deta hai. Line hatao."; fi
la=$(jp lab58 deploy/pay-api '{.metadata.annotations.kubectl\.kubernetes\.io/last-applied-configuration}')
if [[ -n "$la" && "$la" != *'"replicas"'* ]]; then ok "kubectl ki yaad (last-applied) mein bhi replicas nahi."
else bad "last-applied mein abhi bhi replicas hai." "kubectl apply view-last-applied deploy/pay-api -n lab58 se dekho. Hatane ke liye: kubectl apply set-last-applied -f pay-api.yaml"; fi
# Drill: agla CI deploy (isi file se) Pods kitne karega? Server par dry-run, kuch badalta nahi.
next=$(kubectl apply -f pay-api.yaml --dry-run=server -o jsonpath='{.spec.replicas}' 2>/dev/null)
ge "${next:-0}" 6 && ok "Drill: agla kubectl apply -f pay-api.yaml Pods ${next} rakhega (6 se kam nahi)." \
  || bad "Drill: agla kubectl apply -f pay-api.yaml Pods ${next:-?} kar dega." "Apply se pehle kubectl diff -f pay-api.yaml chalao. replicas ki line dikhe toh ruko."
# v3 ke deploy mein v2 wala ReplicaSet 6 se neeche gira? (normal rollout: 6→5, kyunki maxUnavailable 25% = 1 Pod. Isliye sirf 4 ya kam ginte hain.)
v2rs=$(k get rs -l app=pay-api -o jsonpath='{range .items[*]}{.metadata.name}|{.spec.template.spec.containers[0].env[0].value}{"\n"}{end}' | awk -F'|' '$2=="v2"{print $1}')
dips=$(k get events --field-selector reason=ScalingReplicaSet -o jsonpath='{range .items[*]}{.message}{"\n"}{end}' | grep -E "Scaled down replica set ${v2rs:-none} from 6 to [1-4]$" || true)
[[ -z "$dips" ]] && ok "v3 ke deploy mein Pods 6 se neeche nahi gire." \
  || bad "v3 ke deploy mein Pods gire: ${dips}" "Seedha replicas hata kar apply kiya? kubectl ki yaad mein replicas tha, toh default 1 laga. ./setup.sh se lab dobara shuru karo; is baar apply se pehle set-last-applied aur diff."
summary
