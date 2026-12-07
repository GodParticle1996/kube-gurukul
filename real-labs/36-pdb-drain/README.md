# Lab 36 · Drain atka, worker patch nahi hua

Platform team ko ek worker par kernel patch lagana hai. `kubectl drain` chalta hai, par khatam nahi hota.

**Raasta**  
kubectl drain → ledger Pod ko evict karo → PodDisruptionBudget (PDB) mana karta hai

## Lab shuru karo

```bash
cd real-labs/36-pdb-drain
kubectl apply -f setup.yaml
kubectl -n lab36 rollout status deploy/ledger
```

## Drain karke dekho

Ledger jis worker par hai, use drain karo. `--pod-selector` sirf is lab ke ledger Pods ko nikalta hai. Us worker ke baaki Pods chalte rehte hain.

```bash
kubectl -n lab36 get pods -o wide
NODE=$(kubectl -n lab36 get pod -l app=ledger -o jsonpath='{.items[0].spec.nodeName}')
kubectl drain "$NODE" --pod-selector=app=ledger --ignore-daemonsets --delete-emptydir-data --timeout=20s
kubectl uncordon "$NODE"
kubectl -n lab36 get pdb
kubectl -n lab36 describe pdb ledger
./verify.sh
```

**Zaroori**  
Har manual drain ke baad `kubectl uncordon "$NODE"` chalao. Drain worker ko cordon chhod deta hai. Phir naye Pods us worker par nahi aate.

**Dikhna chahiye**  
Drain baar-baar likhta hai: "Cannot evict pod as it would violate the pod's disruption budget". 20 second baad "global timeout reached" aata hai.

**Hint**  
`kubectl get pdb` mein ALLOWED DISRUPTIONS padho. Budget (PDB) mat badlo. Socho ki drain ke dauraan ledger kaise chalta rahe.

<details><summary>Solution aur check</summary>

Ledger ka sirf 1 Pod hai aur budget `minAvailable: 1` kehta hai. Ek bhi Pod nahi nikal sakta. Solution ledger ko 2 Pods par chalata hai. Budget wahi rehta hai.

```bash
./solution/steps.sh
./verify.sh
```

Verify khud ledger ka worker drain karta hai (sirf ledger Pods) aur end mein uncordon karta hai. Pass ke liye: drain poora ho, PDB abhi bhi `minAvailable: 1` ho, aur ledger ke kam se kam 2 Pods Ready hon.

`--disable-eviction`, PDB delete karna ya `maxUnavailable: 1` bhi drain chala dete hain. Par tab ledger ka akela Pod band ho jaata hai. Verify inhe fail karta hai.

</details>

## Cleanup

```bash
kubectl uncordon "$NODE" 2>/dev/null
kubectl delete ns lab36
```
