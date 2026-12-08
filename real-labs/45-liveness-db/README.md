# Lab 45 · DB chhinka, API mari

pay-api ka liveness probe `/health` poochhta hai, aur `/health` DB bhi check karta hai. DB failover drill mein DB 30 second band hota hai. Liveness fail hota hai, kubelet dono Pods restart karta hai, aur har naye container ko 45 second cache warm-up chahiye. Payments DB se zyada der band rehte hain.

**Raasta**  
DB band → `/health` 503 → liveness 3 baar fail → kubelet restart → 45s warm-up → ❌ payments DB ke baad bhi band

## Lab shuru karo

```bash
cd real-labs/45-liveness-db
./setup.sh
```

Setup ~1 minute leta hai (warm-up).

## Dikkat dhoondho

```bash
./db-failover.sh
kubectl -n lab45 get pods
kubectl -n lab45 describe pod PAY_API_POD
kubectl -n lab45 logs PAY_API_POD --previous
cat app.py
./verify.sh
```

**Dikhna chahiye**  
Drill: `Payments band rahe: ~57s (DB sirf 30s band tha)` aur restarts `[ 0 0 ]` se `[ 1 1 ]`. Pod ke Events mein `Liveness probe failed: HTTP probe failed with statuscode: 503` aur `Container pay-api failed liveness probe, will be restarted`. `--previous` logs mein `health: DB se connect nahi hua`.

**Hint**  
Liveness ka sawaal hai "process zinda hai?", "DB zinda hai?" nahi. `app.py` mein ek endpoint sirf process dekhta hai. Fix `pay-api.yaml` mein karo, phir `kubectl apply -f pay-api.yaml`. `app.py` mat badlo.

<details><summary>Solution aur check</summary>

Liveness `/livez` par, readiness `/health` par hi. DB band ho toh readiness Pods ko Service se hatati hai (restart nahi). DB wapas aate hi Pods phir Ready.

```bash
./solution/steps.sh
./verify.sh
```

Verify khud 60 second ki drill chalata hai (~70s). Liveness ke liye `tcpSocket` port 8080 bhi chalta hai. `failureThreshold: 10` 30s ki drill paas kar leta hai, par `./db-failover.sh 90` mein phir restart hota hai (~96s band). Liveness hata do toh drill paas, par atka (deadlock) process kabhi restart nahi hoga: verify fail karta hai. Readiness bhi `/livez` kar do toh rollout ke baad thande Pods ko traffic milta hai: `cache warm-up chal raha`.

</details>

## Cleanup

```bash
kubectl delete ns lab45
```
