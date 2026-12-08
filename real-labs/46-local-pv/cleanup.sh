#!/usr/bin/env bash
# Lab 46 cleanup: setup ne jis node ko cordon kiya tha, use wapas uncordon karo. Phir namespace hatao.
node=$(kubectl -n lab46 get configmap lab46-meta -o jsonpath='{.data.node}' 2>/dev/null)
if [ -n "$node" ]; then kubectl uncordon "$node"; else echo "lab46-meta nahi mila. kubectl get nodes chalao: koi SchedulingDisabled ho toh kubectl uncordon NODE"; fi
kubectl delete ns lab46 --ignore-not-found
