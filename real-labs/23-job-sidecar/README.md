# 🧾 Lab 23 · Report bani, Job abhi zinda

🎯 Report ke baad kaunsa container chalta raha?

## 🗺️ Raasta

ledger-close ki template → report Job → settle + shipper → Job Complete → finance

## 🎬 Kya hua

ChaiPay finance ko report mil gayi. Finance ka agla step Job Complete hone ka intezaar kar raha hai. Team ne logs padhne wala helper joda tha. Lab mein `rep-old` purani template se bani Job hai. CronJob `ledger-close` ka schedule band hai. Baad mein `--from=cronjob/ledger-close` se nayi template ki Job khud chalaoge.

## Lab shuru karo

Repo root se `cd real-labs/23-job-sidecar` chalao. Apne kind lab cluster par setup lagao.

```bash
kubectl apply -f setup.yaml
```

### 1. Purani report ka log aane do

```bash
kubectl -n lab23 wait --for=create pod -l job-name=rep-old --timeout=120s
kubectl -n lab23 wait --for=jsonpath='{.status.containerStatuses[?(@.name=="settle")].state.terminated.reason}'=Completed pod -l job-name=rep-old --timeout=120s
kubectl -n lab23 logs job/rep-old -c settle
```

👀 **Dikhna chahiye** — `report saved` dikhta hai. Shipper ka kaam log padhna hai.

### 2. Job aur Pod ki alag haalat dekho

```bash
kubectl -n lab23 get jobs
kubectl -n lab23 get pods
kubectl -n lab23 describe job rep-old
```

👀 **Dikhna chahiye** — Report ke baad `rep-old` Running aur `0/1` rahti hai. Claude ke run mein Pod `1/2 NotReady` tha. Pod ka naam aur waqt har run mein badal sakte hain.

### 3. Dono containers ka state padho

```bash
kubectl -n lab23 describe pod -l job-name=rep-old
kubectl -n lab23 get cronjob ledger-close -o yaml
```

👀 **Dikhna chahiye** — `settle` ka reason `Completed` hai. Exit code 0 hai. `shipper` abhi Running hai. Template mein dono regular `containers` hain.

## 💡 Phas gaye?

1. Job ke status ke saath settle aur shipper ko alag dekho.
2. Job kis regular container ke exit ka intezaar kar rahi hai?

Fix lagane se pehle `./verify.sh` chalao. ❌ ke saath hint milega. Khud fix aazmao ya neeche solution kholo.

<details><summary>📖 Solution aur check</summary>

`shipper` ko `initContainers` mein rakho. Helper par `restartPolicy: Always` lagao. Ab shipper native sidecar hai. settle report likhkar rukega toh shipper bhi band hoga. Native sidecar Kubernetes v1.33 se stable hai.

```bash
./solution/steps.sh
./verify.sh
```

👀 **Dikhna chahiye** — `rep-new` Complete `1/1` hoti hai. `rep-old` apni purani template par Running `0/1` rehti hai. Claude ke run mein 25 second par naya Pod `1/2 Completed` tha. Job tab bhi Running thi. 44 second par Job Complete thi. Apne run mein Job ki Complete condition dekho.

</details>

## 🧭 Decision recap

Report ka log settle ka kaam dikhata hai. Finance ko Job ki Complete condition bhi chahiye. Forbid ek saath do scheduled runs ko rokta hai. Safai ka timer (TTL) Job khatam hone par shuru hota hai.

## 🧹 Cleanup

```bash
kubectl delete ns lab23
```
