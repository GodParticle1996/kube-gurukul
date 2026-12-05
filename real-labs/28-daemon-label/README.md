# 💓 Lab 28 · Dono agents bina alert gayab

🎯 Dono workers se notify ki heartbeat aa rahi hai?

## 🗺️ Raasta

Workers → notify Pods → ledger receiver → heartbeat alert

## 🎬 Kya hua

ChaiPay ne worker pool badla. Receiver chal raha hai. Dono agents ke messages band hain. Alert chup hai.

## Lab shuru karo

Repo root se lab kholo.

```bash
cd real-labs/28-daemon-label
kubectl apply -f setup.yaml
```

### 1. Agents ko gino

```bash
kubectl -n lab28 rollout status deploy/ledger --timeout=120s
kubectl -n lab28 get ds notify -o wide
kubectl -n lab28 get pods -l app=notify -o wide
```

👀 **Dikhna chahiye** — DESIRED, CURRENT aur READY zero hain. Notify ki Pod list khaali hai. Desired minus ready bhi zero hai.

### 2. Workers aur template milao

```bash
kubectl get nodes -L gurukul/zone
kubectl -n lab28 describe ds notify
kubectl -n lab28 get ds notify -o jsonpath='{.spec.template.spec.nodeSelector}{"\n"}'
kubectl get nodes -l chaipay.io/pool=legacy
```

👀 **Dikhna chahiye** — Ek worker zone-a mein hai aur doosra zone-b mein. Legacy pool ki node list khaali hai.

## 💡 Phas gaye?

1. Controller kitne agents chahta hai? Team ko kitne chahiye?
2. Notify ki placement shart ko worker labels se milao.

Fix se pehle `./verify.sh` chalao. ❌ ke saath hint milega.

<details><summary>📖 Solution aur check</summary>

Solution legacy selector hataakar required node affinity lagata hai. Dono worker zones eligible hote hain. Sirf purana selector hatana bhi chalega agar control-plane ki NoSchedule taint ke liye toleration nahi hai.

```bash
./solution/steps.sh
kubectl -n lab28 get pods -l app=notify -o wide
kubectl -n lab28 exec deploy/ledger -- cat /tmp/gurukul-worker /tmp/gurukul-worker2
./verify.sh
```

</details>

## 🧭 Decision recap

Har worker par ek Ready Pod dekho. Receiver mein recent heartbeat usi Pod ke UID se aani chahiye. Tumhari machine par Pod ke naam, UID aur heartbeat ka waqt alag hoga. Sirf ek zone chunne par ek agent milega. Sab taints tolerate karne par control-plane ko bhi gino.

## 🧹 Cleanup

```bash
kubectl delete ns lab28
```
