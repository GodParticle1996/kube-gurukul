#!/usr/bin/env bash
set -uo pipefail
source "$(dirname "$0")/../lib/verify.sh"
cd "$(dirname "$0")"
need_ns lab66
title 66-crd-stored-versions
# kubectl ka discovery cache taaza karo (purane CRD roop ki yaad se jhootha "Unable to list" na aaye).
kubectl api-resources --api-group=chaipay.io >/dev/null 2>&1 || true
vers=$(kubectl get crd payroutes.chaipay.io -o jsonpath='{.spec.versions[*].name}' 2>/dev/null)
stored=$(kubectl get crd payroutes.chaipay.io -o jsonpath='{.status.storedVersions}' 2>/dev/null)
if [[ -z "$vers" ]]; then bad "CRD payroutes.chaipay.io hai hi nahi." "CRD delete karne se saare PayRoutes bhi jaate hain. ./setup.sh se dobara."; summary; fi
if eq "$vers" "v1"; then ok "CRD mein sirf v1 (CI ki file lag gayi)."
else bad "CRD mein abhi versions: $vers." "Kaam hai v1alpha1 hatana. Pehle data migrate, phir kubectl apply -f payroute-crd.yaml"; fi
if eq "$stored" '["v1"]'; then ok "storedVersions: [\"v1\"]."
else bad "storedVersions: $stored." "StorageVersionMigration Succeeded hone ke baad yeh apne aap [\"v1\"] hota hai: kubectl apply -f migrate-payroutes.yaml"; fi
list=$(kubectl -n lab66 get payroutes.v1.chaipay.io -o jsonpath='{range .items[*]}{.metadata.name}={.spec.weight} {end}' 2>&1)
if [[ $? -eq 0 ]] && eq "$(echo "$list" | tr ' ' '\n' | grep -c '=')" 3; then ok "Teeno PayRoutes padhne layak: $list"
else bad "PayRoutes padhe nahi ja rahe: $(echo "$list" | head -c 160)" "Data abhi bhi v1alpha1 mein hai, aur CRD se v1alpha1 hat gaya. Pehle purani file wapas: kubectl apply -f payroute-crd.prev.yaml. Phir migration."; fi
want=$(jp lab66 cm/lab66-meta '{.data.uids}')
now=$(kubectl -n lab66 get payroutes.v1.chaipay.io -o jsonpath='{range .items[*]}{.metadata.uid}{" "}{end}' 2>/dev/null)
miss=""; for u in $want; do contains " $now " " $u " || miss=1; done
if [[ -z "$miss" && -n "$now" ]] && contains "$list" "upi-hdfc=60"; then ok "PayRoutes wahi (delete karke naye nahi bane), weights wahi."
else bad "PayRoutes badal gaye ya delete hue." "Data ko migrate karna tha, mitana nahi. ./setup.sh se dobara."; fi
summary
