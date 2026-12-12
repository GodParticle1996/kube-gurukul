# Lab 61 · Ek bank ki galti, 9 banks ruke

Raat 1 baje `settle` Job 10 banks ki settlement files banati hai. Har bank ek shard hai (Indexed Job, index 0–9). Subah pata chala: Job `Failed`, aur sirf 2–3 banks ki files bani. Baaki banks ke paise atke.

**Raasta**  
bank-1 ne apni file ka format badal diya. Shard 1 har baar `exit 42` deta hai. `backoffLimit: 2` poori Job ka **ek hi** budget hai: shard 1 ne 3 baar fail hokar budget khatam kar diya. Budget khatam = Job Failed, aur chalte shards bhi beech mein band.

## Lab shuru karo

```bash
cd real-labs/61-indexed-job
./setup.sh
```

Setup ~1 minute leta hai (Job ke fail hone tak).

## Dikkat dhoondho

```bash
kubectl -n lab61 get jobs
kubectl -n lab61 get pods
kubectl -n lab61 describe job settle
kubectl -n lab61 logs -l job-name=settle,batch.kubernetes.io/job-completion-index=1
kubectl -n lab61 get cm bank-files -o yaml | grep -A1 "bank-[01].csv"
cat settle.yaml
./verify.sh
```

**Dikhna chahiye** (kind par aisa aaya)  
`settle  Failed  2/10`. `describe job` mein `Completed Indexes: 0,2` (ginti har baar thodi alag), aur `BackoffLimitExceeded`. Shard 1 ke 3 Pods `Error`. Logs mein `shard 1: /data/bank-1.csv ka header kharab (galat data)`. Kuch shards beech mein hi maare gaye.

**Hint**  
bank-1 ki file tum theek nahi kar sakte, woh bank ka data hai. Sawaal yeh hai: ek shard ki galti baaki shards ko kyun rok rahi hai? Kya har shard ka **apna** retry budget ho sakta hai?

<details><summary>Solution aur check</summary>

`settle.yaml` mein `backoffLimit: 2` ki jagah:

```yaml
  backoffLimitPerIndex: 1
  maxFailedIndexes: 3
  podFailurePolicy:
    rules:
    - action: FailIndex
      onExitCodes:
        containerName: export
        operator: In
        values: [42]
```

Job ki retry wali settings baad mein nahi badalti. Isliye purani Job hatao, nayi banao:

```bash
kubectl -n lab61 delete job settle
kubectl apply -f settle.yaml
kubectl -n lab61 get job settle -w        # ~1 minute
./verify.sh
```

Ya seedha:

```bash
./solution/steps.sh
```

Kyun chalta hai: `backoffLimitPerIndex` = har shard ka apna budget. Shard 1 fail hua toh sirf shard 1 rukta hai, baaki 9 poore hote hain. Kind par: `Failed 9/10`, `Completed Indexes: 0,2-9`, `Failed Indexes: 1`. Job phir bhi `Failed` dikhti hai, kyunki ek bank fail hua, aur yahi sach hai. `FailIndex` (exit 42) se shard 1 dobara nahi chalta, kyunki 42 = data kharab, retry bekaar. `maxFailedIndexes: 3` = 3 se zyada banks fail hon toh poori Job rok do (kuch bada toota hai).

Galat raaste (verify ❌):
- `backoffLimit` badhao (jaise 20): shard 1 baar-baar fail hota rahega. Budget khatam hote hi chalte shards phir band.
- `maxFailedIndexes: 0`: pehli failure par hi poori Job ruk jaati hai. Kind par: `0/10`.
- Sirf `backoffLimitPerIndex` (FailIndex ke bina): 9 banks ban jaate hain, par shard 1 ki kharab file (exit 42) phir bhi retry hoti hai. Goal kehta hai: exit 42 par retry nahi.
- bank-1 ki file khud theek karna: aaj chal jaayega, par woh bank ka data hai. Agli baar koi aur bank format badlega, aur phir sab ruk jaayega.

</details>

## Cleanup

```bash
./cleanup.sh               # pehle Jobs, phir kubectl delete ns lab61
```

Pehle Jobs hatata hai, phir namespace. Kind par ek baar namespace seedha delete karne par Job ke Pod ka finalizer use `Terminating` mein atka gaya tha.
