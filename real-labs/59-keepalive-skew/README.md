# Lab 59 · Pods badhaye, load nahi bata

Diwali sale se pehle on-call ne pay-api ko 2 se 6 Pods kiya. Par checkout abhi bhi slow hai. 6 Pods Ready hain, sab Service mein hain. Phir bhi saara kaam 2 purane Pods par hai, aur 4 naye Pods khaali baithe hain.

**Raasta**  
checkout ne shuru mein pay-api ki taraf 6 **keep-alive** connections khole (ek connection, uspar baar-baar requests). Tab sirf 2 Pods the, toh sab connections un 2 par bane. Service (kube-proxy) Pod sirf **naya connection** bante waqt chunti hai. Purane connections kabhi band nahi hote → naye Pods ko koi connection nahi milta → 0 requests.

## Lab shuru karo

```bash
cd real-labs/59-keepalive-skew
./setup.sh
```

Setup ~1.5 minute leta hai: pay-api 2 Pods, checkout aur ek `client` Pod. Phir on-call jaisa `kubectl apply -f pay-api.yaml` (6 Pods).

## Dikkat dhoondho

```bash
kubectl -n lab59 logs deploy/checkout --tail=3
kubectl -n lab59 get pods -l app=pay-api
kubectl -n lab59 logs <naya-pay-api-pod> --tail=2
kubectl -n lab59 logs <purana-pay-api-pod> --tail=2
kubectl -n lab59 get endpoints pay-api
kubectl -n lab59 exec client -- curl -s pay-api
./verify.sh
```

**Dikhna chahiye** (kind par aisa aaya)  
checkout ke logs mein sirf 2 Pods: `checkout: pichhle 10s → pay-api-...-ff5jp=294, pay-api-...-z7xgr=294`. Naye Pod ke logs mein `0 requests, 0 khule connections`. Endpoints mein 6 IPs. `curl` har baar kisi bhi Pod se jawab laata hai, naye se bhi. Matlab Service theek hai.

**Hint**  
Dikkat Service mein nahi, purane connections mein hai. `pay-api.yaml` ke upar server ki settings padho: kaunsi setting connection ko band karwa sakti hai?

<details><summary>Solution aur check</summary>

```bash
kubectl -n lab59 set env deploy/pay-api MAX_REQUESTS_PER_CONN=50
kubectl -n lab59 rollout status deploy/pay-api
kubectl -n lab59 logs deploy/checkout --tail=2
./verify.sh
```

Ya `pay-api.yaml` mein `env` jodo (`value: "50"`, quotes ke saath; env ki value hamesha string hoti hai), phir `kubectl apply -f pay-api.yaml`. Ya seedha:

```bash
./solution/steps.sh
```

Kyun chalta hai: ab har connection 50 requests ke baad band hota hai (server `Connection: close` bhejta hai). checkout naya connection kholta hai, aur Service use kisi bhi Pod par bhejti hai. Kind par fix ke baad checkout ke logs mein saare 6 Pods aaye. `verify.sh` ka drill 2 Pods aur badhata hai, aur dekhta hai ki naye Pods ko bhi traffic mila (phir ginti wapas).

Galat raaste (verify ❌):
- `kubectl rollout restart deploy/pay-api`: kind par connections 4 Pods par bante (198, 94, 198, 94), par drill ke 2 naye Pods phir khaali.
- `MAX_REQUESTS_PER_CONN=1`: load bantega, par har request par naya TCP connection. Latency aur CPU badhega. 50–100 jaisa number rakho.
- Aur Pods (6 se 10): naye Pods bhi khaali rahenge.

Rollout ke beech checkout ke logs mein `(errors 4)` jaisa dikh sakta hai: purane Pods band hote waqt kuch requests toot-ti hain. Yeh ek baar hota hai.

</details>

## Cleanup

```bash
kubectl delete ns lab59
```
