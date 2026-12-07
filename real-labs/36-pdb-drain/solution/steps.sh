#!/usr/bin/env bash
set -euo pipefail
kubectl -n lab36 scale deploy/ledger --replicas=2
