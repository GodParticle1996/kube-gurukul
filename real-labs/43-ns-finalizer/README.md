# Lab 43 · Namespace hatta hi nahi

Purana `lab43-old` namespace band karna tha. Kisi ne `kubectl delete ns lab43-old` chalaya. Namespace tab se `Terminating` mein atka hai. Andar ki Q3 report par ek finalizer hai: delete se pehle S3 ki files saaf karo. Lab mein S3 bucket ki jagah ConfigMap `s3-chaipay-reports` hai.

**Raasta**  
Namespace delete → andar ki report → finalizer `chaipay.io/s3-cleanup` → report-operator (S3 saaf karke finalizer hatata hai) → ❌ operator 0 replicas

## Lab shuru karo

```bash
cd real-labs/43-ns-finalizer
./setup.sh
```

## Dikkat dhoondho

```bash
kubectl get ns lab43-old
kubectl describe ns lab43-old
kubectl -n lab43-old get reports
kubectl -n lab43-old describe report q3-report
./s3-ls.sh
kubectl -n lab43 get deploy
./verify.sh
```

**Dikhna chahiye**  
Conditions: `NamespaceContentRemaining ... reports.chaipay.io has 1 resource instances` aur `NamespaceFinalizersRemaining ... chaipay.io/s3-cleanup in 1 resource instances`. Report par `Deletion Timestamp` hai, par finalizer bacha hai. `report-operator` 0/0 hai.

**Hint**  
Finalizer ka matlab: delete se pehle koi kaam hona hai. Woh kaam kaun karta hai? Kya woh chal raha hai?

<details><summary>Solution aur check</summary>

report-operator ko 1 replica par chalao. Operator S3 ki 2026-09 files saaf karta hai, phir finalizer hatata hai. Report jaati hai, aur namespace bhi.

```bash
./solution/steps.sh
./verify.sh
```

Namespace ka finalizer patch karna kaam nahi karta: `patched (no change)`. Report ka finalizer haath se hatane par namespace chala jaata hai, par S3 ki files bachi rehti hain: verify fail. Wapsi ke liye `./s3-rm.sh 2026-09` aur operator chalao. `/finalize` API se zabardasti hatane par namespace jaata hai, par report bina namespace ke API mein atki rehti hai, aur S3 bhi saaf nahi hota: verify fail.

</details>

## Cleanup

Report atki ho toh pehle uska finalizer hatao, warna CRD delete nahi hoga.

```bash
kubectl -n lab43-old patch report q3-report --type=merge -p '{"metadata":{"finalizers":null}}' 2>/dev/null
kubectl delete ns lab43 lab43-old --ignore-not-found
kubectl delete clusterrolebinding,clusterrole lab43-report-operator --ignore-not-found
kubectl delete crd reports.chaipay.io --ignore-not-found
```
