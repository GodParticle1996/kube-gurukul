# 🚦 Login redirect ne probe ko behkaya · Lab 27

🎯 Canary Ready hai. Phir bhi kuch checkout par 503 kyun aa raha hai?

## 🗺️ Raasta

client → pay-api Service → stable ya canary · kubelet → canary probe

## 🎬 Kya hua

Stable release checkout le sakti hai. Canary abhi warm ho rahi hai. Naye login middleware ke baad kuch dukandaaron ko 503 milta hai.

## Lab shuru karo

Repo root se lab ki directory kholo.

```bash
cd real-labs/27-probe-redirect
kubectl apply -f setup.yaml
```

### 1. Ready Pods se checkout maango

```bash
kubectl -n lab27 rollout status deploy/pay-api --timeout=90s
kubectl -n lab27 rollout status deploy/pay-api-canary --timeout=90s
kubectl -n lab27 wait --for=condition=Ready pod/client --timeout=90s
kubectl -n lab27 get pods -l app=pay-api -o wide
for i in $(seq 10); do
  kubectl -n lab27 exec client -- curl -s -o /dev/null -w '%{http_code}\n' http://pay-api/checkout
done
```

👀 **Dikhna chahiye** — Dono Pods 1/1 Ready hain. Service ki requests par 200 aur 503 dono mil sakte hain. Backend ka order tay nahi hai.

### 2. Canary ko seedha check karo

```bash
ip=$(kubectl -n lab27 get pod -l release=pay-api-canary -o jsonpath='{.items[0].status.podIP}')
kubectl -n lab27 exec client -- curl -si "http://$ip:8080/healthz"
kubectl -n lab27 exec client -- curl -si "http://$ip:8080/internal/ready"
kubectl -n lab27 get events --field-selector reason=ProbeWarning
kubectl -n lab27 describe pod -l release=pay-api-canary
```

👀 **Dikhna chahiye** — /healthz ka 302 login host ki taraf bhejta hai. Cold canary ka /internal/ready 503 deta hai. Event mein `Readiness probe warning: Probe terminated redirects, Response body:` milta hai.

## 💡 Phas gaye?

1. Client ka 503 aur probe ka Location header saath dekho.
2. Probe ko app ka kaam taiyaar hone par hi pass hona chahiye.

Pehle `./verify.sh` chalao. Broken setup par ❌ ke saath hint milega.

<details><summary>📖 Solution aur check</summary>

Canary Deployment ki readinessProbe ko /internal/ready par lagao. /checkout bhi cold mein 503 aur warm mein 200 deta hai. Ek exec probe jo /tmp/warm file check kare, woh bhi chalegi. Canary ka ek replica rakho.

```bash
./solution/steps.sh
./verify.sh
```

</details>

## 🧭 Decision recap

Readiness probe ko app ki asli taiyaari check karni chahiye. Login wala path probe ke liye galat hai: doosre host par redirect ko kubelet pass maan leta hai. Sahi probe cold canary par fail hoti hai aur warm canary par pass. `verify.sh` dono halat check karta hai.

### Bonus · Warm hone ka signal dekho

```bash
kubectl -n lab27 exec deploy/pay-api-canary -- touch /tmp/warm
kubectl -n lab27 wait --for=condition=Ready pod -l release=pay-api-canary --timeout=60s
kubectl -n lab27 get endpointslice -l kubernetes.io/service-name=pay-api -o yaml
kubectl -n lab27 exec deploy/pay-api-canary -- rm -f /tmp/warm
```

👀 **Dikhna chahiye** — Warm canary Ready hoti hai. EndpointSlice mein canary ki ready condition true ho jaati hai.

## 🧹 Cleanup

```bash
kubectl delete ns lab27
```
