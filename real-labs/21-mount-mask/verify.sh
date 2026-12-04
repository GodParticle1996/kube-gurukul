#!/usr/bin/env bash
set -o pipefail
source "$(dirname "$0")/../lib/verify.sh"
ns=lab21
need_cluster
need_ns "$ns"
title "Banner aaya, checkout gayab"
web() { kubectl -n "$ns" exec client -- curl -fsS --retry 4 --retry-delay 1 --retry-all-errors --max-time 4 "$1"; }
welcome() { local body; body=$(web http://pay-api/) && [[ "$body" == *'Welcome to nginx!'* ]]; }
banner() { [[ "$(web http://pay-api/promo/banner.txt)" == "Diwali offer" ]]; }
check "Checkout ka index HTTP 200 par khulta hai" "Image ki HTML directory dekho." welcome
check "Promo URL par Diwali offer milta hai" "Banner ko kis directory mein mount kiya?" banner
summary
