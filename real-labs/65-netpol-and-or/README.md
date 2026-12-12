# Lab 65 · Ek dash ne darwaaza khol diya

Security ticket SEC-305: "ledger-db (port 5432) tak sirf lab65-settle namespace ka ledger-api aaye." Policy lagi hai, `kubectl get netpol` mein dikhti hai. Phir bhi pentest mein `lab65-settle/report-shell` se ledger-db khul gaya.

**Raasta**  
Policy ke `from:` mein do list items hain: `- namespaceSelector` aur `- podSelector`. Har item ek alag darwaaza hai (OR):
- pehla: lab65-settle namespace ka **koi bhi** Pod (report-shell bhi);
- doosra: policy ke apne namespace (lab65) ka ledger-api.

Socha tha AND: "lab65-settle namespace KA ledger-api". Uske liye dono selectors ek hi item mein chahiye.

## Lab shuru karo

```bash
cd real-labs/65-netpol-and-or
./setup.sh
```

Setup har baar `lab65`, `lab65-settle` aur `lab65-mkt` naye banata hai, aur `ledger-db-ingress.yaml` ko saaf copy (`ledger-db-ingress.orig.yaml`) se bharta hai (~40s).

Kind ka default network plugin (kindnet) NetworkPolicy laagu karta hai. Jis cluster ka plugin support na kare, wahan policy hote hue bhi sab khula rehta hai.

## Dikkat dhoondho

```bash
kubectl -n lab65 describe netpol ledger-db-ingress
kubectl get pods -A --show-labels | grep lab65
kubectl -n lab65-settle exec report-shell -- sh -c 'echo | nc -w 3 ledger-db.lab65 5432'
kubectl -n lab65-mkt exec promo-bot -- sh -c 'echo | nc -w 3 ledger-db.lab65 5432'
./verify.sh
```

**Dikhna chahiye**  
`describe` mein do alag `From:` blocks: ek mein `NamespaceSelector: kubernetes.io/metadata.name=lab65-settle`, doosre mein `PodSelector: app=ledger-api`. report-shell se jawab `LEDGER-DB v16 ready` (khula). promo-bot se `command terminated with exit code 1` (band). promo-bot ka label bhi `app=ledger-api` hai, par woh lab65-mkt mein hai.

**Hint**  
YAML mein `-` ek naya list item banata hai. Kitne items chahiye: ek ya do?

<details><summary>Solution aur check</summary>

```bash
# Doosre selector ke aage ka "-" hatao (indent wahi rakho):
#     - namespaceSelector:          ← ek hi item
#         matchLabels:
#           kubernetes.io/metadata.name: lab65-settle
#       podSelector:                ← pehle "    - podSelector:" tha
#         matchLabels:
#           app: ledger-api
kubectl diff -f ledger-db-ingress.yaml
kubectl apply -f ledger-db-ingress.yaml
kubectl -n lab65 describe netpol ledger-db-ingress   # ab ek hi From: mein dono
kubectl -n lab65-settle exec report-shell -- sh -c 'echo | nc -w 3 ledger-db.lab65 5432'  # exit code 1
kubectl -n lab65-settle exec ledger-api -- sh -c 'echo | nc -w 3 ledger-db.lab65 5432'    # LEDGER-DB v16 ready
./verify.sh
```

Ya seedha:

```bash
./solution/steps.sh
```

Kyun chalta hai: ek peer (list item) ke andar namespaceSelector aur podSelector dono hon, toh dono shart ek saath lagti hain (AND). `kubernetes.io/metadata.name` label Kubernetes har namespace par khud lagata hai, isliye yeh pakka hai.

Doosra sahi raasta (verify ✅): apna label, jaise `team: lab65-settle`, AND wale selector mein, aur `kubectl label ns lab65-settle team=lab65-settle`. Dhyaan do: jo bhi namespace par label laga sake, woh andar aa sakta hai. `kubernetes.io/metadata.name` badla nahi ja sakta.

Galat raaste (verify ❌):
- Policy delete: ledger-db sab ke liye khul jaata hai.
- Sirf `podSelector: app=ledger-api` rakhna: akela podSelector sirf policy ke apne namespace (lab65) ke Pods chunta hai. ledger-api bhi bahar, payment band.
- AND mein `team: lab65-settle` likhna, par namespace par label na lagana: koi namespace match nahi, sab band.
- Sirf cluster par `kubectl edit` se theek karna: file abhi bhi purani. `verify.sh` ka `kubectl diff` check ❌ dega.

</details>

## Cleanup

```bash
kubectl delete ns lab65 lab65-settle lab65-mkt
```
