# Lab 64 · Undo ho gaya, phir bhi ledger-2 gira

Raat 11 baje CI ne ledger par `LEDGER_MODE: strict` lagaya. ledger-2 turant crash hone laga. On-call ne `kubectl rollout undo sts/ledger` chalaya, jawab aaya "rolled back". Phir bhi ledger `2/3` hai. Ek aur Pod gira toh hisaab ka quorum (zyada copies ki haan) chala jaayega.

**Raasta**  
StatefulSet `OrderedReady` hai: Pods ek-ek karke, chhote number se bade number tak. Update sabse upar wale number (ledger-2) se shuru hota hai → strict wala ledger-2 kabhi Ready nahi hota → controller uske Ready hone ka intezaar karta rehta hai. Undo ne template wapas safe kar diya, par controller toote Pod ko khud nahi badalta. Docs ise **forced rollback** kehte hain: template theek karo, phir toote template wale Pods delete karo. Aur undo ne `ledger.yaml` nahi badli: CI ka agla apply strict wapas laata.

## Lab shuru karo

```bash
cd real-labs/64-sts-forced-rollback
./setup.sh
```

Setup har baar `lab64` naya banata hai, aur `ledger.yaml` ko saaf copy (`ledger.orig.yaml`) se bharta hai. Phir ledger safe mode mein chalata hai, CI jaisa strict deploy karta hai, aur on-call jaisa `rollout undo` (~2 minute).

## Dikkat dhoondho

```bash
kubectl -n lab64 get pods -L controller-revision-hash
kubectl -n lab64 logs ledger-2
kubectl -n lab64 get sts ledger -o jsonpath='{.status.currentRevision} {.status.updateRevision}{"\n"}'
kubectl -n lab64 rollout history sts/ledger
kubectl -n lab64 rollout status sts/ledger --timeout=20s
./verify.sh
```

**Dikhna chahiye**  
ledger-0 aur ledger-1 ek hash par (jaise `ledger-6f9f4fff56`), ledger-2 doosre par, `CrashLoopBackOff`. Log: `FATAL unknown LEDGER_MODE='strict' (allowed: safe, fast)`. currentRevision aur updateRevision dono safe wale hash. `rollout status`: `Waiting for 1 pods to be ready...` phir timeout.

**Hint**  
ledger-2 ka hash aur updateRevision milao. Template theek hai, Pod nahi. Controller use khud kyun nahi badal raha? Aur CI wali file abhi kya kehti hai?

<details><summary>Solution aur check</summary>

```bash
# 1) CI wali file theek karo: LEDGER_MODE strict → safe
sed -i 's/value: strict/value: safe/' ledger.yaml
kubectl apply -f ledger.yaml            # file aur kubectl ki yaad (last-applied) dono safe
# 2) Forced rollback: purane (toote) revision par atka Pod hatao
kubectl -n lab64 delete pod ledger-2    # naya ledger-2 safe template se, wahi PVC
kubectl -n lab64 rollout status sts/ledger
./verify.sh
```

Ya seedha:

```bash
./solution/steps.sh
```

Kyun chalta hai: delete ke baad controller ledger-2 ko updateRevision (safe) se banata hai. Woh Ready hota hai, aur rollout poora (`partitioned roll out complete: 3 new pods have been updated...`). PVC `data-ledger-2` wahi rehta hai (WhenDeleted: Retain), toh data bacha.

Doosra sahi raasta (verify ✅): pehle `delete pod ledger-2`, phir file theek karke apply. Ya file theek karke apply, phir `kubectl -n lab64 scale sts ledger --replicas=2` aur wapas `--replicas=3` (scale down toote Pod ko hata deta hai; kind par dekha).

Galat raaste (verify ❌):
- `rollout undo` dobara: undo do revisions ke beech jhoolta hai. Dobara undo = strict wapas.
- `rollout restart`: naya revision banta hai, par ledger-2 phir bhi purane hash par atka.
- `delete pod ledger-0`: ledger-0 naye template par wapas aata hai, par ledger-2 abhi bhi toota. Aur ek aur Pod gira tha, quorum khatre mein.
- Sirf `delete pod ledger-2` (file theek kiye bina): aaj chal jaata hai, par `ledger.yaml` mein strict hai. CI ka agla apply wahi galti laayega.
- `kubectl delete sts ledger` phir apply: teeno Pods ek saath band (poora outage).
- PVC delete: data gaya. Dikkat config mein thi, disk mein nahi.

</details>

## Cleanup

```bash
kubectl delete ns lab64        # PVCs bhi namespace ke saath jaate hain
```
