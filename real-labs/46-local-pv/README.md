# Lab 46 · Disk node se bandhi

`fraud-cache` ek StatefulSet hai. Woh card ke fraud checks ki cache apni disk par rakhta hai. Disk local hai (kind ka `local-path` provisioner): woh ek hi node ke andar bani hai. Cache sirf cache hai: khaali disk mile toh fraud-cache use DB se ~1 minute mein dobara bana leta hai.

Platform team ne node ko kernel patch ke liye drain kiya. Patch mein 2 ghante lagenge. Tab se `fraud-cache-0` Pending hai, aur fraud checks seedha DB par jaa rahe hain.

**Raasta**  
Node drain (cordon) → fraud-cache-0 evict → naya Pod → disk (PV) sirf usi node par → ❌ Pending

## Lab shuru karo

Is lab ke liye kind mein 2 worker nodes chahiye.

```bash
cd real-labs/46-local-pv
./setup.sh
```

`setup.sh` ek worker node ko cordon karta hai. Lab ke baad `./cleanup.sh` zaroor chalao.

## Dikkat dhoondho

```bash
kubectl -n lab46 get pods -o wide
kubectl get nodes
kubectl -n lab46 describe pod fraud-cache-0
kubectl -n lab46 get pvc
kubectl describe pv PV_NAAM
./verify.sh
```

**Dikhna chahiye**  
Pod ke Events mein: `0/3 nodes are available: 1 node(s) didn't match PersistentVolume's node affinity, 1 node(s) had untolerated taint(s), 1 node(s) were unschedulable`. PV ke describe mein `Node Affinity` ke neeche `kubernetes.io/hostname in [NODE]` hai: wahi node jo patch mein hai.

**Hint**  
Teen nodes, teen wajah. Control-plane par taint hai. Patch wala node cordon hai. Teesre node par jagah hai, par Pod ki disk wahan nahi hai. Node ko mat chhuo, aur toleration mat do. Disk mein sirf cache hai: kya purani disk chhod sakte ho?

<details><summary>Solution aur check</summary>

Purana PVC delete karo. Pod Pending hai (kisi node par nahi chal raha), isliye PVC turant delete ho jaata hai. StatefulSet naya PVC khud banata hai. Naya PVC tab banta hai jab Pod ko node milta hai (`WaitForFirstConsumer`), isliye woh doosre worker par banta hai. Pod chal jaata hai, aur log mein `cache taiyaar: 5000 keys` aata hai.

```bash
./solution/steps.sh
./verify.sh
```

Galat raaste:
- Pod delete karna: naya Pod phir Pending. Disk wahi purane node par hai.
- `node.kubernetes.io/unschedulable` ki toleration dena, phir Pod delete karna: Pod patch wale node par hi chala jaata hai. Woh node kabhi bhi reboot ho sakta hai.
- `kubectl uncordon`: Pod purani disk ke saath chal jaata hai, par platform team ka patch bigad gaya.

Yeh fix sirf isliye safe hai kyunki data cache hai. Asli data (jaise database) ho, toh disk mat chhodo. Tab patch khatam hone ka intezaar karo, ya aisi storage lo jo node se bandhi na ho (jaise network disk).

</details>

## Cleanup

```bash
./cleanup.sh               # node uncordon + kubectl delete ns lab46
```
