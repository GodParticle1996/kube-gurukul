#!/usr/bin/env bash
set -uo pipefail
source "$(dirname "$0")/../lib/verify.sh"
k() { kubectl -n lab61 "$@"; }
need_ns lab61
title 61-indexed-job
if ! k get job settle >/dev/null 2>&1; then bad "settle Job nahi mili." "kubectl apply -f settle.yaml"; summary; fi
hdr=$(jp lab61 cm/bank-files '{.data.bank-1\.csv}' | head -1)
if eq "$hdr" "TXN;AMT;CUR"; then ok "bank-1 ki file waisi hi hai (woh bank ka data hai, hum nahi badalte)."
else bad "bank-1 ki file badal di gayi (header: ${hdr:-khaali})." "bank-1 ka data bank bhejta hai. Aaj raat tum use theek nahi kar sakte. Job ko aisa banao ki ek bank ki galti baaki 9 ko na roke. Pehle file wapas: kubectl apply -f setup.yaml"; fi
spec=$(jp lab61 job/settle '{.spec.completionMode}|{.spec.completions}')
if eq "$spec" "Indexed|10"; then ok "Job ab bhi 10 shards wali Indexed Job hai."
else bad "Job ka shape badla (completionMode|completions = $spec)." "10 banks = 10 shards. completionMode Indexed aur completions 10 rakho."; fi
pi=$(jp lab61 job/settle '{.spec.backoffLimitPerIndex}')
if [[ -z "$pi" ]]; then
  bl=$(jp lab61 job/settle '{.spec.backoffLimit}')
  bad "Job ka retry budget ab bhi poori Job ka ek hai (backoffLimit ${bl:-6}, backoffLimitPerIndex nahi)." "backoffLimit badhane se shard 1 baar-baar fail hota rahega, aur budget khatam hote hi chalte shards phir band. Har shard ka apna budget: backoffLimitPerIndex."
  summary
fi
ok "Har shard ka apna retry budget: backoffLimitPerIndex $pi."
st=""
for i in $(seq 1 60); do
  st=$(jp lab61 job/settle '{range .status.conditions[?(@.status=="True")]}{.type}{" "}{end}')
  [[ "$st" == *Failed* || "$st" == *Complete* ]] && break
  sleep 4
done
done_ix=$(jp lab61 job/settle '{.status.completedIndexes}'); fail_ix=$(jp lab61 job/settle '{.status.failedIndexes}')
if [[ "$st" != *Failed* && "$st" != *Complete* ]]; then bad "settle Job 4 minute mein khatam nahi hui (completed: ${done_ix:-koi nahi})." "kubectl -n lab61 get pods; kubectl -n lab61 describe job settle"
elif eq "$done_ix" "0,2-9" && eq "$fail_ix" "1"; then ok "9 banks ki files bani (Completed Indexes: $done_ix). Sirf shard $fail_ix fail."
else bad "Shards ka nateeja sahi nahi (completed: ${done_ix:-koi nahi}, failed: ${fail_ix:-koi nahi})." "Chahiye: 0,2-9 poore aur sirf 1 fail. maxFailedIndexes bahut chhota (0) ho toh pehli failure par hi saari Job ruk jaati hai."; fi
n1=$(k get pods -l job-name=settle,batch.kubernetes.io/job-completion-index=1 --no-headers 2>/dev/null | wc -l)
if jp lab61 job/settle '{.spec.podFailurePolicy.rules[*].action}' | grep -q FailIndex; then ok "Exit 42 par shard turant band (FailIndex): shard 1 ke $n1 Pod(s)."
else bad "Shard 1 ke $n1 Pods chale: exit 42 (kharab file) par bhi retry hua, jo bekaar hai." "podFailurePolicy mein rule: action FailIndex, onExitCodes In [42]. Phir Job delete karke dobara apply."; fi
summary
