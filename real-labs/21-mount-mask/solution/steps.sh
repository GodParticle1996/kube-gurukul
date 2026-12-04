#!/usr/bin/env bash
set -euo pipefail
kubectl -n lab21 patch deploy pay-api --type=json -p='[{"op":"replace","path":"/spec/template/spec/containers/0/volumeMounts/0/mountPath","value":"/usr/share/nginx/html/promo"}]'
kubectl -n lab21 rollout status deploy/pay-api --timeout=120s
