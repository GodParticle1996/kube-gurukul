# Lab 35 · Rollout mein aadhi statement

Finance ki statement 1 MiB ki hai. Release ke waqt HTTP 200 milta hai, par poori file nahi aati.

**Raasta**  
Client → purane NGINX Pod ki chalti download → rollout

## Lab shuru karo

```bash
cd real-labs/35-nginx-stop
kubectl apply -f setup.yaml
```

## Rollout ke beech file padho

```bash
kubectl -n lab35 rollout status deploy/pay-api
kubectl -n lab35 wait --for=condition=Ready pod/client --timeout=90s
kubectl -n lab35 exec client -- curl --connect-timeout 2 --max-time 3 --retry 10 --retry-connrefused -sI http://pay-api/statement.bin
kubectl -n lab35 exec deploy/pay-api -- cat /proc/1/comm
kubectl -n lab35 describe pod -l app=pay-api
kubectl -n lab35 get deploy pay-api -o yaml
./verify.sh
kubectl -n lab35 get events --field-selector reason=Killing
```

**Dikhna chahiye**  
Content-Length 1048576 hai. Verify download shuru karke rollout karta hai. Tooti download par curl exit 18 deta hai. Mile bytes timing ke saath badal sakte hain.

**Hint**  
Deployment ke lifecycle, PID 1 aur grace period ko saath padho. Purane Pod ke logs chahiye toh verify se pehle doosre terminal mein kubectl -n lab35 logs -f deploy/pay-api -c nginx chalao.

<details><summary>Solution aur check</summary>

Solution preStop hatata hai. Image ka stop signal SIGQUIT hai. Verify purane Pod ki chalti download ka status, byte count aur SHA-256 checksum jaanchta hai.

```bash
./solution/steps.sh
./verify.sh
```

Is NGINX image mein SIGTERM se fast stop hota hai. SIGQUIT par workers chalti requests poori karte hain. Grace period mein kaafi waqt bhi hona chahiye.

</details>

## Cleanup

```bash
kubectl delete ns lab35
```
