#!/usr/bin/env bash
set -o pipefail
source "$(dirname "$0")/../lib/verify.sh"
ns=lab30
k() { kubectl -n "$ns" "$@"; }
need_cluster
need_ns "$ns"
title "30-hostport-surge"
versions() {
  local names p
  k get deploy/notify -o json | python3 -c 'import json,sys
d=json.load(sys.stdin); s=d.get("status",{})
sys.exit(not (d["spec"]["replicas"]==2 and s.get("observedGeneration")==d["metadata"]["generation"] and all(s.get(k)==2 for k in ("updatedReplicas","readyReplicas","availableReplicas"))))' || return 1
  names=$(k get pods -l app=notify -o json | python3 -c 'import json,sys
pods=[p for p in json.load(sys.stdin)["items"] if not p["metadata"].get("deletionTimestamp")]
if len(pods)!=2 or {p["spec"].get("nodeName") for p in pods}!={"gurukul-worker","gurukul-worker2"}: sys.exit(1)
for p in pods:
 if not any(x.get("hostPort")==18081 and x.get("containerPort")==80 and x.get("protocol","TCP")=="TCP" for x in p["spec"]["containers"][0].get("ports",[])):sys.exit(1)
 print(p["metadata"]["name"])') || return 1
  for p in $names; do [[ "$(k exec "$p" -- printenv RELEASE)" == v2 ]] || return 1; done
}
port() {
  local ip
  ip=$(kubectl get "node/$1" -o jsonpath='{.status.addresses[?(@.type=="InternalIP")].address}') || return 1
  [[ "$(k exec curl -- curl -sS --retry 4 --retry-all-errors --max-time 4 -o /dev/null -w '%{http_code}' "http://$ip:18081/")" == 200 ]]
}
check "Notify rollout poora hai" "Nayi ReplicaSet mein ready replicas gino." k rollout status deploy/notify --timeout=20s
check "Dono worker Pods v2 aur TCP 18081 par hain" "Har Pod ka RELEASE aur hostPort dekho." versions
for n in gurukul-worker gurukul-worker2; do check "$n ke port 18081 par HTTP 200" "Curl Pod se node ke IP par request bhejo." port "$n"; done
summary
