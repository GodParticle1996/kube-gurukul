# Lab 68 · Backup se ledger gayab

Snapper (raat 2 baje ka backup) sirf `backup=daily` label wale PVCs uthata hai. Kal backup team ne `ledger.yaml` mein `volumeClaimTemplates` par yahi label joda (PR #455). Aaj subah report: "payments: 0 PVCs mile, ledger ka backup NAHI hua."

**Raasta**  
CI ka `kubectl apply -f ledger.yaml` fail hua: StatefulSet ke `volumeClaimTemplates` banne ke baad badal nahi sakte (`field is immutable`). Label kabhi live hua hi nahi. Aur template sirf **naye** PVCs par lagta hai: purane teen PVCs par label kabhi apne aap nahi aata.

## Lab shuru karo

```bash
cd real-labs/68-vct-immutable
./setup.sh
```

Setup har baar `lab68` naya banata hai, aur `ledger.yaml` ko saaf copy (`ledger.orig.yaml`) se bharta hai. Ledger ke 3 Pods ek-ek karke bante hain (~40s). Phir CI wala apply chalta hai (aur fail hota hai).

## Dikkat dhoondho

```bash
kubectl -n lab68 get pvc --show-labels          # backup label kisi par nahi
kubectl -n lab68 get pvc -l backup=daily        # No resources found
kubectl apply -f ledger.yaml                    # CI wala error khud dekho
./verify.sh
```

**Dikhna chahiye**  
`The StatefulSet "ledger" is invalid: spec.volumeClaimTemplates: Invalid value: ...: field is immutable`

**Hint**  
StatefulSet ka object hatana ho, par Pods aur PVCs nahi: `kubectl delete sts ... --cascade=orphan`. Naya StatefulSet (wahi naam, wahi selector) chalte Pods ko apna leta hai.

<details><summary>Solution aur check</summary>

```bash
# 1) Sirf StatefulSet object hatao. Pods aur PVCs chalte rehte hain:
kubectl -n lab68 delete sts ledger --cascade=orphan
# 2) Naye template se dobara banao (wahi 3 Pods apna leta hai, koi restart nahi):
kubectl apply -f ledger.yaml
# 3) Template sirf naye PVCs par lagta hai. Purane teen par label haath se:
kubectl -n lab68 label pvc -l app=ledger backup=daily
kubectl -n lab68 get pvc -l backup=daily        # 3
./verify.sh
```

Ya seedha:

```bash
./solution/steps.sh
```

Kyun chalta hai: `--cascade=orphan` sirf StatefulSet object hatata hai. Pods ka maalik kuch der ke liye koi nahi, par woh chalte rehte hain. Naya StatefulSet unhe selector (`app=ledger`) se phir apna leta hai. Pod template wahi hai, toh koi Pod restart nahi hota.

Doosra sahi raasta (verify ✅): PVCs par label naam se lagao: `kubectl -n lab68 label pvc data-ledger-0 data-ledger-1 data-ledger-2 backup=daily`.

Galat raaste (verify ❌):
- `kubectl delete sts ledger` (bina orphan): teeno Pods band. Ledger down, quorum gaya.
- `kubectl replace --force -f ledger.yaml`: andar se wahi delete + create. Pods band.
- Sirf PVCs par label, StatefulSet nahi badla: aaj ka backup chal jaayega, par CI har deploy par fail hota rahega, aur scale up par naya PVC bina label ke banega.
- PVC delete karke label wala naya: ledger ka data gaya.

Asli prod mein: StatefulSet ke `volumeClaimTemplates` mein kuch bhi badalne se pehle orphan wala raasta plan karo. Backup selection ke liye label ki jagah namespace ya StorageClass bhi soch sakte ho.

</details>

## Cleanup

```bash
kubectl delete ns lab68       # PVCs bhi namespace ke saath jaate hain
```
