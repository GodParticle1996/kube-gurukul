#!/usr/bin/env bash
set -uo pipefail
source "$(dirname "$0")/../lib/verify.sh"
k() { kubectl -n lab54 "$@"; }
need_ns lab54
title 54-ephemeral-evict
lim=$(jp lab54 deploy/receipt-api '{.spec.template.spec.containers[0].resources.limits.ephemeral-storage}')
[[ -n "$lim" ]] && ok "Disk ki had (ephemeral-storage limit $lim) abhi bhi likhi hai." \
  || bad "ephemeral-storage limit hata di gayi." "Had platform team ka rule hai. Had na ho toh file badhti rahegi aur node ki disk bharegi. Limit wapas likho (100Mi), aur logs ka raasta badlo."
dest=$(jp lab54 deploy/receipt-api '{.spec.template.spec.containers[0].env[?(@.name=="LOG_FILE")].value}')
case "$dest" in
  /dev/stdout|/dev/stderr) ok "Logs stdout par jaate hain (LOG_FILE=$dest)." ;;
  /dev/null) bad "LOG_FILE=/dev/null: logs gayab." "Disk bachi, par receipts ke logs ab kahin nahi. stdout par bhejo: kubelet unhe rotate karta hai." ;;
  *) bad "Logs abhi bhi file mein jaate hain (${dest:-/var/log/receipt/app.log})." "Error wale Pod ko describe karo, phir chalte Pod mein du -sh /var/log/receipt. App ke code mein LOG_FILE dekho." ;;
esac
k rollout status deploy/receipt-api --timeout=60s >/dev/null 2>&1
st=$(jp lab54 deploy/receipt-api '{.spec.replicas}|{.status.updatedReplicas}|{.status.availableReplicas}|{.status.replicas}')
eq "$st" "2|2|2|2" && ok "Rollout poora: 2 naye Pods Ready." || bad "Rollout poora nahi (chahiye|naye|Ready|kul = $st)." "kubectl -n lab54 get pods dekho."
# Deployment ka abhi wala ReplicaSet (uska revision Deployment ke revision jaisa)
rev=$(jp lab54 deploy/receipt-api '{.metadata.annotations.deployment\.kubernetes\.io/revision}')
cur=$(k get rs -l app=receipt-api -o jsonpath='{range .items[*]}{.metadata.name}{"|"}{.metadata.annotations.deployment\.kubernetes\.io/revision}{"\n"}{end}' | awk -F'|' -v r="$rev" '$2 == r {print $1}')
h=${cur##*-}
evicted=$(k get pods -l "app=receipt-api,pod-template-hash=$h" -o jsonpath='{range .items[*]}{.status.reason}{"\n"}{end}' | grep -c Evicted)
oldest=$(k get pods -l "app=receipt-api,pod-template-hash=$h" --field-selector=status.phase=Running -o jsonpath='{range .items[*]}{.status.startTime}{"\n"}{end}' | sort | head -1)
age=0; [[ -n "$oldest" ]] && age=$(( $(date +%s) - $(date -d "$oldest" +%s) ))
if (( evicted > 0 )); then
  bad "Naye ReplicaSet ($cur) ke $evicted Pod Evicted hue." "Naya Error Pod describe karo: Message batata hai kaunsi had tooti."
elif (( age < 90 )); then
  bad "Naye Pods sirf ${age}s purane hain. Abhi pakka nahi." "Purane Pods ~1 minute mein Evict hote the. 2 minute ruko, phir ./verify.sh dobara."
else
  ok "Naye Pods ${age}s se chal rahe hain, koi Evicted nahi."
fi
summary
