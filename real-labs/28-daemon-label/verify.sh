#!/usr/bin/env bash
set -o pipefail
source "$(dirname "$0")/../lib/verify.sh"
ns=lab28
k() { kubectl -n "$ns" "$@"; }
need_cluster
need_ns "$ns"
title "28-daemon-label"
workers=(gurukul-worker gurukul-worker2)
coverage() {
  k get ds notify -o json | python3 -c 'import json,sys; d=json.load(sys.stdin); s=d["status"]; sys.exit(not (s.get("observedGeneration")==d["metadata"]["generation"] and all(s.get(k)==2 for k in ("desiredNumberScheduled","numberReady","updatedNumberScheduled","numberAvailable"))))'
}
heartbeat() {
  local node="$1" uid
  uid=$(k get pods -l app=notify -o json | python3 -c 'import json,sys
rows=[p for p in json.load(sys.stdin)["items"] if not p["metadata"].get("deletionTimestamp")]
good=[p for p in rows if p["spec"].get("nodeName")==sys.argv[1] and any(c["type"]=="Ready" and c["status"]=="True" for c in p["status"].get("conditions",[])) and any(r.get("uid")==sys.argv[2] for r in p["metadata"].get("ownerReferences",[]))]
if len(rows)!=2 or len(good)!=1: sys.exit(1)
print(good[0]["metadata"]["uid"])' "$node" "$(jp "$ns" ds/notify '{.metadata.uid}')") || return 1
  k exec deploy/ledger -- python -c 'from pathlib import Path; import sys,time; uid,stamp=Path("/tmp/"+sys.argv[1]).read_text().split(); sys.exit(not (uid==sys.argv[2] and 0<=time.time()-int(stamp)<12))' "$node" "$uid"
}
recent() { local end=$((SECONDS+12)); until heartbeat "$1"; do ((SECONDS<end)) || return 1; sleep 1; done; }
check "Dono agents current aur Ready hain" "Desired aur ready ko expected worker count se milao." coverage
for worker in "${workers[@]}"; do check "$worker se current Pod ki nayi heartbeat mili" "Receiver aur agent ka Pod UID milao." recent "$worker"; done
summary
