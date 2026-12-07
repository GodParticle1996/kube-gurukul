#!/usr/bin/env bash
set -uo pipefail
source "$(dirname "$0")/../lib/verify.sh"
k() { kubectl -n lab38 "$@"; }
need_ns lab38
title 38-hpa-unknown
k rollout status deploy/pay-api --timeout=90s || exit 2
# Sidecar hatana fix nahi hai: log-agent ka kaam bhi chahiye.
ctrs=$(k get deploy pay-api -o jsonpath='{.spec.template.spec.containers[*].name}') || exit 2
if [[ " $ctrs " != *" pay-api "* || " $ctrs " != *" log-agent "* ]]; then
  bad "pay-api aur log-agent dono containers chahiye." "log-agent logs bhejta hai. Use hatao mat, theek karo."
  summary
fi
end=$((SECONDS+120))
while (( SECONDS < end )); do
  sample=$(k get hpa pay-api -o go-template='{{.spec.scaleTargetRef.name}}|{{range .spec.metrics}}{{if eq .type "Resource"}}{{.resource.name}}={{.resource.target.averageUtilization}}{{end}}{{if eq .type "ContainerResource"}}{{.containerResource.name}}={{.containerResource.target.averageUtilization}}{{end}}{{end}}|{{range .status.conditions}}{{if eq .type "ScalingActive"}}{{.status}}/{{.reason}}{{end}}{{end}}|{{range .status.currentMetrics}}{{if eq .type "Resource"}}{{if eq .resource.name "cpu"}}{{.resource.current.averageUtilization}}{{end}}{{end}}{{if eq .type "ContainerResource"}}{{if eq .containerResource.name "cpu"}}{{.containerResource.current.averageUtilization}}{{end}}{{end}}{{end}}') || exit 2
  if [[ "$sample" =~ ^pay-api\|cpu=50\|True/ValidMetricFound\|[0-9]+$ ]]; then ok "HPA ne CPU ka percent nikala ($sample)."; summary; fi
  sleep 3
done
bad "HPA ko CPU ka percent chahiye." "Har container ki CPU request aur metrics-server ki reading dekho."
summary
