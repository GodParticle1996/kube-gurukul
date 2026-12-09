# Lab 51 · Quorum ka gol ghera

`ledger-raft` 3 Pods ka StatefulSet hai. Har Pod ko quorum ke liye 2 peers chahiye. Peers ek-doosre ko headless Service `ledger-raft` ke DNS naam se dhoondhte hain (`ledger-raft-1.ledger-raft.lab51.svc.cluster.local`). Readiness probe tabhi pass hota hai jab quorum mil jaaye, taaki client Service `ledger` sirf leader wale Pods ko traffic de. Setup ne teeno Pods ek saath shuru kiye, jaise node pool upgrade ke baad hota hai.

**Raasta**  
koi Pod Ready nahi → headless Service DNS mein Not Ready Pods ka naam nahi daalti → peers nahi mile → quorum nahi → Ready nahi. Gol ghera.

## Lab shuru karo

```bash
cd real-labs/51-peer-dns
./setup.sh
```

## Dikkat dhoondho

```bash
kubectl -n lab51 get pods
kubectl -n lab51 logs ledger-raft-0
kubectl -n lab51 exec ledger-raft-0 -- nslookup ledger-raft-1.ledger-raft.lab51.svc.cluster.local
kubectl -n lab51 describe svc ledger-raft
./verify.sh
```

**Dikhna chahiye**  
Teeno Pods `0/1 Running`. Logs: `peers mile: 0/3. Quorum ke liye 2 chahiye. Ruk raha hoon...`. nslookup: `** server can't find ledger-raft-1.ledger-raft.lab51.svc.cluster.local: NXDOMAIN`. Service ke `Endpoints:` khaali.

busybox ke nslookup mein poora naam likho. Dot wale chhote naam (`ledger-raft-1.ledger-raft`) par busybox search domain nahi lagata, toh woh fix ke baad bhi NXDOMAIN deta hai.

**Hint**  
Headless Service DNS mein sirf Ready Pods ke naam daalti hai. Peers ko naam chahiye, Ready ho ya nahi. Peers wali Service ki ek setting yeh rokti hai. Readiness probe ko mat chhedo, aur client Service `ledger` ko bhi nahi.

<details><summary>Solution aur check</summary>

Sirf headless Service `ledger-raft` par `publishNotReadyAddresses: true`. Peers turant mil jaate hain, quorum banta hai, aur kuch second mein teeno Pods `1/1`. Logs: `quorum mila: 3/3 peers. Leader election ho gaya.` Client Service `ledger` ab bhi sirf Ready Pods ko maanti hai.

```bash
./solution/steps.sh
./verify.sh
```

Galat raaste (verify ❌): yeh setting client Service `ledger` par lagana (peers phir bhi nahi milte, aur apps ka traffic Not Ready Pods par jaata), readiness probe hatana (quorum banta hai, par Pods quorum se pehle hi Ready ho jaate hain), Pods delete ya `rollout restart` (naye Pods phir usi gol ghere mein).

</details>

## Cleanup

```bash
kubectl delete ns lab51
```
