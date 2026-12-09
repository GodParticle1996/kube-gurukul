#!/usr/bin/env bash
# Solution: Service ka targetPort Pod ke naye port naam ("web") par le jao. v2 aur metrics port wahi rehte hain.
set -e
cd "$(dirname "$0")/.."
sed 's/targetPort: http$/targetPort: web/' pay-api-svc.yaml | kubectl apply -f -
sleep 2
kubectl -n lab55 describe svc pay-api | grep -E "^(Port|TargetPort|Endpoints):"
kubectl -n lab55 exec client -- curl -s -m 3 pay-api
