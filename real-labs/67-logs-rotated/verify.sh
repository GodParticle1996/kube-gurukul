#!/usr/bin/env bash
set -uo pipefail
source "$(dirname "$0")/../lib/verify.sh"
cd "$(dirname "$0")"
need_ns lab67
title 67-logs-rotated
envv() { jp lab67 deploy/settle-worker "{.spec.template.spec.containers[0].env[?(@.name==\"$1\")].value}"; }
bank=$(envv BANK_ENV); lvl=$(envv LOG_LEVEL)
if eq "$bank" "prod"; then ok "Live BANK_ENV: prod."
else bad "Live BANK_ENV: '${bank}'." "settle-worker sirf prod aur sandbox jaanta hai (case bhi). Startup ka WARN padho: woh node ki purani (.gz) log file mein hai."; fi
if [[ "$(echo "${lvl:-info}" | tr A-Z a-z)" != debug ]]; then ok "LOG_LEVEL: ${lvl:-info (default)}. DEBUG ki baadh band."
else bad "LOG_LEVEL abhi bhi debug." "~1 MB/sec DEBUG har ~10 second mein log file ghuma deta hai. Agla startup WARN phir chhup jaayega."; fi
if kubectl diff -f settle-worker.yaml >/dev/null 2>&1; then ok "settle-worker.yaml aur cluster ek jaise (kubectl diff khaali)."
else bad "File aur cluster alag hain." "Fix settle-worker.yaml (CI wali file) mein karo, phir kubectl apply -f settle-worker.yaml. Warna CI ka agla apply purani galti laayega."; fi
kubectl -n lab67 rollout status deploy/settle-worker --timeout=90s >/dev/null 2>&1
# Purana Pod band hone tak aur naye Pod ki pehli lines aane tak ruko (max ~20s).
head5=""
for i in $(seq 1 10); do
  n=$(kubectl -n lab67 get pods -l app=settle-worker --no-headers 2>/dev/null | wc -l)
  head5=$(kubectl -n lab67 logs deploy/settle-worker 2>/dev/null | head -5)
  [ "$n" = 1 ] && contains "$head5" "payouts go to bank=" && break
  sleep 2
done
if contains "$head5" "payouts go to bank=prod" && ! contains "$head5" "WARN BANK_ENV"; then ok "Naye Pod ke logs: payouts go to bank=prod."
else bad "Naye Pod ke logs mein bank=prod nahi dikha." "kubectl -n lab67 logs deploy/settle-worker | head -3"; fi
summary
