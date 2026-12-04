#!/usr/bin/env bash
set -o pipefail
source "$(dirname "$0")/../lib/verify.sh"
ns=lab24
k() { kubectl -n "$ns" "$@"; }
need_cluster
need_ns "$ns"
title "24-shm-full"
k rollout status deploy/ledger --timeout=90s || exit 1
claim() {
  eq "$(jp "$ns" deploy/ledger '{.spec.template.spec.volumes[?(@.name=="data")].persistentVolumeClaim.claimName}')" ledger-data &&
    k exec deploy/ledger -- python -c 'from pathlib import Path; import sys; sys.exit(not any(line.split()[4] == "/data" for line in Path("/proc/self/mountinfo").read_text().splitlines()))'
}
report() { local out; out=$(k exec deploy/ledger -- python /app/report.py) && eq "$out" 'report ok: 12582912 bytes'; }
check "Ledger ka data PVC /data par hai" "/data ke mount aur claim ko milao." claim
check "Ledger ne 12 MiB ki report likhi" "Report kis mount mein likhi jaati hai?" report
summary
