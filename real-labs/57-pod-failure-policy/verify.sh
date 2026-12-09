#!/usr/bin/env bash
set -uo pipefail
source "$(dirname "$0")/../lib/verify.sh"
k() { kubectl -n lab57 "$@"; }
need_ns lab57
title 57-pod-failure-policy
if ! k get job refund-batch >/dev/null 2>&1; then
  bad "Job refund-batch nahi mili." "Purani Job delete karke nayi file apply karo: kubectl apply -f refund-batch.yaml"; summary; exit
fi
args=$(jp lab57 job/refund-batch '{.spec.template.spec.containers[0].args[0]}')
contains "$args" "exit 42" && ok "Script aur input wahi hain (row 41 abhi bhi galat, exit 42)." \
  || bad "Job ka script badla hua hai." "Script ya input theek karna data team ka kaam hai. Tumhara kaam: Job ko exit 42 ka matlab sikhana."
rp=$(jp lab57 job/refund-batch '{.spec.template.spec.restartPolicy}')
eq "$rp" Never && ok "restartPolicy: Never (har try ek naya Pod, failure gin sakte hain)." \
  || bad "restartPolicy $rp hai." "podFailurePolicy sirf restartPolicy: Never ke saath chalti hai."
bl=$(jp lab57 job/refund-batch '{.spec.backoffLimit}')
ge "$bl" 2 && ok "backoffLimit $bl: bank timeout par Job dobara koshish karegi." \
  || bad "backoffLimit ${bl:-?} hai: bank ke ek timeout par hi poori Job fail ho jaayegi." "Bank timeout (exit 1) asli zindagi mein aksar aata hai, aur dobara chalane se theek ho jaata hai. Retry band mat karo; sirf exit 42 par turant ruko."
# podFailurePolicy ke rules ko exit code par chala kar dekho (Kubernetes jaisa: pehla milta hua rule jeet-ta hai).
rules=$(k get job refund-batch -o jsonpath='{range .spec.podFailurePolicy.rules[*]}{.action}|{.onExitCodes.containerName}|{.onExitCodes.operator}|{.onExitCodes.values}{"\n"}{end}' 2>/dev/null)
action_for() {
  local code=$1 action cname op vals
  while IFS='|' read -r action cname op vals; do
    [[ -z "$action" || -z "$op" ]] && continue
    [[ -n "$cname" && "$cname" != refund ]] && continue
    vals=" $(tr -d '[]' <<<"$vals" | tr ',' ' ') "
    if [[ "$op" == In && "$vals" == *" $code "* ]] || [[ "$op" == NotIn && "$vals" != *" $code "* ]]; then echo "$action"; return; fi
  done <<<"$rules"
  echo Count
}
a42=$(action_for 42); a1=$(action_for 1)
eq "$a42" FailJob && ok "Exit 42 (galat input) par Job turant ruk jaati hai (FailJob)." \
  || bad "Exit 42 par Job turant nahi rukti (action: $a42)." "Job ko batao: container refund ka exit code 42 aaye toh poori Job fail karo. Woh hai spec.podFailurePolicy, action FailJob."
eq "$a1" Count && ok "Exit 1 (bank timeout) par retry hota hai (backoffLimit mein ginti)." \
  || bad "Exit 1 (bank timeout) par action $a1 hai." "Bank timeout dobara chalane se theek hota hai. Use FailJob mat karo. Ignore bhi nahi: tab ginti nahi hoti, aur bank band rahe toh Job hamesha chalti rahegi."
for i in $(seq 1 30); do
  st=$(jp lab57 job/refund-batch '{.status.conditions[?(@.type=="Failed")].reason}'); [[ -n "$st" ]] && break; sleep 2
done
failed=$(jp lab57 job/refund-batch '{.status.failed}')
if eq "$st" PodFailurePolicy && eq "$failed" 1; then ok "Asli run: 1 Pod ke baad hi Job Failed (reason PodFailurePolicy)."
elif [[ -z "$st" ]]; then bad "Job abhi tak khatam nahi hui." "kubectl -n lab57 get pods -w. Agar Pods baar-baar ban rahe hain, toh policy kaam nahi kar rahi."
else bad "Job Failed hui, par reason $st ($failed Pod fail)." "Yeh Failed policy ki wajah se nahi hua. podFailurePolicy wali nayi Job chahiye: purani delete karo, phir file apply karo."; fi
summary
