#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
k() { kubectl -n lab30 "$@"; }
kubectl apply -f setup.yaml
k rollout status deploy/notify --timeout=120s
k wait --for=condition=Ready pod/curl --timeout=90s
k set env deploy/notify RELEASE=v2
deadline=$((SECONDS+90))
until k get events --field-selector reason=FailedScheduling -o json | python3 -c 'import json,sys; sys.exit(not any("free ports" in e["message"] for e in json.load(sys.stdin)["items"]))'; do
  (( SECONDS < deadline )) || { echo 'Pending Pod ka scheduling event dekho.'; exit 1; }; sleep 1
done
