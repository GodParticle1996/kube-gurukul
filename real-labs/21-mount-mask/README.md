# 📂 Lab 21 · Banner aaya, checkout gayab

🎯 Banner khulta hai. Nginx checkout ka index kyun nahi dikha raha?

## 🗺️ Raasta

client → pay-api → nginx → HTML directory → index ya banner

## 🎬 Kya hua

ChaiPay ne Diwali banner joda. Checkout par `403 Forbidden` aata hai. Banner abhi bhi khulta hai.

## Lab shuru karo

Repo root se `cd real-labs/21-mount-mask` chalao. Apne kind lab cluster par setup lagao.

```bash
kubectl apply -f setup.yaml
```

### 1. Pods taiyaar karo

```bash
kubectl -n lab21 rollout status deploy/pay-api --timeout=120s
kubectl -n lab21 wait --for=condition=Ready pod/client pod/image-check --timeout=120s
```

👀 **Dikhna chahiye** — pay-api available hai. Client aur image-check Pods Ready hain.

### 2. Page aur banner kholo

```bash
kubectl -n lab21 exec client -- curl -s http://pay-api/
kubectl -n lab21 exec client -- curl -fsS http://pay-api/banner.txt
kubectl -n lab21 logs deploy/pay-api --tail=5
```

👀 **Dikhna chahiye** — Checkout par `<head><title>403 Forbidden</title></head>` milta hai. Banner par `Diwali offer` milta hai. Nginx log mein `directory index of "/usr/share/nginx/html/" is forbidden` milta hai.

### 3. pay-api aur image-check ki files milao

```bash
kubectl -n lab21 exec deploy/pay-api -- ls -la /usr/share/nginx/html
kubectl -n lab21 exec image-check -- ls /usr/share/nginx/html/index.html
```

👀 **Dikhna chahiye** — pay-api mein `banner.txt -> ..data/banner.txt` dikhta hai. Banner volume ke bina image-check Pod mein `/usr/share/nginx/html/index.html` milta hai.

## 💡 Phas gaye?

1. Ek hi server se page aur banner ka status lo.
2. pay-api mein dekho ki volume kis directory par laga hai.

Fix lagane se pehle `./verify.sh` chalao. ❌ ke saath hint milega. Khud fix aazmao ya neeche solution kholo.

<details><summary>📖 Solution aur check</summary>

Banner ki ConfigMap ko HTML folder ki `promo` directory par lagao. Nginx ko ab bhi apni index.html dikhegi. Client Pod se dono URL kholo.

```bash
./solution/steps.sh
./verify.sh
```

👀 **Dikhna chahiye** — Checkout par nginx ka welcome page aur `/promo/banner.txt` par `Diwali offer` milta hai.

</details>

## 🧭 Decision recap

Banner ka volume `promo` directory par lagao toh HTML folder ka index dikhta rehta hai. Doosra tareeka hai `subPath: banner.txt` lagana. Mount ka poora file path `/usr/share/nginx/html/promo/banner.txt` rakho. Sirf banner file mount hogi. ConfigMap badalne par chalte Pod ki subPath file update nahi hoti. Naya offer dikhane ke liye Deployment ka naya rollout karo.

## 🧹 Cleanup

```bash
kubectl delete ns lab21
```
