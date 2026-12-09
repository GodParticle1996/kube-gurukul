# Lab 58 · Deploy aaya, Pods gire

pay-api par HPA laga hai (min 6, max 10). Phir bhi har release par kuch second ke liye Pods 6 se 2 ho jaate hain, aur checkout ko 503 milta hai. Aaj raat peak se pehle v3 bhi jaana hai.

**Raasta**  
CI wali file mein purana `replicas: 2` likha hai → `kubectl apply -f pay-api.yaml` Deployment ka `spec.replicas` 2 kar deta hai → Pods 6 se 2 → HPA (15 second mein ek baar jaanchta hai) dekhta hai ki ginti min se kam hai → wapas 6. Dono ek hi field ke liye lad rahe hain. Peak par HPA ne 9 kiye hon toh deploy unhe 2 kar dega.

Is lab ko metrics-server ki zaroorat nahi: min ki had HPA bina metrics ke bhi lagata hai.

## Lab shuru karo

```bash
cd real-labs/58-hpa-replicas
./setup.sh
```

Setup har baar `lab58` ko naya banata hai, aur `pay-api.yaml` ko saaf copy (`pay-api.orig.yaml`) se bharta hai. Phir v1 chalata hai, aur CI jaisa v2 deploy karta hai (~1 minute). Setup ke output mein hi dikhega: kuch second `2/2`, phir `6/6`.

## Dikkat dhoondho

```bash
kubectl -n lab58 get deploy,hpa
kubectl -n lab58 describe hpa pay-api
kubectl -n lab58 get events --field-selector reason=ScalingReplicaSet
kubectl diff -f pay-api.yaml
kubectl apply view-last-applied deploy/pay-api -n lab58
./verify.sh
```

**Dikhna chahiye**  
`describe hpa` ke Events: `New size: 6; reason: Current number of replicas below Spec.MinReplicas`. Events: `Scaled down replica set pay-api-... from 6 to 2`. `kubectl diff`: `-  replicas: 6` / `+  replicas: 2`. `view-last-applied` mein `replicas: 2`.

**Hint**  
Pods ki ginti ka ek hi maalik ho: HPA. File se `replicas` hatao. Par kubectl ko pichhli file yaad hai (last-applied). Seedha hatane par woh field ko "hata" dega, aur API default 1 lagayegi. Har kadam ke baad `kubectl diff -f pay-api.yaml` chalao.

<details><summary>Solution aur check</summary>

```bash
# 1) File se replicas line hatao (pay-api.yaml mein: "  replicas: 2")
kubectl diff -f pay-api.yaml            # -  replicas: 6 / +  replicas: 1  ← seedha apply kiya toh 1 Pod!
# 2) kubectl ki yaad bhi badlo (live Pods ko kuch nahi hota)
kubectl apply set-last-applied -f pay-api.yaml
kubectl diff -f pay-api.yaml            # khaali: koi badlaav nahi
# 3) Ab release: VERSION v3
kubectl diff -f pay-api.yaml            # sirf VERSION ki line
kubectl apply -f pay-api.yaml
./verify.sh
```

Ya seedha:

```bash
./solution/steps.sh
```

Kyun chalta hai: `set-last-applied` sirf annotation (kubectl ki yaad) badalta hai. Ab na file mein `replicas` hai, na yaad mein. Toh `kubectl apply` us field ko chhoota hi nahi, aur HPA ke 6 Pods bane rehte hain. `verify.sh` ka drill (`kubectl apply --dry-run=server`) dikhata hai ki agla CI deploy bhi 6 rakhega.

Doosra sahi raasta (verify ✅): file se `replicas` hata kar `kubectl apply --server-side -f pay-api.yaml`. Kind par dekha: `serverside-applied`, Pods 6 hi rahe, aur last-applied bhi nayi file (bina replicas) ho gayi.

Galat raaste (verify ❌):
- File mein `replicas: 6`: abhi theek, par peak par HPA 9 karega aur agla deploy 6 kar dega.
- Seedha `replicas` hata kar `kubectl apply`: kind par Pods **14 second tak 1** rahe (`Scaled down replica set ... from 6 to 1`). Yeh ho gaya? `./setup.sh` se lab dobara shuru karo.
- HPA hatana ya `minReplicas` kam karna: peak par Pods kaun badhayega?

</details>

## Cleanup

```bash
kubectl delete ns lab58
```
