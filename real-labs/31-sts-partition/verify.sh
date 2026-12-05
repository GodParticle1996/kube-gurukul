#!/usr/bin/env bash
set -o pipefail
source "$(dirname "$0")/../lib/verify.sh"
ns=lab31
k() { kubectl -n "$ns" "$@"; }
need_cluster
need_ns "$ns"
title "31-sts-partition"
revisions() {
  local rev i
  rev=$(jp "$ns" sts/ledger '{.status.updateRevision}')
  [[ -n "$rev" && "$(jp "$ns" sts/ledger '{.spec.replicas}')" == 2 && "$(jp "$ns" sts/ledger '{.status.readyReplicas}')" == 2 &&
     "$(jp "$ns" sts/ledger '{.status.currentRevision}')" == "$rev" ]] || return 1
  for i in 0 1; do [[ "$(jp "$ns" "pod/ledger-$i" '{.metadata.labels.controller-revision-hash}')" == "$rev" ]] || return 1; done
}
format_v2() { local dst=$1; [[ "$(k exec "ledger-$((1-dst))" -- wget -T 4 -qO- "http://ledger-$dst.ledger:8080/format")" == v2 ]]; }
check "Dono Ready Pods par updateRevision hai" "Har ordinal ka revision hash dekho." revisions
for i in 0 1; do check "ledger-$i apne URL par v2 deta hai" "Peer Pod se /format kholo." format_v2 "$i"; done
summary
