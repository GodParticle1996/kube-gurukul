# 💾 Disk khaali, shared memory bhari · Lab 24

🎯 Ledger ki report kis mount par rukti hai?

## 🗺️ Raasta

ledger → report.py → /dev/shm/report.buf · ledger-data PVC → /data

## 🎬 Kya hua

Finance ko report chahiye. Report ka size badhkar 12 MiB ho gaya hai. Ledger ka Pod Running hai.

## Lab shuru karo

Repo root se lab ki directory kholo.

```bash
cd real-labs/24-shm-full
kubectl apply -f setup.yaml
```

### 1. Ledger ki report dekho

```bash
kubectl -n lab24 rollout status deploy/ledger --timeout=120s
kubectl -n lab24 logs deploy/ledger
kubectl -n lab24 exec deploy/ledger -- python /app/report.py
```

👀 **Dikhna chahiye** — `report failed: [Errno 28] No space left on device`. Script exit 1 deti hai.

### 2. Dono mounts ki jagah milao

```bash
kubectl -n lab24 exec deploy/ledger -- df -h /data /dev/shm
kubectl -n lab24 describe pod -l app=ledger
kubectl -n lab24 get pvc ledger-data
kubectl get storageclass standard
```

👀 **Dikhna chahiye** — /data par disk ki jagah hai. /dev/shm par tmpfs ki capacity 8.0M hai. Volumes mein `Medium: Memory` aur `SizeLimit: 8Mi` milte hain. /data ke disk ka naam aur size tumhari machine par alag hoga.

## 💡 Phas gaye?

1. Error dene wali file ka path dekho.
2. File ke mount ki limit ko 12 MiB se milao.

Pehle `./verify.sh` chalao. Broken setup par ❌ ke saath hint milega.

<details><summary>📖 Solution aur check</summary>

Solution /dev/shm ki limit 32Mi karta hai. Memory emptyDir se sizeLimit hatana bhi chalta hai. Shm ka mount aur uski volume entry dono hataoge toh runtime ka default 64M mount milega. /data ka PVC rakho.

```bash
./solution/steps.sh
./verify.sh
```

</details>

## 🧭 Decision recap

Ledger ko `report ok: 12582912 bytes` milna chahiye. Memory volume ki capacity aur container ka memory budget alag check karo.

### Bonus · Container ke memory budget ka asar

Alag Pod mein 256Mi ka memory volume hai. Writer ka memory limit 128Mi hai. Writer 200Mi likhne ki koshish karega.

```bash
kubectl apply -f bonus-oom.yaml
kubectl -n lab24 wait --for=jsonpath='{.status.phase}'=Failed pod/memory-budget --timeout=120s
kubectl -n lab24 get pod memory-budget -o jsonpath='{.status.containerStatuses[0].state.terminated.reason}{" "}{.status.containerStatuses[0].state.terminated.exitCode}{"\n"}'
```

👀 **Dikhna chahiye** — `OOMKilled 137`. Memory volume mein likhe pages writer ke memory budget mein gine gaye.

## 🧹 Cleanup

```bash
kubectl delete ns lab24
```
