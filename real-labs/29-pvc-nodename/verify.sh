#!/usr/bin/env bash
set -o pipefail
source "$(dirname "$0")/../lib/verify.sh"
ns=lab29
k() { kubectl -n "$ns" "$@"; }
need_cluster
need_ns "$ns"
title "29-pvc-nodename"
binding() {
  [[ "$(jp "$ns" pvc/spool '{.status.phase}')" == Bound ]] &&
    [[ "$(jp "$ns" pvc/spool '{.status.capacity.storage}')" == 32Mi ]] &&
    [[ "$(jp "$ns" pvc/spool '{.status.accessModes[*]}')" == ReadWriteOnce ]] &&
    [[ "$(jp "$ns" pvc/spool '{.spec.storageClassName}')" == standard ]] &&
    [[ "$(jp "$ns" pvc/spool '{.metadata.annotations.volume\.kubernetes\.io/selected-node}')" == gurukul-worker2 ]] &&
    [[ -z "$(jp "$ns" pvc/spool '{.metadata.deletionTimestamp}')" ]]
}
mounted() {
  local pod
  pod=$(newest_pod "$ns" app=ledger)
  [[ -n "$pod" ]] &&
    [[ "$(jp "$ns" "pod/$pod" '{.spec.nodeName}')" == gurukul-worker2 ]] &&
    k get "pod/$pod" -o json | python3 -c 'import json,sys; p=json.load(sys.stdin)["spec"]; names={v["name"] for v in p["volumes"] if v.get("persistentVolumeClaim",{}).get("claimName")=="spool"}; sys.exit(not any(m["mountPath"]=="/spool" and m["name"] in names for m in p["containers"][0].get("volumeMounts",[])))'
}
rw() {
  k exec deploy/ledger -- sh -ec 'test "$(cat /spool/marker)" = ready; f=$(mktemp /spool/check.XXXXXX); trap "rm -f $f" EXIT; echo "$f" > "$f"; test "$(cat "$f")" = "$f"'
}
check "Spool SSD worker par Bound hai" "Claim ke events aur selected-node dekho." binding
check "Ledger ka Ready rollout poora hai" "Pod aur claim dono check karo." k rollout status deploy/ledger --timeout=25s
check "Ledger Pod worker2 par spool PVC use karta hai" "Node aur mount ka claim milao." mounted
check "Spool par marker aur nayi write dono padhe gaye" "Mounted path mein file kholkar dekho." rw
summary
