#!/usr/bin/env bash
set -uo pipefail
source "$(dirname "$0")/../lib/verify.sh"
k() { kubectl -n lab47 "$@"; }
need_ns lab47
title 47-big-configmap
cd "$(dirname "$0")"
out=$(./deploy.sh 2>&1); rc=$?
(( rc == 0 )) && ok "./deploy.sh chal gaya." || bad "./deploy.sh fail: $(echo "$out" | grep -v '^Warning' | head -1 | cut -c1-140)" "Error padho: kaunsa hissa 262144 bytes se bada hai? Wahi bhejna band karo."
ver=$(jp lab47 cm/fraud-rules '{.data.version\.txt}')
eq "$ver" v2 && ok "Cluster par v2 rules hain." || bad "Cluster par abhi $ver hai." "deploy.sh theek karo aur chalao."
rules=$(jp lab47 cm/fraud-rules '{.data.rules\.txt}')
n=$(printf '%s' "$rules" | grep -c '^R')
contains "$rules" "R99001" && (( n == 5201 )) && ok "Saari 5201 rules, raat ka hotfix bhi." || bad "Rules adhoori hain ($n, hotfix: $(contains "$rules" R99001 && echo haan || echo nahi))." "fraud-rules.yaml mat badlo. Woh CI ki file hai."
uid=$(jp lab47 cm/fraud-rules '{.metadata.uid}'); old=$(jp lab47 cm/lab47-meta '{.data.uid}')
[[ -n "$uid" && "$uid" == "$old" ]] && ok "Wahi ConfigMap hai (delete karke dobara nahi bani)." \
  || bad "ConfigMap delete karke dobara bani (UID badla)." "Prod mein delete + create ke beech naye Pods rules nahi paate. Lab dobara: kubectl delete ns lab47; ./setup.sh"
ann=$(jp lab47 cm/fraud-rules '{.metadata.annotations.kubectl\.kubernetes\.io/last-applied-configuration}' | wc -c)
(( ann < 262144 )) && ok "Annotation chhota hai ($ann bytes): agli badi file bhi chalegi." || bad "last-applied annotation $ann bytes ka hai." "Client-side apply poori file annotation mein rakhta hai."
summary
