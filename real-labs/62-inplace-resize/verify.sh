#!/usr/bin/env bash
set -uo pipefail
source "$(dirname "$0")/../lib/verify.sh"
k() { kubectl -n lab62 "$@"; }
need_ns lab62
title 62-inplace-resize
start=$(jp lab62 cm/lab62-start '{.data.uid}')
P=$(newest_pod lab62 app=rate-cache)
if [[ -z "$P" ]]; then bad "Abhi koi chalta rate-cache Pod nahi: checkout band (outage)." "File/Deployment badalne se Recreate hua: purana Pod band, naya Pod warm-up karega. Yahi bachana tha. Lab dobara: kubectl delete ns lab62 && ./setup.sh, phir chalte Pod ka resize (--subresource resize)."; summary; fi
uid=$(jp lab62 pod/$P '{.metadata.uid}'); rc=$(jp lab62 pod/$P '{.status.containerStatuses[0].restartCount}')
if eq "$uid" "$start" && eq "$rc" "0"; then ok "rate-cache wahi Pod hai ($P), 0 restarts. Cache bacha."
elif ! eq "$uid" "$start"; then bad "rate-cache ka Pod badal gaya (naya Pod $P)." "Naya Pod = Recreate: purana band, phir warm-up. Prod mein checkout ~20 minute band. Chalte Pod ka CPU badlo: kubectl patch pod ... --subresource resize"
else bad "rate-cache container restart hua ($rc baar)." "Restart = cache dobara banta hai. Resize bina restart ke hona chahiye."; fi
lim=$(jp lab62 pod/$P '{.status.containerStatuses[0].resources.limits.cpu}')
m=0; [[ "$lim" =~ ^([0-9]+)m$ ]] && m=${BASH_REMATCH[1]}; [[ "$lim" =~ ^([0-9]+)$ ]] && m=$((BASH_REMATCH[1] * 1000))
if (( m >= 500 )); then ok "Chalte Pod ki CPU limit ab $lim (pehle 200m)."
else bad "Chalte Pod ki CPU limit abhi ${lim:-?} hai." "Pod apni limit par atka hai (throttling). Limit kam se kam 500m karo. Bina --subresource resize ke Pod ke resources nahi badalte."; fi
qos=$(jp lab62 pod/$P '{.status.qosClass}')
eq "$qos" "Burstable" && ok "QoS class Burstable hi hai." || bad "QoS class $qos hai." "Resize QoS nahi badal sakta. requests limits se kam rakho."
p50=""
for i in $(seq 1 4); do
  line=$(k logs deploy/checkout --tail=1 2>/dev/null)
  [[ "$line" =~ p50=([0-9]+)ms ]] && p50=${BASH_REMATCH[1]}
  [[ -n "$p50" ]] && (( p50 < 50 )) && break
  sleep 10
done
if [[ -n "$p50" ]] && (( p50 < 50 )); then ok "checkout ab tez: $line"
else bad "checkout abhi bhi slow (${line:-koi log nahi})." "kubectl -n lab62 top pods aur cpu.stat (nr_throttled) dekho. CPU limit badhne ke ~10 second baad logs badalte hain."; fi
tl=$(jp lab62 deploy/rate-cache '{.spec.template.spec.containers[0].resources.limits.cpu}')
eq "$tl" "200m" && echo "  💡 Yaad rakho: Deployment ki file mein limit abhi bhi ${tl:-?} hai. Agla rollout ise wapas laayega. rate-cache.yaml bhi theek karo, aur maintenance window mein apply karo."
summary
