# Lab 71 · Naya fee plan chupchaap gayab

1 Dec se Finance ka naya fee plan hai: 1.8%, aur zyada se zyada ₹500 (50000 paise). Platform team ne config `fee-config-v2` mein daal di. Aaj ek bade merchant ka ticket: ₹50,000 ki payment par ₹1000 fee kati. pay-fee ka Pod healthy hai, restart 0, koi Warning event nahi.

**Raasta**  
Deployment abhi bhi purana naam `fee-config` maangta hai, aur PR #790 ne usse `optional: true` kar diya tha. `fee-config` ab hai hi nahi. Optional ConfigMap gayab ho toh Kubernetes koi error ya event nahi deta: Pod bina un env vars ke chal jaata hai, aur app apne purane default (2.5%, cap 100000) use karti hai.

## Lab shuru karo

```bash
cd real-labs/71-optional-configmap
./setup.sh
```

Setup har baar `lab71` naya banata hai, aur `pay-fee.yaml` ko saaf copy (`pay-fee.orig.yaml`) se bharta hai.

## Dikkat dhoondho

```bash
kubectl -n lab71 logs deploy/pay-fee                         # fee_pct=2.5 (default)
kubectl -n lab71 exec deploy/pay-fee -- env | grep FEE       # sirf PAY_FEE_* (Service ke vars!)
kubectl -n lab71 exec deploy/pay-fee -- printenv FEE_PCT     # exit code 1
kubectl -n lab71 describe pod -l app=pay-fee | grep -A2 "Environment Variables from"
kubectl -n lab71 get cm
./verify.sh
```

**Dikhna chahiye**  
`fee-config  ConfigMap  Optional: true`, jabki `kubectl get cm` mein sirf `fee-config-v2` hai. `kubectl get events --field-selector type=Warning`: kuch nahi.

**Hint**  
`env | grep FEE` ki lines `PAY_FEE_` se shuru hain: yeh pay-fee **Service** ke apne env vars hain, fee settings nahi. Deployment mein ConfigMap ka naam theek karo, aur `optional` hatao taaki agli baar config gayab ho toh Pod chup na rahe.

<details><summary>Solution aur check</summary>

```bash
# pay-fee.yaml mein: name: fee-config-v2, aur "optional: true" wali line hatao
sed -i 's/name: fee-config$/name: fee-config-v2/; /optional: true/d' pay-fee.yaml
kubectl apply -f pay-fee.yaml
kubectl -n lab71 rollout status deploy/pay-fee
kubectl -n lab71 logs deploy/pay-fee                    # fee_pct=1.8 fee_max_paise=50000
kubectl -n lab71 exec client -- curl -s "http://pay-fee/quote?amount=5000000"   # "fee": 50000
./verify.sh
```

Ya seedha:

```bash
./solution/steps.sh
```

Kyun chalta hai: naya Pod start hote hi `fee-config-v2` ki keys env vars ban jaati hain. `optional` hatne ke baad, ConfigMap na mile toh Pod `CreateContainerConfigError` mein atakta hai: galti turant dikhti hai, aur purana Pod tab tak traffic sambhalta hai.

Doosra sahi raasta (verify ✅): `optional: false` likhna (default bhi false hai).

Galat raaste (verify ❌):
- Purane naam se ConfigMap banao: `kubectl create cm fee-config --from-literal=FEE_PCT=1.8` + restart. Chhoti payment theek dikhti hai, par `FEE_MAX_PAISE` chhoot gaya: ₹50,000 par 90000 paise. Aur config ab do jagah.
- `kubectl set env deploy/pay-fee FEE_PCT=1.8 FEE_MAX_PAISE=50000`: abhi chalega, par file purani, aur ConfigMap ki values chhup jaati hain.
- Naam mein typo (`fee-cfg-v2`) bina optional: naya Pod `CreateContainerConfigError`, rollout atka (purana Pod chalta rehta hai). Yahi "shor" optional ke saath nahi hota.
- Sirf ConfigMap badla, Pod restart nahi: env sirf start par aate hain.

Asli prod mein: zaroori config par `optional: true` mat lagao. App ko bhi startup par zaroori settings check karne do, aur deploy ke baad ek asli quote test chalao.

</details>

## Cleanup

```bash
kubectl delete ns lab71
```
