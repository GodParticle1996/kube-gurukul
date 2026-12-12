# Lab 69 · Har teesri call gayab

Raat 1:30 se pay-api ki kuch calls "Could not connect" de rahi hain. pay-api ke dono Pods `Ready` hain, restart 0, logs saaf. pay-api ko kisi ne chhua bhi nahi. Haan, 1:30 par data team ne `pay-backfill` chalaya tha (ledger_v2 bharne ke liye), aur backfill kal subah tak poora chahiye.

**Raasta**  
Data team ne pay-api ki manifest copy karke command badla, par label `app: pay-api` wahi chhod diya. Service apne Pods **label** se chunti hai. Backfill Pod mein na port 8080 hai, na readiness probe, isliye woh turant Ready hua aur Service ke peeche aa gaya. Uske paas gayi har call: connection refused.

## Lab shuru karo

```bash
cd real-labs/69-svc-imposter
./setup.sh
```

Setup har baar `lab69` naya banata hai, aur `pay-backfill.yaml` ko saaf copy (`pay-backfill.orig.yaml`) se bharta hai. Phir 20 calls ka nateeja dikhata hai (`000` = connect nahi hua).

## Dikkat dhoondho

```bash
kubectl -n lab69 exec client -- curl -sS http://pay-api/pay     # kabhi ok, kabhi (7)
kubectl -n lab69 get endpoints pay-api                          # 3 IP, jabki pay-api ke 2 Pods
kubectl -n lab69 get pods -l app=pay-api -o wide                # teesra kaun?
kubectl -n lab69 logs deploy/pay-backfill --tail=2
./verify.sh
```

**Dikhna chahiye**  
`curl: (7) Failed to connect to pay-api port 80 after 0 ms: Could not connect to server`, aur Endpoints mein backfill Pod ka IP.

**Hint**  
Deployment ka selector banne ke baad nahi badalta (`field is immutable`). Backfill ko naya label dena hai toh file mein selector + template dono badlo, Deployment delete karo, phir apply.

<details><summary>Solution aur check</summary>

```bash
# 1) File mein naya label (selector aur template dono):
sed -i 's/app: pay-api/app: pay-backfill/' pay-backfill.yaml
kubectl apply -f pay-backfill.yaml             # field is immutable (selector)
# 2) Deployment hatao aur naye label se banao. Backfill ka Pod bhi jaata hai; naya Pod kaam aage badhata hai.
kubectl -n lab69 delete deploy pay-backfill
kubectl apply -f pay-backfill.yaml
kubectl -n lab69 rollout status deploy/pay-backfill
kubectl -n lab69 get endpoints pay-api          # ab sirf 2 IP
./verify.sh
```

Ya seedha:

```bash
./solution/steps.sh
```

Kyun chalta hai: backfill ka label ab `app=pay-backfill` hai, toh pay-api Service use nahi chunti. Backfill apne naye Deployment ke under chalta rehta hai.

Doosra sahi raasta (verify ✅): pay-api ki taraf se. Pehle pay-api ke Pods par naya label (jaise `tier: api`, Deployment template mein, rollout poora hone do), **uske baad** Service selector mein `tier=api`. Order ulta kiya toh Endpoints khaali.

Galat raaste (verify ❌):
- Pehle Service selector `app=pay-api,tier=api`: koi Pod match nahi karta. Endpoints khaali, saari calls fail.
- `kubectl label pod <backfill-pod> app=pay-backfill --overwrite`: ReplicaSet naya Pod (phir `app=pay-api`) bana deta hai. Purana bina maalik chalta rehta hai: do backfill workers, aur Service phir bhi toota.
- `kubectl scale deploy pay-backfill --replicas=0` ya delete: calls theek, par backfill ruk gaya.
- `kubectl delete deploy pay-backfill --cascade=orphan`, phir naya apply: calls theek dikhte hain, par ek chhupa trap hai. Bina maalik ReplicaSet ke labels (`app=pay-api`) pay-api ke selector se milte hain, toh **pay-api Deployment use apna leta hai**: 0 par, aur apni rollout history mein revision 1. Kind par dekha: phir `kubectl rollout undo deploy/pay-api` chalaya, toh pay-api ke dono Pods backfill worker ban gaye, aur saari calls fail. `kubectl -n lab69 describe deploy pay-api` mein `OldReplicaSets: pay-backfill-...` dikhta hai. Theek karna: `kubectl -n lab69 delete rs <woh-rs>`.

Agar Service ka `targetPort` naam se hota (`targetPort: http`), backfill Pod ko traffic nahi milta (us Pod mein `http` naam ka port hi nahi). Phir bhi galat label ek chhupa khatra hai.

Asli prod mein: har workload ka apna `app` label. Copy ki gayi manifest mein pehle labels badlo, aur deploy ke baad Service ke Endpoints ki ginti dekho.

</details>

## Cleanup

```bash
kubectl delete ns lab69
```
