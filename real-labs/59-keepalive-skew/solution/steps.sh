#!/usr/bin/env bash
# Solution: pay-api ko connection ki had do. Har connection ~50 requests ke baad band,
# checkout naya connection banata hai, aur Service use kisi bhi Pod par bhejti hai.
set -e
kubectl -n lab59 set env deploy/pay-api MAX_REQUESTS_PER_CONN=50
kubectl -n lab59 rollout status deploy/pay-api --timeout=120s
sleep 20
kubectl -n lab59 logs deploy/checkout --tail=2
