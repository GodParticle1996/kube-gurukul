#!/usr/bin/env bash
# Solution: readOnlyRootFilesystem rehne do. nginx ko sirf woh do jagah likhne do jahan use zaroorat hai:
#   /var/cache/nginx  (client_temp jaise temp folders)
#   /run              (nginx.pid)
# Dono par emptyDir: Pod ke saath bani, Pod ke saath mit jaane wali khaali jagah.
set -e
cd "$(dirname "$0")/.."
kubectl apply -f - <<'Y'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: web
  namespace: lab56
spec:
  replicas: 2
  selector:
    matchLabels:
      app: web
  template:
    metadata:
      labels:
        app: web
    spec:
      containers:
      - name: nginx
        image: nginx:1.27-alpine
        env:
        - name: RELEASE
          value: v2
        ports:
        - containerPort: 80
        readinessProbe:
          httpGet:
            path: /
            port: 80
          periodSeconds: 2
        securityContext:
          readOnlyRootFilesystem: true
        volumeMounts:
        - name: cache
          mountPath: /var/cache/nginx
        - name: run
          mountPath: /run
      volumes:
      - name: cache
        emptyDir: {}
      - name: run
        emptyDir: {}
Y
kubectl -n lab56 rollout status deploy/web --timeout=180s
kubectl -n lab56 get pods -l app=web
