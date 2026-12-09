#!/usr/bin/env bash
# Solution: chalte Pod ka CPU bina restart badlo (in-place resize, Kubernetes 1.33+).
set -e
P=$(kubectl -n lab62 get pods -l app=rate-cache -o jsonpath='{.items[0].metadata.name}')
kubectl -n lab62 patch pod "$P" --subresource resize \
  -p '{"spec":{"containers":[{"name":"cache","resources":{"requests":{"cpu":"500m"},"limits":{"cpu":"1"}}}]}}'
sleep 25
kubectl -n lab62 get pods
kubectl -n lab62 logs deploy/checkout --tail=2
