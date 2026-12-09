#!/usr/bin/env bash
# Solution, do kadam:
#  1) restartPolicy Never. Job ki template badal nahi sakti, isliye Job delete karke dobara banao.
#     Ab fail hua Pod bachta hai, aur uske logs asli wajah batate hain.
#  2) Logs: "DB host ledger-db nahi mila". Service ka naam ledger-pg hai. DB_HOST theek karo.
set -e
cd "$(dirname "$0")/.."
tmp=$(mktemp); trap 'rm -f "$tmp"' EXIT
kubectl -n lab49 delete job ledger-migrate
sed 's/restartPolicy: OnFailure/restartPolicy: Never/' ledger-migrate.yaml > "$tmp"
kubectl apply -f "$tmp"
kubectl -n lab49 wait --for=condition=failed job/ledger-migrate --timeout=180s
kubectl -n lab49 get pods -l job-name=ledger-migrate
kubectl -n lab49 logs job/ledger-migrate
kubectl -n lab49 get svc
kubectl -n lab49 delete job ledger-migrate
sed -e 's/restartPolicy: OnFailure/restartPolicy: Never/' -e 's/value: ledger-db/value: ledger-pg/' ledger-migrate.yaml > "$tmp"
kubectl apply -f "$tmp"
kubectl -n lab49 wait --for=condition=complete job/ledger-migrate --timeout=120s
kubectl -n lab49 logs job/ledger-migrate
