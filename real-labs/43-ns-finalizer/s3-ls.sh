#!/usr/bin/env bash
# S3 bucket dekho. Lab mein bucket ki jagah ConfigMap s3-chaipay-reports hai.
out=$(kubectl -n lab43 get configmap s3-chaipay-reports -o go-template='{{range .data}}s3://chaipay-reports/{{.}}{{"\n"}}{{end}}') || exit 1
if [ -n "$out" ]; then echo "$out"; else echo "(bucket khaali)"; fi
