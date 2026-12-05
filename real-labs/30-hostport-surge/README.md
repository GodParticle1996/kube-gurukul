# 🚧 Lab 30 · Naya Pod kis port par aaye?

🎯 Notify v2 ka Pod chalne ke liye kis cheez ka intezaar kar raha hai?

## 🗺️ Raasta

Legacy node client → worker IP:18081 → notify Pod · Deployment → do ReplicaSets

## 🎬 Kya hua

Dono workers par notify v1 chal raha tha. Release v2 ke baad purane endpoints ab bhi jawab de rahe hain. start.sh pehle v1 ko Ready hone deta hai, phir RELEASE=v2 lagata hai.

## Lab shuru karo

Repo root se lab kholo.

```bash
cd real-labs/30-hostport-surge
./start.sh
```

### 1. Ready ginti aur release milao

```bash
kubectl -n lab30 get deploy notify
kubectl -n lab30 get rs
kubectl -n lab30 get pods -l app=notify -o wide
kubectl -n lab30 rollout status deploy/notify --timeout=10s
```

👀 **Dikhna chahiye** — Deployment READY 2/2 dikhata hai. Nayi ReplicaSet mein ek Pod hai aur ready zero hain. Rollout status timeout deta hai.

### 2. Pending Pod ka reason padho

```bash
kubectl -n lab30 get events --field-selector reason=FailedScheduling
kubectl -n lab30 describe pods -l app=notify
kubectl -n lab30 get deploy notify -o yaml
```

👀 **Dikhna chahiye** — Dono workers ke liye scheduler kehta hai `didn't have free ports for the requested pod ports`. Template mein container port 80 aur hostPort 18081 padho.

## 💡 Phas gaye?

1. Nayi ReplicaSet ka Pod schedule hua hai ya nahi?
2. Naye Pod ko port milne se pehle purane Pod ko rukne ki jagah hai?

Fix se pehle `./verify.sh` chalao. ❌ ke saath hint milega.

<details><summary>📖 Solution aur check</summary>

Solution maxSurge zero aur maxUnavailable ek karta hai. Ek worker ka port khaali hone par wahan v2 aa sakta hai. Recreate bhi valid hai. Recreate lagate waqt rollingUpdate block hatao. Recreate mein dono endpoints kuch der band ho sakte hain.

```bash
./solution/steps.sh
kubectl -n lab30 get pods -l app=notify -o wide
for node in gurukul-worker gurukul-worker2; do
  ip=$(kubectl get node "$node" -o jsonpath='{.status.addresses[?(@.type=="InternalIP")].address}')
  echo "$node $ip"
  kubectl -n lab30 exec curl -- curl -sS -o /dev/null -w '%{http_code}\n' "http://$ip:18081/"
done
./verify.sh
```

</details>

## 🧭 Decision recap

Dono Ready Pods mein RELEASE=v2 dekho. Verify curl Pod se dono workers ke InternalIP par port 18081 check karta hai. Tumhari machine par node IP aur Pod ke naam alag ho sakte hain.

## 🧹 Cleanup

```bash
kubectl delete ns lab30
```
