#!/usr/bin/env bash
# Solution: pehle data migrate (StorageVersionMigration), Succeeded ka intezaar, phir v1alpha1 hatao.
set -e
cd "$(dirname "$0")/.."
kubectl get crd payroutes.chaipay.io -o jsonpath='{.status.storedVersions}'; echo
kubectl apply -f migrate-payroutes.yaml
kubectl wait --for=condition=Succeeded storageversionmigration/payroutes-to-v1 --timeout=180s
kubectl get storageversionmigrations
kubectl get crd payroutes.chaipay.io -o jsonpath='{.status.storedVersions}'; echo
kubectl apply -f payroute-crd.yaml
kubectl get crd payroutes.chaipay.io
kubectl -n lab66 get pr
