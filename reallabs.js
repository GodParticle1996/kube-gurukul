/* =====================================================================
   KubeGurukul — 🧪 Real Cluster Labs (app ke andar ka catalogue)
   Asli labs `real-labs/` folder mein hain (kind/minikube par chalte hain,
   har ek ka verify.sh). Yeh screen unhe dhoondhne, shuru karne aur
   "✅ ho gaya" mark karne ke liye hai — ADHD-friendly: ek lab, ek screen,
   copy-paste commands, koi lamba padhna nahi.
   ===================================================================== */

/* start/cleanup na diya ho toh: `kubectl apply -f setup.yaml` / `kubectl delete ns lab<num>`.
   validate.js check karta hai ki yeh commands lab ke README mein bhi waise hi hain. */
KG.realLabs = [
  { id: '01-crashloop-oom', num: '01', icon: '💥', title: 'CrashLoopBackOff + OOMKilled', mins: 15,
    concept: 'Exit code + Reason padhna (1 vs 137), <code>logs --previous</code>, memory limit = peak',
    decision: 'Crash dekha → pehla command kaunsa?', levels: ['kk-crashloop', 'scheduler'], trees: ['troubleshoot', 'resources'] },
  { id: '02-imagepull', num: '02', icon: '📦', title: 'ImagePullBackOff', mins: 10,
    concept: 'Registry ka error message → 5 wajahein (not found, unauthorized, timeout, platform, rate limit)',
    decision: 'Imperative fix vs git fix (GitOps)', levels: ['kk-imagepull'], trees: ['troubleshoot'] },
  { id: '03-probes', num: '03', icon: '🩺', title: 'Probes: readiness · liveness · startup', mins: 20,
    concept: 'Readiness = traffic gate, liveness = restart, startup = boot ki suraksha',
    decision: 'Kaunsa probe kab lagaun?', levels: ['probes'], trees: ['probes'] },
  { id: '04-service-dns', num: '04', icon: '🛣️', title: 'Service + DNS (hop-by-hop)', mins: 15,
    concept: 'DNS naam → selector → endpoints → targetPort; cross-namespace naam',
    decision: 'Error message se toota hop pakdo', levels: ['service', 'kk-netdeep'], trees: ['expose', 'troubleshoot'],
    cleanup: 'kubectl delete ns lab04 lab04-frontend' },
  { id: '05-scheduling', num: '05', icon: '🧲', title: 'Pending pods: selector · taints · requests', mins: 15,
    concept: 'Chumbak (nodeSelector) vs taala (taint) vs chaabi (toleration); FailedScheduling padhna',
    decision: 'Node ko reserve karna = teeno chahiye', levels: ['affinity', 'kk-pending'], trees: ['placement', 'troubleshoot'],
    start: './setup.sh                 # apply + ssd node par taint',
    cleanup: './cleanup.sh               # taint bhi hatata hai (zaroori!)' },
  { id: '06-quota-qos', num: '06', icon: '🕵️', title: 'Pods gayab: Quota · LimitRange · QoS', mins: 15,
    concept: 'Pod bana hi nahi → ReplicaSet ke events; LimitRange defaults; QoS classes',
    decision: 'Budget badhao ya right-size? Rollout + quota deadlock', levels: ['kk-missing', 'scheduler'], trees: ['resources'] },
  { id: '07-config-reload', num: '07', icon: '🔁', title: 'Config reload: env vs volume vs subPath', mins: 10,
    concept: 'ConfigMap badla — env kabhi nahi, volume ~1 min, subPath kabhi nahi',
    decision: 'Config change par restart chahiye ya nahi?', levels: ['config', 'kk-config'], trees: ['config'] },
  { id: '08-rbac', num: '08', icon: '🔑', title: 'RBAC: ServiceAccount · Role · ClusterRole', mins: 15,
    concept: '<code>auth can-i --as</code>, binding ka subject namespace, cluster-scoped resources',
    decision: 'Kaunsa Role + Binding combo? Least privilege', levels: ['rbac'], trees: ['rbac'],
    cleanup: './cleanup.sh               # ClusterRole/Binding bhi' },
  { id: '09-networkpolicy', num: '09', icon: '🧱', title: 'NetworkPolicy zero-trust', mins: 20,
    concept: 'Default deny + allows, port = container port, egress mein DNS',
    decision: 'Kya rokna hai, kya kholna hai (aur CNI enforce karta hai?)', levels: ['netpol'], trees: ['netsec'],
    start: './check-enforcement.sh     # pehle: kya CNI NetworkPolicy enforce karta hai?\nkubectl apply -f setup.yaml' },
  { id: '10-hpa', num: '10', icon: '📈', title: 'HPA + metrics-server', mins: 15,
    concept: 'Utilization = usage ÷ request; <code>&lt;unknown&gt;</code> ka matlab; live scale-up',
    decision: 'HPA vs VPA vs KEDA vs node autoscaler', levels: ['autoscale'], trees: ['autoscale'],
    start: 'kubectl top nodes          # error? → ../setup.sh metrics (1-2 min ruko)\nkubectl apply -f setup.yaml' },
  { id: '11-rollout-pdb', num: '11', icon: '🚢', title: 'Rollout · rollback · PDB · drain', mins: 20,
    concept: 'minAvailable = replicas → drain atka; maxUnavailable 0 → kharab rollout bhi outage nahi',
    decision: 'Safe rollout + maintenance settings', levels: ['deploy', 'kk-clusterops', 'd2-upgrade'], trees: ['rollout'],
    cleanup: 'kubectl delete ns lab11\nkubectl get nodes          # koi SchedulingDisabled? → kubectl uncordon <node>' },
  { id: '12-statefulset', num: '12', icon: '🗄️', title: 'StatefulSet + headless + PVC', mins: 15,
    concept: 'Stable naam + per-pod DNS + apni disk jo pod se zyada jeeti hai',
    decision: 'Deployment ya StatefulSet?', levels: ['workloads', 'storage'], trees: ['workload', 'storage'] },
  { id: '13-jobs-cronjobs', num: '13', icon: '⏰', title: 'Jobs & CronJobs', mins: 15,
    concept: 'BackoffLimitExceeded, fail Job dobara nahi chalta, CronJob overlap',
    decision: 'Forbid / Replace / Allow — kab kaunsa?', levels: ['workloads'], trees: ['workload'] },
  { id: '14-finalizers', num: '14', icon: '⏳', title: 'Stuck Terminating + finalizers', mins: 10,
    concept: 'Delete do-step hai; namespace conditions; finalizer kab hatana',
    decision: 'Finalizer hatana — kab theek, kab bilkul nahi', levels: ['kk-terminating'], trees: ['troubleshoot'],
    cleanup: `# lab adhoora chhoda? pehle finalizers hatao (NotFound aaye toh theek hai)
kubectl -n lab14 patch configmap orders-cache --type=merge -p '{"metadata":{"finalizers":null}}'
kubectl -n lab14-legacy patch configmap legacy-cache --type=merge -p '{"metadata":{"finalizers":null}}'
kubectl delete ns lab14 lab14-legacy --ignore-not-found` },
  { id: '15-helm', num: '15', icon: '⛵', title: 'Helm hands-on', mins: 25,
    concept: 'Lint pass par bug (galat key), --set reset gotcha, --rollback-on-failure (Helm 3: --atomic), fail hue upgrade ka config leak, helm test',
    decision: 'Config -f file mein ya --set mein?', levels: ['helmvalues', 'helmhooks'], trees: ['packaging'],
    start: 'helm lint chart/gurukul-web\nhelm template demo chart/gurukul-web -f values-prod.yaml | grep -n "replicas:"',
    cleanup: 'helm uninstall demo -n lab15 && kubectl delete ns lab15' },
  // 16–19 (2026-11): Day-2 Ops aur Security tracks ke saath. 2026-11-24 ko asli kind cluster par test hue
  // (kind v0.33.0, Kubernetes v1.37.0, Helm v4.3.2). Naya lab abhi test na hua ho toh entry mein `untested: true` likho —
  // card aur lab page par chetavni apne aap dikhti hai; asli cluster par chala kar hatao.
  { id: '16-kubectl-debug', num: '16', icon: '🩺', title: 'kubectl debug: bina shell wala pod', mins: 15,
    concept: 'Ephemeral (debug) container, <code>--target</code>, pod ke andar se DNS → Service → EndpointSlice ki jaanch',
    decision: 'exec, debug, ya naya pod — kab kaunsa?', levels: ['d2-debug'], trees: ['debugtool', 'troubleshoot'] },
  { id: '17-cpu-throttling', num: '17', icon: '🐢', title: 'CPU throttling: dheema par zinda', mins: 15,
    concept: '<code>cpu.max</code> aur <code>cpu.stat</code> padhna; usage = limit ka matlab; request sach bole',
    decision: 'CPU limit lagana, badhana, ya hatana?', levels: ['d2-rightsize'], trees: ['resources'] },
  { id: '18-admission-policy', num: '18', icon: '🚧', title: 'Admission policy: Warn se Deny tak', mins: 20,
    concept: 'ValidatingAdmissionPolicy + Binding; "Deployment bana, pod nahi" ki wajah ReplicaSet ke Events mein',
    decision: 'Naya niyam seedha Deny, ya pehle Warn?', levels: ['sec-policy'], trees: ['admission'],
    cleanup: './cleanup.sh               # policies cluster-scoped hain — namespace ke saath nahi jaatin' },
  { id: '19-quarantine', num: '19', icon: '🚨', title: 'Quarantine: hack hua pod alag karo', mins: 20,
    concept: 'Label hatao → Service aur ReplicaSet se alag; deny-all NetworkPolicy; saboot pehle',
    decision: 'Hack hua pod: delete ya quarantine?', levels: ['sec-boss', 'sec-runtime'], trees: ['netsec'],
    start: 'kubectl apply -f setup.yaml\n./attack.sh                # ek notify pod ko "hack" karta hai aur alert dikhata hai' },
  { id: '20-loopback', num: '20', icon: '🌐', title: 'Pod ke andar hi chala', mins: 10,
    concept: 'Service se Pod IP tak connection', decision: 'Service port badlein ya app ka listener?', levels: ['inc-loopback'], trees: [] },
  { id: '21-mount-mask', num: '21', icon: '📂', title: 'Banner aaya, checkout gayab', mins: 10,
    concept: 'ConfigMap aur image ki files', decision: 'Kaunsi directory mount ke neeche chhup gayi?', levels: ['inc-mount-mask'], trees: [] },
  { id: '22-secret-lf', num: '22', icon: '🔑', title: 'Token mein ek byte extra', mins: 12,
    concept: 'Secret ke bytes aur HTTP 401', decision: 'Token dikhaye bina aakhri byte kaise jaanchein?', levels: ['inc-secret-lf'], trees: [] },
  { id: '23-job-sidecar', num: '23', icon: '🧾', title: 'Report bani, Job abhi zinda', mins: 15,
    concept: 'Job completion aur native sidecar', decision: 'Report ke baad kaunsa container chalta raha?', levels: ['inc-job-sidecar'], trees: [] },
  { id: '24-shm-full', num: '24', icon: '💾', title: 'Disk khaali, shared memory bhari', mins: 12,
    concept: 'Memory volume aur PVC', decision: 'Report ka mount kaunsa hai?', levels: ['inc-shm-full'], trees: [] },
  { id: '25-hostnet-dns', num: '25', icon: '🔎', title: 'Node agent ko DNS kyun bhoola?', mins: 12,
    concept: 'Host network aur DNS', decision: 'Kaunsa resolver agent ka naam dhoondta hai?', levels: ['inc-hostnet-dns'], trees: [] },
  { id: '26-svc-local', num: '26', icon: '🔀', title: 'Doosre worker se payment band', mins: 12,
    concept: 'Service aur local endpoints', decision: 'Caller ke worker par endpoint hai?', levels: ['inc-svc-local'], trees: [] },
  { id: '27-probe-redirect', num: '27', icon: '🚦', title: 'Login redirect ne probe ko behkaya', mins: 15,
    concept: 'Redirect aur readiness', decision: 'Ready canary 503 kyun de rahi hai?', levels: ['inc-probe-redirect'], trees: [] },
  { id: '28-daemon-label', num: '28', icon: '💓', title: 'Dono agents bina alert gayab', mins: 12,
    concept: 'Heartbeat coverage', decision: 'Dono workers se notify ki heartbeat aa rahi hai?', levels: ['inc-daemon-label'], trees: [] },
  { id: '29-pvc-nodename', num: '29', icon: '💽', title: 'Node mila, phir bhi disk Pending', mins: 12,
    concept: 'PVC aur Pod placement', decision: 'Worker milne ke baad bhi ledger ki file kyun nahi khul rahi?', levels: ['inc-pvc-nodename'], trees: [] },
  { id: '30-hostport-surge', num: '30', icon: '🚧', title: 'Naya Pod kis port par aaye?', mins: 15,
    concept: 'HostPort aur rollout capacity', decision: 'Notify v2 ka Pod chalne ke liye kis cheez ka intezaar kar raha hai?', levels: ['inc-hostport-surge'], trees: [], start: './start.sh' },
  { id: '31-sts-partition', num: '31', icon: '🧾', title: 'Canary badli, ledger aadha purana', mins: 12,
    concept: 'Ordinal aur revision', decision: 'Ready Pods ke apne URLs kaunsa format dete hain?', levels: ['inc-sts-partition'], trees: [], start: './start.sh' },
  { id: '32-init-request', num: '32', icon: '🧮', title: 'Chhota app, bahut badi request', mins: 12,
    concept: 'Init container aur scheduling', decision: 'Notify kis request ki wajah se Pending hai?', levels: ['inc-init-request'], trees: [] },
  { id: '33-env-order', num: '33', icon: '🔗', title: 'Variable jo bhara hi nahi', mins: 12,
    concept: 'Env list ka order', decision: 'Notify Pod ne ledger ka kaunsa URL padha?', levels: ['inc-env-order'], trees: [] },
  { id: '34-config-watch', num: '34', icon: '🪙', title: 'Fee badli, bill purana', mins: 15,
    concept: 'ConfigMap aur file watch', decision: 'File badli, par pay-api ka jawab kyun purana hai?', levels: ['inc-config-watch'], trees: [] },
  { id: '35-nginx-stop', num: '35', icon: '📥', title: 'Rollout mein aadhi statement', mins: 12,
    concept: 'NGINX shutdown aur chalti request', decision: 'HTTP 200 ke baad kitne bytes mile?', levels: ['inc-nginx-stop'], trees: [] },
  { id: '36-pdb-drain', num: '36', icon: '🧯', title: 'Drain atka, worker patch nahi hua', mins: 12,
    concept: 'PodDisruptionBudget aur drain', decision: 'Drain ledger ka Pod kyun nahi nikaal pa raha?', levels: ['inc-pdb-drain'], trees: [] },
  { id: '37-netpol-dns', num: '37', icon: '🧱', title: 'Policy lagi, receipts gayab', mins: 12,
    concept: 'Egress NetworkPolicy aur DNS', decision: 'Dikkat naam (DNS) mein hai ya raaste mein?', levels: ['inc-netpol-dns'], trees: [] },
  { id: '38-hpa-unknown', num: '38', icon: '📈', title: 'Sale ka din, HPA so raha hai', mins: 12,
    concept: 'HPA aur CPU request', decision: 'TARGETS mein unknown kyun hai?', levels: ['inc-hpa-unknown'], trees: [] },
  { id: '39-rbac-subject', num: '39', icon: '🪪', title: 'Permission mili, par galat reporter ko', mins: 10,
    concept: 'RBAC subject aur ServiceAccount', decision: 'Role kis ServiceAccount ko mila hai?', levels: ['inc-rbac-subject'], trees: [] },
  { id: '40-quota-surge', num: '40', icon: '🧮', title: 'Quota bhara, rollout atka', mins: 12,
    concept: 'ResourceQuota aur maxSurge', decision: 'Quota mein extra Pod ki jagah hai ya nahi?', levels: ['inc-quota-surge'], trees: [],
    start: './setup.sh                 # v1 chalao, phir CI ki v2 release' },
  { id: '41-pid1-sigterm', num: '41', icon: '📴', title: 'Shell ne SIGTERM nigal liya', mins: 12,
    concept: 'PID 1, SIGTERM aur exec', decision: 'Container mein signal kise milta hai?', levels: ['inc-pid1-sigterm'], trees: [] },
  { id: '42-spread-taint', num: '42', icon: '🧲', title: 'Teesra Pod kahin fit nahi', mins: 10,
    concept: 'Topology spread aur taints', decision: 'Spread ki ginti mein kaunse nodes aate hain?', levels: ['inc-spread-taint'], trees: [] },
  { id: '43-ns-finalizer', num: '43', icon: '🧹', title: 'Namespace hatta hi nahi', mins: 15,
    concept: 'Finalizer aur controller', decision: 'Finalizer ka kaam kaun karta hai?', levels: ['inc-ns-finalizer'], trees: [],
    start: './setup.sh                 # CRD, operator (0 replicas) aur report; phir lab43-old delete',
    cleanup: `# report atki ho toh pehle uska finalizer hatao
kubectl -n lab43-old patch report q3-report --type=merge -p '{"metadata":{"finalizers":null}}' 2>/dev/null
kubectl delete ns lab43 lab43-old --ignore-not-found
kubectl delete clusterrolebinding,clusterrole lab43-report-operator --ignore-not-found
kubectl delete crd reports.chaipay.io --ignore-not-found` },
  { id: '44-rwop-rollout', num: '44', icon: '💾', title: 'Ek volume, do Pods', mins: 10,
    concept: 'ReadWriteOncePod aur Recreate', decision: 'Naya Pod pehle aaye ya purana pehle jaaye?', levels: ['inc-rwop-rollout'], trees: [],
    start: './setup.sh                 # v1 chalao, phir CI ki v2 release' },
  { id: '45-liveness-db', num: '45', icon: '💓', title: 'DB chhinka, API mari', mins: 15,
    concept: 'Liveness vs readiness', decision: 'Yeh check restart karwaye ya sirf traffic roke?', levels: ['inc-liveness-db'], trees: [],
    start: './setup.sh                 # DB, client, pay-api (warm-up ~1 min)\n./db-failover.sh           # DB 30s band: payments kitni der band?' },
  { id: '46-local-pv', num: '46', icon: '🧲', title: 'Disk node se bandhi', mins: 10,
    concept: 'Local volume aur node affinity', decision: 'Data node ke saath bandha hai, toh Pod kahan jaayega?', levels: ['inc-local-pv'], trees: [],
    start: './setup.sh                 # fraud-cache chalao, phir ek worker drain (patch)',
    cleanup: './cleanup.sh               # node uncordon (zaroori!) + namespace delete' },
  { id: '47-big-configmap', num: '47', icon: '📜', title: 'Rules badi, CI ruka', mins: 10,
    concept: 'Client-side vs server-side apply', decision: 'Apply ki chhupi copy kahan rehti hai?', levels: ['inc-big-configmap'], trees: [],
    start: './setup.sh                 # v1 rules, raat ka hotfix, CI ki nayi file\n./deploy.sh                # CI ka deploy step' },
  { id: '48-webhook-deadlock', num: '48', icon: '🛂', title: 'Chowkidaar ne khud ko roka', mins: 15,
    concept: 'Admission webhook aur failurePolicy', decision: 'Webhook kin namespaces ko jaanche?', levels: ['inc-webhook-deadlock'], trees: [],
    start: './setup.sh                 # guard (TLS, openssl chahiye) + webhook + guard ka upgrade + pay-api v2\n./guard-upgrade.sh         # fix ke baad: guard ka upgrade dobara',
    cleanup: './cleanup.sh               # pehle webhook (cluster-wide) hatao, phir namespaces (zaroori!)' },
  { id: '49-job-lost-logs', num: '49', icon: '🧾', title: 'Job fail, logs gayab', mins: 10,
    concept: 'Job restartPolicy aur backoffLimit', decision: 'Fail Pod aur uske logs bachenge?', levels: ['inc-job-lost-logs'], trees: [],
    start: './setup.sh                 # DB + migration Job (fail hone tak ruko, ~1 min)' },
  { id: '50-limitrange-oom', num: '50', icon: '📏', title: 'Bina likhi limit', mins: 10,
    concept: 'LimitRange ki default limit', decision: 'Container ki limit kahan se aati hai?', levels: ['inc-limitrange-oom'], trees: [],
    start: './setup.sh                 # risk-scorer v7, platform ki LimitRange, phir CI ka v8' },
  { id: '51-peer-dns', num: '51', icon: '🗳️', title: 'Quorum ka gol ghera', mins: 10,
    concept: 'Headless Service aur publishNotReadyAddresses', decision: 'Peers ko DNS, apps ko sirf Ready Pods?', levels: ['inc-peer-dns'], trees: [],
    start: './setup.sh                 # 3-Pod ledger-raft (teeno ek saath shuru)' },
  { id: '52-psa-restricted', num: '52', icon: '🛡️', title: 'Taala laga, darwaza band', mins: 10,
    concept: 'Pod Security (restricted) aur securityContext', decision: 'Label hatao ya file theek karo?', levels: ['inc-psa-drain'], trees: [],
    start: './setup.sh                 # pay-api v4, phir restricted label, phir drain jaisa Pods ka jaana' },
  { id: '53-cron-overlap', num: '53', icon: '💸', title: 'Ek batch, do baar paisa', mins: 15,
    concept: 'CronJob concurrencyPolicy', decision: 'Pichhla Job chal raha ho toh naya chalao?', levels: ['inc-cron-overlap'], trees: [],
    start: './setup.sh                 # ledger-db + har minute payout CronJob (pehle DOUBLE PAY tak rukta hai, ~4 min)' },
  { id: '54-ephemeral-evict', num: '54', icon: '📝', title: 'Disk khaali, phir bhi Evicted', mins: 12,
    concept: 'ephemeral-storage limit aur Evicted Pods', decision: 'Had badhao ya logs ka raasta badlo?', levels: ['inc-ephemeral-evict'], trees: [],
    start: './setup.sh                 # receipt-api v3 (logs file mein), pehle Evicted Pod tak rukta hai' },  { id: '55-port-rename', num: '55', icon: '🔌', title: 'Naam badla, raasta toota', mins: 10,
    concept: 'Service ka named targetPort', decision: 'Service badlo, Pod badlo, ya rollback?', levels: ['inc-port-rename'], trees: [],
    start: './setup.sh                 # pay-api v1, phir v2 release (port ka naam badla)' },
  { id: '56-readonly-root', num: '56', icon: '🧊', title: 'Read-only disk, nginx band', mins: 12,
    concept: 'readOnlyRootFilesystem aur emptyDir', decision: 'Hardening hatao ya likhne ki jagah do?', levels: ['inc-readonly-root'], trees: [],
    start: './setup.sh                 # web v1, phir v2 release (readOnlyRootFilesystem: true)' },
  { id: '57-pod-failure-policy', num: '57', icon: '🧾', title: 'Galat input, paanch baar', mins: 12,
    concept: 'Job podFailurePolicy (FailJob, Ignore)', decision: 'Kaunsi galti par retry, kaunsi par turant ruko?', levels: ['inc-pod-failure-policy'], trees: [],
    start: './setup.sh                 # refund-batch Job (row 41 galat, ~3 min mein Failed)' },
  { id: '58-hpa-replicas', num: '58', icon: '📉', title: 'Deploy aaya, Pods gire', mins: 15,
    concept: 'HPA aur file ka replicas (last-applied)', decision: 'replicas file mein rakho, ya HPA ko do?', levels: ['inc-hpa-replicas'], trees: [],
    start: './setup.sh                 # HPA (min 6) + pay-api v1, phir CI jaisa v2 deploy (Pods girte hain)' },
  { id: '59-keepalive-skew', num: '59', icon: '🧷', title: 'Pods badhaye, load nahi bata', mins: 15,
    concept: 'Keep-alive connections aur Service load balancing', decision: 'Aur Pods, restart, ya connection ki had?', levels: ['inc-keepalive-skew'], trees: [],
    start: './setup.sh                 # pay-api 2 Pods + checkout (6 keep-alive), phir 2 se 6 Pods' },
  { id: '60-secret-fsgroup', num: '60', icon: '🔏', title: 'Audit paas, signer fail', mins: 12,
    concept: 'Secret volume permissions aur fsGroup', decision: 'Root wapas, 0444, ya fsGroup?', levels: ['inc-secret-fsgroup'], trees: [],
    start: './setup.sh                 # signer v1 (root), phir audit wala signer.yaml (uid 10001)' },
  { id: '61-indexed-job', num: '61', icon: '🏦', title: 'Ek bank ki galti, 9 banks ruke', mins: 12,
    concept: 'Indexed Job: backoffLimitPerIndex aur FailIndex', decision: 'backoffLimit badhao, ya har shard ka apna budget?', levels: ['inc-indexed-job'], trees: [],
    start: './setup.sh                 # settle Job (10 shards, bank-1 kharab), Failed hone tak rukta hai',
    cleanup: './cleanup.sh               # pehle Jobs, phir kubectl delete ns lab61' },
  { id: '62-inplace-resize', num: '62', icon: '🎚️', title: 'Sale ke beech CPU kam', mins: 12,
    concept: 'CPU throttling aur in-place Pod resize', decision: 'File badal ke restart, ya chalte Pod ka resize?', levels: ['inc-inplace-resize'], trees: [],
    start: './setup.sh                 # rate-cache (1 Pod, CPU 200m, 60s warm-up) + checkout load' },
  { id: '63-etp-local', num: '63', icon: '🏧', title: 'Bank ki aadhi payments gayab', mins: 15,
    concept: 'externalTrafficPolicy Local aur Pods ko nodes par baantna', decision: 'Cluster karo, Pod delete, ya anti-affinity + matchLabelKeys?', levels: ['inc-etp-local'], trees: [],
    start: './setup.sh                 # pay-gw + bank ka LB; ek worker cordon karke deploy, phir uncordon',
    cleanup: './cleanup.sh               # workers uncordon + kubectl delete ns lab63' },
  { id: '64-sts-forced-rollback', num: '64', icon: '📒', title: 'Undo ho gaya, phir bhi ledger-2 gira', mins: 12,
    concept: 'StatefulSet forced rollback (OrderedReady)', decision: 'Undo, restart, ya template theek karke atka Pod delete?', levels: ['inc-sts-forced-rollback'], trees: [],
    start: './setup.sh                 # ledger (3 Pods + PVC), strict wala deploy, phir rollout undo',
    cleanup: 'kubectl delete ns lab64       # PVCs bhi namespace ke saath jaate hain' },
  { id: '65-netpol-and-or', num: '65', icon: '🚪', title: 'Ek dash ne darwaaza khol diya', mins: 10,
    concept: 'NetworkPolicy: from mein AND vs OR', decision: 'Policy hatao, podSelector akela, ya ek peer mein dono selectors?', levels: ['inc-netpol-and-or'], trees: [],
    start: './setup.sh                 # ledger-db + 3 clients (2 namespaces), phir SEC-305 wali policy',
    cleanup: 'kubectl delete ns lab65 lab65-settle lab65-mkt' },
  { id: '66-crd-stored-versions', num: '66', icon: '🗃️', title: 'Purana version hatao, CI laal', mins: 12,
    concept: 'CRD storedVersions aur StorageVersionMigration', decision: 'storedVersions patch karo, ya pehle data migrate?', levels: ['inc-crd-stored-versions'], trees: [],
    start: './setup.sh                 # PayRoute CRD (v1alpha1 data, v1 storage), phir CI ka fail apply',
    cleanup: './cleanup.sh               # CRD, migration aur lab66 (toote PayRoutes bhi saaf)' },
  { id: '67-logs-rotated', num: '67', icon: '🧻', title: 'WARN kahan gaya?', mins: 10,
    concept: 'Kubelet log rotation aur node ki purani log files', decision: 'kubectl logs par bharosa, ya node ki rotate hui files?', levels: ['inc-logs-rotated'], trees: [],
    start: './setup.sh                 # settle-worker (debug logs) deploy, ~40s mein logs rotate',
    cleanup: 'kubectl delete ns lab67' },
  { id: '68-vct-immutable', num: '68', icon: '🗄️', title: 'Backup se ledger gayab', mins: 12,
    concept: 'StatefulSet volumeClaimTemplates immutable hai', decision: 'StatefulSet delete, replace --force, ya orphan delete + PVC label?', levels: ['inc-vct-immutable'], trees: [],
    start: './setup.sh                 # ledger (3 Pods + PVC), phir backup team ka CI apply (fail)',
    cleanup: 'kubectl delete ns lab68       # PVCs bhi namespace ke saath jaate hain' },
  { id: '69-svc-imposter', num: '69', icon: '🎭', title: 'Har teesri call gayab', mins: 10,
    concept: 'Service selector: label milte hi koi bhi Pod Endpoints mein', decision: 'Service selector badlo, Pod relabel, ya backfill ko apna label (delete + apply)?', levels: ['inc-svc-imposter'], trees: [],
    start: './setup.sh                 # pay-api (2 Pods) + Service, phir data team ka pay-backfill',
    cleanup: 'kubectl delete ns lab69' },
  { id: '70-ingress-api', num: '70', icon: '🧾', title: 'Refund ka raasta kabhi bana hi nahi', mins: 12,
    concept: 'Hati hui API (extensions/v1beta1 Ingress) aur Ingress v1 fields', decision: 'Sirf apiVersion badlo, live edit, ya file ko poora v1 mein likho?', levels: ['inc-ingress-api'], trees: [],
    start: './setup.sh                 # pay-web + pay-refunds, live Ingress (sirf /), aur purani CI file',
    cleanup: 'kubectl delete ns lab70' },
  { id: '71-optional-configmap', num: '71', icon: '💸', title: 'Naya fee plan chupchaap gayab', mins: 10,
    concept: 'envFrom optional ConfigMap: gayab ho toh koi error nahi', decision: 'Purane naam se ConfigMap banao, set env, ya sahi naam + optional hatao?', levels: ['inc-optional-config'], trees: [],
    start: './setup.sh                 # pay-fee (optional fee-config), naya fee-config-v2, client',
    cleanup: 'kubectl delete ns lab71' },
];

KG.realLabsForLevel = levelId => KG.realLabs.filter(l => (l.levels || []).includes(levelId));

(function () {
  const el = KG.el;

  function doneSet() {
    KG.state.realLabsDone = KG.state.realLabsDone || [];
    return KG.state.realLabsDone;
  }

  function copyBtn(text) {
    const b = el('button', 'btn ghost small rl-copy', '📋 Copy');
    b.onclick = () => {
      try {
        if (typeof navigator !== 'undefined' && navigator.clipboard) navigator.clipboard.writeText(text);
        b.textContent = '✅ Copied';
      } catch (e) { b.textContent = 'Select karke copy karo'; }
    };
    return b;
  }
  function cmdBlock(label, cmd) {
    const box = el('div', 'rl-cmd');
    const head = el('div', 'rl-cmd-h', `<span>${label}</span>`);
    head.appendChild(copyBtn(cmd));
    box.appendChild(head);
    box.appendChild(el('pre', 'rl-cmd-pre', KG.escapeHtml(cmd)));
    return box;
  }

  /* ============================================================
     SCREEN: saare labs
     ============================================================ */
  window.showRealLabs = function showRealLabs() {
    KG.session = null;
    if (typeof setRoute === 'function') setRoute('#/labs');
    appEl.innerHTML = '';
    window.scrollTo(0, 0);
    const done = doneSet();
    const wrap = el('section', 'panel');
    const back = el('button', 'btn ghost small', '← Home');
    back.onclick = showHome;
    wrap.appendChild(back);
    wrap.appendChild(el('div', 'dd-hero', `
      <h2>🧪 Real Cluster Labs — <span class="glow">ab asli cluster par</span></h2>
      <p>Simulator mein seekha, ab <b>kind</b> cluster par karo. Har lab ek toota hua production scenario hai —
      tum diagnose + fix karte ho, aur <code>./verify.sh</code> batata hai sach mein theek hua ya nahi
      (❌ par <b>hint</b>, jawab nahi). ${KG.realLabs.filter(l => !l.untested).length} labs asli 3-node kind cluster par test kiye gaye hain
      (labs 01–19: 2026-11-24, labs 20–23: 2026-12-03, labs 24–31: 2026-12-04, labs 32–35: 2026-12-05, labs 36–39: 2026-12-06, labs 40–47: 2026-12-07 aur 08, labs 48–51: 2026-12-08, labs 52–63: 2026-12-09, labs 64–71: 2026-12-12 — Kubernetes v1.37, Helm 4).${KG.realLabs.some(l => l.untested) ? ' <b>🧪 Naya</b> likhe labs jo abhi test nahi hue, unke card par yeh saaf likha hai.' : ''}</p>
      <div class="dd-how"><span>✅ ${done.length}/${KG.realLabs.length} labs ho gaye</span><span>⏱️ har lab 10–25 min</span><span>🧠 ek baar mein ek lab</span></div>`));

    wrap.appendChild(cmdBlock('⚡ Ek baar ka setup (Docker + kind + kubectl chahiye)', 'cd kube-gurukul/real-labs\n./setup.sh            # 3-node kind cluster + metrics-server\nkubectl get nodes'));

    const grid = el('div', 'dd-gridcards');
    KG.realLabs.forEach(lab => {
      const isDone = done.includes(lab.id);
      const card = el('div', 'dd-card rl-card clickable' + (isDone ? ' done' : ''));
      card.tabIndex = 0;
      card.innerHTML = `
        <div class="rl-num">LAB ${lab.num} ${isDone ? '· ✅ ho gaya' : ''}${lab.untested ? ' · 🧪 naya, cluster par test nahi hua' : ''}</div>
        <div class="dd-card-icon">${lab.icon}</div>
        <div class="dd-card-title">${lab.title}</div>
        <div class="dd-card-short">${lab.concept}</div>
        <div class="dd-card-meta">⏱️ ~${lab.mins} min · 🧭 ${lab.decision}</div>`;
      card.onclick = () => showRealLab(lab);
      card.onkeydown = e => { if (e.key === 'Enter') showRealLab(lab); };
      grid.appendChild(card);
    });
    wrap.appendChild(grid);
    wrap.appendChild(cmdBlock('🧹 Sab saaf karna', './cleanup-all.sh\nkind delete cluster --name gurukul   # poora cluster hatana ho toh'));
    appEl.appendChild(wrap);
  };

  /* ============================================================
     SCREEN: ek lab
     ============================================================ */
  window.showRealLab = function showRealLab(lab) {
    KG.session = null;
    if (typeof setRoute === 'function') setRoute('#/lab/' + lab.id);
    appEl.innerHTML = '';
    window.scrollTo(0, 0);
    const done = doneSet();
    const wrap = el('section', 'panel');
    const back = el('button', 'btn ghost small', '← Saare labs');
    back.onclick = showRealLabs;
    wrap.appendChild(back);
    wrap.appendChild(el('div', 'crumb', `🧪 Real Lab ${lab.num} · ⏱️ ~${lab.mins} min`));
    wrap.appendChild(el('h2', 'level-h', `${lab.icon} ${lab.title}`));
    wrap.appendChild(el('div', 'obj-box', `<h4>🎯 Is lab mein</h4><ul><li>${lab.concept}</li><li>🧭 <b>Decision:</b> ${lab.decision}</li></ul>`));

    if (lab.untested) wrap.appendChild(el('div', 'rl-untested', `⚠️ <b>Sach baat:</b> Lab ${lab.num} naya hai aur abhi asli cluster par
      chala kar test <b>nahi</b> hua. Commands Kubernetes ke docs ke hisaab se likhe hain. Output thoda alag dikhe toh ghabrana nahi —
      asli jaanch <code>./verify.sh</code> karta hai.`));

    const dir = `real-labs/${lab.id}`;
    // har step ka text ek <span> mein — flex container mein khula text/link/code alag-alag items ban ke bikhar jaate the
    const step = (n, html) => `<div class="rl-step"><span class="rl-step-n">${n}</span><span class="rl-step-t">${html}</span></div>`;
    wrap.appendChild(el('div', 'rl-steps',
      step(1, `README kholo — 🎯 ek line · 🗺️ mental map · 🎬 scenario · har step mein <b>👀 "dikhna chahiye"</b> ·
        <a href="${dir}/README.md" target="_blank" rel="noopener">📖 ${dir}/README.md</a>`) +
      step(2, 'Lab shuru karo (neeche command)') +
      step(3, 'Diagnose + fix karo — phas gaye toh pehle README ke 💡 hints, phir <code>solution/</code>') +
      step(4, '<code>./verify.sh</code> — saare ✅? Neeche "ho gaya" dabao 🎉')));

    const startCmd = lab.start || 'kubectl apply -f setup.yaml';
    wrap.appendChild(cmdBlock('▶ Shuru', `cd kube-gurukul/${dir}\n${startCmd}`));
    wrap.appendChild(cmdBlock('✅ Check', './verify.sh'));
    const cleanup = lab.cleanup || `kubectl delete ns lab${lab.num}`;
    wrap.appendChild(cmdBlock('🧹 Cleanup', cleanup));

    // related: decision trees + app levels
    const rel = el('div', 'dd-chips');
    (lab.trees || []).forEach(tid => {
      const t = KG.findDecision(tid);
      if (!t) return;
      const b = el('button', 'dd-chip', `🧭 ${t.icon} ${t.short || t.title}`);
      b.onclick = () => showDecisionTree(t);
      rel.appendChild(b);
    });
    (lab.levels || []).forEach(id => {
      const lvl = KG.findLevel(id);
      if (!lvl) return;
      const b = el('button', 'dd-chip', `📚 ${lvl.icon} ${lvl.title}`);
      b.onclick = () => {
        const track = KG.trackOf(lvl);
        const levels = KG.levelsOf(track);
        const i = levels.indexOf(lvl);
        const open = KG.trackUnlocked(track) && (i === 0 || KG.state.completed.includes(lvl.id) || KG.state.completed.includes(levels[i - 1].id));
        if (open) showIntro(lvl); else showTrack(track);
      };
      rel.appendChild(b);
    });
    if (rel.children.length) {
      wrap.appendChild(el('div', 'dd-sec-h', '🔗 Pehle simulator mein / decision tree mein dekhna ho toh'));
      wrap.appendChild(rel);
    }

    const row = el('div', 'btnrow center');
    const isDone = done.includes(lab.id);
    const mark = el('button', 'btn big ' + (isDone ? 'ghost' : 'good'), isDone ? '↺ "Ho gaya" hatao' : '✅ verify.sh PASS — ho gaya!');
    mark.onclick = () => {
      const d = doneSet();
      if (d.includes(lab.id)) KG.state.realLabsDone = d.filter(x => x !== lab.id);
      else {
        d.push(lab.id);
        KG.touchStreak();
        // XP sirf PEHLI baar — "ho gaya" toggle karke XP farm na ho
        KG.state.realLabsXP = KG.state.realLabsXP || [];
        if (!KG.state.realLabsXP.includes(lab.id)) { KG.state.realLabsXP.push(lab.id); KG.addXP(KG.TERMINAL_XP); }
      }
      KG.saveState();
      showRealLab(lab);
    };
    row.appendChild(mark);
    const idx = KG.realLabs.indexOf(lab);
    if (idx + 1 < KG.realLabs.length) {
      const nx = el('button', 'btn ghost', `Agla: Lab ${KG.realLabs[idx + 1].num} →`);
      nx.onclick = () => showRealLab(KG.realLabs[idx + 1]);
      row.appendChild(nx);
    }
    wrap.appendChild(row);
    appEl.appendChild(wrap);
  };
})();
