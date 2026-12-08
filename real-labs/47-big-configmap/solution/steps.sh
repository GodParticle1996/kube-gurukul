#!/usr/bin/env bash
# Solution: server-side apply (annotation mein poori copy nahi). Hotfix nayi file mein hai, isliye ek baar --force-conflicts.
# CI ab hamesha --server-side chalayega.
set -e
cd "$(dirname "$0")/.."
grep -q R99001 fraud-rules.yaml && echo "hotfix nayi file mein hai"
kubectl apply --server-side --force-conflicts -f fraud-rules.yaml
sed -i 's/^kubectl apply -f fraud-rules.yaml$/kubectl apply --server-side -f fraud-rules.yaml/' deploy.sh
./deploy.sh
