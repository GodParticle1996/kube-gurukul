#!/usr/bin/env bash
set -o pipefail
source "$(dirname "$0")/../lib/verify.sh"
k() { kubectl -n lab34 "$@"; }
need_ns lab34
title "34-config-watch"
# Har run ek nayi fee bhejta hai. Restart par mili purani kamyabi dobara kaam nahi aati.
reloads() {
  k rollout status deploy/pay-api --timeout=120s || return 1
  k wait --for=condition=Ready pod/client --timeout=120s || return 1
  wait_ready_endpoint lab34 pay-api || return 1
  k exec client -- curl --retry 10 --retry-delay 1 --retry-connrefused -fsS http://pay-api/fee || return 1
  local old next uid pod deadline file got i
  pod=$(newest_pod lab34 app=pay-api)
  [[ -n "$pod" ]] || return 1
  uid=$(k get pod "$pod" -o jsonpath='{.metadata.uid}:{.status.containerStatuses[0].restartCount}') || return 1
  old=$(k get cm rates -o jsonpath='{.data.fee}') || return 1
  [[ "$old" =~ ^[0-9]{1,6}$ ]] || return 1
  next=$((10#$old % 999999 + 1))
  k patch cm rates --type=merge -p "{\"data\":{\"fee\":\"$next\"}}" || return 1
  deadline=$((SECONDS + 120))
  while (( SECONDS < deadline )); do
    file=$(k exec "$pod" -- cat /rates/fee) || return 1
    [[ "$file" == "$next" ]] && break
    sleep 2
  done
  echo "ConfigMap=$next   /rates/fee=$file"
  [[ "$file" == "$next" ]] || return 1
  for i in {1..5}; do
    got=$(k exec client -- curl --max-time 3 -fsS http://pay-api/fee) || return 1
    [[ "$got" == "$next" ]] && break
    sleep 1
  done
  echo "GET /fee=$got"
  [[ "$got" == "$next" && "$(k get pod "$pod" -o jsonpath='{.metadata.uid}:{.status.containerStatuses[0].restartCount}')" == "$uid" ]] &&
    k logs "$pod" | grep -Fx "reload: fee=$next"
}
if reloads; then ok "Agli fee usi Pod ne dobara padhi"; else bad "Agli fee usi Pod se serve honi chahiye" "Mounted file, /fee aur app ke reload log ko milao."; fi
summary
