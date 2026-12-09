# Lab 57 · Galat input, paanch baar

Raat ko `refund-batch` Job din bhar ke refunds bank ko bhejti hai. Kal input file ki row 41 galat thi. Job ne wahi file 5 baar padhi, har baar badhte intezaar ke saath. Prod mein har try 12 minute ka hai: alert ek ghante baad aaya, aur settlement ka waqt nikal gaya.

**Raasta**  
Script galat input par `exit 42` deta hai → Job har exit code ko ek jaisa ginti hai → `backoffLimit: 4` = 1 koshish + 4 retry → beech mein intezaar 10s, 20s, 40s, 80s → wahi input, wahi error, 5 baar → `BackoffLimitExceeded`. Retry tab kaam aata hai jab galti thodi der ki ho (bank timeout, exit 1). Galat data par retry sirf waqt barbaad karta hai.

## Lab shuru karo

```bash
cd real-labs/57-pod-failure-policy
./setup.sh
```

Job ko poora fail hone mein ~3 minute lagte hain. Tab tak `kubectl -n lab57 get pods -w` se dekho.

## Dikkat dhoondho

```bash
kubectl -n lab57 get jobs
kubectl -n lab57 get pods
kubectl -n lab57 logs job/refund-batch
kubectl -n lab57 describe pod <koi-bhi-refund-batch-Pod>
kubectl -n lab57 describe job refund-batch
head -5 refund-batch.yaml
./verify.sh
```

**Dikhna chahiye**  
`get jobs`: `refund-batch   Failed   0/1   2m40s`. `get pods`: 5 Pods, sab `Error`. Logs: `row 41: amount NaN hai, galat input`. `describe pod`: `Exit Code: 42`. `describe job`: 5 baar `Created pod`, phir `BackoffLimitExceeded`. File ke upar exit codes ka matlab: 1 = bank timeout (retry karo), 42 = galat input (retry bekaar).

**Hint**  
Retry kab kaam aata hai? Jab galti thodi der ki ho. Exit 42 kabhi retry se theek nahi hoga. Job ko exit code ke hisaab se alag faisla lene do: `spec.podFailurePolicy`. Purani Job par policy nahi lagti.

<details><summary>Solution aur check</summary>

`refund-batch.yaml` mein `backoffLimit` ke neeche:

```yaml
  podFailurePolicy:
    rules:
    - action: FailJob          # exit 42: turant ruko
      onExitCodes:
        containerName: refund
        operator: In
        values: [42]
    - action: Ignore           # node drain / eviction: ginti mat karo
      onPodConditions:
      - type: DisruptionTarget
```

Phir purani Job delete karo aur nayi banao:

```bash
kubectl -n lab57 delete job refund-batch
kubectl apply -f refund-batch.yaml
./verify.sh
```

Ya seedha:

```bash
./solution/steps.sh
```

Kyun chalta hai: exit 42 par `FailJob` rule milta hai, toh pehle hi Pod ke baad Job Failed (reason `PodFailurePolicy`), aur alert turant aata hai. Exit 1 par koi rule nahi milta, toh Job normal ginti karti hai aur `backoffLimit` tak retry hota hai. `Ignore` wala rule node drain ke liye hai: Pod hamari galti se nahi gaya, toh retry ka mauka kam nahi hona chahiye.

Event jo dikhega: `Container refund for pod lab57/refund-batch-xxxxx failed with exit code 42 matching FailJob rule at index 0`.

Galat raaste (verify ❌):
- Purani Job par policy jod kar `kubectl apply`: `field is immutable`. Delete karo, phir apply. Ya `kubectl replace --force -f refund-batch.yaml`.
- `backoffLimit: 0`: galat input par toh ruki, par bank timeout par bhi retry band.
- Exit 42 par `Ignore`: Job kabhi Failed nahi hoti, Pods bante rehte hain (Failed ginti 0).
- `FailJob` mein `values: [1, 42]`: bank timeout par bhi turant ruk jaati hai. (Ulta likha, `[42, 1]`? API mana karti hai: `must be ordered`.)
- `restartPolicy: OnFailure`: API mana karti hai: `only "Never" is supported when podFailurePolicy is specified`.
- Script mein `exit 42` hata do: input theek karna data team ka kaam hai.

API ki aur pakad:
- `values: [0]` with `In` → `must not be 0 for the In operator`.
- `containerName: refunds` (galat naam) → `must be one of the container or initContainer names in the pod template`.

</details>

## Cleanup

```bash
kubectl delete ns lab57
```
