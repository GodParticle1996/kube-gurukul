#!/usr/bin/env bash
set -o pipefail
source "$(dirname "$0")/../lib/verify.sh"
k() { kubectl -n lab32 "$@"; }
need_ns lab32
title "32-init-request"
checked() {
  # Broken setup mein scheduler placement mana karta hai. Image khinchne ya fix ke rollout ko bhi waqt do.
  if ! k rollout status deploy/notify --timeout=90s; then
    k get events --field-selector reason=FailedScheduling
    return 1
  fi
  local pod
  pod=$(newest_pod lab32 app=notify)
  [[ -n "$pod" && "$(k logs "$pod" -c check-config)" == 'config ok: gateway=sms.chaipay.example' ]] &&
    k exec "$pod" -c notify -- test -f /ready/config-ok
}
if checked; then
  ok "Naye notify Pod ne config padhi aur app chala"
else
  bad "Naye notify Pod ne config padhi aur app chala" "Pending Pod ka event aur naye Pod ke dono logs padho."
fi
summary
