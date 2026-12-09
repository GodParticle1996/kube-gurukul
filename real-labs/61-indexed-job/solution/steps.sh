#!/usr/bin/env bash
# Solution: har shard ka apna retry budget (backoffLimitPerIndex), aur exit 42 (data kharab) par dobara mat chalao.
# Job ka spec (retry wali settings) badla nahi ja sakta, isliye purani Job hatao aur nayi banao.
set -e
cd "$(dirname "$0")/.."
kubectl -n lab61 delete job settle --wait=true
sed 's/^  backoffLimit: 2$/  backoffLimitPerIndex: 1\
  maxFailedIndexes: 3\
  podFailurePolicy:\
    rules:\
    - action: FailIndex\
      onExitCodes:\
        containerName: export\
        operator: In\
        values: [42]/' settle.yaml | kubectl apply -f -
kubectl -n lab61 wait --for=condition=Failed job/settle --timeout=240s >/dev/null || true
kubectl -n lab61 get job settle
kubectl -n lab61 describe job settle | grep -E "Completed Indexes|Failed Indexes|Pods Statuses"
