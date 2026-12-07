#!/usr/bin/env bash
set -uo pipefail
source "$(dirname "$0")/../lib/verify.sh"
k() { kubectl -n lab37 "$@"; }
need_ns lab37
title 37-netpol-dns
for app in ledger notify; do k rollout status "deploy/$app" --timeout=90s || exit 2; done
wait_ready_endpoint lab37 ledger || exit 2
k wait --for=condition=Ready pod/analytics --timeout=90s || exit 2
ip=$(k get pod analytics -o jsonpath='{.status.podIP}') || exit 2
[[ -n "$ip" ]] || exit 2
wget_args=(wget -qO- -T 3)
# Analytics server khud data de raha ho, tabhi blocked request ka matlab hai.
for i in {1..10}; do
  body=$(k exec analytics -- "${wget_args[@]}" http://127.0.0.1:8080/data) && [[ "$body" == data ]] && break
  sleep 1
done
[[ "$body" == data ]] || exit 2
receipt() { [[ "$(k exec deploy/notify -- "${wget_args[@]}" http://ledger:8080/receipt)" == saved ]]; }
blocked() {
  local msg
  if msg=$(k exec deploy/notify -- "${wget_args[@]}" "http://$ip:8080/data" 2>&1); then return 1; fi
  [[ "$msg" == *'wget: download timed out'* || "$msg" == *'wget: connection timed out'* ]]
}
# Nayi policy ko network tak pahunchne ka waqt do. Har baar naya connection kholo.
for i in {1..3}; do receipt && blocked && { ok "Notify ne receipt bheji. Analytics ka rasta band hai."; summary; }; sleep 1; done
bad "Notify se receipt aur analytics dono check karo." "Ledger ka naam, DNS ke ports aur analytics ki policy padho."
summary
