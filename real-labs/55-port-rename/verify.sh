#!/usr/bin/env bash
set -uo pipefail
source "$(dirname "$0")/../lib/verify.sh"
k() { kubectl -n lab55 "$@"; }
need_ns lab55
title 55-port-rename
ver=$(jp lab55 deploy/pay-api '{.spec.template.spec.containers[0].env[?(@.name=="VERSION")].value}')
eq "$ver" "v2" && ok "pay-api v2 par hai (UPI timeout fix chalu)." \
  || bad "pay-api ab $ver par hai, v2 nahi." "Rollback se checkout chala, par UPI timeout fix gaya. v2 wapas lao (kubectl apply -f pay-api.yaml) aur Service theek karo."
ports=$(jp lab55 svc/pay-api '{range .spec.ports[*]}{.port}{" "}{end}')
contains " $ports" " 9090 " && ok "Service ka metrics port (9090) abhi bhi hai." \
  || bad "Service mein metrics port (9090) nahi bacha (ports: ${ports:-koi nahi})." "Merge patch poori ports list badal deta hai. pay-api-svc.yaml mein dono ports rakho aur apply karo."
k rollout status deploy/pay-api --timeout=60s >/dev/null 2>&1
st=$(jp lab55 deploy/pay-api '{.spec.replicas}|{.status.updatedReplicas}|{.status.availableReplicas}')
eq "$st" "2|2|2" && ok "Rollout poora: 2 Pods Ready." || bad "Rollout poora nahi (chahiye|naye|Ready = $st)." "kubectl -n lab55 get pods dekho."
api=$(k exec client -- curl -s -m 3 pay-api 2>/dev/null)
if eq "$api" "pay-api v2 ok"; then ok "client → pay-api:80 → \"$api\"."
elif contains "$api" "pay-api v"; then bad "client → pay-api:80 chalta hai, par jawab \"$api\" (v2 nahi)." "Purana version chal raha hai. v2 wapas lao, phir Service ko v2 ke port naam se milao."
else bad "client → pay-api:80 kaam nahi karta (koi jawab nahi)." "kubectl -n lab55 describe svc pay-api: api port ke Endpoints khaali? TargetPort ka naam Pod ke ports (describe pod) se milao."; fi
met=$(k exec client -- curl -s -m 3 pay-api:9090 2>/dev/null)
eq "$met" "up 1" && ok "client → pay-api:9090 (metrics) → \"$met\"." \
  || bad "Metrics port (9090) jawab nahi deta (${met:-koi jawab nahi})." "Grafana isi port se padhta hai. describe svc mein metrics port ke Endpoints dekho."
summary
