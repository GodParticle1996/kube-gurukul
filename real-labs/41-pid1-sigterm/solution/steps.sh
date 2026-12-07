#!/usr/bin/env bash
set -euo pipefail
# exec se worker hi PID 1 ban jaata hai. Ab SIGTERM seedha worker ko milta hai.
kubectl -n lab41 patch deploy notify --type=json \
  -p='[{"op":"replace","path":"/spec/template/spec/containers/0/args/0","value":"echo \"notify v7 start\"\nexec sh /app/worker.sh\necho \"notify worker band\"\n"}]'
kubectl -n lab41 rollout status deploy/notify --timeout=120s
