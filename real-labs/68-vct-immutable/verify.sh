#!/usr/bin/env bash
set -uo pipefail
source "$(dirname "$0")/../lib/verify.sh"
cd "$(dirname "$0")"
k() { kubectl -n lab68 "$@"; }
need_ns lab68
title 68-vct-immutable
pod_uids=$(jp lab68 cm/lab68-meta '{.data.pods}'); pvc_uids=$(jp lab68 cm/lab68-meta '{.data.pvcs}')
if [[ -z "$(jp lab68 sts/ledger '{.metadata.uid}')" ]]; then bad "StatefulSet ledger hai hi nahi." "kubectl apply -f ledger.yaml se wapas banao (PVCs bache hain)."; summary; fi
gone=""; for u in $pod_uids; do k get pods -o jsonpath='{range .items[*]}{.metadata.uid}{"\n"}{end}' | grep -qx "$u" || gone=1; done
if [[ -z "$gone" ]]; then ok "Teeno ledger Pods wahi hain (koi band nahi hua)."
else bad "Ledger ke Pods band hokar dobara bane." "StatefulSet ko seedha delete (ya replace --force) karne se Pods bhi jaate hain: ledger down. Sirf StatefulSet object hatana tha: --cascade=orphan. ./setup.sh se dobara try karo."; fi
lost=""; for u in $pvc_uids; do k get pvc -o jsonpath='{range .items[*]}{.metadata.uid}{"\n"}{end}' | grep -qx "$u" || lost=1; done
if [[ -z "$lost" ]] && eq "$(k get pvc -l app=ledger --no-headers 2>/dev/null | grep -c Bound)" 3; then ok "Teeno disks (data-ledger-0/1/2) wahi, Bound."
else bad "Koi PVC badla ya gayab hai." "PVC mein ledger ka data hai. Label ke liye PVC delete nahi karte. ./setup.sh se dobara try karo."; fi
vct=$(jp lab68 sts/ledger '{.spec.volumeClaimTemplates[0].metadata.labels.backup}')
if eq "$vct" daily; then ok "Live StatefulSet ke template mein backup=daily (naye PVCs ko bhi milega)."
else bad "Live StatefulSet ke volumeClaimTemplates mein backup label nahi." "volumeClaimTemplates badal nahi sakte (immutable). StatefulSet ko --cascade=orphan se hatao, phir kubectl apply -f ledger.yaml"; fi
la=$(jp lab68 sts/ledger "{.metadata.annotations.kubectl\.kubernetes\.io/last-applied-configuration}")
if grep -q 'backup: daily' ledger.yaml && contains "$la" '"labels":{"backup":"daily"}'; then ok "ledger.yaml (CI wali file) aur kubectl ki yaad (last-applied), dono mein backup=daily."
else bad "File aur live ka milaan nahi." "ledger.yaml mein label rakho aur usi file se kubectl apply -f ledger.yaml chalao."; fi
n=$(k get pvc -l backup=daily --no-headers 2>/dev/null | wc -l | tr -d ' ')
if eq "$n" 3; then ok "Snapper ko teeno PVCs milenge (backup=daily: 3)."
else bad "backup=daily wale PVCs: ${n:-0}/3." "Template sirf naye PVCs par lagta hai. Purane PVCs par label haath se: kubectl -n lab68 label pvc -l app=ledger backup=daily"; fi
ready=$(jp lab68 sts/ledger '{.status.readyReplicas}')
if eq "$ready" 3; then ok "ledger 3/3 Ready."
else bad "ledger ${ready:-0}/3 Ready." "kubectl -n lab68 get pods -l app=ledger"; fi
summary
