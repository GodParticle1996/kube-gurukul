#!/usr/bin/env bash
# Haath se S3 cleanup (runbook). Sirf tab chalao jab operator yeh kaam na kar sake.
set -euo pipefail
month=${1:?"Mahina do, jaise: ./s3-rm.sh 2026-09"}
found=0
while read -r key path; do
  [[ "$path" == "$month"/* ]] || continue
  kubectl -n lab43 patch configmap s3-chaipay-reports --type=json -p="[{\"op\":\"remove\",\"path\":\"/data/$key\"}]" >/dev/null
  echo "delete: s3://chaipay-reports/$path"
  found=1
done < <(kubectl -n lab43 get configmap s3-chaipay-reports -o go-template='{{range $k, $v := .data}}{{$k}} {{$v}}{{"\n"}}{{end}}')
[[ $found == 1 ]] || echo "s3://chaipay-reports/$month/ mein koi file nahi."
