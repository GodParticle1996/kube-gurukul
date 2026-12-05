#!/usr/bin/env bash
set -o pipefail
source "$(dirname "$0")/../lib/verify.sh"
k() { kubectl -n lab35 "$@"; }
need_ns lab35
title "35-nginx-stop"
during_rollout() {
  k rollout status deploy/pay-api --timeout=90s || return 1
  local old ip client_file transfer bytes started=false noticed=false
  old=$(newest_pod lab35 app=pay-api)
  [[ -n "$old" ]] || return 1
  ip=$(k get pod "$old" -o jsonpath='{.status.podIP}') || return 1
  # Service mein sirf purane Pod ka endpoint ho, tabhi download usi Pod par shuru hogi.
  wait_ready_endpoint lab35 pay-api "$ip" || return 1
  k wait --for=condition=Ready pod/client --timeout=120s || return 1
  local headers i
  # Endpoint Ready hone ke baad Service ka network route thodi der se ban sakta hai.
  for i in {1..15}; do
    if headers=$(k exec client -- curl --connect-timeout 2 --max-time 3 -fsSI http://pay-api/statement.bin 2>/dev/null); then break; fi
    sleep 1
  done
  grep -Eiq '^Content-Length: 1048576[[:space:]]*$' <<< "$headers" || return 1
  client_file=$(k exec client -- mktemp) || return 1
  k exec client -- curl --max-time 45 -sS -o "$client_file" -w '%{http_code} %{size_download}\n' http://pay-api/statement.bin > "$scratch/curl" 2>&1 &
  transfer=$!
  for i in {1..30}; do
    bytes=$(k exec client -- wc -c "$client_file" 2>/dev/null | awk '{print $1}')
    if [[ "$bytes" =~ ^[0-9]+$ ]] && (( bytes > 0 && bytes < 1048576 )); then started=true; break; fi
    sleep 0.2
  done
  if $started && k rollout restart deploy/pay-api; then
    while kill -0 "$transfer" 2>/dev/null; do
      if [[ -n "$(k get pod "$old" --ignore-not-found -o jsonpath='{.metadata.deletionTimestamp}')" ]]; then noticed=true; break; fi
      sleep 0.2
    done
  fi
  local rc=0 digest
  wait "$transfer" || rc=$?
  cat "$scratch/curl"
  echo "curl exit=$rc"
  digest=$(k exec client -- sha256sum "$client_file") || return 1
  k exec client -- rm -f "$client_file" || return 1
  k rollout status deploy/pay-api --timeout=90s || return 1
  $started && $noticed && [[ "$rc" == 0 && "${digest%% *}" == 147932b83a641a0fefbf62835044f76f0c1df8b80908ddead7a4f73303eb83bd ]] &&
    grep -Fxq '200 1048576' "$scratch/curl"
}
scratch=$(mktemp -d) || exit 2
trap 'rm -f "$scratch/curl"; rmdir "$scratch"' EXIT
if during_rollout; then ok "Purana Pod band hote waqt poori statement mili"; else bad "Rollout mein statement poori milni chahiye" "Curl ka byte count aur purane NGINX Pod ka shutdown dekho."; fi
summary
