#!/usr/bin/env bash
# Solution: logs ko file se hata kar stdout par bhejo. Disk ki had (100Mi) wahi rakho.
# Kubelet stdout wale container logs ko rotate karta hai, toh disk ek had mein rehti hai.
set -e
kubectl -n lab54 set env deploy/receipt-api LOG_FILE=/dev/stdout
kubectl -n lab54 rollout status deploy/receipt-api --timeout=180s
kubectl -n lab54 get pods
echo "Ab 2 minute ruko, phir ./verify.sh (purane Error Pods sirf record hain; chaaho toh: kubectl -n lab54 delete pods --field-selector=status.phase=Failed)"
