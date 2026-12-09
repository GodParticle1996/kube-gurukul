#!/usr/bin/env bash
# Pehle Jobs (aur unke Pods) hatao, phir namespace. Seedha namespace delete karne par
# kabhi-kabhi Job ke Pod ka finalizer namespace ko "Terminating" mein atka deta hai.
kubectl -n lab61 delete jobs --all --cascade=foreground --wait=true --timeout=120s 2>/dev/null
kubectl delete ns lab61 --wait=true --timeout=120s
