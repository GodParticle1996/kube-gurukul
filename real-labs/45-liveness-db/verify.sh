#!/usr/bin/env bash
set -uo pipefail
source "$(dirname "$0")/../lib/verify.sh"
k() { kubectl -n lab45 "$@"; }
need_ns lab45
title 45-liveness-db
cd "$(dirname "$0")"
k rollout status deploy/pay-api --timeout=120s >/dev/null 2>&1
code=$(jp lab45 cm/pay-api-code '{.data.app\.py}')
contains "$code" 'if not db_ok():' && contains "$code" 'self.path == "/livez"' && ok "App ka code (app.py) wahi hai." \
  || bad "app.py badla hua hai." "Code nahi, probes badlo. Code wapas: kubectl -n lab45 create configmap pay-api-code --from-file=app.py --dry-run=client -o yaml | kubectl apply -f -"
status=$(jp lab45 deploy/pay-api '{.spec.replicas}|{.status.updatedReplicas}|{.status.readyReplicas}|{.status.replicas}')
eq "$status" "2|2|2|2" && ok "pay-api ke 2 Pods Ready hain." || bad "pay-api ke 2 Pods Ready nahi (replicas|updated|ready|total = $status)." "kubectl -n lab45 get pods aur rollout status dekho."
lp=$(jp lab45 deploy/pay-api '{.spec.template.spec.containers[0].livenessProbe.httpGet.path}{.spec.template.spec.containers[0].livenessProbe.tcpSocket.port}')
rp=$(jp lab45 deploy/pay-api '{.spec.template.spec.containers[0].readinessProbe.httpGet.path}')
if [[ -z "$lp" ]]; then bad "Liveness probe hi nahi hai." "Liveness atke (deadlock) process ko restart karta hai. Use rakho, bas sahi sawaal poochho."
elif [[ "$lp" == /livez || "$lp" == 8080 ]]; then ok "Liveness sirf process dekhta hai ($lp)."
else bad "Liveness abhi bhi $lp poochhta hai." "app.py padho: kaunsa endpoint DB aur warm-up nahi dekhta?"; fi
[[ "$rp" == /health || "$rp" == / ]] && ok "Readiness $rp par hai: DB band ya warm-up mein traffic rukta hai." \
  || bad "Readiness ${rp:-<nahi>} par hai." "Readiness ko warm-up aur DB dekhne chahiye, warna thande Pods ko traffic milega."
echo "  DB failover drill (60s) chal rahi hai, ~70s lagenge..."
out=$(./db-failover.sh 60 2>&1)
echo "$out" | sed 's/^/     /'
b=$(echo "$out" | sed -n 's/.*pehle \[ \(.*\)\] ab.*/\1/p'); a=$(echo "$out" | sed -n 's/.* ab \[ \(.*\)\]/\1/p')
down=$(echo "$out" | sed -n 's/^Payments band rahe: \([0-9]*\)s.*/\1/p')
sum() { local t=0 n; for n in $1; do t=$(( t + n )); done; echo $t; }
[[ -n "$b" && -n "$a" ]] && (( $(sum "$b") == $(sum "$a") )) && ok "Drill mein koi restart nahi." || bad "Drill mein pay-api restart hua ($b → $a)." "Liveness DB band hone par fail na ho."
[[ -n "$down" ]] && (( down <= 68 )) && ok "Payments bas DB jitni der band rahe (${down}s)." || bad "Payments ${down:-?}s band rahe, DB sirf 60s." "Restart ke baad 45s warm-up lagta hai. Restart rokna hoga."
summary
