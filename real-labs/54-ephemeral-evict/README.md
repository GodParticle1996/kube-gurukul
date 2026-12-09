# Lab 54 · Disk khaali, phir bhi Evicted

`receipt-api` aaj raat pehli baar prod mein aaya: har payment ki PDF receipt banata hai. Kuch minute mein Pods ki list lambi ho gayi. Kai Pods `Error`, aur jo chal rahe hain woh bhi 1 minute se purane nahi. Node ki disk khaali hai, memory bhi theek.

**Raasta**  
App har receipt ki DEBUG line `/var/log/receipt/app.log` mein likhta hai → file container ki apni disk par (~1.6MB har second) → Pod ki had `ephemeral-storage: 100Mi` ~1 minute mein paar → kubelet Pod ko Evict karta hai → ReplicaSet naya Pod banata hai → wahi kahani phir se.

## Lab shuru karo

```bash
cd real-labs/54-ephemeral-evict
./setup.sh
```

Setup pehle Evicted Pod tak rukta hai (1-2 minute).

## Dikkat dhoondho

```bash
kubectl -n lab54 get pods
kubectl -n lab54 describe pod <Error-wala-Pod>
kubectl -n lab54 logs deploy/receipt-api
kubectl -n lab54 exec deploy/receipt-api -- du -sh /var/log/receipt
./verify.sh
```

**Dikhna chahiye**  
`get pods`: STATUS `Error`, RESTARTS `0` ("Evicted" nahi likha hota). `describe`: `Status: Failed`, `Reason: Evicted`, `Message: Pod ephemeral local storage usage exceeds the total limit of containers 100Mi.` Logs mein sirf ek line: `logs -> /var/log/receipt/app.log`. `du` har baar bada number.

**Hint**  
Memory nahi, disk. Container ke andar kaunsa folder badh raha hai? App ka code (`receipt-api.yaml` mein args) padho: `LOG_FILE` kya karta hai?

<details><summary>Solution aur check</summary>

Logs ko file ki jagah stdout par bhejo. Had (100Mi) wahi rakho.

```bash
./solution/steps.sh
```

Ya `receipt-api.yaml` mein container ke andar:

```yaml
        env:
        - name: LOG_FILE
          value: /dev/stdout
```

phir `kubectl apply -f receipt-api.yaml`. 2 minute ruko, phir `./verify.sh`.

Kyun chalta hai: kubelet stdout wale container logs ko rotate karta hai (purani files kaat-ta hai). Disk ek had mein rehti hai. Container ke andar app ki apni file ko koi nahi kaat-ta.

Purane `Error` Pods sirf record hain. Chaaho toh: `kubectl -n lab54 delete pods --field-selector=status.phase=Failed`.

Galat raaste (verify ❌): sirf Failed Pods delete karna (naye Pods ~1 minute mein phir Evicted), limit hatana (file badhti rahegi, node ki disk bharegi), limit badhana (bas der se Evicted), `LOG_FILE=/dev/null` (disk bachi, par logs gayab). emptyDir lagao toh bhi woh Pod ki had mein ginta hai; `sizeLimit` do toh message badalta hai: `Usage of EmptyDir volume "logs" exceeds the limit "50Mi".`

</details>

## Cleanup

```bash
kubectl delete ns lab54
```
