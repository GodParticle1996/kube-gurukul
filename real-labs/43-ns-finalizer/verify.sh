#!/usr/bin/env bash
set -uo pipefail
source "$(dirname "$0")/../lib/verify.sh"
k() { kubectl -n lab43 "$@"; }
need_ns lab43
title 43-ns-finalizer
ready=$(jp lab43 deploy/report-operator '{.status.readyReplicas}')
# Operator chal raha ho toh cleanup ko thoda waqt do.
if ge "${ready:-0}" 1; then
  for i in {1..20}; do kubectl get ns lab43-old >/dev/null 2>&1 || break; sleep 2; done
fi
files=$(k get configmap s3-chaipay-reports -o go-template='{{range .data}}{{.}} {{end}}') || exit 2
reports=$(kubectl -n lab43-old get reports -o name 2>/dev/null)
if kubectl get ns lab43-old >/dev/null 2>&1; then
  bad "lab43-old namespace abhi bhi hai." "Namespace ke conditions padho. Kaunsa finalizer bacha hai, aur woh kiska kaam hai?"
else
  ok "lab43-old namespace chala gaya."
fi
[[ -z "$reports" ]] && ok "q3-report bhi saaf hui." || bad "q3-report abhi bhi API mein hai." "Report ka finalizer kaun hatata hai? Namespace ko zabardasti hataya ho toh report peeche atki reh jaati hai."
contains "$files" "2026-09/" && bad "S3 mein 2026-09 ki files abhi bhi hain." "Finalizer ka matlab hai: delete se pehle koi kaam hona hai. Woh kaam kisne kiya?" || ok "S3 mein 2026-09 ki files saaf hain."
contains "$files" "2026-10/settlement.csv" && ok "2026-10 ki files bachi hain." || bad "2026-10 ki file gayab hai." "Sirf Q3 (2026-09) ki files hatni thi."
ge "${ready:-0}" 1 && ok "report-operator chal raha hai, agli reports ke liye." || bad "report-operator band hai." "Agli reports ke cleanup ke liye operator chalu rehna chahiye."
summary
