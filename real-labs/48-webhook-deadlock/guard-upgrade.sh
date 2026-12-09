#!/usr/bin/env bash
# Platform team ke upgrade jaisa: policy-guard ka Pod band, phir naya.
# Fix ke baad chalao. Guard wapas aana chahiye, aur pay-api ka rollout bhi chalna chahiye.
kubectl -n lab48-guard scale deploy/policy-guard --replicas=0
kubectl -n lab48-guard wait --for=delete pod -l app=policy-guard --timeout=60s
kubectl -n lab48-guard scale deploy/policy-guard --replicas=1
kubectl -n lab48-guard rollout status deploy/policy-guard --timeout=60s
