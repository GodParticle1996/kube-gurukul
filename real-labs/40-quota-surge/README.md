# Lab 40 · Quota bhara, rollout atka

Ledger 3 Pods par chalta hai. Namespace par CPU ka quota 600m hai, aur har Pod 200m maangta hai. CI ne v2 release bheji. Pods sab Running dikhte hain, par customers ko abhi bhi v1 milta hai.

**Raasta**  
Deployment → nayi ReplicaSet → naya Pod → ResourceQuota (600m) → ❌ jagah nahi

## Lab shuru karo

```bash
cd real-labs/40-quota-surge
./setup.sh
```

## Dikkat dhoondho

```bash
kubectl -n lab40 rollout status deploy/ledger --timeout=90s
kubectl -n lab40 get rs
kubectl -n lab40 describe rs NAYI_REPLICASET
kubectl -n lab40 describe quota payments-quota
./verify.sh
```

**Dikhna chahiye**  
Rollout `exceeded its progress deadline` bolta hai. Nayi ReplicaSet `0 current / 1 desired` hai. Uske Events mein `FailedCreate ... exceeded quota: payments-quota, requested: requests.cpu=200m, used: requests.cpu=600m, limited: requests.cpu=600m` aata hai.

**Hint**  
Default rolling update (maxSurge 25%) pehle ek extra Pod banata hai. Quota mein us extra Pod ki jagah hai? Fix `ledger.yaml` mein karo, phir `kubectl apply -f ledger.yaml`.

<details><summary>Solution aur check</summary>

maxSurge 0 aur maxUnavailable 1: pehle ek purana Pod hatta hai, phir naya banta hai. Quota 600m hi rehta hai, aur rollout ke dauraan 2 Pods chalte rehte hain.

```bash
./solution/steps.sh
./verify.sh
```

maxUnavailable `34%` bhi chalta hai (3 ka 34% = 1). Dono 0 likhne par API mana karti hai: `may not be 0 when maxSurge is 0`. Recreate rollout poora kar deta hai, par beech mein saare Pods band hote hain: verify use fail karta hai. CPU request 150m karna kaam nahi karta: purane Pods abhi bhi 600m le rahe hain. Quota 800m karne se rollout ho jaata hai, par quota platform team ka hai: verify 600m maangta hai. Rollout ke baad quota wapas 600m kar do toh pass hota hai, par agli release par wahi dikkat phir aayegi.

</details>

## Cleanup

```bash
kubectl delete ns lab40
```
