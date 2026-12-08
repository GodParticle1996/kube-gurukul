#!/usr/bin/env bash
set -uo pipefail
source "$(dirname "$0")/../lib/verify.sh"
k() { kubectl -n lab44 "$@"; }
need_ns lab44
title 44-rwop-rollout
k rollout status deploy/ledger --timeout=60s >/dev/null 2>&1
mode=$(jp lab44 pvc/ledger-wal '{.spec.accessModes[0]}')
eq "$mode" ReadWriteOncePod && ok "Volume abhi bhi ReadWriteOncePod hai." \
  || bad "Volume ka access mode badla hai ($mode)." "RWOP isliye hai ki do Pods ek WAL mein na likhein. Volume nahi, rollout ka tareeka badlo."
ver=$(jp lab44 deploy/ledger '{.spec.template.spec.containers[0].env[?(@.name=="LEDGER_VERSION")].value}')
status=$(jp lab44 deploy/ledger '{.spec.replicas}|{.status.updatedReplicas}|{.status.availableReplicas}|{.status.replicas}')
if [[ "$ver" == v2 && "$status" == "1|1|1|1" ]]; then
  ok "Ledger v2 par chal raha hai, ek hi Pod."
  wal=$(k exec deploy/ledger -- grep start /wal/ledger.wal 2>/dev/null)
  contains "$wal" "ledger v1 start" && contains "$wal" "ledger v2 start" && ok "WAL mein v1 aur v2 dono ki start line hai: data bacha." \
    || bad "WAL mein purana (v1) data nahi mila." "PVC delete/naya banane se WAL ka data jaata hai. Lab dobara shuru karo: kubectl delete ns lab44; ./setup.sh"
else
  bad "v2 rollout poora nahi hua (version $ver, replicas|updated|available|total = $status)." "Pending Pod ko describe karo. Scheduler likhta hai ki use jagah kyun nahi mili."
fi
type=$(jp lab44 deploy/ledger '{.spec.strategy.type}')
surge=$(jp lab44 deploy/ledger '{.spec.strategy.rollingUpdate.maxSurge}')
case "$surge" in *%) surge=$(( (${surge%\%} + 99) / 100 ));; "") surge=1;; esac
if [[ "$type" == Recreate ]] || (( surge == 0 )); then ok "Strategy: naya Pod tabhi banta hai jab purana chala jaata hai. Agli release bhi nahi atkegi."
else bad "Strategy abhi bhi pehle naya Pod banati hai (maxSurge $surge)." "Is baar rollout ho gaya ho, par agli release phir atkegi. Recreate ya maxSurge 0 karo."; fi
summary
