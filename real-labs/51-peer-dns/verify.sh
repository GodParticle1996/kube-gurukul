#!/usr/bin/env bash
set -uo pipefail
source "$(dirname "$0")/../lib/verify.sh"
k() { kubectl -n lab51 "$@"; }
need_ns lab51
title 51-peer-dns
probe=$(jp lab51 sts/ledger-raft '{.spec.template.spec.containers[0].readinessProbe.exec.command}')
contains "$probe" "/tmp/ready" && ok "Readiness probe abhi bhi quorum dekhta hai." \
  || bad "Readiness probe badla ya hata diya gaya." "Readiness ka kaam: quorum se pehle clients ko traffic mat bhejo. Use wapas lagao. Peers ko DNS doosre raaste se do."
peer=$(jp lab51 svc/ledger-raft '{.spec.publishNotReadyAddresses}')
eq "$peer" true && ok "Headless Service ledger-raft Not Ready Pods ke DNS naam bhi deti hai." \
  || bad "Peers ab bhi ek-doosre ka DNS naam nahi paa rahe." "Not Ready Pod ka DNS record kaun chhupata hai? Peers wali (headless) Service ki ek setting yeh rokti hai."
client=$(jp lab51 svc/ledger '{.spec.publishNotReadyAddresses}')
[[ "$client" != true ]] && ok "Client Service ledger sirf Ready Pods ko traffic deti hai." \
  || bad "Client Service ledger par bhi publishNotReadyAddresses lagi hai." "Clients ko sirf quorum wale (Ready) Pods milne chahiye. Yeh setting sirf peers wali Service par lagao."
k rollout status sts/ledger-raft --timeout=90s >/dev/null 2>&1
ready=$(jp lab51 sts/ledger-raft '{.status.readyReplicas}')
eq "${ready:-0}" 3 && ok "ledger-raft 3/3 Ready." || bad "ledger-raft ${ready:-0}/3 Ready." "Pod ke logs padho: kitne peers mile?"
logs=$(k logs ledger-raft-0 2>/dev/null)
contains "$logs" "quorum mila" && ok "ledger-raft-0 ke logs: quorum mila." || bad "ledger-raft-0 ko quorum nahi mila." "kubectl -n lab51 logs ledger-raft-0"
wait_ready_endpoint lab51 ledger && ok "Client Service ledger ke paas Ready endpoints hain." \
  || bad "Client Service ledger ke paas koi Ready endpoint nahi." "kubectl -n lab51 get endpointslices"
summary
