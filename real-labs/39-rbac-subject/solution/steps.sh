#!/usr/bin/env bash
set -euo pipefail
kubectl -n lab39 patch rolebinding reporter-pods --type=json -p='[{"op":"replace","path":"/subjects/0/namespace","value":"lab39"}]'
