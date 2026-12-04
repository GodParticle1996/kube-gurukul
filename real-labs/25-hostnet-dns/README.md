# 🔎 Node agent ko DNS kyun bhoola? · Lab 25

🎯 Ek hi Service naam client mein chalta hai. Agent mein kya badla?

## 🗺️ Raasta

notify → resolver → ledger Service IP · client → resolver → wahi Service IP

## 🎬 Kya hua

Notify agent node ka network use karta hai. Release ke baad ledger ki lookup fail hai. Agent ko hostNetwork par hi rehna hai.

## Lab shuru karo

Repo root se lab ki directory kholo.

```bash
cd real-labs/25-hostnet-dns
kubectl apply -f setup.yaml
```

### 1. Agent ka log padho

```bash
kubectl -n lab25 rollout status deploy/notify --timeout=90s
kubectl -n lab25 wait --for=condition=Ready pod/client --timeout=90s
kubectl -n lab25 logs deploy/notify --tail=3
kubectl -n lab25 get deploy notify -o jsonpath='{.spec.template.spec.hostNetwork}{" "}{.spec.template.spec.dnsPolicy}{"\n"}'
```

👀 **Dikhna chahiye** — `ledger lookup failed: [Errno -2] Name does not resolve`. Agent ka hostNetwork true hai.

### 2. Client aur agent ka resolver milao

`/etc/resolv.conf` batata hai ki Pod DNS sawaal kis server se poochta hai.

```bash
kubectl -n lab25 exec client -- cat /etc/resolv.conf
kubectl -n lab25 exec deploy/notify -- cat /etc/resolv.conf
```

👀 **Dikhna chahiye** — Client mein `nameserver 10.96.0.10` (cluster DNS) aur search line mein `lab25.svc.cluster.local` hai. Agent mein node ka resolver hai: doosra nameserver, aur cluster ke search naam nahi. Node ki lines tumhari machine par alag hongi.

### 3. Dono Pods se poora naam poochho

```bash
kubectl -n lab25 exec client -- nslookup ledger.lab25.svc.cluster.local.
kubectl -n lab25 exec deploy/notify -- nslookup ledger.lab25.svc.cluster.local.
kubectl -n lab25 get svc ledger
```

👀 **Dikhna chahiye** — Client ko Service ka IP milta hai. Agent ko NXDOMAIN milta hai. Naam ke aakhir mein dot se search list ka asar hat jaata hai.

## 💡 Phas gaye?

1. Usi Pod ka resolver dekho jahan lookup fail hai.
2. hostNetwork aur dnsPolicy ek saath padho.

Pehle `./verify.sh` chalao. Broken setup par ❌ ke saath hint milega.

<details><summary>📖 Solution aur check</summary>

Solution hostNetwork rakhta hai aur dnsPolicy ko ClusterFirstWithHostNet karta hai. Doosra tareeka dnsPolicy None hai. dnsConfig mein nameservers [10.96.0.10], searches [lab25.svc.cluster.local, svc.cluster.local, cluster.local] aur option ndots ka string value "5" rakho.

```bash
./solution/steps.sh
./verify.sh
```

</details>

## 🧭 Decision recap

Agent ko DNS se ledger ka Service IP milna chahiye. hostAliases mein IP likhne se ek purana IP file mein reh sakta hai.

## 🧹 Cleanup

```bash
kubectl delete ns lab25
```
