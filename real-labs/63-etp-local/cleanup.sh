#!/usr/bin/env bash
# Lab 63 cleanup: dono workers uncordon (agar koi atka ho), phir namespace hatao.
for n in $(kubectl -n lab63 get configmap lab63-meta -o jsonpath='{.data.w1} {.data.w2}' 2>/dev/null); do kubectl uncordon "$n" >/dev/null; done
kubectl delete ns lab63 --ignore-not-found
