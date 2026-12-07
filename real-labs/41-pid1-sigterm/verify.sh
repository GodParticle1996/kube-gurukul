#!/usr/bin/env bash
set -uo pipefail
source "$(dirname "$0")/../lib/verify.sh"
k() { kubectl -n lab41 "$@"; }
need_ns lab41
title 41-pid1-sigterm
k rollout status deploy/notify --timeout=120s >/dev/null || exit 2
worker=$(jp lab41 configmap/notify-worker '{.data.worker\.sh}')
contains "$worker" 'trap '"'"'echo "SIGTERM mila' && ok "Worker script wahi hai (SIGTERM handler ke saath)." \
  || bad "Worker script badal gayi hai." "Worker ka handler theek hai. Dikkat signal ke raaste mein hai."
# Purane Pod ke band hone tak ruko, phir naya Pod lo.
for i in {1..40}; do [[ $(k get pods -l app=notify --no-headers 2>/dev/null | wc -l) == 1 ]] && break; sleep 2; done
pod=$(newest_pod lab41 app=notify)
[[ -n "$pod" ]] || exit 2
sleep 6
log=$(mktemp); trap 'rm -f "$log"' EXIT
k logs -f "$pod" > "$log" 2>&1 &
logger=$!
sleep 1
start=$(date +%s)
k delete pod "$pod" --timeout=150s >/dev/null 2>&1
took=$(( $(date +%s) - start ))
sleep 1; kill "$logger" 2>/dev/null
grep -q '^SIGTERM mila' "$log" && ok "Worker ko SIGTERM mila." \
  || bad "Worker ko SIGTERM nahi mila." "Container ke andar PID 1 kaun hai? Kubernetes signal usi ko bhejta hai."
awk '/^SIGTERM mila/ {s=1} s && /^job [0-9]+: done$/ {d=1} END {exit !d}' "$log" && ok "Chalu job poora hua." \
  || bad "Chalu job beech mein kat gaya." "Job tabhi poora hoga jab worker khud signal sune."
(( took <= 15 )) && ok "Pod ${took}s mein band hua." \
  || bad "Pod band hone mein ${took}s lage." "Grace period ya preStop badhane se signal ka raasta nahi badalta."
k rollout status deploy/notify --timeout=90s >/dev/null && ok "Naya notify Pod chal raha hai." || bad "Naya notify Pod Ready nahi hua." "kubectl -n lab41 get pods dekho."
summary
