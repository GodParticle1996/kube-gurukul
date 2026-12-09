#!/usr/bin/env bash
# Solution: fsGroup 10001. Kubernetes Secret file ka group 10001 kar deta hai, aur group ko padhne deta hai (0440).
# App ab bhi root nahi (audit theek), aur key padh leti hai.
set -e
kubectl -n lab60 patch deploy signer --type merge -p '{"spec":{"template":{"spec":{"securityContext":{"fsGroup":10001}}}}}'
kubectl -n lab60 rollout status deploy/signer --timeout=180s
P=$(kubectl -n lab60 get pods -l app=signer --sort-by=.metadata.creationTimestamp -o name | tail -1)
kubectl -n lab60 logs "$P"
kubectl -n lab60 exec "$P" -- ls -ln /etc/tls/..data/
