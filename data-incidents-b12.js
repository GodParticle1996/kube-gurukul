/* 🚨 Prod Incidents — levels 45–48, real labs 64–67.
   Kind v1.37. Original transcripts: jobs/incidents/out/cap-b12 (out-s*, out-n, out-c*, out-l). */
(function () {
  const { level, question, edit, rule, record, seen, after, changed, words, bad, notFound, podSpec, podSuffix, rsHash, remote,
    describeDeploy, describePod, controllerMission, mission, resourceView, eventView, rolloutView, tabwrite, tailOf,
    podEvents, getEvents, eventsRule, describeTable, patchRule, execId, storedManifest, http, format, qty, revisionView,
    timeAgo, undoWarn } = KG.incidentKit;
  const tbl = rows => KG.oncall.tbl(rows);
  const sts = '(?:sts|statefulsets?(?:\\.apps)?)';
  // Keys sort karke: YAML mein field kahin bhi likho, template wahi toh revision ka naam wahi.
  const canon = v => Array.isArray(v) ? '[' + v.map(canon).join(',') + ']' : v && typeof v === 'object'
    ? '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}' : JSON.stringify(v);

  /* ===================== L45 — StatefulSet forced rollback (lab 64) =====================
     kind cap-b12 out-s / out-s2 / out-s3 (OrderedReady, 3 replicas, PVC har ordinal):
     - LEDGER_MODE=strict → ledger-2 CrashLoopBackOff, log: FATAL unknown LEDGER_MODE='strict' (allowed: safe, fast).
     - rollout undo → template theek (cur=upd=good), par ledger-2 purane (strict) revision par atka (90s+). undo dobara = strict wapas.
     - rollout restart / set env safe → naya revision, ledger-2 phir bhi atka. ledger-0 delete → good par wapas, ledger-2 abhi bhi toota.
     - Sirf `kubectl delete pod ledger-2` (template theek hone ke baad) → rollout poora, PVCs wahi. Scale 3→2→3 bhi chala.
     Hashes (PVC wale run): good ledger-6f9f4fff56, strict ledger-67b9fb4cd4, restart+strict ledger-7d7cbd8486, restart+safe ledger-6967fff77d. */
  const lgFile = 'ledger.yaml';
  const lgSource = `# ledger — ChaiPay ka hisaab-kitaab. 3 copies, har copy ki apni disk (PVC).
# 23:00 CI deploy (OPS-431): "LEDGER_MODE strict karo, naye audit ke liye".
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
      terminationGracePeriodSeconds: 2
      containers:
      - name: ledger
        image: python:3.12-alpine
        command: [python, /code/server.py]
        env:
        - name: LEDGER_MODE
          value: strict
        readinessProbe:
          httpGet:
            path: /
            port: 8080
          periodSeconds: 2
        volumeMounts:
        - name: code
          mountPath: /code
        - name: data
          mountPath: /data
      volumes:
      - name: code
        configMap:
          name: ledger-code
  volumeClaimTemplates:
  - metadata:
      name: data
    spec:
      accessModes: [ReadWriteOnce]
      resources:
        requests:
          storage: 64Mi
`;
  const LG_NOW = Date.UTC(2026, 11, 11, 23, 14, 30);
  const LG_UID = { 'ledger-0': '3f0c9a1e-5b2d-4e71-9c3a-6d8e2f4b1a07', 'ledger-1': '8b2e4d6f-1a3c-4b5e-8d7f-0c2a4e6b8d19', 'ledger-2': '7eaea64a-2bb2-40ab-a3ec-1b6f8c645b46' };
  const LG_PVC = ['pvc-74cfc72e-d89e-4de7-98d7-bf94a90cf573', 'pvc-2174b5ef-cccd-4749-b556-082cf81ffe4b', 'pvc-2e6e1184-7dcc-4a4f-a511-894264818b87'];
  const LG_NODE = ['gurukul-worker', 'gurukul-worker2', 'gurukul-worker'];
  const LG_OK_MODES = ['safe', 'fast'];
  const lgMode = spec => (spec.containers?.[0]?.env || []).find(e => e.name === 'LEDGER_MODE')?.value ?? 'safe';
  const lgSpecOf = text => KG.cloneCluster(podSpec(KG.yaml.parse(text)));
  const LG_STRICT_SPEC = lgSpecOf(lgSource), LG_SAFE_SPEC = lgSpecOf(lgSource.replace('value: strict', 'value: safe'));
  const lgKey = (spec, restarted) => canon(spec) + '|' + (restarted ? 'r' : '');
  const LG_KNOWN = {
    [lgKey(LG_SAFE_SPEC, false)]: 'ledger-6f9f4fff56', [lgKey(LG_STRICT_SPEC, false)]: 'ledger-67b9fb4cd4',
    [lgKey(LG_STRICT_SPEC, true)]: 'ledger-7d7cbd8486', [lgKey(LG_SAFE_SPEC, true)]: 'ledger-6967fff77d' };
  const LG_GOOD = 'ledger-6f9f4fff56', LG_BAD = 'ledger-67b9fb4cd4';
  const lgRev = (c, name) => c.revs.find(r => r.name === name);
  const lgBroken = (c, name) => !LG_OK_MODES.includes(lgRev(c, name).mode);
  const lgOrd = p => Number(p.name.split('-')[1]);
  const lgIP = i => i % 2 ? '10.244.2.' + (97 + i) : '10.244.1.' + (165 + i * 3);
  function lgPod(c, i, rev, age) {
    const crash = lgBroken(c, rev);
    return { name: 'ledger-' + i, rev, age: crash && /^\d+s$/.test(age) ? '20s' : age, node: LG_NODE[i % 3], ip: lgIP(i + (c.made || 0)), crash, rc: crash ? 2 : 0,
      ready: crash ? '0/1' : '1/1', status: crash ? 'Error' : 'Running', restarts: crash ? '2 (19s ago)' : 0,
      labels: { app: 'ledger', 'apps.kubernetes.io/pod-index': String(i), 'controller-revision-hash': rev, 'statefulset.kubernetes.io/pod-name': 'ledger-' + i } };
  }
  // OrderedReady + RollingUpdate (partition 0): pehle gayab ordinals banao (0 se upar); koi Pod Ready nahi toh ruk jao.
  // Sab Ready → upar ke ordinal se neeche, ek-ek karke updateRevision par. Toota Pod controller khud nahi badalta.
  function lgRoll(c) {
    const n = c.manifest.spec.replicas ?? 1; let made = 0;
    const gone = c.pods.filter(p => lgOrd(p) >= n);
    c.pods = c.pods.filter(p => lgOrd(p) < n);
    gone.forEach(p => c.stsEv.push(['SuccessfulDelete', '2s', `Delete Pod ${p.name} in StatefulSet ledger successful`]));
    for (let i = 0; i < n; i++) {
      const p = c.pods.find(x => lgOrd(x) === i);
      if (p) { if (p.crash) return made; continue; }
      const np = lgPod(c, i, c.update, '3s'); c.made = (c.made || 0) + 1; made++;
      if (!c.pvcs.includes(i)) { c.pvcs.push(i); c.stsEv.push(['SuccessfulCreate', '3s', `Create Claim data-ledger-${i} Pod ledger-${i} in StatefulSet ledger success`]); }
      c.stsEv.push(['SuccessfulCreate', '3s', `Create Pod ledger-${i} in StatefulSet ledger successful`]);
      c.pods.push(np); c.pods.sort((a, b) => lgOrd(a) - lgOrd(b));
      if (np.crash) return made;
    }
    for (let i = n - 1; i >= 0; i--) {
      const p = c.pods.find(x => lgOrd(x) === i);
      if (p.rev === c.update) continue;
      const np = lgPod(c, i, c.update, (n - 1 - i) * 4 + 1 + 's'); c.made++; made++;
      c.stsEv.push(['SuccessfulDelete', '5s', `Delete Pod ledger-${i} in StatefulSet ledger successful`], ['SuccessfulCreate', '4s', `Create Pod ledger-${i} in StatefulSet ledger successful`]);
      c.pods[c.pods.indexOf(p)] = np;
      if (np.crash) return made;
    }
    return made;
  }
  function lgSync(c, verb) {
    if (verb === 'initial') return;
    if (verb === 'delete') { c.outage = true; c.pods = []; return; }
    if (verb === 'restart') c.restarted = true;
    const spec = KG.cloneCluster(podSpec(c.manifest)), key = lgKey(spec, c.restarted);
    let r = c.revs.find(x => x.key === key);
    const top = Math.max(...c.revs.map(x => x.n));
    if (!r) { r = { name: LG_KNOWN[key] || 'ledger-' + rsHash(key).slice(0, 10), key, spec, restarted: !!c.restarted, mode: lgMode(spec), n: top + 1, age: '1s' }; c.revs.push(r); }
    else if (r.name !== c.update) r.n = top + 1;
    c.update = r.name;
    if (!c.pods.length && c.outage) c.made = 0;
    c.rolled = lgRoll(c);
    lgSettle(c);
  }
  function lgSettle(c) {
    const n = c.manifest.spec.replicas ?? 1;
    if (c.pods.length === n && c.pods.every(p => !p.crash && p.rev === c.update)) c.current = c.update;
  }
  const lgStatus = c => {
    const ready = c.pods.filter(p => !p.crash).length;
    return { replicas: c.pods.length, readyReplicas: ready, availableReplicas: ready, currentReplicas: c.pods.filter(p => p.rev === c.current).length,
      updatedReplicas: c.pods.filter(p => p.rev === c.update).length, currentRevision: c.current, updateRevision: c.update, observedGeneration: c.revs.length + 3 };
  };
  const lgAppliedMode = c => lgMode(podSpec(c.lastApplied || KG.yaml.parse(lgSource)));
  const lgOK = c => !c.deleted && !c.outage && lgRev(c, c.update).mode === 'safe' && lgAppliedMode(c) === 'safe' && c.pvcs.length === 3 && !c.pvcGone &&
    c.pods.length === 3 && c.pods.every(p => !p.crash && p.rev === c.update) && c.current === c.update;
  const lgSeen = (s, out) => { if (/FATAL unknown LEDGER_MODE/.test(out)) record(s, 'fatal', out); };
  const lgLog = (c, p) => p.crash ? `FATAL unknown LEDGER_MODE='${lgRev(c, p.rev).mode}' (allowed: safe, fast)` : `ledger up mode=${lgRev(c, p.rev).mode}`;
  const lgCrashEvents = (c, p) => {
    const old = p.age === '14m', ago = old ? '2m11s' : '16s', over = old ? '14m' : '31s', x = old ? 8 : 3;
    return [['Normal', 'Scheduled', p.age, 'default-scheduler', `Successfully assigned payments/${p.name} to ${p.node}`],
      ['Normal', 'Pulled', `${ago} (x${x} over ${over})`, 'kubelet', 'spec.containers{ledger}: Container image "python:3.12-alpine" already present on machine and can be accessed by the pod'],
      ['Normal', 'Created', `${ago} (x${x} over ${over})`, 'kubelet', 'spec.containers{ledger}: Container created'],
      ['Normal', 'Started', `${ago} (x${x} over ${over})`, 'kubelet', 'spec.containers{ledger}: Container started'],
      ['Warning', 'Unhealthy', `${ago} (x${x + 1} over ${over})`, 'kubelet', `spec.containers{ledger}: Readiness probe failed: Get "http://${p.ip}:8080/": dial tcp ${p.ip}:8080: connect: connection refused`],
      ['Warning', 'BackOff', `${old ? '11s' : '14s'} (x${old ? 61 : 3} over ${old ? '14m' : '29s'})`, 'kubelet', `spec.containers{ledger}: Back-off restarting failed container ledger in pod ${p.name}_payments(${LG_UID[p.name] || execId('lg/' + p.name).slice(0, 8) + '-' + execId('lg2/' + p.name).slice(0, 4) + '-4' + execId('lg3/' + p.name).slice(0, 3) + '-8' + execId('lg4/' + p.name).slice(0, 3) + '-' + execId('lg5/' + p.name).slice(0, 12)})`]];
  };
  // describe sts: kind out-s3 layout (Partition 0, MaxUnavailable 1; "Pods Status" crash wale Pod ko bhi Running ginta hai).
  function lgDescribe(d, c) {
    const n = d.spec.replicas ?? 1, template = describeDeploy(d).split('Pod Template:\n')[1].split('\nConditions:')[0];
    const ev = [['SuccessfulCreate', '6d', 'Create Claim data-ledger-0 Pod ledger-0 in StatefulSet ledger success'], ['SuccessfulCreate', '6d', 'Create Pod ledger-0 in StatefulSet ledger successful'],
      ['SuccessfulCreate', '6d', 'Create Claim data-ledger-1 Pod ledger-1 in StatefulSet ledger success'], ['SuccessfulCreate', '6d', 'Create Pod ledger-1 in StatefulSet ledger successful'],
      ['SuccessfulCreate', '6d', 'Create Claim data-ledger-2 Pod ledger-2 in StatefulSet ledger success'], ['SuccessfulDelete', '14m', 'Delete Pod ledger-2 in StatefulSet ledger successful'],
      ['SuccessfulCreate', '14m', 'Create Pod ledger-2 in StatefulSet ledger successful'], ...c.stsEv];
    const rows = [['Type', 'Reason', 'Age', 'From', 'Message'], ['----', '------', '----', '----', '-------'], ...ev.slice(-10).map(([r, a, m]) => ['Normal', r, a, 'statefulset-controller', m])];
    return `Name:                   ledger
Namespace:              payments
CreationTimestamp:      ${timeAgo('6d', LG_NOW)}
Selector:               app=ledger
Labels:                 <none>
Annotations:            <none>
Service Name:           ledger
Pod Management Policy:  OrderedReady
Replicas:               ${n} desired | ${c.pods.length} total
Update Strategy:        RollingUpdate
  Partition:            ${d.spec.updateStrategy?.rollingUpdate?.partition ?? 0}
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
  Labels:        <none>
  Annotations:   <none>
  Capacity:      64Mi
  Access Modes:  [ReadWriteOnce]
Events:
${describeTable(rows)}`;
  }
  const lgHistory = c => 'statefulset.apps/ledger \nREVISION  CHANGE-CAUSE\n' + c.revs.slice().sort((a, b) => a.n - b.n).map(r => String(r.n).padEnd(10) + '<none>').join('\n') + '\n';
  function lgRevisionText(c, r) {
    const d = KG.cloneCluster(c.manifest); d.spec.template.spec = KG.cloneCluster(r.spec);
    // kind out-s3 "history rev 2": label ke baad asli TAB (tabwriter nahi).
    const t = describeDeploy(d).split('Pod Template:\n')[1].split('\nConditions:')[0].split('\n');
    return `statefulset.apps/ledger with revision #${r.n}\nPod Template:\n` + t.map(l => l.replace(/^(\s*[\w -]+:)\s+(\S.*)$/, '$1\t$2')).join('\n');
  }
  const lgMission = controllerMission({
    file: lgFile, source: lgSource, nodeAge: '42d', fileDesc: 'ledger StatefulSet (CI yahi file apply karta hai)',
    strict: true, names: c => [...c.pods.map(p => p.name), ...c.revs.map(r => r.name), 'ledger', 'ledger-code', 'data-ledger-0', 'data-ledger-1', 'data-ledger-2'],
    strictTypes: 'pods?|po|sts|statefulsets?|controllerrevisions?|pvc|persistentvolumeclaims?|all',
    cluster: (() => {
      // 23:00 CI ne strict lagaya → ledger-2 gira. 23:05 on-call ne rollout undo kiya: template wapas safe (revision 3), par ledger-2 abhi bhi strict par.
      const c = { now: LG_NOW, restarted: false, outage: false, pvcs: [0, 1, 2], stsEv: [], made: 0,
        revs: [{ name: LG_BAD, key: lgKey(LG_STRICT_SPEC, false), spec: LG_STRICT_SPEC, restarted: false, mode: 'strict', n: 2, age: '14m' },
          { name: LG_GOOD, key: lgKey(LG_SAFE_SPEC, false), spec: LG_SAFE_SPEC, restarted: false, mode: 'safe', n: 3, age: '6d' }],
        update: LG_GOOD, current: LG_GOOD };
      c.pods = [0, 1].map(i => ({ ...lgPod(c, i, LG_GOOD, '6d'), ip: lgIP(i) }));
      c.pods.push({ ...lgPod(c, 2, LG_BAD, '14m'), ip: '10.244.1.168', status: 'CrashLoopBackOff', restarts: '7 (2m11s ago)', rc: 7 });
      return c;
    })(),
    sync: lgSync, status: lgStatus, age: () => '6d',
    specFor: (c, p) => KG.cloneCluster(lgRev(c, p.rev).spec),
    podStatus: (c, p) => ({ containerStatuses: [{ image: 'docker.io/library/python:3.12-alpine', name: 'ledger', ready: !p.crash, restartCount: p.rc || 0, started: !p.crash,
      ...(p.crash ? { lastState: { terminated: { exitCode: 1, reason: 'Error' } }, state: { waiting: { reason: 'CrashLoopBackOff', message: `back-off 2m40s restarting failed container=ledger pod=${p.name}_payments(${LG_UID[p.name] || 'uid'})` } } }
        : { lastState: {}, state: { running: { startedAt: new Date(LG_NOW - (p.age === '6d' ? 518400 : 3) * 1000).toISOString().replace('.000', '') } } }) }] }),
    podOptions: (c, p) => ({ owner: 'StatefulSet/ledger', phase: 'Running',
      ...(p.crash ? { state: ['    State:\tWaiting', '      Reason:\tCrashLoopBackOff', '    Last State:\tTerminated', '      Reason:\tError', '      Exit Code:\t1',
        '      Started:\t' + timeAgo('2m12s', LG_NOW), '      Finished:\t' + timeAgo('2m11s', LG_NOW)], events: lgCrashEvents(c, p) }
        : { events: podEvents(p.name, p.node, lgRev(c, p.rev).spec, { age: p.age, started: p.age }) }) }),
    podEvidence: lgSeen,
    describe: lgDescribe,
    precheck: (s, doc) => {
      const a = podSpec(doc).containers?.[0] || {}, b = LG_SAFE_SPEC.containers[0];
      if (doc.spec?.podManagementPolicy && doc.spec.podManagementPolicy !== 'OrderedReady') return '(simulator) podManagementPolicy badalna is mission mein scripted nahi. (Asli API mein yeh field badalti hi nahi: StatefulSet delete karke banana padta hai.)';
      if (doc.spec?.updateStrategy && canon(doc.spec.updateStrategy) !== canon({ type: 'RollingUpdate' })) return '(simulator) updateStrategy (partition / OnDelete) badalna is mission mein scripted nahi. Template theek karo aur atke Pod ka socho.';
      if (a.image !== b.image || canon(a.command) !== canon(b.command) || canon(a.volumeMounts) !== canon(b.volumeMounts) || canon(podSpec(doc).volumes) !== canon(LG_SAFE_SPEC.volumes))
        return '(simulator) Is mission mein sirf LEDGER_MODE (env) aur replicas badlo. Image, command ya volumes badalna scripted nahi.';
      return '';
    },
    reads: [
      // Dead end se bachao: StatefulSet delete = teeno Pods ek saath band. App mein mana; asli lab ka verify.sh ise ❌ deta hai.
      rule('delete ' + sts + '[ /]ledger(?: --\\S+)*', () => '(simulator) StatefulSet ledger delete karna is mission mein scripted nahi. Asli cluster par isse teeno Pods ek saath band hote (poora outage, quorum gaya). Sirf atka Pod hatana kaafi hai.'),
      revisionView(c => c.revs.slice().sort((a, b) => a.name < b.name ? -1 : 1).map(r => ({ apiVersion: 'apps/v1', kind: 'ControllerRevision',
        metadata: { name: r.name, namespace: 'payments', labels: { app: 'ledger', 'controller.kubernetes.io/hash': r.name.split('-')[1] }, ownerReferences: [{ kind: 'StatefulSet', name: 'ledger' }] },
        revision: r.n, age: r.age, data: { spec: { template: { spec: r.spec } } } }))),
      KG.incidentKit.pvcView(c => c.pvcs.map(i => ({ apiVersion: 'v1', kind: 'PersistentVolumeClaim', metadata: { name: 'data-ledger-' + i, namespace: 'payments', labels: { app: 'ledger' } },
        spec: { accessModes: ['ReadWriteOnce'], resources: { requests: { storage: '64Mi' } }, storageClassName: 'standard', volumeName: LG_PVC[i] }, status: { phase: 'Bound', capacity: { storage: '64Mi' } } })),
        () => 'Bound', () => '6d'),
      rule('rollout history ' + sts + '[ /]ledger(?: --revision[ =](\\d+))?', (s, m) => {
        const c = s.cluster; if (c.deleted) return notFound('statefulsets.apps', 'ledger');
        if (!m[1]) return lgHistory(c);
        const r = c.revs.find(x => x.n === Number(m[1]));
        return r ? lgRevisionText(c, r) : bad(`error: unable to find the specified revision`);
      }),
      rule('logs (?:pod/)?(ledger-\\d+)((?: --previous| -p| --tail[ =]\\d+| -c ledger| --timestamps)*)', (s, m) => {
        const c = s.cluster, p = c.pods.find(x => x.name === m[1]);
        if (!p) return notFound('pods', m[1]);
        if (/--previous|-p\b/.test(m[2] || '') && !p.crash) return bad(`Error from server (BadRequest): previous terminated container "ledger" in pod "${p.name}" not found`);
        const out = tailOf(lgLog(c, p), m); lgSeen(s, out); return out;
      }),
      rule('logs (?:sts|statefulsets?(?:\\.apps)?)/ledger.*', () => '(simulator) logs sts/ledger kisi ek Pod ko chunta hai. Pod ka naam do, jaise: kubectl logs ledger-2'),
      remote('(?:pod/)?(ledger-\\d+)', '(.+)', () => '(simulator) ledger Pods ke andar commands is mission mein scripted nahi. Saboot logs, describe aur revisions mein hai.'),
      eventView(c => [...c.pods.flatMap(p => getEvents((p.crash ? lgCrashEvents(c, p) : []), p.name)),
        ...[['14m', 'SuccessfulDelete', 'Delete Pod ledger-2 in StatefulSet ledger successful'], ['14m', 'SuccessfulCreate', 'Create Pod ledger-2 in StatefulSet ledger successful'],
          ...c.stsEv.map(([r, a, m]) => [a, r, m])].map(([a, r, m]) => [a, 'Normal', r, 'statefulset/ledger', m])], lgSeen),
      (() => { const r = rolloutView(sts, 'ledger', c => {
        const n = c.manifest.spec.replicas ?? 1, stuck = c.pods.some(p => p.crash) || c.pods.length < n || c.pods.some(p => p.rev !== c.update);
        if (stuck) return { blocked: true, lines: 'Waiting for 1 pods to be ready...' };
        const tip = lgAppliedMode(c) !== 'safe' ? `\nTip: live ledger theek hai, par ${lgFile} mein abhi bhi LEDGER_MODE ${lgAppliedMode(c)} hai (kubectl apply wali yaad bhi wahi). CI ka agla apply yahi galti wapas laayega.`
          : lgRev(c, c.update).mode !== 'safe' ? `\nTip: ledger chal raha hai, par mode ${lgRev(c, c.update).mode} hai. OPS-431 se pehle ledger safe mode mein tha.` : '';
        const many = c.rolled > 1;
        return { lines: `partitioned roll out complete: ${n} new pods have been updated...` + tip,
          progress: many ? ['Waiting for 1 pods to be ready...', 'Waiting for partitioned roll out to finish: 1 out of 3 new pods have been updated...', 'Waiting for 1 pods to be ready...',
            'Waiting for partitioned roll out to finish: 2 out of 3 new pods have been updated...', 'Waiting for 1 pods to be ready...'].join('\n') : 'Waiting for 1 pods to be ready...' };
      });
      return { re: r.re, out: (s, m) => { const o = r.out(s, m);
        if (typeof o === 'string' && /roll out complete/.test(o) && lgOK(s.cluster)) record(s, 'done');
        if (typeof o === 'string' && !/roll out complete/.test(o) && !/--timeout/.test(m[0])) return o + '\n(simulator) Asli terminal yahan rukta rehta (Ctrl+C tak). Agli baar --timeout=30s lagao.';
        return o; } }; })(),
    ],
    writes: (install, sync) => [
      rule('rollout undo ' + sts + '[ /]ledger(?: --to-revision[ =](\\d+))?', (s, m) => {
        const c = s.cluster; if (c.deleted) return notFound('statefulsets.apps', 'ledger');
        const byN = c.revs.slice().sort((a, b) => b.n - a.n), cur = c.revs.find(r => r.name === c.update);
        const target = m[1] ? c.revs.find(r => r.n === Number(m[1])) : byN.find(r => r !== cur);
        if (!target) return bad(`error: unable to find specified revision ${m[1]} in history`);
        if (target === cur) return `(simulator) Template pehle se revision ${target.n} jaisa hai: kuch nahi badla.`;
        c.manifest.spec.template.spec = KG.cloneCluster(target.spec); c.restarted = target.restarted;
        changed(s); sync(c, 'undo');
        return undoWarn('statefulsets', 'ledger') + '\nstatefulset.apps/ledger rolled back';
      }),
      rule('delete (?:pods?|po)[ /](ledger-\\d+)((?: --force| --grace-period[ =]\\d+| --wait(?:=\\w+)?)*)', (s, m) => {
        const c = s.cluster, p = c.pods.find(x => x.name === m[1]);
        if (!p) return notFound('pods', m[1]);
        c.pods = c.pods.filter(x => x !== p); changed(s);
        c.stsEv.push(['SuccessfulCreate', '1s', `Create Pod ${p.name} in StatefulSet ledger successful`]);
        c.rolled = lgRoll(c) || 1; lgSettle(c);
        const warn = /--force/.test(m[2] || '') ? 'Warning: Immediate deletion does not wait for confirmation that the running resource has been terminated. The resource may continue to run on the cluster indefinitely.\n' : '';
        return warn + `pod "${p.name}" ${warn ? 'force deleted' : 'deleted'} from payments namespace`;
      }),
      rule('delete (?:pvc|persistentvolumeclaims?)[ /](data-ledger-\\d+)', (s, m) => {
        const c = s.cluster, i = Number(m[1].split('-').pop());
        if (!c.pvcs.includes(i)) return notFound('persistentvolumeclaims', m[1]);
        return `(simulator) ${m[1]} delete karna scripted nahi: usme ledger-${i} ka hisaab (data) hai. Pod chalta rahe toh PVC Terminating mein atakta hai (pvc-protection), aur Pod hatte hi data hamesha ke liye gaya. Dikkat config mein hai, disk mein nahi.`;
      }),
    ],
    goal: 'ledger ke teeno Pods (ledger-0, ledger-1, ledger-2) wapas Ready karo, safe mode mein. Kisi ki disk (PVC) mat chhedo, aur poora StatefulSet band mat karo. ledger.yaml bhi theek karo, taaki CI ka agla apply yahi galti na laaye.',
    tasks: [seen('ledger-2 kyun gir raha hai? Uske logs padho.', 'fatal'),
      after('File theek karke apply karo, aur ledger-2 ko naye (theek) revision par lao. rollout status: 3 Pods naye revision par.', 'done', lgOK)],
    solution: ['kubectl get pods -L controller-revision-hash', 'kubectl logs ledger-2', 'kubectl rollout history sts/ledger', 'kubectl get sts ledger -o jsonpath=\'{.status.currentRevision} {.status.updateRevision}\'',
      edit(lgFile, '          value: strict\n', '          value: safe\n'), 'kubectl apply -f ledger.yaml', 'kubectl rollout status sts/ledger --timeout=20s',
      'kubectl delete pod ledger-2', 'kubectl rollout status sts/ledger --timeout=60s'],
    why: ['Har Pod ka revision dikhta hai: ledger-0/1 ek par, ledger-2 doosre par.', 'Asli wajah: code strict mode jaanta hi nahi.', 'Undo ho chuka hai: revision 3 = purana safe template.',
      'Template (updateRevision) theek hai. Phir bhi ledger-2 purane revision par.', 'CI yahi file apply karta hai. Undo file nahi badalta.', 'File aur live dono ab safe.',
      'Abhi bhi atka: controller toote Pod ko khud nahi badalta (OrderedReady).', 'Forced rollback: toota Pod hatao. Controller use theek template se banata hai. PVC wahi rehta hai.',
      'Ab rollout poora: teeno Pods ek hi (theek) revision par.'],
    hints: ['ledger-2 ka revision (controller-revision-hash) aur StatefulSet ka updateRevision milao. Undo ne kya badla, kya nahi?',
      'Template theek hone ke baad bhi StatefulSet toote Pod ko khud nahi badalta. Use tumhe hatana hoga. Aur CI wali file bhi theek karo.'],
    cause: 'CI ne LEDGER_MODE strict lagaya, jo ledger ka code jaanta hi nahi. ledger-2 (sabse upar wala ordinal) pehle update hua aur crash hone laga. On-call ne rollout undo kiya: template wapas safe ho gaya. Par OrderedReady StatefulSet ek toote, kabhi Ready na hone wale Pod ka intezaar karta rehta hai, use khud nahi badalta. Docs ise forced rollback kehte hain: template theek karo, phir atke Pod ko delete karo. Aur undo ne ledger.yaml nahi badli thi: CI ka agla apply strict wapas laata.',
    successText: 'ledger-2 naye template par chala, aur teeno Pods ki disk wahi rahi.<br>Agli baar: StatefulSet mein undo ke baad <code>get pods -L controller-revision-hash</code> dekho. Koi Pod purane revision par atka ho, toh use delete karo. Aur undo ke baad file bhi theek karo.',
  });
  // 23:05 ka undo: live template safe (revision 3). File aur kubectl ki yaad (last-applied) abhi bhi strict.
  lgMission.cluster.manifest.spec.template.spec = KG.cloneCluster(LG_SAFE_SPEC);

  /* ===================== L46 — NetworkPolicy AND vs OR (lab 65) =====================
     kind cap-b12 out-n (policy DB wale namespace mein; clients doosre namespaces se, busybox `echo | nc -w 3 host 5432`):
     - OR (from mein do list items): settle ke SAARE Pods (ledger-api + report-shell) andar; mkt/promo-bot (label app=ledger-api) bahar.
     - AND (ek item, dono selectors): sirf settle/ledger-api. podSelector akela: sirf policy ke apne namespace ke Pods → sab bahar.
     - namespaceSelector mein na-maujood label (team=settle) → sab bahar. Blocked = rc 1, "command terminated with exit code 1".
     - describe: OR → har peer ka alag "From:"; AND → ek "From:" mein NamespaceSelector + PodSelector. */
  const npFile = 'ledger-db-ingress.yaml';
  const npSource = `# SEC-305: ledger-db (port 5432) tak sirf settle namespace ka ledger-api aaye.
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: ledger-db-ingress
  namespace: payments
spec:
  podSelector:
    matchLabels:
      app: ledger-db
  policyTypes:
  - Ingress
  ingress:
  - from:
    - namespaceSelector:
        matchLabels:
          kubernetes.io/metadata.name: settle
    - podSelector:
        matchLabels:
          app: ledger-api
    ports:
    - protocol: TCP
      port: 5432
`;
  const NP_KIND = '(?:netpol|networkpolic(?:y|ies)(?:\\.networking\\.k8s\\.io)?)';
  const NP_DB = { ns: 'payments', name: 'ledger-db', labels: { app: 'ledger-db' }, ip: '10.244.1.52', node: 'gurukul-worker', age: '41d' };
  const NP_SVC_IP = '10.96.81.44';
  const NP_PODS = [NP_DB,
    { ns: 'settle', name: 'ledger-api', labels: { app: 'ledger-api' }, ip: '10.244.2.61', node: 'gurukul-worker2', age: '41d' },
    { ns: 'settle', name: 'report-shell', labels: { app: 'report-shell' }, ip: '10.244.1.63', node: 'gurukul-worker', age: '3d' },
    { ns: 'mkt', name: 'promo-bot', labels: { app: 'ledger-api' }, ip: '10.244.2.70', node: 'gurukul-worker2', age: '9d' }];
  const npSel = (sel, labels) => KG.incidentKit.selectorMatches(sel || {}, labels || {});
  const npNsLabels = (c, ns) => ({ 'kubernetes.io/metadata.name': ns, ...(c.nsLabels[ns] || {}) });
  function npPeer(c, peer, src) {
    if (peer.ipBlock) return false;
    const nsOk = peer.namespaceSelector ? npSel(peer.namespaceSelector, npNsLabels(c, src.ns)) : src.ns === 'payments';
    return nsOk && (peer.podSelector ? npSel(peer.podSelector, src.labels) : true);
  }
  // Koi Ingress policy ledger-db ko na chune → sab khula. Chune → kisi rule ka port + from milna chahiye.
  function npAllowed(c, src, port = 5432) {
    if (c.deleted) return true;
    const p = c.manifest;
    if (!(p.spec.policyTypes || ['Ingress']).includes('Ingress') || !npSel(p.spec.podSelector, NP_DB.labels)) return true;
    return (p.spec.ingress || []).some(r => (!r.ports?.length || r.ports.some(x => (x.protocol || 'TCP') === 'TCP' && (x.port == null || x.port === port || (x.endPort && port >= x.port && port <= x.endPort))))
      && (!r.from?.length || r.from.some(peer => npPeer(c, peer, src))));
  }
  const npPod = name => NP_PODS.find(p => p.name === name);
  const npOK = c => !c.deleted && npAllowed(c, npPod('ledger-api')) && !npAllowed(c, npPod('report-shell')) && !npAllowed(c, npPod('promo-bot'));
  const npFmtSel = sel => { const parts = [...Object.entries(sel?.matchLabels || {}).sort().map(([k, v]) => k + '=' + v),
    ...(sel?.matchExpressions || []).map(e => e.key + (['Exists', 'DoesNotExist'].includes(e.operator) ? '' : ' ' + e.operator.toLowerCase() + ' (' + (e.values || []).join(',') + ')'))];
    return parts.length ? parts.join(',') : '<none>'; };
  function npDescribe(p) {
    const types = p.spec.policyTypes || ['Ingress'], sel = npFmtSel(p.spec.podSelector);
    const L = ['Name:         ' + p.metadata.name, 'Namespace:    payments', 'Created on:   2026-12-02 11:40:18 +0000 UTC', 'Labels:       <none>', 'Annotations:  <none>', 'Spec:',
      '  PodSelector:     ' + (sel === '<none>' ? '<none> (Allowing the specific traffic to all pods in this namespace)' : sel)];
    if (!types.includes('Ingress')) L.push('  Not affecting ingress traffic');
    else {
      L.push('  Allowing ingress traffic:');
      const rules = p.spec.ingress || [];
      if (!rules.length) L.push('    <none> (Selected pods are isolated for ingress connectivity)');
      rules.forEach((r, i) => {
        if (!r.ports?.length) L.push('    To Port: <any> (traffic allowed to all ports)');
        else r.ports.forEach(x => L.push(`    To Port: ${x.port == null ? '<any>' : x.port}${x.endPort ? '-' + x.endPort : ''}/${x.protocol || 'TCP'}`));
        if (!r.from?.length) L.push('    From: <any> (traffic not restricted by source)');
        else for (const f of r.from) {
          L.push('    From:');
          if (f.namespaceSelector) L.push('      NamespaceSelector: ' + npFmtSel(f.namespaceSelector));
          if (f.podSelector) L.push('      PodSelector: ' + npFmtSel(f.podSelector));
          if (f.ipBlock) L.push('      IPBlock:', '        CIDR: ' + f.ipBlock.cidr, '        Except: ' + (f.ipBlock.except || []).join(', '));
        }
        if (i < rules.length - 1) L.push('    ----------');
      });
    }
    L.push(types.includes('Egress') ? '  Allowing egress traffic:\n    <none> (Selected pods are isolated for egress connectivity)' : '  Not affecting egress traffic');
    L.push('  Policy Types: ' + types.join(', '));
    return L.join('\n');
  }
  // kubectl ke args se namespace nikaalo (-n X, --namespace=X, -nX); -A alag.
  function npArgs(line) {
    const a = words(line), out = { ns: null, all: false, rest: [] };
    for (let i = 0; i < a.length; i++) {
      const x = a[i];
      if (x === '-n' || x === '--namespace') out.ns = a[++i];
      else if (/^--namespace=/.test(x)) out.ns = x.slice(12);
      else if (/^-n\w/.test(x) && !/^-n[=-]/.test(x)) out.ns = x.slice(2);
      else if (x === '-A' || x === '--all-namespaces') out.all = true;
      else out.rest.push(x);
    }
    return out;
  }
  const NP_NS = ['payments', 'settle', 'mkt'];
  function npPodsTable(c, ns, all, wide, labels) {
    const list = NP_PODS.filter(p => all || p.ns === (ns || 'payments'));
    if (!list.length) return `No resources found in ${ns} namespace.`;
    const head = [...(all ? ['NAMESPACE'] : []), 'NAME', 'READY', 'STATUS', 'RESTARTS', 'AGE', ...(wide ? ['IP', 'NODE', 'NOMINATED NODE', 'READINESS GATES'] : []), ...(labels ? ['LABELS'] : [])];
    return tbl([head, ...list.map(p => [...(all ? [p.ns] : []), p.name, '1/1', 'Running', 0, p.age, ...(wide ? [p.ip, p.node, '<none>', '<none>'] : []),
      ...(labels ? [Object.entries(p.labels).map(([k, v]) => k + '=' + v).join(',')] : [])])]);
  }
  // nc ka jawab: kind out-n jaisa. Host: Service naam (ns ke saath), ClusterIP ya Pod IP.
  function npNc(s, src, args) {
    const c = s.cluster; let w = null; const pos = [];
    for (let i = 0; i < args.length; i++) {
      if (args[i] === '-w') w = Number(args[++i]);
      else if (/^-w\d+$/.test(args[i])) w = Number(args[i].slice(2));
      else if (/^-/.test(args[i])) return `(simulator) nc ka "${args[i]}" flag is mission mein scripted nahi. Aise likho: echo | nc -w 3 ledger-db.payments 5432`;
      else pos.push(args[i]);
    }
    const [host, port] = pos;
    if (!host || !port) return bad('(simulator) Host aur port dono do: echo | nc -w 3 ledger-db.payments 5432');
    const svcNames = src.ns === 'payments' ? ['ledger-db'] : [];
    const isDb = [...svcNames, 'ledger-db.payments', 'ledger-db.payments.svc', 'ledger-db.payments.svc.cluster.local', NP_SVC_IP, NP_DB.ip].includes(host);
    if (!isDb) return /^ledger-db$/.test(host) ? bad(`nc: bad address '${host}'\ncommand terminated with exit code 1`)
      : `(simulator) Is mission mein ledger-db.payments (port 5432) try karo. "${host}" scripted nahi.`;
    if (Number(port) !== 5432) return `(simulator) ledger-db sirf port 5432 par sunta hai.`;
    if (w == null) return `(simulator) Bina -w ke nc blocked packet par der tak atakta. -w 3 lagao: echo | nc -w 3 ${host} 5432`;
    const ok = npAllowed(c, src);
    const out = ok ? 'LEDGER-DB v16 ready' : bad('command terminated with exit code 1');
    if (src.name === 'report-shell') { if (ok) record(s, 'leak', 'open'); else record(s, 'blocked', 'closed'); }
    if (src.name === 'ledger-api' && ok) record(s, 'works', 'open');
    if (src.name === 'promo-bot' && !ok) record(s, 'promo', 'closed');
    return out;
  }
  function npExec(s, line) {
    const a = npArgs(line), r = a.rest; if (r[0] !== 'exec') return { pass: true };
    let i = 1; while (i < r.length && /^-/.test(r[i]) && r[i] !== '--') { if (/^(-c|--container)$/.test(r[i])) i++; i++; }
    const target = (r[i] || '').replace(/^pod\//, ''), dash = r.indexOf('--');
    const ns = a.ns || 'payments', src = NP_PODS.find(p => p.name === target && p.ns === ns);
    if (!src) {
      const other = NP_PODS.find(p => p.name === target);
      return other ? bad(`Error from server (NotFound): pods "${target}" not found\n(simulator) ${target} namespace ${other.ns} mein hai: kubectl -n ${other.ns} exec ${target} -- ...`)
        : notFound('pods', target || '?');
    }
    if (dash < 0) return bad('error: you must specify at least one command for the container');
    let cmd = r.slice(dash + 1);
    if (src.name === 'ledger-db') return '(simulator) ledger-db ke andar commands is mission mein scripted nahi. Clients (ledger-api, report-shell, promo-bot) ke andar se jaancho.';
    if (cmd[0] === 'sh' && cmd[1] === '-c') { const sc = cmd.slice(2).join(' ').trim(); cmd = words(sc.replace(/^echo(?: [^|]*)? \| */, '').replace(/;\s*echo .*$/, '')); }
    if (cmd[0] === 'nc') return npNc(s, src, cmd.slice(1));
    if (cmd[0] === 'nslookup' || cmd[0] === 'wget' || cmd[0] === 'ping') return `(simulator) ${cmd[0]} is mission mein scripted nahi. Port 5432 ka raasta nc se jaancho: echo | nc -w 3 ledger-db.payments 5432`;
    return `(simulator) ${src.name} ke andar yeh command scripted nahi. Jaanch: echo | nc -w 3 ledger-db.payments 5432`;
  }
  const npRaw = fn => ({ re: /^kubectl (.+)$/, out: (s, m) => m.length ? fn(s, m[1]) : '' });
  const npMission = mission({
    file: npFile, source: npSource, resource: 'networkpolicy.networking.k8s.io', manageDeletion: true, fileDesc: 'ledger-db ki ingress policy (SEC-305)',
    strict: true, names: () => ['ledger-db', 'ledger-db-ingress', 'ledger-api', 'report-shell', 'promo-bot', 'settle', 'mkt', 'payments'],
    strictTypes: 'pods?|po|netpol|networkpolic(?:y|ies)|svc|services?|ns|namespaces?|all|ep|endpoints',
    cluster: { nsLabels: {}, pods: [{ name: 'ledger-db', labels: { app: 'ledger-db' } }] },
    precheck: (s, doc) => {
      if (doc.kind !== 'NetworkPolicy') return '(simulator) Yeh file NetworkPolicy hi rehni chahiye.';
      const peers = (doc.spec?.ingress || []).flatMap(r => r.from || []);
      if (peers.some(p => p.ipBlock)) return '(simulator) ipBlock is mission mein scripted nahi. Pod IP badalte rehte hain: selectors se kaam karo.';
      if (peers.some(p => !p.podSelector && !p.namespaceSelector)) return 'The NetworkPolicy "ledger-db-ingress" is invalid: spec.ingress[0].from[0]: Required value: must specify a peer';
      return '';
    },
    reads: [
      npRaw((s, line) => {
        const a = npArgs(line), r = a.rest;
        if (r[0] !== 'get' || !/^(pods?|po)$/.test(r[1] || '')) return { pass: true };
        const flags = r.slice(2), wide = flags.some((f, i) => (f === '-o' && flags[i + 1] === 'wide') || f === '-owide' || f === '-o=wide');
        const labels = flags.includes('--show-labels');
        if (flags.some((f, i) => /^-/.test(f) && f !== '--show-labels' && !(f === '-o' && flags[i + 1] === 'wide') && f !== '-owide' && f !== '-o=wide')) return { pass: true };
        if (flags.some(f => !/^-/.test(f) && f !== 'wide')) return { pass: true };
        if (a.ns && !NP_NS.includes(a.ns)) return `No resources found in ${a.ns} namespace.`;
        return npPodsTable(s.cluster, a.ns, a.all, wide, labels);
      }),
      npRaw((s, line) => {
        const a = npArgs(line), r = a.rest;
        if (r[0] !== 'get' || !/^(ns|namespaces?)$/.test(r[1] || '')) return { pass: true };
        const names = r.slice(2).filter(x => !/^-/.test(x)), labels = r.includes('--show-labels');
        const list = (names.length ? names : ['default', 'kube-node-lease', 'kube-public', 'kube-system', 'local-path-storage', 'mkt', 'payments', 'settle']);
        const miss = list.find(n => !['default', 'kube-node-lease', 'kube-public', 'kube-system', 'local-path-storage', ...NP_NS].includes(n));
        if (miss) return bad(`Error from server (NotFound): namespaces "${miss}" not found`);
        return tbl([['NAME', 'STATUS', 'AGE', ...(labels ? ['LABELS'] : [])], ...list.map(n => [n, 'Active', NP_NS.includes(n) ? '41d' : '42d',
          ...(labels ? [Object.entries(npNsLabels(s.cluster, n)).sort().map(([k, v]) => k + '=' + v).join(',')] : [])])]);
      }),
      npRaw((s, line) => npExec(s, line)),
      rule('get (?:svc|services?)(?:[ /]ledger-db)?', () => tbl([['NAME', 'TYPE', 'CLUSTER-IP', 'EXTERNAL-IP', 'PORT(S)', 'AGE'], ['ledger-db', 'ClusterIP', NP_SVC_IP, '<none>', '5432/TCP', '41d']])),
      rule('get ' + NP_KIND + '(?:[ /]ledger-db-ingress)?', s => s.cluster.deleted ? 'No resources found in payments namespace.'
        : tbl([['NAME', 'POD-SELECTOR', 'AGE'], ['ledger-db-ingress', npFmtSel(s.cluster.manifest.spec.podSelector), s.cluster.fixedAt != null ? '4s' : '9d']])),
      rule('describe ' + NP_KIND + '(?:[ /]ledger-db-ingress)?', s => {
        if (s.cluster.deleted) return 'No resources found in payments namespace.';
        const out = npDescribe(s.cluster.manifest); record(s, 'policy', out); return out;
      }),
      rule('get ' + NP_KIND + '[ /]ledger-db-ingress (?:-o[ =]?|--output[ =])yaml', s => {
        if (s.cluster.deleted) return notFound('networkpolicies.networking.k8s.io', 'ledger-db-ingress');
        const out = format(s.cluster.manifest); record(s, 'policy', out); return out;
      }),
    ],
    writes: install => [
      rule('delete ' + NP_KIND + '[ /]ledger-db-ingress', s => {
        if (s.cluster.deleted) return notFound('networkpolicies.networking.k8s.io', 'ledger-db-ingress');
        s.cluster.deleted = true; changed(s); return 'networkpolicy.networking.k8s.io "ledger-db-ingress" deleted from payments namespace';
      }),
      npRaw((s, line) => {
        const a = words(line);
        if (a[0] !== 'label' || !/^(ns|namespaces?)$/.test(a[1] || '')) return { pass: true };
        const ns = a[2]; if (!NP_NS.includes(ns)) return ['default', 'kube-system'].includes(ns) ? '(simulator) Is mission mein sirf settle, mkt ya payments namespace ke labels badlo.' : bad(`Error from server (NotFound): namespaces "${ns}" not found`);
        const pairs = a.slice(3).filter(x => x !== '--overwrite');
        if (!pairs.length || pairs.some(p => !/^[\w./-]+(=[\w.-]*|-)$/.test(p))) return '(simulator) Aise likho: kubectl label ns settle team=settle';
        const cur = (s.cluster.nsLabels[ns] ||= {});
        for (const p of pairs) {
          if (p.endsWith('-')) { delete cur[p.slice(0, -1)]; continue; }
          const [k, v] = p.split('=');
          if (k === 'kubernetes.io/metadata.name') return '(simulator) kubernetes.io/metadata.name Kubernetes khud lagata hai (namespace ka naam). Ise mat badlo.';
          if (cur[k] != null && cur[k] !== v && !a.includes('--overwrite')) return bad(`error: '${k}' already has a value (${cur[k]}), and --overwrite is false`);
          cur[k] = v;
        }
        changed(s); return `namespace/${ns} labeled`;
      }),
    ],
    goal: 'ledger-db (port 5432) tak sirf settle namespace ka ledger-api pahunche. report-shell (settle) aur promo-bot (mkt) bahar. ledger-api ka raasta band mat karo. Policy file ledger-db-ingress.yaml hai.',
    tasks: [seen('Policy padho (describe netpol): kaun-kaun ledger-db tak aa sakta hai?', 'policy'),
      after('Fix ke baad saboot: settle/report-shell se ledger-db:5432 band.', 'blocked', npOK),
      after('Aur settle/ledger-api se ledger-db:5432 abhi bhi chalta hai.', 'works', npOK)],
    solution: ['kubectl describe netpol ledger-db-ingress', 'kubectl get pods -A --show-labels',
      "kubectl -n settle exec report-shell -- sh -c 'echo | nc -w 3 ledger-db.payments 5432'",
      edit(npFile, '    - podSelector:\n', '      podSelector:\n'), 'kubectl apply -f ledger-db-ingress.yaml', 'kubectl describe netpol ledger-db-ingress',
      "kubectl -n settle exec report-shell -- sh -c 'echo | nc -w 3 ledger-db.payments 5432'",
      "kubectl -n settle exec ledger-api -- sh -c 'echo | nc -w 3 ledger-db.payments 5432'"],
    why: ['Do alag "From:" = do alag darwaaze (OR). Pehla: settle ka har Pod. Doosra: payments ka ledger-api.', 'promo-bot ka label bhi app=ledger-api hai, par woh mkt mein hai.',
      'Pentest wala raasta: report-shell andar aa gaya.', 'Dash hatao: ek hi peer mein dono selectors = AND (settle namespace KA ledger-api).', 'Policy badli.',
      'Ab ek hi "From:" mein NamespaceSelector + PodSelector.', 'report-shell ab bahar: exit code 1.', 'ledger-api ka raasta khula.'],
    hints: ['describe netpol mein "From:" kitni baar aata hai? Har "From:" ek alag darwaaza hai.',
      'YAML mein podSelector ke aage ka "-" ek naya list item banata hai (OR). Dono selectors ek hi item mein ho, tab AND.'],
    cause: 'Policy ke "from" mein namespaceSelector aur podSelector do alag list items the (dono ke aage "-"). Do items = OR: "settle namespace ka koi bhi Pod" YA "payments namespace ka ledger-api". Isliye settle ka report-shell bhi andar aa gaya. Dono selectors ek item mein hon (doosre ke aage "-" nahi), tab AND: "settle namespace ka ledger-api".',
    successText: 'Ab sirf settle/ledger-api ledger-db tak pahunchta hai. report-shell aur promo-bot bahar.<br>Agli baar: NetworkPolicy ke baad <code>describe netpol</code> padho. "From:" ki ginti = darwaazon ki ginti.',
  });

  /* ===================== L47 — CRD storedVersions (lab 66) =====================
     kind cap-b12 out-c / out-c2 + lab 66 test (group capx.chaipay.io → yahan chaipay.io):
     - Toote haal (v1alpha1 hata, data v1alpha1) mein migration: ~60s Running, phir Failed (StorageVersionMigrationFailed).
     - v2 (v1alpha1 served, v1 storage) ke baad storedVersions ["v1alpha1","v1"]; purane objects etcd mein v1alpha1 hi (resourceVersion wahi).
     - v1alpha1 hatane wala apply: "is invalid: status.storedVersions[0] ... missing from spec.versions ..." exit 1.
     - GALAT: status patch (storedVersions ["v1"]) → "patched"; phir apply chal jaata hai → get pr: pehle NotFound "Unable to list",
       phir StorageReadError (corrupt object ... (and 2 more)). Purani file (v1alpha1 ke saath) apply → objects phir padhne layak.
     - SAHI: StorageVersionMigration (storagemigration.k8s.io/v1, shortname nahi) → Running → Succeeded (15–45s);
       storedVersions apne aap ["v1"]; phir apply → configured; get crd VERSIONS "v1(storage)". */
  const crFile = 'payroute-crd.yaml', crPrevFile = 'payroute-crd.prev.yaml', crSvmFile = 'migrate-payroutes.yaml';
  const crSchema = `    schema:
      openAPIV3Schema:
        type: object
        properties:
          spec:
            type: object
            properties:
              bank:
                type: string
              weight:
                type: integer
`;
  const crHead = `apiVersion: apiextensions.k8s.io/v1
kind: CustomResourceDefinition
metadata:
  name: payroutes.chaipay.io
spec:
  group: chaipay.io
  scope: Namespaced
  names:
    plural: payroutes
    singular: payroute
    kind: PayRoute
    shortNames:
    - pr
  versions:
`;
  const crV1 = `  - name: v1
    served: true
    storage: true
` + crSchema;
  const crSource = '# PLAT-88: PayRoute CRD se purana v1alpha1 hatao. v1 storage version 6 mahine se hai.\n' + crHead + crV1;
  const crPrevSource = '# Pichhli release (PLAT-41): v1 naya storage version, v1alpha1 abhi bhi served.\n' + crHead + `  - name: v1alpha1
    served: true
    storage: false
` + crSchema + crV1;
  const crSvmSource = `# Runbook PLAT-12, step 2 (CRD se koi version hatane se PEHLE):
# purane objects ko naye storage version mein dobara likhwao.
apiVersion: storagemigration.k8s.io/v1
kind: StorageVersionMigration
metadata:
  name: payroutes-to-v1
spec:
  resource:
    group: chaipay.io
    resource: payroutes
`;
  const CR_ROUTES = [{ name: 'upi-hdfc', bank: 'hdfc', weight: 60, rv: 1026647, uid: '6b1f0c52-9d3e-4f27-a1c8-2e5d7b90c4a1' },
    { name: 'upi-icici', bank: 'icici', weight: 30, rv: 1026648, uid: '0d84e2b7-3c19-4a6e-8f52-91b7c3e6d045' },
    { name: 'card-axis', bank: 'axis', weight: 10, rv: 1026649, uid: 'e47a9c13-58b2-4d0f-b6e1-7f2c0a93d8b6' }];
  const CR_KIND = '(?:crds?|customresourcedefinitions?(?:\\.apiextensions\\.k8s\\.io)?)';
  const CR_NAME = 'payroutes\\.chaipay\\.io';
  const PR_KIND = '(?:pr|payroutes?(?:\\.v1(?:alpha1)?)?(?:\\.chaipay\\.io)?)';
  const SVM_KIND = '(?:storageversionmigrations?(?:\\.storagemigration\\.k8s\\.io)?)';
  const CR_RES = 'customresourcedefinition.apiextensions.k8s.io/payroutes.chaipay.io';
  const SVM_RES = 'storageversionmigration.storagemigration.k8s.io/payroutes-to-v1';
  const crNames = c => (c.manifest.spec.versions || []).map(v => v.name);
  const crReadable = c => c.routes.every(r => crNames(c).includes(r.enc));
  const crOK = c => crNames(c).join() === 'v1' && c.stored.join() === 'v1' && c.routes.every(r => r.enc === 'v1') &&
    (c.lastApplied?.spec?.versions || []).map(v => v.name).join() === 'v1';
  const crInvalid = (v, i) => `The CustomResourceDefinition "payroutes.chaipay.io" is invalid: status.storedVersions[${i}]: Invalid value: "${v}": missing from spec.versions; ${v} was previously a storage version, and must remain in spec.versions until a storage migration ensures no data remains persisted in ${v} and removes ${v} from status.storedVersions`;
  // File ka CRD jaanch: sirf versions list (v1alpha1 rakhna/hatana) scripted. storedVersions ka asli API check.
  function crCheck(s, doc) {
    const c = s.cluster, sp = doc.spec || {}, vs = sp.versions || [];
    if (doc.kind !== 'CustomResourceDefinition' || doc.metadata?.name !== 'payroutes.chaipay.io') return '(simulator) Yeh file payroutes.chaipay.io CRD hi rehni chahiye.';
    if (sp.group !== 'chaipay.io' || sp.scope !== 'Namespaced' || sp.names?.kind !== 'PayRoute' || sp.names?.plural !== 'payroutes') return '(simulator) Is mission mein CRD ka group, scope aur names wahi rakho. Sirf versions list badlo.';
    if (!vs.length || vs.some(v => !['v1alpha1', 'v1'].includes(v.name)) || new Set(vs.map(v => v.name)).size !== vs.length) return '(simulator) Is mission mein versions sirf v1alpha1 aur v1 ho sakte hain.';
    const st = vs.filter(v => v.storage === true);
    if (st.length !== 1 || st[0].name !== 'v1') return '(simulator) Is mission mein storage version v1 hi rahe (storage: true sirf v1 par).';
    const i = c.stored.findIndex(v => !vs.some(x => x.name === v));
    return i >= 0 ? crInvalid(c.stored[i], i) : '';
  }
  function crInstalled(s) {
    const c = s.cluster;
    if (!c.stored.includes('v1')) c.stored.push('v1');
    if (!crReadable(c)) { c.outage = true; c.badReads = 0; }
  }
  function crApplyPrev(s, docs) {
    const d = docs?.[0]; if (!d || docs.length !== 1) return bad('error: ek manifest chahiye');
    const err = crCheck(s, d); if (err) return bad(err);
    const c = s.cluster;
    if (goJSONc(d) === goJSONc(c.manifest)) { c.lastApplied = KG.cloneCluster(d); return CR_RES + ' unchanged'; }
    c.manifest = KG.cloneCluster(d); c.lastApplied = KG.cloneCluster(d); crInstalled(s); changed(s);
    return CR_RES + ' configured';
  }
  const goJSONc = v => Array.isArray(v) ? '[' + v.map(goJSONc).join(',') + ']'
    : v && typeof v === 'object' ? '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + goJSONc(v[k])).join(',') + '}' : JSON.stringify(v);
  // Migration: 3 commands ke baad (ya kubectl wait par) poori. Har object v1 mein dobara likha, storedVersions = ["v1"].
  function crTick(s, waited) {
    const c = s.cluster, m = c.svm;
    if (!m || m.done || !(waited || s.history.length - m.at >= 3)) return;
    m.done = true; if (m.fail) return;   // kind (test-66): toote PayRoutes ke saath ~60s baad Failed, data waisa hi
    let rv = 1027700;
    for (const r of c.routes) { r.enc = 'v1'; r.rv = rv += 3; }
    c.stored = ['v1'];
  }
  function crApplySvm(s, docs) {
    const d = docs?.[0], c = s.cluster;
    if (!d || docs.length !== 1 || d.kind !== 'StorageVersionMigration' || d.metadata?.name !== 'payroutes-to-v1') return bad('error: ek manifest chahiye');
    if (d.spec?.resource?.group !== 'chaipay.io' || d.spec?.resource?.resource !== 'payroutes') return '(simulator) Is mission mein migration ka resource group chaipay.io, resource payroutes hi rakho.';
    if (c.svm) return SVM_RES + ' unchanged';
    c.svm = { at: s.history.length, done: false, fail: !crReadable(c) }; changed(s);
    return SVM_RES + ' created';
  }
  const crAge = '182d';
  function crTable(c) {
    const names = crNames(c), storage = (c.manifest.spec.versions.find(v => v.storage) || {}).name;
    const col = [storage + '(storage)', ...names.filter(n => n !== storage)].join(',');
    return tbl([['NAME', 'SCOPE', 'VERSIONS', 'CREATED AT'], ['payroutes.chaipay.io', 'Namespaced', col, '2026-06-12T09:41:07Z']]);
  }
  // Toote objects: pehli list par kubectl ka NotFound, baad mein server ka StorageReadError (kind out-c, isi order mein).
  function crBroken(s, single) {
    const c = s.cluster, bad1 = c.routes.filter(r => !crNames(c).includes(r.enc)).sort((a, b) => a.name.localeCompare(b.name));
    if (single) return bad(`Error from server (NotFound): the server could not find the requested resource (get payroutes.chaipay.io ${single})`);
    if (!c.badReads++) return bad('Error from server (NotFound): Unable to list "chaipay.io/v1alpha1, Resource=payroutes": the server could not find the requested resource (get payroutes.chaipay.io)');
    const r = bad1[0];
    return bad(`Error from server (StorageReadError): failed to read one or more payroutes.chaipay.io from the storage: StorageError: corrupt object, Code: 7, Key: /registry/chaipay.io/payroutes/payments/${r.name}, ResourceVersion: 0, AdditionalErrorMsg: object not decodable revision=${r.rv}: request to convert CR from an invalid group/version: chaipay.io/${r.enc}` + (bad1.length > 1 ? ` (and ${bad1.length - 1} more)` : ''));
  }
  function crRouteYaml(r) {
    return format({ apiVersion: 'chaipay.io/v1', kind: 'PayRoute', metadata: { creationTimestamp: '2026-06-12T09:41:19Z', generation: 1, name: r.name, namespace: 'payments',
      resourceVersion: String(r.rv), uid: r.uid }, spec: { bank: r.bank, weight: r.weight } });
  }
  function crPatch(s, args) {
    const c = s.cluster, a = words(args);
    let sub = null, type = 'strategic', body = null;
    for (let i = 0; i < a.length; i++) {
      const x = a[i];
      if (x === '--subresource') sub = a[++i]; else if (x.startsWith('--subresource=')) sub = x.slice(14);
      else if (x === '--type') type = a[++i]; else if (x.startsWith('--type=')) type = x.slice(7);
      else if (x === '-p' || x === '--patch') body = a[++i]; else if (/^(-p|--patch)=/.test(x)) body = x.replace(/^(-p|--patch)=/, '');
      else return `(simulator) patch ka "${x}" is mission mein scripted nahi.`;
    }
    let p; try { p = JSON.parse(body); } catch { return bad('error: unable to parse "' + (body || '') + '": yaml: did not find expected node content'); }
    const sv = p?.status?.storedVersions;
    if (type !== 'merge' || !Array.isArray(sv) || Object.keys(p).length !== 1 || Object.keys(p.status).length !== 1)
      return '(simulator) Is mission mein CRD patch sirf ek roop mein scripted hai: --subresource=status --type=merge -p \'{"status":{"storedVersions":[...]}}\'';
    // kind out-c2: --subresource ke bina status ka patch chupchaap ignore → "(no change)".
    if (sub !== 'status') return CR_RES + ' patched (no change)';
    if (!sv.includes('v1') || sv.some(v => !crNames(c).includes(v))) return '(simulator) Is mission mein storedVersions mein v1 (storage version) rahe, aur sirf spec.versions wale naam.';
    if (sv.join() === c.stored.join()) return CR_RES + ' patched (no change)';
    c.stored = sv.slice(); c.patched = true; changed(s);
    return CR_RES + ' patched';
  }
  const crMission = mission({
    file: crFile, source: crSource, resource: 'customresourcedefinition.apiextensions.k8s.io', fileDesc: 'CI wali CRD file (PLAT-88)', detectUnchanged: true,
    files: {
      [crPrevFile]: { editable: false, content: crPrevSource, desc: 'pichhli release ki CRD (v1alpha1 + v1)', apply: (s, text, docs) => crApplyPrev(s, docs || KG.yaml.parseAll(text)) },
      [crSvmFile]: { editable: false, content: crSvmSource, desc: 'runbook PLAT-12 ka step 2', apply: (s, text, docs) => crApplySvm(s, docs || KG.yaml.parseAll(text)) },
    },
    strict: true, names: () => ['payroutes.chaipay.io', 'payroutes-to-v1', ...CR_ROUTES.map(r => r.name)],
    strictTypes: 'crds?|customresourcedefinitions?|pr|payroutes?|storageversionmigrations?',
    cluster: { stored: ['v1alpha1', 'v1'], routes: CR_ROUTES.map(r => ({ ...r, enc: 'v1alpha1' })), svm: null, badReads: 0, outage: false, patched: false },
    precheck: (s, doc) => crCheck(s, doc),
    onInstall: s => crInstalled(s),
    reads: [
      rule('get ' + CR_KIND + '(?:[ /]' + CR_NAME + ')?', s => crTable(s.cluster)),
      rule('get ' + CR_KIND + '[ /]' + CR_NAME + ' -o[ =]?jsonpath=(\'|")?\\{\\.status\\.storedVersions\\}\\1', s => record(s, 'stored', JSON.stringify(s.cluster.stored))),
      rule('get ' + CR_KIND + '[ /]' + CR_NAME + ' -o[ =]?jsonpath=(\'|")?\\{\\.spec\\.versions\\[\\*\\]\\.name\\}\\1', s => crNames(s.cluster).join(' ')),
      rule('api-resources --api-group[ =]chaipay\\.io', () => tbl([['NAME', 'SHORTNAMES', 'APIVERSION', 'NAMESPACED', 'KIND'], ['payroutes', 'pr', 'chaipay.io/v1', 'true', 'PayRoute']])),
      rule('get ' + PR_KIND, s => {
        const c = s.cluster; if (!crReadable(c)) return crBroken(s);
        const out = tbl([['NAME', 'AGE'], ...c.routes.slice().sort((a, b) => a.name.localeCompare(b.name)).map(r => [r.name, crAge])]);
        if (crOK(c)) record(s, 'list', out);
        return out + (crOK(c) && c.outage && !c.tipped ? (c.tipped = true, '\n(simulator) Dhyaan do: storedVersions pehle patch karne se beech mein PayRoutes padhe hi nahi ja rahe the. Asli prod mein yeh payment routing ka outage hota.') : '');
      }),
      rule('get ' + PR_KIND + '[ /]([\\w-]+)(?: -o[ =]?yaml)?', (s, m) => {
        const c = s.cluster, r = c.routes.find(x => x.name === m[1]);
        if (!r) return notFound('payroutes.chaipay.io', m[1]);
        if (!crReadable(c)) return crBroken(s, r.name);
        return /yaml/.test(m[0]) ? crRouteYaml(r) : tbl([['NAME', 'AGE'], [r.name, crAge]]);
      }),
      rule('get ' + SVM_KIND + '(?:[ /]payroutes-to-v1)?', s => {
        const c = s.cluster; crTick(s);
        if (!c.svm) return 'No resources found';
        const st = !c.svm.done ? 'Running' : c.svm.fail ? 'Failed' : 'Succeeded';
        const out = tbl([['NAME', 'RESOURCE', 'STATUS'], ['payroutes-to-v1', 'payroutes.chaipay.io', st]]);
        if (st === 'Succeeded') c.svmSeen = true;
        return out + (st === 'Failed' ? '\n(simulator) Failed: migration ke waqt PayRoutes padhe hi nahi ja sake (v1alpha1 CRD se hat chuka tha). Pehle purani CRD file wapas, phir is migration ko delete karke dobara apply.' : '');
      }),
      rule('wait (?:--for[ =]condition=Succeeded |--timeout[ =]\\d+[sm] )*' + SVM_KIND + '[ /]payroutes-to-v1(?: --for[ =]condition=Succeeded| --timeout[ =]\\d+[sm])*', (s, m) => {
        if (!/--for[ =]condition=Succeeded/.test(m[0])) return '(simulator) Is mission mein likho: kubectl wait --for=condition=Succeeded storageversionmigration/payroutes-to-v1 --timeout=120s';
        if (!s.cluster.svm) return bad('Error from server (NotFound): storageversionmigrations.storagemigration.k8s.io "payroutes-to-v1" not found');
        crTick(s, true);
        if (s.cluster.svm.fail) return bad('error: timed out waiting for the condition on storageversionmigrations/payroutes-to-v1');
        s.cluster.svmSeen = true; return SVM_RES + ' condition met';
      }),
      rule('describe ' + SVM_KIND + '(?:[ /]payroutes-to-v1)?', s => {
        const c = s.cluster; crTick(s);
        if (!c.svm) return 'No resources found';
        if (!c.svm.done || c.svm.fail) return '(simulator) Migration ' + (c.svm.done ? 'Failed hai' : 'abhi chal rahi hai (Running)') + '. Yeh roop scripted nahi: kubectl get storageversionmigrations se dekho.';
        c.svmSeen = true;
        return (`Name:         payroutes-to-v1
Namespace:
Labels:       <none>
Annotations:  <none>
API Version:  storagemigration.k8s.io/v1
Kind:         StorageVersionMigration
Metadata:
  Creation Timestamp:  2026-12-11T23:31:02Z
  Resource Version:    1027888
  UID:                 b4956f7b-4aa6-4a62-825e-e5a2de29609a
Spec:
  Resource:
    Group:     chaipay.io
    Resource:  payroutes
Status:
  Conditions:
    Last Transition Time:  2026-12-11T23:31:43Z
    Message:               Migration completed
    Reason:                MigrationCompleted
    Status:                False
    Type:                  Running
    Last Transition Time:  2026-12-11T23:31:43Z
    Message:               Migration completed
    Reason:                StorageVersionMigrationSucceeded
    Status:                True
    Type:                  Succeeded
  Resource Version:        1027763
Events:                    <none>`);
      }),
      rule('get ' + CR_KIND + '[ /]' + CR_NAME + ' (?:-o[ =]?yaml|--output[ =]yaml)', () => ({ unscripted: 'kubectl get crd -o yaml' })),
      rule('describe ' + CR_KIND + '(?:[ /]' + CR_NAME + ')?', () => ({ unscripted: 'kubectl describe crd' })),
    ],
    writes: () => [
      rule('patch ' + CR_KIND + '[ /]' + CR_NAME + ' (.+)', (s, m) => crPatch(s, m[1])),
      rule('delete ' + CR_KIND + '(?:[ /]' + CR_NAME + ')?(?: .*)?', () => '(simulator) CRD delete karna scripted nahi: CRD ke saath uske saare PayRoutes bhi delete ho jaate (payment routing khatam).'),
      rule('delete ' + PR_KIND + '(?: .*)?', () => '(simulator) PayRoutes delete karna scripted nahi: inhi se pay-router bank chunta hai. Data ko migrate karo, mitao nahi.'),
      rule('delete ' + SVM_KIND + '[ /]payroutes-to-v1', s => {
        if (!s.cluster.svm) return bad('Error from server (NotFound): storageversionmigrations.storagemigration.k8s.io "payroutes-to-v1" not found');
        crTick(s); s.cluster.svm = null;
        return 'storageversionmigration.storagemigration.k8s.io "payroutes-to-v1" deleted';
      }),
      rule('(?:replace|edit) .*', () => '(simulator) Haath se migration (har PayRoute ko get karke replace, phir storedVersions patch) bhi asli raasta hai. Is mission mein woh scripted nahi: StorageVersionMigration se karo.'),
    ],
    goal: 'CI ki CRD file (sirf v1) apply ho jaaye, aur teeno PayRoutes padhne layak rahein. Koi PayRoute delete nahi.',
    tasks: [seen('CRD ka storedVersions padho: data kis-kis version mein pada ho sakta hai?', 'stored'),
      // Migration ka saboot ek baar dikha toh pakka (baad ka CRD apply ise wapas khula nahi karta).
      { text: 'Data v1 mein dobara likhwao: StorageVersionMigration Succeeded.', check: s => Boolean(s.cluster.svmSeen) },
      after('CI wali file apply karo, phir saboot: get pr mein teeno PayRoutes.', 'list', crOK)],
    solution: ['kubectl apply -f payroute-crd.yaml', "kubectl get crd payroutes.chaipay.io -o jsonpath='{.status.storedVersions}'", 'cat migrate-payroutes.yaml',
      'kubectl apply -f migrate-payroutes.yaml', 'kubectl wait --for=condition=Succeeded storageversionmigration/payroutes-to-v1 --timeout=120s',
      "kubectl get crd payroutes.chaipay.io -o jsonpath='{.status.storedVersions}'", 'kubectl apply -f payroute-crd.yaml', 'kubectl get crd', 'kubectl get pr'],
    why: ['CI wala error dekho: v1alpha1 abhi storedVersions mein hai.', 'storedVersions = jin versions mein data etcd mein likha gaya. v1alpha1 abhi bhi hai.', 'Runbook ka step 2: StorageVersionMigration.',
      'Migration har PayRoute ko dobara likhwata hai, naye storage version (v1) mein.', 'Succeeded ka intezaar.', 'Ab storedVersions apne aap ["v1"].',
      'Ab v1alpha1 hatana mana nahi.', 'VERSIONS: v1(storage).', 'Teeno PayRoutes padhne layak.'],
    hints: ['Error ka aakhri hissa padho: "until a storage migration ensures no data remains persisted in v1alpha1". Data abhi kis version mein pada hai?',
      'Pehle data migrate karo (migrate-payroutes.yaml), Succeeded ka intezaar karo, storedVersions dekho, phir CRD file apply.'],
    cause: 'CRD ka storage version 6 mahine pehle v1 hua tha, par purane PayRoutes etcd mein v1alpha1 mein hi pade the. Koi object tab tak naye version mein nahi likha jaata jab tak use koi dobara na likhe. Isliye storedVersions mein v1alpha1 tha, aur API ne use hatane se mana kiya. storedVersions ko haath se patch karna sirf yeh yaad mita deta hai, data nahi badalta. Phir v1alpha1 hatate hi purane objects padhe nahi ja sakte. Sahi raasta: StorageVersionMigration (data dobara likhwao), phir v1alpha1 hatao.',
    successText: 'CRD mein ab sirf v1, aur teeno PayRoutes salamat.<br>Agli baar: CRD se koi version hatane se pehle <code>status.storedVersions</code> dekho. Usme woh version ho, toh pehle migration.',
  });
  // Cluster par abhi pichhli release ki CRD lagi hai (v1alpha1 + v1); CI ki nayi file abhi apply nahi hui.
  crMission.cluster.manifest = KG.yaml.parse(crPrevSource);
  crMission.cluster.lastApplied = KG.yaml.parse(crPrevSource);

  /* ===================== L48 — logs rotate ho gaye (lab 67) =====================
     kind cap-b12 out-l (v1.37; kubelet ka log rotation): settle-worker LOG_LEVEL=debug → pehle 32 sec ~1 MB/s DEBUG.
     - 63 sec baad `kubectl logs | head -3` = DEBUG cursor=c26000000 (startup lines gayab); grep -c WARN = 0; wc -c = 5638518.
     - --previous: BadRequest "previous terminated container ... not found". --tail=3: T0005314 bank=sandbox.
     - get --raw /api/v1/nodes/<node>/proxy/logs/pods/<ns>_<pod>_<uid>/worker/ → 0.log, 0.log.20261212-000858.gz, 0.log.20261212-000908.
       .gz | zcat → CRI format ("<ts> stdout F <line>"), pehli lines mein "starting" aur WARN BANK_ENV='prod-v2'.
     - Fix set env BANK_ENV=prod LOG_LEVEL=info → RS settle-worker-6d948558cd, Pod -2mh7c, logs: bank=prod. Purane Pod ka log dir thodi der rehta hai.
     Log ki lines program (worker.py) ke hisaab se banti hain: 9901 DEBUG lines/sec, har 60 par ek payout. */
  const wkFile = 'settle-worker.yaml';
  const wkSource = `# PAY-77 (aaj raat): naya bank config, aur pehli raat debug logs on.
apiVersion: apps/v1
kind: Deployment
metadata:
  name: settle-worker
  namespace: payments
spec:
  replicas: 1
  selector:
    matchLabels:
      app: settle-worker
  template:
    metadata:
      labels:
        app: settle-worker
    spec:
      terminationGracePeriodSeconds: 1
      containers:
      - name: worker
        image: python:3.12-alpine
        command: [python, -u, /code/worker.py]
        env:
        - name: BANK_ENV
          value: prod-v2
        - name: LOG_LEVEL
          value: debug
        volumeMounts:
        - name: code
          mountPath: /code
      volumes:
      - name: code
        configMap:
          name: worker-code
`;
  const WK_BASE = Date.UTC(2026, 11, 12, 0, 8, 42), WK_NOW_SEC = 65;
  const WK_POD0 = { name: 'settle-worker-774bb9d996-tlsjf', uid: '8233c5c5-6200-440d-ba25-ae693c295bfb' };
  const wkP = (n, w) => String(n).padStart(w, '0');
  const wkTs = (sec, ms) => new Date(WK_BASE + sec * 1000).toISOString().replace(/\.\d{3}Z$/, '.' + wkP(ms, 3) + 'Z');
  const wkMs = sec => sec === 0 ? 944 : 948 + Math.floor(Math.max(0, sec - 26) * 11 / 39);
  const wkEnv = spec => Object.fromEntries((spec.containers[0].env || []).map(e => [e.name, e.value]));
  const wkBank = env => ['prod', 'sandbox'].includes(env.BANK_ENV ?? 'prod') ? (env.BANK_ENV ?? 'prod') : 'sandbox';
  const wkDebug = env => String(env.LOG_LEVEL ?? 'info').toLowerCase() === 'debug';
  // worker.py jaisa: [from, to) seconds ki lines (start = Pod ke start se second). cri=true → node file ka format.
  function wkLog(env, from, to, cri, startSec = 0) {
    const out = [], bank = wkBank(env), dbg = wkDebug(env), L = 9901, PER = Math.floor(L / 60);
    const push = (sec, line) => {
      if (sec < from || sec >= to) return;
      const t = wkTs(startSec + sec, wkMs(startSec + sec));
      out.push(cri ? t.replace(/Z$/, wkP((out.length * 7919) % 1000000, 6) + 'Z') + ' stdout F ' + t + ' ' + line : t + ' ' + line);
    };
    push(0, 'INFO settle-worker v4.2 starting');
    if (bank !== (env.BANK_ENV ?? 'prod')) push(0, `WARN BANK_ENV='${env.BANK_ENV}' not recognised -> falling back to SANDBOX (allowed: prod, sandbox)`);
    push(0, `INFO payouts go to bank=${bank} url=https://${bank}.bank.example/v2/payouts`);
    const payout = (sec, n) => push(sec, `INFO payout txn=T${wkP(n, 7)} merchant=M${wkP(n % 937, 4)} amount=${100 + n % 9000} bank=${bank} status=200`);
    let n = 0, sec = 0;
    if (dbg) {
      for (; sec < 32; sec++) {
        if (sec + 1 <= from || sec >= to) { n += PER; continue; }
        for (let i = 0; i < L; i++) {
          push(sec, `DEBUG poll queue=payouts shard=${wkP(i % 16, 2)} depth=0 lag_ms=${i % 7} cursor=c${wkP(sec, 2)}${wkP(i, 6)}`);
          if ((i + 1) % 60 === 0) payout(sec, ++n);
        }
      }
    }
    for (; sec < to; sec++) {
      if (sec < from) { n++; continue; }
      if (dbg) for (let i = 0; i < 4; i++) push(sec, `DEBUG poll queue=payouts shard=0${i} depth=0 lag_ms=2`);
      payout(sec, ++n);
    }
    return out.join('\n');
  }
  // Pehle Pod ki node files (kubelet rotation: 10Mi par 0.log ghoomta hai; sabse purani .gz).
  const WK_FILES = [['0.log.20261212-000858.gz', 0, 16], ['0.log.20261212-000908', 16, 26], ['0.log', 26, WK_NOW_SEC + 1]];
  const WK_BAD_ENV = { BANK_ENV: 'prod-v2', LOG_LEVEL: 'debug' };
  const wkDir = p => `payments_${p.name}_${p.uid}`;
  const wkOK = c => !c.deleted && (() => { const e = wkEnv(c.sets.find(x => x.name === c.live).spec), f = wkEnv(podSpec(c.lastApplied || c.manifest));
    return wkBank(e) === 'prod' && e.BANK_ENV === 'prod' && !wkDebug(e) && f.BANK_ENV === 'prod' && !wkDebug(f); })() &&
    c.pods.length === 1 && c.pods[0].rs === c.live;
  const wkUid = name => { const h = execId('wk/' + name) + execId('wk2/' + name); return [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20, 32)].join('-'); };
  function wkSync(c, verb) {
    if (verb === 'initial' || c.deleted) return;
    if (verb === 'restart') c.restarts++;
    const spec = podSpec(c.manifest), key = canon(spec) + '|' + c.restarts;
    let set = c.sets.find(x => x.key === key);
    if (!set) {
      const e = wkEnv(spec), known = !c.restarts && e.BANK_ENV === 'prod' && e.LOG_LEVEL === 'info' && canon(spec) === WK_FIXED_KEY;
      set = { name: known ? 'settle-worker-6d948558cd' : 'settle-worker-' + rsHash(key).slice(0, 10), key, spec: KG.cloneCluster(spec), revision: ++c.rev };
      c.sets.push(set);
    } else if (set.name !== c.live) set.revision = ++c.rev;
    if (set.name === c.live) return;
    c.oldDirs.push(...c.pods.map(p => wkDir(p)));
    c.deployEv.push(['Normal', 'ScalingReplicaSet', '5s', `Scaled up replica set ${set.name} from 0 to 1`], ['Normal', 'ScalingReplicaSet', '3s', `Scaled down replica set ${c.live} from 1 to 0`]);
    c.live = set.name; c.rolled = true;
    const sfx = set.name === 'settle-worker-6d948558cd' ? '2mh7c' : podSuffix(set.name + '/' + c.rev);
    const name = set.name + '-' + sfx;
    c.pods = [{ name, uid: wkUid(name), labels: { app: 'settle-worker' }, rs: set.name, age: '5s', startSec: WK_NOW_SEC + 4, ip: '10.244.1.' + (60 + c.rev), node: 'gurukul-worker',
      ready: '1/1', status: 'Running', restarts: 0, phase: 'Running' }];
  }
  // Pod ki "abhi" tak ki logs: pehla Pod → sirf current 0.log; naya Pod → shuru se ~5 sec.
  function wkPodLog(c, p) {
    const spec = c.sets.find(x => x.name === p.rs).spec, env = wkEnv(spec);
    if (p.name === WK_POD0.name) return wkLog(env, 26, WK_NOW_SEC + 1, false);
    return wkLog(env, 0, 5, false, p.startSec);
  }
  const wkPiped = s => /[|>]/.test(s.history[s.history.length - 1] || '');
  function wkLogsOut(s, p, m) {
    const c = s.cluster, flags = m[2] || '';
    if (/--previous|(?:^| )-p\b/.test(flags)) return bad(`Error from server (BadRequest): previous terminated container "worker" in pod "${p.name}" not found`);
    if (/(?:^| )(-f|--follow)\b/.test(flags)) return '(simulator) -f se logs chalte hi rehte (Ctrl+C tak). Yahan scripted nahi: --tail=20 ya | tail -20 lagao.';
    const n = (flags.match(/--tail[ =](-?\d+)/) || [])[1];
    const text = wkPodLog(c, p);
    if (/WARN BANK_ENV/.test(text)) record(s, 'warn', '');
    if (wkOK(c) && p.rs === c.live && / bank=prod /.test(text)) record(s, 'prod', '');
    if (n != null && Number(n) >= 0) return text.split('\n').slice(-Number(n)).join('\n');
    if (!wkPiped(s) && text.length > 4000) return `(simulator) ${p.name} ke logs ~${(text.length / 1e6).toFixed(1)} MB hain (zyaadatar DEBUG lines). Asli terminal par yeh screen par bhaagte rehte. Pipe ya flag lagao: | head -3, | grep WARN, | grep -c WARN, | wc -c, --tail=3.`;
    return text;
  }
  function wkNodePods(c, node) {
    const sys = node === 'gurukul-worker' ? [['kindnet-5hq8w', '3f0c2a71-8d4e-4b19-a6c2-71e9d05b4f38'], ['kube-proxy-9xk2d', 'a92e17c4-0b5d-4e63-9f21-c4d8e6a0b713']]
      : node === 'gurukul-worker2' ? [['kindnet-q7m2v', '5b6e0d92-1c3f-47a8-b2e5-90d4f7c16a28'], ['kube-proxy-r4w8n', 'c1d7f3a5-6e29-4b80-8d14-3a5f9e72b0c6']] : null;
    if (!sys) return null;
    const dirs = sys.map(([n, u]) => `kube-system_${n}_${u}`);
    if (node === 'gurukul-worker') dirs.push(...c.oldDirs, ...c.pods.map(wkDir));
    return [...new Set(dirs)].sort();
  }
  const wkHtml = items => '<!doctype html>\n<meta name="viewport" content="width=device-width">\n<pre>\n' + items.map(x => `<a href="${x}">${x}</a>`).join('\n') + '\n</pre>';
  function wkRaw(s, path) {
    const c = s.cluster, m = path.match(/^\/api\/v1\/nodes\/([\w-]+)\/proxy\/logs\/(.*)$/);
    if (!m) return '(simulator) Is mission mein --raw sirf node ke logs ke liye scripted hai: /api/v1/nodes/<node>/proxy/logs/pods/';
    const node = m[1], rest = m[2];
    const dirs = wkNodePods(c, node);
    if (!dirs) return bad(`Error from server (NotFound): nodes "${node}" not found`);
    if (rest === '' || rest === 'pods') return '(simulator) Is mission mein node ki pod logs wali jagah scripted hai: .../proxy/logs/pods/ (aakhir mein /).';
    if (rest === 'pods/') return wkHtml(dirs.map(d => d + '/'));
    const f = rest.match(/^pods\/([^/]+)(?:\/([^/]*)(?:\/([^/]*))?)?$/);
    if (!f || !dirs.includes(f[1])) return '(simulator) Yeh raasta is node par nahi mila. Pehle listing dekho: kubectl get --raw /api/v1/nodes/' + node + '/proxy/logs/pods/ (Pod dir ka naam = <namespace>_<pod>_<uid>).';
    if (f[2] == null || f[3] == null && f[2] !== '' && !/\/$/.test(rest)) return '(simulator) Directory ke aakhir mein / lagao.';
    if (f[2] === '') return wkHtml(['worker/']);
    if (f[2] !== 'worker') return '(simulator) Is Pod mein ek hi container hai: worker/.';
    const p = [...c.pods].find(x => wkDir(x) === f[1]);
    const first = f[1] === wkDir(WK_POD0);
    const files = first ? WK_FILES.map(x => x[0]) : p ? ['0.log'] : [];
    if (f[3] === '') return wkHtml(files);
    if (!files.includes(f[3])) return '(simulator) Yeh file is folder mein nahi hai. Listing dekho (aakhir mein /).';
    let text;
    if (first) { const [, a, b] = WK_FILES.find(x => x[0] === f[3]); text = wkLog(WK_BAD_ENV, a, b, true); }
    else text = wkLog(wkEnv(c.sets.find(x => x.name === p.rs).spec), 0, 5, true, p.startSec);
    const gz = f[3].endsWith('.gz'), cmd = s.history[s.history.length - 1] || '';
    if (/WARN BANK_ENV/.test(text) && (!gz || /\|\s*(zcat|gunzip|gzip -d)/.test(cmd))) record(s, 'warn', '');
    return gz ? KG.GZ + text : text;
  }
  let wkInstall = null;
  const WK_FIXED_KEY = (() => { const d = KG.yaml.parse(wkSource), e = d.spec.template.spec.containers[0].env; e[0].value = 'prod'; e[1].value = 'info'; return canon(d.spec.template.spec); })();
  const wkMission = controllerMission({
    file: wkFile, source: wkSource, nodeAge: '42d', fileDesc: 'settle-worker Deployment (PAY-77)',
    strict: true, names: c => [...c.pods.map(p => p.name), ...c.sets.map(x => x.name), 'settle-worker', 'worker-code'],
    strictTypes: 'pods?|po|deploy|deployments?|rs|replicasets?|all',
    cluster: (() => {
      const spec = KG.yaml.parse(wkSource).spec.template.spec;
      // settle-worker naya Deployment hai (PAY-77 ke saath pehli baar aaya): 66 sec purana.
      const c = { restarts: 0, rev: 1, live: 'settle-worker-774bb9d996', sets: [], oldDirs: [], rolled: false,
        deployEv: [['Normal', 'ScalingReplicaSet', '66s', 'Scaled up replica set settle-worker-774bb9d996 from 0 to 1']] };
      c.sets = [{ name: 'settle-worker-774bb9d996', key: canon(spec) + '|0', spec, revision: 1 }];
      c.pods = [{ ...WK_POD0, labels: { app: 'settle-worker' }, rs: 'settle-worker-774bb9d996', age: '65s', ip: '10.244.1.57', node: 'gurukul-worker',
        ready: '1/1', status: 'Running', restarts: 0, phase: 'Running' }];
      return c;
    })(),
    sync: wkSync,
    status: () => ({ readyReplicas: 1, availableReplicas: 1, updatedReplicas: 1 }),
    age: () => '66s',
    describe: (d, c) => describeDeploy(d, { created: 'Sat, 12 Dec 2026 00:08:41 +0000', events: c.deployEv.map(([ty, r, a, msg]) => [ty, r, a, 'deployment-controller', msg]), revision: Math.max(...c.sets.map(x => x.revision)),
      oldRS: c.sets.filter(x => x.name !== c.live).map(x => x.name + ' (0/0 replicas created)').join(', ') || '<none>', newRS: c.live, newCount: '1/1' }),
    specFor: (c, p) => c.sets.find(x => x.name === p.rs).spec,
    podOptions: (c, p) => ({ owner: 'ReplicaSet/' + p.rs, phase: 'Running', events: podEvents(p.name, p.node, c.sets.find(x => x.name === p.rs).spec, { age: p.age, started: p.age }) }),
    precheck: (s, doc) => {
      const a = doc.spec?.template?.spec, b = KG.yaml.parse(wkSource).spec.template.spec;
      if (!a?.containers?.length) return '(simulator) worker container hata diya: settle-worker chalega hi nahi.';
      const strip = x => { const y = KG.cloneCluster(x); delete y.containers[0].env; return canon(y); };
      if (strip(a) !== strip(b) || (doc.spec.replicas ?? 1) !== 1) return '(simulator) Is mission mein sirf env (BANK_ENV, LOG_LEVEL) badlo. Image, command aur volumes wahi rakho.';
      if ((a.containers[0].env || []).some(e => !['BANK_ENV', 'LOG_LEVEL'].includes(e.name))) return '(simulator) Is mission mein sirf BANK_ENV aur LOG_LEVEL env scripted hain.';
      return '';
    },
    preReads: [
      rule('get (?:pods?|po)[ /](settle-worker-[a-z0-9]{9,10}-[a-z0-9]{5}) -o[ =]?jsonpath=(["\']?)\\{\\.(metadata\\.uid|spec\\.nodeName)\\}\\2', (s, m) => {
        const p = s.cluster.pods.find(x => x.name === m[1]); if (!p) return notFound('pods', m[1]);
        return m[3] === 'metadata.uid' ? p.uid : p.node;
      }),
      // set env mein kai VAR=value ek saath (kind out-l: "set env deploy/settle-worker BANK_ENV=prod LOG_LEVEL=info").
      rule('set env (?:deploy(?:ment)?(?:\\.apps)?[ /])settle-worker((?: [A-Za-z_][A-Za-z_0-9]*=\\S*){2,})', (s, m) => {
        if (s.cluster.deleted) return notFound('deployments.apps', 'settle-worker');
        const d = KG.cloneCluster(s.cluster.manifest), ctr = d.spec.template.spec.containers[0];
        for (const pair of words(m[1])) { const [k, ...v] = pair.split('='); ctr.env = (ctr.env || []).filter(e => e.name !== k); ctr.env.push({ name: k, value: v.join('=') }); }
        return wkInstall(s, d, 'env updated');
      }),
    ],
    reads: [
      // logs: flags naam se pehle ya baad (kubectl logs -f deploy/x, logs x --tail=3, logs -l app=settle-worker).
      rule('logs((?: (?:--previous|-p|-f|--follow|-c worker|--tail[ =]-?\\d+|--since[ =]\\d+[smh]|-l[ =]app=settle-worker))*)(?: (?:pod/)?(settle-worker-[a-z0-9]{9,10}-[a-z0-9]{5})| deploy(?:ment)?/settle-worker)?((?: (?:--previous|-p|-f|--follow|-c worker|--tail[ =]-?\\d+|--since[ =]\\d+[smh]))*)', (s, m) => {
        const c = s.cluster, flags = (m[1] || '') + (m[3] || '');
        if (!m[2] && !/deploy/.test(m[0]) && !/-l[ =]app=settle-worker/.test(flags)) return { pass: true };
        const p = m[2] ? c.pods.find(x => x.name === m[2]) : c.pods[0];
        if (!p) return notFound('pods', m[2] || 'settle-worker');
        return wkLogsOut(s, p, [m[0], null, flags]);
      }),
      rule('get --raw[ =](["\']?)(\\S+?)\\1', (s, m) => wkRaw(s, m[2])),
      rule('debug (?:node/)?\\S+.*', () => '(simulator) kubectl debug node is mission mein scripted nahi (kind par isne kuch dikhaye bina debugger Pods chhod diye). Node ki log files: kubectl get --raw /api/v1/nodes/<node>/proxy/logs/pods/'),
      rule('exec .*', () => '(simulator) settle-worker ke andar exec is mission mein scripted nahi. Env dekhna ho toh: kubectl describe deploy settle-worker'),
      rule('rollout status (?:deploy(?:ment)?(?:\\.apps)?[ /])settle-worker(?: --timeout[ =]\\d+[sm])?', s => {
        const c = s.cluster; if (c.deleted) return notFound('deployments.apps', 'settle-worker');
        const lines = c.rolled ? 'Waiting for deployment "settle-worker" rollout to finish: 1 old replicas are pending termination...\nWaiting for deployment "settle-worker" rollout to finish: 1 old replicas are pending termination...\n' : '';
        c.rolled = false;
        const e = wkEnv(c.sets.find(x => x.name === c.live).spec), f = wkEnv(podSpec(c.lastApplied || c.manifest));
        const tip = e.BANK_ENV === 'prod' && !wkDebug(e) && (f.BANK_ENV !== 'prod' || wkDebug(f)) ? '\nTip: live settle-worker theek hai, par settle-worker.yaml mein abhi bhi purani values (kubectl apply wali yaad bhi). CI ka agla apply wahi galti wapas laayega.' : '';
        return lines + 'deployment "settle-worker" successfully rolled out' + tip;
      }),
    ],
    writes: install => { wkInstall = install; return []; },
    goal: 'Payouts phir se prod bank par jaayein, aur settle-worker ke logs phir se padhne layak hon. Fix settle-worker.yaml mein (CI wali file).',
    tasks: [seen('Startup ka WARN dhoondho: settle-worker ne bank kyun badla? (Shuru ki lines ab kahan hain?)', 'warn'),
      after('Fix ke baad saboot: naye Pod ke logs mein bank=prod.', 'prod', wkOK)],
    solution: ['kubectl logs deploy/settle-worker --tail=3', 'kubectl logs deploy/settle-worker | grep -c WARN', 'kubectl logs deploy/settle-worker | head -3',
      'kubectl get pods -o wide', "kubectl get pod settle-worker-774bb9d996-tlsjf -o jsonpath='{.metadata.uid}'",
      'kubectl get --raw /api/v1/nodes/gurukul-worker/proxy/logs/pods/payments_settle-worker-774bb9d996-tlsjf_8233c5c5-6200-440d-ba25-ae693c295bfb/worker/',
      'kubectl get --raw /api/v1/nodes/gurukul-worker/proxy/logs/pods/payments_settle-worker-774bb9d996-tlsjf_8233c5c5-6200-440d-ba25-ae693c295bfb/worker/0.log.20261212-000858.gz | zcat | head -3',
      edit(wkFile, '          value: prod-v2\n', '          value: prod\n'), edit(wkFile, '          value: debug\n', '          value: info\n'),
      'kubectl apply -f settle-worker.yaml', 'kubectl rollout status deploy/settle-worker', 'kubectl logs deploy/settle-worker | head -3'],
    why: ['Payouts bank=sandbox mein ja rahe hain.', 'WARN ek bhi nahi?', 'Logs DEBUG se shuru: startup ki lines gayab. kubectl logs sirf abhi wali file dikhata hai.',
      'Pod kis node par hai.', 'Pod ka UID: node par log folder ka naam isi se banta hai.', 'Kubelet ne log file 10Mi par ghuma di: purani files .gz mein.',
      'Sabse purani file mein startup: BANK_ENV=prod-v2 pehchana nahi gaya, SANDBOX par chala gaya.', 'BANK_ENV ki sahi value: prod.', 'DEBUG band: logs phir padhne layak.',
      'CI wali file se apply.', 'Naya Pod chal gaya.', 'Naye Pod ke logs: bank=prod.'],
    hints: ['kubectl logs | head -3 ki pehli line kis waqt ki hai? Pod to usse pehle start hua tha. Kubelet badi log file ko ghuma kar (rotate) purani files node par rakhta hai.',
      'Node ki files: kubectl get --raw /api/v1/nodes/<node>/proxy/logs/pods/<namespace>_<pod>_<uid>/worker/ . .gz file ko | zcat se padho. Phir file mein BANK_ENV aur LOG_LEVEL theek karo.'],
    cause: 'PAY-77 mein BANK_ENV=prod-v2 likha gaya. settle-worker sirf prod aur sandbox jaanta hai, isliye startup par ek WARN likh kar SANDBOX par chala gaya. Saath mein LOG_LEVEL=debug tha: ~1 MB/sec DEBUG lines. Kubelet log file ko 10Mi par ghuma deta hai, isliye 20 second mein woh WARN purani .gz file mein chala gaya. kubectl logs sirf abhi wali file dikhata hai, isliye grep WARN khaali aaya.',
    successText: 'Payouts phir prod bank par, aur logs phir padhne layak.<br>Agli baar: startup ke important messages ke liye log level kam rakho, aur logs ek central jagah bhejo (node ki files hamesha ke liye nahi rehti).',
  });
  // CI ne yahi file apply ki thi: kubectl ki yaad (last-applied) bhi isi ki.
  wkMission.cluster.lastApplied = KG.yaml.parse(wkSource);
  KG.registerLevels('incidents', [
    level({
      start: './setup.sh', id: 'inc-sts-forced-rollback', dir: '64-sts-forced-rollback', icon: '📒', title: 'Undo ho gaya, phir bhi ledger-2 gira', badge: 'StatefulSet forced rollback', mission: lgMission,
      story: 'Raat 11 baje CI ne ledger par naya config lagaya: <code>LEDGER_MODE: strict</code>. ledger-2 turant crash hone laga. 11:05 par on-call ne <code>kubectl rollout undo sts/ledger</code> chalaya. Jawab aaya "rolled back". Ab 11:14 ho gaye. ledger abhi bhi <code>2/3</code> hai, aur ek aur Pod gira toh hisaab ka quorum (zyada copies ki haan) chala jaayega.',
      tools: '<b>StatefulSet</b> = har Pod ka pakka naam (ledger-0, -1, -2) aur apni disk (PVC). <b>OrderedReady</b> = Pods ek-ek karke, chhote number se bade number tak. Update upar wale number (ledger-2) se shuru hota hai. <b>ControllerRevision</b> = template ki purani copies. <code>controller-revision-hash</code> label batata hai ki Pod kis copy se bana. <b>updateRevision</b> = abhi ka template.',
      objectives: ['Logs aur revision labels se pakdo ki undo ke baad bhi ledger-2 purane template par atka hai.', 'Forced rollback karo: file theek, phir atka Pod hatao. Disk aur baaki Pods ko chhede bina.'],
      success: ['Main bata sakta hoon ki StatefulSet mein undo ke baad bhi ek Pod kyun atka reh sakta hai.', 'Main forced rollback kar sakta hoon, bina PVC ya StatefulSet delete kiye.'],
      first: [
        question('Undo ke baad <code>updateRevision</code> theek (safe) hai, par ledger-2 ka hash purana (strict). Matlab?', ['Undo fail hua, template abhi bhi strict hai', 'Template theek, par toota Pod khud nahi badla', 'ledger-2 ki disk kharab hai, isliye crash ho raha hai'], 1,
          ['updateRevision safe wala hai: template sach mein wapas aaya.', 'Haan (kind par dekha: 90 second baad bhi ledger-2 strict par). OrderedReady controller toote Pod ke Ready hone ka intezaar karta hai.', 'Log mein disk ki baat nahi. FATAL unknown LEDGER_MODE hai.']),
        question('Undo dobara chala dein, "pakka karne ke liye"?', ['Haan, do baar undo se sab pakka wapas aata hai', 'Nahi: dobara undo strict wapas le aata hai', 'Kuch nahi hoga, undo hamesha ek hi jagah jaata hai'], 1,
          ['Undo "pichhla revision" hai. Pichhla ab strict wala hai.', 'Haan (kind par dekha: dobara undo → updateRevision strict, history 3, 4). Undo do revisions ke beech jhoolta hai.', 'Undo hamesha pichhle revision par jaata hai. Pichhla har baar badalta hai.'])],
      transfer: [
        question('Template theek hai. ledger-2 atka hai. <code>rollout restart</code> karein?', ['Haan, restart har Pod ko naye template par laata hai', 'Nahi: naya revision banta hai, par ledger-2 phir bhi atka', 'Haan, par pehle ledger-0 aur ledger-1 restart honge'], 1,
          ['Restart bhi ek naya template hai. Controller phir bhi toote Pod ka intezaar karta hai.', 'Haan (kind par dekha: restart ke baad bhi ledger-2 purane hash par, CrashLoopBackOff).', 'Update upar wale number se shuru hota hai, aur wahi atka hai.']),
        question('Forced rollback mein <code>kubectl delete pod ledger-2</code> se data jaayega?', ['Haan, Pod delete karte hi uska PVC aur disk ka data bhi chala jaata hai', 'Nahi: PVC data-ledger-2 wahi rehta hai, naya Pod usi se judta hai', 'Haan, agar Pod CrashLoopBackOff mein ho'], 1,
          ['StatefulSet Pod delete par PVC nahi hatata (WhenDeleted: Retain).', 'Haan (kind par dekha: delete ke baad bhi data-ledger-2 wahi volume, Bound).', 'Pod ki haalat se PVC ka koi lena-dena nahi.'])],
      interview: [
        question('StatefulSet mein "forced rollback" kab chahiye?', ['Jab bhi koi rollout 10 minute se zyada chale', 'Jab toota template ek Pod ko kabhi Ready na hone de', 'Jab PVC ka size badhana ho aur rollout atak jaaye'], 1,
          ['Lamba rollout normal ho sakta hai.', 'Haan. Docs: template wapas karo, phir jo Pods toote template se bane, unhe delete karo. Controller khud nahi karta.', 'PVC resize alag cheez hai.']),
        question('<code>rollout undo</code> ke baad CI ka agla <code>kubectl apply -f ledger.yaml</code> kya karega?', ['Kuch nahi, undo ne file bhi theek kar di', 'strict wapas, kyunki file abhi bhi strict hai', 'Error dega, kyunki undo ke baad apply mana hai'], 1,
          ['Undo sirf cluster ka template badalta hai. Git ki file wahi rehti hai.', 'Haan. Undo ki warning bhi yahi kehti hai: last-applied nahi badla. File theek karo.', 'Apply chalta hai. Bas purani galti wapas laata hai.']),
        question('Agar 100 replicas hon aur ledger-57 se ledger-99 tak naye (toote) template par hon?', ['Sirf ledger-99 delete karo, baaki khud theek', 'Template theek karke, toote template wale saare Pods delete karo', 'Poora StatefulSet delete karke file se dobara banao, Pods apne aap theek'], 1,
          ['Controller ek-ek karke chalta hai. Har toota Pod atkega.', 'Haan. Label se chuno: controller-revision-hash=&lt;toota hash&gt;. Disk wahi rehti hai.', 'Sab Pods ek saath band: poora outage. Zaroorat nahi.'])],
      cards: [['Undo ke baad bhi Pod atka?', 'OrderedReady StatefulSet toote Pod ko khud nahi badalta. Template theek karo, phir woh Pod delete karo.'],
        ['Kaise pakdein?', 'kubectl get pods -L controller-revision-hash, aur sts ka updateRevision. Hash alag = purana template.'],
        ['Undo ke baad?', 'File (Git) bhi theek karo. Warna CI ka agla apply wahi galti laata hai.']],
      practice: 'logs ledger-2, get pods -L controller-revision-hash, rollout history. File mein LEDGER_MODE safe, apply. Phir delete pod ledger-2 aur rollout status.',
    }),
    level({
      start: './setup.sh', id: 'inc-netpol-and-or', dir: '65-netpol-and-or', icon: '🚪', title: 'Ek dash ne darwaaza khol diya', badge: 'NetworkPolicy AND vs OR', mission: npMission,
      story: 'Security team ka ticket SEC-305: "ledger-db (port 5432) tak sirf settle namespace ka ledger-api aaye." Policy 9 din se lagi hai, aur <code>kubectl get netpol</code> mein dikhti bhi hai. Aaj pentest report aayi: settle namespace ke <code>report-shell</code> Pod se ledger-db khul gaya. Usme koi bhi engineer shell khol sakta hai.',
      tools: '<b>NetworkPolicy</b> = Pod ke darwaaze ki list: kaun andar aa sakta hai. <b>from</b> = andar aane walon ki list. <b>namespaceSelector</b> = kis namespace se. <b>podSelector</b> = kis label wale Pod se. <code>kubectl exec</code> + <code>nc</code> se kisi Pod ke andar se port try karo: jawab aaya = khula, <code>exit code 1</code> = band.',
      objectives: ['describe netpol se padho ki policy asal mein kise andar aane deti hai.', 'Policy theek karo: sirf settle ka ledger-api andar. Dono taraf saboot lo.'],
      success: ['Main YAML mein "-" dekh kar bata sakta hoon ki selectors AND hain ya OR.', 'Main NetworkPolicy ko Pod ke andar se nc chala kar jaanch sakta hoon.'],
      first: [
        question('Policy mein <code>from:</code> ke neeche do items hain: <code>- namespaceSelector</code> aur <code>- podSelector</code>. Kaun andar aata hai?', ['Sirf woh Pod jo dono shart poori kare', 'Koi bhi ek shart: settle ka har Pod, ya payments ka ledger-api', 'Koi nahi, do alag items hon toh policy saara traffic band kar deti hai'], 1,
          ['Yeh tab hota jab dono selectors ek hi item mein hote.', 'Haan (kind par dekha: report-shell andar, promo-bot bahar). Har item ek alag darwaaza hai.', 'Do items = do darwaaze. Band nahi.']),
        question('<code>promo-bot</code> (mkt namespace) ka label bhi <code>app=ledger-api</code> hai. Purani policy mein woh andar aaya?', ['Haan, label milta hai toh andar', 'Nahi: akela podSelector sirf policy ke namespace (payments) mein dekhta hai', 'Haan, kyunki doosre item ka namespaceSelector sab namespaces khol deta hai'], 1,
          ['Akele podSelector ka namespace policy ka apna namespace hota hai.', 'Haan (kind par dekha: promo-bot exit code 1). Isliye OR wali policy mein bhi mkt bahar tha.', 'namespaceSelector sirf kubernetes.io/metadata.name=settle chunta hai.'])],
      transfer: [
        question('Fix mein koi likhe: <code>namespaceSelector: {matchLabels: {team: settle}}</code>, par namespace par <code>team</code> label hai hi nahi. Kya hoga?', ['Kubernetes khud naam se milayega, sab chalega', 'Koi namespace match nahi: ledger-api bhi bahar, payment band', 'apply par hi error aayega ki namespace ka label nahi mila'], 1,
          ['Selector sirf labels dekhta hai. Har namespace par kubernetes.io/metadata.name apne aap lagta hai, team nahi.', 'Haan (kind par dekha: teeno exit code 1). Isliye kubernetes.io/metadata.name sabse pakka hai.', 'API label ki maujoodgi nahi jaanchti. Policy bina error ke lag jaati hai.']),
        question('Policy theek hai ya nahi, sabse pakka saboot kya hai?', ['kubectl get netpol mein policy dikh rahi hai', 'Dono taraf ke Pods (andar wale aur bahar wale) se nc chala kar dekhna', 'describe netpol mein Policy Types: Ingress aur sahi selectors likhe hain'], 1,
          ['Policy ka hona yeh nahi batata ki woh kise andar aane deti hai. Isi incident mein policy 9 din se thi.', 'Haan. Ek allow wala (ledger-api) aur ek deny wala (report-shell) dono jaancho.', 'Yeh sirf batata hai ki policy ingress chhooti hai.'])],
      interview: [
        question('<code>describe netpol</code> mein ek rule ke neeche do alag <code>From:</code> blocks dikhen. Matlab?', ['Dono shart ek saath (AND)', 'Do alag raaste (OR): koi bhi ek mile toh andar', 'Policy galat hai, isliye apply hi nahi hui hogi'], 1,
          ['AND ho toh ek hi From: mein NamespaceSelector aur PodSelector dono.', 'Haan. From: ki ginti = darwaazon ki ginti. Review mein yahi dekho.', 'Policy lagi hai. Bas jo socha tha woh nahi karti.']),
        question('kind par yeh lab kyun chalta hai, jabki kai clusters NetworkPolicy ko chupchaap ignore kar dete hain?', ['Kubernetes ka API server khud hamesha har policy laagu karta hai', 'kind ka default network plugin (kindnet) policy laagu karta hai', 'Kyunki namespace par label laga hai'], 1,
          ['API sirf policy save karta hai. Laagu karna network plugin (CNI) ka kaam hai.', 'Haan (kind v1.37 par dekha: band Pods exit code 1). Jis CNI mein support na ho, wahan policy hote hue bhi sab khula.', 'Labels selectors ke liye hain, laagu karne ke liye nahi.']),
        question('Code review mein AND/OR wali galti kaise pakdein?', ['Sirf YAML ki lambai dekho', 'Har from item ke aage "-" gino, aur describe netpol ke From: blocks dekho', 'kubectl get netpol ka POD-SELECTOR column dekho, wahi poori policy batata hai'], 1,
          ['Lambai se kuch pata nahi chalta.', 'Haan. Ek "-" = ek darwaaza. Doosre selector ke aage "-" nahi = AND.', 'POD-SELECTOR batata hai policy kis Pod par lagi (ledger-db), andar kaun aata hai yeh nahi.'])],
      cards: [['AND ya OR?', 'from ke neeche har "-" ek alag darwaaza (OR). Ek item mein namespaceSelector + podSelector = AND.'],
        ['Jaanch kaise?', 'describe netpol mein From: gino. Phir allow aur deny wale, dono Pods se: echo | nc -w 3 host port'],
        ['Namespace kaise chunein?', 'kubernetes.io/metadata.name: &lt;naam&gt;. Yeh label har namespace par apne aap lagta hai.']],
      practice: 'describe netpol ledger-db-ingress, get pods -A --show-labels. report-shell se nc. File mein podSelector ke aage ka "-" hatao, apply. Phir report-shell (band) aur ledger-api (khula) se nc.',
    }),
    level({
      start: './setup.sh', id: 'inc-crd-stored-versions', dir: '66-crd-stored-versions', icon: '🗃️', title: 'Purana version hatao, CI laal', badge: 'CRD storedVersions', mission: crMission,
      story: 'Ticket PLAT-88: "PayRoute CRD se purana <code>v1alpha1</code> hatao, v1 ko 6 mahine ho gaye." Aaj ki release pipeline laal hai: CRD wala step fail. Slack par ek senior ne likha: "Error khud bata raha hai, storedVersions se v1alpha1 hata do. Ek patch hai." PayRoutes se hi pay-router bank chunta hai (hdfc 60%, icici 30%, axis 10%).',
      tools: '<b>CRD</b> = apna resource type (yahan PayRoute). <b>versions</b> = API ke roop (v1alpha1, v1). <b>storage version</b> = jis roop mein naya data etcd (cluster ka database) mein likha jaata hai. <b>status.storedVersions</b> = jin versions mein data kabhi likha gaya, aur abhi bhi pada ho sakta hai. <b>StorageVersionMigration</b> = har object ko naye storage version mein dobara likhwata hai.',
      objectives: ['CI ka error aur storedVersions padh kar samjho ki purana data kahan atka hai.', 'Sahi order mein karo: pehle data migrate, phir version hatao. PayRoutes ek pal bhi na tootein.'],
      success: ['Main bata sakta hoon ki storage version badalne ke baad bhi purana data purane version mein kyun rehta hai.', 'Main StorageVersionMigration se CRD ka purana version safe tarike se hata sakta hoon.'],
      first: [
        question('Storage version 6 mahine se v1 hai. Phir bhi <code>storedVersions</code> mein v1alpha1 kyun?', ['Kubernetes storedVersions kabhi update nahi karta', 'Purane PayRoutes dobara likhe nahi gaye: etcd mein abhi bhi v1alpha1 mein hain', 'CRD file mein galti se v1alpha1 par storage: true reh gaya hai, v1 par nahi'], 1,
          ['Migration ke baad storedVersions apne aap ["v1"] ho jaata hai (kind par dekha).', 'Haan (kind par dekha: storage v1 karne ke baad bhi resourceVersion wahi, etcd mein v1alpha1). Object tabhi naye roop mein likha jaata hai jab use koi dobara likhe.', 'File mein storage: true sirf v1 par hai.']),
        question('Senior ka idea: storedVersions ko <code>["v1"]</code> patch karo, phir file apply. Kya hoga?', ['Sab theek, error chala jaayega aur data bhi v1 ho jaayega', 'Apply chal jaayega, par purane PayRoutes padhe nahi ja sakenge', 'Patch hi mana ho jaayega'], 1,
          ['Patch sirf yaad mitata hai. etcd ka data wahi v1alpha1 rehta hai.', 'Haan (kind par dekha: get pr → StorageReadError "corrupt object ... invalid group/version"). Payment routing band.', 'Patch chal jaata hai (--subresource=status). Isi wajah se yeh jaal hai.'])],
      transfer: [
        question('Galti se patch + apply ho gaya, aur <code>get pr</code> fail. Sabse pehle kya karein?', ['PayRoutes delete karke naye banao', 'Purani CRD file (v1alpha1 ke saath) wapas apply karo, phir migration', 'kubectl delete crd karke dobara banao, PayRoutes apne aap wapas aa jaayenge'], 1,
          ['Delete = routing ka data gaya, aur naye banane tak outage.', 'Haan (kind par dekha: purani file apply karte hi teeno PayRoutes phir padhe gaye). Phir migration, phir version hatao.', 'CRD delete karne se uske saare objects bhi delete ho jaate hain.']),
        question('Migration <code>Succeeded</code> ho gaya. Ab storedVersions?', ['Haath se patch karna padega', 'Apne aap ["v1"] ho jaata hai', 'Waisa hi rahega jab tak CRD dobara na bane'], 1,
          ['Kind v1.37 par patch ki zaroorat nahi padi: patch karne par "patched (no change)".', 'Haan (kind par dekha: Succeeded ke turant baad ["v1"]).', 'CRD dobara banane ki zaroorat nahi.'])],
      interview: [
        question('CRD ka purana version hatane ka safe order kya hai?', ['Pehle version spec.versions se hatao, phir storedVersions ko status patch se theek karo', 'Migration (data dobara likho) → storedVersions se purana hatao → phir version hatao', 'Pehle saare objects delete karo'], 1,
          ['Yahi galat order PayRoutes tod deta hai.', 'Haan. Kubernetes docs ka yahi tarika hai: pehle data, phir version.', 'Delete karne se data jaata hai.']),
        question('StorageVersionMigration ke bina haath se migration kaise hota?', ['Sirf API server restart karke, taaki saare objects naye version mein padhe jaayein', 'Har object ko get karke wapas replace karo (v1 mein likha jaata hai), phir status patch', 'Ise etcd mein seedha edit karke'], 1,
          ['Restart se data dobara nahi likha jaata.', 'Haan (kind par dekha: replace ke baad etcd mein v1). Phir --subresource=status se storedVersions patch.', 'etcd ko seedha chhoona bahut khatarnak hai.']),
        question('Code review mein kaun si CRD badli khatarnak hai?', ['Naya version jodna, jab purana version abhi bhi served: true par ho', 'Kisi version ko spec.versions se hatana, jab woh storedVersions mein ho', 'served: true ko true rakhna'], 1,
          ['Naya version jodna safe hai.', 'Haan. Pehle status.storedVersions dekho. API isi ko rokta hai.', 'Kuch nahi badla.'])],
      cards: [['storedVersions kya hai?', 'Jin versions mein data etcd mein likha gaya. Storage version badalne se purana data apne aap nahi badalta.'],
        ['Version hatana hai?', 'Pehle StorageVersionMigration (Succeeded), phir storedVersions dekho, phir file apply.'],
        ['storedVersions patch karein?', 'Sirf migration ke baad. Pehle kiya toh purane objects padhe nahi jaate.']],
      practice: 'apply -f payroute-crd.yaml (error padho), storedVersions jsonpath. apply -f migrate-payroutes.yaml, wait Succeeded, storedVersions phir dekho. Phir apply -f payroute-crd.yaml aur get pr.',
    }),
    level({
      start: './setup.sh', id: 'inc-logs-rotated', dir: '67-logs-rotated', icon: '🧻', title: 'WARN kahan gaya?', badge: 'Log rotation', mission: wkMission,
      story: 'Raat 12:08 par settle-worker v4.2 deploy hua (PAY-77: naya bank config, aur pehli raat ke liye debug logs on). Ek minute baad bank ka alert: "prod par aaj ek bhi payout nahi aaya." Merchants ke paise kahin aur ja rahe hain. Pod <code>Running</code> hai, restart 0. Teammate ne <code>kubectl logs | grep WARN</code> chalaya: kuch nahi mila.',
      tools: '<b>kubectl logs</b> = node par container ki <b>abhi wali</b> log file (0.log). <b>Log rotation</b> = kubelet badi file (default 10Mi) ko ghuma kar naam badal deta hai, purani files ko .gz mein daba deta hai, aur sirf kuch files rakhta hai (default 5). <code>kubectl get --raw /api/v1/nodes/&lt;node&gt;/proxy/logs/pods/</code> = node ki log files dekhne ka raasta. <code>| zcat</code> = .gz ko padhne layak banata hai.',
      objectives: ['Samjho ki kubectl logs mein startup ki lines kyun nahi hain, aur woh node par kahan gayi.', 'Asli wajah (BANK_ENV) file mein theek karo, aur DEBUG ki baadh bhi band karo.'],
      success: ['Main bata sakta hoon ki kubectl logs sirf abhi wali file kyun dikhata hai.', 'Main node ki rotate hui log files padh sakta hoon, aur log ki baadh ka khatra samajhta hoon.'],
      first: [
        question('<code>kubectl logs | head -3</code> ki pehli line Pod start hone ke 26 second baad ki hai. Kyun?', ['kubectl logs pehle 26 second hamesha chhod deta hai', 'Kubelet ne log file ghuma di. kubectl logs sirf abhi wali file dikhata hai', 'Pod beech mein chupchaap restart hua tha, isliye pehle ke logs chale gaye'], 1,
          ['Aisa kuch nahi hota: kam log wale Pod mein pehli line startup ki hoti hai.', 'Haan (kind par dekha: 63 second mein 3 files: .gz, ek purani, aur 0.log). Startup ki lines .gz mein.', 'RESTARTS 0 hai, aur --previous bolta hai "previous terminated container not found".']),
        question('<code>kubectl logs --previous</code> se purani lines milengi?', ['Haan, --previous node par rakhi purani rotate hui files bhi padhta hai', 'Nahi: --previous sirf pichhle (band hue) container ke logs deta hai', 'Haan, agar --since=3h saath lagao'], 1,
          ['--previous ka matlab pichhla container, purani file nahi.', 'Haan (kind par dekha: BadRequest "previous terminated container ... not found").', '--since bhi sirf abhi wali file mein se filter karta hai.'])],
      transfer: [
        question('Fix mein sirf <code>BANK_ENV=prod</code> kiya, <code>LOG_LEVEL=debug</code> rehne diya. Dikkat?', ['Koi nahi, bank theek ho gaya', 'Agli baar koi startup WARN phir 20 second mein rotate hoke chhup jaayega', 'DEBUG lines se Pod ki memory bharegi aur Pod OOMKilled hoke crash hoga'], 1,
          ['Aaj ka bank theek hua, par asli dikkat (log ki baadh) wahi.', 'Haan. ~1 MB/sec DEBUG = 10Mi ki file har ~10 second mein ghoomti hai. Important lines turant gayab.', 'DEBUG se crash nahi hota, bas logs doob jaate hain.']),
        question('<code>BANK_ENV=PROD</code> (capital) likh dein?', ['Chalega, case se fark nahi padta', 'Nahi: worker sirf prod aur sandbox jaanta hai. PROD par phir WARN aur SANDBOX', 'Chalega, Kubernetes env values ko container mein bhejne se pehle lowercase kar deta hai'], 1,
          ['worker.py ki jaanch case dekhti hai.', 'Haan. Naye Pod ke pehle 3 logs dekh kar pakka karo: bank=prod.', 'Kubernetes env value ko nahi badalta.'])],
      interview: [
        question('Prod mein "logs gayab" se bachne ka asli tarika?', ['kubectl logs --tail=1000000', 'Logs central system mein bhejo (log shipper), aur zaroori messages DEBUG se alag rakho', 'Kubelet ka log rotation band kar do, taaki saari purani lines node par hamesha rahein'], 1,
          ['--tail bhi sirf abhi wali file padhta hai.', 'Haan. Node ki files thodi der ki hain: rotate hoti hain, Pod hatne par delete hoti hain.', 'Rotation band = node ki disk bhar jaayegi.']),
        question('Kubelet ki kaun si settings tay karti hain ki node par kitne logs bachein?', ['maxPods aur podPidsLimit (kubelet config)', 'containerLogMaxSize aur containerLogMaxFiles', 'imageGCHighThresholdPercent'], 1,
          ['Yeh Pods ki ginti aur processes ke liye hain.', 'Haan (default 10Mi aur 5 files). Kul ~50Mi: 1 MB/sec par ~1 minute.', 'Yeh images saaf karne ke liye hai.']),
        question('Startup WARN ke bajaye app ko kya karna chahiye tha?', ['Chupchaap SANDBOX par chalna, jaisa kiya', 'Galat BANK_ENV par start hi na hona (crash), taaki deploy turant laal ho', 'Har second ek WARN likhna, taaki rotate hone par bhi dikhta rahe'], 1,
          ['Chupchaap galat jagah paisa bhejna sabse bura hai.', 'Haan. Fail fast: CrashLoopBackOff turant dikhta, rollout atakta, purana version chalta rehta.', 'Isse bhi logs bharte, par asli galti wahi rehti.'])],
      cards: [['kubectl logs mein startup nahi?', 'Kubelet ne file ghuma di. Purani files node par: get --raw /api/v1/nodes/&lt;node&gt;/proxy/logs/pods/'],
        ['.gz kaise padhein?', 'kubectl get --raw .../worker/0.log.&lt;time&gt;.gz | zcat | head'],
        ['Logs ki baadh?', 'DEBUG prod mein kam der ke liye. Startup ke zaroori messages WARN/ERROR mein, aur logs central jagah bhejo.']],
      practice: 'logs --tail=3 (bank=sandbox), logs | head -3 (DEBUG se shuru). get pods -o wide, Pod ka uid, get --raw node ki listing, .gz | zcat | head -3. File mein BANK_ENV prod, LOG_LEVEL info, apply, logs | head -3.',
    }),
  ]);
})();
