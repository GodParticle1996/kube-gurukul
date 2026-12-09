#!/usr/bin/env bash
# Solution: har worker par ek pay-gw (required anti-affinity), aur rule sirf usi version ke Pods par
# (matchLabelKeys pod-template-hash), taaki rollout na atke. Service Local hi rehti hai.
set -e
kubectl -n lab63 patch deploy pay-gw --type merge -p '{"spec":{"template":{"spec":{"affinity":{"podAntiAffinity":{"requiredDuringSchedulingIgnoredDuringExecution":[{"labelSelector":{"matchLabels":{"app":"pay-gw"}},"matchLabelKeys":["pod-template-hash"],"topologyKey":"kubernetes.io/hostname"}]}}}}}}'
kubectl -n lab63 rollout status deploy/pay-gw --timeout=180s
kubectl -n lab63 get pods -o wide
sleep 8
kubectl -n lab63 logs bank-lb --tail=4
