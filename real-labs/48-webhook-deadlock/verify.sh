#!/usr/bin/env bash
set -uo pipefail
source "$(dirname "$0")/../lib/verify.sh"
need_ns lab48
need_ns lab48-guard
title 48-webhook-deadlock
W=lab48-policy-guard
# Webhook ke selector ko label selector ki line mein badlo, taaki kubectl khud bataye ki kaun match hota hai.
sel_tpl() { echo '{{range .webhooks}}{{if eq .name "policy-guard.chaipay.io"}}{{with .'"$1"'}}{{range $k, $v := .matchLabels}}{{$k}}={{$v}},{{end}}{{range .matchExpressions}}{{if eq .operator "In"}}{{.key}} in ({{range $i, $x := .values}}{{if $i}},{{end}}{{$x}}{{end}}),{{else if eq .operator "NotIn"}}{{.key}} notin ({{range $i, $x := .values}}{{if $i}},{{end}}{{$x}}{{end}}),{{else if eq .operator "Exists"}}{{.key}},{{else}}!{{.key}},{{end}}{{end}}{{end}}{{end}}{{end}}'; }
selector() { local s; s=$(kubectl get validatingwebhookconfiguration $W -o go-template="$(sel_tpl "$1")" 2>/dev/null); echo "${s%,}"; }
ns_matched() { local s; s=$(selector namespaceSelector); if [[ -z "$s" ]]; then return 0; fi; kubectl get ns -l "$s" -o name 2>/dev/null | grep -qx "namespace/$1"; }

if ! kubectl get validatingwebhookconfiguration $W >/dev/null 2>&1; then
  bad "Webhook $W gayab hai." "Webhook hatane se payments ke Pods bina jaanch ban rahe hain. Webhook wapas lagao (./setup.sh dobara), phir sirf guard ka raasta kholo."
  summary; exit
fi
ok "Webhook $W abhi bhi laga hai."
fp=$(kubectl get validatingwebhookconfiguration $W -o jsonpath='{.webhooks[0].failurePolicy}')
eq "$fp" Fail && ok "failurePolicy: Fail. Guard band ho toh payments mein bina jaanch Pod nahi banega." \
  || bad "failurePolicy $fp hai." "Ignore ka matlab: guard band ho toh har Pod bina jaanch ban jaata hai. Policy chupchaap band. Fail wapas karo."
if ns_matched kube-system; then
  bad "⚠️ Webhook kube-system ko bhi pakad raha hai!" "Selector bahut khula hai. Guard band hua toh cluster ke system Pods bhi nahi banenge. Abhi ./cleanup.sh chalao ya selector theek karo."
fi
# Guard abhi aa raha ho toh pehle uska intezaar, warna probe jhootha fail dikhata.
kubectl -n lab48-guard rollout status deploy/policy-guard --timeout=60s >/dev/null 2>&1
out=$(kubectl -n lab48 run lab48-probe --image=busybox:1.36 --restart=Never --dry-run=server -- true 2>&1)
if contains "$out" "team' label"; then ok "payments (lab48) mein policy chal rahi hai: bina team label ka Pod mana."
elif contains "$out" "failed calling webhook"; then
  bad "lab48 mein naya Pod ban hi nahi sakta: webhook ko guard se jawab nahi mila." "Guard band hai. Pehle guard ko wapas lao: kubectl -n lab48-guard describe rs -l app=policy-guard (Events padho)."
else bad "lab48 mein bina team label ka Pod mana nahi hua." "payments ka label ya webhook ka selector badla hai? Policy payments par lagni chahiye. Output: ${out:0:160}"; fi
guard_free=no
ns_matched lab48-guard || guard_free=yes
if [[ $guard_free == no ]]; then
  os=$(selector objectSelector)
  pods=$(kubectl -n lab48-guard get pods -l app=policy-guard -o name 2>/dev/null)
  if [[ -n "$pods" && -n "$os" ]] && ! kubectl -n lab48-guard get pods -l "$os" -o name 2>/dev/null | grep -q policy-guard; then guard_free=yes; fi
fi
eq "$guard_free" yes && ok "Guard ke apne Pods webhook se bahar hain. Guard khud ko rok nahi sakta." \
  || bad "Webhook abhi bhi guard ke apne Pods ko jaanchta hai." "Guard band ho, toh naya guard Pod kaun jaanchega? Guard ke namespace (lab48-guard) ko webhook ke selector se bahar rakho."
av=$(jp lab48-guard deploy/policy-guard '{.status.availableReplicas}')
(( ${av:-0} >= 1 )) && ok "policy-guard chal raha hai (${av} Pod)." || bad "policy-guard ka koi Pod Ready nahi." "kubectl -n lab48-guard describe rs -l app=policy-guard (Events padho). Fix ke baad bhi na aaye toh: kubectl -n lab48-guard rollout restart deploy/policy-guard"
kubectl -n lab48 rollout status deploy/pay-api --timeout=90s >/dev/null 2>&1
ver=$(jp lab48 deploy/pay-api '{.spec.template.spec.containers[0].env[?(@.name=="RELEASE")].value}')
st=$(jp lab48 deploy/pay-api '{.spec.replicas}|{.status.updatedReplicas}|{.status.availableReplicas}|{.status.replicas}')
st=$(sed -E 's/\|\|/|0|/g; s/\|\|/|0|/g; s/\|$/|0/' <<<"$st")
IFS='|' read -r want upd avl tot <<<"$st"
[[ "$ver" == v2 && "$st" == "2|2|2|2" ]] && ok "pay-api v2 release poori (2/2 naye Pods)." \
  || bad "pay-api v2 release poori nahi: release $ver, naye Pods $upd/$want, Ready $avl, kul Pods $tot." "ReplicaSet der se fail ho raha tha, isliye ab woh minute bhar ruk kar dobara try karta hai. Jaldi chahiye toh: kubectl -n lab48 rollout restart deploy/pay-api"
summary
