# Lab 52 · Taala laga, darwaza band

Security team ne namespace par Pod Security ka label lagaya: `enforce=restricted`. Label lagate waqt ek Warning aayi, par chalte Pods chalte rahe. Phir node patching hua: drain ne `pay-api` ke Pods nikaale. Naye Pods bane hi nahi. Setup yahi karta hai: drain ki jagah Pods ko delete karta hai (nodes ko nahi chhedta).

**Raasta**  
`enforce=restricted` label → chalte Pods ko kuch nahi → drain → ReplicaSet naya Pod maangta hai → ❌ `forbidden: violates PodSecurity "restricted:latest"` → `pay-api` 0/2

## Lab shuru karo

```bash
cd real-labs/52-psa-restricted
./setup.sh
```

## Dikkat dhoondho

```bash
kubectl -n lab52 get deploy,pods
kubectl -n lab52 describe rs
kubectl -n lab52 get events
kubectl get ns lab52 --show-labels
./verify.sh
```

**Dikhna chahiye**  
`pay-api` `0/2`, koi Pod nahi. ReplicaSet ke Events: `FailedCreate ... is forbidden: violates PodSecurity "restricted:latest": allowPrivilegeEscalation != false (...), unrestricted capabilities (...), runAsNonRoot != true (...), seccompProfile (...)`. Namespace ke labels: `pod-security.kubernetes.io/enforce=restricted`, `pod-security.kubernetes.io/warn=restricted`.

**Hint**  
Pods hain hi nahi, toh ReplicaSet ko describe karo. Error ki list batati hai ki kaunse 4 fields chahiye. Label security team ka hai: use mat chhedo. `pay-api.yaml` mein `securityContext` likho.

<details><summary>Solution aur check</summary>

Pod level par: `runAsNonRoot: true`, `runAsUser: 10001`, `seccompProfile: {type: RuntimeDefault}`. Container level par: `allowPrivilegeEscalation: false`, `capabilities: {drop: ["ALL"]}`.

`runAsUser` zaroori hai: `python:3.12-alpine` image root se chalti hai. Sirf `runAsNonRoot: true` likho toh API Pod bana deti hai, par kubelet container shuru nahi karta: `CreateContainerConfigError`, message `container has runAsNonRoot and image will run as root`.

```bash
./solution/steps.sh
./verify.sh
```

File se bhi kar sakte ho: `pay-api.yaml` mein upar wale fields likho, phir `kubectl apply -f pay-api.yaml`. Saare 5 fields container level par likhna bhi chalta hai.

Galat raaste (verify ❌): namespace ka label `privileged` karna ya hatana (Pods ban jaate hain, par security team ka rule toot gaya), `rollout restart` (naya ReplicaSet bhi wahi error), sirf `runAsNonRoot` (CreateContainerConfigError). `allowPrivilegeEscalation` Pod level par likho toh API bolti hai `strict decoding error: unknown field "spec.template.spec.securityContext.allowPrivilegeEscalation"`: yeh sirf container level ka field hai.

</details>

## Cleanup

```bash
kubectl delete ns lab52
```
