# Lab 32 · Chhota app, bahut badi request

SMS receipts band hain. Notify Pod Pending hai. Har release mein check-config ko notify.conf padhni hoti hai.

**Raasta**  
Release → scheduler → check-config → notify

## Lab shuru karo

```bash
cd real-labs/32-init-request
kubectl apply -f setup.yaml
```

## Scheduler ka faisla padho

```bash
kubectl -n lab32 get pods -o wide
kubectl -n lab32 describe pod -l app=notify
kubectl -n lab32 get deploy notify -o yaml
```

**Dikhna chahiye**  
Pod ki NODE column khaali hai. Scheduler ke Events mein memory ka message milta hai. App ki request 32Mi hai. Init container ki request alag padho.

Fix se pehle `./verify.sh` chalao. ❌ ke neeche hint milega.

**Hint**  
Pehle events padho. Phir Pod ke har container ki request dekho.

<details><summary>Solution aur check</summary>

Solution check-config ki request 16Mi karta hai. Verify naye Ready Pod par check-config ka log aur uski banayi file padhta hai.

```bash
./solution/steps.sh
./verify.sh
```

Is Pod ke regular init containers ek-ek karke chalte hain. Scheduler sabse badi init request aur app containers ki total request mein se bada number leta hai.

</details>

## Cleanup

```bash
kubectl delete ns lab32
```
