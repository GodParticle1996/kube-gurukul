#!/usr/bin/env bash
set -uo pipefail
source "$(dirname "$0")/../lib/verify.sh"
k() { kubectl -n lab40 "$@"; }
need_ns lab40
title 40-quota-surge
k rollout status deploy/ledger --timeout=60s >/dev/null 2>&1
hard=$(jp lab40 resourcequota/payments-quota '{.spec.hard.requests\.cpu}')
eq "$hard" 600m && ok "Quota 600m hi hai." || bad "Quota badla hua hai ($hard)." "Quota platform team ka hai. Rollout ka tareeka badlo."
req=$(jp lab40 deploy/ledger '{.spec.template.spec.containers[0].resources.requests.cpu}')
eq "$req" 200m && ok "Ledger ki CPU request 200m hi hai." || bad "Ledger ki CPU request badli hai ($req)." "Request ghatane se app ko kam CPU milega. Request wahi rakho."
ver=$(jp lab40 deploy/ledger '{.spec.template.spec.containers[0].env[?(@.name=="LEDGER_VERSION")].value}')
status=$(jp lab40 deploy/ledger '{.spec.replicas}|{.status.updatedReplicas}|{.status.availableReplicas}|{.status.replicas}')
[[ "$ver" == v2 && "$status" == "3|3|3|3" ]] && ok "Teeno Pods v2 par chal rahe hain." \
  || bad "v2 rollout poora nahi hua (version $ver, replicas|updated|available|total = $status)." "Nayi ReplicaSet ke Events padho: naya Pod kyun nahi ban raha?"
type=$(jp lab40 deploy/ledger '{.spec.strategy.type}')
unav=$(jp lab40 deploy/ledger '{.spec.strategy.rollingUpdate.maxUnavailable}')
case "$unav" in *%) unav=$(( 3 * ${unav%\%} / 100 ));; "") unav=0;; esac
[[ "$type" == RollingUpdate ]] && (( unav <= 1 )) && ok "Rollout ke dauraan kam se kam 2 Pods chalte hain." \
  || bad "Rollout ke dauraan 2 se kam Pods reh sakte hain." "Recreate ya bada maxUnavailable sab Pods ek saath hata deta hai."
summary
