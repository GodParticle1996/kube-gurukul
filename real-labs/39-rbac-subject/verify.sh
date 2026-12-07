#!/usr/bin/env bash
set -uo pipefail
source "$(dirname "$0")/../lib/verify.sh"
k() { kubectl -n lab39 "$@"; }
need_ns lab39
title 39-rbac-subject
k rollout status deploy/reporter --timeout=90s || exit 2
as=--as=system:serviceaccount:lab39:reporter
list=$(k auth can-i list pods "$as")
secrets=$(k auth can-i get secrets "$as")
[[ "$list" == yes ]] && ok "Reporter pods list kar sakta hai." || bad "Reporter ko pods ki list chahiye." "RoleBinding ka subject padho."
[[ "$secrets" == no ]] && ok "Reporter ke liye Secrets band hain." || bad "Reporter ki Secret permission check karo." "Reporter ko report ke liye pods ki list chahiye."
pod=$(newest_pod lab39 app=reporter)
for i in {1..12}; do
  line=$(k logs "$pod" --tail=1) || exit 2
  [[ "$line" == 'report ok: pod list mili' ]] && break
  sleep 1
done
[[ "$line" == 'report ok: pod list mili' ]] && ok "Reporter ne pod list padhi." || bad "Reporter ka naya log padho." "HTTP status aur ServiceAccount ka namespace milao."
summary
