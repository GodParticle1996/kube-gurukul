#!/usr/bin/env bash
# Solution: Deployment mein apne resources likho. LimitRange ko mat chhedo.
# Model ~220Mi leta hai (kubectl top pod). Request 256Mi, limit 384Mi.
set -e
kubectl -n lab50 set resources deploy/risk-scorer --requests=memory=256Mi --limits=memory=384Mi
kubectl -n lab50 rollout status deploy/risk-scorer --timeout=180s
kubectl -n lab50 get pods
