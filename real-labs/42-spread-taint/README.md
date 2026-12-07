# Lab 42 · Teesra Pod kahin fit nahi

fraud-check ke 3 Pods hain. Spread rule kehta hai: kisi node par doosre se 1 se zyada Pod nahi. Do Pods dono workers par chal gaye. Teesra Pending hai, jabki workers par CPU khaali hai.

**Raasta**  
Scheduler → spread ki ginti (control-plane bhi, 0 Pods) → kisi worker par teesra = skew 2 → ❌ Pending

## Lab shuru karo

```bash
cd real-labs/42-spread-taint
kubectl apply -f setup.yaml
kubectl -n lab42 get pods -o wide
```

## Dikkat dhoondho

```bash
kubectl -n lab42 describe pod PENDING_POD
kubectl get nodes -o custom-columns=NAME:.metadata.name,TAINTS:.spec.taints
kubectl explain pod.spec.topologySpreadConstraints.nodeTaintsPolicy
./verify.sh
```

**Dikhna chahiye**  
Event: `0/3 nodes are available: 1 node(s) had untolerated taint(s), 2 node(s) didn't match pod topology spread constraints.` Control-plane par `node-role.kubernetes.io/control-plane` NoSchedule taint hai.

**Hint**  
Default `nodeTaintsPolicy` Ignore hai: taint wala node bhi ginti mein aata hai. Ginti sirf un nodes ki karo jahan Pod ja sakta hai. Fix `setup.yaml` ke Deployment mein karo, phir dobara apply.

<details><summary>Solution aur check</summary>

Spread rule mein `nodeTaintsPolicy: Honor` jodo. Ab ginti mein sirf dono workers hain: 2 aur 1, skew 1.

```bash
./solution/steps.sh
./verify.sh
```

Node affinity se control-plane hatana bhi chalta hai (`node-role.kubernetes.io/control-plane DoesNotExist`). Control-plane ka toleration dena galat hai: Pod control-plane par chala jaata hai. `maxSkew: 2` ya `ScheduleAnyway` Pod chala dete hain, par rule dheela ho jaata hai: verify dono ko fail karta hai. `honor` (chhota h) likhne par API mana karti hai: `supported values: "Honor", "Ignore"`.

</details>

## Cleanup

```bash
kubectl delete ns lab42
```
