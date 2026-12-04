#!/usr/bin/env bash
set -o pipefail
source "$(dirname "$0")/../lib/verify.sh"
ns=lab26
k() { kubectl -n "$ns" "$@"; }
need_cluster
need_ns "$ns"
title "26-svc-local"
k wait --for=condition=Ready pod/pay-api-a pod/pay-api-b --timeout=90s || exit 1
single() {
  eq "$(jp "$ns" deploy/ledger '{.spec.replicas}')" 1 &&
    k rollout status deploy/ledger --timeout=60s &&
    eq "$(jp "$ns" pod/pay-api-a '{.spec.nodeName}')" gurukul-worker2 &&
    eq "$(jp "$ns" pod/pay-api-b '{.spec.nodeName}')" gurukul-worker &&
    eq "$(jp "$ns" "pod/$(newest_pod "$ns" app=ledger)" '{.spec.nodeName}')" gurukul-worker2
}
call() { local out; out=$(k exec "$1" -- curl -fsS --max-time 5 http://ledger/) && eq "$out" 'ledger ok'; }
check "Ledger ka ek replica aur callers alag workers par hain" "Replica count aur NODE column dekho." single
check "pay-api-a ko ledger ka jawab mila" "Ledger ke worker se Service kholo." call pay-api-a
check "pay-api-b ko ledger ka jawab mila" "Doosre worker se bhi Service kholo." call pay-api-b
summary
