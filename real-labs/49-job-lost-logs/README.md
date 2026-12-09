# Lab 49 · Job fail, logs gayab

Ledger ka migration v42 ek Job hai (`ledger-migrate`). Job Failed ho gayi. Logs chahiye, par Job ka koi Pod hi nahi bacha.

**Raasta**  
`restartPolicy: OnFailure` → container usi Pod mein restart → `backoffLimit: 2` poora → job-controller ne Pod delete kiya → logs bhi gaye

## Lab shuru karo

```bash
cd real-labs/49-job-lost-logs
./setup.sh
```

Setup Job ke fail hone tak rukta hai (~1 minute).

## Dikkat dhoondho

```bash
kubectl -n lab49 get job,pods
kubectl -n lab49 logs job/ledger-migrate
kubectl -n lab49 describe job ledger-migrate
./verify.sh
```

**Dikhna chahiye**  
Job `Failed`, `0/1`. Sirf DB (`ledger-pg`) ka Pod dikhta hai. `kubectl logs job/ledger-migrate` ~20 second baad: `error: timed out waiting for the condition`. Events: `SuccessfulCreate`, `SuccessfulDelete  Deleted pod: ...`, `BackoffLimitExceeded  Job has reached the specified backoff limit`.

**Hint**  
`OnFailure` mein container usi Pod mein restart hota hai. `backoffLimit` par Job us Pod ko delete kar deti hai, logs ke saath. `restartPolicy: Never` karo: har try ka naya Pod banta hai, aur fail Pod bacha rehta hai. Job ki template badal nahi sakti, isliye pehle Job delete karo, phir apply.

<details><summary>Solution aur check</summary>

Pehle `Never` ke saath Job dobara chalao. Fail Pod bachta hai, aur logs mein asli error dikhta hai: `ERROR: DB host ledger-db nahi mila`. DB ki Service ka naam `ledger-pg` hai. `DB_HOST` theek karke Job phir chalao.

```bash
./solution/steps.sh
./verify.sh
```

`kubectl replace --force -f` bhi chalta hai (Job delete karke wahi file se banata hai).

Galat raaste (verify ❌): `backoffLimit` badhana (patch ho jaata hai, par Failed Job dobara nahi chalti), `ledger-db` naam ki nayi Service banana (Job pass, par galat naam hamesha ke liye zinda). Job template ko file badal kar seedha apply karna API mana karti hai: `field is immutable`.

</details>

## Cleanup

```bash
kubectl delete ns lab49
```
