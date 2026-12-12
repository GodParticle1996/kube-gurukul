#!/usr/bin/env bash
set -uo pipefail
source "$(dirname "$0")/../lib/verify.sh"
cd "$(dirname "$0")"
k() { kubectl -n lab64 "$@"; }
need_ns lab64
title 64-sts-forced-rollback
sts_uid=$(jp lab64 cm/lab64-meta '{.data.sts}'); pvc_uids=$(jp lab64 cm/lab64-meta '{.data.pvcs}')
now_uid=$(jp lab64 sts/ledger '{.metadata.uid}')
if [[ -z "$now_uid" ]]; then bad "StatefulSet ledger hai hi nahi." "kubectl apply -f ledger.yaml se wapas banao (PVCs bache hain). Agli baar: poora StatefulSet delete mat karo."; summary; fi
if eq "$now_uid" "$sts_uid"; then ok "StatefulSet wahi hai (delete karke dobara nahi banaya)."
else bad "StatefulSet delete karke dobara banaya gaya." "Isse teeno Pods ek saath band hue: poora outage, quorum gaya. Sirf atka Pod hatana kaafi tha. ./setup.sh se dobara try karo."; fi
lost=""; for u in $pvc_uids; do k get pvc -o jsonpath='{range .items[*]}{.metadata.uid}{"\n"}{end}' | grep -qx "$u" || lost=1; done
if [[ -z "$lost" ]] && eq "$(k get pvc -l app=ledger --no-headers 2>/dev/null | grep -c Bound)" 3; then ok "Teeno disks (data-ledger-0/1/2) wahi, Bound."
else bad "Koi PVC badla ya gayab hai." "PVC mein ledger ka hisaab hai. Dikkat config mein thi, disk mein nahi. ./setup.sh se dobara try karo."; fi
mode=$(jp lab64 sts/ledger '{.spec.template.spec.containers[0].env[?(@.name=="LEDGER_MODE")].value}')
if eq "${mode:-safe}" "safe"; then ok "Live template: LEDGER_MODE ${mode:-safe}."
else bad "Live template mein LEDGER_MODE ${mode} hai." "ledger ka code sirf safe aur fast jaanta hai. Logs padho: kubectl -n lab64 logs ledger-2"; fi
if grep -Eq '^ *value: *"?safe"?' ledger.yaml && ! grep -Eq '^ *value: *"?strict"?' ledger.yaml; then ok "ledger.yaml (CI wali file) mein safe."
else bad "ledger.yaml mein abhi bhi strict hai." "Undo sirf cluster badalta hai, file nahi. CI ka agla apply yahi galti wapas laayega. File theek karke kubectl apply -f ledger.yaml"; fi
la=$(jp lab64 sts/ledger "{.metadata.annotations.kubectl\.kubernetes\.io/last-applied-configuration}")
if contains "$la" '"name":"LEDGER_MODE","value":"safe"'; then ok "kubectl ki yaad (last-applied) mein bhi safe."
else bad "last-applied mein abhi bhi strict hai." "File theek karne ke baad kubectl -n lab64 apply -f ledger.yaml chalao (undo is yaad ko nahi badalta)."; fi
k rollout status sts/ledger --timeout=60s >/dev/null 2>&1
upd=$(jp lab64 sts/ledger '{.status.updateRevision}'); cur=$(jp lab64 sts/ledger '{.status.currentRevision}'); ready=$(jp lab64 sts/ledger '{.status.readyReplicas}')
odd=$(k get pods -l app=ledger -o jsonpath='{range .items[*]}{.metadata.name}={.metadata.labels.controller-revision-hash}{"\n"}{end}' | grep -v "=${upd:-none}$" | cut -d= -f1 | tr '\n' ' ')
if eq "$ready" 3 && eq "$cur" "$upd" && [[ -z "$odd" ]]; then ok "Teeno Pods Ready, sab ek hi revision par ($upd)."
elif [[ -n "$odd" ]]; then bad "In Pods ka revision purana hai: ${odd}(updateRevision: $upd)." "Template theek hone ke baad bhi StatefulSet toote Pod ko khud nahi badalta. kubectl -n lab64 get pods -L controller-revision-hash dekho."
else bad "ledger abhi ${ready:-0}/3 Ready hai." "kubectl -n lab64 get pods -L controller-revision-hash; kubectl -n lab64 logs ledger-2"; fi
summary
