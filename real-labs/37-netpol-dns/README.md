# Lab 37 · Policy lagi, receipts gayab

Security team ne notify ke liye egress policy lagayi: sirf ledger:8080 tak jaane do. Uske baad receipts band ho gayi.

**Raasta**  
notify → DNS se "ledger" ka IP → ledger:8080

## Lab shuru karo

```bash
cd real-labs/37-netpol-dns
kubectl apply -f setup.yaml
kubectl -n lab37 rollout status deploy/notify
```

## Dikkat dhoondho

```bash
kubectl -n lab37 logs deploy/notify --tail=3
kubectl -n lab37 exec deploy/notify -- nslookup ledger.lab37.svc.cluster.local.
kubectl -n lab37 get svc ledger
kubectl -n lab37 exec deploy/notify -- wget -qO- -T 3 http://LEDGER_CLUSTER_IP:8080/receipt
kubectl -n lab37 get netpol
kubectl -n lab37 describe netpol notify-to-ledger
./verify.sh
```

`LEDGER_CLUSTER_IP` ki jagah `get svc` wala IP likho.

**Dikhna chahiye**  
Log mein `send failed: wget: bad address 'ledger:8080'` hai. nslookup "connection timed out" deta hai. Pehli log line "receipt sent" ho sakti hai: woh policy lagne se pehle gayi thi.

**Hint**  
IP par call chalti hai, naam par nahi. Policy mein dekho ki notify kahan-kahan jaa sakta hai. CoreDNS `kube-system` namespace mein hai.

<details><summary>Solution aur check</summary>

Egress policy lagte hi notify ka har bahar jaane wala packet band hai, DNS bhi. Solution `notify-to-ledger` mein ek rule jodta hai: `kube-system` ke `k8s-app=kube-dns` Pods tak port 53, UDP aur TCP.

```bash
./solution/steps.sh
./verify.sh
```

Verify do baatein jaanchta hai: notify ledger se receipt le paata hai, aur notify se analytics tak raasta band hai. Dono policies delete karna receipts chala deta hai, par analytics bhi khul jaata hai. Verify use fail karta hai.

</details>

## Cleanup

```bash
kubectl delete ns lab37
```
