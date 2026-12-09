# Lab 50 · Bina likhi limit

`risk-scorer` har payment ka fraud score deta hai. CI ne v8 bheja: file mein sirf `MODEL_VERSION` badla. Naya Pod baar-baar gir raha hai, aur rollout atka hai. Purane v7 Pods theek chal rahe hain. Setup ne beech mein platform team ki LimitRange (`platform-defaults`) lagayi, jaise asli cluster mein kal raat hua tha.

**Raasta**  
file mein `resources` nahi → LimitRange ne naye Pod mein memory limit 128Mi daali → model ~220Mi → ❌ OOMKilled (137), baar-baar

## Lab shuru karo

```bash
cd real-labs/50-limitrange-oom
./setup.sh
```

## Dikkat dhoondho

```bash
kubectl -n lab50 get pods
kubectl -n lab50 describe pod <naya CrashLoopBackOff wala Pod>
kubectl -n lab50 describe limitrange platform-defaults
kubectl -n lab50 top pod
./verify.sh
```

**Dikhna chahiye**  
Naya Pod `0/1 CrashLoopBackOff`. Describe mein `Last State: Terminated`, `Reason: OOMKilled`, `Exit Code: 137`, `Limits: memory: 128Mi`, aur Annotation `kubernetes.io/limit-ranger: LimitRanger plugin set: cpu, memory request for container scorer; cpu, memory limit for container scorer`. `kubectl top pod`: purane Pods ~212–220Mi.

**Hint**  
File mein limit nahi likhi, phir bhi Pod mein 128Mi hai. Annotation batati hai ki LimitRange ne daali. Purane Pod ki memory naapo, phir Deployment mein apni request aur limit likho. LimitRange platform team ki hai: use mat hatao.

<details><summary>Solution aur check</summary>

Request asli use ke paas (256Mi), limit thodi upar (384Mi). Ab LimitRange memory nahi bharti. CPU file mein nahi likha, isliye CPU ki request/limit abhi bhi LimitRange se aati hai (100m/500m). CPU bhi likhna achha hai.

Verify limit kam se kam 256Mi maangta hai: model ~220Mi leta hai, aur thodi jagah chahiye.

```bash
./solution/steps.sh
./verify.sh
```

Sirf limit likhna bhi chalta hai (jaise `limits.memory: 512Mi`): request apne aap limit jitni ho jaati hai.

Galat raaste (verify ❌): LimitRange delete karna (rollout chalta hai, par baaki teams ki defaults bhi jaati hain), limit 200Mi (phir OOMKilled), `rollout undo` (v7 wapas, par v7 ke naye Pod ko bhi 128Mi milti hai aur woh bhi OOMKilled hota hai). Request limit se badi rakho (jaise sirf `requests.memory: 256Mi`) toh ReplicaSet Pod hi nahi bana paata: `must be less than or equal to memory limit of 128Mi`.

</details>

## Cleanup

```bash
kubectl delete ns lab50
```
