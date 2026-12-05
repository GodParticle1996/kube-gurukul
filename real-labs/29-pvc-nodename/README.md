# 💽 Lab 29 · Node mila, phir bhi disk Pending

🎯 Worker milne ke baad bhi ledger ki file kyun nahi khul rahi?

## 🗺️ Raasta

Ledger Pod → spool claim → standard StorageClass → SSD worker

## 🎬 Kya hua

ChaiPay ne ledger ko SSD worker ke liye badla. Finance ki settlement file abhi taiyaar nahi hai.

## Lab shuru karo

Repo root se lab kholo.

```bash
cd real-labs/29-pvc-nodename
kubectl apply -f setup.yaml
```

### 1. Pod aur disk claim dekho

```bash
kubectl -n lab29 get pods -l app=ledger -o wide
kubectl -n lab29 get pvc spool
kubectl -n lab29 describe pvc spool
kubectl -n lab29 describe pod -l app=ledger
kubectl -n lab29 get events --sort-by=.lastTimestamp
```

👀 **Dikhna chahiye** — Worker2 par ledger 0/1 ContainerCreating hai. PVC Pending hai. Claim event mein WaitForFirstConsumer milta hai. Pod ka FailedMount event kehta hai ki PVC bound nahi hai. Events aane mein kuch waqt lag sakta hai.

### 2. StorageClass aur placement padho

```bash
kubectl get sc standard
kubectl -n lab29 get deploy ledger -o yaml
kubectl get nodes -L disktype
```

👀 **Dikhna chahiye** — Binding mode WaitForFirstConsumer hai. Worker2 par disktype=ssd hai. Template mein dekho ki ledger ko worker2 ka naam kaise mila.

## 💡 Phas gaye?

1. Pod ki NODE column aur claim ki phase alag padho.
2. Local-path ko worker chunne ka signal kaun deta hai?

Fix se pehle `./verify.sh` chalao. ❌ ke saath hint milega.

<details><summary>📖 Solution aur check</summary>

Solution nodeName hataakar nodeSelector mein disktype=ssd rakhta hai. Required nodeAffinity mein wahi label dena bhi chalta hai. Agar pehle claim delete kar diya tha, PVC Terminating reh sakta hai. Is disposable lab ko fir shuru karne ke liye lab29 namespace saaf karo aur setup dobara lagao.

```bash
./solution/steps.sh
kubectl -n lab29 get pvc spool
kubectl -n lab29 describe pvc spool
kubectl -n lab29 exec deploy/ledger -- cat /spool/marker
./verify.sh
```

</details>

## 🧭 Decision recap

Binding ke baad claim par volume.kubernetes.io/selected-node dekho. Ledger ke Pod se /spool/marker padhne par ready milta hai. Tumhari machine par volume aur Pod ke naam alag honge. Verify usi mount mein ek nayi file likhkar bhi padhta hai.

## 🧹 Cleanup

```bash
kubectl delete ns lab29
```
