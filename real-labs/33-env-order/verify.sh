#!/usr/bin/env bash
set -o pipefail
source "$(dirname "$0")/../lib/verify.sh"
k() { kubectl -n lab33 "$@"; }
need_ns lab33
title "33-env-order"
sent() {
  k rollout status deploy/ledger --timeout=120s || return 1
  wait_ready_endpoint lab33 ledger || return 1
  k rollout status deploy/notify --timeout=120s || return 1
  local template pod url i
  template=$(k get deploy notify -o 'jsonpath={.spec.template.spec.containers[0].env[?(@.name=="DEST_URL")].value}')
  [[ "$template" == 'http://$(LEDGER_HOST):8080/receipt' ]] || return 1
  pod=$(newest_pod lab33 app=notify)
  [[ -n "$pod" ]] || return 1
  url=$(k exec "$pod" -- printenv DEST_URL) || return 1
  [[ "$url" == 'http://ledger:8080/receipt' ]] || return 1
  for i in {1..8}; do
    [[ "$(k logs "$pod" --tail=1)" == "receipt sent to $url" ]] && return 0
    sleep 1
  done
  return 1
}
check "Notify ne LEDGER_HOST se URL banaya aur ledger ko receipt bheji" "Env list ka order, Pod ka DEST_URL aur aakhri log milao." sent
summary
