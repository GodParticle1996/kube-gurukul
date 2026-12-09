# Lab 48 · Chowkidaar ne khud ko roka

Security team ka webhook `lab48-policy-guard` har naye Pod ko pehle `policy-guard` se jaanchwata hai. Jaanch un namespaces mein hoti hai jin par label `chaipay.io/policy=enforced` hai. Label `lab48` (payments) aur `lab48-guard` (guard ka apna namespace), dono par laga hai. Setup ne platform team ki upgrade script chalayi: guard ke saare Pods band, phir naya Pod maanga. Naya guard Pod tab se nahi bana, aur `pay-api` v2 ka rollout bhi atka hai.

**Raasta**  
naya Pod → API server → webhook → `policy-guard` (band) → `failurePolicy: Fail` → ❌ Pod mana. Naya guard Pod bhi isi jaanch se guzarta hai.

**Zaroori:** `openssl` (setup guard ka TLS certificate banata hai). Webhook poore cluster ka object hai, isliye lab ke baad `./cleanup.sh` zaroor chalao.

## Lab shuru karo

```bash
cd real-labs/48-webhook-deadlock
./setup.sh
```

## Dikkat dhoondho

```bash
kubectl -n lab48 rollout status deploy/pay-api --timeout=10s
kubectl -n lab48 describe rs -l app=pay-api
kubectl -n lab48-guard get pods
kubectl -n lab48-guard describe rs -l app=policy-guard
kubectl describe validatingwebhookconfiguration lab48-policy-guard
kubectl get ns lab48 lab48-guard --show-labels
./verify.sh
```

**Dikhna chahiye**  
`lab48-guard` mein `No resources found`. Guard ke ReplicaSet ke Events mein: `Error creating: Internal error occurred: failed calling webhook "policy-guard.chaipay.io": failed to call webhook: Post "https://policy-guard.lab48-guard.svc:443/validate?timeout=5s": ... connect: connection refused`. `pay-api` ke naye ReplicaSet mein wahi message.

**Hint**  
Guard ka naya Pod bhi webhook se poochh kar banta hai, aur guard band hai. Guard ke apne namespace ko webhook ke `namespaceSelector` se bahar rakho. `kubernetes.io/metadata.name` label Kubernetes har namespace par khud lagata hai. `failurePolicy: Fail` hi rehne do.

<details><summary>Solution aur check</summary>

Selector mein `matchExpressions` jodo: `kubernetes.io/metadata.name NotIn [lab48-guard]`. Policy `lab48` par lagi rehti hai.

**Fix ke baad bhi Pods nahi aaye?** ReplicaSet bahut der se fail ho raha tha. Aise mein woh har baar zyada der ruk kar dobara try karta hai (backoff). Hamare kind test mein 4 minute ke atkaav ke baad guard ko 92 second lage, aur `pay-api` ko 7 minute. `rollout restart` naya ReplicaSet banata hai, jo turant try karta hai:

```bash
kubectl -n lab48-guard rollout restart deploy/policy-guard
kubectl -n lab48 rollout restart deploy/pay-api
```

`solution/steps.sh` yeh dono chalata hai.

```bash
./solution/steps.sh
./guard-upgrade.sh
./verify.sh
```

`./guard-upgrade.sh` platform team ka upgrade dobara chalata hai. Fix ke baad guard khud wapas aata hai.

Ye bhi chalte hain: `lab48-guard` se `chaipay.io/policy` label hatana, ya `objectSelector` se guard ke Pods (`app=policy-guard`) ko bahar rakhna. Label hatana kamzor hai: security team use dobara laga sakti hai. `matchConditions` (CEL) se bhi guard bahar ho sakta hai, par yeh verify sirf selectors padhta hai.

**Dhyaan:** `lab48-guard` mein ab policy nahi lagti. Wahan sirf guard chalao, aur RBAC se lock karo, taaki koi aur wahan Pod na bana sake.

Galat raaste (verify ❌): `failurePolicy: Ignore` (guard band hote hi policy chupchaap band), webhook delete karna, `lab48` se label hatana (policy payments se hat jaati hai), guard ko scale ya restart karna (naya Pod phir wahi jaanch). Verify yeh bhi dekhta hai ki selector `kube-system` ko na pakde.

</details>

## Cleanup

```bash
./cleanup.sh
```
