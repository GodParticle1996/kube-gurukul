#!/usr/bin/env bash
set -euo pipefail
kubectl -n lab38 set resources deploy/pay-api -c log-agent --requests=cpu=10m
