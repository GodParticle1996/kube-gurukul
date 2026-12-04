# 🔑 Lab 22 · Token mein ek byte extra

🎯 Kya notify ke token mein ek byte extra hai?

## 🗺️ Raasta

auth Secret → /auth/token → notify → ledger → receipt

## 🎬 Kya hua

ChaiPay ka notify worker receipt bhejta hai. Ledger `ledger auth: HTTP 401` lautata hai. Team ne file se dummy token banaya tha. Sahi token mein 8 bytes hain.

## Lab shuru karo

Repo root se `cd real-labs/22-secret-lf` chalao. Apne kind lab cluster par setup lagao.

```bash
kubectl apply -f setup.yaml
```

### 1. Ledger aur notify taiyaar karo

```bash
kubectl -n lab22 rollout status deploy/ledger --timeout=120s
kubectl -n lab22 rollout status deploy/notify --timeout=120s
```

👀 **Dikhna chahiye** — Dono Deployments available hain.

### 2. Nayi receipt bhejo

```bash
kubectl -n lab22 exec deploy/notify -- python /app/receipt.py --once
kubectl -n lab22 logs deploy/notify --tail=3
```

👀 **Dikhna chahiye** — Ledger taiyaar hai. notify ke log mein `ledger auth: HTTP 401` aata hai. Worker ka `--once` command exit code 1 deta hai.

### 3. Token ke bytes gino

```bash
kubectl -n lab22 exec deploy/notify -- wc -c /auth/token
```

👀 **Dikhna chahiye** — File mein 9 bytes hain. Ledger ko 8 chahiye.

Sirf lab ke public dummy token par `od -c` chalao. Output mein aakhri byte `\n` dikhegi. Secret mein `.data.token` unhi bytes ko Base64 mein dikhata hai.

```bash
kubectl -n lab22 exec deploy/notify -- od -c /auth/token
kubectl -n lab22 get secret auth -o jsonpath='{.data.token}'
```

👀 **Dikhna chahiye** — Fix se pehle encoded token `dGVzdC1rZXkK` hai. Fix ke baad `dGVzdC1rZXk=` milta hai. Base64 ko decode karke token padha ja sakta hai.

## 💡 Phas gaye?

1. HTTP 401 ledger ka jawab hai. notify ki request ledger tak pahunchi.
2. notify mein /auth/token ka size dekho. Ledger ko 8 bytes chahiye.

Fix lagane se pehle `./verify.sh` chalao. ❌ ke saath hint milega. Khud fix aazmao ya neeche solution kholo.

<details><summary>📖 Solution aur check</summary>

auth Secret mein 8-byte token rakho. notify ke Pod mein file update hone do. Phir nayi receipt bhejo.

```bash
./solution/steps.sh
./verify.sh
```

👀 **Dikhna chahiye** — File mein 8 bytes milte hain. Nayi receipt par `ledger auth: HTTP 200` aata hai. Solution Pod mein nayi file aane ka teen minute tak intezaar karta hai.

</details>

## 🧭 Decision recap

Base64 newline ko bhi encode karta hai. Token ka size check karne ke liye Pod mein `wc -c /auth/token` chalao. Phir nayi receipt bhejo taaki ledger ka aaj ka jawab mile.

## 🧹 Cleanup

```bash
kubectl delete ns lab22
```
