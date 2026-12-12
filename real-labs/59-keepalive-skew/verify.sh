#!/usr/bin/env bash
set -uo pipefail
source "$(dirname "$0")/../lib/verify.sh"
k() { kubectl -n lab59 "$@"; }
need_ns lab59
title 59-keepalive-skew
max=$(jp lab59 deploy/pay-api '{.spec.template.spec.containers[0].env[?(@.name=="MAX_REQUESTS_PER_CONN")].value}')
if [[ "$max" =~ ^[0-9]+$ ]] && (( max >= 10 && max <= 200 )); then ok "pay-api connection ki had: MAX_REQUESTS_PER_CONN=$max."
elif [[ "$max" =~ ^[0-9]+$ ]] && (( max > 0 && max < 10 )); then bad "MAX_REQUESTS_PER_CONN=$max bahut chhota hai." "Lagbhag har request par naya TCP connection: latency aur CPU badhega. 50-100 jaisa number rakho."
elif [[ "$max" =~ ^[0-9]+$ ]] && (( max > 200 )); then bad "MAX_REQUESTS_PER_CONN=$max bahut bada hai." "Is lab mein har connection par ~10 requests/s aati hain. $max requests = ek connection $((max / 10)) second tak chalta hai, toh naye Pods tak traffic der se pahunchega. 50-100 rakho."
else bad "pay-api par connection ki koi had nahi (MAX_REQUESTS_PER_CONN=${max:-khaali})." "Naye aur purane Pod ke logs milao: khule connections kitne? Service sirf naye connection ko baant-ti hai. File ke upar server ki settings padho."; fi
k rollout status deploy/pay-api --timeout=120s >/dev/null 2>&1
rep=$(jp lab59 deploy/pay-api '{.spec.replicas}')
st=$(jp lab59 deploy/pay-api '{.status.updatedReplicas}|{.status.readyReplicas}|{.status.replicas}')
if eq "$st" "$rep|$rep|$rep" && ge "$rep" 6; then ok "pay-api ke $rep Pods naye aur Ready."
else bad "pay-api rollout poora nahi, ya Pods 6 se kam (chahiye ≥6, updated|ready|total = $st)." "kubectl -n lab59 rollout status deploy/pay-api"; fi
# Drill: 2 Pods aur badhao, dekho naye Pods ko checkout se traffic milta hai ya nahi. Phir ginti wapas.
before=$(k get pods -l app=pay-api -o jsonpath='{.items[*].metadata.name}')
# Ctrl-C ho jaaye toh bhi ginti wapas $rep (warna agli baar 8 ko hi normal maan leta).
trap 'k scale deploy/pay-api --replicas="$rep" >/dev/null 2>&1' INT TERM EXIT
k scale deploy/pay-api --replicas=$((rep + 2)) >/dev/null
k rollout status deploy/pay-api --timeout=90s >/dev/null 2>&1
new=$(k get pods -l app=pay-api -o jsonpath='{.items[*].metadata.name}' | tr ' ' '\n' | grep -vxF -f <(tr ' ' '\n' <<<"$before") || true)
hit=""
for i in $(seq 1 8); do
  sleep 5
  logs=$(k logs deploy/checkout --since=15s 2>/dev/null)
  for p in $new; do grep -qE "$p=[1-9]" <<<"$logs" && hit="$hit $p"; done
  [[ -n "$hit" ]] && break
done
k scale deploy/pay-api --replicas="$rep" >/dev/null
trap - INT TERM EXIT
[[ -n "$hit" ]] && ok "Drill: 2 Pods badhaye, naye Pod(s)$hit ko checkout se traffic mila. Phir ginti wapas $rep." \
  || bad "Drill: 2 Pods badhaye, par 40 second mein naye Pods ($(echo $new)) ko checkout se ek bhi request nahi." "Restart se ek baar baat jaata hai, par naye Pods phir khaali. Connection ki had (MAX_REQUESTS_PER_CONN) pay-api par lagao."
summary
