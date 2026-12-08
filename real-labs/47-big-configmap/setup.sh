#!/usr/bin/env bash
# Lab 47 setup: v1 rules (client-side apply), raat ka hotfix (kubectl edit), phir CI ki nayi file (v2) aur deploy.sh.
set -e
cd "$(dirname "$0")"
kubectl create namespace lab47 --dry-run=client -o yaml | kubectl apply -f -
v1=$(mktemp); ./rules-builder.sh v1 2200 > "$v1"
kubectl apply -f "$v1"; rm -f "$v1"
KUBE_EDITOR="$PWD/.hotfix-editor.sh" kubectl -n lab47 edit configmap fraud-rules
kubectl -n lab47 create configmap lab47-meta --from-literal=uid="$(kubectl -n lab47 get cm fraud-rules -o jsonpath='{.metadata.uid}')" \
  --dry-run=client -o yaml | kubectl apply -f -
./rules-builder.sh v2 5200 hotfix > fraud-rules.yaml
cat > deploy.sh <<'SH'
#!/usr/bin/env bash
# CI ka deploy step: nayi fraud rules cluster par lagao
set -e
kubectl apply -f fraud-rules.yaml
SH
chmod +x deploy.sh
echo
echo "✅ Lab 47 ready. fraud-rules.yaml: $(du -k fraud-rules.yaml | cut -f1) KB. CI ka deploy chalao: ./deploy.sh"
