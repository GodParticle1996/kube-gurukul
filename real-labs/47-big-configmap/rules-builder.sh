#!/usr/bin/env bash
# CI ka "rules-builder": fraud rules ki ConfigMap YAML banata hai.
# ./rules-builder.sh VERSION GINTI [hotfix]   (hotfix = raat wali R99001 rule bhi daalo)
awk -v ver="$1" -v n="$2" -v hot="${3:-}" 'BEGIN {
  split("411111 438857 512345 601100 352800 371449 400022 450875", b, " ")
  printf "# rules-builder (CI) ne banayi: %d rules\n", n + (hot != "")
  print "apiVersion: v1"; print "kind: ConfigMap"; print "metadata:"; print "  name: fraud-rules"; print "  namespace: lab47"
  print "data:"; print "  version.txt: " ver; print "  rules.txt: |"
  if (hot != "") print "    R99001 block card_bin=438857 amount_gt=0 country=* # raat ka hotfix"
  for (i = 1; i <= n; i++)
    printf "    R%05d %s card_bin=%s amount_gt=%d country=%s\n", i, (i % 3 ? "block" : "review"), b[(i % 8) + 1], (i * 37) % 90000 + 1000, (i % 5 ? "IN" : "XX")
}'
