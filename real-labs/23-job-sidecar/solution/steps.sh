#!/usr/bin/env bash
set -euo pipefail
policy=$(kubectl -n lab23 get cronjob ledger-close -o jsonpath='{.spec.jobTemplate.spec.template.spec.initContainers[?(@.name=="shipper")].restartPolicy}')
if [[ "$policy" != Always ]]; then
  kubectl -n lab23 patch cronjob ledger-close --type=json --patch-file="$(dirname "$0")/sidecar.json"
fi
kubectl -n lab23 patch cronjob ledger-close --type=merge -p='{"spec":{"concurrencyPolicy":"Forbid"}}'

# Purani template se bani dry-run Job ko hi badlo.
existing=$(kubectl -n lab23 get job rep-new --ignore-not-found -o name)
if [[ -n "$existing" ]]; then
  shipper=$(kubectl -n lab23 get job rep-new -o jsonpath='{.spec.template.spec.initContainers[?(@.name=="shipper")].restartPolicy}')
  if [[ "$shipper" != Always ]]; then
    kubectl -n lab23 delete job rep-new --wait=true --timeout=90s
    existing=''
  fi
fi
if [[ -z "$existing" ]]; then
  kubectl -n lab23 create job rep-new --from=cronjob/ledger-close
fi
kubectl -n lab23 wait --for=condition=complete job/rep-new --timeout=150s
