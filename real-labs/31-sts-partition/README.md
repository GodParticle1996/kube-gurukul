# 🧾 Lab 31 · Canary badli, ledger aadha purana

🎯 Ready Pods ke apne URLs kaunsa format dete hain?

## 🗺️ Raasta

Finance → ledger-0.ledger aur ledger-1.ledger → /format

## 🎬 Kya hua

ChaiPay finance ko kuch requests par purana format milta hai. start.sh pehle dono ledger Pods v1 par chalata hai. Phir FORMAT=v2 lagata hai.

## Lab shuru karo

Repo root se lab kholo.

```bash
cd real-labs/31-sts-partition
./start.sh
```

### 1. Controller aur Pods milao

```bash
kubectl -n lab31 get sts ledger
kubectl -n lab31 rollout status sts/ledger
kubectl -n lab31 get pods -l app=ledger -L controller-revision-hash
kubectl -n lab31 get controllerrevisions
```

👀 **Dikhna chahiye** — Dono Pods Ready hain. Rollout status ek updated Pod ke saath complete kehta hai. Dono revision hashes alag hain. Tumhari machine par hashes alag honge.

### 2. Har Pod ka format khud padho

```bash
kubectl -n lab31 exec ledger-0 -- printenv FORMAT
kubectl -n lab31 exec ledger-1 -- printenv FORMAT
kubectl -n lab31 exec ledger-1 -- wget -qO- http://ledger-0.ledger:8080/format
kubectl -n lab31 exec ledger-0 -- wget -qO- http://ledger-1.ledger:8080/format
kubectl -n lab31 describe sts ledger
```

👀 **Dikhna chahiye** — ledger-0 v1 aur ledger-1 v2 deta hai. Update Strategy mein Partition ka number padho.

## 💡 Phas gaye?

1. Controller ka status aur har ordinal ka content milao.
2. Dekho update kis ordinal se shuru hua hai.

Fix se pehle `./verify.sh` chalao. ❌ ke saath hint milega.

<details><summary>📖 Solution aur check</summary>

Solution partition zero karta hai. Partition field hataane par bhi default zero hai. Ledger-0 ka Pod delete karne se purani revision laut sakti hai jab partition abhi ek hai.

```bash
./solution/steps.sh
kubectl -n lab31 get pods -l app=ledger -L controller-revision-hash
kubectl -n lab31 exec ledger-1 -- wget -qO- http://ledger-0.ledger:8080/format
kubectl -n lab31 exec ledger-0 -- wget -qO- http://ledger-1.ledger:8080/format
./verify.sh
```

</details>

## 🧭 Decision recap

Promotion ke baad dono ordinals ka hash updateRevision se milao. Dono Pod URLs se v2 padho. Pod band hote waqt teen second ka grace period hai.

## 🧹 Cleanup

```bash
kubectl delete ns lab31
```
