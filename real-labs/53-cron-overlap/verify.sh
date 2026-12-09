#!/usr/bin/env bash
set -uo pipefail
source "$(dirname "$0")/../lib/verify.sh"
k() { kubectl -n lab53 "$@"; }
need_ns lab53
title 53-cron-overlap
if ! k get cronjob payout-batch >/dev/null 2>&1; then
  bad "CronJob payout-batch gayab hai." "Merchants ka paisa isi se jaata hai. Policy theek karke wapas lagao: kubectl apply -f payout-batch.yaml"
  summary
fi
sus=$(jp lab53 cronjob/payout-batch '{.spec.suspend}')
[[ "$sus" != true ]] && ok "CronJob chal raha hai (suspend nahi)." \
  || bad "CronJob suspend hai: koi payout nahi jaa raha." "Suspend se double rukta hai, par merchants ka paisa bhi. suspend: false karo, aur policy badlo."
pol=$(jp lab53 cronjob/payout-batch '{.spec.concurrencyPolicy}')
case "$pol" in
  Forbid)  ok "Concurrency Policy Forbid hai: ek waqt par ek hi payout Job." ;;
  Replace) bad "Concurrency Policy Replace hai." "Replace chalte Job ko maar kar naya chalata hai. Job ko 90s chahiye, schedule 60s ka: koi Job bank tak pahunchega hi nahi. Pichhla Job chal raha ho toh naya Job ruk kar chalna chahiye." ;;
  *)       bad "Concurrency Policy ${pol:-Allow} hai: pichhla Job chal raha ho tab bhi naya shuru hota hai." "kubectl get jobs mein do Jobs ek saath Running dekho. Policy aisi chuno jo pichhle Job ke chalte naya Job na banaye." ;;
esac
dl=$(jp lab53 cronjob/payout-batch '{.spec.jobTemplate.spec.activeDeadlineSeconds}')
if [[ -n "$dl" ]] && (( dl < 93 )); then
  bad "activeDeadlineSeconds $dl hai: Job bank tak pahunchne se pehle mar jaata hai." "Payout ~93s leta hai. Deadline hatao, ya usse kaafi upar rakho."
fi
# Fix kab laga? CronJob mein user ka aakhri badlaav (status wale entries chhod kar).
fix=$(k get cronjob payout-batch -o jsonpath='{range .metadata.managedFields[*]}{.subresource}{"|"}{.time}{"\n"}{end}' | awk -F'|' '$1 == "" {print $2}' | sort | tail -1)
fixs=$(date -d "$fix" +%s 2>/dev/null || echo 0)
# Pod ka naam payout-batch-<minute>-xxxxx: <minute> x 60 = Job ka scheduled time. Fix ke baad wale Jobs hi gino.
after() { local m=${1#payout-batch-}; m=${m%%-*}; [[ "$m" =~ ^[0-9]+$ ]] && (( m * 60 > fixs )); }
logs=$(k logs deploy/ledger-db 2>/dev/null)
paid=0; double=0
while read -r line; do
  if [[ "$line" =~ ^PAID\ batch\ [0-9]+\ by\ (payout-batch-[0-9]+-[a-z0-9]+)$ ]]; then after "${BASH_REMATCH[1]}" && paid=$((paid + 1))
  elif [[ "$line" =~ ab\ (payout-batch-[0-9]+-[a-z0-9]+)\ ne\ phir ]]; then after "${BASH_REMATCH[1]}" && double=$((double + 1)); fi
done <<<"$logs"
if (( double > 0 )); then
  bad "CronJob ke aakhri badlaav ke baad bhi $double DOUBLE PAY hua." "Policy dobara dekho. kubectl -n lab53 logs deploy/ledger-db mein naye Jobs ke naam padho."
elif (( paid == 0 )); then
  bad "CronJob ke aakhri badlaav ke baad abhi tak koi naya batch pay nahi hua." "Ek Job ~93s chalta hai. 3-4 minute ruko, phir ./verify.sh dobara. Phir bhi na ho toh: kubectl -n lab53 get jobs"
else
  ok "Fix ke baad $paid naya batch ek hi baar pay hua, koi DOUBLE PAY nahi."
fi
summary
