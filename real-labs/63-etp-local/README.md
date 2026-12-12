# Lab 63 · Bank ki aadhi payments gayab

Subah 6 baje NovaBank ka call: "aapka gateway har doosri payment par 2 second mein timeout de raha hai." Kal raat ek worker ka maintenance hua tha. pay-gw ke dono Pods Ready hain, Service bhi theek dikhti hai. Phir aadhi payments kahan ja rahi hain?

**Raasta**  
Bank ka load balancer dono workers ke NodePort (30480) par baari-baari bhejta hai, aur health check nahi karta. Service `externalTrafficPolicy: Local` hai: node sirf **apne** Pods ko bhejta hai, taaki bank ka asli IP bache (fraud check ke liye). Maintenance ke waqt ek worker cordon tha (cordon = us node par naye Pods nahi aate; chalte Pods nahi hilte). Usi waqt pay-gw deploy hua, toh dono Pods doosre worker par bane, aur wahi reh gaye. Jis worker par Pod nahi, woh bank ki request gira deta hai → timeout.

## Setup

Is lab ko kind cluster mein 1 control-plane aur **theek 2 workers** chahiye (repo ka kind config yahi banata hai). Setup ek worker ko kuch der cordon karta hai, aur phir uncordon kar deta hai.

## Lab shuru karo

```bash
cd real-labs/63-etp-local
./setup.sh
```

Setup ~1 minute leta hai.

## Dikkat dhoondho

```bash
kubectl -n lab63 logs bank-lb --tail=6
kubectl -n lab63 get pods -o wide
kubectl get nodes -o wide
kubectl -n lab63 describe svc pay-gw
kubectl -n lab63 logs deploy/pay-gw --tail=3
cat pay-gw.yaml
./verify.sh
```

**Dikhna chahiye** (kind par aisa aaya)  
bank-lb: ek worker ke IP par `-> 200`, doosre par `-> TIMEOUT 2.00Xs (curl exit 28)`. `get pods -o wide`: dono pay-gw ek hi worker par. `describe svc`: `External Traffic Policy: Local`. pay-gw ke logs: `client=<control-plane ka IP> (ok)`.

**Hint**  
Local mein har worker ko apna Pod chahiye. Kaunsa rule kehta hai "ek node par ek hi pay-gw"? Aur dhyaan: wahi rule rollout ke beech naye Pod ko purane Pods se bhi door rakhega. `matchLabelKeys` kis kaam aata hai?

<details><summary>Solution aur check</summary>

`pay-gw.yaml` mein `spec.template.spec` ke andar, `containers` se upar:

```yaml
      affinity:
        podAntiAffinity:
          requiredDuringSchedulingIgnoredDuringExecution:
          - labelSelector:
              matchLabels:
                app: pay-gw
            matchLabelKeys:
            - pod-template-hash
            topologyKey: kubernetes.io/hostname
```

```bash
kubectl apply -f pay-gw.yaml
kubectl -n lab63 rollout status deploy/pay-gw
kubectl -n lab63 get pods -o wide
kubectl -n lab63 logs bank-lb --tail=4
./verify.sh
```

Ya seedha:

```bash
./solution/steps.sh
```

Kyun chalta hai: required anti-affinity = ek node par ek hi pay-gw. `matchLabelKeys: [pod-template-hash]` = rule sirf usi version ke Pods ko ginta hai. Iske bina rollout mein naya Pod purane Pods se bhi door bhaagta, aur atak jaata (kind par yahi hua). `verify.sh` ka drill `rollout restart` karke dekhta hai ki Pods phir bhi dono workers par rehte hain.

Doosra sahi raasta: `topologySpreadConstraints` (`maxSkew: 1`, `whenUnsatisfiable: DoNotSchedule`, wahi `matchLabelKeys`). Ya bina matchLabelKeys ke anti-affinity + `maxSurge: 0, maxUnavailable: 1`: chalta hai, par har rollout mein ek worker par kuch second timeout (kind par 1 timeout dekha).

Galat raaste (verify ❌):
- `externalTrafficPolicy: Cluster`: timeout band, par pay-gw ke logs mein `FRAUD-CHECK FAIL: anjaan IP`. Bank ka IP kho gaya.
- Ek Pod delete, ya `rollout restart` (bina rule): is baar Pods baat sakte hain, par agla maintenance phir wahi karega.
- `preferred` anti-affinity: sirf koshish. Kind par rollout ke beech dono Pods ek hi worker par aa gaye.
- `required` anti-affinity bina `matchLabelKeys`: naya Pod `Pending` (`didn't match pod anti-affinity rules`), rollout atak gaya. Atke rollout par matchLabelKeys jodne se bhi nahi khula, kyunki purana Pod (purane rule ke saath) baitha tha. Nikalne ka raasta: `kubectl -n lab63 rollout undo deploy/pay-gw`, phir sahi rule.

</details>

## Cleanup

```bash
./cleanup.sh               # workers uncordon + kubectl delete ns lab63
```

Dono workers uncordon karta hai (agar koi atka ho), phir namespace hatata hai.
