# Lab 53 · Ek batch, do baar paisa

ChaiPay ka `payout-batch` CronJob har minute merchants ka ek batch bank ko bhejta hai. Aam din bank 20 second leta hai. Aaj raat bank slow hai: ek Job ~93 second chalta hai. Kisi ne file nahi badli, phir bhi finance ka alert aaya: ek batch ka paisa do baar gaya.

**Raasta**  
Schedule har 60s → Job 93s chalta hai → `concurrencyPolicy: Allow` → pichhla Job abhi bank par hai, naya Job bhi shuru → dono ko wahi batch "pending" dikhta hai → ❌ `DOUBLE PAY!`

## Lab shuru karo

```bash
cd real-labs/53-cron-overlap
./setup.sh
```

Setup pehli `DOUBLE PAY` line aane tak rukta hai (3-4 minute).

## Dikkat dhoondho

```bash
kubectl -n lab53 logs deploy/ledger-db
kubectl -n lab53 get jobs
kubectl -n lab53 describe cronjob payout-batch
./verify.sh
```

**Dikhna chahiye**  
ledger-db: `DOUBLE PAY! batch 812: pehle payout-batch-...49-... ne pay kiya, ab payout-batch-...50-... ne phir se`. `get jobs`: kabhi-kabhi do Jobs ek saath `Running`, aur har Job ki DURATION ~93s. `describe cronjob`: `Concurrency Policy: Allow`.

**Hint**  
Do Pods ne ek hi batch bheja. Har Job kitni der chalta hai, aur naya Job kitni der baad aata hai? Concurrency Policy batati hai ki pichhla Job chal raha ho toh naye ka kya hoga.

<details><summary>Solution aur check</summary>

`payout-batch.yaml` mein `concurrencyPolicy: Forbid` karo, phir `kubectl apply -f payout-batch.yaml`. Ya:

```bash
./solution/steps.sh
```

Phir 3-4 minute ruko aur `./verify.sh` chalao. Verify sirf un Jobs ko ginta hai jo fix ke baad bane.

Forbid naya Job phenkta nahi, rokta hai: event `JobAlreadyActive`. Pichhla Job khatam hote hi chhoota hua Job der se chalta hai. Do minute chhoot gaye ho toh sirf aakhri wala chalta hai.

Fix ke waqt jo Job pehle se chal raha hai, woh nahi rukta. Woh apna batch phir bhi bhejega. Use rokna ho toh fix ke turant baad uska Job delete karo: `kubectl -n lab53 delete job <naam>`.

Galat raaste (verify ❌): `Replace` (chalte Job ko maar deta hai; 90s wala Job kabhi bank tak nahi pahunchta, koi payout nahi), `suspend: true` (double ruka, par saare payouts bhi), sirf Jobs delete karna (agle minute phir wahi), `activeDeadlineSeconds` 93 se kam (Job bank se pehle mar jaata hai). Chhote f wala `forbid` API mana kar deti hai: `Unsupported value: "forbid"`.

Sabse pakka bachaav: Job khud bhi check kare ki batch pehle se paid toh nahi (idempotent).

</details>

## Cleanup

```bash
kubectl delete ns lab53
```
