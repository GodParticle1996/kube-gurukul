#!/usr/bin/env bash
# Solution: CronJob ko ek-ek karke chalao. Pichhla Job chal raha ho toh naya Job nahi banega.
# Replace nahi: woh chalte Job ko maar deta hai. Suspend nahi: payouts ruk jaate.
set -e
kubectl -n lab53 patch cronjob payout-batch --type merge -p '{"spec":{"concurrencyPolicy":"Forbid"}}'
kubectl -n lab53 get cronjob payout-batch
echo "Ab 3-4 minute ruko, phir: kubectl -n lab53 logs deploy/ledger-db --tail=3 aur ./verify.sh"
