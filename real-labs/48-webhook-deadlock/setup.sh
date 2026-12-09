#!/usr/bin/env bash
# Lab 48 setup: policy-guard (webhook server) + pay-api. Security team ka webhook lagta hai.
# Phir raat 2 baje: guard ka upgrade (0 → 1 Pod) aur CI ki pay-api v2 release.
# Zaroorat: openssl (TLS certificate banane ke liye).
set -e
cd "$(dirname "$0")"
command -v openssl >/dev/null || { echo "❌ openssl chahiye (sudo apt install openssl)"; exit 2; }
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
host=policy-guard.lab48-guard.svc
openssl req -x509 -newkey rsa:2048 -nodes -days 30 -subj "/CN=lab48-policy-guard-ca" -keyout "$tmp/ca.key" -out "$tmp/ca.crt" 2>/dev/null
openssl req -newkey rsa:2048 -nodes -subj "/CN=$host" -keyout "$tmp/tls.key" -out "$tmp/tls.csr" 2>/dev/null
printf 'subjectAltName=DNS:%s' "$host" > "$tmp/san.ext"
openssl x509 -req -in "$tmp/tls.csr" -CA "$tmp/ca.crt" -CAkey "$tmp/ca.key" -CAcreateserial -days 30 -extfile "$tmp/san.ext" -out "$tmp/tls.crt" 2>/dev/null
for ns in lab48 lab48-guard; do kubectl create namespace $ns --dry-run=client -o yaml | kubectl apply -f -; done
kubectl -n lab48-guard create secret tls guard-tls --cert="$tmp/tls.crt" --key="$tmp/tls.key" --dry-run=client -o yaml | kubectl apply -f -
kubectl -n lab48-guard create configmap guard-code --from-file=guard.py --dry-run=client -o yaml | kubectl apply -f -
kubectl apply -f setup.yaml
kubectl -n lab48-guard rollout status deploy/policy-guard --timeout=180s
kubectl -n lab48 rollout status deploy/pay-api --timeout=180s
sed "s|CA_BUNDLE|$(base64 < "$tmp/ca.crt" | tr -d '\n')|" webhook.yaml | kubectl apply -f -
# Security team: "har namespace par policy lagao" (guard ka apna namespace bhi)
kubectl label namespace lab48 lab48-guard chaipay.io/policy=enforced --overwrite
sleep 3
echo "--- Raat 2 baje: policy-guard ka upgrade (Pod band, phir naya)"
kubectl -n lab48-guard scale deploy/policy-guard --replicas=0
kubectl -n lab48-guard wait --for=delete pod -l app=policy-guard --timeout=60s
kubectl -n lab48-guard scale deploy/policy-guard --replicas=1
echo "--- CI: pay-api v2 release"
kubectl apply -f pay-api.yaml
sleep 5
echo
echo "✅ Lab 48 ready. pay-api v2 ki release atki hai. Ab: kubectl -n lab48 rollout status deploy/pay-api --timeout=10s"
echo "⚠️ Lab ke baad ./cleanup.sh zaroor chalao. Webhook poore cluster ka object hai."
