#!/usr/bin/env bash
# CI smoke test: live Ingress padh kar batata hai ki kaunsa URL kis Service par jaayega (ingress-nginx jaisa).
# Prefix / ImplementationSpecific = shuruaat milni chahiye (/refunds → /refunds aur /refunds/...). Exact = poora URL.
# Sabse lamba match jeetta hai. (Kind mein ingress controller nahi hai, isliye rules padh kar check.)
set -u
NS=${NS:-lab70}
paths=$(kubectl -n "$NS" get ingress pay-web -o jsonpath='{range .spec.rules[0].http.paths[*]}{.path}{" "}{.pathType}{" "}{.backend.service.name}{"\n"}{end}' 2>/dev/null) \
  || { echo "FAIL  Ingress pay-web nahi mila"; exit 1; }
class=$(kubectl -n "$NS" get ingress pay-web -o jsonpath='{.spec.ingressClassName}')
[ -z "$class" ] && class=$(kubectl -n "$NS" get ingress pay-web -o jsonpath='{.metadata.annotations.kubernetes\.io/ingress\.class}')
route() {
  local best="none" len=-1 p t svc
  while read -r p t svc; do
    [ -z "$p" ] && continue
    case "$t" in
      Exact) [ "$1" = "$p" ] || continue ;;
      Prefix|ImplementationSpecific) if [ "$p" != "/" ]; then [ "$1" = "$p" ] || [[ "$1" == "${p%/}/"* ]] || continue; fi ;;
      *) continue ;;
    esac
    if [ ${#p} -gt $len ]; then best=$svc; len=${#p}; fi
  done <<< "$paths"
  echo "$best"
}
fail=0
if [ "$class" = nginx ]; then echo "PASS  class → nginx"; else echo "FAIL  class → ${class:-<none>} (chahiye: nginx)"; fail=$((fail+1)); fi
for pair in "/ pay-web" "/refunds pay-refunds" "/refunds/R-1001 pay-refunds"; do
  set -- $pair; got=$(route "$1")
  if [ "$got" = "$2" ]; then echo "PASS  $1 → $got"; else echo "FAIL  $1 → $got (chahiye: $2)"; fail=$((fail+1)); fi
done
if [ $fail -eq 0 ]; then echo "SMOKE OK"; else echo "SMOKE FAIL: $fail check galat"; exit 1; fi
