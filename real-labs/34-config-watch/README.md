# Lab 34 · Fee badli, bill purana

Finance ne nayi fee bheji hai. Pay-api ka bill purani fee par ban raha hai. Har rate change par service chalti rehni chahiye.

**Raasta**  
ConfigMap rates → /rates/fee → pay-api ki memory → GET /fee

## Lab shuru karo

```bash
cd real-labs/34-config-watch
kubectl apply -f setup.yaml
```

## File aur bill milao

```bash
kubectl -n lab34 rollout status deploy/pay-api
kubectl -n lab34 wait --for=condition=Ready pod/client --timeout=90s
kubectl -n lab34 exec client -- curl -fsS http://pay-api/fee
./verify.sh
kubectl -n lab34 exec deploy/pay-api -- cat /rates/fee
kubectl -n lab34 exec deploy/pay-api -- ls -la /rates
kubectl -n lab34 logs deploy/pay-api --tail=8
kubectl -n lab34 exec client -- curl -isS http://pay-api/fee
```

**Dikhna chahiye**  
Shuru mein 10 milta hai. Pehla verify fee 11 bhejta hai aur file ke liye 120 second tak rukta hai. File mein 11 aata hai. HTTP ab bhi 10 deta hai.

**Hint**  
File aur HTTP dono padho. Log mein purani file ke aakhri events dekho.

<details><summary>Solution aur check</summary>

Solution poll-path chunta hai. Har verify agla rate bhejta hai. Usi Pod ke HTTP jawab aur reload log mein nayi fee milni chahiye.

```bash
./solution/steps.sh
./verify.sh
```

Kubelet ..data link ko nayi directory par lagata hai. Purani file ki watch khatam ho jaati hai. Restart sirf us waqt ki fee padhta hai.

</details>

## Cleanup

```bash
kubectl delete ns lab34
```
