#!/usr/bin/env bash
# Solution: file ko networking.k8s.io/v1 mein likho: backend.service.name + port.name, har path par pathType: Prefix.
set -e
cd "$(dirname "$0")/.."
cat > pay-web-ingress.yaml <<'Y'
# k8s/pay-web-ingress.yaml — v1 (Kubernetes 1.22+). /refunds route PR #812.
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: pay-web
  namespace: lab70
  annotations:
    kubernetes.io/ingress.class: nginx
spec:
  rules:
  - host: pay.chaipay.example
    http:
      paths:
      - path: /refunds
        pathType: Prefix
        backend:
          service:
            name: pay-refunds
            port:
              name: http
      - path: /
        pathType: Prefix
        backend:
          service:
            name: pay-web
            port:
              name: http
Y
kubectl apply -f pay-web-ingress.yaml
kubectl -n lab70 describe ingress pay-web | sed -n '/Rules:/,/Annotations/p'
./smoke-test.sh
