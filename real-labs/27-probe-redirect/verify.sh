#!/usr/bin/env bash
set -o pipefail
source "$(dirname "$0")/../lib/verify.sh"
ns=lab27
k() { kubectl -n "$ns" "$@"; }
need_cluster
need_ns "$ns"
title "27-probe-redirect"
k rollout status deploy/pay-api --timeout=90s || exit 1
k wait --for=condition=Ready pod/client --timeout=90s || exit 1
# Cold canary stays unavailable after the fix. Wait for its new Pod, not rollout availability.
current_canary() {
  local rs owner
  rs=$(k get rs -l release=pay-api-canary -o jsonpath='{range .items[*]}{.metadata.name}{" "}{.spec.replicas}{" "}{.metadata.annotations.deployment\.kubernetes\.io/revision}{"\n"}{end}' |
    awk '$2 == 1 && $3+0 > rev {rev=$3;name=$1} END {print name}')
  canary=$(newest_pod "$ns" release=pay-api-canary)
  [[ -n "$rs" && -n "$canary" ]] || return 1
  owner=$(jp "$ns" "pod/$canary" '{.metadata.ownerReferences[0].name}')
  [[ "$owner" == "$rs" ]] && eq "$(jp "$ns" deploy/pay-api-canary '{.metadata.generation}')" "$(jp "$ns" deploy/pay-api-canary '{.status.observedGeneration}')"
}
single() { eq "$(jp "$ns" deploy/pay-api-canary '{.spec.replicas}')" 1; }
cold() {
  local local_code
  current_canary || return 1
  local_code=$(k exec "$canary" -- python -c 'import http.client; c=http.client.HTTPConnection("127.0.0.1",8080,timeout=3); c.request("GET","/internal/ready"); print(c.getresponse().status)') || return 1
  [[ "$local_code" == 503 ]] && eq "$(jp "$ns" "pod/$canary" '{.status.conditions[?(@.type=="Ready")].status}')" False &&
    k get endpointslice -l kubernetes.io/service-name=pay-api -o jsonpath='{range .items[*].endpoints[*]}{.targetRef.name}{" "}{.conditions.ready}{"\n"}{end}' |
    awk -v name="$canary" '$1 == name && $2 == "false" { cold=1 } $1 != name && $2 == "true" { hot=1 } END { exit !(cold && hot) }'
}
checkout() {
  k exec client -- sh -ec 'i=0; while [ "$i" -lt 10 ]; do body=$(curl -fsS --max-time 4 http://pay-api/checkout); [ "$body" = "checkout ok" ]; i=$((i+1)); done'
}
eventually_cold() { local deadline=$((SECONDS+60)); until cold; do ((SECONDS < deadline)) || return 1; sleep 1; done; }
check "Ek canary replica deployed hai" "Canary ka replica count dekho." single
check "Cold canary chalti hai aur ready endpoints se bahar hai" "Canary IP, Ready aur EndpointSlice ko milao." eventually_cold
check "Service ke das checkout kaamyaab hain" "Stable Pod ka seedha jawab aur Service ka jawab milao." checkout
# A permanently failing probe also hides the canary. Only a probe that admits a warm Pod passes.
warm_cycle() {
  (( FAIL == 0 )) || return 1
  k exec "$canary" -- touch /tmp/warm || return 1
  local rc=0
  k wait --for=condition=Ready "pod/$canary" --timeout=60s || rc=1
  k exec "$canary" -- rm -f /tmp/warm || return 1
  eventually_cold && ((rc == 0))
}
check "Warm canary Ready hoti hai aur test ke baad fir cold hai" "Probe warm aur cold ka farq pakadti hai?" warm_cycle
summary
