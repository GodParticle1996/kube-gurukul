#!/usr/bin/env bash
# Solution: volumeClaimTemplates immutable hai. StatefulSet object ko orphan karke hatao (Pods aur PVCs chalte rehte hain),
# naye template se dobara banao (wahi Pods apna lete hai), phir purane PVCs par label haath se.
set -e
cd "$(dirname "$0")/.."
kubectl -n lab68 delete sts ledger --cascade=orphan
kubectl apply -f ledger.yaml
kubectl -n lab68 label pvc -l app=ledger backup=daily
kubectl -n lab68 get pvc -l backup=daily
kubectl -n lab68 get pods -l app=ledger
