# Lab 47 · Rules badi, CI ruka

Fraud team ki rules ek ConfigMap (`fraud-rules`) mein hain. CI har release par nayi file banata hai aur `./deploy.sh` (`kubectl apply`) chalata hai. Raat ko on-call ne `kubectl edit` se ek hotfix rule (R99001) daali. Aaj nayi file 306 KB ki hai, aur CI fail ho raha hai.

**Raasta**  
`kubectl apply` (client-side) → poori file ki copy `last-applied-configuration` annotation mein → annotation 256 KiB se bada → ❌ API mana

## Lab shuru karo

```bash
cd real-labs/47-big-configmap
./setup.sh
```

## Dikkat dhoondho

```bash
./deploy.sh
kubectl -n lab47 get cm fraud-rules -o jsonpath='{.data.version\.txt}'
grep R99001 fraud-rules.yaml
./verify.sh
```

**Dikhna chahiye**  
`./deploy.sh`: `The ConfigMap "fraud-rules" is invalid: metadata.annotations: Too long: may not be more than 262144 bytes`. Cluster par abhi `v1` hai. Nayi file mein hotfix R99001 hai.

**Hint**  
ConfigMap ki 1 MiB seema theek hai. Seema annotation ki hai: client-side apply poori file ki ek aur copy wahan rakhta hai. Kaunsa apply yeh copy nahi rakhta? `fraud-rules.yaml` CI ki file hai, use mat badlo. Fix `deploy.sh` mein karo.

<details><summary>Solution aur check</summary>

Server-side apply (`--server-side`) annotation mein copy nahi rakhta. Pehli baar conflict aata hai: `conflict with "kubectl-edit" using v1: .data.rules.txt`. Raat ka `kubectl edit` us field ka maalik hai. Hotfix nayi file mein hai (`grep` se dekha), isliye ek baar `--force-conflicts` safe hai. Phir `deploy.sh` mein `--server-side` likho.

```bash
./solution/steps.sh
./verify.sh
```

`kubectl replace -f` bhi chalta hai (woh bhi annotation nahi rakhta, par poora object badal deta hai). Annotation hatana kaam nahi karta: agla `kubectl apply` use phir banata hai, aur phir wahi error. `kubectl create` bolta hai `AlreadyExists`. ConfigMap delete karke dobara banana chalta hai, par beech mein naye Pods ko rules nahi milti: verify UID dekh kar use fail karta hai. File se hotfix hatana mat: verify saari 5201 rules maangta hai.

Setup `fraud-rules.yaml` aur `deploy.sh` har baar naye banata hai (dono `.gitignore` mein hain).

</details>

## Cleanup

```bash
kubectl delete ns lab47
```
