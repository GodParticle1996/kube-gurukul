#!/usr/bin/env bash
set -o pipefail
source "$(dirname "$0")/../lib/verify.sh"
ns=lab25
k() { kubectl -n "$ns" "$@"; }
need_cluster
need_ns "$ns"
title "25-hostnet-dns"
k rollout status deploy/notify --timeout=90s || exit 1
k wait --for=condition=Ready pod/client --timeout=90s || exit 1
ip=$(jp "$ns" svc/ledger '{.spec.clusterIP}')
fqdn="ledger.$ns.svc.cluster.local."
hostmode() {
  eq "$(jp "$ns" deploy/notify '{.spec.template.spec.hostNetwork}')" true &&
    eq "$(jp "$ns" deploy/notify '{.spec.template.spec.hostAliases}')" ""
}
lookup() {
  local out
  out=$(k exec "$1" -- nslookup "$fqdn") && [[ -n "$ip" ]] &&
    awk -v ip="$ip" '$1 == "Address:" && $2 == ip { found=1 } END { exit !found }' <<<"$out"
}
agent() { local out; out=$(k exec deploy/notify -- python /app/lookup.py) && eq "$out" "ledger lookup ok: $ip"; }
check "Agent node ka network aur DNS use karta hai" "notify ki hostNetwork aur hostAliases settings dekho." hostmode
check "Client ko ledger ka Service IP milta hai" "Client se ledger ka poora naam poochho." lookup client
check "Agent ko DNS se wahi IP milta hai" "Client aur agent ke resolver milao." lookup deploy/notify
check "Notify ki apni lookup chalti hai" "notify Pod ka /etc/resolv.conf padho." agent
summary
