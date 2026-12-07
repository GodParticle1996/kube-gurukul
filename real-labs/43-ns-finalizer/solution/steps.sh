#!/usr/bin/env bash
set -euo pipefail
# Finalizer ka maalik report-operator hai. Use chalao, woh S3 saaf karke finalizer hatayega.
kubectl -n lab43 scale deploy report-operator --replicas=1
kubectl -n lab43 rollout status deploy/report-operator --timeout=120s
kubectl wait --for=delete ns/lab43-old --timeout=90s
