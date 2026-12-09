#!/usr/bin/env bash
# Solution: guard ka apna namespace webhook se bahar. failurePolicy Fail hi rahe.
# kubernetes.io/metadata.name label har namespace par Kubernetes khud lagata hai, aur use badla nahi ja sakta.
set -e
kubectl patch validatingwebhookconfiguration lab48-policy-guard --type=json \
  -p='[{"op":"add","path":"/webhooks/0/namespaceSelector/matchExpressions","value":[{"key":"kubernetes.io/metadata.name","operator":"NotIn","values":["lab48-guard"]}]}]'
# ReplicaSet der se fail ho raha tha, isliye woh ab minute bhar ruk kar dobara try karta hai (backoff).
# rollout restart naya ReplicaSet banata hai, jo turant try karta hai.
kubectl -n lab48-guard rollout restart deploy/policy-guard
kubectl -n lab48-guard rollout status deploy/policy-guard --timeout=120s
kubectl -n lab48 rollout restart deploy/pay-api
kubectl -n lab48 rollout status deploy/pay-api --timeout=120s
kubectl -n lab48 run probe --image=busybox:1.36 --dry-run=server -- true || echo "↑ payments mein policy abhi bhi chal rahi hai"
