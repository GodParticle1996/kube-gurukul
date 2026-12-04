#!/usr/bin/env bash
set -o pipefail
source "$(dirname "$0")/../lib/verify.sh"
ns=lab20
need_cluster
need_ns "$ns"
title "Pod ke andar hi chala"
web() { kubectl -n "$ns" exec client -- curl -fsS --retry 4 --retry-delay 1 --retry-all-errors --max-time 4 "$1"; }
checkout() { [[ "$(web http://pay-api/)" == "ChaiPay checkout" ]]; }
check "pay-api rollout poora hai" "Deployment ke Pods dekho." kubectl -n "$ns" rollout status deploy/pay-api --timeout=30s
check "client ko pay-api:80 se checkout milta hai" "Pod ke andar aur client se ek hi page maango." checkout
summary
