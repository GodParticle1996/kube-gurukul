# Lab 67 · WARN kahan gaya?

settle-worker v4.2 deploy hua (PAY-77: naya bank config, aur pehli raat debug logs on). Ek minute baad bank ka alert: "prod par aaj ek bhi payout nahi aaya." Pod `Running` hai, restart 0. `kubectl logs | grep WARN` khaali aata hai.

**Raasta**  
`BANK_ENV=prod-v2` → settle-worker sirf `prod` aur `sandbox` jaanta hai → startup par ek WARN likh kar SANDBOX par chala gaya. Saath mein `LOG_LEVEL=debug`: ~1 MB/sec DEBUG lines. Kubelet log file ko 10Mi par ghuma (rotate) deta hai, aur purani files ko `.gz` mein daba deta hai. `kubectl logs` sirf abhi wali file (`0.log`) padhta hai, isliye WARN dikhta hi nahi.

## Lab shuru karo

```bash
cd real-labs/67-logs-rotated
./setup.sh
```

Setup har baar `lab67` naya banata hai, aur `settle-worker.yaml` ko saaf copy (`settle-worker.orig.yaml`) se bharta hai. Phir deploy karta hai, aur logs ke ghoomne tak rukta hai (~1 minute).

## Dikkat dhoondho

```bash
kubectl -n lab67 logs deploy/settle-worker --tail=3            # bank=sandbox
kubectl -n lab67 logs deploy/settle-worker | grep -c WARN      # 0
kubectl -n lab67 logs deploy/settle-worker | head -3           # DEBUG se shuru: startup gayab
P=$(kubectl -n lab67 get pod -l app=settle-worker -o jsonpath='{.items[0].metadata.name}')
N=$(kubectl -n lab67 get pod $P -o jsonpath='{.spec.nodeName}')
U=$(kubectl -n lab67 get pod $P -o jsonpath='{.metadata.uid}')
kubectl get --raw "/api/v1/nodes/$N/proxy/logs/pods/lab67_${P}_${U}/worker/"
./verify.sh
```

**Dikhna chahiye**  
Listing mein `0.log`, ek `0.log.<time>` aur ek ya zyada `0.log.<time>.gz`. `kubectl logs | head -3` ki pehli line Pod start hone ke ~20-30 second baad ki.

**Hint**  
Sabse purani `.gz` file mein startup hai. `kubectl get --raw ".../worker/0.log.<time>.gz" | zcat | head -3`. Phir dekho BANK_ENV ki kaun si values chalti hain.

<details><summary>Solution aur check</summary>

```bash
# 1) Startup ka WARN (sabse purani .gz file):
kubectl get --raw "/api/v1/nodes/$N/proxy/logs/pods/lab67_${P}_${U}/worker/0.log.<time>.gz" | zcat | head -3
#   ... WARN BANK_ENV='prod-v2' not recognised -> falling back to SANDBOX (allowed: prod, sandbox)
# 2) File theek: BANK_ENV prod, LOG_LEVEL info
sed -i 's/value: prod-v2/value: prod/; s/value: debug/value: info/' settle-worker.yaml
kubectl apply -f settle-worker.yaml
kubectl -n lab67 rollout status deploy/settle-worker
kubectl -n lab67 logs deploy/settle-worker | head -3     # payouts go to bank=prod
./verify.sh
```

Ya seedha:

```bash
./solution/steps.sh
```

Kyun chalta hai: `prod` woh value hai jo worker jaanta hai, toh payouts prod bank jaate hain. `LOG_LEVEL=info` se DEBUG ki baadh rukti hai, aur startup ki lines `kubectl logs` mein rehti hain.

Doosra sahi raasta (verify ✅): file se `LOG_LEVEL` wali env hi hata do (default info hai).

Galat raaste (verify ❌):
- `kubectl set env deploy/settle-worker BANK_ENV=prod LOG_LEVEL=info`: live theek, par file purani. `kubectl diff` check ❌, CI ka agla apply galti wapas laayega.
- `BANK_ENV=PROD`: worker case dekhta hai. Phir WARN aur SANDBOX.
- Sirf BANK_ENV theek, `LOG_LEVEL=debug` rehne diya: payouts theek, par agla startup WARN phir 20 second mein chhup jaayega.
- `kubectl logs --previous`: sirf pichhle (band hue) container ke logs. Yahan koi restart nahi, toh BadRequest.

Asli prod mein: logs ek central jagah bhejo (log shipper). Node ki files thodi der ki hain: kubelet default 10Mi x 5 files rakhta hai, aur Pod hatne par folder bhi jaata hai.

</details>

## Cleanup

```bash
kubectl delete ns lab67
```
