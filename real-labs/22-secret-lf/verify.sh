#!/usr/bin/env bash
set -o pipefail
source "$(dirname "$0")/../lib/verify.sh"
ns=lab22
need_cluster
need_ns "$ns"
title "Token mein ek byte extra"
size() { [[ "$(kubectl -n "$ns" exec deploy/notify -- wc -c /auth/token | awk '{print $1}')" == 8 ]]; }
check "Mounted token mein 8 bytes hain" "Token dikhaye bina uska size dekho." size
check "notify ki nayi receipt ledger ne li" "Aaj ki request ka HTTP status dekho." kubectl -n "$ns" exec deploy/notify -- python /app/receipt.py --once
summary
