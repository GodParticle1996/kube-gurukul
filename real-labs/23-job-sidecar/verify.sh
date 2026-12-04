#!/usr/bin/env bash
set -o pipefail
source "$(dirname "$0")/../lib/verify.sh"
ns=lab23
need_cluster
need_ns "$ns"
title "Report bani, Job abhi zinda"
native='{.spec.template.spec.initContainers[?(@.name=="shipper")].restartPolicy}'
future='{.spec.jobTemplate.spec.template.spec.initContainers[?(@.name=="shipper")].restartPolicy}'
check "Agli report ka shipper native sidecar hai" "CronJob ki Pod template mein shipper dekho." eq "$(jp "$ns" cronjob/ledger-close "$future")" Always
check "Do scheduled runs ek saath band hain" "CronJob ki concurrencyPolicy padho." eq "$(jp "$ns" cronjob/ledger-close '{.spec.concurrencyPolicy}')" Forbid
check "rep-new mein bhi shipper bana hai" "Nayi Job kis template se bani?" eq "$(jp "$ns" job/rep-new "$native")" Always
check "rep-new Complete ho gayi" "Har container ka state dekho." kubectl -n "$ns" wait --for=condition=complete job/rep-new --timeout=100s
check "settle ne report likhi" "settle ke logs padho." eq "$(kubectl -n "$ns" logs job/rep-new -c settle 2>/dev/null)" "report saved"
summary
