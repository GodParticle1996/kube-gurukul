#!/usr/bin/env bash
# Solution: label mat chhedo. Deployment ke template mein restricted wala securityContext likho.
# Pod level: runAsNonRoot + runAsUser (image root wali hai, isliye number zaroori) + seccompProfile.
# Container level: allowPrivilegeEscalation false + capabilities drop ALL.
set -e
kubectl -n lab52 patch deploy pay-api -p '{"spec":{"template":{"spec":{
  "securityContext":{"runAsNonRoot":true,"runAsUser":10001,"seccompProfile":{"type":"RuntimeDefault"}},
  "containers":[{"name":"api","securityContext":{"allowPrivilegeEscalation":false,"capabilities":{"drop":["ALL"]}}}]}}}}'
kubectl -n lab52 rollout status deploy/pay-api --timeout=180s
sleep 3
kubectl -n lab52 get pods
kubectl -n lab52 logs -l app=pay-api --tail=1
