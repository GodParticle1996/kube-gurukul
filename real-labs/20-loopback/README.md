# 🌐 Lab 20 · Pod ke andar hi chala

🎯 Client Pod se checkout ka connection kahan fail hota hai?

## 🗺️ Raasta

client Pod → pay-api Service (port 80) → pay-api Pod (port 8080) → checkout

## 🎬 Kya hua

ChaiPay ke dukandaar checkout nahi khol paa rahe. Service ka naam `pay-api` hai. Nayi release mein pay-api ko shuru karne ka command badla tha.

## Lab shuru karo

Repo root se `cd real-labs/20-loopback` chalao. Apne kind lab cluster par setup lagao.

```bash
kubectl apply -f setup.yaml
```

### 1. Client taiyaar karo

```bash
kubectl -n lab20 rollout status deploy/pay-api --timeout=120s
kubectl -n lab20 wait --for=condition=Ready pod/client --timeout=120s
```

👀 **Dikhna chahiye** — pay-api available hai. Client Pod Ready hai.

### 2. Do raaste check karo

```bash
kubectl -n lab20 exec deploy/pay-api -- python -c "from urllib.request import urlopen; print(urlopen('http://127.0.0.1:8080/').status)"
kubectl -n lab20 exec client -- curl -sS --max-time 4 http://pay-api
```

👀 **Dikhna chahiye** — pay-api Pod mein localhost se `200` milta hai. Client Pod mein `-sS` connection ka error dikhata hai. Example: `curl: (7) Failed to connect to pay-api port 80 after 2 ms: Could not connect to server`. Waqt badal sakta hai. Sirf `-s` lagane par curl apna error chhupa leta hai. Tab kubectl sirf `command terminated with exit code 7` dikhata hai.

### 3. Endpoint aur listener padho

```bash
kubectl -n lab20 get endpointslice -l kubernetes.io/service-name=pay-api
kubectl -n lab20 exec deploy/pay-api -- netstat -tln
kubectl -n lab20 logs deploy/pay-api --tail=5
```

👀 **Dikhna chahiye** — EndpointSlice mein backend Pod ka IP aur port `8080` milta hai. netstat ka Local Address `127.0.0.1:8080` hai. Python server ke log mein sirf `127.0.0.1` ki GET requests hain. Pod ki readiness probe localhost se page check karti hai. Client ki request server tak nahi pahunchi.

## 💡 Phas gaye?

1. Pod ke andar aur client se ek hi page maango.
2. EndpointSlice ka address aur netstat ka Local Address milao.

Fix lagane se pehle `./verify.sh` chalao. ❌ ke saath hint milega. Khud fix aazmao ya neeche solution kholo.

<details><summary>📖 Solution aur check</summary>

Service ka port 80 rakho. pay-api server ko Pod IP par bhi connection lena chahiye. Client Pod se checkout ka page padho.

```bash
./solution/steps.sh
./verify.sh
```

👀 **Dikhna chahiye** — `ChaiPay checkout` client tak pahunchta hai.

</details>

## 🧭 Decision recap

Localhost par 200 milne se pata chalta hai ki server chal raha hai. Doosre Pod se Service par `ChaiPay checkout` milne par client ka raasta bhi check ho jaata hai.

## 🧹 Cleanup

```bash
kubectl delete ns lab20
```
