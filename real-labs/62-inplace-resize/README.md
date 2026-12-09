# Lab 62 · Sale ke beech CPU kam

Diwali sale chal rahi hai. checkout ka p50 10ms se 150ms+ ho gaya. Shak `rate-cache` par hai: FX rates ka cache, sirf ek Pod. Teammate bolta hai "limit badha ke apply kar do". Par `rate-cache` ka naya Pod banne mein (lab mein 60 second, prod mein ~20 minute) checkout band rahega.

**Raasta**  
`rate-cache` ki CPU limit 200m hai. Sale ke load mein use isse zyada CPU chahiye. Linux use har 100ms mein sirf 20ms CPU deta hai, baaki time rok deta hai (**throttling**). Isliye har rate call slow, aur checkout slow.

## Lab shuru karo

```bash
cd real-labs/62-inplace-resize
./setup.sh
```

Setup ~2 minute leta hai: rate-cache ka cache banna (60 second), phir sale ka load.

## Dikkat dhoondho

```bash
kubectl -n lab62 logs deploy/checkout --tail=3
kubectl -n lab62 top pods
kubectl -n lab62 describe pod -l app=rate-cache | grep -A6 Limits
kubectl -n lab62 exec deploy/rate-cache -- cat /sys/fs/cgroup/cpu.max
kubectl -n lab62 exec deploy/rate-cache -- cat /sys/fs/cgroup/cpu.stat
cat rate-cache.yaml
./verify.sh
```

**Dikhna chahiye** (kind par aisa aaya)  
checkout: `p50` 150–350ms (kind par alag runs mein `p50=149ms` aur `p50=343ms`). `top`: rate-cache ~200m, yaani limit par (top ke numbers kuch second peeche chalte hain). `cpu.max`: `20000 100000` (100ms mein 20ms). `cpu.stat`: `nr_throttled` lagbhag `nr_periods` jitna, yaani 10 mein 9 baar roka gaya.

**Hint**  
File badal kar `apply` karoge toh naya Pod banega (strategy `Recreate`: purana pehle band). Kya chalte Pod ka CPU badla ja sakta hai? `kubectl patch pod` ke saath ek `--subresource` hota hai.

<details><summary>Solution aur check</summary>

```bash
P=$(kubectl -n lab62 get pods -l app=rate-cache -o jsonpath='{.items[0].metadata.name}')
kubectl -n lab62 patch pod $P --subresource resize \
  -p '{"spec":{"containers":[{"name":"cache","resources":{"requests":{"cpu":"500m"},"limits":{"cpu":"1"}}}]}}'
kubectl -n lab62 get pods                 # RESTARTS 0, AGE wahi
kubectl -n lab62 logs deploy/checkout --tail=2
./verify.sh
```

Ya seedha:

```bash
./solution/steps.sh
```

Kyun chalta hai: **in-place resize** (Kubernetes 1.33+) chalte container ka CPU badal deta hai, restart ke bina. Kind par resize ke baad Pod wahi, `restartCount 0`, aur checkout `p50` 10–17ms. `top` mein rate-cache ab ~314m leta hai.

Baad mein: Deployment ki file mein limit abhi bhi 200m hai. Agla rollout ise wapas laayega. `rate-cache.yaml` bhi theek karo, aur shaanti ke time (maintenance window) apply karo.

Galat raaste (verify ❌):
- `kubectl set resources deploy/...` ya file badal kar `apply`: naya Pod. Recreate: purana pehle band, checkout ke logs mein `0 rate calls (errors=...)`, phir 60 second warm-up.
- `kubectl patch pod` bina `--subresource resize`: `Forbidden: pod updates may not change fields other than ...`. Kuch nahi badla.
- requests = limits (CPU aur memory dono): `Pod QOS Class may not change as a result of resizing`.
- Limit thodi si badhana (jaise 300m): abhi bhi throttling.

</details>

## Cleanup

```bash
kubectl delete ns lab62
```
