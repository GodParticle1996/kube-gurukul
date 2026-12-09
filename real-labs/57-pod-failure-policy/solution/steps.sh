#!/usr/bin/env bash
# Solution: Job ko exit codes ka matlab sikhao.
#   exit 42 (galat input) → FailJob: turant ruko, retry bekaar
#   exit 1  (bank timeout) → koi rule nahi → normal ginti, backoffLimit tak retry
#   DisruptionTarget (node drain, eviction) → Ignore: hamari galti nahi, ginti mat karo
# Job ka spec badalta nahi (immutable). Isliye purani Job delete, nayi apply.
set -e
kubectl -n lab57 delete job refund-batch --ignore-not-found
kubectl apply -f - <<'Y'
apiVersion: batch/v1
kind: Job
metadata:
  name: refund-batch
  namespace: lab57
spec:
  backoffLimit: 4
  podFailurePolicy:
    rules:
    - action: FailJob
      onExitCodes:
        containerName: refund
        operator: In
        values: [42]
    - action: Ignore
      onPodConditions:
      - type: DisruptionTarget
  template:
    spec:
      restartPolicy: Never
      containers:
      - name: refund
        image: busybox:1.36
        command: ["sh", "-c"]
        args:
        - |
          echo "refund-batch: 120 rows padh raha hoon"
          echo "row 41: amount NaN hai, galat input"
          exit 42
Y
kubectl -n lab57 wait --for=condition=Failed job/refund-batch --timeout=60s
kubectl -n lab57 get pods
kubectl -n lab57 describe job refund-batch | sed -n '/^Events:/,$p'
