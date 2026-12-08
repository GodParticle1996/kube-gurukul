# Lab 44 · Ek volume, do Pods

Ledger apni WAL file ek volume par likhta hai. Pichhle mahine do Pods ne ek saath likha, aur entries kharab hui. Isliye volume ab `ReadWriteOncePod` (RWOP) hai: ek waqt par sirf ek Pod. CI ne v2 release bheji, aur rollout atak gaya.

**Raasta**  
Deployment (RollingUpdate) → naya v2 Pod pehle → volume purane v1 Pod ke paas → ❌ naya Pod Pending

## Lab shuru karo

```bash
cd real-labs/44-rwop-rollout
./setup.sh
```

## Dikkat dhoondho

```bash
kubectl -n lab44 rollout status deploy/ledger --timeout=90s
kubectl -n lab44 get pods
kubectl -n lab44 describe pod PENDING_POD
kubectl -n lab44 describe pvc ledger-wal
./verify.sh
```

**Dikhna chahiye**  
Rollout `exceeded its progress deadline` bolta hai. Pending Pod ke Events mein `2 node(s) unavailable due to PersistentVolumeClaim with ReadWriteOncePod access mode already in-use by another pod` aata hai. PVC ka `Access Modes: RWOP` hai, aur `Used By` mein dono Pods hain.

**Hint**  
RollingUpdate pehle naya Pod chalata hai, phir purana band karta hai. RWOP volume do Pods ko ek saath nahi milta. Fix `ledger.yaml` mein karo, phir `kubectl apply -f ledger.yaml`.

<details><summary>Solution aur check</summary>

Strategy `Recreate`: pehle purana Pod band, volume khaali, phir naya Pod. `rollingUpdate` wala hissa bhi hatao. Recreate ke saath woh rakha toh API mana karti hai: `spec.strategy.rollingUpdate: Forbidden: may not be specified when strategy type is 'Recreate'`.

```bash
./solution/steps.sh
./verify.sh
```

RollingUpdate ke saath `maxSurge: 0` (aur `maxUnavailable: 1`) bhi chalta hai. PVC ko RWO karna kaam nahi karta: bana hua PVC ka access mode nahi badalta (`spec is immutable`). Pending Pod delete karo toh naya Pending Pod aata hai. Purana Pod delete karo toh kabhi-kabhi naya Pod volume le leta hai aur rollout ho jaata hai. Par strategy wahi rehti hai, isliye verify fail karta hai: agli release phir atkegi. PVC delete karna mat: WAL ka data jaata hai.

</details>

## Cleanup

```bash
kubectl delete ns lab44
```
