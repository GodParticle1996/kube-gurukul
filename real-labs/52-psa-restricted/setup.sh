#!/usr/bin/env bash
# Lab 52 setup: pay-api v4 chalao (securityContext likha hi nahi). Phir security team namespace par
# Pod Security "restricted" lagati hai (Warning aati hai, par chalte Pods chalte rahte hain).
# Phir node patching: drain Pods ko nikaalta hai. Yahan hum wahi Pods delete karte hain (nodes ko nahi chhedte).
set -e
cd "$(dirname "$0")"
kubectl apply -f setup.yaml
kubectl apply -f pay-api.yaml
kubectl -n lab52 rollout status deploy/pay-api --timeout=180s
echo
echo "🛡️  Security team: payments jaisa namespace ab 'restricted' (dekho, Warning aati hai):"
kubectl label ns lab52 pod-security.kubernetes.io/enforce=restricted pod-security.kubernetes.io/warn=restricted --overwrite
kubectl -n lab52 get pods
echo
echo "🔧 Raat 2 baje node patching: drain ne pay-api ke Pods nikaale..."
kubectl -n lab52 delete pod -l app=pay-api --wait=false
sleep 5
echo
echo "✅ Lab 52 ready. pay-api ke Pods wapas nahi aaye. Ab: kubectl -n lab52 get deploy,pods"
