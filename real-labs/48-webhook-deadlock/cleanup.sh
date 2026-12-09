#!/usr/bin/env bash
# Pehle webhook hatao (poore cluster ka object), phir namespaces.
kubectl delete validatingwebhookconfiguration lab48-policy-guard --ignore-not-found
kubectl delete namespace lab48 lab48-guard --ignore-not-found
