# 🧪 KubeGurukul — Real Cluster Labs

**Simulator mein seekha, ab asli cluster par karo.** Har lab ek *toota hua* production scenario hai:
tum diagnose karte ho, fix karte ho, aur `./verify.sh` batata hai ki sach mein theek hua — ❌ par **hint** milta hai, jawab nahi.

> ✅ **Saare 71 labs** ek asli 3-node **kind** cluster par chala ke test kiye gaye hain — broken state, beech ke fixes,
> solution, aur `verify.sh` (fix se pehle ❌, baad mein ✅). Labs 20–23 (🚨 Prod Incidents) ka test: **2026-12-03**, labs 24–31: **2026-12-04**, labs 32–35: **2026-12-05**, labs 36–39: **2026-12-06**, labs 40–47: **2026-12-07 aur 08**, labs 48–51: **2026-12-08 aur 09**, labs 52–55: **2026-12-09**, labs 56–59 aur 60–63: **2026-12-09**, labs 64–67 aur 68–71: **2026-12-12** (har doosra sahi fix aur lubhaane wale galat fix bhi). Labs 01–19 ka aakhri poora test: **2026-11-24** — kind v0.33.0,
> Kubernetes v1.37.0, kubectl v1.37.2, Helm v4.3.2, Docker 29.1.3. (Lab 01–15 pehle Kubernetes v1.32 par bhi chale the.)


## ⚡ Setup (ek baar, ~3 min)

Chahiye: **Docker**, **kind**, **kubectl** (Lab 15 ke liye **helm** bhi). WSL2 + Docker Desktop bilkul chalega.

```bash
cd real-labs
./setup.sh                 # kind cluster "gurukul" (1 control-plane + 2 workers) + metrics-server
kubectl get nodes          # 3 nodes Ready
```

<details><summary>minikube use karte ho?</summary>

```bash
minikube start --nodes 3
minikube addons enable metrics-server
# kind-config.yaml wale labels khud lagao (Lab 05 inhe use karta hai):
kubectl label node minikube-m02 gurukul/zone=zone-a
kubectl label node minikube-m03 gurukul/zone=zone-b disktype=ssd
```
</details>

## 🔁 Har lab ka ek hi pattern

```
1. README.md padho   →  🎯 ek line · 🗺️ mental map · 🎬 scenario
2. kubectl apply -f setup.yaml   (kuch labs: ./setup.sh)
3. Steps follow karo — har step mein "👀 Dikhna chahiye" likha hai (andaaza nahi lagana)
4. Fix karo  →  ./verify.sh   (❌ = hint, dobara try)
5. Phas gaye? solution/ dekho · 🧭 Decision recap padho · 🧹 Cleanup
```

> 🧠 **ADHD-friendly tip:** ek baar mein ek lab. Har lab ~10-25 min. Beech mein chhodna pade toh koi baat nahi —
> cluster wahi rehta hai, `./verify.sh` batayega kahan the.

## 🗺️ Labs — kaunsa concept, kaunsa decision

| # | Lab | Concept | 🧭 Decision jo seekhoge |
|---|---|---|---|
| 01 | [CrashLoopBackOff + OOMKilled](01-crashloop-oom/) | Exit codes, `logs --previous`, memory limits | Crash dekha → pehla command kaunsa? Limit = peak ya average? |
| 02 | [ImagePullBackOff](02-imagepull/) | Registry errors, pull secrets | Error message se 5 wajahon mein se ek chuno |
| 03 | [Probes](03-probes/) | readiness vs liveness vs startup | Kaunsa probe fail hone par kya hota hai? |
| 04 | [Service + DNS](04-service-dns/) | selector, targetPort, cross-namespace DNS | Error se pakdo kaunsa hop toota |
| 05 | [Pending pods](05-scheduling/) | nodeSelector, taints/tolerations, requests | Pod ko kheenchna (affinity) ya node se bhagana (taint)? |
| 06 | [Pods gayab](06-quota-qos/) | ResourceQuota, LimitRange, QoS | Budget badhao ya right-size? Rollout + quota deadlock |
| 07 | [Config reload](07-config-reload/) | env vs volume vs subPath | Config badla — restart chahiye ya nahi? |
| 08 | [RBAC](08-rbac/) | ServiceAccount, Role vs ClusterRole | Kaunsa Role + Binding combo, least privilege |
| 09 | [NetworkPolicy](09-networkpolicy/) | default deny, allow rules, DNS egress | Zero-trust kaise banayein (aur CNI enforce karta hai?) |
| 10 | [HPA](10-hpa/) | metrics-server, utilization = usage ÷ request | HPA vs VPA vs KEDA vs node autoscaler |
| 11 | [Rollout + PDB + drain](11-rollout-pdb/) | maxUnavailable/maxSurge, PDB, rollback | minAvailable ya maxUnavailable? Safe rollout settings |
| 12 | [StatefulSet](12-statefulset/) | headless Service, PVC per pod | Deployment ya StatefulSet? |
| 13 | [Jobs & CronJobs](13-jobs-cronjobs/) | backoffLimit, concurrencyPolicy | Forbid / Replace / Allow — kab kaunsa? |
| 14 | [Stuck Terminating](14-finalizers/) | finalizers, namespace conditions | Finalizer kab hatana theek — kab bilkul nahi |
| 15 | [Helm hands-on](15-helm/) | template bugs, values precedence, `--rollback-on-failure`, config-leak jaal | Config `-f` file mein ya `--set` mein? |
| 16 | [kubectl debug](16-kubectl-debug/) | Ephemeral (debug) container, `--target`, pod ke andar se jaanch | `exec`, `debug`, ya naya pod — kab kaunsa? |
| 17 | [CPU throttling](17-cpu-throttling/) | `cpu.max`, `cpu.stat`, usage = limit ka matlab | CPU limit lagana, badhana, ya hatana? |
| 18 | [Admission policy](18-admission-policy/) | ValidatingAdmissionPolicy + Binding, Warn → Deny | Naya niyam seedha Deny, ya pehle Warn? |
| 19 | [Quarantine](19-quarantine/) | Label se alag karna, deny-all NetworkPolicy, saboot pehle | Hack hua pod: delete ya quarantine? |
| 24 | [Disk khaali, shared memory bhari](24-shm-full/) | Memory volume aur PVC | Report ka mount kaunsa hai? |
| 25 | [Node agent ko DNS kyun bhoola?](25-hostnet-dns/) | Host network aur DNS | Kaunsa resolver agent ka naam dhoondta hai? |
| 26 | [Doosre worker se payment band](26-svc-local/) | Service aur local endpoints | Caller ke worker par endpoint hai? |
| 27 | [Login redirect ne probe ko behkaya](27-probe-redirect/) | Redirect aur readiness | Ready canary 503 kyun de rahi hai? |
| 28 | [Dono agents bina alert gayab](28-daemon-label/) | Heartbeat coverage | Dono workers se notify ki heartbeat aa rahi hai? |
| 29 | [Node mila, phir bhi disk Pending](29-pvc-nodename/) | PVC aur Pod placement | Worker milne ke baad bhi ledger ki file kyun nahi khul rahi? |
| 30 | [Naya Pod kis port par aaye?](30-hostport-surge/) | HostPort aur rollout capacity | Notify v2 ka Pod chalne ke liye kis cheez ka intezaar kar raha hai? |
| 31 | [Canary badli, ledger aadha purana](31-sts-partition/) | Ordinal aur revision | Ready Pods ke apne URLs kaunsa format dete hain? |
| 32 | [Chhota app, bahut badi request](32-init-request/) | Init container aur scheduling | Notify kis request ki wajah se Pending hai? |
| 33 | [Variable jo bhara hi nahi](33-env-order/) | Env list ka order | Notify Pod ne ledger ka kaunsa URL padha? |
| 34 | [Fee badli, bill purana](34-config-watch/) | ConfigMap aur file watch | File badli, par pay-api ka jawab kyun purana hai? |
| 35 | [Rollout mein aadhi statement](35-nginx-stop/) | NGINX shutdown aur chalti request | HTTP 200 ke baad kitne bytes mile? |
| 36 | [Drain atka, worker patch nahi hua](36-pdb-drain/) | PodDisruptionBudget aur drain | Drain ledger ka Pod kyun nahi nikaal pa raha? |
| 37 | [Policy lagi, receipts gayab](37-netpol-dns/) | Egress NetworkPolicy aur DNS | Dikkat naam (DNS) mein hai ya raaste mein? |
| 38 | [Sale ka din, HPA so raha hai](38-hpa-unknown/) | HPA aur CPU request | TARGETS mein unknown kyun hai? |
| 39 | [Permission mili, par galat reporter ko](39-rbac-subject/) | RBAC subject aur ServiceAccount | Role kis ServiceAccount ko mila hai? |
| 40 | [Quota bhara, rollout atka](40-quota-surge/) | ResourceQuota aur maxSurge | Quota mein extra Pod ki jagah hai ya nahi? |
| 41 | [Shell ne SIGTERM nigal liya](41-pid1-sigterm/) | PID 1, SIGTERM aur exec | Container mein signal kise milta hai? |
| 42 | [Teesra Pod kahin fit nahi](42-spread-taint/) | Topology spread aur taints | Spread ki ginti mein kaunse nodes aate hain? |
| 43 | [Namespace hatta hi nahi](43-ns-finalizer/) | Finalizer aur controller | Finalizer ka kaam kaun karta hai? |
| 44 | [Ek volume, do Pods](44-rwop-rollout/) | ReadWriteOncePod aur Recreate | Naya Pod pehle aaye ya purana pehle jaaye? |
| 45 | [DB chhinka, API mari](45-liveness-db/) | Liveness vs readiness | Yeh check restart karwaye ya sirf traffic roke? |
| 46 | [Disk node se bandhi](46-local-pv/) | Local volume aur node affinity | Data node ke saath bandha hai, toh Pod kahan jaayega? |
| 47 | [Rules badi, CI ruka](47-big-configmap/) | Client-side vs server-side apply | Apply ki chhupi copy kahan rehti hai? |
| 48 | [Chowkidaar ne khud ko roka](48-webhook-deadlock/) | Admission webhook ka selector | Webhook ka apna Pod kaun jaanchega? (`openssl` chahiye; baad mein `./cleanup.sh` zaroor) |
| 49 | [Job fail, logs gayab](49-job-lost-logs/) | Job restartPolicy aur backoffLimit | Fail Pod (logs ke saath) bachta hai ya delete hota hai? |
| 50 | [Bina likhi limit](50-limitrange-oom/) | LimitRange ki chhupi default | Limit file mein nahi, toh aayi kahan se? |
| 51 | [Quorum ka gol ghera](51-peer-dns/) | Headless Service aur publishNotReadyAddresses | Not Ready Pod ka naam DNS mein hota hai? |
| 52 | [Taala laga, darwaza band](52-psa-restricted/) | Pod Security `restricted` | Namespace ka label hatao ya Pod ko kaayde mein lao? |
| 53 | [Ek batch, do baar paisa](53-cron-overlap/) | CronJob `concurrencyPolicy` | Purana Job chal raha ho toh naya chale? |
| 54 | [Disk khaali, phir bhi Evicted](54-ephemeral-evict/) | `ephemeral-storage` limit | Had badhao ya logs ka raasta badlo? |
| 55 | [Naam badla, raasta toota](55-port-rename/) | Service ka named `targetPort` | Service badlo, Pod badlo, ya rollback? |
| 56 | [Read-only disk, nginx band](56-readonly-root/) | `readOnlyRootFilesystem` + emptyDir | Hardening hatao, ya sirf zaroori folders likhne do? |
| 57 | [Galat input, paanch baar](57-pod-failure-policy/) | Job `podFailurePolicy` (FailJob, Ignore) | Kaunsi galti par retry, kaunsi par turant ruko? |
| 58 | [Deploy aaya, Pods gire](58-hpa-replicas/) | HPA aur file ka `replicas` (last-applied) | `replicas` file mein rakho, ya HPA ko do? |
| 59 | [Pods badhaye, load nahi bata](59-keepalive-skew/) | Keep-alive connections aur Service | Aur Pods, restart, ya connection ki had? |
| 60 | [Audit paas, signer fail](60-secret-fsgroup/) | Secret file permissions + `fsGroup` | Root wapas, 0444, ya fsGroup? |
| 61 | [Ek bank ki galti, 9 banks ruke](61-indexed-job/) | Indexed Job `backoffLimitPerIndex` + `FailIndex` | backoffLimit badhao, ya har shard ka apna budget? (baad mein `./cleanup.sh`) |
| 62 | [Sale ke beech CPU kam](62-inplace-resize/) | CPU throttling + in-place resize | File badal ke restart, ya chalte Pod ka resize? |
| 63 | [Bank ki aadhi payments gayab](63-etp-local/) | `externalTrafficPolicy: Local` + anti-affinity | Cluster karo, ya Pods ko har node par baanto? (2 workers chahiye; baad mein `./cleanup.sh`) |
| 64 | [Undo ho gaya, phir bhi ledger-2 gira](64-sts-forced-rollback/) | StatefulSet forced rollback | Undo phir se, ya pehle file theek karke atka Pod delete? |
| 65 | [Ek dash ne darwaaza khol diya](65-netpol-and-or/) | NetworkPolicy ka AND vs OR (YAML `-`) | Policy hatao, ya do selectors ek hi item mein? |
| 66 | [Purana version hatao, CI laal](66-crd-stored-versions/) | CRD `storedVersions` + StorageVersionMigration | storedVersions patch karo, ya pehle data migrate? (baad mein `./cleanup.sh`) |
| 67 | [WARN kahan gaya?](67-logs-rotated/) | Kubelet log rotation + node ki purani log files | `kubectl logs` par bharosa, ya node ki `.gz` files? |
| 68 | [Backup se ledger gayab](68-vct-immutable/) | StatefulSet `volumeClaimTemplates` immutable | StatefulSet delete, ya `--cascade=orphan` + PVC label? |
| 69 | [Har teesri call gayab](69-svc-imposter/) | Service selector: galat label wala Pod Endpoints mein | Service selector badlo, Pod relabel, ya backfill ko apna label? |
| 70 | [Refund ka raasta kabhi bana hi nahi](70-ingress-api/) | Hati hui API (`extensions/v1beta1`) + Ingress v1 fields | Sirf apiVersion badlo, live edit, ya file poori v1 mein? |
| 71 | [Naya fee plan chupchaap gayab](71-optional-configmap/) | `envFrom` optional ConfigMap gayab, koi error nahi | Purane naam se ConfigMap, `set env`, ya sahi naam + optional hatao? |

**Suggested order:** 01 → 02 → 03 → 04 → 05 (troubleshooting ki neev) · phir jo production mein chahiye.
Lab 16–19 app ke **🛠️ Day-2 Ops** aur **🛡️ Security** tracks ke saath chalte hain — pehle woh level khelo, phir lab.
App ke **🧭 Decision Dojo** mein inhi decisions ke interactive decision-trees hain.

## 🧹 Sab saaf karna

```bash
./cleanup-all.sh                      # saare lab namespaces + taint + RBAC + uncordon + lab18 ki policies
kind delete cluster --name gurukul    # poora cluster hatana ho toh
```

## 🧰 Structure (naya lab jodna ho toh)

```
NN-naam/
  README.md      🎯 ek line · 🗺️ mental map · 🎬 scenario · 🛠️ steps (👀 dikhna chahiye) · ✅ verify · 🧭 decision recap · 🧹 cleanup
  setup.yaml     toota hua scenario (galti JAAN-BOOJH kar)
  verify.sh      source ../lib/verify.sh → check "kya" "hint" <command> … → summary
  solution/      sahi YAML / commands
```

`lib/verify.sh` ke helpers: `check`, `jp` (jsonpath), `eq`, `contains`, `ge`, `to_mib`, `newest_pod`, `need_cluster`, `need_ns`, `summary`.
