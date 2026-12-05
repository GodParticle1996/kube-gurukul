# Lab 33 · Variable jo bhara hi nahi

Notify chal raha hai. Ledger Ready hai. Phir bhi SMS receipt ledger mein save nahi ho rahi.

**Raasta**  
Notify ki env list → DEST_URL → ledger:8080/receipt

## Lab shuru karo

```bash
cd real-labs/33-env-order
kubectl apply -f setup.yaml
```

## URL ke dono hisse milao

```bash
kubectl -n lab33 rollout status deploy/ledger
kubectl -n lab33 rollout status deploy/notify
kubectl -n lab33 logs deploy/notify --tail=3
kubectl -n lab33 exec deploy/notify -- printenv DEST_URL LEDGER_HOST
kubectl -n lab33 set env deploy/notify --list
```

**Dikhna chahiye**  
LEDGER_HOST mein ledger milta hai. DEST_URL mein $(LEDGER_HOST) jaisa likha tha waisa hi dikhta hai.

Fix se pehle `./verify.sh` chalao. ❌ ke neeche hint milega.

**Hint**  
Pod ki final value ko Deployment ki env list ke order se milao.

<details><summary>Solution aur check</summary>

Solution env list mein LEDGER_HOST ko upar le jaata hai. Verify naye Pod ka DEST_URL aur ledger ko bheji receipt ka log padhta hai.

```bash
./solution/steps.sh
./verify.sh
```

Kubernetes env list ko upar se neeche padhta hai. DEST_URL banate waqt LEDGER_HOST pehle se milna chahiye.

</details>

## Cleanup

```bash
kubectl delete ns lab33
```
