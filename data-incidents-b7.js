/* 🚨 Prod Incidents — levels 25–28, real labs 44–47.
   Kind v1.37. Original transcripts: jobs/incidents/out/cap-b7 (out-r, out-l, out-p, out-a, out-a2), notes in out/kind-outputs-b7.md. */
(function () {
  const { level, question, edit, rule, record, seen, after, words, bad, notFound, podSpec, podSuffix, rsHash, remote,
    describeDeploy, controllerMission, resourceView, eventView, rolloutView, tabwrite, tailOf, podEvents, getEvents, eventsRule,
    eligibleNodes, describeTable, changed } = KG.incidentKit;
  const tbl = rows => KG.oncall.tbl(rows);
  const dep = '(?:deploy|deployments?(?:\\.apps)?)';
  const raw = (re, out) => ({ re, out });
  // Keys sort karke: YAML mein field kahin bhi likho, template wahi toh ReplicaSet ka naam wahi.
  const canon = v => Array.isArray(v) ? '[' + v.map(canon).join(',') + ']' : v && typeof v === 'object'
    ? '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}' : JSON.stringify(v);
  // replicas ke hisaab se maxSurge (upar round) aur maxUnavailable (neeche round); dono 0 hon toh controller unavailable 1 maanta hai.
  function fenceposts(doc) {
    const n = doc.spec.replicas ?? 1, st = doc.spec.strategy || {}, ru = st.rollingUpdate || {};
    if (st.type === 'Recreate') return { recreate: true, surge: 0, unav: n };
    const count = (v, round) => String(v).endsWith('%') ? round(n * parseFloat(v) / 100) : Number(v);
    let surge = count(ru.maxSurge ?? '25%', Math.ceil), unav = count(ru.maxUnavailable ?? '25%', Math.floor);
    if (!surge && !unav) unav = 1;
    return { recreate: false, surge, unav };
  }

  // rollout status safal + mission ki shart poori → 'done' ka saboot.
  const doneWhen = (r, ok) => ({ re: r.re, out: (s, m) => { const o = r.out(s, m);
    if (typeof o === 'string' && /successfully rolled out/.test(o) && ok(s.cluster)) record(s, 'done'); return o; } });

  // ───────────────────────── 25. inc-rwop-rollout ─────────────────────────
  const rwFile = 'ledger.yaml';
  const rwSource = `apiVersion: apps/v1
kind: Deployment
metadata:
  name: ledger
  namespace: payments
spec:
  replicas: 1
  progressDeadlineSeconds: 60
  selector:
    matchLabels:
      app: ledger
  strategy:
    type: RollingUpdate
    rollingUpdate:
      maxSurge: 25%
      maxUnavailable: 25%
  template:
    metadata:
      labels:
        app: ledger
    spec:
      containers:
      - name: ledger
        image: busybox:1.36
        command: ["sh", "-c"]
        args:
        - |
          trap 'echo "ledger $LEDGER_VERSION band"; exit 0' TERM
          echo "ledger $LEDGER_VERSION start: WAL /wal/ledger.wal" | tee -a /wal/ledger.wal
          while true; do echo "$(date +%s) $LEDGER_VERSION entry" >> /wal/ledger.wal; sleep 5 & wait $!; done
        env:
        - name: LEDGER_VERSION
          value: v2
        volumeMounts:
        - name: wal
          mountPath: /wal
      volumes:
      - name: wal
        persistentVolumeClaim:
          claimName: ledger-wal
`;
  const RW_V1 = 'ledger-6bdb6ff75c', RW_V2 = 'ledger-b8d458b8d', RW_PV = 'pvc-43b5a3cd-56d1-4276-a40a-343f5586b4a9';
  const rwVersion = spec => spec.containers[0].env?.find(e => e.name === 'LEDGER_VERSION')?.value || '';
  const rwV1Spec = (() => { const d = KG.yaml.parse(rwSource); d.spec.template.spec.containers[0].env[0].value = 'v1'; return d.spec.template.spec; })();
  const RW_KEY_V1 = canon(rwV1Spec) + '|0', RW_KEY_V2 = canon(KG.yaml.parse(rwSource).spec.template.spec) + '|0';
  // Kind capture ke Pod naam: v1 ka chalta Pod, v2 ka pehla Pending Pod, delete ke baad wala.
  const RW_PENDING = ['n6kvk', 'h8q42'];
  const rwRunning = (rs, suffix, age, ip) => ({ name: rs + '-' + suffix, labels: { app: 'ledger' }, ready: '1/1', status: 'Running', restarts: 0, age, ip, node: 'gurukul-worker', rs });
  const rwPending = (rs, suffix, age) => ({ name: rs + '-' + suffix, labels: { app: 'ledger' }, ready: '0/1', status: 'Pending', restarts: 0, age, ip: '<none>', node: '<none>', rs });
  function rwSync(c, verb) {
    if (verb === 'restart') c.restarts++;
    const doc = c.manifest, spec = podSpec(doc), key = canon(spec) + '|' + c.restarts;
    let set = c.sets.find(x => x.key === key);
    if (!set) {
      set = { name: key === RW_KEY_V1 ? RW_V1 : key === RW_KEY_V2 ? RW_V2 : 'ledger-' + rsHash(key).slice(0, 10), key, spec: KG.cloneCluster(spec), revision: ++c.rev };
      c.sets.push(set);
    } else if (set.name !== c.live && verb !== 'initial') set.revision = ++c.rev;
    const n = doc.spec.replicas ?? 1;
    if (n === 0) { c.pods = []; c.want = null; c.zero = true; return; }
    const pend = c.pods.find(p => p.status === 'Pending' && p.rs === set.name);
    if (set.name === c.live) {
      c.want = null; c.pods = c.pods.filter(p => p.rs === c.live);
      if (!c.pods.length) c.pods = [rwRunning(set.name, podSuffix(set.name + c.rev), '3s', '10.244.1.36')];
      return;
    }
    const fp = fenceposts(doc);
    if (c.zero || fp.recreate || fp.unav >= 1) {
      // Pehle purana Pod hatta hai, volume khaali hota hai, phir naya Pod chalta hai.
      const old = c.live;
      c.history.push(old); c.live = set.name; c.want = null; c.rolled = true; c.zero = false; c.fresh = true;
      c.pods = [rwRunning(set.name, pend ? pend.name.split('-').pop() : podSuffix(set.name + 'run'), pend ? '7s' : '3s', '10.244.1.35')];
      return;
    }
    // maxSurge 1: naya Pod purane ke saath chahiye. RWOP volume purana Pod pakde hai → naya Pending.
    c.want = set.name;
    if (!pend) c.pods = c.pods.filter(p => p.rs === c.live).concat(rwPending(set.name, set.name === RW_V2 && !c.pendCount ? RW_PENDING[0] : podSuffix(set.name + c.rev), '3s'));
    c.pendCount = (c.pendCount || 0) + 1;
  }
  const rwSafe = doc => { const fp = fenceposts(doc); return fp.recreate || fp.surge === 0; };
  const rwOK = c => !c.deleted && !c.want && c.pods.length === 1 && c.pods[0].status === 'Running' && (c.manifest.spec.replicas ?? 1) === 1 &&
    c.sets.find(x => x.name === c.live).key === RW_KEY_V2 && rwSafe(c.manifest);
  const RW_SCHED = '0/3 nodes are available: 1 node(s) had untolerated taint(s), 2 node(s) unavailable due to PersistentVolumeClaim with ReadWriteOncePod access mode already in-use by another pod. preemption: 0/3 nodes are available: 1 Preemption is not helpful for scheduling, 2 No preemption victims found for incoming pod.';
  const rwPend = c => c.pods.find(p => p.status === 'Pending');
  const rwSeen = (s, out) => { if (/ReadWriteOncePod access mode already in-use/.test(out)) record(s, 'rwop', out); };
  const rwPvcDescribe = c => `Name:          ledger-wal
Namespace:     payments
StorageClass:  standard
Status:        Bound
Volume:        ${RW_PV}
Labels:        <none>
Annotations:   pv.kubernetes.io/bind-completed: yes
               pv.kubernetes.io/bound-by-controller: yes
               volume.beta.kubernetes.io/storage-provisioner: rancher.io/local-path
               volume.kubernetes.io/selected-node: gurukul-worker
               volume.kubernetes.io/storage-provisioner: rancher.io/local-path
Finalizers:    [kubernetes.io/pvc-protection]
Capacity:      1Gi
Access Modes:  RWOP
VolumeMode:    Filesystem
Used By:       ${c.pods.length ? c.pods.map(p => p.name).sort().join('\n               ') : '<none>'}
Conditions:
  Type     Status  LastProbeTime                     LastTransitionTime                Reason        Message
  ----     ------  -----------------                 ------------------                ------        -------
  Unused   False   Mon, 01 Jan 0001 00:00:00 +0000   Tue, 01 Dec 2026 15:30:24 +0000   PodUsingPVC   A pod is currently referencing this PVC
Events:    <none>`;
  const rwPvc = resourceView({ aliases: '(?:pvc|persistentvolumeclaims?)', resource: 'persistentvolumeclaims',
    objects: () => [{ apiVersion: 'v1', kind: 'PersistentVolumeClaim', metadata: { name: 'ledger-wal', namespace: 'payments' },
      spec: { accessModes: ['ReadWriteOncePod'], storageClassName: 'standard', volumeName: RW_PV, resources: { requests: { storage: '1Gi' } } }, status: { phase: 'Bound' } }],
    columns: w => ['NAME', 'STATUS', 'VOLUME', 'CAPACITY', 'ACCESS MODES', 'STORAGECLASS', 'VOLUMEATTRIBUTESCLASS', 'AGE', ...(w ? ['VOLUMEMODE'] : [])],
    cells: (d, w) => ['ledger-wal', 'Bound', RW_PV, '1Gi', 'RWOP', 'standard', '<unset>', '6d', ...(w ? ['Filesystem'] : [])],
    describe: (d, c) => rwPvcDescribe(c),
    observe: (s, out) => { if (/Used By:[\s\S]*ledger-b8d/.test(out) || /RWOP/.test(out)) record(s, 'pvc', out); } });
  const rwSets = c => c.sets.map(x => {
    const desired = x.name === c.live || x.name === c.want ? (c.manifest.spec.replicas ?? 1) && (c.pods.some(p => p.rs === x.name) ? 1 : 0) : 0;
    const current = c.pods.filter(p => p.rs === x.name).length;
    return { ...x, desired, current, ready: c.pods.filter(p => p.rs === x.name && p.status === 'Running').length,
      age: x.name === RW_V1 ? '6d' : x.name === RW_V2 ? '12m' : '9s' };
  });
  const rwRS = resourceView({ aliases: '(?:rs|replicasets?(?:\\.apps)?)', resource: 'replicasets.apps',
    objects: c => c.deleted ? [] : rwSets(c).sort((a, b) => a.name < b.name ? -1 : 1).map(x => ({ apiVersion: 'apps/v1', kind: 'ReplicaSet',
      metadata: { name: x.name, namespace: 'payments' }, spec: { replicas: x.desired }, status: { replicas: x.current, readyReplicas: x.ready }, age: x.age })),
    columns: () => ['NAME', 'DESIRED', 'CURRENT', 'READY', 'AGE'],
    cells: d => [d.metadata.name, d.spec.replicas, d.status.replicas, d.status.readyReplicas, d.age] });
  const rwEvents = c => {
    const p = rwPend(c);
    if (p) return [['12m', 'Normal', 'ScalingReplicaSet', 'deployment/ledger', `Scaled up replica set ${c.want} from 0 to 1`],
      ['12m', 'Normal', 'SuccessfulCreate', 'replicaset/' + c.want, 'Created pod: ' + p.name],
      [p.age === '3s' ? '3s' : '12m', 'Warning', 'FailedScheduling', 'pod/' + p.name, RW_SCHED]];
    if (c.rolled) return [['2s', 'Normal', 'ScalingReplicaSet', 'deployment/ledger', `Scaled down replica set ${c.history[c.history.length - 1]} from 1 to 0`],
      ['1s', 'Normal', 'Scheduled', 'pod/' + c.pods[0].name, `Successfully assigned payments/${c.pods[0].name} to gurukul-worker`]];
    return [];
  };
  const WAL_V1 = ['ledger v1 start: WAL /wal/ledger.wal', '1796657426 v1 entry', '1796657431 v1 entry'];
  const rwWal = c => { const v = rwVersion(c.sets.find(x => x.name === c.live).spec); return v === 'v1' ? ['ledger v1 start: WAL /wal/ledger.wal'] : ['ledger v1 start: WAL /wal/ledger.wal', `ledger ${v} start: WAL /wal/ledger.wal`]; };
  const rwMission = controllerMission({
    file: rwFile, source: rwSource, nodeAge: '3d20h',
    cluster: { restarts: 0, rev: 1, live: RW_V1, want: null, history: [], sets: [{ name: RW_V1, key: RW_KEY_V1, spec: KG.cloneCluster(rwV1Spec), revision: 1 }],
      pods: [rwRunning(RW_V1, 'hktfx', '6d', '10.244.1.32')] },
    sync: (c, verb) => { rwSync(c, verb); if (verb === 'initial') for (const p of c.pods) if (p.status === 'Pending') p.age = '12m'; },
    status: c => { const r = c.pods.filter(p => p.status === 'Running').length;
      return { readyReplicas: r, availableReplicas: r, updatedReplicas: c.pods.filter(p => p.rs === (c.want || c.live)).length }; },
    age: () => '6d',
    specFor: (c, p) => (c.sets.find(x => x.name === p.rs) || c.sets[0]).spec,
    podOptions: (c, p) => p.status === 'Pending' ? { owner: 'ReplicaSet/' + p.rs, unscheduled: true, kapi: 'kube-api-access-nzt7f',
      events: [['Warning', 'FailedScheduling', p.age, 'default-scheduler', RW_SCHED]] } : { owner: 'ReplicaSet/' + p.rs },
    podEvidence: (s, out) => rwSeen(s, out),
    describe: (d, c) => {
      const r = c.pods.filter(p => p.status === 'Running').length, stuck = !!c.want;
      return describeDeploy(d, { status: { updated: 1, total: c.pods.length, available: r, unavailable: stuck ? 1 : 1 - r },
        revision: Math.max(...c.sets.map(x => x.revision)),
        conditions: stuck ? [['Available', 'True', 'MinimumReplicasAvailable'], ['Progressing', 'False', 'ProgressDeadlineExceeded']] : undefined,
        oldRS: stuck ? `${c.live} (1/1 replicas created)` : c.sets.filter(x => x.name !== c.live).map(x => x.name + ' (0/0 replicas created)').join(', ') || '<none>',
        newRS: stuck ? c.want : c.live, newCount: stuck ? '1/1' : null,
        events: stuck ? [['Normal', 'ScalingReplicaSet', '12m', 'deployment-controller', `Scaled up replica set ${c.want} from 0 to 1`]]
          : c.rolled ? [['Normal', 'ScalingReplicaSet', '2s', 'deployment-controller', `Scaled down replica set ${c.history[c.history.length - 1]} from 1 to 0`]] : [] });
    },
    reads: [rwRS, rwPvc, eventView(c => rwEvents(c), rwSeen),
      doneWhen(rolloutView(dep, 'ledger', c => c.want
        ? { blocked: true, lines: 'Waiting for deployment "ledger" rollout to finish: 1 old replicas are pending termination...\nerror: deployment "ledger" exceeded its progress deadline' }
        : { lines: 'deployment "ledger" successfully rolled out',
          // "Waiting" lines sirf asli naye rollout ke baad (sirf strategy badli → template wahi → seedha "rolled out").
          progress: !c.fresh ? undefined : (c.fresh = false) || 'Waiting for deployment "ledger" rollout to finish: 0 of 1 updated replicas are available...\nWaiting for deployment "ledger" rollout to finish: 0 of 1 updated replicas are available...' }), rwOK),
      rule('logs (?:deploy(?:ment)?/ledger|(ledger-[\\w-]+))(?: --tail[ =]\\d+)?', (s, m) => {
        const c = s.cluster, p = m[1] ? c.pods.find(x => x.name === m[1]) : c.pods.find(x => x.status === 'Running');
        if (!p) return m[1] ? notFound('pods', m[1]) : bad('error: (simulator) ledger ka koi chalta Pod nahi hai');
        if (p.status === 'Pending') return bad(`Error from server (BadRequest): container "ledger" in pod "${p.name}" is waiting to start: ContainerCreating`);
        return `ledger ${rwVersion(c.sets.find(x => x.name === p.rs).spec)} start: WAL /wal/ledger.wal`;
      }),
      remote('(?:deploy(?:ment)?/ledger|ledger-[\\w-]+)', 'grep start /wal/ledger\\.wal', s => rwWal(s.cluster).join('\n')),
      remote('(?:deploy(?:ment)?/ledger|ledger-[\\w-]+)', 'head(?: -n)? -?3 /wal/ledger\\.wal', () => WAL_V1.join('\n')),
    ],
    writes: (install, sync) => [
      rule('patch (?:pvc|persistentvolumeclaims?)[ /]ledger-wal .+', s => bad(`The PersistentVolumeClaim "ledger-wal" is invalid: spec: Forbidden: spec is immutable after creation except resources.requests and volumeAttributesClassName for bound claims
@@ -1,6 +1,6 @@
 {
  "AccessModes": [
-  "ReadWriteOncePod"
+  "ReadWriteOnce"
  ],
  "Selector": null,
  "Resources": {
`)),
      rule('delete (?:pvc|persistentvolumeclaims?)[ /]ledger-wal', () => bad('(simulator ne roka) ledger-wal mein ledger ka saara WAL data hai. PVC delete = data gaya. Asli incident mein yeh kabhi mat karna.')),
      rule('delete (?:pod|po)[ /](ledger-[\\w-]+)', (s, m) => {
        const c = s.cluster, p = c.pods.find(x => x.name === m[1]);
        if (!p) return notFound('pods', m[1]);
        if (p.status === 'Pending') { p.name = p.rs + '-' + (p.name.endsWith(RW_PENDING[0]) ? RW_PENDING[1] : podSuffix(p.name + 'x')); p.age = '6s'; }
        else if (c.want) {
          // Race: purana Pod gaya, Pending wala naya Pod volume pehle le gaya (kind capture). Strategy wahi hai — agli release phir atkegi.
          const n = rwPend(c); c.history.push(c.live); c.live = c.want; c.want = null; c.rolled = true; c.lucky = true; c.fresh = true;
          c.pods = [rwRunning(n.rs, n.name.split('-').pop(), '21s', '10.244.1.35')];
        } else p.name = p.rs + '-' + podSuffix(p.name + 'x');
        s.cluster.fixedAt = s.history.length;
        return `pod "${m[1]}" deleted from payments namespace`;
      }),
    ],
    goal: 'Ledger ki v2 release poori karo. Volume ledger-wal ReadWriteOncePod hi rahe (ek waqt par ek hi likhne wala), aur WAL ka data bacha rahe. Agli release bhi bina atke chale. File ledger.yaml hai.',
    tasks: [seen('Pending Pod ka event padho: naya Pod kahan kyun nahi ja raha?', 'rwop'),
      seen('Volume (PVC) dekho: access mode kya hai, aur kaun use kar raha hai?', 'pvc'),
      after('Fix ke baad rollout status: v2 chal raha hai, aur strategy aisi ki agli release bhi na atke.', 'done', rwOK)],
    solution: ['kubectl get pods', 'kubectl describe pod ' + RW_V2 + '-' + RW_PENDING[0], 'kubectl describe pvc ledger-wal',
      edit(rwFile, '    type: RollingUpdate\n    rollingUpdate:\n      maxSurge: 25%\n      maxUnavailable: 25%\n', '    type: Recreate\n'), 'kubectl apply -f ledger.yaml',
      'kubectl rollout status deploy/ledger'],
    why: ['Purana v1 Pod chal raha hai. Naya v2 Pod Pending hai.',
      'Scheduler: volume ReadWriteOncePod hai, aur koi aur Pod use pakde hai. Isliye naya Pod kisi node par nahi gaya.',
      'Access Modes RWOP. Used By mein dono Pods hain: purana use pakde hai, naya intezaar mein.',
      'Recreate: pehle purana Pod band, volume khaali, phir naya Pod. rollingUpdate wala hissa bhi hatana padta hai, warna API mana karti hai.',
      'Deployment nayi strategy ke saath rollout dobara chalata hai.',
      'Rollout poora. v2 chal raha hai, WAL wahi hai.'],
    hints: ['Pending Pod ko describe karo. Scheduler har node ke baare mein wajah likhta hai. Phir PVC ko describe karo: access mode aur Used By dekho.',
      'RollingUpdate pehle naya Pod banata hai, phir purana hatata hai. ReadWriteOncePod mein do Pods ek saath volume nahi le sakte. Strategy Recreate karo (rollingUpdate block hata ke).'],
    cause: 'Pichhle mahine do ledger Pods ne ek hi WAL file mein ek saath likha tha. Isliye team ne volume ReadWriteOncePod kiya: ek waqt par sirf ek Pod. Par Deployment abhi bhi RollingUpdate par tha. RollingUpdate pehle naya Pod chalata hai, phir purana band karta hai. Naya Pod volume ka intezaar karta raha, purana use chhod hi nahi raha tha. Rollout deadline par ruk gaya.',
    successText: 'Ledger v2 par hai, WAL ka data wahi hai. Agli release bhi Recreate se chalegi.<br>Agli baar: ek-likhne-wale volume ke saath Deployment ho, toh strategy Recreate rakho (ya StatefulSet).',
  });

  // ───────────────────────── 28. inc-big-configmap ─────────────────────────
  // fraud-rules ConfigMap: v1 (2,200 rules) client-side apply se bani thi, raat ko kubectl edit se hotfix (R99001) juda.
  // CI ki v2 file 5,200 rules (~306 KB) ki hai: last-applied annotation 256 KiB se badi.
  const RULE = i => `R${String(i).padStart(5, '0')} ${i % 3 ? 'block' : 'review'} card_bin=${[411111, 438857, 512345, 601100, 352800, 371449, 400022, 450875][i % 8]} amount_gt=${(i * 37) % 90000 + 1000} country=${i % 5 ? 'IN' : 'XX'}`;
  const HOTFIX = 'R99001 block card_bin=438857 amount_gt=0 country=* # raat ka hotfix';
  const CUT = n => `(simulator: baaki ${n.toLocaleString('en-IN')} rules yahan chhoti ki)`;
  const rulesHead = (count, indent) => [HOTFIX, RULE(1), RULE(2), RULE(3), CUT(count - 4), RULE(count)].map(l => indent + l).join('\n');
  const RULES_FILE = `# rules-builder (CI) ne banayi: 5,201 rules, 306 KB
apiVersion: v1
kind: ConfigMap
metadata:
  name: fraud-rules
  namespace: payments
data:
  version.txt: v2
  rules.txt: |
${rulesHead(5200, '    ')}
`;
  const DEPLOY_SH = `#!/usr/bin/env bash
# CI ka deploy step: nayi fraud rules cluster par lagao
set -e
kubectl apply -f fraud-rules.yaml
`;
  const TOO_LONG = 'The ConfigMap "fraud-rules" is invalid: metadata.annotations: Too long: may not be more than 262144 bytes';
  const MISSING_ANN = "Warning: resource configmaps/fraud-rules is missing the kubectl.kubernetes.io/last-applied-configuration annotation which is required by kubectl apply. kubectl apply should only be used on resources created declaratively by either kubectl create --save-config or kubectl apply. The missing annotation will be patched automatically.";
  const CONFLICT = mgr => `error: Apply failed with 1 conflict: conflict with "${mgr}" using v1: .data.rules.txt
Please review the fields above--they currently have other managers. Here
are the ways you can resolve this warning:
* If you intend to manage all of these fields, please re-run the apply
  command with the \`--force-conflicts\` flag.
* If you do not intend to manage all of the fields, please edit your
  manifest to remove references to the fields that should keep their
  current managers.
* You may co-own fields by updating your manifest to match the existing
  value; in this case, you'll become the manager if the other manager(s)
  stop managing the field (remove it from their configuration).
See https://kubernetes.io/docs/reference/using-api/server-side-apply/#conflicts`;
  // Annotation pehle hata diya → kubectl client-side ownership migrate nahi kar paata → version.txt bhi conflict (kind 2026-12-07)
  const CONFLICT2 = CONFLICT('kubectl-edit').replace('error: Apply failed with 1 conflict: conflict with "kubectl-edit" using v1: .data.rules.txt',
    'error: Apply failed with 2 conflicts: conflicts with "kubectl-client-side-apply" using v1:\n- .data.version.txt\nconflicts with "kubectl-edit" using v1:\n- .data.rules.txt');
  const UID = '26661089-a046-4802-b38b-53ca7712d777';

  // kubectl ki ek line chalao (terminal se ya deploy.sh se). Lautaata hai { ok, out }.
  function cmKubectl(s, args) {
    const c = s.cluster, ok = out => ({ ok: true, out }), fail = out => ({ ok: false, out });
    const a = args.filter(x => !/^(-n|--namespace)$/.test(x) && x !== 'payments' && !/^--namespace=payments$/.test(x));
    const verb = a[0];
    const fIdx = a.findIndex(x => x === '-f' || x === '--filename');
    const file = fIdx >= 0 ? a[fIdx + 1] : (a.find(x => /^(-f|--filename)=/.test(x)) || '').split('=').slice(1).join('=') || null;
    const flag = name => a.some(x => x === '--' + name || x === '--' + name + '=true');
    const known = new Set(['-f', '--filename', file, '--server-side', '--server-side=true', '--force-conflicts', '--force-conflicts=true', '--dry-run=server', '--dry-run=client']);
    const unknown = a.slice(1).find(x => !known.has(x) && !/^(-f|--filename)=/.test(x));
    if (verb === 'apply' || verb === 'replace' || verb === 'create') {
      if (!file) return fail('error: must specify one of -f and -k');
      if (unknown) return fail(`error: unknown flag: ${unknown}\nSee 'kubectl ${verb} --help' for usage.`);
      const name = file.replace(/^\.\//, '');
      if (name === 'deploy.sh') return fail('error: error parsing deploy.sh: error converting YAML to JSON — yeh shell script hai, manifest nahi. Chalane ke liye: ./deploy.sh');
      if (name !== 'fraud-rules.yaml') return fail(`error: the path "${name}" does not exist`);
      const dry = a.includes('--dry-run=server') ? ' (server dry run)' : a.includes('--dry-run=client') ? ' (dry run)' : '';
      const commit = fn => { if (!dry) { fn(); s.cluster.fixedAt = s.history.length; } };
      if (verb === 'create') {
        if (!c.deleted) return fail('Error from server (AlreadyExists): error when creating "fraud-rules.yaml": configmaps "fraud-rules" already exists');
        commit(() => Object.assign(c, { deleted: false, recreated: true, version: 'v2', annotation: false, owner: null, migrated: true, age: '3s' }));
        return ok('configmap/fraud-rules created' + dry);
      }
      if (verb === 'replace') {
        if (c.deleted) return fail('Error from server (NotFound): error when replacing "fraud-rules.yaml": configmaps "fraud-rules" not found');
        commit(() => Object.assign(c, { version: 'v2', annotation: false, owner: null, migrated: true }));
        return ok('configmap/fraud-rules replaced' + dry);
      }
      if (flag('server-side')) {
        if (!c.deleted && c.owner === 'kubectl-edit' && !flag('force-conflicts')) { record(s, 'conflict'); return fail(c.annotation || c.migrated ? CONFLICT('kubectl-edit') : CONFLICT2); }
        commit(() => Object.assign(c, c.deleted ? { deleted: false, recreated: true, age: '3s' } : {}, { version: 'v2', annotation: false, owner: null, migrated: true }));
        return ok('configmap/fraud-rules serverside-applied' + dry);
      }
      // Client-side apply: 306 KB ki file annotation mein nahi samaati — create ho ya update.
      record(s, 'too-long');
      return fail((c.deleted || c.annotation ? '' : MISSING_ANN + '\n') + TOO_LONG);
    }
    if (verb === 'delete' && /^(cm|configmaps?)$/.test(a[1] || '') && a[2] === 'fraud-rules' || verb === 'delete' && /^(cm|configmaps?)\/fraud-rules$/.test(a[1] || '')) {
      // Prod mein delete + create ka gap: us beech shuru hone wale Pods ConfigMap na milne par atakte hain. Lab mein UID check pakadta hai.
      return fail('(simulator ne roka) fraud-rules delete karte hi, us beech shuru hone wala har naya fraud-check Pod ConfigMap na milne par atak jaata hai. Prod mein delete + create mat karo. Bina delete kiye raasta dhoondho.');
    }
    return null;
  }

  const deployText = s => (s.edited && s.edited['deploy.sh'] != null ? s.edited['deploy.sh'] : DEPLOY_SH);
  // CI ke liye theek: server-side apply ya replace (dono annotation nahi banate).
  const deployFixed = s => deployText(s).split('\n').some(l => /^\s*kubectl\b/.test(l) &&
    (/\sapply\b.*--server-side(=true)?(\s|$)/.test(l) || /\sreplace\b/.test(l)) && !/--dry-run/.test(l));
  const cmOK = c => !c.deleted && !c.recreated && c.version === 'v2';

  function runDeploy(s) {
    const lines = deployText(s).split('\n'), out = [];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line || line.startsWith('#') || /^set -[eux]+$/.test(line) || /^cd /.test(line)) continue;
      const toks = words(line);
      if (toks[0] !== 'kubectl') { out.push(`deploy.sh: line ${i + 1}: (simulator) is script mein sirf kubectl lines chalti hain`); return out.join('\n'); }
      const r = cmKubectl(s, toks.slice(1));
      if (!r) { out.push(`deploy.sh: line ${i + 1}: (simulator) yeh kubectl command is mission mein nahi chalti: ${line}`); return out.join('\n'); }
      out.push(r.out);
      if (!r.ok) return out.join('\n');   // set -e: pehli galti par CI ruk jaata hai
    }
    s.cluster.deployOK = cmOK(s.cluster) && deployFixed(s);
    return out.join('\n');
  }

  const cmDescribe = c => {
    const n = c.version === 'v2' ? 5200 : 2200;
    return `Name:         fraud-rules
Namespace:    payments
Labels:       <none>
Annotations:  <none>

Data
====
rules.txt:
----
${rulesHead(n, '')}


version.txt:
----
${c.version}


BinaryData
====

Events:  <none>`;
  };
  const cmYaml = c => {
    const n = c.version === 'v2' ? 5200 : 2200;
    const ann = c.annotation ? `  annotations:
    kubectl.kubernetes.io/last-applied-configuration: |
      {"apiVersion":"v1","data":{"rules.txt":"R00001 block card_bin=438857 amount_gt=1037 country=IN\\nR00002 block card_bin=512345 amount_gt=1074 country=IN\\n ... (simulator: 126 KB ki ek hi line, chhoti ki)
` : '';
    return `apiVersion: v1
data:
  rules.txt: |
${rulesHead(n, '    ')}
  version.txt: ${c.version}
kind: ConfigMap
metadata:
${ann}  creationTimestamp: "${c.recreated ? '2026-12-07T15:37:23Z' : '2026-10-27T09:12:40Z'}"
  name: fraud-rules
  namespace: payments
  resourceVersion: "${c.version === 'v2' ? 416402 : 416367}"
  uid: ${c.recreated ? '8c0d3f52-91a7-4f0e-b6d1-2f3e7a9c5b14' : UID}`;
  };
  const gone = s => s.cluster.deleted ? bad('Error from server (NotFound): configmaps "fraud-rules" not found') : null;
  const hotfixSeen = (s, out) => /R99001/.test(out) ? record(s, 'hotfix', out) : out;

  const bigFiles = {
    'deploy.sh': { editable: true, content: DEPLOY_SH, desc: 'CI ka deploy step', noApplyTip: true, saveTip: 'Chalane ke liye: ./deploy.sh',
      apply: s => runDeploy(s) },
    'fraud-rules.yaml': { content: RULES_FILE, desc: 'CI ne banayi fraud rules (v2)', apply: () => '' },
  };
  const bigTasks = [seen('./deploy.sh chalao: CI kyun fail ho raha hai?', 'too-long'),
    seen('Raat ka hotfix (R99001) nayi file mein hai? Dekho.', 'hotfix'),
    // after() nahi: ./deploy.sh ek hi command mein fix bhi karta hai aur saboot bhi deta hai.
    { text: 'deploy.sh theek karo aur chalao: v2 cluster par, wahi ConfigMap.', check: s => cmOK(s.cluster) && s.cluster.deployOK === true && deployFixed(s) }];
  const bigMission = {
    type: 'terminal', title: '🖥️ Terminal mein jaanch', namespace: 'payments',
    goal: 'CI ka deploy step (deploy.sh) theek karo, taaki fraud-rules v2 cluster par lage. Raat ka hotfix bacha rahe, aur ConfigMap delete mat karo. Files: deploy.sh, fraud-rules.yaml.',
    cluster: { pods: [], evidence: {}, fixedAt: null, version: 'v1', annotation: true, owner: 'kubectl-edit', deleted: false, recreated: false, age: '41d' },
    files: bigFiles,
    responses: [
      rule('((?:apply|replace|create) .+)', (s, m) => {
        const r = cmKubectl(s, words(m[1] || ''));
        return r ? (r.ok ? r.out : bad(r.out)) : bad('error: (simulator) yeh command is mission mein nahi chalti');
      }),
      rule('(delete .+)', (s, m) => {
        const r = cmKubectl(s, words(m[1] || ''));
        return r ? (r.ok ? r.out : bad(r.out)) : bad('(simulator) Is mission mein sirf ConfigMap fraud-rules hai.');
      }),
      rule('annotate (?:cm|configmaps?)[ /]fraud-rules kubectl\\.kubernetes\\.io/last-applied-configuration-', s => {
        if (gone(s)) return gone(s);
        s.cluster.annotation = false;
        return 'configmap/fraud-rules annotated';
      }),
      rule('get (?:cm|configmaps?)', s => s.cluster.deleted
        ? 'NAME               DATA   AGE\nkube-root-ca.crt   1      41d'
        : `NAME               DATA   AGE\nfraud-rules        2      ${s.cluster.recreated ? '3s' : '41d'}\nkube-root-ca.crt   1      41d`),
      rule('get (?:cm|configmaps?)[ /]fraud-rules', s => gone(s) || `NAME          DATA   AGE\nfraud-rules   2      ${s.cluster.recreated ? '3s' : '41d'}`),
      rule('get (?:cm|configmaps?)[ /]fraud-rules (?:-o[ =]?|--output[ =])yaml', s => gone(s) || cmYaml(s.cluster)),
      rule("get (?:cm|configmaps?)[ /]fraud-rules -o[ =]?jsonpath=['\"]?\\{\\.data\\.version\\\\?\\.txt\\}['\"]?", s => gone(s) || s.cluster.version),
      rule('describe (?:cm|configmaps?)[ /]fraud-rules', s => gone(s) || cmDescribe(s.cluster)),
      raw(/^cat (?:\.\/)?fraud-rules\.yaml$/, s => hotfixSeen(s, RULES_FILE.trimEnd())),
      raw(/^cat (?:\.\/)?deploy\.sh$/, s => deployText(s).trimEnd()),
      rule('get (?:po|pods?)', () => 'No resources found in payments namespace.'),
    ],
    tasks: bigTasks, success: KG.allOf(bigTasks),
    hints: ['Error ka shabd "metadata.annotations" hai, data nahi. kubectl apply poori file ki copy ek annotation mein rakhta hai. Kya aisa apply hai jo yeh copy nahi rakhta?',
      'kubectl apply --server-side annotation nahi banata. Conflict aaye toh dekho kisne field badli thi. Uska badlaav nayi file mein hai, toh --force-conflicts se aage badho. Phir deploy.sh mein bhi wahi command likho.'],
    solution: ['./deploy.sh', 'cat fraud-rules.yaml', 'kubectl apply --server-side -f fraud-rules.yaml',
      'kubectl apply --server-side --force-conflicts -f fraud-rules.yaml',
      edit('deploy.sh', 'kubectl apply -f fraud-rules.yaml', 'kubectl apply --server-side -f fraud-rules.yaml'), './deploy.sh'],
    why: ['CI wala step chalaya. Error: metadata.annotations 262144 bytes (256 KiB) se bada. Data nahi, annotation.',
      'File mein sabse upar R99001 hai: raat ka hotfix nayi file mein pehle se hai.',
      'Server-side apply annotation nahi banata. Par rules.txt ka ek aur maalik hai: kubectl-edit (raat ka hotfix).',
      'Hotfix nayi file mein hai, isliye --force-conflicts safe hai. Ab rules.txt ka maalik CI ka apply hai. Purani badi annotation bhi hat gayi.',
      'CI ko bhi server-side apply chahiye, warna agli release phir fail hogi.',
      'CI ka step chal gaya: serverside-applied. Force ki zaroorat nahi, kyunki ab field CI ki hai.'],
    cause: 'kubectl apply (client-side) poori file ki copy kubectl.kubernetes.io/last-applied-configuration annotation mein rakhta hai. Saari annotations milkar 256 KiB tak hi ho sakti hain. Rules 306 KB ki ho gayi, isliye apply fail hua. Server-side apply yeh copy nahi rakhta. Raat ko kubectl edit se rules.txt badla gaya tha, isliye server-side apply ne pehle conflict bataya.',
    successText: 'fraud-rules v2 cluster par hai, hotfix ke saath. CI ab server-side apply chalata hai.<br>Agli baar: error mein "metadata.annotations: Too long" dikhe, toh client-side apply ki copy hi dikkat hai.',
  };

  // ───────────────────────── 26. inc-liveness-db ─────────────────────────
  const lvFile = 'pay-api.yaml';
  const lvSource = `apiVersion: apps/v1
kind: Deployment
metadata:
  name: pay-api
  namespace: payments
spec:
  replicas: 2
  selector:
    matchLabels:
      app: pay-api
  template:
    metadata:
      labels:
        app: pay-api
    spec:
      containers:
      - name: pay-api
        image: python:3.12-alpine
        command: ["python3", "-u", "/app/app.py"]
        ports:
        - containerPort: 8080
        livenessProbe:
          httpGet:
            path: /health
            port: 8080
          initialDelaySeconds: 50
          periodSeconds: 5
          failureThreshold: 3
        readinessProbe:
          httpGet:
            path: /health
            port: 8080
          periodSeconds: 5
        volumeMounts:
        - name: app
          mountPath: /app
      volumes:
      - name: app
        configMap:
          name: pay-api-code
`;
  const APP_PY = `import http.server, os, signal, socket, threading, time
START = time.time()
WARM = int(os.environ.get("WARMUP_SECONDS", "45"))
DB = os.environ.get("DB_ADDR", "db:5432")

def warm():
    return time.time() - START >= WARM

def db_ok():
    host, port = DB.split(":")
    try:
        socket.create_connection((host, int(port)), timeout=1).close()
        return True
    except OSError:
        return False

class H(http.server.BaseHTTPRequestHandler):
    def reply(self, code, msg):
        body = (msg + "\\n").encode()
        self.send_response(code)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/livez":
            return self.reply(200, "alive")
        if not warm():
            return self.reply(503, "cache warm-up chal raha")
        if not db_ok():
            print("health: DB se connect nahi hua", flush=True)
            return self.reply(503, "db down")
        if self.path == "/health":
            return self.reply(200, "ok")
        return self.reply(200, "payment ok")

    def log_message(self, *args):
        pass

def announce():
    time.sleep(WARM)
    print("cache warm-up poora: payments ready", flush=True)

signal.signal(signal.SIGTERM, lambda *a: os._exit(0))
print(f"pay-api v3 start: cache warm-up {WARM}s", flush=True)
threading.Thread(target=announce, daemon=True).start()
http.server.ThreadingHTTPServer(("", 8080), H).serve_forever()`;
  const DRILL_SH = `#!/usr/bin/env bash
# DB failover drill: DB kuch second band (default 30), phir wapas.
# Har 2 second client se payment try. Batata hai payments kitni der band rahe aur pay-api kitni baar restart hua.
DOWN=\${1:-30}
kubectl scale deploy db --replicas=0
# ... DB wapas: kubectl scale deploy db --replicas=1
`;
  const LV_START = 'pay-api v3 start: cache warm-up 45s', LV_WARM = 'cache warm-up poora: payments ready', LV_DBFAIL = 'health: DB se connect nahi hua';
  const lvC0 = spec => spec.containers[0];
  // Probe kis cheez par tika hai: 'db' = DB band → fail; 'live' = sirf process; null = probe hi nahi.
  const probeKind = pr => !pr ? null : pr.httpGet ? (pr.httpGet.path === '/livez' ? 'live' : 'db') : pr.tcpSocket ? 'live' : 'other';
  const lvMode = spec => { const c = lvC0(spec); return { live: probeKind(c.livenessProbe), ready: probeKind(c.readinessProbe), lp: c.livenessProbe || {}, rp: c.readinessProbe }; };
  const lvOK = c => { if (c.deleted || (c.manifest.spec.replicas ?? 1) !== 2) return false; const m = lvMode(podSpec(c.manifest)); return m.live === 'live' && m.ready === 'db'; };
  const LV_KEY = (() => { const d = KG.yaml.parse(lvSource); return canon(d.spec.template.spec); })();
  const LV_FIX = (() => { const d = KG.yaml.parse(lvSource); d.spec.template.spec.containers[0].livenessProbe.httpGet.path = '/livez'; return canon(d.spec.template.spec); })();
  const lvPod = (rs, suffix, node, ip, age, restarts) => ({ name: rs + '-' + suffix, labels: { app: 'pay-api' }, ready: '1/1', status: 'Running', restarts, age, ip, node, rs, rc: parseInt(restarts) || 0 });
  const LV_SIDE = [
    { name: 'client', labels: { run: 'client' }, ready: '1/1', status: 'Running', restarts: 0, age: '2m4s', ip: '10.244.1.44', node: 'gurukul-worker', side: true,
      spec: { containers: [{ name: 'client', image: 'curlimages/curl:8.11.1', command: ['sleep', 'infinity'] }] } },
    { name: 'db-675ff84697-gkplk', labels: { app: 'db' }, ready: '1/1', status: 'Running', restarts: 0, age: '40s', ip: '10.244.2.114', node: 'gurukul-worker2', side: true, owner: 'ReplicaSet/db-675ff84697',
      spec: { terminationGracePeriodSeconds: 1, containers: [{ name: 'db', image: 'python:3.12-alpine', command: ['python3', '-m', 'http.server', '5432'] }] } },
  ];
  function lvSync(c, verb) {
    const spec = podSpec(c.manifest), key = canon(spec) + '|' + (verb === 'restart' ? ++c.restarts : c.restarts);
    if (verb === 'initial' || key === c.key) return;
    c.key = key; c.rolled = true; c.fresh = true; c.drilled = 0;
    const rs = key === LV_FIX + '|0' ? 'pay-api-5b75464b68' : 'pay-api-' + rsHash(key).slice(0, 10);
    const sfx = rs === 'pay-api-5b75464b68' ? ['b89b5', 'mkwfr'] : [podSuffix(rs + 'a'), podSuffix(rs + 'b')];
    c.oldRS = c.rs; c.rs = rs;
    c.pods = [lvPod(rs, sfx[0], 'gurukul-worker2', '10.244.2.122', '52s', 0), lvPod(rs, sfx[1], 'gurukul-worker', '10.244.1.47', '1m43s', 0)];
    for (const p of c.pods) { p.log = [LV_START, LV_WARM]; p.prev = null; p.lastEvents = null; }
    // readiness warm-up nahi dekhta → rollout turant "poora", par naye Pods abhi thande hain
    c.cold = lvMode(spec).ready === 'db' ? 0 : 6;
  }
  // Drill ka nateeja. Jahan kind par chala, wahi number (out-l, out-l2); baaki usi hisaab se.
  function lvDrill(c, down) {
    const m = lvMode(podSpec(c.manifest)), lp = m.lp;
    const before = c.pods.map(p => p.rc), period = lp.periodSeconds ?? 10, thr = lp.failureThreshold ?? 3, delay = lp.initialDelaySeconds ?? 0;
    let kills = 0, band = down + 1;
    if (m.live === 'db') {
      // DB band hone ke ~(thr-1)*period second baad liveness container maarta hai. Naya container: initialDelay, phir wahi probe.
      const fail = (thr - 1) * period + 1;
      if (fail < down) {
        kills = 1; let up = fail + 1;
        while (up + delay + fail < down) { up += delay + fail + 1; kills++; }
        band = Math.max(down + 1, up + 45 + 1);   // har naye container ko 45s cache warm-up
      }
      // kind par naape hue (out-l, out-l2): thr 3 + 30s → 57s; thr 10 + 90s → 96s; thr 3 + 90s → 118s
      if (kills && thr === 3 && period === 5 && delay === 50 && down === 30) band = 57;
      if (kills && thr === 10 && period === 5 && delay === 50 && down === 90) band = 96;
      if (kills && thr === 3 && period === 5 && delay === 50 && down === 90) band = 118;   // out-l2: 2 restart
    }
    c.pods.forEach((p, i) => {
      // drill ~1.5–2 minute ki hai: Pods ki umar badhti hai (kind out-l: 3m18s / 4m9s, out-l2: 3m3s)
      p.age = p.rs === 'pay-api-bdd55bd88' ? '3m3s' : i ? '3m18s' : '4m9s';
      if (kills) {
        p.prev = [...p.log, ...Array(10).fill(LV_DBFAIL)]; p.log = [LV_START, LV_WARM];
        p.rc += kills; p.restarts = `${p.rc} (${i ? '59s' : '54s'} ago)`; p.killedAt = true;
      } else if (m.ready === 'db' || m.live === 'db') { p.log = [...p.log, ...Array(Math.round(down / 3)).fill(LV_DBFAIL)]; p.readyFails = m.ready === 'db'; }
    });
    return ['DB band (failover shuru)...', `DB wapas aaya (${down + 1}s).`, `Payments band rahe: ${band}s (DB sirf ${down}s band tha).`,
      `pay-api restarts: pehle [ ${before.join(' ')} ] ab [ ${c.pods.map(p => p.rc).join(' ')} ]`].join('\n');
  }
  const lvAll = c => [...LV_SIDE, ...c.pods].sort((a, b) => a.name < b.name ? -1 : 1);
  const LV_KILLED_EVENTS = (p, i) => {
    const ip = p.ip, ago = i ? '60s' : '55s';
    return [['Normal', 'Scheduled', '2m4s', 'default-scheduler', `Successfully assigned payments/${p.name} to ${p.node}`],
      ['Normal', 'Pulled', `${i ? '59s' : '54s'} (x2 over 2m4s)`, 'kubelet', 'spec.containers{pay-api}: Container image "python:3.12-alpine" already present on machine and can be accessed by the pod'],
      ['Normal', 'Created', `${i ? '59s' : '54s'} (x2 over 2m4s)`, 'kubelet', 'spec.containers{pay-api}: Container created'],
      ['Normal', 'Started', `${i ? '59s' : '54s'} (x2 over 2m3s)`, 'kubelet', 'spec.containers{pay-api}: Container started'],
      ['Warning', 'Unhealthy', `${i ? '59s' : '54s'} (x3 over 2m3s)`, 'kubelet', `spec.containers{pay-api}: Readiness probe failed: Get "http://${ip}:8080/health": dial tcp ${ip}:8080: connect: connection refused`],
      ['Warning', 'Unhealthy', `${i ? '59s' : '54s'} (x3 over 64s)`, 'kubelet', 'spec.containers{pay-api}: Liveness probe failed: HTTP probe failed with statuscode: 503'],
      ['Normal', 'Killing', i ? '59s' : '54s', 'kubelet', 'spec.containers{pay-api}: Container pay-api failed liveness probe, will be restarted'],
      ['Warning', 'Unhealthy', `${i ? '28s' : '33s'} (x19 over 118s)`, 'kubelet', 'spec.containers{pay-api}: Readiness probe failed: HTTP probe failed with statuscode: 503']];
  };
  const lvSeen = (s, out) => { if (/failed liveness probe, will be restarted/.test(out)) record(s, 'killed', out); };
  const lvMission = controllerMission({
    file: lvFile, source: lvSource, nodeAge: '3d20h',
    cluster: { restarts: 0, key: LV_KEY + '|0', rs: 'pay-api-bdd55bd88', oldRS: null, cold: 0,
      pods: [Object.assign(lvPod('pay-api-bdd55bd88', '6hppz', 'gurukul-worker', '10.244.1.43', '2m4s', '1 (54s ago)'), { log: [LV_START, LV_WARM], prev: [LV_START, LV_WARM, ...Array(10).fill(LV_DBFAIL)], killedAt: true }),
        Object.assign(lvPod('pay-api-bdd55bd88', '8lc7n', 'gurukul-worker2', '10.244.2.112', '2m4s', '1 (59s ago)'), { log: [LV_START, LV_WARM], prev: [LV_START, LV_WARM, ...Array(10).fill(LV_DBFAIL)], killedAt: true })] },
    sync: lvSync,
    status: c => ({ readyReplicas: 2, availableReplicas: 2, updatedReplicas: 2 }),
    age: () => '2m4s',
    specFor: (c, p) => p.side ? p.spec : podSpec(c.manifest),
    podOptions: (c, p) => p.side ? { owner: p.owner || null } : {
      owner: 'ReplicaSet/' + p.rs, kapi: p.rs === 'pay-api-bdd55bd88' ? 'kube-api-access-l759s' : 'kube-api-access-68qgp',
      started: p.rs === 'pay-api-bdd55bd88' ? 'Mon, 07 Dec 2026 15:36:35 +0000' : undefined,
      stateStarted: p.killedAt ? 'Mon, 07 Dec 2026 15:37:45 +0000' : undefined,
      lastState: p.killedAt ? ['    Last State:\tTerminated', '      Reason:\tCompleted', '      Exit Code:\t0', '      Started:\tMon, 07 Dec 2026 15:36:36 +0000', '      Finished:\tMon, 07 Dec 2026 15:37:45 +0000'] : null,
      // drill ke baad (fix wala Pod): readiness 503 aata hai, par Killing nahi (kind out-l2)
      events: p.killedAt ? LV_KILLED_EVENTS(p, c.pods.indexOf(p)) : [...podEvents(p.name, p.node, podSpec(c.manifest), { age: p.age, started: p.age }),
        ...(p.readyFails ? [['Warning', 'Unhealthy', p.age, 'kubelet', `spec.containers{pay-api}: Readiness probe failed: Get "http://${p.ip}:8080/health": dial tcp ${p.ip}:8080: connect: connection refused`],
          ['Warning', 'Unhealthy', `13s (x16 over ${p.age})`, 'kubelet', 'spec.containers{pay-api}: Readiness probe failed: HTTP probe failed with statuscode: 503']] : [])] },
    podEvidence: lvSeen,
    describe: (d, c) => describeDeploy(d, { status: { updated: 2, total: 2, available: 2, unavailable: 0 }, newRS: c.rs,
      oldRS: c.oldRS ? c.oldRS + ' (0/0 replicas created)' : '<none>',
      events: c.rolled ? [['Normal', 'ScalingReplicaSet', '1m43s', 'deployment-controller', `Scaled up replica set ${c.rs} from 0 to 1`],
        ['Normal', 'ScalingReplicaSet', '52s', 'deployment-controller', `Scaled down replica set ${c.oldRS} from 2 to 0`]]
        : [['Normal', 'ScalingReplicaSet', '2m4s', 'deployment-controller', 'Scaled up replica set pay-api-bdd55bd88 from 0 to 2']] }),
    files: { 'db-failover.sh': { content: DRILL_SH, desc: 'DB failover drill: DB 30s (ya jitna do) band, phir wapas', apply: (s, a, b, args) => {
      const down = Math.max(10, Math.min(300, parseInt((args || [])[0]) || 30)), out = lvDrill(s.cluster, down);
      if (down >= 90 && /pehle \[ (.*) \] ab \[ \1 \]/.test(out)) record(s, 'drill90', out);
      return out;
    } } },
    preReads: [rule('get (?:pods?|po)( -o wide)?', (s, m) => {
      const c = s.cluster, wide = !!m[1];
      const rows = lvAll(c).map(p => [p.name, p.ready, p.status, p.restarts, p.age, ...(wide ? [p.ip, p.node, '<none>', '<none>'] : [])]);
      return tbl([['NAME', 'READY', 'STATUS', 'RESTARTS', 'AGE', ...(wide ? ['IP', 'NODE', 'NOMINATED NODE', 'READINESS GATES'] : [])], ...rows]);
    })],
    reads: [
      rolloutView(dep, 'pay-api', c => ({ lines: 'deployment "pay-api" successfully rolled out',
        progress: !c.fresh ? undefined : (c.fresh = false) || 'Waiting for deployment "pay-api" rollout to finish: 1 out of 2 new replicas have been updated...\nWaiting for deployment "pay-api" rollout to finish: 1 old replicas are pending termination...' })),
      rule('logs (?:pod/)?(pay-api-[\\w-]+|deploy(?:ment)?/pay-api)((?: --previous| -p| --tail[ =]\\d+)*)', (s, m) => {
        const c = s.cluster, p = /^deploy/.test(m[1]) ? c.pods[0] : c.pods.find(x => x.name === m[1]);
        if (!p) return notFound('pods', m[1]);
        if (/--previous|-p\b/.test(m[2] || '')) {
          if (!p.prev) return bad(`Error from server (BadRequest): previous terminated container "pay-api" in pod "${p.name}" not found`);
          const out = p.prev.join('\n'); record(s, 'healthdb', out); return tailOf(out, m);
        }
        return tailOf(p.log.join('\n'), m);
      }),
      raw(/^cat app\.py$/, s => { record(s, 'healthdb'); return APP_PY; }),
      raw(/^kubectl(?: -n payments)? get (?:cm|configmaps?)[ /]pay-api-code -o[ =]?yaml$/, s => { record(s, 'healthdb'); return `apiVersion: v1
data:
  app.py: |
${APP_PY.split('\n').map(l => l ? '    ' + l : '').join('\n')}
kind: ConfigMap
metadata:
  creationTimestamp: "2026-12-07T15:36:34Z"
  name: pay-api-code
  namespace: payments
  resourceVersion: "431977"
  uid: 7e0c6a1f-3d52-4c8e-9b0e-5f6a2d41c8b3`; }),
      remote('client', 'curl((?: -[a-zA-Z]+| -m \\d+)*) (?:http://)?pay-api(?::8080)?(/\\S*)?', (s, m) => {
        const c = s.cluster, path = m[2] || '/', head = (m[1] || '').split(' ').some(f => /^-[a-zA-Z]*i[a-zA-Z]*$/.test(f) || f === '--include');
        if (path === '/livez') return head ? 'HTTP/1.0 200 OK\nServer: BaseHTTP/0.6 Python/3.12.16\nDate: Mon, 07 Dec 2026 15:37:28 GMT\nContent-Length: 6\n\nalive' : 'alive';
        // readiness /livez ke baad: rollout "poora", par thande Pods traffic le rahe (kind out-l: WRONG readiness livez)
        if (c.cold > 0) { c.cold--; return 'cache warm-up chal raha'; }
        return path === '/health' ? 'ok' : 'payment ok';
      }),
      eventsRule(s => {
        const c = s.cluster;
        if (c.rolled) return c.pods.flatMap(p => getEvents(podEvents(p.name, p.node, podSpec(c.manifest), { age: p.age, started: p.age }), p.name));
        return c.pods.flatMap((p, i) => [[i ? '60s' : '55s', 'Normal', 'Killing', 'pod/' + p.name, 'Container pay-api failed liveness probe, will be restarted'],
          [i ? '60s' : '55s', 'Warning', 'Unhealthy', 'pod/' + p.name, 'Liveness probe failed: HTTP probe failed with statuscode: 503']]);
      }, lvSeen),
    ],
    writes: () => [
      rule('delete (?:pod|po)[ /](pay-api-[\\w-]+)', (s, m) => {
        const c = s.cluster, p = c.pods.find(x => x.name === m[1]);
        if (!p) return notFound('pods', m[1]);
        Object.assign(p, { name: p.rs + '-' + podSuffix(p.name + 'd'), age: '4s', restarts: 0, rc: 0, prev: null, killedAt: false, log: [LV_START] });
        return `pod "${m[1]}" deleted from payments namespace`;
      }),
    ],
    goal: 'DB failover mein pay-api bas utni der band ho jitni der DB band hai. Pods restart na hon. Par agar pay-api ka process atak jaaye, toh Kubernetes use restart kare. File pay-api.yaml hai. App ka code (app.py) mat badlo.',
    tasks: [seen('Pods kyun restart hue? Pod ke Events padho.', 'killed'),
      seen('Restart se pehle wale container ke logs padho (ya app.py): /health kis cheez par tika hai?', 'healthdb'),
      after('Fix ke baad lambi drill chalao: ./db-failover.sh 90. Koi restart nahi, liveness ho, aur readiness /health par rahe.', 'drill90', lvOK)],
    solution: ['kubectl get pods', 'kubectl describe pod pay-api-bdd55bd88-6hppz', 'kubectl logs pay-api-bdd55bd88-6hppz --previous', 'cat app.py',
      edit(lvFile, '        livenessProbe:\n          httpGet:\n            path: /health\n', '        livenessProbe:\n          httpGet:\n            path: /livez\n'),
      'kubectl apply -f pay-api.yaml', 'kubectl rollout status deploy/pay-api', './db-failover.sh 90'],
    why: ['Dono pay-api Pods ka RESTARTS 1 hai. DB sirf 30s band tha, phir bhi.',
      'Events: Liveness probe /health par 503, teen baar. Phir kubelet ne container maara: "failed liveness probe, will be restarted".',
      'Pichhle container ke logs: "health: DB se connect nahi hua". Matlab /health DB check karta hai.',
      'Code: /livez hamesha 200 (process zinda hai). /health warm-up aur DB dono dekhta hai.',
      'Liveness ab /livez poochhega: "process zinda hai?". Readiness /health par hi rahe: DB band ho toh traffic roko, par Pod ko maaro mat.',
      'Naye Pods aate hain. Har Pod ka 45s warm-up, readiness tab tak traffic nahi bhejti.',
      'Rollout poora.',
      '90s ki drill: payments sirf DB jitni der band, restart 0.'],
    hints: ['RESTARTS dekho, phir Pod ko describe karo. Events mein likha hai ki kis probe ne container maara. Phir --previous se pichhle container ke logs padho.',
      'Liveness ka sawaal hai "process zinda hai?", "DB zinda hai?" nahi. app.py mein ek endpoint hai jo sirf process dekhta hai. Liveness wahan le jao, readiness /health par rehne do.'],
    cause: 'pay-api ka liveness probe /health poochhta tha, aur /health DB bhi check karta hai. DB failover mein DB 30 second band raha. Liveness 3 baar fail hua, aur kubelet ne dono Pods restart kar diye. Har naye container ko 45 second cache warm-up chahiye. Isliye DB wapas aane ke baad bhi payments band rahe: 30 second ki jagah 57 second.',
    successText: 'DB failover ab sirf DB jitna lamba hai. Pods restart nahi hote, aur process atke toh liveness use restart karega.<br>Agli baar: liveness sirf "process zinda hai?" poochhe. DB, cache jaisi baahar ki cheezein readiness mein jaati hain.',
  });

  // ───────────────────────── 27. inc-local-pv ─────────────────────────
  // fraud-cache: StatefulSet, local disk (kind ka local-path provisioner). Platform team ne gurukul-worker drain kiya (kernel patch).
  // Kind v1.37 (2026-12-07/08): Pending → "didn't match PersistentVolume's node affinity". Pending Pod (node nahi mila) PVC ko
  // nahi pakadta, isliye `delete pvc` turant hota hai. StatefulSet naya PVC banata hai, aur wahi Pod ~5s mein gurukul-worker2 par.
  // Template badlo (jaise toleration) toh Pending Pod nahi badalta: StatefulSet atke Pod ko khud nahi hatata.
  const lpFile = 'fraud-cache.yaml';
  const LP_SCRIPT = `trap 'exit 0' TERM
if [ -f /data/cache.db ]; then
  echo "disk par cache mili: $(wc -l < /data/cache.db) keys"
else
  echo "khaali disk: cache DB se dobara ban rahi"
  seq 1 5000 | sed 's/^/card:/' > /data/cache.db
  echo "cache taiyaar: 5000 keys"
fi
while true; do sleep 5 & wait $!; done`;
  const lpSource = `apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: fraud-cache
  namespace: payments
spec:
  serviceName: fraud-cache
  replicas: 1
  selector:
    matchLabels:
      app: fraud-cache
  template:
    metadata:
      labels:
        app: fraud-cache
    spec:
      terminationGracePeriodSeconds: 5
      containers:
      - name: cache
        image: busybox:1.36
        command: ["sh", "-c"]
        args:
        - |
${LP_SCRIPT.split('\n').map(l => '          ' + l).join('\n')}
        volumeMounts:
        - name: data
          mountPath: /data
  volumeClaimTemplates:
  - metadata:
      name: data
    spec:
      accessModes: ["ReadWriteOnce"]
      resources:
        requests:
          storage: 1Gi
`;
  const LP_NODE = 'gurukul-worker', LP_PVC = 'data-fraud-cache-0', LP_POD = 'fraud-cache-0';
  // Purani disk (gurukul-worker par) aur nayi disk (fix ke baad gurukul-worker2 par) — kind capture ke naam.
  const LP_PV = ['pvc-e528163d-efd6-45ff-b8ea-a9101d72e74e', 'pvc-f99704b5-08e1-4e0b-ac1d-fb7c912b6545'];
  const LP_IP = { 'gurukul-worker': '10.244.1.71', 'gurukul-worker2': '10.244.2.159' };
  const LP_SCHED = "0/3 nodes are available: 1 node(s) didn't match PersistentVolume's node affinity, 1 node(s) had untolerated taint(s), 1 node(s) were unschedulable. preemption: 0/3 nodes are available: 3 Preemption is not helpful for scheduling.";
  const LP_FRESH = ['khaali disk: cache DB se dobara ban rahi', 'cache taiyaar: 5000 keys'], LP_HIT = ['disk par cache mili: 5000 keys'];
  const LP_KEY0 = canon(KG.yaml.parse(lpSource).spec.template.spec);
  const lpRev = c => { const k = canon(podSpec(c.manifest)) + '|' + (c.restarts || 0); return k === LP_KEY0 + '|0' ? 'fraud-cache-77d7fb5b55' : 'fraud-cache-' + rsHash(k); };
  // Cordon wali toleration (ya sab kuch maanne wali "operator: Exists").
  const lpTol = spec => (spec.tolerations || []).some(t => t.key === 'node.kubernetes.io/unschedulable' || (!t.key && t.operator === 'Exists'));
  const lpPod = c => c.pods.find(p => p.name === LP_POD);
  // Scheduler: taint/cordon/selector (eligibleNodes) + disk ki Node Affinity (bound PVC). Naya PVC (WaitForFirstConsumer) Pod ke saath chalta hai.
  function lpPlace(c, spec) {
    const ok = eligibleNodes({ manifest: { kind: 'StatefulSet', spec: { template: { spec } } }, nodes: c.nodes }).map(n => n.metadata.name);
    if (c.pvc.node) return ok.includes(c.pvc.node) ? c.pvc.node : null;
    // Cordon ki toleration ho toh kind ke scheduler ne naya PVC bhi patch wale node par banaya (capture 2026-12-08).
    if (ok.includes(LP_NODE) && lpTol(spec)) return LP_NODE;
    return ok.includes('gurukul-worker2') ? 'gurukul-worker2' : ok[0] || null;
  }
  const lpRunEvents = (node, spec, age) => podEvents(LP_POD, node, spec, { age, started: age });
  // Naya Pod (StatefulSet ne banaya) — current template se.
  function lpCreate(c, age) {
    // Purana Pod gaya → Terminating PVC bhi gaya. StatefulSet naya (khaali) PVC banata hai.
    c.claimed = c.pvc.terminating;
    if (c.pvc.terminating) c.pvc = { pv: null, node: null, age: '4s', fresh: true, cache: false, terminating: false };
    const spec = KG.cloneCluster(podSpec(c.manifest));
    spec.volumes = [{ name: 'data', persistentVolumeClaim: { claimName: LP_PVC } }];
    const p = { name: LP_POD, restarts: 0, age, spec, rev: lpRev(c), events: [] };
    p.labels = { app: 'fraud-cache', 'apps.kubernetes.io/pod-index': '0', 'controller-revision-hash': p.rev, 'statefulset.kubernetes.io/pod-name': LP_POD };
    c.pods = [p];
    lpSchedule(c, p, age);
    return p;
  }
  // Pod ko node do (agar mile). Nayi disk pehli baar khaali hoti hai → cache DB se banti hai.
  function lpSchedule(c, p, age) {
    const node = lpPlace(c, p.spec);
    if (!node) {
      Object.assign(p, { status: 'Pending', ready: '0/1', node: '<none>', ip: '<none>', logs: null });
      p.events.push(['Warning', 'FailedScheduling', `${age} (x2 over ${age})`, 'default-scheduler', LP_SCHED]);
      return;
    }
    if (!c.pvc.node) Object.assign(c.pvc, { node, pv: LP_PV[1], age: '7s', fresh: true });
    Object.assign(p, { status: 'Running', ready: '1/1', node, ip: LP_IP[node], logs: c.pvc.cache ? LP_HIT : LP_FRESH });
    c.pvc.cache = true;
    p.events.push(...lpRunEvents(node, p.spec, age === '3m' ? '2s' : age));
  }
  function lpSync(c, verb) {
    if (verb === 'initial') {
      const n = c.nodes.find(x => x.metadata.name === LP_NODE);
      n.spec = { unschedulable: true, taints: [{ key: 'node.kubernetes.io/unschedulable', effect: 'NoSchedule' }] };
      lpCreate(c, '3m');
      c.ev = [];
      return;
    }
    if (verb === 'restart') c.restarts = (c.restarts || 0) + 1;
    if (c.deleted) return;
    const p = lpPod(c);
    // StatefulSet (OrderedReady): chalta-Ready Pod ko naye template se badalta hai. Atka (Pending) Pod waisa hi rehta hai.
    if (!p) { lpCreate(c, '4s'); c.ev = lpEvCreate(lpPod(c), c); return; }
    if (p.status === 'Running' && p.rev !== lpRev(c)) {
      const q = lpCreate(c, '4s');
      c.ev = [['5s', 'Normal', 'Killing', 'pod/' + LP_POD, 'Stopping container cache'],
        ['5s', 'Normal', 'SuccessfulDelete', 'statefulset/fraud-cache', `Delete Pod ${LP_POD} in StatefulSet fraud-cache successful`], ...lpEvCreate(q, c)];
    }
  }
  // Naya Pod ke events. Atka (Terminating) PVC saath gaya ho toh StatefulSet naya claim bhi banata hai.
  const lpEvCreate = (p, c) => [...(c.claimed ? [['4s', 'Normal', 'SuccessfulCreate', 'statefulset/fraud-cache', `Create Claim ${LP_PVC} Pod ${LP_POD} in StatefulSet fraud-cache success`],
      ...(c.pvc.pv ? [['3s', 'Normal', 'ProvisioningSucceeded', 'persistentvolumeclaim/' + LP_PVC, 'Successfully provisioned volume ' + c.pvc.pv]] : [])] : []),
    ['4s', 'Normal', 'SuccessfulCreate', 'statefulset/fraud-cache', `Create Pod ${LP_POD} in StatefulSet fraud-cache successful`],
    ...(p.status === 'Pending' ? [['4s', 'Warning', 'FailedScheduling', 'pod/' + LP_POD, LP_SCHED]]
      : getEvents(lpRunEvents(p.node, p.spec, '4s'), LP_POD))];
  const LP_EV0 = [['3m', 'Normal', 'Killing', 'pod/' + LP_POD, 'Stopping container cache'],
    ['3m', 'Normal', 'SuccessfulCreate', 'statefulset/fraud-cache', `Create Pod ${LP_POD} in StatefulSet fraud-cache successful`],
    ['3m', 'Warning', 'FailedScheduling', 'pod/' + LP_POD, LP_SCHED]];
  const lpOK = c => { const p = lpPod(c);
    return !c.deleted && p && p.status === 'Running' && p.node !== LP_NODE && !lpTol(podSpec(c.manifest)) && !lpTol(p.spec) && p.logs === LP_FRESH; };
  const lpSeen = (s, out) => {
    if (/didn't match PersistentVolume's node affinity/.test(out)) record(s, 'pvaff', out);
    if (lpOK(s.cluster) && /fraud-cache-0[\s\S]*gurukul-worker2/.test(out)) record(s, 'moved', out);
  };
  const lpPvcRow = c => [LP_PVC, c.pvc.terminating ? 'Terminating' : 'Bound', c.pvc.pv, '1Gi', 'RWO', 'standard', '<unset>', c.pvc.age];
  const LP_PROV = 'rancher.io/local-path_local-path-provisioner-75f7fc7dc5-g94xl_910d2bb5-cb1e-4d05-a14d-1a86a6162ba5';
  const LP_EXT = "Waiting for a volume to be created either by the external provisioner 'rancher.io/local-path' or manually by the system administrator. If volume creation is delayed, please verify that the provisioner is running and correctly registered.";
  // kind v1.37: Pending Pod bhi PVC ko "reference" karta hai → Unused False / PodUsingPVC. Purane (3d) events expire ho chuke.
  function lpPvcDescribe(c) {
    const p = c.pvc, user = lpPod(c) ? LP_POD : '<none>';
    const head = `Name:          ${LP_PVC}
Namespace:     payments
StorageClass:  standard
Status:        ${p.terminating ? 'Terminating (lasts 11s)' : 'Bound'}
Volume:        ${p.pv}
Labels:        app=fraud-cache
Annotations:   pv.kubernetes.io/bind-completed: yes
               pv.kubernetes.io/bound-by-controller: yes
               volume.beta.kubernetes.io/storage-provisioner: rancher.io/local-path
               volume.kubernetes.io/selected-node: ${p.node}
               volume.kubernetes.io/storage-provisioner: rancher.io/local-path
Finalizers:    [kubernetes.io/pvc-protection]
Capacity:      1Gi
Access Modes:  RWO
VolumeMode:    Filesystem
Used By:       ${user}`;
    if (p.terminating) return head + '\n(simulator: baaki hissa chhota kiya)';
    const cond = user === '<none>' ? '' : `
Conditions:
  Type     Status  LastProbeTime                     LastTransitionTime                Reason        Message
  ----     ------  -----------------                 ------------------                ------        -------
  Unused   False   Mon, 01 Jan 0001 00:00:00 +0000   ${p.fresh ? 'Tue, 08 Dec 2026 16:20:31 +0000' : 'Sat, 05 Dec 2026 16:17:39 +0000'}   PodUsingPVC   A pod is currently referencing this PVC`;
    const ev = !p.fresh ? 'Events:        <none>' : 'Events:\n' + describeTable([['Type', 'Reason', 'Age', 'From', 'Message'], ['----', '------', '----', '----', '-------'],
      ['Normal', 'WaitForPodScheduled', '7s', 'persistentvolume-controller', `waiting for pod ${LP_POD} to be scheduled`],
      ['Normal', 'Provisioning', '6s', LP_PROV, `External provisioner is provisioning volume for claim "payments/${LP_PVC}"`],
      ['Normal', 'ExternalProvisioning', '6s (x2 over 7s)', 'persistentvolume-controller', LP_EXT],
      ['Normal', 'ProvisioningSucceeded', '3s', LP_PROV, 'Successfully provisioned volume ' + p.pv]]);
    return head + cond + '\n' + ev;
  }
  // Fix ke baad namespace events (kind capture 2026-12-08, ages chhoti ki).
  const LP_EV_FIX = c => {
    const p = lpPod(c), rows = [['7s', 'Warning', 'FailedScheduling', 'pod/' + LP_POD, `0/3 nodes are available: persistentvolumeclaim "${LP_PVC}" not found. not found`],
      ['7s', 'Warning', 'FailedScheduling', 'pod/' + LP_POD, `0/3 nodes are available: persistentvolumeclaim "${LP_PVC}" is being deleted. not found`],
      ['7s', 'Normal', 'SuccessfulCreate', 'statefulset/fraud-cache', `Create Claim ${LP_PVC} Pod ${LP_POD} in StatefulSet fraud-cache success`],
      ['7s', 'Normal', 'WaitForPodScheduled', 'persistentvolumeclaim/' + LP_PVC, `waiting for pod ${LP_POD} to be scheduled`]];
    if (!p || p.status !== 'Running') return rows;
    return [...rows, ['6s', 'Normal', 'Provisioning', 'persistentvolumeclaim/' + LP_PVC, `External provisioner is provisioning volume for claim "payments/${LP_PVC}"`],
      ['6s', 'Normal', 'ExternalProvisioning', 'persistentvolumeclaim/' + LP_PVC, LP_EXT],
      ['3s', 'Normal', 'ProvisioningSucceeded', 'persistentvolumeclaim/' + LP_PVC, 'Successfully provisioned volume ' + c.pvc.pv],
      ...getEvents(lpRunEvents(p.node, p.spec, '2s'), LP_POD)];
  };
  const lpPvView = resourceView({ aliases: '(?:pv|persistentvolumes?)', resource: 'persistentvolumes', global: true,
    objects: c => c.pvc.pv ? [{ apiVersion: 'v1', kind: 'PersistentVolume', metadata: { name: c.pvc.pv }, node: c.pvc.node, age: c.pvc.fresh ? '6s' : '3d' }] : [],
    columns: () => ['NAME', 'CAPACITY', 'ACCESS MODES', 'RECLAIM POLICY', 'STATUS', 'CLAIM', 'STORAGECLASS', 'VOLUMEATTRIBUTESCLASS', 'REASON', 'AGE'],
    cells: d => [d.metadata.name, '1Gi', 'RWO', 'Delete', 'Bound', 'payments/' + LP_PVC, 'standard', '<unset>', '', d.age],
    describe: d => `Name:              ${d.metadata.name}
Labels:            <none>
Annotations:       local.path.provisioner/selected-node: ${d.node}
                   pv.kubernetes.io/provisioned-by: rancher.io/local-path
Finalizers:        [kubernetes.io/pv-protection]
StorageClass:      standard
Status:            Bound
Claim:             payments/${LP_PVC}
Reclaim Policy:    Delete
Access Modes:      RWO
VolumeMode:        Filesystem
Capacity:          1Gi
Node Affinity:
  Required Terms:
    Term 0:        kubernetes.io/hostname in [${d.node}]
Message:
Source:
    Type:          HostPath (bare host directory volume)
    Path:          /var/local-path-provisioner/${d.metadata.name}_payments_${LP_PVC}
    HostPathType:  DirectoryOrCreate
Events:            <none>`,
    observe: (s, out) => { if (/kubernetes\.io\/hostname in \[gurukul-worker\]/.test(out)) record(s, 'pvnode', out); } });
  // kind v1.37 describe sts (capture 2026-12-08): upar ka hissa kit se, Volume Claims aur Events is level ke.
  const lpDescribeSts = (d, c) => {
    const p = lpPod(c), run = p && p.status === 'Running' ? 1 : 0, n = c.pods.length;
    const body = KG.incidentKit.describeController(d, {}).split('\nVolume Claims:')[0]
      .replace(/CreationTimestamp:      .*/, 'CreationTimestamp:      Sat, 05 Dec 2026 16:17:33 +0000')
      .replace(/Replicas:               .*/, `Replicas:               ${d.spec.replicas ?? 1} desired | ${n} total`)
      .replace(/Pods Status:    .*/, `Pods Status:    ${run} Running / ${n - run} Waiting / 0 Succeeded / 0 Failed`);
    const vc = (d.spec.volumeClaimTemplates || []).map(t => [`  Name:          ${t.metadata?.name}`, `  StorageClass:  ${t.spec?.storageClassName || ''}`,
      '  Labels:        <none>', '  Annotations:   <none>', `  Capacity:      ${t.spec?.resources?.requests?.storage || ''}`,
      `  Access Modes:  [${(t.spec?.accessModes || []).join(' ')}]`].join('\n')).join('\n');
    const ev = c.ev.filter(r => r[3] === 'statefulset/fraud-cache'), creates = ev.filter(r => /^Create Pod/.test(r[4])).length;
    const rows = [...ev.filter(r => !/^Create Pod/.test(r[4])),
      [creates ? `4s (x${creates + 1} over 3m)` : '3m', 'Normal', 'SuccessfulCreate', 'statefulset/fraud-cache', `Create Pod ${LP_POD} in StatefulSet fraud-cache successful`]];
    return body + '\nVolume Claims:\n' + vc + '\nEvents:\n' + describeTable([['Type', 'Reason', 'Age', 'From', 'Message'], ['----', '------', '----', '----', '-------'],
      ...rows.map(r => [r[1], r[2], r[0], 'statefulset-controller', r[4]])]);
  };
  const lpPvc = resourceView({ aliases: '(?:pvc|persistentvolumeclaims?)', resource: 'persistentvolumeclaims',
    objects: c => c.pvc.gone ? [] : [{ apiVersion: 'v1', kind: 'PersistentVolumeClaim', metadata: { name: LP_PVC, namespace: 'payments' } }],
    columns: w => ['NAME', 'STATUS', 'VOLUME', 'CAPACITY', 'ACCESS MODES', 'STORAGECLASS', 'VOLUMEATTRIBUTESCLASS', 'AGE', ...(w ? ['VOLUMEMODE'] : [])],
    cells: (d, w, c) => [...lpPvcRow(c), ...(w ? ['Filesystem'] : [])],
    describe: (d, c) => lpPvcDescribe(c),
    observe: (s, out) => { if (/selected-node: gurukul-worker\n/.test(out + '\n') && !s.cluster.pvc.fresh) record(s, 'pvnode', out); } });
  const lpNodeGuard = rule('(?:uncordon|cordon|drain) (?:node/)?(\\S+)(?: .*)?', (s, m) => m[1] === LP_NODE
    ? bad(`(simulator ne roka) ${LP_NODE} par kernel patch chal raha hai. Platform team: "Node mat chhuo, patch ke baad reboot hoga." fraud-cache ko node chhue bina chalao.`)
    : bad(`(simulator ne roka) ${m[1]} chalta node hai. Use cordon/drain karna naya incident hoga.`));
  const lpMission = controllerMission({
    file: lpFile, source: lpSource, nodeAge: '3d22h', fileDesc: 'fraud-cache StatefulSet',
    cluster: { pvc: { pv: LP_PV[0], node: LP_NODE, age: '3d', fresh: false, cache: true, terminating: false }, pods: [], restarts: 0, ev: [] },
    sync: lpSync,
    status: c => { const p = lpPod(c), r = p && p.status === 'Running' ? 1 : 0;
      return { replicas: c.pods.length, readyReplicas: r, availableReplicas: r, currentRevision: lpRev(c), updateRevision: lpRev(c), updatedReplicas: c.pods.length, currentReplicas: c.pods.length }; },
    age: () => '3d',
    specFor: (c, p) => p.spec,
    podOptions: (c, p) => ({ owner: 'StatefulSet/fraud-cache', unscheduled: p.status === 'Pending', kapi: 'kube-api-access-7vqss', events: p.events,
      started: 'Tue, 08 Dec 2026 16:20:38 +0000', stateStarted: 'Tue, 08 Dec 2026 16:20:39 +0000' }),
    podEvidence: (s, out) => lpSeen(s, out),
    describe: (d, c) => lpDescribeSts(d, c),
    preReads: [lpNodeGuard],
    // Events sirf Pending ki wajah ka saboot. Pod kahan chala, woh get pods -o wide / describe / logs se.
    reads: [lpPvc, lpPvView, eventView(c => [...LP_EV0, ...c.ev], (s, out) => { if (/didn't match PersistentVolume's node affinity/.test(out)) record(s, 'pvaff', out); }),
      rule('logs (?:pod/)?fraud-cache-0(?: (?:--tail[ =]\\d+|-f|--follow))*', s => {
        const p = lpPod(s.cluster);
        if (!p) return notFound('pods', LP_POD);
        if (p.status === 'Pending') return ''; // kind v1.37: node na mila ho toh logs khaali, exit 0
        const out = p.logs.join('\n');
        lpSeen(s, LP_POD + '\n' + out + '\n' + p.node);
        return out;
      }),
      rolloutView('(?:sts|statefulsets?(?:\\.apps)?)', 'fraud-cache', c => lpPod(c)?.status === 'Running'
        ? { lines: 'partitioned roll out complete: 1 new pods have been updated...' }
        : { blocked: true, lines: 'Waiting for 1 pods to be ready...' }),
    ],
    writes: (install, sync) => [
      rule('delete (?:pvc|persistentvolumeclaims?)[ /](\\S+)', (s, m) => {
        const c = s.cluster, p = lpPod(c);
        if (m[1] !== LP_PVC) return notFound('persistentvolumeclaims', m[1]);
        changed(s);
        if (p && p.status === 'Running') {
          // Chalta Pod PVC pakde hai (pvc-protection): kubectl yahin atakta hai.
          c.pvc.terminating = true;
          return `persistentvolumeclaim "${LP_PVC}" deleted from payments namespace\n(simulator: kubectl yahan atak gaya — ${LP_POD} abhi is PVC ko use kar raha hai. Ctrl+C dabaya.)`;
        }
        if (c.deleted) { c.pvc = { pv: null, node: null, age: '', fresh: true, cache: false, terminating: false, gone: true }; return `persistentvolumeclaim "${LP_PVC}" deleted from payments namespace`; }
        // Pending Pod PVC nahi pakadta → turant gaya. StatefulSet naya PVC banata hai, scheduler Pod ko node deta hai.
        c.pvc = { pv: null, node: null, age: '7s', fresh: true, cache: false, terminating: false };
        if (p) {
          p.events.push(['Warning', 'FailedScheduling', '7s', 'default-scheduler', `0/3 nodes are available: persistentvolumeclaim "${LP_PVC}" is being deleted. not found`],
            ['Warning', 'FailedScheduling', '7s', 'default-scheduler', `0/3 nodes are available: persistentvolumeclaim "${LP_PVC}" not found. not found`]);
          lpSchedule(c, p, '3m');
        }
        c.ev = LP_EV_FIX(c);
        return `persistentvolumeclaim "${LP_PVC}" deleted from payments namespace`;
      }),
      rule('delete (?:pods?|po)[ /](\\S+)', (s, m) => {
        const c = s.cluster, p = lpPod(c);
        if (!p || m[1] !== LP_POD) return notFound('pods', m[1]);
        changed(s);
        const was = p.status;
        const q = lpCreate(c, '4s');
        c.ev = [...(was === 'Running' ? [['5s', 'Normal', 'Killing', 'pod/' + LP_POD, 'Stopping container cache']] : []), ...lpEvCreate(q, c)];
        return `pod "${LP_POD}" deleted from payments namespace`;
      }),
      rule('patch (?:pv|persistentvolumes?)[ /](\\S+) (.+)', (s, m) => {
        const pv = s.cluster.pvc.pv;
        if (m[1] !== pv) return notFound('persistentvolumes', m[1]);
        if (!/nodeAffinity/.test(m[2])) return bad('(simulator) Is mission mein PV ka sirf nodeAffinity wala patch jaancha gaya hai.');
        const to = (m[2].match(/gurukul-[\w-]+/) || ['gurukul-worker2'])[0];
        return bad(`The PersistentVolume "${pv}" is invalid: nodeAffinity: Invalid value: {"Required":{"NodeSelectorTerms":[{"MatchExpressions":[{"Key":"kubernetes.io/hostname","Operator":"In","Values":["${to}"]}],"MatchFields":null}]}}: field is immutable, except for updating from beta label to GA`);
      }),
      rule('delete (?:pv|persistentvolumes?)[ /](\\S+)', () => bad('(simulator) PV ko seedha mat hatao. PV PVC ke saath jaata hai (Reclaim Policy: Delete).')),
    ],
    goal: 'fraud-cache-0 ko chalao, taaki fraud checks phir cache se hon. gurukul-worker par kernel patch chal raha hai: us node ko mat chhuo, aur cordon wali toleration mat do. Cache DB se dobara ban sakti hai. File: fraud-cache.yaml.',
    tasks: [seen('Pending Pod ko describe karo: scheduler teeno nodes ke baare mein kya bolta hai?', 'pvaff'),
      seen('Pod ki disk (PV) kis node se bandhi hai? Dekho.', 'pvnode'),
      after('fraud-cache-0 ko doosre worker par chalao, phir kubectl get pods -o wide se dekho.', 'moved', lpOK)],
    solution: ['kubectl get pods -o wide', 'kubectl describe pod fraud-cache-0', 'kubectl get pvc', 'kubectl describe pv ' + LP_PV[0],
      'kubectl delete pvc data-fraud-cache-0', 'kubectl get pods -o wide'],
    why: ['fraud-cache-0 Pending hai. Use koi node nahi mila.',
      'Teen nodes, teen wajah: control-plane par taint hai, gurukul-worker cordon hai (patch), aur gurukul-worker2 par Pod ki disk nahi hai.',
      'PVC Bound hai. Uska PV (asli disk) dekho.',
      'Node Affinity: kubernetes.io/hostname in [gurukul-worker]. Local disk usi node ke andar hai, isliye Pod sirf wahin ja sakta hai.',
      'Disk mein sirf cache hai, jo DB se ban jaati hai. Pod Pending hai, isliye PVC turant delete hua. StatefulSet ne naya PVC banaya.',
      'Naya PVC gurukul-worker2 par bana. fraud-cache-0 wahan chal raha hai, aur cache DB se dobara bani.'],
    hints: ['Pending Pod ko describe karo. Scheduler har node ki wajah likhta hai: teen nodes, teen wajah. Phir PVC dekho, aur uske PV ko describe karo.',
      'PV mein Node Affinity hai: disk gurukul-worker ke andar hai, aur woh node patch mein hai. Disk mein sirf cache hai. Purana PVC (data-fraud-cache-0) delete karo: StatefulSet naya PVC banayega, aur woh wahin banega jahan Pod ja sakta hai.'],
    cause: 'fraud-cache ki disk local hai (kind ka local-path provisioner). Local disk ek node ke andar banti hai, isliye uske PV par Node Affinity likhi hoti hai: sirf gurukul-worker. Platform team ne gurukul-worker ko patch ke liye drain kiya. Pod evict hua, aur naya Pod sirf usi node par ja sakta tha jo cordon tha. Isliye Pending. Disk mein sirf cache thi, toh purana PVC hata kar doosre worker par naya PVC banana sahi tha.',
    successText: 'fraud-cache gurukul-worker2 par chal raha hai, cache DB se dobara bani. Node ko kisi ne nahi chhua.<br>Agli baar: Pending Pod ke event mein "didn\'t match PersistentVolume\'s node affinity" dikhe, toh disk kisi node se bandhi hai. Pehle poochho: disk mein asli data hai ya sirf cache?',
  });

  KG.registerLevels('incidents', [
    level({
      start: './setup.sh', id: 'inc-rwop-rollout', dir: '44-rwop-rollout', icon: '💾', title: 'Ek volume, do Pods', badge: 'Volume Ka Taala', mission: rwMission,
      story: 'Pichhle mahine ledger ke do Pods ne ek hi WAL file mein ek saath likha. Kuch entries kharab hui. Isliye team ne ledger ka volume <code>ReadWriteOncePod</code> (RWOP) kar diya: ek waqt par sirf ek Pod. Aaj v2 release gayi. 12 minute se rollout atka hai. Customers ko v1 mil raha hai, aur v2 mein ek zaroori bug fix hai.',
      tools: '<code>kubectl describe pod</code> ke Events mein scheduler ki wajah hoti hai. <code>kubectl describe pvc</code> access mode aur "Used By" (kaun use kar raha) dikhata hai. Deployment ki <code>strategy</code> batati hai ki naya Pod pehle aaye ya purana pehle jaaye.',
      objectives: ['Pending Pod ki wajah volume ke access mode tak pahuncho.', 'Aisi strategy chuno jo ek-likhne-wale volume ke saath chale.'],
      success: ['Main bata sakta hoon ki RollingUpdate aur RWOP volume saath kyun atakte hain.', 'Main jaanta hoon ki Recreate kab sahi hai.'],
      first: [
        question('Rollout atka. Naya Pod Pending, purana Running. Pehle kya padhoge?', ['Pending Pod ke Events', 'Purane Pod ke logs', 'Deployment ki poori YAML'], 0,
          ['Scheduler Pending Pod par hi likhta hai ki use kahin jagah kyun nahi mili.', 'Purana Pod theek chal raha hai. Wajah naye Pod ke paas hai.', 'YAML mein dikkat ka sirf aadha hissa hai. Pehle scheduler ki baat suno.']),
        question('Volume ReadWriteOncePod hai, replicas 1. Default RollingUpdate kya karega?', ['Purana Pod band, phir naya', 'Naya Pod pehle, purana baad mein', 'Dono Pods ek saath volume mein likhenge'], 1,
          ['Yeh Recreate karta hai. RollingUpdate ka default ulta hai.', 'maxSurge 25% (upar round) = 1 extra Pod pehle. Woh volume ka intezaar karta rehta hai.', 'RWOP yahi rokta hai. Doosra Pod volume le hi nahi sakta.'])],
      transfer: [
        question('Ek-likhne-wala database StatefulSet mein hai (1 replica). Release par kya hota hai?', ['Wahi atkaav hota hai', 'Pehle purana Pod jaata hai', 'Do Pods ek saath chalte hain'], 1,
          ['StatefulSet ka update pehle purana Pod hatata hai. Isliye aise apps ke liye woh bana hai.', 'StatefulSet RollingUpdate ek-ek Pod ko pehle hata kar banata hai. Volume beech mein khaali hota hai.', 'Ek naam (ledger-0) ka ek hi Pod hota hai.']),
        question('Volume RWO (ReadWriteOnce) hai, RWOP nahi. Rollout mein naya Pod usi node par gaya. Kya hoga?', ['Rollout wahi atkega', 'Dono Pods volume le lenge', 'Naya Pod CrashLoopBackOff mein jaayega'], 1,
          ['RWO node ki seema hai, Pod ki nahi.', 'RWO ek node par kai Pods ko volume deta hai. Isi se do writers wali galti hui thi.', 'Pod crash nahi hota. Dono chalte hain, aur dono likhte hain.'])],
      interview: [
        question('Teammate bola: "PVC ko wapas RWO kar do." Kya hoga?', ['PVC turant RWO ho jaayega, sab theek', 'API mana karegi: spec immutable', 'PVC delete ho jaayega'], 1,
          ['Bana hua PVC ka access mode nahi badalta.', 'Bound PVC mein sirf size (resources.requests) badal sakte ho. Aur RWO se do writers wali galti phir aayegi.', 'Patch kabhi delete nahi karta.']),
        question('Recreate mein kya qeemat chukaate ho?', ['Kuch nahi, hamesha behtar hai', 'Release mein thodi der downtime', 'Volume ke poore data ka nuksaan hota hai'], 1,
          ['Har strategy ki qeemat hoti hai.', 'Purana Pod band aur naya shuru hone ke beech ledger band rehta hai. Ek-likhne-wale app mein yahi sahi hai.', 'Volume wahi rehta hai. Data bacha.']),
        question('Kisi ne purana Pod delete kiya, aur rollout chal gaya. Ab sab theek?', ['Haan, release ho gayi', 'Agli release phir atkegi', 'Data dobara likhna padega'], 1,
          ['Is baar naya Pod volume pehle le gaya. Yeh race hai, pakka nahi.', 'Strategy wahi RollingUpdate hai. Agli release par wahi atkaav.', 'Data wahi volume mein hai.'])],
      cards: [['Rollout atka, Event: "ReadWriteOncePod access mode already in-use"?', 'Naya Pod volume ka intezaar kar raha hai. Strategy Recreate karo.'],
        ['type: Recreate likha, API mana kar rahi?', 'rollingUpdate block bhi hatao. Recreate ke saath woh nahi chalta.'],
        ['RWO aur RWOP mein farak?', 'RWO: ek node. RWOP: ek Pod. Ek-likhne-wale app ke liye RWOP.']],
      practice: 'Pending Pod aur PVC ko describe karo. Strategy Recreate karo, aur dekho ki WAL mein v1 aur v2 dono ki start lines hain.',
    }),
    level({
      start: './setup.sh', id: 'inc-liveness-db', dir: '45-liveness-db', icon: '💓', title: 'DB chhinka, API mari', badge: 'Probe Ka Sawaal', mission: lvMission,
      story: 'pay-api v3 abhi deploy hua. Phir DB team ne failover drill chalaya: DB sirf 30 second band raha. Par payments 57 second band rahe, aur dono pay-api Pods restart ho gaye. Agli asli failover lambi hui toh? Drill script <code>./db-failover.sh</code> yahin hai, jitni baar chaho chalao.',
      tools: '<code>kubectl get pods</code> ka RESTARTS batata hai ki container kitni baar mara. <code>kubectl describe pod</code> ke Events batate hain ki kisne maara. <code>kubectl logs POD --previous</code> pichhle (mare hue) container ke logs dikhata hai.',
      objectives: ['Restart ki wajah liveness probe tak pahuncho.', 'Liveness aur readiness ka kaam alag karo.'],
      success: ['Main bata sakta hoon ki liveness mein DB check kyun khatarnaak hai.', 'Main jaanta hoon ki kaunsa check liveness mein aur kaunsa readiness mein jaata hai.'],
      first: [
        question('DB 30s band. pay-api ke dono Pods restart hue. Pehle kya dekhoge?', ['DB Pod ke logs', 'pay-api Pod ke Events', 'pay-api Service ke endpoints'], 1,
          ['DB toh plan se band hua tha. Sawaal yeh hai ki pay-api kyun mara.', 'Events mein likha hota hai kis probe ne container ko maara, aur kab.', 'Endpoints batate hain kaun traffic le raha. Restart kyun hua, yeh nahi.']),
        question('Liveness probe 3 baar fail. kubelet kya karta hai?', ['Pod ko Service se hatata hai', 'Container restart karta hai', 'Node ko NotReady karta hai'], 1,
          ['Yeh readiness ka kaam hai.', 'Liveness ka matlab: "yeh process atka hai, restart karo".', 'Probe sirf us container ki baat hai, node ki nahi.'])],
      transfer: [
        question('Ek worker queue (Redis) se kaam leta hai. Liveness Redis ping karta hai. Redis 2 minute band. Kya hoga?', ['Workers baar-baar restart', 'Workers chup-chaap rukenge', 'Redis jaldi wapas aayega'], 0,
          ['Wahi galti: baahar ki cheez band, toh liveness fail, toh restart. Restart se Redis theek nahi hota.', 'Rukna theek hota. Par liveness unhe maarta rahega.', 'Restart karne se Redis par aur load aata hai, jaldi nahi aata.']),
        question('Readiness probe hata diya. Naya Pod 45s warm-up karta hai. Rollout mein kya hoga?', ['Rollout ruk jaayega', 'Thande Pods ko traffic milega', 'Kuch farak nahi padega, sab theek'], 1,
          ['Readiness na ho toh Pod turant Ready maana jaata hai. Rollout aage badhta hai.', 'Service turant naye Pods ko requests bhejti hai. Warm-up ke beech errors.', 'Readiness hi batati hai ki Pod traffic ke liye taiyaar hai.'])],
      interview: [
        question('Teammate bola: "failureThreshold 10 kar do." Kya hoga?', ['Masla hamesha ke liye khatam ho gaya', 'Lambi outage mein phir restart', 'Probe band ho jaayega'], 1,
          ['Ab 50s ki outage tak bachoge. Uske baad wahi restart.', '30s ki drill paas hogi. 90s ki failover mein phir restart, aur 96s band.', 'Probe chalta rahega, bas der se fail hoga.']),
        question('Liveness hata hi do?', ['Haan, drill paas hoti hai, toh safe hai', 'Nahi: atka Pod kabhi restart nahi hoga', 'Haan, readiness kaafi hai'], 1,
          ['Drill paas hogi. Par deadlock mein Pod hamesha atka rahega.', 'Liveness ka asli kaam: atke (deadlock) process ko restart karna. Bas use sahi sawaal poochho.', 'Readiness sirf traffic rokti hai. Atka process waise hi pada rahega.']),
        question('Readiness bhi /livez par kar do?', ['Theek hai, dono ke liye ek hi endpoint', 'Galat: thande Pods ko traffic milega', 'Isse restarts badhenge'], 1,
          ['/livez warm-up aur DB nahi dekhta.', 'Rollout ke baad requests "cache warm-up chal raha" paayengi. Readiness ko asli taiyaari dekhni chahiye.', 'Readiness kabhi restart nahi karti.'])],
      cards: [['Pods restart, Events: "failed liveness probe"?', 'Liveness kya check karta hai? Agar baahar ki cheez (DB, Redis), toh woh galat jagah hai.'],
        ['Liveness vs readiness?', 'Liveness: process zinda hai? Nahi → restart. Readiness: traffic le sakta hai? Nahi → Service se bahar, restart nahi.'],
        ['Pichhle container ke logs?', 'kubectl logs POD --previous']],
      practice: 'Drill chalao, RESTARTS aur Events dekho. Liveness ko /livez par le jao, readiness /health par rakho. Phir ./db-failover.sh 90 chalao.',
    }),
    level({
      start: './setup.sh', id: 'inc-local-pv', dir: '46-local-pv', icon: '🧲', title: 'Disk node se bandhi', badge: 'Disk Ka Pata', mission: lpMission,
      story: 'ChaiPay ka <code>fraud-cache</code> ek StatefulSet hai. Woh card ke fraud checks ki cache apni local disk par rakhta hai. Teen minute pehle platform team ne <code>gurukul-worker</code> ko kernel patch ke liye drain kiya. Patch mein 2 ghante lagenge. Tab se <code>fraud-cache-0</code> Pending hai, aur har fraud check seedha DB par jaa raha hai. Card payments 4 second le rahe hain. <code>gurukul-worker2</code> par jagah khaali hai.',
      tools: '<code>kubectl describe pod</code> Pending ki wajah batata hai. <code>kubectl get pvc</code> aur <code>kubectl describe pv</code> batate hain ki disk kahan hai. <code>kubectl get nodes</code> mein cordon wala node <code>SchedulingDisabled</code> dikhta hai. <code>kubectl delete</code> se PVC ya Pod hata sakte ho.',
      objectives: ['Pending Pod ka scheduler message har node ke hisaab se padho.', 'Local disk ki Node Affinity samjho, aur data dekh kar fix chuno.'],
      success: ['Main bata sakta hoon ki local disk wala Pod doosre node par kyun nahi jaata.', 'Main tay kar sakta hoon ki PVC chhodna kab safe hai.'],
      first: [
        question('Event: "1 node(s) didn\'t match PersistentVolume\'s node affinity". Iska matlab?', ['Node par CPU kam hai', 'Pod ki disk doosre node par hai', 'Pod ki nodeSelector galat likhi gayi hai'], 1,
          ['CPU kam hota toh "Insufficient cpu" likha hota.', 'Local disk (PV) ek node se bandhi hai. Pod sirf wahin ja sakta hai jahan uski disk hai.', 'nodeSelector ka message alag hai: "didn\'t match Pod\'s node affinity/selector".']),
        question('Disk mein sirf cache hai, jo DB se 1 minute mein ban jaati hai. Node 2 ghante patch mein hai. Kya karoge?', ['Patch khatam hone tak ruko', 'Purana PVC hata do, naya banne do', 'Cordon wali toleration Pod mein daalo'], 1,
          ['2 ghante tak har fraud check DB par jaayega. Cache 1 minute mein ban jaati hai, toh rukna mehnga hai.', 'Cache dobara ban jaati hai, toh disk chhodna safe hai. StatefulSet naya PVC wahin banata hai jahan Pod ja sakta hai.', 'Toleration se Pod usi node par jaata hai jo patch ke baad reboot hone wala hai.'])],
      transfer: [
        question('Ab disk mein Postgres ka asli data hai, cache nahi. Wahi Pending. Kya karoge?', ['PVC delete karke doosre node par naya PVC bana do', 'Data mat chhodo: patch ka intezaar karo', 'Pod ko --force se delete karo'], 1,
          ['Naya PVC khaali hota hai. Postgres ka data chala jaayega.', 'Asli data local disk par hai, toh woh node ke saath hai. Patch ke baad Pod wahin chalega. Aage ke liye replication ya network disk socho.', 'Force delete se naya Pod banega, par disk wahi node par hai. Phir Pending.']),
        question('Cluster AWS par hai, disk EBS (network disk) hai. Node drain hua. Pod doosre node par jaayega?', ['Kabhi nahi, disk hamesha node se bandhi hai', 'Haan, agar naya node usi zone mein ho', 'Haan, kisi bhi zone mein'], 1,
          ['EBS node se nahi, zone se bandhi hoti hai. Woh doosre node par lag jaati hai.', 'EBS volume ek availability zone mein hota hai. Uske PV par zone ki Node Affinity hoti hai. Usi zone ka node chahiye.', 'Doosre zone ka node EBS volume nahi le sakta. Wahan bhi "didn\'t match PersistentVolume\'s node affinity" aayega.'])],
      interview: [
        question('Teammate bola: "kubectl uncordon kar do, Pod chal jaayega." Sahi?', ['Haan, yahi seedha fix hai', 'Pod chalega, par patch bigdega', 'Uncordon se disk khaali ho jaati hai'], 1,
          ['Node platform team ka hai. Unka patch beech mein hai.', 'Pod purani disk ke saath chal jaayega. Par node patch ke baad reboot hoga, aur Pod phir girega.', 'Uncordon disk ko nahi chhoota.']),
        question('Pod Pending tha, aur aapne PVC delete kiya. kubectl atka kyun nahi?', ['PVC protection band hai', 'Pending Pod disk use nahi kar raha', 'StatefulSet ne PVC ko pehle hi hata diya'], 1,
          ['pvc-protection finalizer laga hua hai.', 'Finalizer tabhi rokta hai jab kisi node par chalta Pod PVC use kare. Pending Pod kisi node par nahi tha, toh PVC turant chala gaya.', 'StatefulSet PVC nahi hatata. Woh naya PVC banata hai.']),
        question('Is incident mein kaunsi baat fix ko safe banati hai?', ['StatefulSet har baar naya PVC bana deta hai', 'Disk ka data DB se dobara banta hai', 'Patch ke baad node wapas aayega'], 1,
          ['Naya PVC khaali hota hai. Sawaal data ka hai, PVC ka nahi.', 'Data dobara ban sakta hai, isliye purani disk chhodna safe hai. Asli data hota toh yeh fix data mita deta.', 'Node wapas aane se Pod abhi nahi chalta.'])],
      cards: [['Pending, event: "didn\'t match PersistentVolume\'s node affinity"?', 'Pod ki disk (PV) kisi aur node se bandhi hai. kubectl describe pv se Node Affinity dekho.'],
        ['Local disk wala node drain hua, disk mein cache hai?', 'Purana PVC delete karo. StatefulSet naya PVC doosre node par banayega.'],
        ['Local disk wala node drain hua, disk mein asli data hai?', 'PVC mat chhodo. Node wapas aane do. Aage ke liye replication ya network disk.']],
      practice: 'Pending Pod ko describe karo. PVC aur PV dekho: disk kis node par hai? Purana PVC delete karo, aur dekho ki fraud-cache-0 doosre worker par chala aur cache dobara bani. Phir ./cleanup.sh chalao.',
    }),
    level({
      id: 'inc-big-configmap', dir: '47-big-configmap', start: './setup.sh', icon: '📜', title: 'Rules badi, CI ruka', badge: 'Apply Jaankar', mission: bigMission,
      story: 'Fraud team ne naye scam pattern ke liye rules badhaye. File ab 5,201 rules ki hai (306 KB). Tab se CI ka deploy step fail ho raha hai, aur cluster mein abhi bhi purani v1 rules chal rahi hain. Raat ko on-call ne <code>kubectl edit</code> se ek hotfix rule (R99001) seedha cluster mein joda tha. Team usi hotfix ko nayi file mein bhi daal chuki hai.',
      tools: '<code>./deploy.sh</code> CI wala step chalata hai. <code>cat fraud-rules.yaml</code> nayi file dikhata hai. <code>kubectl apply</code> do tarah ka hota hai: client-side (default) aur <code>--server-side</code>. <code>kubectl replace -f</code> poora object badal deta hai.',
      objectives: ['Error ka asli matlab samjho: data nahi, annotation badi hai.', 'Server-side apply ka conflict padho, aur safe hone par hi force karo.'],
      success: ['Main bata sakta hoon ki kubectl apply annotation mein kya rakhta hai.', 'Main server-side apply ka conflict padh kar sahi faisla le sakta hoon.'],
      first: [
        question('Error: "metadata.annotations: Too long: may not be more than 262144 bytes". Badi cheez kya hai?', ['ConfigMap ka data', 'kubectl apply ki rakhi copy', 'Namespace ke saare labels milake'], 1,
          ['Data ki seema 1 MiB hai. Error annotations ki baat kar raha hai.', 'Client-side apply poori file ki copy last-applied-configuration annotation mein rakhta hai. 306 KB ki copy 256 KiB mein nahi samaati.', 'Labels alag cheez hain, aur yeh error unka nahi.']),
        question('Server-side apply ne conflict diya: rules.txt ka maalik "kubectl-edit" hai. Sabse pehle?', ['--force-conflicts turant laga do, bina dekhe', 'Dekho uska badlaav nayi file mein hai', 'ConfigMap delete karke dobara banao'], 1,
          ['Pehle dekho kya mit-ega. Raat ka hotfix gaya toh scam phir paas hoga.', 'kubectl-edit = raat ka hotfix. Agar woh nayi file mein hai, tab force safe hai.', 'Delete karne se beech mein ConfigMap gayab hoti hai, aur hotfix ka sawaal phir bhi rehta hai.'])],
      transfer: [
        question('Ek CRD ki YAML 400 KB hai. kubectl apply wahi annotation error deta hai. Kya karoge?', ['CRD ko do files mein todo', 'kubectl apply --server-side', 'kubectl create --save-config'], 1,
          ['CRD ko toda nahi ja sakta. Ek CRD ek hi object hai.', 'Badi CRDs (jaise Prometheus operator) ke liye yahi seedha raasta hai: annotation banti hi nahi.', '--save-config bhi wahi annotation banata hai. Wahi error.']),
        question('ConfigMap 1.2 MB ka hai. Server-side apply bhi fail. Kyun?', ['Annotation phir bhi ban rahi hai', 'Poore object ki apni seema 1 MiB hai', 'Server-side apply chhote objects ke liye hai'], 1,
          ['Server-side apply annotation nahi banata.', 'ConfigMap ka data 1 MiB (1048576 bytes) tak hi ho sakta hai. Error: "[]: Too long". Rules ko image ya volume mein le jao.', 'Server-side apply kisi bhi size par chalta hai, bas object 1 MiB se chhota ho.'])],
      interview: [
        question('Teammate bola: "CI mein delete + create kar do, fail nahi hoga." Dikkat?', ['Kuch nahi, yahi best hai', 'Beech mein ConfigMap gayab rehti hai', 'Create bhi annotation error deta hai'], 1,
          ['Chalta hai, par risky hai.', 'Delete aur create ke beech jo naya Pod shuru ho, woh ConfigMap na milne par start nahi hoga. Aur UID badal jaata hai.', 'kubectl create annotation nahi banata. Woh chal jaata hai.']),
        question('kubectl replace -f bhi chal gaya. Server-side apply kyun behtar?', ['replace hamesha fail hota hai', 'Object na ho, toh replace fail hota', 'replace annotation bana deta hai'], 1,
          ['Object ho toh replace chal jaata hai.', 'Naye cluster ya naye namespace mein object nahi hota. replace NotFound deta hai, server-side apply bana deta hai.', 'replace bhi annotation nahi banata.']),
        question('Server-side apply ke baad kisi ne phir kubectl apply (client-side) chalaya. Kya hoga?', ['Chal jaayega, sab same hai', 'Wahi annotation error aayega', 'ConfigMap delete ho jaayegi'], 1,
          ['File abhi bhi 306 KB ki hai.', 'Client-side apply annotation phir banana chahega. Pehle warning, phir wahi Too long error.', 'Apply kabhi delete nahi karta.'])],
      cards: [['"metadata.annotations: Too long" ka matlab?', 'Client-side kubectl apply ki rakhi copy 256 KiB se badi. --server-side use karo.'],
        ['Server-side apply conflict aaya. Kya karo?', 'Dekho field kisne badli. Uska badlaav nayi file mein hai, tabhi --force-conflicts.'],
        ['ConfigMap ki asli seema?', 'Data 1 MiB. Usse badi cheez image ya volume mein rakho.']],
      practice: './deploy.sh chala ke error padho. Server-side apply se v2 lagao. Conflict aaye toh hotfix dekh kar force karo. Phir deploy.sh theek karo.',
    }),
  ]);
})();
