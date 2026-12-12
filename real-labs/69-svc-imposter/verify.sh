#!/usr/bin/env bash
set -uo pipefail
source "$(dirname "$0")/../lib/verify.sh"
cd "$(dirname "$0")"
k() { kubectl -n lab69 "$@"; }
need_ns lab69
title 69-svc-imposter
# Har Pod: naam, ip=, job= (label), owner=Kind/naam, phase, del= (jsonpath mein array index mat do: client ki command chhoti hai)
rows=$(k get pods -o jsonpath='{range .items[*]}{.metadata.name} ip={.status.podIP} job={.metadata.labels.job} owner={.metadata.ownerReferences[0].kind}/{.metadata.ownerReferences[0].name} {.status.phase} del={.metadata.deletionTimestamp}{"\n"}{end}' 2>/dev/null)
api_ips=$(echo "$rows" | awk '$4 ~ /^owner=ReplicaSet\/pay-api-/ && $5=="Running" && $6=="del=" {print substr($2,4)}' | sort | tr '\n' ' ')
ep_ips=$(k get endpointslices -l kubernetes.io/service-name=pay-api -o jsonpath='{range .items[*].endpoints[*]}{.addresses[0]}{"\n"}{end}' 2>/dev/null | sort | tr '\n' ' ')
if [[ -n "$api_ips" ]] && eq "$ep_ips" "$api_ips"; then ok "pay-api Service ke peeche sirf pay-api ke Pods: ${ep_ips}"
elif [[ -z "$ep_ips" ]]; then bad "pay-api Service ke peeche koi Pod nahi (Endpoints khaali)." "Service selector badla? Pehle Pods par naya label, phir selector. Ya selector wapas app=pay-api karo."
else bad "Service ke peeche ajnabi IP hain: ${ep_ips}(pay-api ke: ${api_ips})." "kubectl -n lab69 get pods -l app=pay-api -o wide: kaun sa Pod pay-api nahi hai, phir bhi label app=pay-api hai?"; fi
fails=0; for i in $(seq 20); do c=$(k exec client -- curl -s -o /dev/null -w '%{http_code}' --max-time 3 http://pay-api/pay 2>/dev/null); [[ "$c" = 200 ]] || fails=$((fails+1)); done
if eq "$fails" 0; then ok "20/20 calls 200."
else bad "20 mein se $fails calls fail." "kubectl -n lab69 exec client -- curl -sS http://pay-api/pay chala kar error dekho, phir Endpoints."; fi
workers=$(echo "$rows" | awk '$3=="job=backfill" && $5=="Running" && $6=="del="')
nw=$(echo -n "$workers" | grep -c . ); orphan=$(echo "$workers" | awk 'NF && $4 !~ /^owner=ReplicaSet\//' | grep -c .)
if eq "$nw" 1 && eq "$orphan" 0; then ok "Backfill chal raha hai: ek worker, Deployment ke under."
elif eq "$nw" 0; then bad "Backfill ruk gaya (koi worker nahi chal raha)." "Data team ko backfill kal subah tak chahiye. Band karna fix nahi: use apna label do aur chalne do."
elif ge "$nw" 2; then bad "Backfill ke $nw workers chal rahe hain." "Ek Pod bina maalik ke reh gaya (label haath se badla, ya --cascade=orphan). Same rows do baar bharenge. Faltu Pod hatao: kubectl -n lab69 get pods --show-labels"
else bad "Backfill Pod ka koi maalik (ReplicaSet) nahi." "Bina maalik ka Pod crash hone par wapas nahi aayega. Deployment se chalao."; fi
if k diff -f pay-backfill.yaml >/dev/null 2>&1; then ok "pay-backfill.yaml (data team ki file) aur live ek jaise."
else bad "pay-backfill.yaml aur live alag hain." "Fix file mein karo aur usi se apply karo; warna agla deploy galti wapas laayega. kubectl diff -f pay-backfill.yaml"; fi
ready=$(jp lab69 deploy/pay-api '{.status.readyReplicas}')
if eq "$ready" 2; then ok "pay-api 2/2 Ready."
else bad "pay-api ${ready:-0}/2 Ready." "kubectl -n lab69 get pods -l app=pay-api"; fi
# Backfill ka koi ReplicaSet pay-api ke under? (orphan delete ke baad pay-api use apna leta hai)
adopted=$(k get rs -l job=backfill -o jsonpath='{range .items[*]}{.metadata.name}={.metadata.ownerReferences[0].name}{" "}{end}' 2>/dev/null | tr ' ' '\n' | awk -F= '$2=="pay-api"{print $1}' | tr '\n' ' ')
if [[ -z "$adopted" ]]; then ok "pay-api ki rollout history saaf (backfill ka koi ReplicaSet uske under nahi)."
else bad "pay-api ne backfill ka ReplicaSet apna liya: ${adopted}" "Labels app=pay-api milte the, toh orphan RS pay-api ki history mein chala gaya. Agla 'rollout undo deploy/pay-api' pay-api ko backfill bana dega. kubectl -n lab69 rollout history deploy/pay-api; phir kubectl -n lab69 delete rs ${adopted%% *}"; fi
summary
