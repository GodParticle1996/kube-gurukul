/* 🚨 Prod Incidents — levels 49–52, real labs 68–71.
   Kind v1.37. Original transcripts: jobs/incidents/out/cap-b13 (out-v, out-s2, out-s3, out-i, out-o). */
(function () {
  const { level, question, edit, rule, record, seen, after, changed, words, bad, notFound, podSpec, podSuffix, rsHash, remote,
    describeDeploy, describePod, controllerMission, mission, resourceView, eventView, rolloutView, tabwrite, tailOf,
    podEvents, getEvents, eventsRule, describeTable, patchRule, execId, storedManifest, http, format, qty, revisionView,
    timeAgo, undoWarn, objectRead, goJSON, replicaSetView } = KG.incidentKit;
  const tbl = rows => KG.oncall.tbl(rows);
  const sts = '(?:sts|statefulsets?(?:\\.apps)?)';
  // Keys sort karke: YAML mein field kahin bhi likho, template wahi toh revision ka naam wahi.
  const canon = v => Array.isArray(v) ? '[' + v.map(canon).join(',') + ']' : v && typeof v === 'object'
    ? '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}' : JSON.stringify(v);

  /* ===================== L49 — volumeClaimTemplates nahi badalte (lab 68) =====================
     kind cap-b13 out-v (v1.37, StatefulSet + PVC har ordinal):
     - VCT mein label (backup: daily) jodo → apply/replace/patch: "spec.volumeClaimTemplates: Invalid value: [...]: field is immutable".
     - `delete sts ledger --cascade=orphan` → "deleted from cap-vct namespace"; Pods chalte rahe (owner khaali). Phir apply → "created",
       Pods wahi (UIDs same, hash ledger-5b46c474bb same), owner wapas StatefulSet/ledger. describe sts: Labels backup=daily.
     - Purane PVCs ko label NAHI milta; `kubectl label pvc -l app=ledger backup=daily` → "...labeled". Scale up: naye PVC par label apne aap.
     - Galat: delete sts (bina orphan) → saare Pods Terminating. replace --force → delete + replace, Pods Terminating. */
  const vcFile = 'ledger.yaml';
  const vcSource = `# ledger — ChaiPay ka hisaab-kitaab. 3 copies, har copy ki apni disk (PVC).
# PR #812 (BKP-19): "ledger ki disks bhi raat ke backup mein aayein: PVC par label backup=daily".
apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: ledger
  namespace: payments
spec:
  serviceName: ledger
  replicas: 3
  selector:
    matchLabels:
      app: ledger
  template:
    metadata:
      labels:
        app: ledger
    spec:
      terminationGracePeriodSeconds: 1
      containers:
      - name: db
        image: busybox:1.36
        command: [sh, -c, 'echo "ledger data $(hostname)" > /data/ledger.txt; sleep infinity']
        volumeMounts:
        - name: data
          mountPath: /data
  volumeClaimTemplates:
  - metadata:
      name: data
      labels:
        backup: daily
    spec:
      accessModes: [ReadWriteOnce]
      resources:
        requests:
          storage: 1Gi
`;
  // Cluster par abhi purani file (bina label) lagi hai: CI ka naya apply fail hua.
  const vcOld = (() => { const d = KG.yaml.parse(vcSource); delete d.spec.volumeClaimTemplates[0].metadata.labels; return d; })();
  const VC_HASH = 'ledger-5b46c474bb';
  const VC_UID = ['fe4a7743-3579-4980-837b-202aa85d5091', 'e8eb09c7-0005-48a3-a620-b246e2ea5c6b', '4c1d7e92-6b3a-4f08-9a51-2e7c0b8d3f64'];
  const VC_VOL = ['pvc-5431a6ce-01c6-42c3-86d6-5d3bc4986207', 'pvc-8e3c823c-2acb-4f5c-a46e-6ab855c37f4a', 'pvc-27d08f8b-045f-4c6b-93da-2218ae3e2880'];
  const VC_NODE = ['gurukul-worker', 'gurukul-worker2', 'gurukul-worker'], VC_IP = ['10.244.1.42', '10.244.2.173', '10.244.1.49'];
  const vcLabelsOf = d => d.spec.volumeClaimTemplates?.[0]?.metadata?.labels || {};
  // Go ka json (PersistentVolumeClaim struct, kind out-v): metadata ke fields chhote naam se, Spec/Status bade naam se.
  const vcJSON = vct => '[' + (vct || []).map(t => {
    const md = t.metadata || {}, sp = t.spec || {}, srt = o => o ? '{' + Object.keys(o).sort().map(k => JSON.stringify(k) + ':' + JSON.stringify(String(o[k]))).join(',') + '}' : 'null';
    return '{"name":' + JSON.stringify(md.name || '') + (md.labels ? ',"labels":' + srt(md.labels) : '') + (md.annotations ? ',"annotations":' + srt(md.annotations) : '') +
      ',"Spec":{"AccessModes":' + JSON.stringify(sp.accessModes || null) + ',"Selector":null,"Resources":{"Limits":' + srt(sp.resources?.limits) + ',"Requests":' + srt(sp.resources?.requests) + '}' +
      ',"VolumeName":"","StorageClassName":' + (sp.storageClassName != null ? JSON.stringify(sp.storageClassName) : 'null') + ',"VolumeMode":"Filesystem","DataSource":null,"DataSourceRef":null,"VolumeAttributesClassName":null}' +
      ',"Status":{"Phase":"Pending","AccessModes":null,"Capacity":null,"Conditions":null,"AllocatedResources":null,"AllocatedResourceStatuses":null,"CurrentVolumeAttributesClassName":null,"ModifyVolumeStatus":null,"HealthStatus":null}}';
  }).join(',') + ']';
  const vcImmutable = d => `The StatefulSet "ledger" is invalid: spec.volumeClaimTemplates: Invalid value: ${vcJSON(d.spec.volumeClaimTemplates)}: field is immutable`;
  const vcPod = (c, i) => ({ name: 'ledger-' + i, uid: VC_UID[i] || execId('vc/' + i), rev: VC_HASH, age: i < 3 ? '41d' : '5s', node: VC_NODE[i % 3], ip: VC_IP[i] || '10.244.2.' + (180 + i),
    ready: '1/1', status: 'Running', restarts: 0,
    labels: { app: 'ledger', 'apps.kubernetes.io/pod-index': String(i), 'controller-revision-hash': VC_HASH, 'statefulset.kubernetes.io/pod-name': 'ledger-' + i } });
  const vcPvc = (i, labels) => ({ name: 'data-ledger-' + i, vol: VC_VOL[i] || 'pvc-' + execId('vcp/' + i).slice(0, 8) + '-6e1d-4c3a-9b72-' + execId('vcq/' + i).slice(0, 12), age: i < 3 ? '41d' : '5s', labels });
  function vcSync(c, verb) {
    if (verb === 'initial') return;
    const n = c.manifest.spec.replicas ?? 1;
    c.pods = c.pods.filter(p => Number(p.name.split('-')[1]) < n);
    for (let i = 0; i < n; i++) {
      if (!c.pods.some(p => p.name === 'ledger-' + i)) { c.pods.push(vcPod(c, i)); c.stsEv.push(['SuccessfulCreate', '5s', `Create Pod ledger-${i} in StatefulSet ledger successful`]); }
      if (!c.pvcs.some(p => p.name === 'data-ledger-' + i)) {
        c.pvcs.push(vcPvc(i, { app: 'ledger', ...vcLabelsOf(c.manifest) }));
        c.stsEv.push(['SuccessfulCreate', '5s', `Create Claim data-ledger-${i} Pod ledger-${i} in StatefulSet ledger success`]);
      }
    }
    c.pods.sort((a, b) => a.name < b.name ? -1 : 1);
  }
  const vcFileOK = c => canon(vcLabelsOf(c.lastApplied || vcOld)) === canon({ backup: 'daily' });
  const vcOK = c => !c.deleted && canon(vcLabelsOf(c.manifest)) === canon({ backup: 'daily' }) && vcFileOK(c) &&
    c.pods.length === 3 && c.pods.every((p, i) => p.uid === VC_UID[i]) && c.pvcs.filter(p => p.labels.backup === 'daily').length === 3;
  function vcPvcGet(s, m) {
    const c = s.cluster, a = words(m[1] || '');
    let sel = '', show = false, wide = false; const names = [];
    for (let i = 0; i < a.length; i++) {
      if (a[i] === '-l' || a[i] === '--selector') sel = a[++i] || '';
      else if (/^(?:-l|--selector)=/.test(a[i])) sel = a[i].split('=').slice(1).join('=');
      else if (a[i] === '--show-labels') show = true;
      else if (a[i] === '-o' && a[i + 1] === 'wide' || a[i] === '-o=wide' || a[i] === '-owide') { wide = true; if (a[i] === '-o') i++; }
      else if (a[i].startsWith('-')) return { pass: true };
      else names.push(a[i].replace(/^(?:pvc|persistentvolumeclaims?)\//, ''));
    }
    const match = l => !sel || sel.split(',').every(t => { const [k, v] = t.split('='); return v == null ? k in l : l[k] === v; });
    const rows = c.pvcs.filter(p => (!names.length || names.includes(p.name)) && match(p.labels)).sort((x, y) => x.name < y.name ? -1 : 1);
    if (names.length && !rows.length) return notFound('persistentvolumeclaims', names[0]);
    if (!rows.length) return 'No resources found in payments namespace.';
    if (sel === 'backup=daily' && vcOK(c) && rows.length === 3) record(s, 'backup', '');
    const head = ['NAME', 'STATUS', 'VOLUME', 'CAPACITY', 'ACCESS MODES', 'STORAGECLASS', 'VOLUMEATTRIBUTESCLASS', 'AGE', ...(wide ? ['VOLUMEMODE'] : []), ...(show ? ['LABELS'] : [])];
    return tbl([head, ...rows.map(p => [p.name, 'Bound', p.vol, '1Gi', 'RWO', 'standard', '<unset>', p.age, ...(wide ? ['Filesystem'] : []),
      ...(show ? [Object.keys(p.labels).sort().map(k => k + '=' + p.labels[k]).join(',')] : [])])]);
  }
  function vcLabel(s, m) {
    const c = s.cluster, a = words(m[1]);
    let sel = '', over = false; const names = [], pairs = [];
    for (let i = 0; i < a.length; i++) {
      if (a[i] === '-l' || a[i] === '--selector') sel = a[++i] || '';
      else if (/^(?:-l|--selector)=/.test(a[i])) sel = a[i].split('=').slice(1).join('=');
      else if (a[i] === '--overwrite') over = true;
      else if (a[i] === '--all') sel = '*';
      else if (a[i].startsWith('-')) return { unscripted: 'kubectl label pvc ' + a[i] };
      else if (/^[\w./-]+=[\w.-]*$/.test(a[i]) || /^[\w./-]+-$/.test(a[i])) pairs.push(a[i]);
      else names.push(a[i].replace(/^(?:pvc|persistentvolumeclaims?)\//, ''));
    }
    if (!pairs.length) return bad('error: at least one label update is required');
    const match = l => sel === '*' || !sel || sel.split(',').every(t => { const [k, v] = t.split('='); return v == null ? k in l : l[k] === v; });
    const targets = names.length ? names.map(n => c.pvcs.find(p => p.name === n) || n) : c.pvcs.filter(p => match(p.labels));
    if (!names.length && !sel) return bad('error: resource(s) were provided, but no name was specified');
    const out = [];
    for (const t of targets) {
      if (typeof t === 'string') return bad(`Error from server (NotFound): persistentvolumeclaims "${t}" not found`);
      for (const pr of pairs) {
        const [k, v] = pr.endsWith('-') ? [pr.slice(0, -1), null] : pr.split('=');
        if (v != null && t.labels[k] != null && t.labels[k] !== v && !over) return bad(`error: '${k}' already has a value (${t.labels[k]}), and --overwrite is false`);
      }
      const before = canon(t.labels);
      for (const pr of pairs) { if (pr.endsWith('-')) delete t.labels[pr.slice(0, -1)]; else { const [k, v] = pr.split('='); t.labels[k] = v; } }
      out.push(`persistentvolumeclaim/${t.name} ${canon(t.labels) === before ? 'not labeled' : pr0(pairs) ? 'unlabeled' : 'labeled'}`);
    }
    if (!out.length) return 'No resources found in payments namespace.';
    changed(s);
    return out.join('\n');
  }
  const pr0 = pairs => pairs.every(p => p.endsWith('-'));
  function vcDescribe(d, c) {
    const n = d.spec.replicas ?? 1, template = describeDeploy(d).split('Pod Template:\n')[1].split('\nConditions:')[0];
    const lab = vcLabelsOf(d), labs = Object.keys(lab).sort().map(k => k + '=' + lab[k]);
    const ev = c.stsEv.slice(-10);
    return `Name:                   ledger
Namespace:              payments
CreationTimestamp:      ${c.recreated ? 'Sat, 12 Dec 2026 02:31:07 +0000' : 'Sat, 31 Oct 2026 09:12:40 +0000'}
Selector:               app=ledger
Labels:                 <none>
Annotations:            <none>
Service Name:           ledger
Pod Management Policy:  OrderedReady
Replicas:               ${n} desired | ${c.pods.length} total
Update Strategy:        RollingUpdate
  Partition:            0
  MaxUnavailable:       1
Persistent Volume Claim Retention Policy:
  WhenDeleted:  Retain
  WhenScaled:   Retain
Pods Status:    ${c.pods.length} Running / 0 Waiting / 0 Succeeded / 0 Failed
Pod Template:
${template}
Volume Claims:
  Name:          data
  StorageClass:
  Labels:        ${labs.length ? labs.join('\n                 ') : '<none>'}
  Annotations:   <none>
  Capacity:      1Gi
  Access Modes:  [ReadWriteOnce]
Events:${ev.length ? '\n' + describeTable([['Type', 'Reason', 'Age', 'From', 'Message'], ['----', '------', '----', '----', '-------'], ...ev.map(([r, a, m]) => ['Normal', r, a, 'statefulset-controller', m])]) : '          <none>'}`;
  }
  const vcMission = controllerMission({
    file: vcFile, source: vcSource, nodeAge: '42d', fileDesc: 'ledger StatefulSet (PR #812 merge ho chuka; CI yahi file apply karta hai)',
    files: { 'backup-report.txt': { content: `snapper nightly backup — 12 Dec 2026 02:00 UTC
selector: backup=daily (saare namespaces)
  orders/data-orders-0 ......... OK  2.1 GiB
  orders/data-orders-1 ......... OK  2.1 GiB
  risk/model-cache ............. OK  0.4 GiB
payments: 0 PVCs mile (backup=daily). ledger ka backup NAHI hua.

CI (deploy-payments #2291): FAILED — kubectl apply -f ledger.yaml
`, desc: 'Raat 2 baje ki backup report + CI ka haal', apply: () => '(simulator) backup-report.txt sirf padhne ke liye hai. Apply ledger.yaml ko karo.' } },
    strict: true, names: c => [...c.pods.map(p => p.name), 'ledger', VC_HASH, ...c.pvcs.map(p => p.name)],
    strictTypes: 'pods?|po|sts|statefulsets?|pvc|persistentvolumeclaims?|controllerrevisions?|all',
    cluster: (() => {
      const c = { stsEv: [], recreated: false };
      c.pods = [0, 1, 2].map(i => vcPod(c, i));
      c.pvcs = [0, 1, 2].map(i => vcPvc(i, { app: 'ledger' }));
      return c;
    })(),
    sync: vcSync,
    status: c => ({ replicas: c.pods.length, readyReplicas: c.pods.length, availableReplicas: c.pods.length, currentReplicas: c.pods.length, updatedReplicas: c.pods.length,
      currentRevision: VC_HASH, updateRevision: VC_HASH }),
    age: c => c.recreated ? '9s' : '41d',
    // StatefulSet Pod mein VCT wala volume bhi hota hai (kind: data → PersistentVolumeClaim data-ledger-N).
    specFor: (c, p) => ({ ...podSpec(c.manifest), volumes: [{ name: 'data', persistentVolumeClaim: { claimName: 'data-' + p.name } }, ...(podSpec(c.manifest).volumes || [])] }),
    podOptions: (c, p) => ({ owner: c.deleted ? undefined : 'StatefulSet/ledger', phase: 'Running', events: [] }),
    describe: vcDescribe,
    precheck: (s, doc) => {
      const live = s.cluster.deleted ? null : s.cluster.manifest;
      const strip = d => { const x = KG.cloneCluster(d.spec); delete x.replicas; delete x.volumeClaimTemplates; return canon(x); };
      if (strip(doc) !== strip(vcOld)) return '(simulator) Is mission mein sirf volumeClaimTemplates ke labels aur replicas badlo. Baaki fields (Pod template, serviceName, selector, podManagementPolicy) badalna scripted nahi.';
      const t = doc.spec.volumeClaimTemplates || [];
      if (t.length !== 1 || t[0].metadata?.name !== 'data' || canon(t[0].spec) !== canon(vcOld.spec.volumeClaimTemplates[0].spec) || Object.keys(t[0].metadata).some(k => !['name', 'labels'].includes(k)))
        return '(simulator) Is mission mein volumeClaimTemplates mein sirf labels badlo (naam data, size 1Gi wahi).';
      if (live && canon(doc.spec.volumeClaimTemplates) !== canon(live.spec.volumeClaimTemplates)) { record(s, 'immutable', ''); return vcImmutable(doc); }
      return '';
    },
    preReads: [
      rule('delete ' + sts + '[ /]ledger --cascade[ =]orphan', s => {
        const c = s.cluster; if (c.deleted) return notFound('statefulsets.apps', 'ledger');
        c.deleted = true; c.recreated = true; c.stsEv = []; changed(s);
        return 'statefulset.apps "ledger" deleted from payments namespace';
      }),
      rule('delete ' + sts + '[ /]ledger(?: --cascade[ =](?:background|foreground|true))?(?: --wait[ =]\\w+)?', () =>
        '(simulator) Bina --cascade=orphan ke StatefulSet delete karna is mission mein scripted nahi. Asli cluster par (kind par dekha) isse teeno ledger Pods ek saath Terminating ho jaate: poora outage. PVCs bach jaate, par payments band.'),
      rule('replace --force -f ledger\\.yaml', () => '(simulator) replace --force is mission mein scripted nahi. Asli cluster par (kind par dekha) yeh pehle StatefulSet ko poora delete karta hai: "statefulset.apps "ledger" deleted", aur teeno Pods Terminating. Outage.'),
      rule('replace -f ledger\\.yaml', s => {
        const d = KG.yaml.parse(s.edited?.[vcFile] ?? vcSource);
        if (s.cluster.deleted) return bad('Error from server (NotFound): error when replacing "ledger.yaml": statefulsets.apps "ledger" not found');
        if (canon(d.spec.volumeClaimTemplates) !== canon(s.cluster.manifest.spec.volumeClaimTemplates)) { record(s, 'immutable', ''); return bad(vcImmutable(d)); }
        return { pass: true };
      }),
      rule('get (?:pvc|persistentvolumeclaims?)((?: \\S+)*)', vcPvcGet),
      rule('label (?:pvc|persistentvolumeclaims?)((?: \\S+)+)', vcLabel),
      rule('label (?:pvc|persistentvolumeclaims?)/(\\S+(?: \\S+)*)', (s, m) => vcLabel(s, [m[0], m[1]])),
      rule('rollout status ' + sts + '[ /]ledger(?: --timeout[ =]\\d+[sm])?', s => s.cluster.deleted ? notFound('statefulsets.apps', 'ledger')
        : `partitioned roll out complete: ${s.cluster.pods.length} new pods have been updated...`),
      rule('exec (?:-it? )?(?:pod/)?(ledger-\\d) -- cat /data/ledger\\.txt', (s, m) => s.cluster.pods.some(p => p.name === m[1]) ? 'ledger data ' + m[1] : notFound('pods', m[1])),
      rule('get (?:pods?|po) -o[ =]?jsonpath=([\'"]?)\\{range \\.items\\[\\*\\]\\}\\{\\.metadata\\.name\\}(.*)\\1', (s, m) => {
        const c = s.cluster;
        if (/ownerReferences/.test(m[2])) return c.pods.map(p => `${p.name} ${c.deleted ? '' : 'StatefulSet/ledger'}`).join('\n');
        if (/metadata\.uid/.test(m[2])) return c.pods.map(p => `${p.name} ${p.uid}`).join('\n');
        return { pass: true };
      }),
    ],
    reads: [],
    writes: () => [],
    goal: 'Ledger ki teeno disks raat ke backup mein aayein (label backup=daily), CI phir green ho, aur ledger ke Pods ek second bhi band na hon.',
    tasks: [seen('CI ka error khud dekho: kubectl apply -f ledger.yaml kyun fail hota hai?', 'immutable'),
      after('Fix ke baad saboot: kubectl get pvc -l backup=daily mein ledger ki teeno disks.', 'backup', vcOK)],
    solution: ['cat backup-report.txt', 'kubectl apply -f ledger.yaml', 'kubectl get pvc --show-labels',
      'kubectl delete sts ledger --cascade=orphan', 'kubectl get pods', 'kubectl apply -f ledger.yaml', 'kubectl rollout status sts/ledger',
      'kubectl get pvc --show-labels', 'kubectl label pvc -l app=ledger backup=daily', 'kubectl get pvc -l backup=daily'],
    why: ['Backup ne ledger ki disks chhod di, aur CI laal hai.', 'Asli error: volumeClaimTemplates ban jaane ke baad badal nahi sakte (field is immutable).',
      'Abhi PVCs par sirf app=ledger hai.', 'Sirf StatefulSet object hatao; Pods aur PVCs chalte rahein (orphan).', 'Teeno Pods abhi bhi Running.',
      'Naya StatefulSet (label ke saath) banta hai aur wahi Pods apna leta hai.', 'Pods wahi, kuch restart nahi hua.',
      'Template mein label hai, par purane PVCs par nahi: template sirf naye PVC ke liye hai.', 'Purani teeno disks par label khud lagao.', 'Backup wali query ab teeno disks dikhati hai.'],
    hints: ['CI ka error padho: kaunsi field "immutable" hai? Kubernetes StatefulSet ke kuch hisse banne ke baad badalne nahi deta. Par StatefulSet object hata kar dobara banaya ja sakta hai, Pods ko chhue bina.',
      'kubectl delete sts ledger --cascade=orphan (Pods aur PVCs chalte rehte hain), phir kubectl apply -f ledger.yaml. Template sirf naye PVCs par lagta hai: purane teeno par kubectl label pvc khud karo.'],
    cause: 'PR #812 ne StatefulSet ke volumeClaimTemplates mein label joda. Yeh hissa StatefulSet banne ke baad badal nahi sakta, isliye har CI apply "field is immutable" par fail hua. Aur template sirf naye PVC banate waqt kaam aata hai: purani teeno disks par label kabhi apne aap nahi lagta. Isliye backup ne ledger ko chhod diya.',
    successText: 'Ledger ki disks ab backup mein, CI green, aur ek bhi Pod restart nahi hua.<br>Agli baar: volumeClaimTemplates (size, labels, storageClass) badalna = StatefulSet ko --cascade=orphan se hatao, naya apply karo, aur purane PVCs ko khud badlo.',
  });
  vcMission.cluster.lastApplied = vcOld;
  vcMission.cluster.manifest = KG.cloneCluster(vcOld);

  /* ===================== L50 — Service mein ghuspaithiya (lab 69) =====================
     kind cap-b13 out-s2 / out-s3 (v1.37, Service targetPort: 8080 number):
     - pay-backfill (pay-api ki copy, label app=pay-api, koi port/probe nahi) → Ready → Service ke Endpoints mein.
       30 curl: 17 ok, 13 "curl: (7) Failed to connect to pay-api port 80 after 0 ms: Could not connect to server" (exit 7).
     - (out-s, targetPort: http naam se: backfill ka port <unset>, traffic nahi gaya. Isliye lab mein number wala port.)
     - Selector badla → "spec.selector: Invalid value: {...}: field is immutable". Sirf template badla → "`selector` does not match template `labels`".
     - delete deploy + naya apply (app=pay-backfill) → Endpoints sirf pay-api; RS pay-backfill-ccd9484d4.
     - Galat: Service selector app=pay-api,tier=api (pehle) → Endpoints <none>, curl (7) sab. Pod ka label badla → RS naya Pod
       (app=pay-api) bana deta hai, purana Pod bina maalik chalta rehta hai (do backfill workers). */
  const sbFile = 'pay-backfill.yaml';
  const sbSource = `# 01:30 data team (DATA-88): ledger_v2 backfill. pay-api ki manifest copy karke command badla.
apiVersion: apps/v1
kind: Deployment
metadata:
  name: pay-backfill
  namespace: payments
spec:
  replicas: 1
  selector:
    matchLabels:
      app: pay-api
      job: backfill
  template:
    metadata:
      labels:
        app: pay-api
        job: backfill
    spec:
      terminationGracePeriodSeconds: 1
      containers:
      - name: api
        image: python:3.12-alpine
        command: [python, -u, /code/app.py, backfill]
        volumeMounts:
        - name: code
          mountPath: /code
      volumes:
      - name: code
        configMap:
          name: pay-code
`;
  const sbApiSource = `# pay-api + uski Service (sirf padhne ke liye; is incident mein inhe mat chhedo)
apiVersion: apps/v1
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
      terminationGracePeriodSeconds: 1
      containers:
      - name: api
        image: python:3.12-alpine
        command: [python, -u, /code/app.py, api]
        ports:
        - name: http
          containerPort: 8080
        readinessProbe:
          httpGet:
            path: /healthz
            port: http
          periodSeconds: 2
        volumeMounts:
        - name: code
          mountPath: /code
      volumes:
      - name: code
        configMap:
          name: pay-code
---
apiVersion: v1
kind: Service
metadata:
  name: pay-api
  namespace: payments
spec:
  selector:
    app: pay-api
  ports:
  - name: http
    port: 80
    targetPort: 8080
`;
  const SB_SVC_IP = '10.96.168.249', SB_OLD_RS = 'pay-backfill-7bfbcbfcd4';
  const sbApiDoc = KG.yaml.parse(sbApiSource.split('\n---\n')[0]);
  const sbSel = d => d.spec?.selector?.matchLabels || {};
  const sbTpl = d => d.spec?.template?.metadata?.labels || {};
  const sbMatch = (labels, sel) => Object.keys(sel).length > 0 && Object.entries(sel).every(([k, v]) => labels[k] === v);
  const sbLabelStr = l => Object.keys(l).sort().map(k => k + '=' + l[k]).join(',');
  const sbPod = (name, kind, rs, ip, node, age, labels) => ({ name, kind, rs, owner: rs ? 'ReplicaSet/' + rs : null, ip, node, age, ready: '1/1', status: 'Running', restarts: 0, labels });
  const SB_FIXED_KEY = (() => { const d = KG.yaml.parse(sbSource); d.spec.selector.matchLabels.app = 'pay-backfill'; d.spec.template.metadata.labels.app = 'pay-backfill'; return canon(d.spec.template); })();
  const sbRsName = c => canon(c.manifest.spec.template) === SB_FIXED_KEY ? 'pay-backfill-ccd9484d4' : canon(c.manifest.spec.template) === canon(KG.yaml.parse(sbSource).spec.template) ? SB_OLD_RS
    : 'pay-backfill-' + rsHash(canon(c.manifest.spec.template)).slice(0, 9);
  const SB_IPS = ['10.244.2.185', '10.244.1.62', '10.244.2.188', '10.244.1.64', '10.244.2.190', '10.244.1.66'];
  const sbNewPod = (c, rs) => {
    const known = { 'pay-backfill-ccd9484d4': 'kbl89' }[rs], n = c.made++;
    const name = rs + '-' + (rs === SB_OLD_RS && n === 0 ? '4q7tv' : known && !c.pods.some(p => p.name === rs + '-' + known) ? known : podSuffix(rs + '/' + n));
    return { ...sbPod(name, 'backfill', rs, SB_IPS[n % SB_IPS.length], n % 2 ? 'gurukul-worker' : 'gurukul-worker2', '3s',
      { ...sbTpl(c.manifest), 'pod-template-hash': rs.split('-').pop() }), born: c.ticks || 0 };
  };
  // Deployment controller: apne RS ke Pods replicas jitne rakho (orphan Pods ko nahi chhoota).
  function sbReconcile(c) {
    if (c.deleted) return;
    const rs = sbRsName(c), want = c.manifest.spec.replicas ?? 1;
    const mine = c.pods.filter(p => p.kind === 'backfill' && p.owner && p.owner.startsWith('ReplicaSet/pay-backfill'));
    // Naya template → purane RS ke Pods hatao (Recreate jaisa, ek hi Pod hai)
    c.pods = c.pods.filter(p => !(mine.includes(p) && p.rs !== rs));
    let have = c.pods.filter(p => p.kind === 'backfill' && p.rs === rs && p.owner);
    while (have.length > want) { const x = have.pop(); c.pods = c.pods.filter(p => p !== x); }
    while (have.length < want) { const np = sbNewPod(c, rs); c.pods.push(np); have.push(np); }
    c.rs = rs;
  }
  const sbEps = c => c.pods.filter(p => p.kind !== 'client' && p.status === 'Running' && sbMatch(p.labels, c.svcSel));
  const sbOrder = c => {   // EndpointSlice ka order (kind: purane pehle)
    const e = sbEps(c); return [...e.filter(p => p.kind === 'api'), ...e.filter(p => p.kind !== 'api')];
  };
  const sbWorkers = c => c.pods.filter(p => p.kind === 'backfill' && p.status === 'Running');
  const sbFileOK = c => c.lastApplied && canon(sbSel(c.lastApplied)) === canon(sbSel(c.manifest)) && canon(sbTpl(c.lastApplied)) === canon(sbTpl(c.manifest)) &&
    (c.lastApplied.spec.replicas ?? 1) === (c.manifest.spec.replicas ?? 1);
  const sbOK = c => !c.deleted && sbFileOK(c) && canon(c.svcSel) === canon({ app: 'pay-api' }) &&
    sbEps(c).length === 2 && sbEps(c).every(p => p.kind === 'api') && sbWorkers(c).length === 1 && sbWorkers(c)[0].owner === 'ReplicaSet/' + c.rs;
  const sbSeen = (s, out) => { if (sbWorkers(s.cluster).some(p => out.includes(p.ip) || out.includes(p.name)) && sbEps(s.cluster).some(p => p.kind === 'backfill')) record(s, 'imposter', out); };
  // curl ka order: asli kind run (out-s2, -sS 12 baar): F,ok,ok,F,ok,F,ok,ok,ok,F,F,F
  const SB_SEQ = [1, 0, 0, 1, 0, 1, 0, 0, 0, 1, 1, 1];
  function sbPick(c) {
    const e = sbOrder(c), bad = e.filter(p => p.kind !== 'api'), ok = e.filter(p => p.kind === 'api');
    const i = c.rr++;
    if (!bad.length) return ok[i % ok.length];
    if (!ok.length) return bad[i % bad.length];
    return SB_SEQ[i % SB_SEQ.length] ? bad[(c.badN++) % bad.length] : ok[(c.okN++) % ok.length];
  }
  const sbClient = { name: 'client', ip: '10.244.1.57', node: 'gurukul-worker' };
  const sbHTTP = http({ host: 'pay-api', svcIP: SB_SVC_IP, port: 80, clientsOnly: true, kind: 'python', clients: [sbClient],
    backends: [], endpointPort: c => sbEps(c).length ? 8080 : null,
    serve: (c, path, port, client, via) => {
      const target = via === 'svc' ? sbPick(c) : null;
      if (!target) return { code: 0, ms: 0 };
      return target.kind === 'api' ? { code: 200, body: `pay-api v7 ok pod=${target.name}`, raw: true, server: 'BaseHTTP/0.6 Python/3.12.13' } : { code: 0, ms: 0 };
    },
    onRequest: (s, r, t) => { if (t.via === 'svc' && r.code === 200 && sbOK(s.cluster)) record(s, 'calls', ''); if (t.via === 'svc' && !r.code) record(s, 'refused', ''); },
  });
  // Seedha Pod IP par curl (kind: backfill IP:8080 → refused; api IP:8080 → ok)
  const sbDirect = rule('exec (?:pod/)?client -- curl((?: -\\S+)*) (?:http://)?(10\\.244\\.\\d+\\.\\d+):(\\d+)(/\\S*)?', (s, m) => {
    const p = s.cluster.pods.find(x => x.ip === m[2]);
    if (p && p.kind === 'api' && m[3] === '8080') return `pay-api v7 ok pod=${p.name}`;
    return bad(`curl: (7) Failed to connect to ${m[2]} port ${m[3]} after 0 ms: Could not connect to server\ncommand terminated with exit code 7`);
  });
  function sbPodsTable(s, line) {
    const c = s.cluster, a = words(line);
    let wide = false, show = false, sel = '', cols = [];
    const names = [];
    for (let i = 0; i < a.length; i++) {
      const x = a[i];
      if (x === '-o' && a[i + 1] === 'wide' || x === '-owide' || x === '-o=wide') { wide = true; if (x === '-o') i++; }
      else if (x === '--show-labels') show = true;
      else if (x === '-l' || x === '--selector') sel = a[++i] || '';
      else if (/^(?:-l|--selector)=/.test(x)) sel = x.split('=').slice(1).join('=');
      else if (x === '-L' || x === '--label-columns') cols.push(...(a[++i] || '').split(','));
      else if (x.startsWith('-')) return { pass: true };
      else names.push(x);
    }
    if (names.length) return { pass: true };
    const want = Object.fromEntries(sel ? sel.split(',').map(t => t.split('=')) : []);
    const rows = c.pods.filter(p => !sel || Object.entries(want).every(([k, v]) => v == null ? k in p.labels : p.labels[k] === v)).sort((x, y) => x.name < y.name ? -1 : 1);
    if (!rows.length) return 'No resources found in payments namespace.';
    const out = tbl([['NAME', 'READY', 'STATUS', 'RESTARTS', 'AGE', ...(wide ? ['IP', 'NODE', 'NOMINATED NODE', 'READINESS GATES'] : []), ...cols.map(x => x.toUpperCase()), ...(show ? ['LABELS'] : [])],
      ...rows.map(p => [p.name, p.ready, p.status, p.restarts, p.age, ...(wide ? [p.ip, p.node, '<none>', '<none>'] : []), ...cols.map(k => p.labels[k] ?? ''), ...(show ? [sbLabelStr(p.labels) || '<none>'] : [])])]);
    sbSeen(s, sel && sbMatch({ ...want }, { app: 'pay-api' }) ? out : '');
    return out;
  }
  const sbDescribeSvc = c => `Name:                     pay-api
Namespace:                payments
Labels:                   <none>
Annotations:              <none>
Selector:                 ${sbLabelStr(c.svcSel)}
Type:                     ClusterIP
IP Family Policy:         SingleStack
IP Families:              IPv4
IP:                       ${SB_SVC_IP}
IPs:                      ${SB_SVC_IP}
Port:                     http  80/TCP
TargetPort:               8080/TCP
Endpoints:                ${sbOrder(c).map(p => p.ip + ':8080').join(',')}
Session Affinity:         None
Internal Traffic Policy:  Cluster
Events:                   <none>`;
  const sbLog = (c, p, n) => {
    if (p.kind === 'api') return 'INFO pay-api v7 listening :8080';
    if (p.kind !== 'backfill') return '';
    const k = p.age === '52m' ? 620 + (c.ticks || 0) : 1 + (c.ticks || 0) - (p.born || 0);
    return ['INFO pay-api v7 backfill worker: no HTTP server, filling ledger_v2', ...Array.from({ length: Math.max(1, Math.min(k, 400)) }, (_, i) => `INFO backfill rows=${(Math.max(0, k - 400) + i + 1) * 500}`)].join('\n');
  };
  const sbDeployRow = (c, w) => {
    const rows = [['pay-api', '2/2', 2, 2, '6d', ...(w ? ['api', 'python:3.12-alpine', 'app=pay-api'] : [])]];
    if (!c.deleted) { const n = c.manifest.spec.replicas ?? 1, have = c.pods.filter(p => p.rs === c.rs && p.owner).length;
      rows.push(['pay-backfill', `${have}/${n}`, have, have, c.created ? '3s' : '52m', ...(w ? ['api', 'python:3.12-alpine', sbLabelStr(sbSel(c.manifest))] : [])]); }
    return tbl([['NAME', 'READY', 'UP-TO-DATE', 'AVAILABLE', 'AGE', ...(w ? ['CONTAINERS', 'IMAGES', 'SELECTOR'] : [])], ...rows]);
  };
  let sbInstall = null;
  const sbMission = mission({
    file: sbFile, source: sbSource, resource: 'deployment.apps', manageDeletion: true, fileDesc: 'pay-backfill Deployment (DATA-88, data team ki file)',
    files: { 'pay-api.yaml': { content: sbApiSource, desc: 'pay-api Deployment + Service (sirf padhne ke liye)', apply: () => '(simulator) pay-api.yaml is mission mein sirf padhne ke liye hai. pay-api theek chal raha hai; dikkat kahin aur hai.' } },
    strict: true, names: c => [...c.pods.map(p => p.name), 'pay-api', 'pay-backfill', 'client', 'pay-code', SB_OLD_RS, 'pay-api-74b88dc9fc', ...(c.rs ? [c.rs] : [])],
    strictTypes: 'pods?|po|deploy|deployments?|rs|replicasets?|svc|services?|ep|endpoints?|endpointslices?|all',
    cluster: (() => {
      const api = { app: 'pay-api', 'pod-template-hash': '74b88dc9fc' };
      const c = { svcSel: { app: 'pay-api' }, rr: 0, okN: 0, badN: 0, made: 0, ticks: 0, rs: SB_OLD_RS, created: false };
      c.pods = [sbPod('client', 'client', null, '10.244.1.57', 'gurukul-worker', '6d', {}),
        sbPod('pay-api-74b88dc9fc-dgsc9', 'api', 'pay-api-74b88dc9fc', '10.244.1.56', 'gurukul-worker', '6d', { ...api }),
        sbPod('pay-api-74b88dc9fc-t2sbk', 'api', 'pay-api-74b88dc9fc', '10.244.2.182', 'gurukul-worker2', '6d', { ...api }),
        sbPod('pay-backfill-7bfbcbfcd4-j6kd4', 'backfill', SB_OLD_RS, '10.244.1.58', 'gurukul-worker', '52m', { app: 'pay-api', job: 'backfill', 'pod-template-hash': '7bfbcbfcd4' })];
      return c;
    })(),
    precheck: (s, doc) => {
      const base = KG.yaml.parse(sbSource), strip = d => { const x = KG.cloneCluster(d.spec); delete x.selector; delete x.replicas; delete x.template.metadata; return canon(x); };
      if (strip(doc) !== strip(base) || Object.keys(doc.spec.template.metadata || {}).some(k => k !== 'labels'))
        return '(simulator) Is mission mein pay-backfill ke sirf labels (selector + template) aur replicas badlo. Command, image ya volumes wahi rakho.';
      const sel = sbSel(doc), tpl = sbTpl(doc), live = s.cluster.deleted ? null : s.cluster.manifest;
      const fits = Object.keys(sel).length && Object.entries(sel).every(([k, v]) => tpl[k] === v);
      const selChanged = live && canon(sel) !== canon(sbSel(live));
      if (!fits && selChanged) return '(simulator) selector aur template ke labels ek jaise rakho (dono jagah wahi app aur job).';
      if (!fits) return `The Deployment "pay-backfill" is invalid: spec.template.metadata.labels: Invalid value: ${JSON.stringify(Object.fromEntries(Object.keys(tpl).sort().map(k => [k, tpl[k]])))}: \`selector\` does not match template \`labels\``;
      if (selChanged) return `The Deployment "pay-backfill" is invalid: spec.selector: Invalid value: {"matchLabels":${JSON.stringify(Object.fromEntries(Object.keys(sel).sort().map(k => [k, sel[k]])))}}: field is immutable`;
      return '';
    },
    onInstall: s => { const c = s.cluster; if (c.wasDeleted) { c.created = true; c.wasDeleted = false; } sbReconcile(c); },
    reads: [
      { re: /^kubectl (.+)$/, out: (s) => { s.cluster.ticks++; return { pass: true }; } },
      rule('get (?:pods?|po)((?: \\S+)*)', (s, m) => sbPodsTable(s, m[1] || '')),
      rule('get (?:deploy|deployments?(?:\\.apps)?)(?: (-o wide|-owide))?', (s, m) => sbDeployRow(s.cluster, !!m[1])),
      rule('get (?:rs|replicasets?(?:\\.apps)?)', s => { const c = s.cluster;
        const rows = [['pay-api-74b88dc9fc', 2, 2, 2, '6d']];
        if (!c.deleted) { const n = c.manifest.spec.replicas ?? 1; rows.push([c.rs, n, n, n, c.created ? '3s' : '52m']); }
        return tbl([['NAME', 'DESIRED', 'CURRENT', 'READY', 'AGE'], ...rows.sort((a, b) => a[0] < b[0] ? -1 : 1)]); }),
      rule('get (?:svc|services?)(?: pay-api)?(?: -o wide)?', (s, m) => tbl([['NAME', 'TYPE', 'CLUSTER-IP', 'EXTERNAL-IP', 'PORT(S)', 'AGE', ...(/wide/.test(m[0]) ? ['SELECTOR'] : [])],
        ['pay-api', 'ClusterIP', SB_SVC_IP, '<none>', '80/TCP', '6d', ...(/wide/.test(m[0]) ? [sbLabelStr(s.cluster.svcSel)] : [])]])),
      rule('describe (?:svc|services?)(?:[ /]pay-api)?', s => { const out = sbDescribeSvc(s.cluster); sbSeen(s, out); return out; }),
      rule('get (?:ep|endpoints?)(?:[ /]pay-api)?', s => { const e = sbEps(s.cluster).map(p => p.ip + ':8080').sort();
        const out = 'Warning: v1 Endpoints is deprecated in v1.33+; use discovery.k8s.io/v1 EndpointSlice\n' + tbl([['NAME', 'ENDPOINTS', 'AGE'], ['pay-api', e.join(',') || '<none>', '6d']]);
        sbSeen(s, out); return out; }),
      rule('get (?:endpointslices?(?:\\.discovery\\.k8s\\.io)?)(?: (?:-l|--selector)[ =]kubernetes.io/service-name=pay-api)?(?: -o wide)?', s => { const e = sbOrder(s.cluster);
        const out = tbl([['NAME', 'ADDRESSTYPE', 'PORTS', 'ENDPOINTS', 'AGE'], ['pay-api-9f5wm', 'IPv4', e.length ? '8080' : '<unset>', e.map(p => p.ip).join(',') || '<unset>', '6d']]);
        sbSeen(s, out); return out; }),
      rule('describe (?:deploy|deployments?(?:\\.apps)?)[ /](pay-api|pay-backfill)', (s, m) => {
        const c = s.cluster;
        if (m[1] === 'pay-api') return describeDeploy(sbApiDoc, { created: 'Sat, 05 Dec 2026 10:02:11 +0000', newRS: 'pay-api-74b88dc9fc', newCount: '2/2' });
        if (c.deleted) return notFound('deployments.apps', 'pay-backfill');
        const n = c.manifest.spec.replicas ?? 1;
        return describeDeploy(c.manifest, { created: c.created ? 'Sat, 12 Dec 2026 02:22:41 +0000' : 'Sat, 12 Dec 2026 01:30:05 +0000', newRS: c.rs, newCount: `${n}/${n}`,
          events: [['Normal', 'ScalingReplicaSet', c.created ? '3s' : '52m', 'deployment-controller', `Scaled up replica set ${c.rs} from 0 to ${n}`]] });
      }),
      rule('logs (deploy(?:ment)?/(pay-backfill|pay-api)|(?:pod/)?(\\S+))((?: --tail[ =]\\d+| -f| --follow)*)', (s, m) => {
        const c = s.cluster;
        if (/-f|--follow/.test(m[4] || '')) return '(simulator) -f se logs chalte rehte (Ctrl+C tak). Yahan --tail=5 lagao.';
        let p;
        if (m[2]) { if (m[2] === 'pay-backfill' && c.deleted) return notFound('deployments.apps', 'pay-backfill');
          p = m[2] === 'pay-api' ? c.pods.find(x => x.kind === 'api') : c.pods.find(x => x.kind === 'backfill' && x.rs === c.rs && x.owner); }
        else p = c.pods.find(x => x.name === m[3]);
        if (!p) return notFound('pods', m[3] || m[2]);
        const all = c.pods.filter(x => m[2] === 'pay-api' ? x.kind === 'api' : false);
        return (all.length > 1 ? `Found ${all.length} pods, using pod/${p.name}\n` : '') + tailOf(sbLog(c, p), m);
      }),
      sbDirect, ...sbHTTP,
      KG.incidentKit.workloadPods((c, p) => p.kind === 'api' ? podSpec(sbApiDoc) : p.kind === 'client' ? { containers: [{ name: 'client', image: 'curlimages/curl:8.11.1', command: ['sleep', 'infinity'] }] }
        : podSpec(c.deleted ? KG.yaml.parse(sbSource) : c.manifest), (c, p) => ({ owner: p.owner, phase: 'Running', events: [] })),
    ],
    writes: install => { sbInstall = install; return [
      rule('delete (?:deploy|deployments?(?:\\.apps)?)[ /]pay-backfill((?: --\\S+)*)', (s, m) => {
        const c = s.cluster; if (c.deleted) return notFound('deployments.apps', 'pay-backfill');
        const flags = m[1] || '';
        if (/--cascade[ =]orphan/.test(flags)) return '(simulator) --cascade=orphan is mission mein scripted nahi. Asli kind par dekha: bina maalik ReplicaSet ke labels (app=pay-api) pay-api Deployment ke selector se milte hain, toh pay-api use apna leta hai, 0 par laata hai, aur apni rollout history mein revision bana leta hai. Baad mein kisi ne kubectl rollout undo deploy/pay-api chalaya, toh pay-api ke Pods backfill worker ban jaate hain (saari calls fail). Real lab 69 mein khud dekho. Yahan seedha delete karo.';
        if (/--cascade[ =](?!background|foreground|true)/.test(flags)) return { unscripted: 'kubectl delete ' + flags.trim() };
        else c.pods = c.pods.filter(p => !(p.kind === 'backfill' && p.owner));
        c.deleted = true; c.wasDeleted = true; changed(s);
        return 'deployment.apps "pay-backfill" deleted from payments namespace';
      }),
      rule('delete (?:pods?|po)[ /](\\S+)', (s, m) => {
        const c = s.cluster, p = c.pods.find(x => x.name === m[1]);
        if (!p) return notFound('pods', m[1]);
        if (p.kind !== 'backfill') return '(simulator) pay-api ya client Pod delete karna is incident mein scripted nahi. Inka koi kasoor nahi.';
        c.pods = c.pods.filter(x => x !== p); sbReconcile(c); changed(s);
        return `pod "${p.name}" deleted from payments namespace`;
      }),
      rule('label (?:pods?|po)[ /]?(\\S+)((?: \\S+)+)', (s, m) => {
        const c = s.cluster, p = c.pods.find(x => x.name === m[1]);
        if (!p) return notFound('pods', m[1]);
        if (p.kind !== 'backfill') return '(simulator) Is mission mein sirf backfill Pod ka label badalna scripted hai.';
        const a = words(m[2]), over = a.includes('--overwrite'), pairs = a.filter(x => !x.startsWith('-'));
        if (a.some(x => x.startsWith('-') && x !== '--overwrite')) return { unscripted: 'kubectl label ' + a.find(x => x.startsWith('-') && x !== '--overwrite') };
        for (const pr of pairs) { const [k, v] = pr.split('='); if (v != null && p.labels[k] != null && p.labels[k] !== v && !over) return bad(`error: '${k}' already has a value (${p.labels[k]}), and --overwrite is false`); }
        for (const pr of pairs) { if (pr.endsWith('-')) delete p.labels[pr.slice(0, -1)]; else { const [k, v] = pr.split('='); p.labels[k] = v; } }
        // Pod ab RS ke selector se bahar → RS use chhod deta hai aur naya Pod banata hai (kind out-s3)
        if (p.owner && !c.deleted && !sbMatch(p.labels, sbSel(c.manifest))) { p.owner = null; sbReconcile(c); }
        changed(s);
        return `pod/${p.name} labeled`;
      }),
      rule('scale (?:deploy|deployments?(?:\\.apps)?)[ /]pay-backfill --replicas[ =](\\d+)', (s, m) => {
        const c = s.cluster; if (c.deleted) return notFound('deployments.apps', 'pay-backfill');
        const d = KG.cloneCluster(c.manifest); d.spec.replicas = Number(m[1]); return sbInstall(s, d, 'scaled');
      }),
      rule('set selector (?:svc|services?)[ /]?pay-api ([\'"]?)([\\w=,.-]+)\\1', (s, m) => {
        s.cluster.svcSel = Object.fromEntries(m[2].split(',').map(t => t.split('='))); changed(s);
        return 'service/pay-api selector updated';
      }),
      rule('rollout status (?:deploy|deployments?(?:\\.apps)?)[ /]pay-backfill(?: --timeout[ =]\\d+[sm])?', s => s.cluster.deleted ? notFound('deployments.apps', 'pay-backfill')
        : (s.cluster.created && !s.cluster.rolledOnce ? (s.cluster.rolledOnce = true, 'Waiting for deployment "pay-backfill" rollout to finish: 0 of 1 updated replicas are available...\n') : '') + 'deployment "pay-backfill" successfully rolled out'),
    ]; },
    goal: 'pay-api ki saari calls phir chalein, aur backfill (sirf EK worker) chalta rahe. Fix pay-backfill.yaml mein (data team ki file).',
    tasks: [seen('Dhoondho: pay-api Service ke peeche kaun kaun se Pods hain?', 'imposter'),
      after('Fix ke baad saboot: client se pay-api ko curl, aur jawab aaye.', 'calls', sbOK)],
    solution: ['kubectl exec client -- curl -sS http://pay-api/pay', 'kubectl exec client -- curl -sS http://pay-api/pay', 'kubectl get endpoints pay-api',
      'kubectl get pods -l app=pay-api -o wide', 'kubectl logs deploy/pay-backfill --tail=2',
      edit(sbFile, '      app: pay-api\n      job: backfill\n  template:', '      app: pay-backfill\n      job: backfill\n  template:'),
      edit(sbFile, '        app: pay-api\n        job: backfill\n', '        app: pay-backfill\n        job: backfill\n'),
      'kubectl apply -f pay-backfill.yaml', 'kubectl delete deploy pay-backfill', 'kubectl apply -f pay-backfill.yaml', 'kubectl rollout status deploy/pay-backfill',
      'kubectl get endpoints pay-api', 'kubectl exec client -- curl -sS http://pay-api/pay'],
    why: ['Kabhi chalta hai...', '...kabhi "Could not connect" (exit 7).', 'pay-api ke peeche 3 IP, jabki pay-api ke sirf 2 Pods hain.', 'Teesra IP backfill ka hai: uska label bhi app=pay-api.',
      'Backfill apna kaam kar raha hai, par uske paas port 8080 nahi.', 'Selector mein naya naam...', '...aur template mein bhi.', 'Selector ban jaane ke baad nahi badalta (field is immutable).',
      'Deployment hatao (backfill ka Pod bhi jaata hai; backfill apne checkpoint se dobara shuru hota hai).', 'Naye labels ke saath dobara banao.', 'Naya backfill Pod chal gaya.',
      'Ab sirf pay-api ke 2 IP.', 'Har call chalti hai.'],
    hints: ['Service apne Pods label se chunti hai, naam se nahi. kubectl get endpoints pay-api mein kitne IP hain? Har IP kis Pod ka hai (kubectl get pods -o wide)?',
      'Backfill ka label app=pay-api hai, isliye woh Service mein ghus gaya. Deployment ka selector banne ke baad nahi badalta: pay-backfill.yaml mein naya label (app: pay-backfill) likho, Deployment delete karo, phir apply.'],
    cause: 'Data team ne pay-backfill banane ke liye pay-api ki manifest copy ki, aur label app=pay-api wahi chhod diya. pay-api Service usi label se Pods chunti hai. Backfill Pod mein na port 8080 tha, na readiness probe, isliye woh Ready dikha aur Service ke peeche aa gaya. Har teesri call uske paas gayi aur "connection refused" mila.',
    successText: 'pay-api ki saari calls chal rahi hain, aur backfill ek hi worker se chal raha hai.<br>Agli baar: har workload ka apna label rakho (app: naam). Copy ki gayi manifest mein pehle labels badlo, aur Service ke Endpoints deploy ke baad zaroor dekho.',
  });
  sbMission.cluster.lastApplied = KG.yaml.parse(sbSource);

  /* ===================== L51 — /refunds kabhi live hi nahi hua (lab 70) =====================
     kind cap-b13 out-i / out-i2 (v1.37):
     - Purani file (extensions/v1beta1) → "error: resource mapping not found ... no matches for kind "Ingress" in version
       "extensions/v1beta1"\nensure CRDs are installed first". CI step allow_failure → pipeline hari dikhi.
     - Sirf apiVersion badla → patch error: strict decoding error: unknown field "...backend.serviceName" (har path ke liye).
     - pathType nahi → "is invalid: \n* ...pathType: Required value: pathType must be specified" (har path).
     - port.number: http → patch error "...: unrecognized type: int32". pathType: prefix → Unsupported value.
     - port.name: "80" → "must contain at least one letter (a-z)". Annotation + ingressClassName dono saath: chalta hai.
     - Update par annotation warning nahi aati (sirf create par). Kind mein controller nahi: ADDRESS khaali. */
  const lbFile = 'pay-web-ingress.yaml';
  const lbSource = `# k8s/pay-web-ingress.yaml — 2019 ki file. 3 din pehle /refunds route joda (PR #812).
apiVersion: extensions/v1beta1
kind: Ingress
metadata:
  name: pay-web
  namespace: payments
  annotations:
    kubernetes.io/ingress.class: nginx
spec:
  rules:
  - host: pay.chaipay.example
    http:
      paths:
      - path: /refunds
        backend:
          serviceName: pay-refunds
          servicePort: http
      - path: /
        backend:
          serviceName: pay-web
          servicePort: http
`;
  // Live object: upgrade ke waqt platform team ne v1 mein bana diya tha (sirf / route).
  const lbLive = { apiVersion: 'networking.k8s.io/v1', kind: 'Ingress', metadata: { name: 'pay-web', namespace: 'payments', annotations: { 'kubernetes.io/ingress.class': 'nginx' } },
    spec: { rules: [{ host: 'pay.chaipay.example', http: { paths: [{ path: '/', pathType: 'ImplementationSpecific', backend: { service: { name: 'pay-web', port: { name: 'http' } } } }] } }] } };
  const lbSmoke = `# smoke-test.sh (CI) — app mein chhota roop; asli lab mein poori bash script hai.
# Live Ingress padh kar check karta hai:
#   class            → nginx  (spec.ingressClassName, warna annotation kubernetes.io/ingress.class)
#   /                → pay-web
#   /refunds         → pay-refunds
#   /refunds/R-1001  → pay-refunds
# Matching ingress-nginx jaisi: Prefix / ImplementationSpecific = shuruaat mile (/refunds, /refunds/...),
# Exact = poora URL hi. Sabse lamba match jeetta hai.
# Chalao: ./smoke-test.sh
`;
  const lbCiLog = `[ci] deploy-web #4412  (3 din se har run mein yahi)
$ kubectl apply -f k8s/pay-web-ingress.yaml
error: resource mapping not found for name: "pay-web" namespace: "payments" from "k8s/pay-web-ingress.yaml": no matches for kind "Ingress" in version "extensions/v1beta1"
ensure CRDs are installed first
[ci] step "apply ingress" failed — allow_failure: true
[ci] pipeline: passed ✅
`;
  const LB_EP = { 'pay-web': '10.244.1.62:8080', 'pay-refunds': '10.244.1.63:8080' };
  const goMapL = v => v === null ? '<nil>' : Array.isArray(v) ? '[' + v.map(goMapL).join(' ') + ']'
    : typeof v === 'object' ? 'map[' + Object.keys(v).sort().map(k => k + ':' + goMapL(v[k])).join(' ') + ']' : String(v);
  const lbPaths = d => d.spec?.rules?.[0]?.http?.paths || [];
  const lbClass = d => d.spec?.ingressClassName || d.metadata?.annotations?.['kubernetes.io/ingress.class'] || '';
  function lbRoute(d, url) {
    let best = null, len = -1;
    for (const p of lbPaths(d)) {
      const ok = p.pathType === 'Exact' ? url === p.path : ['Prefix', 'ImplementationSpecific'].includes(p.pathType)
        ? p.path === '/' || url === p.path || url.startsWith(p.path.replace(/\/$/, '') + '/') : false;
      if (ok && p.path.length > len) { best = p.backend?.service?.name || null; len = p.path.length; }
    }
    return best || 'none';
  }
  function lbSmokeRun(c) {
    const lines = [], d = c.manifest;
    let fail = 0;
    const cls = lbClass(d);
    if (cls === 'nginx') lines.push('PASS  class → nginx'); else { lines.push(`FAIL  class → ${cls || '<none>'} (chahiye: nginx)`); fail++; }
    for (const [u, want] of [['/', 'pay-web'], ['/refunds', 'pay-refunds'], ['/refunds/R-1001', 'pay-refunds']]) {
      const got = lbRoute(d, u);
      if (got === want) lines.push(`PASS  ${u} → ${got}`); else { lines.push(`FAIL  ${u} → ${got} (chahiye: ${want})`); fail++; }
    }
    lines.push(fail ? `SMOKE FAIL: ${fail} check galat` : 'SMOKE OK');
    return { out: lines.join('\n'), fail };
  }
  // Jeet: jo file aakhri baar apply hui wahi live hai (CI wahi file lagayega), aur smoke poora PASS.
  const lbOK = c => !!c.lastApplied && canon(c.lastApplied) === canon(c.manifest) && c.manifest.apiVersion === 'networking.k8s.io/v1' && lbSmokeRun(c).fail === 0;
  function lbPatchError(s, doc, why) {
    const last = s.cluster.lastApplied || {};
    const la = goJSON({ ...doc, metadata: { annotations: {}, ...doc.metadata } }) + '\n';
    const ann = { 'kubectl.kubernetes.io/last-applied-configuration': la };
    const oa = last.metadata?.annotations || {}, na = doc.metadata?.annotations || {};
    for (const k of Object.keys(oa)) if (!(k in na)) ann[k] = null;
    for (const k of Object.keys(na)) if (na[k] !== oa[k]) ann[k] = na[k];
    const spec = {};
    for (const k of new Set([...Object.keys(last.spec || {}), ...Object.keys(doc.spec || {})]))
      if (JSON.stringify(last.spec?.[k]) !== JSON.stringify(doc.spec?.[k])) spec[k] = doc.spec?.[k] === undefined ? null : doc.spec[k];
    const patch = { metadata: { annotations: ann }, ...(Object.keys(spec).length ? { spec } : {}) };
    return 'The request is invalid: patch: Invalid value: ' + JSON.stringify(goMapL(patch)) + ': ' + why;
  }
  function lbValidate(s, doc, viaApply) {
    if (!viaApply) return '(simulator) Is mission mein Ingress sirf file se badlo: vi pay-web-ingress.yaml, phir kubectl apply -f pay-web-ingress.yaml.';
    if (doc?.kind !== 'Ingress' || doc.metadata?.name !== 'pay-web' || (doc.metadata?.namespace || 'payments') !== 'payments')
      return '(simulator) Is file mein payments namespace ka pay-web Ingress hi rehna chahiye.';
    if (doc.apiVersion !== 'networking.k8s.io/v1') {
      const out = `error: resource mapping not found for name: "pay-web" namespace: "payments" from "${lbFile}": no matches for kind "Ingress" in version "${doc.apiVersion}"\nensure CRDs are installed first`;
      record(s, 'ci', out);
      return out;
    }
    const sk = Object.keys(doc).find(k => !['apiVersion', 'kind', 'metadata', 'spec'].includes(k));
    if (sk) return lbPatchError(s, doc, `strict decoding error: unknown field "${sk}"`);
    const spec = doc.spec || {};
    if (spec.tls || spec.defaultBackend) return '(simulator) tls / defaultBackend is mission mein scripted nahi. Sirf rules aur class.';
    const unknown = [];
    const allow = (obj, keys, at) => { for (const k of Object.keys(obj || {})) if (!keys.includes(k)) unknown.push(`${at}.${k}`); };
    allow(spec, ['ingressClassName', 'rules', 'defaultBackend', 'tls'], 'spec');
    const rules = Array.isArray(spec.rules) ? spec.rules : [];
    if (rules.length !== 1 || rules[0]?.host !== 'pay.chaipay.example') return '(simulator) Ek hi rule rakho, host: pay.chaipay.example.';
    allow(rules[0], ['host', 'http'], 'spec.rules[0]');
    allow(rules[0].http, ['paths'], 'spec.rules[0].http');
    const paths = Array.isArray(rules[0].http?.paths) ? rules[0].http.paths : [];
    paths.forEach((p, j) => {
      const at = `spec.rules[0].http.paths[${j}]`;
      allow(p, ['path', 'pathType', 'backend'], at);
      allow(p.backend, ['service', 'resource'], at + '.backend');
      allow(p.backend?.service, ['name', 'port'], at + '.backend.service');
      allow(p.backend?.service?.port, ['name', 'number'], at + '.backend.service.port');
    });
    if (unknown.length) return lbPatchError(s, doc, 'strict decoding error: ' + unknown.map(f => `unknown field "${f}"`).join(', '));
    if (!paths.length) return '(simulator) Kam se kam / aur /refunds wale paths rakho.';
    for (const p of paths) {
      const port = p.backend?.service?.port;
      if (port?.number != null && typeof port.number !== 'number') return lbPatchError(s, doc, 'unrecognized type: int32');
      if (port?.name != null && typeof port.name !== 'string') return '(simulator) port.name text hona chahiye (jaise http). Number dena ho toh port.number: 80.';
      if (!p.backend?.service?.name || !port || (port.name == null) === (port.number == null) || p.backend.resource)
        return '(simulator) Har path ke backend mein service.name aur port (name: http YA number: 80, dono nahi) do.';
      if (!['pay-web', 'pay-refunds'].includes(p.backend.service.name)) return '(simulator) Backend Service pay-web ya pay-refunds hi rakho.';
      if (typeof p.path !== 'string' || !p.path.startsWith('/')) return '(simulator) path / se shuru hona chahiye, jaise /refunds.';
    }
    const errs = [];
    paths.forEach((p, j) => {
      const at = `spec.rules[0].http.paths[${j}]`;
      if (p.pathType == null) errs.push(`${at}.pathType: Required value: pathType must be specified`);
      else if (!['Exact', 'ImplementationSpecific', 'Prefix'].includes(p.pathType)) errs.push(`${at}.pathType: Unsupported value: "${p.pathType}": supported values: "Exact", "ImplementationSpecific", "Prefix"`);
      const pn = p.backend.service.port.name;
      if (typeof pn === 'string' && !/[a-z]/.test(pn)) errs.push(`${at}.backend.service.port.name: Invalid value: "${pn}": must contain at least one letter (a-z)`);
    });
    if (errs.length) return `The Ingress "pay-web" is invalid: ${errs.length === 1 ? errs[0] : '\n' + errs.map(e => '* ' + e).join('\n')}`;
    if (spec.ingressClassName != null && spec.ingressClassName !== 'nginx') return '(simulator) Is cluster mein ingress-nginx hi hai: class nginx rakho.';
    return true;
  }
  function lbDescribe(c) {
    const d = c.manifest, paths = lbPaths(d), w = Math.max(...paths.map(p => p.path.length)) + 3;
    const be = p => { const sv = p.backend.service; return `${sv.name}:${sv.port.name ?? sv.port.number} (${LB_EP[sv.name]})`; };
    const ann = d.metadata?.annotations?.['kubernetes.io/ingress.class'];
    return `Name:             pay-web
Labels:           <none>
Namespace:        payments
Address:
Ingress Class:    ${d.spec?.ingressClassName || '<none>'}
Default backend:  <default>
Rules:
  Host                 Path  Backends
  ----                 ----  --------
  pay.chaipay.example
${paths.map(p => ' '.repeat(23) + p.path.padEnd(w) + be(p)).join('\n')}
Annotations:           ${ann ? 'kubernetes.io/ingress.class: ' + ann : '<none>'}
Events:                <none>`;
  }
  const lbIng = '(?:ing|ingress|ingresses|ingress\\.networking\\.k8s\\.io)';
  const lbMission = mission({
    file: lbFile, source: lbSource, resource: 'ingress.networking.k8s.io', fileDesc: 'pay-web ka Ingress (app repo, CI isse apply karta hai)',
    files: {
      'ci-deploy.log': { content: lbCiLog, desc: 'CI job deploy-web ka log (sirf padhne ke liye)', apply: () => '(simulator) ci-deploy.log sirf padhne ke liye hai. Apply pay-web-ingress.yaml ko karo.' },
      'smoke-test.sh': { content: lbSmoke, desc: 'CI smoke test (chalao: ./smoke-test.sh)', apply: () => '(simulator) smoke-test.sh script hai, manifest nahi. Chalao: ./smoke-test.sh' },
    },
    strict: true, names: () => ['pay-web', 'pay-refunds'],
    strictTypes: 'ing|ingress(?:es)?|ingressclass(?:es)?|svc|services?|pods?|po|ep|endpoints?|all',
    cluster: {},
    preValidate: lbValidate,
    reads: [
      { re: /^(?:\.\/|bash |sh )smoke-test\.sh$/, out: s => { const r = lbSmokeRun(s.cluster); if (!r.fail && lbOK(s.cluster)) record(s, 'smoke', r.out); else if (r.fail) record(s, 'smokefail', r.out); return r.fail ? bad(r.out) : r.out; } },
      rule(`get ${lbIng}(?: pay-web)?(?: -o wide)?`, s => tbl([['NAME', 'CLASS', 'HOSTS', 'ADDRESS', 'PORTS', 'AGE'], ['pay-web', s.cluster.manifest.spec.ingressClassName || '<none>', 'pay.chaipay.example', '', '80', '412d']])),
      rule(`describe ${lbIng}(?:[ /]pay-web)?`, s => lbDescribe(s.cluster)),
      objectRead(lbIng, 'pay-web', c => ({ ...c.manifest, metadata: { ...c.manifest.metadata, annotations: { ...c.manifest.metadata.annotations,
        'kubectl.kubernetes.io/last-applied-configuration': goJSON({ ...c.lastApplied, metadata: { annotations: {}, ...c.lastApplied.metadata } }) + '\n' } }, status: { loadBalancer: {} } })),
      rule('get (?:ingressclass|ingressclasses|ingressclass\\.networking\\.k8s\\.io)', () => 'No resources found'),
      rule('api-resources', () => '(simulator) poori list lambi hai; yahan networking wali lines:\ningressclasses                                   networking.k8s.io/v1              false        IngressClass\ningresses                           ing          networking.k8s.io/v1              true         Ingress'),
      rule('api-versions', () => '(simulator) poori list lambi hai; yahan networking wali line:\nnetworking.k8s.io/v1'),
      rule('explain (?:ingress|ing)\\.spec\\.rules\\.http\\.paths\\.pathType', () => `GROUP:      networking.k8s.io
KIND:       Ingress
VERSION:    v1

FIELD: pathType <string>
ENUM:
    Exact
    ImplementationSpecific
    Prefix

DESCRIPTION:
    pathType determines the interpretation of the path matching. PathType can be
    one of the following values: * Exact: Matches the URL path exactly. *
    Prefix: Matches based on a URL path prefix split by '/'. Matching is
      done on a path element by element basis. A path element refers is the
      list of labels in the path split by the '/' separator. A request is a
      match for path p if every p is an element-wise prefix of p of the
      request path. Note that if the last element of the path is a substring
      of the last element in request path, it is not a match (e.g. /foo/bar
      matches /foo/bar/baz, but does not match /foo/barbaz).
    * ImplementationSpecific: Interpretation of the Path matching is up to
      the IngressClass. Implementations can treat this as a separate PathType
      or treat it identically to Prefix or Exact path types.
    Implementations are required to support all path types.`),
      rule('convert(?: .*)?', () => '(simulator) kubectl convert ek alag plugin (kubectl-convert) hai, jo yahan installed nahi. File haath se badlo: kubectl explain ingress.spec.rules.http.paths madad karega.'),
      rule('get (?:svc|services?)', () => tbl([['NAME', 'TYPE', 'CLUSTER-IP', 'EXTERNAL-IP', 'PORT(S)', 'AGE'], ['pay-refunds', 'ClusterIP', '10.96.41.207', '<none>', '80/TCP', '9d'], ['pay-web', 'ClusterIP', '10.96.12.88', '<none>', '80/TCP', '412d']])),
    ],
    writes: () => [
      rule(`delete ${lbIng}[ /]?pay-web`, () => '(simulator) Ingress delete karna is mission mein scripted nahi: delete hote hi pay.chaipay.example ka saara traffic band (404). File theek karke apply karo.'),
      rule(`(?:edit|patch) ${lbIng}[ /]?pay-web.*`, () => '(simulator) Live edit is mission mein scripted nahi: CI ki agli run purani file phir lagayegi. File theek karke apply karo.'),
      rule('replace .*', () => '(simulator) replace is mission mein scripted nahi. kubectl apply -f pay-web-ingress.yaml se lagao.'),
    ],
    goal: 'Refund links (/refunds/R-1001) par customers ko pay-web ka 404 page mil raha hai. pay-web-ingress.yaml theek karo taaki CI use phir se apply kar sake, aur ./smoke-test.sh poora PASS ho.',
    tasks: [seen('CI ka error khud dekho: abhi wali file apply karo.', 'ci'),
      after('Fix apply karke ./smoke-test.sh chalao: SMOKE OK aaye.', 'smoke', lbOK)],
    solution: ['./smoke-test.sh', 'kubectl apply -f pay-web-ingress.yaml', 'kubectl describe ingress pay-web',
      edit(lbFile, 'apiVersion: extensions/v1beta1', 'apiVersion: networking.k8s.io/v1'),
      edit(lbFile, `      - path: /refunds
        backend:
          serviceName: pay-refunds
          servicePort: http
      - path: /
        backend:
          serviceName: pay-web
          servicePort: http`, `      - path: /refunds
        pathType: Prefix
        backend:
          service:
            name: pay-refunds
            port:
              name: http
      - path: /
        pathType: Prefix
        backend:
          service:
            name: pay-web
            port:
              name: http`),
      'kubectl apply -f pay-web-ingress.yaml', 'kubectl describe ingress pay-web', './smoke-test.sh'],
    why: ['Smoke test: /refunds aur /refunds/R-1001 dono pay-web par ja rahe hain.', 'CI wala error: extensions/v1beta1 ab cluster mein hai hi nahi (v1.22 se hata).',
      'Live Ingress mein sirf / hai: /refunds kabhi pahuncha hi nahi.', 'Naya API group: networking.k8s.io/v1.',
      'v1 mein backend ka naya roop (service.name + service.port.name) aur har path par pathType zaroori. Prefix = /refunds aur /refunds/... dono.',
      'Ab apply chalta hai (configured).', 'Dono routes live.', 'SMOKE OK.'],
    hints: ['./smoke-test.sh aur ci-deploy.log padho. CI 3 din se fail hai, par pipeline hari dikhi (allow_failure). Purani file khud apply karke error dekho.',
      'extensions/v1beta1 Ingress Kubernetes 1.22 mein hat gaya. File ko networking.k8s.io/v1 mein likho: backend.service.name, backend.service.port.name, aur har path par pathType: Prefix. Sirf apiVersion badalna kaafi nahi.'],
    cause: 'Cluster upgrade (1.22+) ke baad extensions/v1beta1 Ingress API band ho gayi. Repo ki purani file ab apply hi nahi hoti thi. CI mein yeh step allow_failure tha, isliye pipeline hari rahi aur kisi ne nahi dekha. Naya /refunds route kabhi live nahi hua: / ka rule sab kuch pay-web ko bhejta raha.',
    successText: '/refunds ab pay-refunds par jaata hai, aur CI phir se file apply kar sakta hai.<br>Agli baar: upgrade se pehle hatne wali APIs dhoondho (jaise pluto ya kubent tools), aur deploy step par allow_failure mat lagao.',
  });
  lbMission.cluster.manifest = KG.cloneCluster(lbLive);
  lbMission.cluster.lastApplied = KG.cloneCluster(lbLive);

  /* ===================== L52 — Naya fee plan chupchaap gayab (lab 71) =====================
     kind cap-b13 out-o (v1.37):
     - envFrom configMapRef fee-config, optional: true; ConfigMap sirf fee-config-v2 → Pod Running, koi Warning nahi,
       app default (fee_pct=2.5 fee_max_paise=100000). describe: "fee-config  ConfigMap  Optional: true".
     - env | grep FEE → sirf PAY_FEE_* (Service ke env vars). printenv FEE_PCT → exit 1.
     - Typo fee-cfg-v2 bina optional → naya Pod CreateContainerConfigError, purana chalta rehta hai, rollout atka.
     - Fix (fee-config-v2, optional hata) → pay-fee-795db9d876-j6s4m, fee_pct=1.8 fee_max_paise=50000.
     App: fee = min(round(amount × FEE_PCT / 100), FEE_MAX_PAISE). Sirf FEE_PCT wala purane naam ka ConfigMap
     → chhoti payment theek dikhti hai, badi payment par cap galat (100000). */
  const feFile = 'pay-fee.yaml';
  const feSource = `# pay-fee Deployment. 30 Nov PR #790: "config optional karo taaki rename ke waqt Pod crash na ho".
apiVersion: apps/v1
kind: Deployment
metadata:
  name: pay-fee
  namespace: payments
spec:
  replicas: 1
  selector:
    matchLabels:
      app: pay-fee
  template:
    metadata:
      labels:
        app: pay-fee
    spec:
      terminationGracePeriodSeconds: 1
      containers:
      - name: fee
        image: python:3.12-alpine
        command: [python, -u, /code/app.py]
        envFrom:
        - configMapRef:
            name: fee-config
            optional: true
        volumeMounts:
        - name: code
          mountPath: /code
      volumes:
      - name: code
        configMap:
          name: fee-code
`;
  const FE_SVC_IP = '10.96.103.113';
  const FE_KNOWN = {};
  const feSpecOf = src => KG.yaml.parse(src).spec.template.spec;
  const feSet = (src, name) => { FE_KNOWN[canon(feSpecOf(src)) + '|0'] = name; };
  feSet(feSource, 'pay-fee-6bf68c94bb');
  feSet(feSource.replace('            name: fee-config\n            optional: true\n', '            name: fee-cfg-v2\n'), 'pay-fee-cd58dbc58');
  feSet(feSource.replace('            name: fee-config\n            optional: true\n', '            name: fee-config-v2\n'), 'pay-fee-795db9d876');
  const FE_SFX = { 'pay-fee-6bf68c94bb': 'cm2kc', 'pay-fee-cd58dbc58': 'vsjps', 'pay-fee-795db9d876': 'j6s4m' };
  const pyNum = x => Number.isInteger(x) ? x.toFixed(1) : String(x);
  const feVals = env => ({ pct: Number.parseFloat(env.FEE_PCT ?? '2.5'), max: Number.parseInt(env.FEE_MAX_PAISE ?? '100000', 10) });
  // Pod banate waqt envFrom padho (env sirf start par aata hai). Non-optional gayab → CreateContainerConfigError.
  function feEnvFor(c, spec) {
    const env = {};
    for (const f of spec.containers[0].envFrom || []) {
      const r = f.configMapRef; if (!r) continue;
      const cm = c.cms[r.name];
      if (!cm) { if (r.optional === true) continue; return { cfg: `configmap "${r.name}" not found` }; }
      Object.assign(env, cm.data);
    }
    return { env };
  }
  const feFeePods = c => c.pods.filter(p => p.rs);
  const feReady = c => feFeePods(c).filter(p => p.status === 'Running');
  function feNewPod(c, set) {
    const { env, cfg } = feEnvFor(c, set.spec), n = c.made++;
    const sfx = FE_SFX[set.name] && !c.pods.some(p => p.name === set.name + '-' + FE_SFX[set.name]) ? FE_SFX[set.name] : podSuffix(set.name + '/' + n);
    return { name: set.name + '-' + sfx, rs: set.name, labels: { app: 'pay-fee' }, age: '4s', ip: cfg ? '<none>' : (n % 2 ? '10.244.2.' : '10.244.1.') + (180 + n),
      node: n % 2 ? 'gurukul-worker2' : 'gurukul-worker', ready: cfg ? '0/1' : '1/1', status: cfg ? 'CreateContainerConfigError' : 'Running', restarts: 0, env: env || {}, cfg };
  }
  // Rolling update (1 replica, maxSurge 1): naya Pod Ready → purana hatao; naya atka → purana chalta rahe.
  function feSettle(c) {
    const fresh = feFeePods(c).find(p => p.rs === c.target);
    if (!fresh || fresh.status !== 'Running') return;
    c.pods = c.pods.filter(p => !p.rs || p.rs === c.target);
    if (c.live !== c.target) c.deployEv.push(['Normal', 'ScalingReplicaSet', '2s', `Scaled down replica set ${c.live} from 1 to 0`]);
    c.live = c.target;
  }
  function feSync(c, verb) {
    if (verb === 'initial' || c.deleted) return;
    if (verb === 'restart') c.restarts++;
    const spec = podSpec(c.manifest), key = canon(spec) + '|' + c.restarts;
    let set = c.sets.find(x => x.key === key);
    if (!set) { set = { name: FE_KNOWN[key] || 'pay-fee-' + rsHash(key).slice(0, 10), key, spec: KG.cloneCluster(spec), revision: ++c.rev }; c.sets.push(set); }
    else if (set.name !== c.target) set.revision = ++c.rev;
    if (set.name === c.target) return;
    // Pichhla atka (naya) RS 0 par, naya RS 1 par
    if (c.target !== c.live) { c.pods = c.pods.filter(p => p.rs !== c.target); c.deployEv.push(['Normal', 'ScalingReplicaSet', '3s', `Scaled down replica set ${c.target} from 1 to 0`]); }
    c.target = set.name;
    c.deployEv.push(['Normal', 'ScalingReplicaSet', '4s', `Scaled up replica set ${set.name} from 0 to 1`]);
    if (set.name === c.live) { feSettle(c); return; }
    c.pods.push(feNewPod(c, set));
    feSettle(c);
  }
  const feSpecFor = (c, p) => p.rs ? c.sets.find(x => x.name === p.rs).spec : { containers: [{ name: 'client', image: 'curlimages/curl:8.11.1', command: ['sleep', 'infinity'] }] };
  const feCfgEvents = p => [['Normal', 'Scheduled', '12s', 'default-scheduler', `Successfully assigned payments/${p.name} to ${p.node}`],
    ['Normal', 'Pulled', '11s (x2 over 11s)', 'kubelet', 'spec.containers{fee}: Container image "python:3.12-alpine" already present on machine and can be accessed by the pod'],
    ['Warning', 'Failed', '11s (x2 over 11s)', 'kubelet', `spec.containers{fee}: Error: ${p.cfg}`]];
  const feRef = c => podSpec(c.manifest).containers[0].envFrom?.[0]?.configMapRef || {};
  // Saboot: Pod jis ConfigMap ko maang raha hai woh hai hi nahi (optional ki wajah se chup).
  const feMissingSeen = (s, out) => { const r = feRef(s.cluster); if (r.name && !s.cluster.cms[r.name] && (out.includes(`"${r.name}" not found`) || out.includes(`${r.name}  ConfigMap  Optional: true`))) record(s, 'missing', out); };
  const feOK = c => { const r = feRef(c), ps = feFeePods(c), v = ps.length === 1 && ps[0].status === 'Running' ? feVals(ps[0].env) : null;
    return !c.deleted && r.name === 'fee-config-v2' && r.optional !== true && !!c.lastApplied && canon(c.lastApplied) === canon(c.manifest) &&
      c.live === c.target && v?.pct === 1.8 && v?.max === 50000; };
  const feLog = p => `INFO pay-fee v5 starting fee_pct=${pyNum(feVals(p.env).pct)} fee_max_paise=${feVals(p.env).max}`;
  const FE_PAY = ['PAY_FEE_SERVICE_PORT_HTTP=80', 'PAY_FEE_SERVICE_PORT=80', `PAY_FEE_PORT=tcp://${FE_SVC_IP}:80`, `PAY_FEE_PORT_80_TCP=tcp://${FE_SVC_IP}:80`, 'PAY_FEE_PORT_80_TCP_PORT=80',
    `PAY_FEE_SERVICE_HOST=${FE_SVC_IP}`, `PAY_FEE_PORT_80_TCP_ADDR=${FE_SVC_IP}`, 'PAY_FEE_PORT_80_TCP_PROTO=tcp'];
  // exec target: deploy/pay-fee → chalta (Ready) Pod; naam se → wahi Pod.
  function feTarget(c, who) {
    if (/^deploy(?:ment)?\/pay-fee$/.test(who)) return c.deleted ? { err: notFound('deployments.apps', 'pay-fee') } : { pod: feReady(c)[0] || feFeePods(c)[0] };
    const p = c.pods.find(x => x.name === who.replace(/^pod\//, ''));
    return p ? { pod: p } : { err: notFound('pods', who.replace(/^pod\//, '')) };
  }
  const feHTTP = http({ host: 'pay-fee', svcIP: FE_SVC_IP, port: 80, clientsOnly: true, kind: 'python', clients: [{ name: 'client', ip: '10.244.1.57', node: 'gurukul-worker' }],
    backends: [], endpointPort: c => feReady(c).length ? 8080 : null,
    serve: (c, path) => {
      const p = feReady(c)[0]; if (!p) return { code: 0 };
      const q = new URLSearchParams((path.split('?')[1] || '')), amt = Number.parseInt(q.get('amount') || '0', 10) || 0;
      const { pct, max } = feVals(p.env), fee = Math.min(Math.round(amt * pct / 100), max);
      return { code: 200, raw: true, server: 'BaseHTTP/0.6 Python/3.12.13', body: `{"amount": ${amt}, "fee_pct": ${pyNum(pct)}, "fee": ${fee}}`, amt, fee };
    },
    onRequest: (s, r) => { if (r.code === 200 && r.amt >= 5000000 && r.fee === 50000 && feOK(s.cluster)) record(s, 'quote', 'ok'); },
  });
  const feCmRow = (n, cm) => [n, String(Object.keys(cm.data).length), cm.age];
  const feCmYaml = (n, cm) => `apiVersion: v1
data:
${Object.keys(cm.data).sort().map(k => `  ${k}: ${/^[\d.]+$/.test(cm.data[k]) ? JSON.stringify(cm.data[k]) : cm.data[k]}`).join('\n')}
kind: ConfigMap
metadata:
${cm.applied ? `  annotations:
    kubectl.kubernetes.io/last-applied-configuration: |
      ${goJSON({ apiVersion: 'v1', data: cm.data, kind: 'ConfigMap', metadata: { annotations: {}, name: n, namespace: 'payments' } })}
` : ''}  creationTimestamp: "${cm.created}"
  name: ${n}
  namespace: payments
  resourceVersion: "${cm.rv}"
  uid: ${cm.uid}`;
  let feInstall = null;
  const feMission = controllerMission({
    file: feFile, source: feSource, nodeAge: '41d', fileDesc: 'pay-fee Deployment (app repo; CI isse apply karta hai)',
    strict: true, names: c => [...c.pods.map(p => p.name), ...c.sets.map(x => x.name), 'pay-fee', 'client', ...Object.keys(c.cms)],
    strictTypes: 'pods?|po|deploy|deployments?|rs|replicasets?|cm|configmaps?|all',
    cluster: (() => {
      const set = { name: 'pay-fee-6bf68c94bb', key: canon(feSpecOf(feSource)) + '|0', spec: feSpecOf(feSource), revision: 1 };
      return { now: '2026-12-12T07:40:00Z', restarts: 0, rev: 1, made: 1, live: set.name, target: set.name, sets: [set],
        deployEv: [['Normal', 'ScalingReplicaSet', '6d', 'Scaled up replica set pay-fee-6bf68c94bb from 0 to 1']],
        cms: { 'fee-code': { data: { 'app.py': '(app ka code)' }, age: '41d', created: '2026-11-01T06:10:02Z', rv: '8812', uid: '0b6f1d2e-7c41-4f0a-9d55-2e8a6c1f4b90' },
          'fee-config-v2': { data: { FEE_MAX_PAISE: '50000', FEE_PCT: '1.8' }, age: '12d', applied: true, created: '2026-11-30T09:12:44Z', rv: '1067826', uid: '96aff37b-b2f7-46a9-aa10-97441a5e39ea' },
          'kube-root-ca.crt': { data: { 'ca.crt': '(cluster CA)' }, age: '41d', created: '2026-11-01T06:02:11Z', rv: '371', uid: 'c2d0a4e1-5b7f-4c39-8e21-7f3a9b6d0e58' } },
        pods: [{ name: 'client', labels: { run: 'client' }, age: '6d', ip: '10.244.1.57', node: 'gurukul-worker', ready: '1/1', status: 'Running', restarts: 0 },
          { name: 'pay-fee-6bf68c94bb-cm2kc', rs: 'pay-fee-6bf68c94bb', labels: { app: 'pay-fee' }, age: '6d', ip: '10.244.2.178', node: 'gurukul-worker2', ready: '1/1', status: 'Running', restarts: 0, env: {} }] };
    })(),
    sync: feSync,
    status: c => ({ readyReplicas: 1, availableReplicas: 1, updatedReplicas: 1 }),
    age: () => '41d',
    describe: (d, c) => { const stuck = c.live !== c.target, n = feFeePods(c).length;
      const out = describeDeploy(d, { created: 'Tue, 01 Dec 2026 06:10:02 +0000', events: c.deployEv.slice(-4).map(([ty, r, a, msg]) => [ty, r, a, 'deployment-controller', msg]),
        revision: Math.max(...c.sets.map(x => x.revision)), status: { updated: 1, total: n, available: 1, unavailable: n - 1 },
        conditions: [['Available', 'True', 'MinimumReplicasAvailable'], ['Progressing', 'True', stuck ? 'ReplicaSetUpdated' : 'NewReplicaSetAvailable']],
        oldRS: stuck ? c.live + ' (1/1 replicas created)' : '<none>', newRS: c.target, newCount: '1/1' });
      return out; },
    controllerEvidence: (s, out) => feMissingSeen(s, out),
    podEvidence: (s, out) => feMissingSeen(s, out),
    specFor: feSpecFor,
    podOptions: (c, p) => !p.rs ? { owner: null, phase: 'Running', events: [] } : p.cfg
      ? { owner: 'ReplicaSet/' + p.rs, phase: 'Pending', blankIds: true, state: ['    State:\tWaiting', '      Reason:\tCreateContainerConfigError'], events: feCfgEvents(p) }
      : { owner: 'ReplicaSet/' + p.rs, phase: 'Running', events: podEvents(p.name, p.node, c.sets.find(x => x.name === p.rs).spec, { age: p.age, started: p.age }) },
    precheck: (s, doc) => {
      const a = doc.spec?.template?.spec, b = feSpecOf(feSource);
      if (!a?.containers?.length) return '(simulator) fee container hata diya: pay-fee chalega hi nahi.';
      const strip = x => { const y = KG.cloneCluster(x); delete y.containers[0].envFrom; return canon(y); };
      if (strip(a) !== strip(b) || (doc.spec.replicas ?? 1) !== 1 || canon(doc.spec.selector) !== canon(KG.yaml.parse(feSource).spec.selector) || canon(doc.spec.template.metadata) !== canon(KG.yaml.parse(feSource).spec.template.metadata))
        return '(simulator) Is mission mein sirf envFrom (ConfigMap ka naam aur optional) badlo. Image, command, env aur volumes wahi rakho.';
      const ef = a.containers[0].envFrom;
      if (!Array.isArray(ef) || ef.length !== 1 || !ef[0].configMapRef || Object.keys(ef[0]).length !== 1 || Object.keys(ef[0].configMapRef).some(k => !['name', 'optional'].includes(k)))
        return '(simulator) envFrom mein ek hi configMapRef rakho (name, aur chaaho toh optional).';
      if (ef[0].configMapRef.optional != null && typeof ef[0].configMapRef.optional !== 'boolean') return '(simulator) optional true ya false hi ho sakta hai.';
      return '';
    },
    preReads: [
      rule('set env (?:deploy(?:ment)?(?:\\.apps)?[ /])pay-fee.*', () => '(simulator) set env is mission mein scripted nahi: CI agli deploy par file se phir purana bana dega. pay-fee.yaml theek karo.'),
      rule('exec (\\S+)(?: -c fee)? -- (env|printenv(?: ([A-Z_]+))?)', (s, m) => {
        if (m[1] === 'client' || m[1] === 'pod/client') return { unscripted: 'kubectl exec client -- ' + m[2] };
        const t = feTarget(s.cluster, m[1]); if (t.err) return t.err;
        const p = t.pod; if (!p) return notFound('pods', m[1]);
        if (p.cfg) return '(simulator) Yeh Pod abhi start hi nahi hua (CreateContainerConfigError): iske andar exec nahi ho sakta. kubectl describe pod se wajah dekho.';
        const fee = Object.keys(p.env).sort().map(k => `${k}=${p.env[k]}`);
        if (m[3]) { if (m[3].startsWith('PAY_FEE_')) { const l = FE_PAY.find(x => x.startsWith(m[3] + '=')); return l ? l.split('=').slice(1).join('=') : bad('command terminated with exit code 1'); }
          if (p.env[m[3]] != null) return p.env[m[3]];
          const out = bad('command terminated with exit code 1'); feMissingSeen(s, `"${feRef(s.cluster).name}" not found`); return out; }
        return ['(simulator) poori env lambi hai (PATH, HOSTNAME, KUBERNETES_*...); yahan sirf fee aur Service wali lines:', ...fee, ...FE_PAY].join('\n');
      }),
    ],
    reads: [
      replicaSetView(c => c.sets.slice().sort((x, y) => x.name < y.name ? -1 : 1).map(x => { const ps = feFeePods(c).filter(p => p.rs === x.name), want = [c.live, c.target].includes(x.name) ? 1 : 0;
        return { metadata: { name: x.name }, spec: { replicas: want }, status: { replicas: ps.length, readyReplicas: ps.filter(p => p.status === 'Running').length }, age: x.name === 'pay-fee-6bf68c94bb' ? '6d' : '4s' }; })),
      ...feHTTP,
      rule('logs (deploy(?:ment)?/pay-fee|(?:pod/)?(pay-fee-[a-z0-9]{9,10}-[a-z0-9]{5}))((?: --tail[ =]\\d+| -f| --follow)*)', (s, m) => {
        const c = s.cluster;
        if (/-f|--follow/.test(m[3] || '')) return '(simulator) -f se logs chalte rehte (Ctrl+C tak). Yahan --tail=5 lagao.';
        let p, found = '';
        if (m[2]) { p = c.pods.find(x => x.name === m[2]); if (!p) return notFound('pods', m[2]); }
        else { if (c.deleted) return notFound('deployments.apps', 'pay-fee'); const all = feFeePods(c); p = feReady(c)[0] || all[0]; if (all.length > 1) found = `Found ${all.length} pods, using pod/${p.name}\n`; }
        if (p.cfg) return bad(`Error from server (BadRequest): container "fee" in pod "${p.name}" is waiting to start: CreateContainerConfigError`);
        return found + tailOf(feLog(p), m);
      }),
      rule('get (?:cm|configmaps?)', s => tbl([['NAME', 'DATA', 'AGE'], ...Object.keys(s.cluster.cms).sort().map(n => feCmRow(n, s.cluster.cms[n]))])),
      rule('get (?:cm|configmaps?)[ /]([\\w.-]+)( -o[ =]?yaml)?', (s, m) => {
        const cm = s.cluster.cms[m[1]];
        if (!cm) { const out = notFound('configmaps', m[1]); feMissingSeen(s, `"${m[1]}" not found`); return out; }
        if (m[2]) { if (['fee-code', 'kube-root-ca.crt'].includes(m[1])) return { unscripted: 'kubectl get cm ' + m[1] + ' -o yaml' }; return feCmYaml(m[1], cm); }
        return tbl([['NAME', 'DATA', 'AGE'], feCmRow(m[1], cm)]);
      }),
      rule('describe (?:cm|configmaps?).*', () => '(simulator) describe cm yahan scripted nahi. Data dekhne ke liye: kubectl get cm NAAM -o yaml'),
      rule('rollout status (?:deploy(?:ment)?(?:\\.apps)?[ /])pay-fee((?: --timeout[ =]\\w+| --watch(?:=\\w+)?)*)', (s, m) => {
        const c = s.cluster; if (c.deleted) return notFound('deployments.apps', 'pay-fee');
        if (c.live !== c.target) {
          const wait = 'Waiting for deployment "pay-fee" rollout to finish: 1 old replicas are pending termination...';
          return /--timeout/.test(m[1] || '') ? bad(wait + '\nerror: timed out waiting for the condition') : wait + '\n(simulator) yahan rollout atka hai; asli terminal mein yeh command rukti rehti. --timeout=20s lagao.';
        }
        const first = c.rolledShown !== c.live && c.live !== 'pay-fee-6bf68c94bb'; c.rolledShown = c.live;
        return (first ? 'Waiting for deployment "pay-fee" rollout to finish: 1 old replicas are pending termination...\n' : '') + 'deployment "pay-fee" successfully rolled out';
      }),
    ],
    writes: (install, sync) => { feInstall = install; return [
      rule('create (?:cm|configmap) ([\\w.-]+)((?: --from-literal[ =][A-Za-z_][A-Za-z0-9_]*=\\S+)+)', (s, m) => {
        const c = s.cluster;
        if (c.cms[m[1]]) return `(simulator) ConfigMap "${m[1]}" pehle se hai. Naya mat banao.`;
        const data = {};
        for (const [, k, v] of m[2].matchAll(/--from-literal[ =]([A-Za-z_][A-Za-z0-9_]*)=(\S+)/g)) data[k] = v.replace(/^(['"])(.*)\1$/, '$2');
        c.cms[m[1]] = { data, age: '2s', created: '2026-12-12T07:41:09Z', rv: '1071204', uid: 'f3c81a52-9e07-4d6b-b1a4-5c2e8d907a16' };
        // CreateContainerConfigError wala Pod kubelet dobara try karta hai → ab ConfigMap mila toh chal padta hai
        for (const p of c.pods.filter(x => x.cfg)) { const r = feEnvFor(c, c.sets.find(x => x.name === p.rs).spec); if (!r.cfg) Object.assign(p, { cfg: undefined, env: r.env, ready: '1/1', status: 'Running', ip: '10.244.1.' + (190 + c.made++) }); }
        feSettle(c); changed(s);
        return `configmap/${m[1]} created`;
      }),
      rule('create (?:cm|configmap) .*', () => '(simulator) Is mission mein ConfigMap sirf --from-literal KEY=VALUE se banta hai.'),
      rule('delete (?:cm|configmaps?)[ /]([\\w.-]+)', (s, m) => {
        const c = s.cluster;
        if (!c.cms[m[1]]) return notFound('configmaps', m[1]);
        if (['fee-config-v2', 'fee-code', 'kube-root-ca.crt'].includes(m[1])) return '(simulator) Yeh ConfigMap platform/app ka hai, aur sahi hai. Ise mat hatao.';
        delete c.cms[m[1]]; changed(s);
        return `configmap "${m[1]}" deleted from payments namespace`;
      }),
      rule('(?:edit|patch|apply|replace).* (?:cm|configmaps?)[ /].*', () => '(simulator) ConfigMap badalna is mission mein scripted nahi. fee-config-v2 mein values sahi hain (Finance ka plan).'),
      rule('delete (?:pods?|po)[ /](pay-fee-\\S+)', (s, m) => {
        const c = s.cluster, p = c.pods.find(x => x.name === m[1]); if (!p) return notFound('pods', m[1]);
        c.pods = c.pods.filter(x => x !== p);
        const set = c.sets.find(x => x.name === p.rs); c.pods.push(feNewPod(c, set)); feSettle(c); changed(s);
        return `pod "${p.name}" deleted from payments namespace`;
      }),
    ]; },
    goal: 'Naya fee plan (1.8%, zyada se zyada ₹500 = 50000 paise) pay-fee mein lagao. Fix pay-fee.yaml mein (CI isi file se deploy karta hai).',
    tasks: [seen('Dhoondho: Pod ko fee ki settings kahan se milni chahiye, aur kya mil rahi hain?', 'missing'),
      after('Fix ke baad badi payment ka quote lo (amount=5000000): fee 50000 aaye. Aur config gayab ho toh Pod chup na rahe.', 'quote', feOK)],
    solution: ['kubectl logs deploy/pay-fee', 'kubectl exec deploy/pay-fee -- env | grep FEE', 'kubectl describe pod pay-fee-6bf68c94bb-cm2kc', 'kubectl get cm',
      edit(feFile, '            name: fee-config\n            optional: true\n', '            name: fee-config-v2\n'),
      'kubectl apply -f pay-fee.yaml', 'kubectl rollout status deploy/pay-fee --timeout=60s', 'kubectl logs deploy/pay-fee',
      'kubectl exec client -- curl -s "http://pay-fee/quote?amount=5000000"'],
    why: ['App purani fee (2.5%, cap 100000) par chal rahi hai: yeh app ke default hain.', 'FEE_PCT hai hi nahi. PAY_FEE_* sirf Service ke env vars hain (grep ka dhokha).',
      'Pod fee-config maang raha hai, Optional: true. Isliye gayab hone par bhi chup.', 'fee-config hai hi nahi; sirf fee-config-v2 hai.',
      'Sahi naam, aur optional hatao: ab ConfigMap gayab hua toh Pod start hi nahi hoga (shor machega).', 'CI wali file se lagao.', 'Naya Pod chal gaya.',
      'Ab fee_pct=1.8, cap 50000.', '₹50,000 par fee ₹500 (cap): naya plan live.'],
    hints: ['App kaunsi fee use kar rahi hai (logs)? Pod ko env kahan se milta hai (describe pod: "Environment Variables from")? Woh ConfigMap hai bhi (kubectl get cm)?',
      'Deployment fee-config maang raha hai, par ConfigMap ka naam fee-config-v2 hai. optional: true ki wajah se Pod bina config ke chup-chaap chal gaya. pay-fee.yaml mein naam fee-config-v2 karo, optional hatao, apply karo.'],
    cause: 'Platform team ne naya ConfigMap fee-config-v2 banaya aur purana fee-config hata diya. Deployment abhi bhi fee-config maang raha tha, aur PR #790 ne usse optional: true kar diya tha. Optional ConfigMap gayab ho toh Kubernetes koi error ya Warning nahi deta: Pod bina un env vars ke chal jaata hai. App ne apne purane default (2.5%) use kiye.',
    successText: 'Naya fee plan live hai: 1.8%, aur ₹500 ka cap.<br>Agli baar: zaroori config par optional: true mat lagao. Config gayab ho toh Pod ko start hi na hone do (shor machne do), aur app ko bhi startup par zaroori settings check karne do.',
  });
  feMission.cluster.lastApplied = KG.yaml.parse(feSource);
  KG.registerLevels('incidents', [
    level({
      start: './setup.sh', id: 'inc-vct-immutable', dir: '68-vct-immutable', icon: '🗄️', title: 'Backup se ledger gayab', badge: 'StatefulSet VCT', mission: vcMission,
      story: 'Raat 2 baje ki backup report aayi: "payments: 0 PVCs mile, ledger ka backup NAHI hua." Kal PR #812 merge hua tha, jo ledger ki disks (PVC) par label <code>backup=daily</code> lagata hai. Par CI tab se laal hai. Ledger ChaiPay ka hisaab-kitaab hai: uske Pods ek second bhi band nahi hone chahiye.',
      tools: '<b>volumeClaimTemplates</b> = StatefulSet ka "disk ka saancha": har naye Pod (ledger-0, 1, 2) ke liye isi se PVC banta hai. <code>kubectl delete sts ledger --cascade=orphan</code> = sirf StatefulSet object hatao; Pods aur PVCs chalte rehte hain. <code>kubectl label pvc</code> = PVC par label lagao. <code>--show-labels</code> = har object ke labels dikhao.',
      objectives: ['Samjho ki CI ka apply kyun fail hota hai, aur backup ledger ko kyun chhod raha hai.', 'Bina kisi Pod ko roke label lagao: StatefulSet par bhi, aur purani teeno disks par bhi.'],
      success: ['Main jaanta hoon ki volumeClaimTemplates banne ke baad nahi badalte, aur --cascade=orphan kab kaam aata hai.', 'Main jaanta hoon ki template sirf naye PVC par lagta hai, purane PVC khud badalne padte hain.'],
      first: [
        question('CI bolta hai <code>spec.volumeClaimTemplates ... field is immutable</code>. Iska matlab?', ['Label ka format galat hai: backup=daily mein = nahi chalta', 'StatefulSet ka disk saancha (VCT) banne ke baad nahi badalta', 'PVC abhi Pod se juda hai, isliye label nahi lag sakta'], 1,
          ['Label sahi hai; wahi label naye StatefulSet par chal jaata hai.', 'Haan. replicas, template, updateStrategy jaise kuch hisse hi badalte hain. volumeClaimTemplates nahi.', 'PVC juda hona wajah nahi: yeh StatefulSet object ka rule hai.']),
        question('<code>kubectl delete sts ledger --cascade=orphan</code> ke baad ledger Pods ka kya hoga?', ['Saare Pods turant band, phir naye StatefulSet se wapas', 'Pods chalte rahenge; bas kuch der unka maalik koi nahi', 'Pods ke saath unke PVCs bhi delete ho jaate hain'], 1,
          ['Woh bina --cascade=orphan wala delete hai (kind par: saare Terminating).', 'Haan (kind par dekha: Running, owner khaali). Naya StatefulSet unhe wapas apna leta hai.', 'PVCs delete nahi hote, orphan mein Pods bhi nahi.'])],
      transfer: [
        question('Naya StatefulSet apply ho gaya. Purane PVCs par label?', ['Apne aap lag jaata hai, controller sab PVCs sync karta hai', 'Nahi: template sirf naya PVC banate waqt lagta hai', 'Pod restart karne par PVC par label aa jaata hai'], 1,
          ['Kind par dekha: re-apply ke baad bhi purane PVCs par sirf app=ledger tha.', 'Haan. Purane PVCs par kubectl label pvc khud chalao. Scale up wala naya PVC label ke saath banta hai.', 'PVC Pod restart se nahi badalta.']),
        question('Kal disk 1Gi se 5Gi karni ho (volumeClaimTemplates mein size)?', ['Sirf template badlo; purane PVCs apne aap bade ho jaate hain', 'Purane PVCs khud resize karo; template orphan wale tareeke se', 'Pods delete karke naye bana do, naye PVC bade banenge'], 1,
          ['Template badalne se purane PVCs nahi badalte, aur seedha badal bhi nahi sakte (immutable).', 'Haan. Purane PVC ka resize alag kaam hai (StorageClass mein allowVolumeExpansion chahiye); template sirf aage ke liye.', 'Pod delete se disk ka size nahi badalta.'])],
      interview: [
        question('StatefulSet mein kaunsi field baad mein badal sakti hai?', ['volumeClaimTemplates aur uske labels', 'replicas, template, updateStrategy', 'serviceName aur selector dono'], 1,
          ['Yahi immutable hai, isliye CI fail hua.', 'Haan. Baaki (VCT, serviceName, selector) ke liye orphan delete + naya apply.', 'Yeh dono bhi banne ke baad nahi badalte.']),
        question('<code>kubectl replace --force -f ledger.yaml</code> se kya hota?', ['Orphan jaisa: Pods chalte rehte, sirf object naya', 'StatefulSet delete, saath mein Pods bhi: outage', 'Sirf naya PVC banta hai, baaki sab wahi'], 1,
          ['--force orphan nahi karta.', 'Haan (kind par dekha: "deleted", phir Pods Terminating). Ledger ke liye yeh outage hai.', 'replace poora object badalta hai, PVC alag cheez hai.']),
        question('Backup tool label se disks chunta hai. Aisi dikkat jaldi kaise pakdein?', ['Har mahine backup report padh lo, kaafi hai', 'Report ko alert banao: 0 PVCs mile toh page', 'Saari disks se label hata do, sab ka backup'], 1,
          ['Mahine bhar backup gayab rehta.', 'Haan. "0 PVCs mile" khud ek alert hona chahiye.', 'Isse backup hi band.'])],
      cards: [['volumeClaimTemplates badalna?', 'Immutable. kubectl delete sts X --cascade=orphan, phir apply. Pods chalte rehte hain.'],
        ['Template ke baad purane PVC?', 'Nahi badalte. kubectl label pvc / resize khud karo.'],
        ['delete sts bina orphan?', 'Saare Pods band. StatefulSet par kabhi bina soche nahi.']],
      practice: 'cat backup-report.txt, kubectl apply -f ledger.yaml (immutable). get pvc --show-labels. delete sts ledger --cascade=orphan, get pods, apply -f ledger.yaml, rollout status. label pvc -l app=ledger backup=daily, get pvc -l backup=daily.',
    }),
    level({
      start: './setup.sh', id: 'inc-svc-imposter', dir: '69-svc-imposter', icon: '🎭', title: 'Har teesri call gayab', badge: 'Service selector', mission: sbMission,
      story: 'Raat 1:30 se pay-api ki har teesri call "connection refused" de rahi hai. pay-api ke dono Pods Ready hain, restart 0, logs saaf. Kisi ne pay-api ko chhua bhi nahi. Haan, data team ne 1:30 par ek naya kaam chalaya tha: <code>pay-backfill</code> (ledger_v2 bharne ke liye). Backfill ko bhi rokna nahi hai: kal subah tak poora chahiye.',
      tools: '<b>Service selector</b> = Service apne Pods <b>label</b> se chunti hai (jaise <code>app=pay-api</code>), naam se nahi. <b>Endpoints</b> = Service ke peeche ke Pod IPs. <code>kubectl get endpoints pay-api</code> wahi list dikhata hai. <code>kubectl get pods -l app=pay-api</code> = is label wale saare Pods.',
      objectives: ['Dhoondho ki pay-api Service ke peeche kaun sa "ajnabi" Pod hai, aur woh wahan kaise pahuncha.', 'Backfill ko alag label do, bina pay-api ko chhue aur bina backfill ko band kiye.'],
      success: ['Main Service ke Endpoints padh kar bata sakta hoon ki traffic kahan ja raha hai.', 'Main jaanta hoon ki Deployment ka selector nahi badalta, aur label galat hone par kya karna hai.'],
      first: [
        question('<code>kubectl get endpoints pay-api</code> mein 3 IP hain, par pay-api ke 2 hi Pods. Teesra kaun?', ['Purana pay-api Pod jo band hote hue atka reh gaya', 'Jis Pod ka label app=pay-api ho: yahan pay-backfill', 'Service ka apna ClusterIP, jo hamesha list mein hota'], 1,
          ['Pods list mein pay-api ke sirf 2 Pods hain, dono naye.', 'Haan. Service naam nahi, label dekhti hai. kubectl get pods -l app=pay-api mein backfill bhi aata hai.', 'Service IP Endpoints mein nahi aata.']),
        question('Backfill Pod ko traffic mila, phir bhi woh Ready kyun hai?', ['Ready ka matlab hai Pod ka app theek chal raha hai', 'Probe hi nahi: probe na ho toh chalte hi Ready', 'Service apne Pods ko khud Ready mark karti hai'], 1,
          ['Ready sirf probe (ya uske na hone) par tika hai.', 'Haan. pay-api ki manifest se probe hataya gaya, label nahi.', 'Ready kubelet set karta hai, Service nahi.'])],
      transfer: [
        question('Seedha <code>kubectl label pod &lt;backfill-pod&gt; app=pay-backfill --overwrite</code> kar diya. Ab?', ['Theek ho gaya: Pod Service se bahar, kaam chalu', 'RS naya Pod (app=pay-api) banata hai: do workers', 'Pod restart hota hai aur naya label le leta hai'], 1,
          ['Kind par dekha: naya Pod phir Service mein aa gaya.', 'Haan (kind par dekha). Ab ek hi rows do baar bharne ka khatra, aur Service phir bhi toota.', 'Label badalne se restart nahi hota; Pod ka maalik chhoot jaata hai.']),
        question('<code>kubectl delete deploy pay-backfill --cascade=orphan</code> ke baad purane backfill ReplicaSet ka kya hota hai?', ['Bina maalik pada rehta hai, aur apna Pod chalata rehta hai', 'pay-api Deployment use apna leta hai: 0 par, history mein', 'Naya pay-backfill Deployment use apna leta hai'], 1,
          ['Kind par dekha: maalik turant pay-api ban gaya. Labels (app=pay-api) pay-api ke selector se milte hain.', 'Haan (kind par dekha: OWNER pay-api, DESIRED 0, pay-api revision 1). Agla rollout undo deploy/pay-api pay-api ko backfill bana deta hai.', 'Naye Deployment ka selector app=pay-backfill hai; purane RS ke labels app=pay-api hain.'])],
      interview: [
        question('Service ka <code>targetPort: http</code> (naam) hota toh?', ['Same dikkat: har teesri call phir bhi fail', 'Backfill mein http port nahi, toh traffic hi nahi jaata', 'Service bilkul nahi chalti, naam wala port galat'], 1,
          ['Naam wale port mein farak padta hai.', 'Haan. Naam wala targetPort sirf usi Pod par jaata hai jisme woh naam ho. Phir bhi galat label ek chhupa khatra hai.', 'pay-api ke Pods mein http hai, Service chalti.']),
        question('Doosra sahi raasta (pay-api ki taraf se)?', ['Service selector seedha app=pay-api,tier=api kar do', 'Pehle Pods par tier=api (rollout), phir selector', 'Service delete karke naye selector se banao'], 1,
          ['Pehle selector badla toh Endpoints khaali: poora outage (kind par dekha).', 'Haan. Order zaroori hai: Pods pehle, selector baad mein.', 'Service delete = DNS aur IP gayab, outage.']),
        question('Aisa dobara na ho, iske liye?', ['Copy-paste band karo, aur har team ko mail bhej do', 'Har workload ka apna label + policy jo overlap roke', 'Saare Pods se readiness probe hata do'], 1,
          ['Copy-paste chalta rahega; jaanch chahiye.', 'Haan. Unique labels + admission policy. Deploy ke baad Endpoints ki ginti par alert bhi.', 'Probe hatane se aur bura hoga.'])],
      cards: [['Service ko kaun traffic deta hai?', 'Label match karne wala har Ready Pod. kubectl get endpoints NAME dekho.'],
        ['Deployment selector badalna?', 'Immutable. Deployment delete karke naye labels se banao.'],
        ['Pod ka label haath se badla?', 'ReplicaSet naya Pod banata hai, purana bina maalik chalta hai.']],
      practice: 'exec client -- curl -sS http://pay-api/pay (2 baar), get endpoints pay-api, get pods -l app=pay-api -o wide, logs deploy/pay-backfill. pay-backfill.yaml: app: pay-backfill (selector + template), apply (immutable), delete deploy pay-backfill, apply, get endpoints, curl.',
    }),
    level({
      start: './setup.sh', id: 'inc-ingress-api', dir: '70-ingress-api', icon: '🧾', title: 'Refund ka raasta kabhi bana hi nahi', badge: 'Ingress v1', mission: lbMission,
      story: 'Support par 40 tickets: "refund link kholo toh 404 page". Refund team ne 3 din pehle naya route <code>/refunds</code> joda tha (PR #812), aur CI pipeline hari thi. Par refund links abhi bhi pay-web ke 404 page par ja rahe hain. Pichhle hafte cluster upgrade bhi hua tha.',
      tools: '<b>Ingress</b> = bahar ke URL ko andar ki Service tak bhejne ke rules (host + path → Service). <b>apiVersion</b> = object ka API version. Purane versions upgrade mein hat jaate hain. <code>kubectl explain ingress.spec.rules.http.paths</code> = sahi fields ki list. <code>./smoke-test.sh</code> = CI ka check: kaunsa URL kahan jaayega.',
      objectives: ['Pata karo ki /refunds live kyun nahi hua, jabki CI hari thi.', 'Ingress file ko naye API (networking.k8s.io/v1) mein theek se likho, taaki CI use apply kar sake.'],
      success: ['Main "no matches for kind" error dekh kar samajhta hoon ki API version hat gaya hai.', 'Main Ingress v1 ke fields (service.name, port.name, pathType) sahi likh sakta hoon.'],
      first: [
        question('CI log: <code>no matches for kind "Ingress" in version "extensions/v1beta1"</code>. Iska matlab?', ['Ingress controller band hai, ya crash hokar ruk gaya', 'Cluster yeh API version jaanta hi nahi (1.22 se hata)', 'File mein typo hai: Ingress ki spelling galat'], 1,
          ['Controller ka is error se lena-dena nahi. Error API server de raha hai.', 'Haan. Ab sirf networking.k8s.io/v1 bacha hai. Live object bhi wahi dikhata hai.', 'Kind aur version dono sahi likhe hain, bas woh version ab hai nahi.']),
        question('CI 3 din se fail tha, phir bhi pipeline hari kyun thi?', ['CI ne retry karke aakhir mein pass kar diya', 'Step par allow_failure tha: fail par bhi pass', 'kubectl ne sirf warning di, error nahi diya'], 1,
          ['Log mein koi retry nahi.', 'Haan. Deploy step par allow_failure sabse khatarnaak hai: galti chhup jaati hai.', 'Exit code 1 tha: asli error.'])],
      transfer: [
        question('Sirf <code>apiVersion: networking.k8s.io/v1</code> likh kar apply kiya. Kya hoga?', ['Chal jaayega, API khud purane fields samajh lega', 'Error: unknown field serviceName (v1 mein roop badla)', 'Purana Ingress delete hokar naya ban jaayega'], 1,
          ['v1 mein serviceName/servicePort hai hi nahi.', 'Haan (kind par dekha). v1: backend.service.name aur backend.service.port.name (ya number).', 'Apply kuch delete nahi karta.']),
        question('<code>/refunds</code> par <code>pathType: Exact</code> lagaya. Smoke test?', ['Sab PASS: Exact aur Prefix ek hi baat hai', '/refunds PASS, par /refunds/R-1001 FAIL', 'Apply hi fail: Exact v1 mein nahi hai'], 1,
          ['Refund links /refunds/R-1001 jaise hain.', 'Haan. Yahan Prefix chahiye: /refunds aur uske neeche sab.', 'Exact ek sahi value hai; apply chalta hai.'])],
      interview: [
        question('Upgrade se pehle aise hatne wale APIs kaise pakdoge?', ['Upgrade ke baad dekh lenge, jo toote theek karo', 'pluto/kubent se scan, aur removed APIs padho', 'Saari files bina dekhe v1 likh do'], 1,
          ['Tab tak traffic toot chuka hota hai.', 'Haan. Hatne wale APIs pehle se pata hote hain (deprecation guide).', 'Bina dekhe badalne se naye fields chhoot jaate hain.']),
        question('Live object v1 mein dikh raha tha. Toh purani file kyun fail hui?', ['API server ne object hi badal kar naya bana diya', 'Object v1 mein dikhta, par file ka version hi band hai', 'kubectl purana tha, naya kubectl chal jaata'], 1,
          ['Object wahi hai, bas dekhne ka version alag.', 'Haan. Upgrade object ko nahi todta; purani files ko todta hai.', 'Error server ka tha, kubectl ka nahi.']),
        question('port.name: "80" likha. Kya hoga?', ['Chal jaayega: "80" quotes mein hai, toh yeh bhi naam hai', 'Invalid: naam mein letter chahiye (number: port.number)', 'Service ka port naam badal kar 80 ho jaayega'], 1,
          ['API mana karta hai (kind par dekha).', 'Haan. name = Service port ka naam (http); number = port number.', 'Ingress Service ko nahi badalta.'])],
      cards: [['"no matches for kind X in version Y"?', 'Woh API version cluster mein nahi. Naya version dhoondho (kubectl api-resources).'],
        ['Ingress v1 backend?', 'service.name + service.port.name (ya port.number), aur har path par pathType.'],
        ['/refunds/R-1001 bhi pakadna hai?', 'pathType: Prefix. Exact sirf poora URL.']],
      practice: './smoke-test.sh, kubectl apply -f pay-web-ingress.yaml (CI error), describe ingress pay-web. File: apiVersion networking.k8s.io/v1, backend.service.name/port.name, pathType: Prefix (dono paths). apply, describe, ./smoke-test.sh.',
    }),
    level({
      start: './setup.sh', id: 'inc-optional-config', dir: '71-optional-configmap', icon: '💸', title: 'Naya fee plan chupchaap gayab', badge: 'envFrom optional', mission: feMission,
      story: '1 Dec se Finance ka naya fee plan hai: 1.8%, aur zyada se zyada ₹500 (50000 paise). Platform team ne config bana diya. Aaj 12 Dec hai, aur ek bade merchant ka ticket aaya: ₹50,000 ki payment par ₹1000 fee kati. pay-fee ka Pod healthy hai, restarts 0, koi Warning event nahi.',
      tools: '<b>envFrom</b> = ConfigMap ki saari keys ek saath env vars ban jaati hain. <b>optional: true</b> = ConfigMap na mile toh bhi Pod chal jaaye (bina un env vars ke). Env sirf container start hote waqt padhe jaate hain. <code>kubectl describe pod</code> mein "Environment Variables from" dekho.',
      objectives: ['Pata karo ki naya plan Pod tak kyun nahi pahuncha, jabki koi error nahi dikha.', 'Deployment ko sahi ConfigMap se jodo, aur aisa karo ki config gayab ho toh Pod chup na rahe.'],
      success: ['Main jaanta hoon ki optional ConfigMap gayab ho toh koi error nahi aata.', 'Main env | grep ke dhokhe (Service ke PAY_FEE_* vars) pehchaan sakta hoon.'],
      first: [
        question('<code>env | grep FEE</code> mein 8 lines aayi (PAY_FEE_PORT=..., PAY_FEE_SERVICE_HOST=...). Toh config mil rahi hai?', ['Haan, FEE wale 8 vars hain, matlab config mil gayi', 'Nahi: yeh Service ke vars hain; FEE_PCT hai hi nahi', 'Aadhi config mili, baaki ConfigMap mein atki'], 1,
          ['Naam mein FEE hai, par yeh Service ke vars hain.', 'Haan. printenv FEE_PCT se pakka karo: exit code 1 = nahi hai.', 'In mein ek bhi fee setting nahi.']),
        question('ConfigMap gayab tha, phir bhi koi Warning event kyun nahi?', ['Events purane the, isliye apne aap delete ho gaye', 'optional: true: K8s ise galti nahi maanta, chup rehta', 'kubelet band tha, isliye event nahi bana'], 1,
          ['Events abhi bhi aate; bas yahan koi event bana hi nahi.', 'Haan (kind par dekha: koi Warning nahi). Isliye zaroori config ko optional mat banao.', 'Pod chal raha hai, kubelet theek hai.'])],
      transfer: [
        question('Fix: naam fee-config-v2 kiya, par galti se fee-cfg-v2 likh diya (optional hata diya). Kya hoga?', ['Pod purane default se chupchaap chal jaayega, pehle jaisa', 'Naya Pod atkega (config error), purana chalta rahega', 'Deployment apply hi nahi hoga, error aayega'], 1,
          ['Optional hat gaya: ab gayab config par Pod start nahi hota.', 'Haan (kind par dekha). Yahi "shor" chahiye tha: galti turant dikh jaati hai, aur purana Pod traffic sambhalta hai.', 'Apply chalta hai; Pod start par config check hoti hai.']),
        question('Jaldi mein purane naam se ConfigMap banaya: <code>create cm fee-config --from-literal=FEE_PCT=1.8</code>, phir restart. Ab?', ['Sab theek: fee 1.8% ho gayi, ticket band kar do', 'Chhoti payment theek, badi par cap 100000 hi rahega', 'Pod crash hoga kyunki ek key missing hai'], 1,
          ['Ek key chhoot gayi.', 'Haan. Aadhi config sabse khatarnaak: test pass, badi payment galat. Aur ab do ConfigMaps ho gaye.', 'App default le leti hai, crash nahi.'])],
      interview: [
        question('ConfigMap theek kiya, par Pod restart nahi kiya. Env badlega?', ['Haan, kubelet chalte container ka env apne aap badalta', 'Nahi: env sirf start par aata hai; rollout chahiye', 'Sirf 1 minute baad, cache expire hone par'], 1,
          ['Volume wali files update hoti hain; env nahi.', 'Haan. Isliye config badalne par rollout karo (ya naam/hash badlo).', 'Env kabhi apne aap nahi badalta.']),
        question('optional: true kab theek hai?', ['Hamesha: Pod kabhi config ke liye na ruke', 'Jab config sach mein zaroori na ho (jaise debug flags)', 'Kabhi nahi: optional field hi hata dena chahiye'], 1,
          ['Zaroori config par yahi incident hua.', 'Haan. Fee jaisi zaroori setting par optional nahi; app bhi startup par check kare.', 'Kuch cases mein kaam ka hai.']),
        question('Aage se aisa jaldi kaise pakdoge?', ['Logs padhna band karo, sirf dashboards aur alerts dekho', 'App startup par env jaanche, aur deploy ke baad quote test', 'Saare ConfigMaps optional kar do'], 1,
          ['Logs mein hi fee_pct=2.5 dikha tha.', 'Haan. Fail fast + deploy ke baad smoke test.', 'Ulta hoga.'])],
      cards: [['optional ConfigMap gayab?', 'Koi error nahi, koi event nahi. Pod bina vars ke chalta hai.'],
        ['env | grep FEE mein PAY_FEE_*?', 'Woh Service ke env vars hain. printenv NAAM se pakka karo.'],
        ['ConfigMap badla, env nahi badla?', 'Env sirf start par aata hai: rollout restart.']],
      practice: 'logs deploy/pay-fee, exec deploy/pay-fee -- env | grep FEE, describe pod, get cm. pay-fee.yaml: name fee-config-v2, optional hatao. apply, rollout status, logs, exec client -- curl -s "http://pay-fee/quote?amount=5000000".',
    }),
  ]);
})();
