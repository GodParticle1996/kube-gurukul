#!/usr/bin/env bash
# Raat ka on-call "kubectl edit" se hotfix daalta hai: pehli rule se pehle R99001.
f="$1"; t=$(mktemp)
awk '!done && /^    R00001 / { print "    R99001 block card_bin=438857 amount_gt=0 country=* # raat ka hotfix"; done = 1 } { print }' "$f" > "$t" && cat "$t" > "$f"; rm -f "$t"
