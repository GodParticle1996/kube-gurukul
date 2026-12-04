# 🔀 Doosre worker se payment band · Lab 26

🎯 Caller ka worker badalne par ledger ka jawab kyun badalta hai?

## 🗺️ Raasta

pay-api-a (worker2) · pay-api-b (worker) → ledger Service → ledger (worker2)

## 🎬 Kya hua

ChaiPay ka ledger ek file par lock lekar chalta hai. Ek hi replica chahiye. Latency kam karne wali release ke baad kuch payments timeout ho rahe hain.

## Lab shuru karo

Repo root se lab ki directory kholo.

```bash
cd real-labs/26-svc-local
kubectl apply -f setup.yaml
```

### 1. Dono callers ki jagah dekho

```bash
kubectl -n lab26 rollout status deploy/ledger --timeout=120s
kubectl -n lab26 wait --for=condition=Ready pod/pay-api-a pod/pay-api-b --timeout=90s
kubectl -n lab26 get pods -o wide
```

👀 **Dikhna chahiye** — pay-api-a aur ledger worker2 par hain. pay-api-b doosre worker par hai.

### 2. Dono workers se ledger kholo

```bash
kubectl -n lab26 exec pay-api-a -- curl -sS --max-time 5 http://ledger/
kubectl -n lab26 exec pay-api-b -- curl -sS --max-time 5 http://ledger/
```

👀 **Dikhna chahiye** — A ko `ledger ok` milta hai. B par `curl: (28) Connection timed out after 500x milliseconds` aur exit 28 milta hai. Request ka koi jawab nahi aaya, refuse bhi nahi hua.

### 3. Service policy ko endpoint se milao

```bash
kubectl -n lab26 describe svc ledger
kubectl -n lab26 get endpointslice -l kubernetes.io/service-name=ledger -o yaml
```

👀 **Dikhna chahiye** — Service mein `Internal Traffic Policy:  Local` hai. Ready endpoint ka nodeName worker2 hai.

## 💡 Phas gaye?

1. Dono calls ek hi Service naam par bhejo.
2. Caller B ke worker par ready backend dhoondo.

Pehle `./verify.sh` chalao. Broken setup par ❌ ke saath hint milega.

<details><summary>📖 Solution aur check</summary>

Service ki internalTrafficPolicy Cluster karo ya field hata do. Ledger ka ek replica rakho. ClusterIP par externalTrafficPolicy lagane se API error milta hai.

```bash
./solution/steps.sh
./verify.sh
```

</details>

## 🧭 Decision recap

Local policy mein Service ko caller ke worker par ready endpoint chahiye. Cluster policy mein ek ledger replica dono workers ki request le sakta hai.

## 🧹 Cleanup

```bash
kubectl delete ns lab26
```
