#!/usr/bin/env bash
# DB failover drill: DB kuch second band (default 30), phir wapas.
# Har 2 second client se payment try. Batata hai payments kitni der band rahe aur pay-api kitni baar restart hua.
# Lambi drill: ./db-failover.sh 90
K="kubectl -n lab45"; DOWN=${1:-30}
# Rollout ke baad purane Pods band hone mein time lete hain. Unke jaane tak ruko, taaki ginti sahi ho.
want=$($K get deploy pay-api -o jsonpath='{.spec.replicas}')
for i in $(seq 1 60); do
  have=$($K get pods -l app=pay-api --no-headers 2>/dev/null | wc -l)
  [ "$have" = "$want" ] && break
  [ "$i" = 1 ] && echo "Purane pay-api Pods band ho rahe hain, ruko..."
  sleep 2
done
before=$($K get pods -l app=pay-api -o jsonpath='{range .items[*]}{.status.containerStatuses[0].restartCount}{" "}{end}')
t0=$(date +%s); back=0; first=; last=; ok=0
$K scale deploy db --replicas=0 >/dev/null
echo "DB band (failover shuru)..."
while :; do
  now=$(( $(date +%s) - t0 ))
  if (( back == 0 && now >= DOWN )); then $K scale deploy db --replicas=1 >/dev/null; back=1; echo "DB wapas aaya (${now}s)."; fi
  if $K exec client -- curl -s -m 2 http://pay-api:8080/ 2>/dev/null | grep -q "payment ok"; then
    (( back == 1 )) && ok=$(( ok + 1 )); (( ok >= 5 )) && break
  else
    [ -z "$first" ] && first=$now; last=$now; ok=0
  fi
  (( now > 300 )) && { echo "pay-api 300s tak wapas nahi aaya"; break; }
  sleep 2
done
echo "Payments band rahe: $(( ${last:-0} - ${first:-0} + 2 ))s (DB sirf ${DOWN}s band tha)."
after=$($K get pods -l app=pay-api -o jsonpath='{range .items[*]}{.status.containerStatuses[0].restartCount}{" "}{end}')
echo "pay-api restarts: pehle [ $before] ab [ $after]"
