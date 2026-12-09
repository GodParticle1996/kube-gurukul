#!/usr/bin/env bash
set -uo pipefail
source "$(dirname "$0")/../lib/verify.sh"
k() { kubectl -n lab49 "$@"; }
need_ns lab49
title 49-job-lost-logs
if ! k get job ledger-migrate >/dev/null 2>&1; then
  bad "Job ledger-migrate nahi mili." "Job delete karne ke baad file se dobara banao: kubectl apply -f ledger-migrate.yaml"
  summary; exit
fi
k wait --for=condition=complete job/ledger-migrate --timeout=60s >/dev/null 2>&1
done=$(jp lab49 job/ledger-migrate '{.status.conditions[?(@.type=="Complete")].status}')
eq "$done" True && ok "Job ledger-migrate Complete hai." \
  || bad "Job abhi Complete nahi hai." "Job ke Pod ke logs padho. Agar Pod hi nahi dikhta, toh pehle socho: Pod gaya kahan?"
rp=$(jp lab49 job/ledger-migrate '{.spec.template.spec.restartPolicy}')
eq "$rp" Never && ok "restartPolicy: Never. Agli baar fail hone par bhi Pod aur uske logs bachenge." \
  || bad "restartPolicy abhi $rp hai." "OnFailure mein Pod ke andar hi restart hota hai. backoffLimit par Job us Pod ko delete kar deti hai, logs ke saath. Never rakho."
host=$(jp lab49 job/ledger-migrate '{.spec.template.spec.containers[0].env[?(@.name=="DB_HOST")].value}')
eq "$host" ledger-pg && ok "DB_HOST ab ledger-pg hai (asli Service ka naam)." \
  || bad "DB_HOST $host hai." "kubectl get svc se DB ki Service ka asli naam dekho."
if k get svc ledger-db >/dev/null 2>&1; then
  bad "ledger-db naam ki nayi Service bani hai." "Galat naam ke liye nayi Service banane se migration galat naam par tika rehta hai. Service hatao, Job mein naam theek karo."
else ok "Koi jugaad Service (ledger-db) nahi bani."; fi
logs=$(k logs job/ledger-migrate 2>/dev/null)
contains "$logs" "migration v42 poori" && ok "Logs: migration v42 poori." \
  || bad "Logs mein 'migration v42 poori' nahi mila." "kubectl -n lab49 logs job/ledger-migrate chalao."
summary
