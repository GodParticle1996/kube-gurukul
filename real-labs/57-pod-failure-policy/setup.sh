#!/usr/bin/env bash
# Lab 57 setup: refund-batch Job chalao. Input file ki row 41 galat hai.
set -e
cd "$(dirname "$0")"
kubectl apply -f setup.yaml
kubectl -n lab57 delete job refund-batch --ignore-not-found >/dev/null
kubectl apply -f refund-batch.yaml
echo
echo "✅ Lab 57 ready. refund-batch chal rahi hai. Dekho kya hota hai: kubectl -n lab57 get pods -w"
echo "   (Job ko poora fail hone mein ~3 minute lagte hain.)"
