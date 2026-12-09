/* 🚨 Prod Incidents — levels 33–36, real labs 52–55.
   Kind v1.37. Original transcripts: jobs/incidents/out/cap-b9 (out-p*, out-c, out-e, out-n), notes in out/kind-outputs-b9.md. */
(function () {
  const { level, question, edit, rule, record, seen, after, changed, words, bad, notFound, podSpec, podSuffix, rsHash, remote,
    describeDeploy, describePod, controllerMission, mission, resourceView, eventView, rolloutView, tabwrite, tailOf,
    podEvents, getEvents, eventsRule, describeTable, patchRule, execId, storedManifest, http } = KG.incidentKit;
  const tbl = rows => KG.oncall.tbl(rows);
  const dep = '(?:deploy|deployments?(?:\\.apps)?)';
  // Keys sort karke: YAML mein field kahin bhi likho, template wahi toh ReplicaSet ka naam wahi.
  const canon = v => Array.isArray(v) ? '[' + v.map(canon).join(',') + ']' : v && typeof v === 'object'
    ? '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}' : JSON.stringify(v);
  // rollout status safal + mission ki shart poori → 'done' ka saboot.
  const doneWhen = (r, ok) => ({ re: r.re, out: (s, m) => { const o = r.out(s, m);
    if (typeof o === 'string' && /successfully rolled out/.test(o) && ok(s.cluster)) record(s, 'done'); return o; } });
  /* kubectl describe rs (kind v1.37, out-w3): template labels + pod-template-hash; Conditions sirf jab ReplicaFailure ho.
     o = { ns, current, desired, ready, revision, max, failing, events } */
  function describeRS(name, doc, o) {
    const hash = name.split('-').pop(), raw = { ...doc.spec.template.metadata.labels, 'pod-template-hash': hash };
    const labels = Object.fromEntries(Object.keys(raw).sort().map(k => [k, raw[k]]));
    const d = KG.cloneCluster(doc); d.spec.template.metadata.labels = labels;
    const template = describeDeploy(d).split('Pod Template:\n')[1].split('\nConditions:')[0];
    const pad = (k, v) => (k + ':').padEnd(16) + v, more = v => ' '.repeat(16) + v, lab = Object.entries(labels).map(([k, v]) => k + '=' + v);
    const L = [pad('Name', name), pad('Namespace', o.ns || 'payments'),
      pad('Selector', Object.entries(doc.spec.selector.matchLabels).map(([k, v]) => k + '=' + v).join(',') + ',pod-template-hash=' + hash),
      pad('Labels', lab[0]), ...lab.slice(1).map(more),
      pad('Annotations', 'deployment.kubernetes.io/desired-replicas: ' + (doc.spec.replicas ?? 1)),
      more('deployment.kubernetes.io/max-replicas: ' + o.max), more('deployment.kubernetes.io/revision: ' + o.revision),
      pad('Controlled By', 'Deployment/' + doc.metadata.name), pad('Replicas', `${o.current} current / ${o.desired} desired`),
      pad('Pods Status', `${o.ready} Running / ${o.current - o.ready} Waiting / 0 Succeeded / 0 Failed`), 'Pod Template:', template];
    if (o.failing) L.push('Conditions:', '  Type             Status  Reason', '  ----             ------  ------', '  ReplicaFailure   True    FailedCreate');
    L.push(o.events?.length ? 'Events:\n' + describeTable([['Type', 'Reason', 'Age', 'From', 'Message'], ['----', '------', '----', '----', '-------'], ...o.events]) : pad('Events', '<none>'));
    return L.join('\n');
  }

  // kubectl apply wali copy (last-applied-configuration): keys A→Z, metadata.annotations {} ke saath (kind out-x / out-y).
  const sortKeys = v => Array.isArray(v) ? v.map(sortKeys) : v && typeof v === 'object' ? Object.keys(v).sort().reduce((o, k) => (o[k] = sortKeys(v[k]), o), {}) : v;
  function withApplied(yamlText, applied) {
    const d = KG.cloneCluster(applied); d.metadata = { ...d.metadata, annotations: { ...(d.metadata.annotations || {}) } };
    return yamlText.replace(/^metadata:\n/m, 'metadata:\n  annotations:\n    kubectl.kubernetes.io/last-applied-configuration: |\n      ' + JSON.stringify(sortKeys(d)) + '\n');
  }

  // ───────────────────────── 33. inc-psa-drain ─────────────────────────
  const psFile = 'pay-api.yaml';
  const PS_PY = `import http.server, os
print("pay-api v4 port 8080, uid", os.getuid(), flush=True)
class H(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200); self.end_headers(); self.wfile.write(b"pay-api ok\\n")
    def log_message(self, *a): pass
http.server.HTTPServer(("", 8080), H).serve_forever()`;
  const psSource = `apiVersion: apps/v1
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
      - name: api
        image: python:3.12-alpine
        command: ["python", "-c"]
        args:
        - |
${PS_PY.split('\n').map(l => '          ' + l).join('\n')}
        ports:
        - name: http
          containerPort: 8080
        readinessProbe:
          tcpSocket:
            port: 8080
          periodSeconds: 2
`;
  // kind out-p / out-p2 / out-p3 (cap52*): RS naam, Pod naam, PSA ke asli messages.
  const PS_V4 = 'pay-api-598bbc96d4', PS_FIX = 'pay-api-54bb5c6f84', PS_NOUID = 'pay-api-85d75fb65f';
  const PS_DOC = KG.yaml.parse(psSource), PS_V4_SPEC = PS_DOC.spec.template.spec;
  const PS_SOL_SPEC = (() => { const sp = KG.cloneCluster(PS_V4_SPEC);
    sp.securityContext = { runAsNonRoot: true, runAsUser: 10001, seccompProfile: { type: 'RuntimeDefault' } };
    sp.containers[0].securityContext = { allowPrivilegeEscalation: false, capabilities: { drop: ['ALL'] } }; return sp; })();
  const PS_NOUID_SPEC = (() => { const sp = KG.cloneCluster(PS_SOL_SPEC); delete sp.securityContext.runAsUser; return sp; })();
  const PS_NS0 = { 'kubernetes.io/metadata.name': 'payments', 'pod-security.kubernetes.io/enforce': 'restricted', 'pod-security.kubernetes.io/warn': 'restricted' };
  const PS_LEVELS = ['privileged', 'baseline', 'restricted'];

  /* Pod Security "restricted" ke checks, check-ID ke A→Z order mein (kind out-p: allowPrivilegeEscalation, capabilities,
     runAsNonRoot, seccompProfile). [[chhota naam, poori baat]] lautata hai. baseline/privileged: yahan kuch nahi rokta. */
  function psViolations(spec, level) {
    if (level !== 'restricted') return (spec.containers || []).some(c => c.securityContext?.privileged === true)
      && level === 'baseline' ? [['privileged', `container "${spec.containers.find(c => c.securityContext?.privileged).name}" must not set securityContext.privileged=true`]] : [];
    const ps = spec.securityContext || {}, c = spec.containers[0], sc = c.securityContext || {}, q = `container "${c.name}"`, out = [];
    if (sc.allowPrivilegeEscalation !== false) out.push(['allowPrivilegeEscalation != false', `${q} must set securityContext.allowPrivilegeEscalation=false`]);
    const drop = Array.isArray(sc.capabilities?.drop) ? sc.capabilities.drop : [], add = (Array.isArray(sc.capabilities?.add) ? sc.capabilities.add : []).filter(x => x !== 'NET_BIND_SERVICE');
    const cap = [...(drop.includes('ALL') ? [] : [`${q} must set securityContext.capabilities.drop=["ALL"]`]),
      ...(add.length ? [`${q} must not include ${add.map(x => '"' + x + '"').join(', ')} in securityContext.capabilities.add`] : [])];
    if (cap.length) out.push(['unrestricted capabilities', cap.join('; ')]);
    if (sc.privileged === true) out.push(['privileged', `${q} must not set securityContext.privileged=true`]);
    const nonRoot = [...(ps.runAsNonRoot === false ? ['pod must not set securityContext.runAsNonRoot=false'] : []),
      ...(sc.runAsNonRoot === false ? [`${q} must not set securityContext.runAsNonRoot=false`] : [])];
    if (!nonRoot.length && ps.runAsNonRoot !== true && sc.runAsNonRoot !== true) nonRoot.push(`pod or ${q} must set securityContext.runAsNonRoot=true`);
    if (nonRoot.length) out.push(['runAsNonRoot != true', nonRoot.join('; ')]);
    const uid0 = [...(ps.runAsUser === 0 ? ['pod must not set runAsUser=0'] : []), ...(sc.runAsUser === 0 ? [`${q} must not set runAsUser=0`] : [])];
    if (uid0.length) out.push(['runAsUser=0', uid0.join('; ')]);
    const okType = t => t === 'RuntimeDefault' || t === 'Localhost', pt = ps.seccompProfile?.type, ct = sc.seccompProfile?.type;
    const sec = [...(pt != null && !okType(pt) ? [`pod must not set securityContext.seccompProfile.type to "${pt}"`] : []),
      ...(ct != null && !okType(ct) ? [`${q} must not set securityContext.seccompProfile.type to "${ct}"`] : [])];
    if (!sec.length && pt == null && ct == null) sec.push(`pod or ${q} must set securityContext.seccompProfile.type to "RuntimeDefault" or "Localhost"`);
    if (sec.length) out.push(['seccompProfile', sec.join('; ')]);
    return out;
  }
  const psList = v => v.map(([a, b]) => `${a} (${b})`).join(', ');
  const psForbidden = (pod, v) => `pods "${pod}" is forbidden: violates PodSecurity "restricted:latest": ${psList(v)}`;
  // Admission ke baad kubelet: runAsNonRoot hai par user nahi diya → image ka user (root) → container shuru hi nahi (kind out-p2).
  const psUser = spec => spec.containers[0].securityContext?.runAsUser ?? spec.securityContext?.runAsUser;
  function psKubelet(spec, pod) {
    const nonRoot = spec.containers[0].securityContext?.runAsNonRoot ?? spec.securityContext?.runAsNonRoot, uid = psUser(spec);
    if (nonRoot !== true) return '';
    if (uid == null) return `container has runAsNonRoot and image will run as root (pod: "${pod}_payments(f73d5962-f1de-46a2-b7d9-76a763fd51f2)", container: api)`;
    if (uid === 0) return `container's runAsUser breaks non-root policy (pod: "${pod}_payments(f73d5962-f1de-46a2-b7d9-76a763fd51f2)", container: api)`;
    return '';
  }
  const psLevel = c => c.ns['pod-security.kubernetes.io/enforce'] || 'privileged';
  const psWarnOn = c => c.ns['pod-security.kubernetes.io/warn'] === 'restricted';
  const psSet = c => c.sets.find(x => x.name === c.cur);
  const psRunning = c => c.pods.filter(p => p.status === 'Running');
  const psPod = (rs, sfx, o) => ({ name: rs + '-' + sfx, labels: { app: 'pay-api' }, rs, ready: '1/1', status: 'Running', restarts: 0, age: '6s', ip: '10.244.1.231', node: 'gurukul-worker', ...o });
  const psSort = c => c.pods.sort((a, b) => a.name < b.name ? -1 : 1);

  /* Naya template → naya ReplicaSet (1 replica, kul 3 tak: maxSurge 1). Asli controller jaisa: jagah na ho toh
     sabse bade purane RS ko ek kam karta hai (kind out-p: 86f6:2,79f4:1 → naya 795f aaya → 86f6:1). */
  function psSync(c, verb) {
    if (verb === 'initial') return;
    if (verb === 'restart') c.restarts++;
    const spec = podSpec(c.manifest), key = canon(spec) + '|' + c.restarts;
    let set = c.sets.find(x => x.key === key);
    if (!set) {
      const name = key === canon(PS_SOL_SPEC) + '|0' ? PS_FIX : key === canon(PS_NOUID_SPEC) + '|0' ? PS_NOUID : 'pay-api-' + rsHash(key).slice(0, 10);
      set = { name, key, spec: KG.cloneCluster(spec), revision: ++c.rev, desired: 1, made: c.step++ }; c.sets.push(set);
      if (c.sets.reduce((n, x) => n + x.desired, 0) > 3) {
        const big = c.sets.filter(x => x !== set && x.desired > 0).sort((a, b) => b.desired - a.desired || a.revision - b.revision)[0];
        if (big) { big.desired--; c.scaledDown = big.name; }
      }
    } else if (set.name !== c.cur) { set.revision = ++c.rev; set.desired = Math.max(set.desired, 1); set.made = c.step++; }
    c.cur = set.name;
    psReconcile(c);
  }
  // Abhi ke namespace label ke saath c.cur ka ReplicaSet Pods bana paata hai?
  function psReconcile(c) {
    const set = psSet(c);
    if (c.deleted || !set) return;
    if (psRunning(c).length === 2 && c.pods.every(p => p.rs === set.name)) { set.fail = null; return; }
    const v = psViolations(set.spec, psLevel(c));
    set.fail = v.length ? v : null;
    if (v.length) { c.pods = c.pods.filter(p => p.rs !== set.name || p.status === 'Running'); return; }
    const sfx = podSuffix(set.name + 'a'), pod = set.name + '-' + (set.name === PS_NOUID ? 'pw9qh' : sfx), cfg = psKubelet(set.spec, pod);
    if (cfg) {
      set.cfg = cfg;
      if (!c.pods.some(p => p.rs === set.name)) c.pods.push(psPod(set.name, pod.split('-').pop(), { ready: '0/1', status: 'CreateContainerConfigError', age: '9s', cfg }));
    } else {
      set.cfg = null;
      const fix = set.name === PS_FIX;
      c.pods = [psPod(set.name, fix ? '2kf6b' : sfx, { age: '6s' }), psPod(set.name, fix ? '7jppc' : podSuffix(set.name + 'b'), { age: '5s', ip: '10.244.2.19', node: 'gurukul-worker2' })];
      for (const x of c.sets) x.desired = x === set ? 2 : 0;
      c.rolled = true; c.fresh = true;
    }
    psSort(c);
  }
  const psUid = (c, p) => psUser(c.sets.find(x => x.name === p.rs).spec) ?? 0;
  const psOK = c => {
    const set = psSet(c);
    return !c.deleted && !!set && c.ns['pod-security.kubernetes.io/enforce'] === 'restricted' && c.ns['pod-security.kubernetes.io/warn'] === 'restricted'
      && (c.manifest.spec.replicas ?? 1) === 2 && !psViolations(set.spec, 'restricted').length && !psKubelet(set.spec, 'x')
      && psRunning(c).length === 2 && c.pods.every(p => p.rs === set.name && p.status === 'Running');
  };
  const psTip = c => {
    if (c.ns['pod-security.kubernetes.io/enforce'] !== 'restricted' || c.ns['pod-security.kubernetes.io/warn'] !== 'restricted')
      return '\nTip: Pods isliye bane kyunki namespace ka label badal gaya. Security team ke labels wapas lagao (enforce=restricted, warn=restricted), aur file theek karo.';
    if (psViolations(psSet(c).spec, 'restricted').length)
      return '\nTip: yeh Pods label badalte waqt bane the. Template abhi bhi restricted ke bahar hai: agla drain ya restart phir sab rok dega. File theek karo.';
    if ((c.manifest.spec.replicas ?? 1) !== 2) return '\nTip: pay-api 2 replicas ka hai. Scale wapas 2 karo.';
    return '';
  };
  const psSeen = (s, out) => {
    if (/violates? PodSecurity/.test(out)) record(s, 'forbidden', out);
    if (/pod-security\.kubernetes\.io\/enforce/.test(out)) record(s, 'labels', out);
    if (/image will run as root/.test(out)) record(s, 'root', out);
  };
  const PS_V0 = psViolations(PS_V4_SPEC, 'restricted');
  const psCreateErr = (rs, sfx, v) => 'Error creating: ' + psForbidden(rs + '-' + sfx, v);
  // Raat ka drain: purane Pods nikle, ReplicaSet ke naye Pods API ne roke (kind out-p "events").
  const PS_DRAIN_EV = [
    ['4m6s', 'Normal', 'Killing', 'pod/pay-api-598bbc96d4-flxxt', 'Stopping container api'],
    ['4m5s', 'Warning', 'FailedCreate', 'replicaset/' + PS_V4, psCreateErr(PS_V4, 'b9kxh', PS_V0)],
    ['4m5s', 'Warning', 'FailedCreate', 'replicaset/' + PS_V4, psCreateErr(PS_V4, 'n8lxf', PS_V0)],
    ['3m52s', 'Normal', 'Killing', 'pod/pay-api-598bbc96d4-l9mhk', 'Stopping container api'],
    ['3m51s', 'Warning', 'FailedCreate', 'replicaset/' + PS_V4, psCreateErr(PS_V4, 'b6j6p', PS_V0)],
    ['3m50s', 'Warning', 'FailedCreate', 'replicaset/' + PS_V4, psCreateErr(PS_V4, 'xdlrn', PS_V0)],
    ['22s', 'Warning', 'FailedCreate', 'replicaset/' + PS_V4, '(combined from similar events): ' + psCreateErr(PS_V4, 'gbwhx', PS_V0)]];
  const psCfgEvents = p => [['Normal', 'Scheduled', '9s', 'default-scheduler', `Successfully assigned payments/${p.name} to ${p.node}`],
    ['Normal', 'Pulled', '9s (x2 over 9s)', 'kubelet', 'spec.containers{api}: Container image "python:3.12-alpine" already present on machine and can be accessed by the pod'],
    ['Warning', 'Failed', '9s (x2 over 9s)', 'kubelet', 'spec.containers{api}: Error: ' + p.cfg]];
  const psSpecFor = (c, p) => KG.cloneCluster(c.sets.find(x => x.name === p.rs).spec);
  // Har naye ReplicaSet ke events, bante waqt ke kram mein.
  function psSetEvents(c, x) {
    const mine = c.pods.filter(p => p.rs === x.name);
    if (x.fail) return x.name === PS_V4 ? [] : [['3s', 'Warning', 'FailedCreate', 'replicaset/' + x.name, psCreateErr(x.name, podSuffix(x.name + 'f'), x.fail)],
      ['1s', 'Warning', 'FailedCreate', 'replicaset/' + x.name, '(combined from similar events): ' + psCreateErr(x.name, podSuffix(x.name + 'g'), x.fail)]];
    return mine.flatMap(p => [['9s', 'Normal', 'SuccessfulCreate', 'replicaset/' + x.name, 'Created pod: ' + p.name],
      ...getEvents(p.cfg ? psCfgEvents(p) : podEvents(p.name, p.node, psSpecFor(c, p), { age: p.age, started: p.age }), p.name)]);
  }
  const psEvents = c => [...PS_DRAIN_EV, ...c.sets.filter(x => x.made).sort((a, b) => a.made - b.made)
    .flatMap(x => [['12s', 'Normal', 'ScalingReplicaSet', 'deployment/pay-api', `Scaled up replica set ${x.name} from 0 to 1`], ...psSetEvents(c, x)])];
  const psRS = resourceView({ aliases: '(?:rs|replicasets?(?:\\.apps)?)', resource: 'replicasets.apps',
    objects: c => c.deleted ? [] : [...c.sets].sort((a, b) => a.name < b.name ? -1 : 1).map(x => { const mine = c.pods.filter(p => p.rs === x.name);
      return { apiVersion: 'apps/v1', kind: 'ReplicaSet', metadata: { name: x.name, namespace: 'payments', labels: { app: 'pay-api' } }, spec: { replicas: x.desired },
        status: { replicas: mine.length, readyReplicas: mine.filter(p => p.status === 'Running').length }, age: x.name === PS_V4 ? '42d' : '12s' }; }),
    columns: () => ['NAME', 'DESIRED', 'CURRENT', 'READY', 'AGE'], cells: d => [d.metadata.name, d.spec.replicas, d.status.replicas, d.status.readyReplicas, d.age],
    describe: (d, c) => { const x = c.sets.find(y => y.name === d.metadata.name), mine = c.pods.filter(p => p.rs === x.name);
      const doc = { metadata: { name: 'pay-api' }, spec: { replicas: 2, selector: { matchLabels: { app: 'pay-api' } }, template: { metadata: { labels: { app: 'pay-api' } }, spec: x.spec } } };
      const events = x.fail ? [['Warning', 'FailedCreate', x.name === PS_V4 ? '22s (x9 over 4m6s)' : '1s (x9 over 9s)', 'replicaset-controller',
        '(combined from similar events): ' + psCreateErr(x.name, x.name === PS_V4 ? 'gbwhx' : podSuffix(x.name + 'g'), x.fail)]]
        : mine.map(p => ['Normal', 'SuccessfulCreate', p.age, 'replicaset-controller', 'Created pod: ' + p.name]);
      return describeRS(x.name, doc, { current: mine.length, desired: x.desired, ready: mine.filter(p => p.status === 'Running').length, revision: x.revision, max: 3, failing: !!x.fail, events }); },
    observe: psSeen });
  // payments namespace: labels, YAML, describe (kind out-p "describe ns"; b8 L29 jaisa format).
  const PS_SYS_NS = ['default', 'kube-node-lease', 'kube-public', 'kube-system', 'local-path-storage', 'payments'];
  const psNsLabels = c => Object.entries(c.ns).sort().map(([k, v]) => k + '=' + v);
  const PS_NS = '(?:ns|namespaces?)';
  const psNsReads = [
    rule(`get ${PS_NS}(?:[ /](payments))?( --show-labels)?`, (s, m) => {
      const list = m[1] ? ['payments'] : PS_SYS_NS, lab = n => n === 'payments' ? psNsLabels(s.cluster).join(',') : 'kubernetes.io/metadata.name=' + n;
      const out = tbl([['NAME', 'STATUS', 'AGE', ...(m[2] ? ['LABELS'] : [])], ...list.map(n => [n, 'Active', '42d', ...(m[2] ? [lab(n)] : [])])]);
      psSeen(s, out); return out;
    }),
    rule(`get ${PS_NS} -l pod-security\\.kubernetes\\.io/enforce(?:=(\\w+))?( --show-labels)?`, (s, m) => {
      const c = s.cluster, v = c.ns['pod-security.kubernetes.io/enforce'];
      if (v == null || (m[1] && m[1] !== v)) return 'No resources found';
      const out = tbl([['NAME', 'STATUS', 'AGE', ...(m[2] ? ['LABELS'] : [])], ['payments', 'Active', '42d', ...(m[2] ? [psNsLabels(c).join(',')] : [])]]);
      psSeen(s, out); return out;
    }),
    rule(`get ${PS_NS}[ /]payments (?:-o[ =]?|--output[ =])yaml`, s => {
      const out = KG.incidentKit.format({ apiVersion: 'v1', kind: 'Namespace', metadata: { creationTimestamp: '2026-10-28T08:01:13Z',
        labels: Object.fromEntries(Object.entries(s.cluster.ns).sort()), name: 'payments', resourceVersion: String(571433 + (s.cluster.nsGen || 0)), uid: '6c1f0e1a-58b2-4f0d-9a43-2b7c9e81d4a0' },
        spec: { finalizers: ['kubernetes'] }, status: { phase: 'Active' } });
      psSeen(s, out); return out;
    }),
    rule(`describe ${PS_NS}[ /]payments`, s => {
      const out = ['Name:         payments', 'Labels:       ' + psNsLabels(s.cluster).join('\n              '), 'Annotations:  <none>', 'Status:       Active', '', 'No resource quota.', '', 'No LimitRange resource.'].join('\n');
      psSeen(s, out); return out;
    }),
  ];
  /* kubectl label ns payments ... (kind out-p: "labeled"/"unlabeled"; restricted lagate waqt chalte Pods par Warning;
     b8 out-z: "already has a value" / "not labeled"). */
  function psLabel(s, args) {
    const c = s.cluster, a = words(args), overwrite = a.includes('--overwrite'), pairs = a.filter(x => !x.startsWith('--'));
    if (a.some(x => x.startsWith('--') && x !== '--overwrite') || !pairs.length) return { unscripted: 'kubectl label (yeh flag)' };
    const next = { ...c.ns };
    for (const t of pairs) {
      const rm = t.match(/^([A-Za-z0-9][\w./-]*)-$/), set = t.match(/^([A-Za-z0-9][\w./-]*)=([\w.-]*)$/);
      if (rm) { if (!(rm[1] in next)) return `label "${rm[1]}" not found.\nnamespace/payments not labeled`; delete next[rm[1]]; continue; }
      if (!set) return { unscripted: 'kubectl label ' + t };
      if (/^pod-security\.kubernetes\.io\/(enforce|warn|audit)$/.test(set[1]) && !PS_LEVELS.includes(set[2])) return { unscripted: 'kubectl label (Pod Security ka yeh level)' };
      if (set[1] in next && next[set[1]] !== set[2] && !overwrite) return bad(`error: '${set[1]}' already has a value (${next[set[1]]}), and --overwrite is false`);
      next[set[1]] = set[2];
    }
    if (JSON.stringify(next) === JSON.stringify(c.ns)) return 'namespace/payments not labeled';
    const removed = Object.keys(c.ns).some(k => !(k in next));
    let warn = '';
    if (next['pod-security.kubernetes.io/enforce'] === 'restricted' && c.ns['pod-security.kubernetes.io/enforce'] !== 'restricted') {
      const bad2 = c.pods.filter(p => psViolations(psSpecFor(c, p), 'restricted').length);
      if (bad2.length) warn = 'Warning: existing pods in namespace "payments" violate the new PodSecurity enforce level "restricted:latest"\n' +
        `Warning: ${bad2[0].name}${bad2.length > 1 ? ` (and ${bad2.length - 1} other pod${bad2.length > 2 ? 's' : ''})` : ''}: ` + psViolations(psSpecFor(c, bad2[0]), 'restricted').map(x => x[0]).join(', ') + '\n';
    }
    c.ns = next; c.nsGen = (c.nsGen || 0) + 1; psReconcile(c); changed(s);
    return warn + (removed && pairs.every(t => t.endsWith('-')) ? 'namespace/payments unlabeled' : 'namespace/payments labeled');
  }
  const psMission = controllerMission({
    file: psFile, source: psSource, nodeAge: '42d',
    strict: true, names: c => [...c.pods.map(p => p.name), ...c.sets.map(x => x.name), 'pay-api', 'payments'],
    strictTypes: 'pods?|po|deploy|deployments?|rs|replicasets?|ns|namespaces?|all',
    cluster: { restarts: 0, rev: 1, step: 1, cur: PS_V4, ns: { ...PS_NS0 }, pods: [],
      sets: [{ name: PS_V4, key: canon(PS_V4_SPEC) + '|0', spec: KG.cloneCluster(PS_V4_SPEC), revision: 1, desired: 2, made: 0, fail: PS_V0 }] },
    sync: psSync,
    status: c => { const ok = psRunning(c).length; return { readyReplicas: ok, availableReplicas: ok, updatedReplicas: c.pods.filter(p => p.rs === c.cur).length }; },
    age: () => '42d',
    specFor: psSpecFor,
    podStatus: (c, p) => p.cfg ? { containerStatuses: [{ image: 'python:3.12-alpine', imageID: '', lastState: {}, name: 'api', ready: false, restartCount: 0, started: false,
      state: { waiting: { message: p.cfg, reason: 'CreateContainerConfigError' } } }] }
      : { containerStatuses: [{ image: 'docker.io/library/python:3.12-alpine', lastState: {}, name: 'api', ready: true, restartCount: 0, started: true, state: { running: { startedAt: '2026-12-09T02:14:31Z' } } }] },
    podOptions: (c, p) => ({ owner: 'ReplicaSet/' + p.rs, started: 'Wed, 09 Dec 2026 02:14:25 +0000',
      ...(p.cfg ? { phase: 'Pending', blankIds: true, state: ['    State:\tWaiting', '      Reason:\tCreateContainerConfigError'], events: psCfgEvents(p) }
        : { events: podEvents(p.name, p.node, psSpecFor(c, p), { age: p.age, started: p.age }) }) }),
    podEvidence: psSeen,
    describe: (d, c) => {
      const run = psRunning(c).length, cur = psSet(c), done = run === 2 && c.pods.every(p => p.rs === c.cur);
      const old = c.sets.filter(x => x !== cur).map(x => `${x.name} (${c.pods.filter(p => p.rs === x.name).length}/${x.desired} replicas created)`);
      const made = c.sets.filter(x => x.made).sort((a, b) => a.made - b.made);
      const events = [...made.map((x, i) => ['Normal', 'ScalingReplicaSet', (made.length - i) * 7 + 5 + 's', 'deployment-controller', `Scaled up replica set ${x.name} from 0 to 1`]),
        ...(done && cur.made ? [['Normal', 'ScalingReplicaSet', '5s', 'deployment-controller', `Scaled up replica set ${cur.name} from 1 to 2`]] : [])];
      return describeDeploy(d, { created: 'Wed, 28 Oct 2026 08:14:52 +0000', status: { updated: c.pods.filter(p => p.rs === c.cur).length, total: c.pods.length, available: run, unavailable: 2 - run },
        revision: cur.revision, oldRS: old.join(', ') || '<none>', newRS: cur.name, newCount: `${c.pods.filter(p => p.rs === cur.name).length}/${cur.desired}`,
        conditions: done ? undefined : [['Progressing', 'True', cur.name === PS_V4 ? 'NewReplicaSetAvailable' : 'ReplicaSetUpdated'], ['Available', 'False', 'MinimumReplicasUnavailable'],
          ...(cur.fail ? [['ReplicaFailure', 'True', 'FailedCreate']] : [])], events });
    },
    // warn=restricted: template restricted ke bahar ho toh API apply par Warning deti hai (kind out-p "apply deploy with warn").
    applyWarning: (s, doc) => { const v = psWarnOn(s.cluster) ? psViolations(podSpec(doc), 'restricted') : [];
      if (v.length) record(s, 'forbidden', 'warn'); return v.length ? 'Warning: would violate PodSecurity "restricted:latest": ' + psList(v) + '\n' : ''; },
    reads: [psRS, eventView(psEvents, psSeen), ...psNsReads,
      doneWhen(rolloutView(dep, 'pay-api', c => {
        const done = psRunning(c).length === 2 && c.pods.every(p => p.rs === c.cur);
        if (!done) return { blocked: true, lines: `Waiting for deployment "pay-api" rollout to finish: ${c.pods.filter(p => p.rs === c.cur).length} out of 2 new replicas have been updated...` };
        return { lines: 'deployment "pay-api" successfully rolled out' + psTip(c),
          progress: !c.fresh ? undefined : (c.fresh = false) || 'Waiting for deployment "pay-api" rollout to finish: 1 out of 2 new replicas have been updated...\nWaiting for deployment "pay-api" rollout to finish: 1 of 2 updated replicas are available...' };
      }), psOK),
      // rollout restart: naya template (annotation), wahi fields → wahi rok (kind out-p "WRONG rollout restart").
      rule('rollout restart ' + dep + '[ /]pay-api', s => {
        const c = s.cluster; if (c.deleted) return notFound('deployments.apps', 'pay-api');
        const v = psWarnOn(c) ? psViolations(podSpec(c.manifest), 'restricted') : [];
        psSync(c, 'restart'); changed(s);
        const out = (v.length ? 'Warning: would violate PodSecurity "restricted:latest": ' + psList(v) + '\n' : '') + 'deployment.apps/pay-api restarted';
        psSeen(s, out); return out;
      }),
      rule('rollout history ' + dep + '[ /]pay-api', s => 'deployment.apps/pay-api \nREVISION  CHANGE-CAUSE\n' +
        s.cluster.sets.map(x => x.revision).sort((a, b) => a - b).map(r => String(r).padEnd(10) + '<none>').join('\n') + '\n'),
      rule('logs (?:pod/)?(pay-api-[\\w-]+|deploy(?:ment)?/pay-api)((?: --previous| -p| --tail[ =]\\d+| -c api)*)', (s, m) => {
        const c = s.cluster, byDeploy = /^deploy/.test(m[1]);
        const p = byDeploy ? psRunning(c)[0] || c.pods[0] : c.pods.find(x => x.name === m[1]);
        if (!p) return byDeploy ? { unscripted: 'kubectl logs (bina Pod wala Deployment)' } : notFound('pods', m[1]);
        if (p.cfg) { const out = bad(`Error from server (BadRequest): container "api" in pod "${p.name}" is waiting to start: CreateContainerConfigError`); return out; }
        if (/--previous|-p\b/.test(m[2] || '')) return bad(`Error from server (BadRequest): previous terminated container "api" in pod "${p.name}" not found`);
        return (byDeploy && c.pods.length > 1 ? `Found ${c.pods.length} pods, using pod/${p.name}\n` : '') + tailOf('pay-api v4 port 8080, uid ' + psUid(c, p), m);
      }),
      remote('(?:pod/)?(pay-api-[\\w-]+)(?: -c api| --container[ =]api)?', '(.+)', (s, m) => {
        const c = s.cluster, p = c.pods.find(x => x.name === m[1]);
        if (!p) return notFound('pods', m[1]);
        if (p.cfg) return bad('error: unable to upgrade connection: container not found ("api")');
        const uid = psUid(c, p);
        if (/^id$/.test(m[2]) && uid) return `uid=${uid} gid=0(root) groups=0(root)`;
        return { pass: true };
      }),
      // Bina template ka seedha Pod bhi wahi rok (kind out-p "create bare pod").
      rule('run ([a-z0-9][a-z0-9-]*) --image[ =]\\S+(?: .*)?', (s, m) => {
        const c = s.cluster;
        if (psLevel(c) !== 'restricted') return { unscripted: 'kubectl run' };
        const out = bad(`Error from server (Forbidden): ${psForbidden(m[1], psViolations({ containers: [{ name: m[1] }] }, 'restricted'))}`);
        record(s, 'forbidden', out.err); return out;
      }),
    ],
    writes: () => [
      rule(`label ${PS_NS}[ /]payments (.+)`, (s, m) => psLabel(s, m[1])),
      rule('delete (?:pods?|po)[ /](pay-api-[\\w-]+)', (s, m) => {
        const c = s.cluster, p = c.pods.find(x => x.name === m[1]);
        if (!p) return notFound('pods', m[1]);
        c.pods = c.pods.filter(x => x !== p);
        const set = c.sets.find(x => x.name === p.rs), v = psViolations(set.spec, psLevel(c));
        if (v.length) set.fail = v;
        else c.pods.push(psPod(p.rs, podSuffix(p.name + 'd'), { age: '2s', ip: p.ip, node: p.node, ...(p.cfg ? { ready: '0/1', status: 'CreateContainerConfigError', cfg: p.cfg } : {}) }));
        psSort(c); changed(s);
        return `pod "${m[1]}" deleted from payments namespace`;
      }),
    ],
    goal: 'pay-api wapas chalao: dono Pods Running. payments namespace ke Pod Security labels (enforce=restricted, warn=restricted) mat badlo. File pay-api.yaml hai.',
    tasks: [seen('pay-api ke Pods ban kyun nahi rahe? ReplicaSet ko describe karo, ya events padho.', 'forbidden'),
      seen('Rok kaun raha hai? payments namespace ke labels dekho.', 'labels'),
      after('File mein restricted wala securityContext likho aur apply karo. Rollout poora ho: dono Pods Running, aur labels wahi rahein.', 'done', psOK)],
    solution: ['kubectl get pods', 'kubectl get deploy pay-api', 'kubectl describe rs ' + PS_V4, 'kubectl get ns payments --show-labels',
      { edit: psFile, change: [['    spec:\n      containers:\n', '    spec:\n      securityContext:\n        runAsNonRoot: true\n        runAsUser: 10001\n        seccompProfile:\n          type: RuntimeDefault\n      containers:\n'],
        ['        ports:\n', '        securityContext:\n          allowPrivilegeEscalation: false\n          capabilities:\n            drop: ["ALL"]\n        ports:\n']] },
      'kubectl apply -f pay-api.yaml', 'kubectl rollout status deploy/pay-api'],
    why: ['Ek bhi Pod nahi. Drain ne purane Pods nikaale, naye bane hi nahi.',
      'Deployment 0/2. Dono replicas unavailable.',
      'ReplicaSet ke Events: "is forbidden: violates PodSecurity restricted". API naya Pod banne hi nahi deti. Saath mein list hai: kaunse 4 fields chahiye.',
      'Namespace par label: enforce=restricted. Security team ne 3 hafte pehle lagaya tha. Label chalte Pods ko nahi chhoota, isliye tab kuch nahi toota.',
      'File mein securityContext. Pod level: runAsNonRoot true, runAsUser 10001 (image root se chalti hai, isliye number dena zaroori), seccompProfile RuntimeDefault. Container level: allowPrivilegeEscalation false aur capabilities.drop ALL.',
      'Naya template, toh naya ReplicaSet. Is baar API Pod banne deti hai.',
      'Rollout poora. Dono Pods uid 10001 se chal rahe hain.'],
    hints: ['Pods hain hi nahi, toh Pod describe nahi hoga. Ek level upar jao: ReplicaSet ko describe karo, ya kubectl get events. Error ka pehla hissa batata hai ki kaun rok raha hai.',
      'payments namespace par Pod Security ka restricted label hai. Label mat chhedo. pay-api.yaml mein securityContext likho. Pod level par: runAsNonRoot: true, runAsUser: 10001, seccompProfile type RuntimeDefault. Container level par: allowPrivilegeEscalation: false aur capabilities drop ["ALL"]. Phir apply.'],
    cause: 'Teen hafte pehle security team ne payments namespace par Pod Security ka label lagaya: enforce=restricted. Yeh label sirf naye Pods ko jaanchta hai, chalte Pods ko nahi. Isliye tab kuch nahi toota. Label lagate waqt ek Warning bhi aayi thi, par kisi ne nahi padhi. Aaj raat node patching mein dono workers drain hue, aur pay-api ke purane Pods nikle. ReplicaSet ne naye Pods banane chahe, par API ne mana kar diya: pay-api root se chalta hai, aur restricted ke 4 zaroori fields file mein nahi hain.',
    successText: 'pay-api ab restricted ke hisaab se chal raha hai (uid 10001).<br>Agli baar: Pod Security ka label lagne par chalte Pods nahi rukte. Pehla drain, restart ya rollout hi sab rokta hai. Label lagate waqt jo Warning aaye, use turant theek karo. Aur runAsNonRoot ke saath runAsUser bhi do. Image root wali ho aur user na diya ho, toh Pod CreateContainerConfigError mein atak jaata hai.',
  });
  // ───────────────────────── 34. inc-cron-overlap ─────────────────────────
  const cjFile = 'payout-batch.yaml';
  const cjSource = `apiVersion: batch/v1
kind: CronJob
metadata:
  name: payout-batch
  namespace: payments
spec:
  schedule: "* * * * *"
  concurrencyPolicy: Allow
  successfulJobsHistoryLimit: 3
  failedJobsHistoryLimit: 3
  jobTemplate:
    spec:
      backoffLimit: 0
      template:
        spec:
          restartPolicy: Never
          containers:
          - name: payout
            image: busybox:1.36
            command: ["sh", "-c"]
            # Bank ki API: aam din ~20s. Aaj raat ~90s (sleep 90 = wahi intezaar).
            args:
            - |
              B=$(wget -qO- http://ledger-db/pending)
              echo "batch $B: payout shuru ($(hostname))"
              sleep 90
              wget -qO- --post-data= "http://ledger-db/paid/$B?by=$(hostname)" >/dev/null
              echo "batch $B: bank ko bhej diya"
`;
  /* Samay ka hisaab (kind out-c, cap53): CronJob t=0 par bana. Pehla Job t=53 par (01:49:00Z), phir har minute.
     Job shuru hote hi pending batch padhta hai, 90s baad bank ko bhejta hai, 93s par Complete.
     Job ka naam = scheduled minute (epoch se): 29946349 = 2026-12-09T01:49:00Z. */
  const CJ_M0 = 29946349, CJ_T0 = 53, CJ_NOW = 250, CJ_RUN = 93, CJ_PAY = 90;
  const CJ_SFX = { 29946349: 'dhhn7', 29946350: 'vjt87', 29946351: 'n4zk8', 29946352: '7v25p', 29946353: 'nnkwx', 29946355: 'mrgnj', 29946358: 'zzhrk', 29946359: '8g9nk', 29946360: 'dxnmv' };
  const CJ_LEDGER_POD = 'ledger-db-86dc6fdf88-zmm7q';
  const cjAge = sec => { sec = Math.max(0, Math.round(sec)); const m = Math.floor(sec / 60);
    return sec < 120 ? sec + 's' : m < 10 ? m + 'm' + (sec % 60 ? sec % 60 + 's' : '') : m < 180 ? m + 'm' : Math.floor(m / 60) + 'h' + (m % 60 ? m % 60 + 'm' : ''); };
  const cjClock = t => new Date((CJ_M0 * 60 + (t - CJ_T0)) * 1000);
  const cjISO = t => cjClock(t).toISOString().replace('.000', '');
  const cjRFC = t => { const d = cjClock(t), p = n => String(n).padStart(2, '0');
    return `${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getUTCDay()]}, ${p(d.getUTCDate())} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()]} ${d.getUTCFullYear()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())} +0000`; };
  const cjSpec = c => c.manifest.spec;
  // Schedule ka minute wala hissa samjho (*, */N, a,b, a-b, N). Ghante/din '*' na hon toh in 10 minute mein koi tick nahi.
  function cjFires(schedule, minute) {
    const f = String(schedule || '').trim().split(/\s+/);
    if (f.length !== 5 || f.slice(1).some(x => x !== '*')) return false;
    const mm = minute % 60;
    return f[0].split(',').some(part => {
      const step = part.match(/^\*\/(\d+)$/), range = part.match(/^(\d+)-(\d+)$/);
      return part === '*' || (step && mm % Number(step[1]) === 0) || (range && mm >= +range[1] && mm <= +range[2]) || (/^\d+$/.test(part) && mm === Number(part));
    });
  }
  const cjEv = (c, t, type, reason, object, msg) => c.events.push({ t, type, reason, object, msg });
  function cjPay(c, j, t) {
    const L = c.ledger, b = j.batch;
    if (L.paid[b]) L.log.push({ t, job: j, double: true, line: `DOUBLE PAY! batch ${b}: pehle ${L.paid[b]} ne pay kiya, ab ${j.pod} ne phir se` });
    else { L.paid[b] = j.pod; L.log.push({ t, job: j, line: `PAID batch ${b} by ${j.pod}` }); }
    L.next = Math.max(L.next, b + 1); j.paid = true;
  }
  function cjStart(c, t, name, manual, sched = t) {
    const minute = Number(name.split('-').pop()), w = execId(name + 'w');
    const j = { name, start: t, sched, batch: c.ledger.next, status: 'Running', manual, uid: execId(name).slice(0, 8) + '-' + execId(name + 'u').slice(0, 4) + '-4' + execId(name + 'v').slice(0, 3) + '-' + '89ab'[parseInt(w[0], 16) % 4] + w.slice(1, 4) + '-' + execId(name + 'x').slice(0, 12),
      pod: name + '-' + (CJ_SFX[minute] || podSuffix(name)), node: minute % 2 ? 'gurukul-worker2' : 'gurukul-worker', deadline: cjSpec(c).jobTemplate?.spec?.activeDeadlineSeconds };
    c.jobs.push(j);
    if (!manual) cjEv(c, t, 'Normal', 'SuccessfulCreate', 'cronjob/payout-batch', 'Created job ' + name);
    cjEv(c, t, 'Normal', 'SuccessfulCreate', 'job/' + name, 'Created pod: ' + j.pod);
    for (const [r, m] of [['Scheduled', `Successfully assigned payments/${j.pod} to ${j.node}`], ['Pulled', 'Container image "busybox:1.36" already present on machine and can be accessed by the pod'], ['Created', 'Container created'], ['Started', 'Container started']])
      cjEv(c, t, 'Normal', r, 'pod/' + j.pod, m);
    return j;
  }
  // Job ko CronJob (Replace) ya user ne hataya: Pod band, payout kabhi nahi gaya.
  function cjDrop(c, j, t, by) {
    c.jobs = c.jobs.filter(x => x !== j);
    if (j.status === 'Running') cjEv(c, t, 'Normal', 'Killing', 'pod/' + j.pod, 'Stopping container payout');
    if (by === 'cronjob') cjEv(c, t, 'Normal', 'SuccessfulDelete', 'cronjob/payout-batch', 'Deleted job ' + j.name);
  }
  /* Ek-ek second aage: pehle Jobs ka kaam (pay, complete, deadline), phir CronJob ka tick.
     kind out-c (Forbid): blocked minute chhoot-ta nahi. Pichhla Job khatam hote hi, sabse naye chhoote minute ka Job
     der se banta hai (Job 52 khatam 326s → Job ...53 usi second). Beech ke purane chhoote minute kabhi nahi chalte. */
  function cjAdvance(c, to) {
    for (let t = c.t + 1; t <= to; t++) {
      for (const j of c.jobs.filter(x => x.status === 'Running')) {
        if (j.deadline != null && t === j.start + j.deadline) {
          j.podGone = true; cjEv(c, t, 'Normal', 'SuccessfulDelete', 'job/' + j.name, 'Deleted pod: ' + j.pod);
        } else if (j.deadline != null && t >= j.start + j.deadline + 3) {
          j.status = 'Failed'; j.end = t;
          cjEv(c, t, 'Warning', 'DeadlineExceeded', 'job/' + j.name, 'Job was active longer than specified deadline');
          cjFinished(c, j, t);
        } else if (t === j.start + CJ_PAY && !j.paid && !j.podGone) cjPay(c, j, t);
        else if (t === j.start + CJ_RUN && !j.podGone) {
          j.status = 'Complete'; j.end = t;
          cjEv(c, t, 'Normal', 'Completed', 'job/' + j.name, 'Job completed');
          cjFinished(c, j, t);
        }
      }
      if ((t - CJ_T0) % 60 === 0 && t >= CJ_T0) cjTick(c, t, CJ_M0 + (t - CJ_T0) / 60);
    }
    c.t = to;
  }
  function cjFinished(c, j, t) {
    if (j.manual || c.deleted) return;
    const sp = cjSpec(c), waiting = c.pending != null && sp.concurrencyPolicy === 'Forbid' && sp.suspend !== true;
    if (waiting) c.skips.push(t, t);   // Job ke status updates par CronJob dobara jaagta hai, Job abhi Active dikhta hai
    cjHistory(c, t);
    cjEv(c, t, 'Normal', 'SawCompletedJob', 'cronjob/payout-batch', `Saw completed job: ${j.name}, condition: ${j.status}`);
    if (waiting && !cjActive(c).some(x => !x.manual)) {
      const sched = CJ_T0 + (c.pending - CJ_M0) * 60;
      cjStart(c, t, 'payout-batch-' + c.pending, false, sched); c.lastSchedule = sched; c.pending = null;
    }
  }
  function cjHistory(c, t) {
    if (c.deleted) return;
    for (const [status, key] of [['Complete', 'successfulJobsHistoryLimit'], ['Failed', 'failedJobsHistoryLimit']]) {
      const lim = cjSpec(c)[key] ?? (status === 'Complete' ? 3 : 1), done = c.jobs.filter(j => j.status === status && !j.manual).sort((a, b) => a.start - b.start);
      while (done.length > lim) cjDrop(c, done.shift(), t, 'cronjob');
    }
  }
  function cjTick(c, t, minute) {
    const sp = cjSpec(c);
    if (c.deleted || sp.suspend === true || !cjFires(sp.schedule, minute)) return;
    const active = c.jobs.filter(j => j.status === 'Running' && !j.manual);
    const policy = sp.concurrencyPolicy || 'Allow';
    if (active.length && policy === 'Forbid') { c.skips.push(t); c.pending = minute; return; }
    c.lastSchedule = t; c.pending = null;
    if (active.length && policy === 'Replace') active.forEach(j => cjDrop(c, j, t, 'cronjob'));
    cjStart(c, t, 'payout-batch-' + minute);
  }
  const cjNew = () => {
    const c = { t: 0, jobs: [], events: [], skips: [], ledger: { next: 812, paid: {}, log: [] }, manifest: storedManifest(KG.yaml.parse(cjSource)), forbidSince: null };
    cjAdvance(c, CJ_NOW); delete c.manifest; return c;
  };
  const cjActive = c => c.jobs.filter(j => j.status === 'Running');
  // Theek: Forbid laga, aur us ke BAAD shuru hue Jobs mein se kam se kam ek ne pay kiya, kisi ne double nahi.
  const cjOK = c => {
    const sp = cjSpec(c), after = e => c.forbidSince != null && e.job.start > c.forbidSince && !e.job.manual;
    return !c.deleted && sp.concurrencyPolicy === 'Forbid' && sp.suspend !== true && (sp.jobTemplate?.spec?.activeDeadlineSeconds == null || sp.jobTemplate.spec.activeDeadlineSeconds >= CJ_RUN)
      && c.ledger.log.some(e => after(e) && !e.double) && !c.ledger.log.some(e => after(e) && e.double);
  };
  const cjSeen = (s, out) => {
    const c = s.cluster;
    if (/DOUBLE PAY/.test(out)) record(s, 'double', out);
    if ((out.match(/^payout-batch-\S+\s.*\bRunning\b/gm) || []).length >= 2 || /Concurrency Policy:\s+Allow/.test(out)) record(s, 'overlap', out);
    if (/PAID batch/.test(out) && cjOK(c)) record(s, 'done', out);   // sirf ledger ke logs: wahi batate hain ki paisa ek baar gaya
  };
  const cjJobRows = c => [...c.jobs].sort((a, b) => a.name < b.name ? -1 : 1);
  const cjPodRows = c => [{ name: CJ_LEDGER_POD, ready: '1/1', status: 'Running', age: cjAge(c.t), ip: '10.244.2.201', node: 'gurukul-worker2' },
    ...cjJobRows(c).filter(j => !j.podGone).map(j => ({ name: j.pod, ready: j.status === 'Running' ? '1/1' : '0/1', status: j.status === 'Running' ? 'Running' : 'Completed', age: cjAge(c.t - j.start),
      ip: '10.244.' + (j.node === 'gurukul-worker' ? 1 : 2) + '.' + (40 + Number(j.name.slice(-2))), node: j.node }))].sort((a, b) => a.name < b.name ? -1 : 1);
  const CJ_ARGS = KG.yaml.parse(cjSource).spec.jobTemplate.spec.template.spec.containers[0].args[0];
  // describe ka "Containers" hissa (kind out-c: CronJob aur Job dono mein yahi).
  const cjContainer = (spec, job) => { const ctr = spec.containers[0], w = job ? [3, 8, 9, 2, 5] : [5, 10, 11, 4, 7], sp = n => ' '.repeat(n);
    return ['  Containers:', `   ${ctr.name}:`, `    Image:      ${ctr.image}`, '    Port:       <none>', '    Host Port:  <none>',
      ...(ctr.command ? ['    Command:', ...ctr.command.map(x => '      ' + x)] : []), ...(ctr.args ? ['    Args:', ...ctr.args.flatMap(a => String(a).split('\n').map(l => ('      ' + l).replace(/\s+$/, (m) => l ? '' : m)))] : []),
      `    Environment:${sp(w[0])}<none>`, `    Mounts:${sp(w[1])}<none>`, `  Volumes:${sp(w[2])}<none>`, `  Node-Selectors:${sp(w[3])}<none>`, `  Tolerations:${sp(w[4])}<none>`]; };
  const cjEvTable = (rows) => rows.length ? 'Events:\n' + describeTable([['Type', 'Reason', 'Age', 'From', 'Message'], ['----', '------', '----', '----', '-------'], ...rows]) : 'Events:            <none>';
  function cjDescribeCron(c) {
    const sp = cjSpec(c), tpl = podSpec(c.manifest), jt = sp.jobTemplate?.spec || {};
    const ev = c.events.filter(e => e.object === 'cronjob/payout-batch').map(e => [e.type, e.reason, cjAge(c.t - e.t), 'cronjob-controller', e.msg]);
    if (c.skips.length) {
      const first = c.skips[0], last = c.skips[c.skips.length - 1];
      ev.push(['Normal', 'JobAlreadyActive', cjAge(c.t - last) + (c.skips.length > 1 ? ` (x${c.skips.length} over ${cjAge(c.t - first)})` : ''), 'cronjob-controller', 'Not starting job because prior execution is running and concurrency policy is Forbid']);
    }
    const act = cjActive(c).filter(j => !j.manual).map(j => j.name);
    const pad = (k, v) => (k + ':').padEnd(31) + v;
    return [pad('Name', 'payout-batch'), pad('Namespace', 'payments'), pad('Labels', '<none>'), pad('Annotations', '<none>'), pad('Schedule', sp.schedule),
      pad('Concurrency Policy', sp.concurrencyPolicy || 'Allow'), pad('Suspend', sp.suspend ? 'True' : 'False'), pad('Time Zone', sp.timeZone || '<unset>'),
      pad('Successful Job History Limit', sp.successfulJobsHistoryLimit ?? 3), pad('Failed Job History Limit', sp.failedJobsHistoryLimit ?? 1),
      pad('Starting Deadline Seconds', sp.startingDeadlineSeconds ?? '<unset>'), pad('Selector', '<unset>'), pad('Parallelism', '<unset>'), pad('Completions', '<unset>'),
      ...(jt.activeDeadlineSeconds != null ? [pad('Active Deadline Seconds', jt.activeDeadlineSeconds + 's')] : []),
      'Pod Template:', '  Labels:  <none>', ...cjContainer(tpl),
      'Last Schedule Time:  ' + (c.lastSchedule != null ? cjRFC(c.lastSchedule) : '<unset>'), 'Active Jobs:         ' + (act.join(', ') || '<none>'),
      cjEvTable(ev)].join('\n');
  }
  function cjDescribeJob(c, j) {
    const lab = [`batch.kubernetes.io/controller-uid=${j.uid}`, `batch.kubernetes.io/job-name=${j.name}`, `controller-uid=${j.uid}`, `job-name=${j.name}`];
    const W = j.deadline != null ? 26 : 18, pad = (k, v) => (k + ':').padEnd(W) + v, more = v => ' '.repeat(W) + v;
    const st = j.status === 'Running' ? '1 Active (1 Ready) / 0 Succeeded / 0 Failed' : j.status === 'Complete' ? '0 Active (0 Ready) / 1 Succeeded / 0 Failed' : '0 Active (0 Ready) / 0 Succeeded / 1 Failed';
    const ev = c.events.filter(e => e.object === 'job/' + j.name).map(e => [e.type, e.reason, cjAge(c.t - e.t), 'job-controller', e.msg]);
    return [pad('Name', j.name), pad('Namespace', 'payments'), pad('Selector', lab[0]), pad('Labels', lab[0]), ...lab.slice(1).map(more),
      pad('Annotations', j.manual ? 'cronjob.kubernetes.io/instantiate: manual' : 'batch.kubernetes.io/cronjob-scheduled-timestamp: ' + cjISO(j.sched)),
      pad('Controlled By', 'CronJob/payout-batch'), pad('Parallelism', 1), pad('Completions', 1), pad('Completion Mode', 'NonIndexed'), pad('Suspend', 'false'),
      pad('Backoff Limit', 0), pad('Start Time', cjRFC(j.start)),
      ...(j.status === 'Complete' ? [pad('Completed At', cjRFC(j.end)), pad('Duration', cjAge(j.end - j.start))] : []),
      ...(j.deadline != null ? [pad('Active Deadline Seconds', j.deadline + 's')] : []),
      pad('Pods Statuses', st), 'Pod Template:', '  Labels:  ' + lab[0], ...lab.slice(1).map(l => '           ' + l),
      ...cjContainer(podSpec(c.manifest), true), cjEvTable(ev)].join('\n');
  }
  const cjFind = (c, name) => c.jobs.find(j => j.name === name || j.pod === name);
  const CJ = '(?:cj|cronjobs?(?:\\.batch)?)', CJ_JOB = '(?:jobs?(?:\\.batch)?)';
  const cjMission = mission({
    resource: 'cronjob.batch', file: cjFile, source: cjSource, fileDesc: 'payout-batch CronJob (ChaiPay ki repo se)',
    strict: true, manageDeletion: true, names: c => [...c.jobs.flatMap(j => [j.name, j.pod]), 'payout-batch', 'ledger-db', CJ_LEDGER_POD],
    strictTypes: 'pods?|po|cj|cronjobs?|jobs?|deploy|deployments?|svc|services?|all',
    cluster: cjNew(),
    precheck: (s, doc) => { const p = doc.spec?.concurrencyPolicy;   // kind out-c: chhote f wala "forbid"
      return p != null && !['Allow', 'Forbid', 'Replace'].includes(p) ? `The CronJob "payout-batch" is invalid: spec.concurrencyPolicy: Unsupported value: ${JSON.stringify(p)}: supported values: "Allow", "Forbid", "Replace"` : ''; },
    onInstall: (s, doc) => {
      const c = s.cluster, was = c.policyWas ?? 'Allow', now = doc.spec.concurrencyPolicy || 'Allow';
      if (c.recreated) { c.createdAt = c.t; c.lastSchedule = null; c.recreated = false; }
      if (now !== 'Forbid') c.pending = null;
      if (now === 'Forbid' && (was !== 'Forbid' || c.forbidSince == null)) c.forbidSince = c.t;
      if (now !== 'Forbid') c.forbidSince = null;
      c.policyWas = now;
    },
    reads: [
      { re: /^sleep (\d+)(s|m)?$/, out: (s, m) => { const n = Number(m[1]) * (m[2] === 'm' ? 60 : 1);
        if (n > 900) return { unscripted: 'sleep (15 minute se zyada)' }; cjAdvance(s.cluster, s.cluster.t + n); return ''; } },
      rule(`get ${CJ}(?:[ /](payout-batch))?( -o wide)?`, (s, m) => {
        const c = s.cluster; if (c.deleted) return m[1] ? notFound('cronjobs.batch', 'payout-batch') : 'No resources found in payments namespace.';
        const sp = cjSpec(c), act = cjActive(c).filter(j => !j.manual).length;
        const row = ['payout-batch', sp.schedule, sp.timeZone || '<none>', sp.suspend ? 'True' : 'False', act, c.lastSchedule != null ? cjAge(c.t - c.lastSchedule) : '<none>', cjAge(c.t - (c.createdAt || 0))];
        const out = tbl([['NAME', 'SCHEDULE', 'TIMEZONE', 'SUSPEND', 'ACTIVE', 'LAST SCHEDULE', 'AGE', ...(m[2] ? ['CONTAINERS', 'IMAGES', 'SELECTOR'] : [])], [...row, ...(m[2] ? ['payout', 'busybox:1.36', '<none>'] : [])]]);
        cjSeen(s, out); return out;
      }),
      rule(`describe ${CJ}(?:[ /]payout-batch)?`, s => { if (s.cluster.deleted) return notFound('cronjobs.batch', 'payout-batch'); const out = cjDescribeCron(s.cluster); cjSeen(s, out); return out; }),
      rule(`get ${CJ_JOB}(?:[ /](payout-batch-\\d+))?`, (s, m) => {
        const c = s.cluster, rows = cjJobRows(c).filter(j => !m[1] || j.name === m[1]);
        if (m[1] && !rows.length) return notFound('jobs.batch', m[1]);
        if (!rows.length) return 'No resources found in payments namespace.';
        const out = tbl([['NAME', 'STATUS', 'COMPLETIONS', 'DURATION', 'AGE'], ...rows.map(j => [j.name, j.status, j.status === 'Complete' ? '1/1' : '0/1',
          cjAge((j.status === 'Complete' ? j.end : c.t) - j.start), cjAge(c.t - j.start)])]);
        cjSeen(s, out); return out;
      }),
      rule(`describe ${CJ_JOB}(?:[ /](payout-batch-\\d+))?`, (s, m) => {
        const c = s.cluster, rows = cjJobRows(c).filter(j => !m[1] || j.name === m[1]);
        if (m[1] && !rows.length) return notFound('jobs.batch', m[1]);
        if (!rows.length) return 'No resources found in payments namespace.';
        const out = rows.map(j => cjDescribeJob(c, j)).join('\n\n\n'); cjSeen(s, out); return out;
      }),
      rule('get (?:pods?|po)( -o wide)?', (s, m) => {
        const rows = cjPodRows(s.cluster);
        const out = tbl([['NAME', 'READY', 'STATUS', 'RESTARTS', 'AGE', ...(m[1] ? ['IP', 'NODE', 'NOMINATED NODE', 'READINESS GATES'] : [])],
          ...rows.map(p => [p.name, p.ready, p.status, 0, p.age, ...(m[1] ? [p.ip, p.node, '<none>', '<none>'] : [])])]);
        cjSeen(s, out); return out;
      }),
      rule('logs (?:deploy(?:ment)?/ledger-db|(?:pod/)?' + CJ_LEDGER_POD + ')((?: --tail[ =]\\d+)*)', (s, m) => {
        const out = tailOf(['ledger-db ready: pending batch 812', ...s.cluster.ledger.log.map(e => e.line)].join('\n'), m);
        cjSeen(s, out); return out;
      }),
      rule('logs (?:job/|pod/)?(payout-batch-[\\w-]+)((?: --tail[ =]\\d+)*)', (s, m) => {
        const c = s.cluster, j = cjFind(c, m[1].replace(/^job\//, ''));
        if (!j) return notFound(/^payout-batch-\d+$/.test(m[1]) ? 'jobs.batch' : 'pods', m[1]);
        if (j.podGone) return m[1] === j.pod ? notFound('pods', j.pod) : { unscripted: 'logs (Job ka Pod deadline ne hata diya)' };
        const out = tailOf(`batch ${j.batch}: payout shuru (${j.pod})` + (j.paid ? `\nbatch ${j.batch}: bank ko bhej diya` : ''), m);
        cjSeen(s, out); return out;
      }),
      eventView(c => [...c.events].sort((a, b) => a.t - b.t).map(e => [cjAge(c.t - e.t), e.type, e.reason, e.object, e.msg])
        .concat(c.skips.length ? [[cjAge(c.t - c.skips[c.skips.length - 1]), 'Normal', 'JobAlreadyActive', 'cronjob/payout-batch', 'Not starting job because prior execution is running and concurrency policy is Forbid']] : []), cjSeen),
    ],
    writes: install => [
      patchRule(CJ, 'payout-batch', install),
      rule(`delete ${CJ_JOB}[ /](payout-batch-\\d+)`, (s, m) => {
        const c = s.cluster, j = c.jobs.find(x => x.name === m[1]);
        if (!j) return notFound('jobs.batch', m[1]);
        cjDrop(c, j, c.t, 'user'); changed(s);
        return `job.batch "${m[1]}" deleted from payments namespace`;
      }),
      rule(`delete ${CJ}[ /]payout-batch`, s => {
        const c = s.cluster; if (c.deleted) return notFound('cronjobs.batch', 'payout-batch');
        c.deleted = true; c.recreated = true; c.jobs.filter(j => !j.manual).forEach(j => cjDrop(c, j, c.t, 'gc')); changed(s);
        return 'cronjob.batch "payout-batch" deleted from payments namespace';
      }),
      rule('create job ([a-z0-9][a-z0-9-]*) --from[ =]cronjob/payout-batch', (s, m) => {
        const c = s.cluster; if (c.deleted) return notFound('cronjobs.batch', 'payout-batch');
        if (c.jobs.some(j => j.name === m[1])) return bad(`error: failed to create job: jobs.batch "${m[1]}" already exists`);
        cjStart(c, c.t, m[1], true); changed(s); return 'job.batch/' + m[1] + ' created';
      }),
    ],
    goal: 'Ek batch ka paisa ek hi baar jaaye, chahe bank kitna bhi slow ho. payout-batch CronJob ko delete ya suspend mat karo: payouts chalte rehne chahiye. File payout-batch.yaml hai. Samay aage badhane ke liye: sleep 200.',
    tasks: [seen('Finance bolta hai paisa do baar gaya. ledger-db ke logs mein dekho: kaunsa batch, kis Pod se?', 'double'),
      seen('Ek batch do Jobs ne kaise uthaya? Jobs ki list aur CronJob ki Concurrency Policy dekho.', 'overlap'),
      after('CronJob ko ek-ek karke chalao. Phir samay aage badhao (sleep 200) aur ledger ke logs dekho: naya batch pay hua, aur koi naya DOUBLE PAY nahi.', 'done', cjOK)],
    solution: ['kubectl logs deploy/ledger-db', 'kubectl get jobs', 'kubectl logs job/payout-batch-29946351', 'kubectl logs job/payout-batch-29946352', 'kubectl describe cronjob payout-batch',
      edit(cjFile, 'concurrencyPolicy: Allow', 'concurrencyPolicy: Forbid'), 'kubectl apply -f payout-batch.yaml', 'sleep 200', 'kubectl get jobs', 'kubectl logs deploy/ledger-db'],
    why: ['ledger-db: batch 812 do baar pay hua. Pehle ek Pod ne, phir doosre ne.',
      'Do Jobs ek saath Running. Har Job ~93s chalta hai, par naya Job har 60s aata hai.',
      'Job ...51 ne batch 813 uthaya.',
      'Job ...52 ne bhi 813 uthaya: ...51 abhi bank ko bhej hi raha tha, toh 813 abhi pending tha.',
      'Concurrency Policy: Allow. Pichhla Job chal raha ho, tab bhi naya Job shuru ho jaata hai.',
      'Forbid: pichhla Job chal raha ho toh naya Job ruk kar intezaar karta hai (JobAlreadyActive). Pichhla khatam, tab naya. Replace nahi: woh chalte Job ko maar deta hai, aur 90s wala Job kabhi poora nahi hota.',
      'CronJob ki nayi template. Jo Job pehle se chal raha hai (...52), woh nahi rukta: woh 813 phir bhi dobara bhejega. Use rokna ho toh fix ke turant baad uska Job delete karo.',
      'Samay aage. Ab ek waqt par ek hi Job.',
      'Kabhi do Jobs saath Running nahi. Job ...53 der se shuru hua: ...52 ke khatam hote hi. Minute 54 ka Job bana hi nahi: jab tak raasta khula, minute 55 aa chuka tha.',
      'Naya batch 814 ek hi baar pay hua.'],
    hints: ['ledger-db ke logs mein DOUBLE PAY wali line padho: do alag Pods ne ek hi batch bheja. Phir kubectl get jobs: kitne Jobs ek saath Running hain? Har Job kitni der chalta hai?',
      'Job 90s se zyada chalta hai, par CronJob har minute naya Job bhejta hai. Concurrency Policy Allow hai, isliye dono saath chalte hain aur ek hi pending batch uthate hain. File mein concurrencyPolicy: Forbid karo, apply karo, phir sleep 200 aur ledger ke logs dekho.'],
    cause: 'payout-batch CronJob har minute ek Job chalata hai. Job pending batch padhta hai, bank ko bhejta hai, phir ledger mein "paid" likhta hai. Aam din bank 20s leta hai, toh Jobs kabhi takrate nahi. Aaj raat bank slow hai: ek Job ~93s chalta hai. Concurrency Policy Allow hai, isliye pichhla Job khatam hone se pehle naya Job aa jaata hai. Naye Job ko bhi wahi batch pending dikhta hai (pichhle ne abhi "paid" likha nahi). Dono bank ko bhejte hain: ek batch, do baar paisa.',
    successText: 'Ab ek waqt par ek hi payout Job chalta hai. Bank slow ho toh agla Job der se chalta hai (kabhi ek minute chhoot bhi jaata hai), par paisa do baar nahi jaata.<br>Agli baar: jo CronJob paisa ya data badalta hai, use concurrencyPolicy: Forbid do. Default Allow hai. Aur Replace se bacho: woh chalte Job ko beech mein maar deta hai. Sabse pakka: Job khud bhi check kare ki batch pehle se paid toh nahi (idempotent).',
  });
  // ───────────────────────── 35. inc-ephemeral-evict ─────────────────────────
  const evFile = 'receipt-api.yaml';
  const evSource = `apiVersion: apps/v1
kind: Deployment
metadata:
  name: receipt-api
  namespace: payments
spec:
  replicas: 2
  selector:
    matchLabels:
      app: receipt-api
  template:
    metadata:
      labels:
        app: receipt-api
    spec:
      containers:
      - name: api
        image: python:3.12-alpine
        command: ["python", "-c"]
        args:
        - |
          import http.server, os, threading, time
          dest = os.environ.get("LOG_FILE", "/var/log/receipt/app.log")
          if dest != "/dev/stdout": os.makedirs(os.path.dirname(dest), exist_ok=True)
          print("receipt-api v3: port 8080, logs ->", dest, flush=True)
          def logger():
              f = open(dest, "a"); n = 0
              while True:
                  n += 1
                  f.write("DEBUG receipt=%08d pdf ready, payload=%s\\n" % (n, "x" * 400))
                  if n % 2000 == 0: f.flush(); time.sleep(0.5)
          threading.Thread(target=logger, daemon=True).start()
          class H(http.server.BaseHTTPRequestHandler):
              def do_GET(self):
                  self.send_response(200); self.end_headers(); self.wfile.write(b"receipt ok\\n")
              def log_message(self, *a): pass
          http.server.HTTPServer(("", 8080), H).serve_forever()
        ports:
        - name: http
          containerPort: 8080
        readinessProbe:
          tcpSocket:
            port: 8080
          periodSeconds: 2
        # Platform team ka rule: har container apni disk (ephemeral-storage) ki had likhe.
        resources:
          requests:
            memory: 64Mi
            ephemeral-storage: 50Mi
          limits:
            memory: 128Mi
            ephemeral-storage: 100Mi
`;
  /* Samay (kind out-e, cap54): file ~1.6 MiB/s badhti hai (100.4M 63s par). 100Mi par Pod 65s/72s mein Evicted.
     Evicted Pod: STATUS Error (Evicted nahi!), RESTARTS 0, Failed hi rehta hai. ReplicaSet ~2s baad naya Pod.
     Logs stdout par: 3 minute tak koi eviction nahi (kubelet container logs rotate karta hai, ~30MB). */
  const EV_RATE = 1.6, EV_RS0 = 'receipt-api-86b47bfb58', EV_RS_FIX = 'receipt-api-78d5bf855c', EV_T0 = -240;
  const EV_SFX = ['d9sjn', 'sftzb', 'ck9ff', 'df7cx'];
  const EV_BASE = Date.UTC(2026, 11, 9, 2, 14, 0) / 1000;   // t=0 = 02:14:00Z
  const evRFC = t => cjRFC(CJ_T0 + (t + EV_BASE - CJ_M0 * 60));
  const evMi = q => { const m = String(q ?? '').match(/^(\d+(?:\.\d+)?)(Ki|Mi|Gi|Ti|k|K|M|G|T)?$/); if (!m) return null;
    const n = Number(m[1]), u = { Ki: 1 / 1024, Mi: 1, Gi: 1024, Ti: 1048576, k: 1000 / 1048576, K: 1000 / 1048576, M: 1e6 / 1048576, G: 1e9 / 1048576, T: 1e12 / 1048576 }[m[2]] ?? 1 / 1048576; return n * u; };
  // Spec se: logs kahan jaate hain, disk ki had kya hai, aur Pod kab Evicted hoga.
  function evMode(spec) {
    const ctr = spec.containers[0], env = Object.fromEntries((ctr.env || []).map(e => [e.name, e.value]));
    const dest = env.LOG_FILE ?? '/var/log/receipt/app.log', lim = ctr.resources?.limits?.['ephemeral-storage'];
    const stdout = /^\/dev\/(stdout|stderr)$|^\/proc\/(self|1)\/fd\/[12]$/.test(dest), devnull = dest === '/dev/null';
    const mount = (ctr.volumeMounts || []).find(m => (dest + '/').startsWith(m.mountPath.replace(/\/?$/, '/')));
    const vol = mount && (spec.volumes || []).find(v => v.name === mount.name);
    const odd = vol && (!vol.emptyDir ? 'logs ek non-emptyDir volume par' : vol.emptyDir.medium === 'Memory' ? 'emptyDir medium: Memory (RAM wali volume)' : '');
    return { dest, stdout, devnull, lim, limMi: lim ? evMi(lim) : null, vol, sizeMi: vol?.emptyDir?.sizeLimit ? evMi(vol.emptyDir.sizeLimit) : null, odd, grows: !stdout && !devnull };
  }
  // Pehle kaunsi had tootegi: emptyDir ki sizeLimit ya Pod ki kul limit.
  function evPlan(spec, slot) {
    const m = evMode(spec); if (!m.grows || m.odd) return null;
    const opts = [];
    if (m.sizeMi != null) opts.push([m.sizeMi, `Usage of EmptyDir volume "${m.vol.name}" exceeds the limit "${m.vol.emptyDir.sizeLimit}". `]);
    if (m.limMi != null) opts.push([m.limMi, `Pod ephemeral local storage usage exceeds the total limit of containers ${m.lim}. `]);
    if (!opts.length) return null;
    const [mi, msg] = opts.sort((a, b) => a[0] - b[0])[0];
    return { after: Math.round(mi / EV_RATE) + (slot ? 10 : 3), msg };
  }
  const evSpecOf = (c, p) => c.specs[p.rs];
  function evBorn(c, rs, slot, t) {
    const n = c.made++, name = rs + '-' + (rs === EV_RS0 && EV_SFX[n] ? EV_SFX[n] : podSuffix(rs + '/' + n));
    const p = { name, rs, slot, born: t, node: slot ? 'gurukul-worker2' : 'gurukul-worker', ip: slot ? '10.244.2.' + (238 + n) : '10.244.1.' + (195 + n), labels: { app: 'receipt-api' } };
    const plan = evPlan(c.specs[rs], slot); if (plan) { p.evictAt = t + plan.after; p.msg = plan.msg; }
    c.pods.push(p); c.events.push({ t, type: 'Normal', reason: 'SuccessfulCreate', object: 'replicaset/' + rs, msg: 'Created pod: ' + name });
    return p;
  }
  // Ek-ek second aage: Pods Evicted, ReplicaSet naye Pods banata hai.
  function evAdvance(c, to) {
    for (let t = c.t + 1; t <= to; t++) {
      for (const p of c.pods) if (!p.failed && p.evictAt === t) {
        p.failed = true; p.endedAt = t;
        if (p.rs === c.rs) c.queue.push({ at: t + 2, slot: p.slot });
      }
      for (const q of c.queue.filter(x => x.at === t)) evBorn(c, c.rs, q.slot, t);
      c.queue = c.queue.filter(x => x.at > t);
    }
    c.t = Math.max(c.t, to); evRefresh(c);
  }
  // kubectl wale fields (READY, STATUS, AGE) samay ke hisaab se.
  function evRefresh(c) {
    for (const p of c.pods) {
      const age = c.t - p.born;
      Object.assign(p, { age: cjAge(age), restarts: 0, phase: p.failed ? 'Failed' : 'Running', status: p.failed ? 'Error' : 'Running', ready: !p.failed && age >= 3 ? '1/1' : '0/1' });
    }
    c.pods.sort((a, b) => a.name < b.name ? -1 : 1);
  }
  const evLive = c => c.pods.filter(p => !p.failed && p.rs === c.rs);
  function evSync(c, verb) {
    if (verb === 'initial') return;
    const spec = podSpec(c.manifest), key = canon(spec) + '|' + (verb === 'restart' ? ++c.restarts : c.restarts);
    const want = c.manifest.spec.replicas ?? 2;
    if (key !== c.key) {
      // Naya template: naya ReplicaSet. Apply + rollout ~6s. Purane chalte Pods band; Failed Pods list mein rehte hain.
      c.key = key; c.rev++;
      const rs = key === EV_FIX_KEY ? EV_RS_FIX : key === EV_KEY0 ? EV_RS0 : 'receipt-api-' + rsHash(key).slice(0, 10);
      const t = c.t, old = c.rs, had = evLive(c).length;
      if (!c.specs[rs]) { c.specs[rs] = KG.cloneCluster(spec); c.rsBorn[rs] = t; }
      c.oldRS = old; c.rs = rs; c.fresh = true; c.queue = [];
      c.pods = c.pods.filter(p => p.failed);
      c.t += 6;
      for (let i = 0; i < want; i++) evBorn(c, rs, i % 2, t + 3 * i);
      // maxSurge 1, maxUnavailable 0: ek naya, ek purana kam, phir doosra (kubectl describe deploy ke 4 events)
      const sc = (at, msg) => c.events.push({ t: at, type: 'Normal', reason: 'ScalingReplicaSet', object: 'deployment/receipt-api', msg });
      sc(t, `Scaled up replica set ${rs} from 0 to 1`); if (had) sc(t + 3, `Scaled down replica set ${old} from ${had} to ${had - 1}`);
      sc(t + 3, `Scaled up replica set ${rs} from 1 to ${want}`); if (had > 1) sc(t + 6, `Scaled down replica set ${old} from ${had - 1} to 0`);
      c.fixAt = evMode(spec).stdout ? t : null;
      for (const p of c.pods) if (p.rs === rs && p.evictAt != null && p.evictAt <= c.t) { p.failed = true; p.endedAt = p.evictAt; }
    } else {
      const live = evLive(c);
      live.slice(want).forEach(p => { c.pods.splice(c.pods.indexOf(p), 1); });
      for (let i = live.length; i < want; i++) evBorn(c, c.rs, i % 2, c.t);
    }
    evRefresh(c);
  }
  const EV_KEY0 = canon(podSpec(KG.yaml.parse(evSource))) + '|0';
  const EV_FIX_KEY = (() => { const d = KG.yaml.parse(evSource), ctr = podSpec(d).containers[0]; ctr.env = [{ name: 'LOG_FILE', value: '/dev/stdout' }]; return canon(podSpec(d)) + '|0'; })();
  function evNew() {
    const spec = podSpec(KG.yaml.parse(evSource));
    const c = { t: EV_T0, made: 0, rev: 1, restarts: 0, key: EV_KEY0, rs: EV_RS0, oldRS: null, specs: { [EV_RS0]: spec }, rsBorn: { [EV_RS0]: EV_T0 }, pods: [], queue: [], events: [], fixAt: null };
    evBorn(c, EV_RS0, 0, EV_T0); evBorn(c, EV_RS0, 1, EV_T0);
    c.events.push({ t: EV_T0, type: 'Normal', reason: 'ScalingReplicaSet', object: 'deployment/receipt-api', msg: `Scaled up replica set ${EV_RS0} from 0 to 2` });
    evAdvance(c, 0); return c;
  }
  // Theek: logs stdout par, disk ki had wahi, aur fix ke baad 100s+ tak naye Pods mein koi Evicted nahi.
  const evOK = c => {
    const m = evMode(podSpec(c.manifest));
    return !c.deleted && m.stdout && m.limMi != null && c.fixAt != null && c.t - c.fixAt >= 100 && evLive(c).length >= 2
      && !c.pods.some(p => p.rs === c.rs && p.failed);
  };
  const evSeen = (s, out) => {
    if (/Reason:\s+Evicted|\bEvicted\b\s+pod\/|Warning\s+Evicted\b/.test(out)) record(s, 'evicted', out);
    if (evOK(s.cluster) && /receipt-api-\S+\s+1\/1\s+Running/.test(out)) record(s, 'done', out);
  };
  const evOdd = c => evMode(podSpec(c.manifest)).odd;
  // Pod ke events (describe) — kind out-e "describe evicted".
  function evPodEvents(c, p) {
    const spec = evSpecOf(c, p), age = cjAge(c.t - p.born);
    const ev = [...podEvents(p.name, p.node, spec, { age, started: age }),
      ['Warning', 'Unhealthy', age, 'kubelet', `spec.containers{api}: Readiness probe failed: dial tcp ${p.ip}:8080: connect: connection refused`]];
    if (p.failed) ev.push(['Warning', 'Evicted', cjAge(c.t - p.endedAt), 'kubelet', p.msg.trim()], ['Normal', 'Killing', cjAge(c.t - p.endedAt), 'kubelet', 'spec.containers{api}: Stopping container api']);
    return ev;
  }
  function evAllEvents(c) {
    const rows = [...c.events];
    for (const p of c.pods.concat(c.gone || [])) {
      rows.push({ t: p.born, type: 'Normal', reason: 'Scheduled', object: 'pod/' + p.name, msg: `Successfully assigned payments/${p.name} to ${p.node}` },
        ...[['Pulled', 'Container image "python:3.12-alpine" already present on machine and can be accessed by the pod'], ['Created', 'Container created'], ['Started', 'Container started']]
          .map(([reason, msg]) => ({ t: p.born + 1, type: 'Normal', reason, object: 'pod/' + p.name, msg })),
        { t: p.born + 1, type: 'Warning', reason: 'Unhealthy', object: 'pod/' + p.name, msg: `Readiness probe failed: dial tcp ${p.ip}:8080: connect: connection refused` });
      if (p.failed) rows.push({ t: p.endedAt, type: 'Warning', reason: 'Evicted', object: 'pod/' + p.name, msg: p.msg.trim() },
        { t: p.endedAt, type: 'Normal', reason: 'Killing', object: 'pod/' + p.name, msg: 'Stopping container api' });
    }
    return rows.filter(r => r.t <= c.t).sort((a, b) => a.t - b.t).map(r => [cjAge(c.t - r.t), r.type, r.reason, r.object, r.msg]);
  }
  // kubectl logs deploy/... : sabse purana chalta (Ready) Pod. Ek se zyada Pods hon toh "Found N pods" (kind lab 52).
  const evPick = c => { const live = c.pods.filter(p => !p.failed).sort((a, b) => a.born - b.born); return live.find(p => p.ready === '1/1') || live[0]; };
  function evPod(s, ref) {
    const c = s.cluster;
    if (/^deploy/.test(ref)) { if (c.deleted) return { err: notFound('deployments.apps', 'receipt-api') }; const p = evPick(c); return p ? { p, found: c.pods.length > 1 ? `Found ${c.pods.length} pods, using pod/${p.name}\n` : '' } : { err: bad('error: timed out waiting for the condition') }; }
    const p = c.pods.find(x => x.name === ref.replace(/^pod\//, ''));
    return p ? { p, found: '' } : { err: notFound('pods', ref.replace(/^pod\//, '')) };
  }
  const evDu = (c, p) => { const mb = (c.t - p.born) * EV_RATE; return mb < 10 ? mb.toFixed(1) + 'M' : mb < 1024 ? mb.toFixed(1) + 'M' : (mb / 1024).toFixed(1) + 'G'; };
  const EV_POD = '(?:pod/)?(receipt-api-[\\w-]+)|deploy(?:ment)?/receipt-api';
  const evMission = controllerMission({
    file: evFile, source: evSource, nodeAge: '42d',
    strict: true, names: c => [...c.pods.map(p => p.name), EV_RS0, c.rs, 'receipt-api'],
    strictTypes: 'pods?|po|deploy|deployments?|rs|replicasets?|all',
    cluster: evNew(),
    sync: evSync,
    status: c => { const ok = evLive(c).filter(p => p.ready === '1/1').length; return { readyReplicas: ok, availableReplicas: ok, updatedReplicas: evLive(c).length }; },
    age: c => cjAge(c.t - EV_T0),
    specFor: (c, p) => evSpecOf(c, p),
    podStatus: (c, p) => p.failed ? { reason: 'Evicted', message: p.msg, containerStatuses: [{ name: 'api', ready: false, restartCount: 0, started: false,
      state: { terminated: { exitCode: 137, reason: 'Error' } } }] } : { containerStatuses: [{ name: 'api', ready: p.ready === '1/1', restartCount: 0, started: true, state: { running: {} } }] },
    podOptions: (c, p) => ({ owner: 'ReplicaSet/' + p.rs, started: evRFC(p.born), stateStarted: evRFC(p.born), events: evPodEvents(c, p),
      ...(p.failed ? { phase: 'Failed', reason: 'Evicted', message: p.msg, readyToStart: false,
        state: ['    State:\tTerminated', '      Reason:\tError', '      Exit Code:\t137', '      Started:\t' + evRFC(p.born), '      Finished:\t' + evRFC(p.endedAt)] } : {}) }),
    podEvidence: evSeen,
    podUnavailable: c => evOdd(c) ? { unscripted: evOdd(c) } : null,
    describe: (d, c) => {
      const live = evLive(c), ok = live.filter(p => p.ready === '1/1').length;
      return describeDeploy(d, { created: evRFC(EV_T0), revision: c.rev, newRS: c.rs, newCount: `${live.length}/${c.manifest.spec.replicas ?? 2}`,
        oldRS: c.oldRS && c.oldRS !== c.rs ? c.oldRS + ' (0/0 replicas created)' : '<none>',
        status: { updated: live.length, total: live.length, available: ok, unavailable: Math.max(0, (c.manifest.spec.replicas ?? 2) - ok) },
        events: c.events.filter(e => e.object === 'deployment/receipt-api').map(e => ['Normal', e.reason, cjAge(c.t - e.t), 'deployment-controller', e.msg]) });
    },
    reads: [
      { re: /^sleep (\d+)(s|m)?$/, out: (s, m) => { const n = Number(m[1]) * (m[2] === 'm' ? 60 : 1);
        if (n > 900) return { unscripted: 'sleep (15 minute se zyada)' }; evAdvance(s.cluster, s.cluster.t + n); return ''; } },
      rolloutView(dep, 'receipt-api', c => ({ lines: 'deployment "receipt-api" successfully rolled out',
        progress: !c.fresh ? undefined : (c.fresh = false) || 'Waiting for deployment "receipt-api" rollout to finish: 1 out of 2 new replicas have been updated...\nWaiting for deployment "receipt-api" rollout to finish: 1 old replicas are pending termination...' })),
      rule('get (?:rs|replicasets?(?:\\.apps)?)', s => {
        const c = s.cluster, sets = Object.keys(c.specs).sort();
        return tbl([['NAME', 'DESIRED', 'CURRENT', 'READY', 'AGE'], ...sets.map(rs => { const live = c.pods.filter(p => p.rs === rs && !p.failed), cur = rs === c.rs;
          return [rs, cur ? c.manifest.spec.replicas ?? 2 : 0, cur ? live.length : 0, cur ? live.filter(p => p.ready === '1/1').length : 0, cjAge(c.t - c.rsBorn[rs])]; })]);
      }),
      rule(`logs (${EV_POD})((?: --previous| -p| --tail[ =]\\d+)*)`, (s, m) => {
        const c = s.cluster; if (evOdd(c)) return { unscripted: evOdd(c) };
        const r = evPod(s, m[1]); if (r.err) return r.err;
        const p = r.p, opts = m[3] || '';
        if (/--previous|-p\b/.test(opts)) return bad(`Error from server (BadRequest): previous terminated container "api" in pod "${p.name}" not found`);
        if (p.failed) return r.found + `unable to retrieve container logs for containerd://${execId(p.name + 'api')}`;
        const mode = evMode(evSpecOf(c, p)), head = `receipt-api v3: port 8080, logs -> ${mode.dest}`;
        let out;
        if (!mode.stdout) out = head;
        else {
          // stdout par har second ~3940 lines; kubelet purani files rotate kar deta hai (kind out-e "logs after fix tail")
          const tail = Number(opts.match(/--tail[ =](\d+)/)?.[1]);
          if (!Number.isFinite(tail)) return { unscripted: 'logs bina --tail (yahan har second hazaaron lines aati hain; --tail=3 lagao)' };
          const last = Math.round((c.t - p.born) * 3940);
          out = Array.from({ length: Math.min(tail, 20) }, (_, i) => `DEBUG receipt=${String(last - Math.min(tail, 20) + 1 + i).padStart(8, '0')} pdf ready, payload=${'x'.repeat(400)}`).join('\n');
        }
        if (/logs -> \/var\/log/.test(out)) record(s, 'growing', out);
        return r.found + tailOf(out, m);
      }),
      rule(`exec (${EV_POD})(?: -it| -i| -t)* -- (.+)`, (s, m) => {
        const c = s.cluster; if (evOdd(c)) return { unscripted: evOdd(c) };
        const r = evPod(s, m[1]); if (r.err) return r.err;
        const p = r.p, cmd = m[3].trim();
        if (p.failed) return bad('error: cannot exec into a container in a completed pod; current phase is Failed');
        const du = cmd.match(/^du -sh (\/var\/log\/receipt\/?|\/var\/log\/receipt\/app\.log|\/var\/log\/?)$/);
        if (du) {
          const mode = evMode(evSpecOf(c, p));
          if (!mode.grows || !mode.dest.startsWith('/var/log/')) return du[1].startsWith('/var/log/receipt') ? bad(`du: ${du[1]}: No such file or directory\ncommand terminated with exit code 1`) : '4.0K\t' + du[1];
          const out = evDu(c, p) + '\t' + du[1]; record(s, 'growing', out); return out;
        }
        // Node ki disk (overlay) — asli numbers aapke node ke hote hain; yahan ek aam node.
        if (/^df -h \/$/.test(cmd)) return 'Filesystem                Size      Used Available Use% Mounted on\noverlay                  97.9G     22.6G     70.3G  24% /';
        return { unscripted: 'exec ' + cmd.split(' ')[0] + ' (yahan du -sh /var/log/receipt ya df -h / chalta hai)' };
      }),
      eventView(evAllEvents, evSeen),
    ],
    writes: () => [
      rule('delete (?:pods?|po) --field-selector[ =]status\\.phase(?:=|==)Failed(?: -l app=receipt-api)?', s => {
        const c = s.cluster, gone = c.pods.filter(p => p.failed);
        if (!gone.length) return 'No resources found';
        c.pods = c.pods.filter(p => !p.failed); (c.gone ||= []).push(...gone); changed(s);
        return gone.map(p => `pod "${p.name}" deleted from payments namespace`).join('\n');
      }),
      rule('delete (?:pods?|po)((?:[ /]receipt-api-[\\w-]+)+)', (s, m) => {
        const c = s.cluster, names = m[1].trim().split(/[ /]+/), out = [];
        for (const n of names) {
          const p = c.pods.find(x => x.name === n);
          if (!p) { out.push(`Error from server (NotFound): pods "${n}" not found`); continue; }
          c.pods.splice(c.pods.indexOf(p), 1); (c.gone ||= []).push(p);
          if (!p.failed && p.rs === c.rs) evBorn(c, c.rs, p.slot, c.t);
          out.push(`pod "${n}" deleted from payments namespace`);
        }
        changed(s); evRefresh(c); return out.join('\n');
      }),
    ],
    goal: 'receipt-api ke Pods baar-baar band ho rahe hain. Unhe stable chalao: 2 Pods, 2 minute tak koi naya Error nahi. ephemeral-storage ki limit platform team ka rule hai: use mat hatao. File receipt-api.yaml hai. Samay aage badhane ke liye: sleep 120.',
    tasks: [seen('Pods kyun gaye? Kisi Error wale Pod ko describe karo: Status, Reason, Message.', 'evicted'),
      seen('Disk kaun bhar raha hai? Chalte Pod ke andar dekho (du), ya app ke logs.', 'growing'),
      after('Logs ko file se hata kar stdout par bhejo, limit wahi rakho. Phir sleep 120 aur Pods dekho: koi naya Error nahi.', 'done', evOK)],
    solution: ['kubectl get pods', 'kubectl describe pod receipt-api-86b47bfb58-d9sjn', 'kubectl logs deploy/receipt-api', 'kubectl exec deploy/receipt-api -- du -sh /var/log/receipt',
      'sleep 20', 'kubectl exec deploy/receipt-api -- du -sh /var/log/receipt',
      edit(evFile, '        ports:\n', '        env:\n        - name: LOG_FILE\n          value: /dev/stdout\n        ports:\n'), 'kubectl apply -f receipt-api.yaml',
      'kubectl rollout status deploy/receipt-api', 'sleep 120', 'kubectl get pods'],
    why: ['6 Pods Error, 2 Running. RESTARTS 0: container restart nahi ho raha, Pod hi badal raha hai. Chalte Pods bhi 1 minute se kam purane.',
      'Status Failed, Reason Evicted: "Pod ephemeral local storage usage exceeds the total limit of containers 100Mi." Memory nahi, disk. Kubelet ne Pod nikaala (Exit Code 137).',
      'Sirf ek line: logs -> /var/log/receipt/app.log. Baaki saare logs file mein ja rahe hain, container ki apni disk par.',
      'Pod ~36s purana, aur /var/log/receipt ~57M.',
      'Samay aage.',
      '20s mein ~32M aur. Yaani ~1.6M har second: 100Mi ki had ~1 minute mein.',
      'env LOG_FILE=/dev/stdout. Ab logs file mein nahi, stdout par. Limit wahi 100Mi.',
      'Naya template, naya ReplicaSet.',
      'Naye Pods chal gaye.',
      'Samay aage: 2 minute.',
      'Naye Pods 2 minute se zyada Running, koi naya Error nahi. Kubelet stdout wale logs ko rotate karta hai (purani files kaat-ta hai), toh disk ek had mein rehti hai. Purane Error Pods sirf record hain; chaaho toh delete karo.'],
    hints: ['STATUS Error hai, par RESTARTS 0. Matlab container restart nahi hua, Pod hi gaya. Kisi Error wale Pod ko describe karo: Status, Reason aur Message padho.',
      'Message bolta hai: ephemeral local storage 100Mi se zyada. Chalte Pod mein dekho kya bhar raha hai: kubectl exec deploy/receipt-api -- du -sh /var/log/receipt (thodi der baad dobara). App ke code mein LOG_FILE dekho. File mein env LOG_FILE=/dev/stdout likho, apply karo, phir sleep 120.'],
    cause: 'receipt-api har receipt ki DEBUG line ek file (/var/log/receipt/app.log) mein likhta hai. Yeh file container ki apni disk (writable layer) par hai, jo node ki disk se aati hai. Platform team ne har container ki disk ki had (ephemeral-storage limit) 100Mi rakhi hai. File ~1.6MB har second badhti hai, toh ~1 minute mein had paar. Kubelet Pod ko Evict kar deta hai (node se nikaal deta hai). ReplicaSet naya Pod banata hai, aur wahi kahani phir se. Evicted Pod restart nahi hota: Failed hi rehta hai, aur STATUS mein Error dikhta hai.',
    successText: 'Ab logs stdout par hain. Kubelet container ke logs ko rotate karta hai, toh disk ek had mein rehti hai. Limit wahi 100Mi.<br>Agli baar: STATUS Error aur RESTARTS 0? describe karo. Reason Evicted ho toh Message batata hai kya bhara: disk, emptyDir ya memory. Container ke andar file mein logs mat likho; stdout par likho.',
  });
  // ───────────────────────── 36. inc-port-rename ─────────────────────────
  const prFile = 'pay-api.yaml', prSvcFile = 'pay-api-svc.yaml';
  const prDeploy = ver => `apiVersion: apps/v1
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
      - name: api
        image: python:3.12-alpine
        command: ["python", "-c"]
        args:
        - |
          import http.server, os, threading
          V = os.environ["VERSION"]
          class A(http.server.BaseHTTPRequestHandler):
              def do_GET(self):
                  self.send_response(200); self.end_headers(); self.wfile.write(("pay-api " + V + " ok\\n").encode())
              def log_message(self, *a): pass
          class M(http.server.BaseHTTPRequestHandler):
              def do_GET(self):
                  self.send_response(200); self.end_headers(); self.wfile.write(b"up 1\\n")
              def log_message(self, *a): pass
          threading.Thread(target=http.server.HTTPServer(("", 9090), M).serve_forever, daemon=True).start()
          print("pay-api", V, "api :8080, metrics :9090", flush=True)
          http.server.HTTPServer(("", 8080), A).serve_forever()
        env:
        - name: VERSION
          value: ${ver}
        ports:
${ver === 'v2' ? '        # v2: platform ka naya style guide: HTTP port ka naam "web"\n' : ''}        - name: ${ver === 'v2' ? 'web' : 'http'}
          containerPort: 8080
        - name: metrics
          containerPort: 9090
        readinessProbe:
          httpGet:
            path: /
            port: 8080
          periodSeconds: 2
`;
  const prSource = prDeploy('v2');
  const prSvcSource = `apiVersion: v1
kind: Service
metadata:
  name: pay-api
  namespace: payments
spec:
  selector:
    app: pay-api
  ports:
  - name: api
    port: 80
    targetPort: http
  - name: metrics
    port: 9090
    targetPort: metrics
`;
  /* kind out-n (cap55): v2 ne container port "http" ka naam "web" kiya. Service targetPort: http → api port ke Endpoints khaali,
     metrics (9090) chalta rehta hai. curl exit 7 (Connection refused). Readiness port 8080 (number) par, isliye Pods Ready. */
  const PR_IP = '10.96.234.213', PR_RS1 = 'pay-api-57964c996c', PR_RS2 = 'pay-api-c88bd988d';
  const PR_V1 = podSpec(KG.yaml.parse(prDeploy('v1'))), PR_V2 = podSpec(KG.yaml.parse(prSource));
  const PR_CLIENT = { name: 'client', ready: '1/1', status: 'Running', restarts: 0, age: '41m', ip: '10.244.2.233', node: 'gurukul-worker2', labels: { run: 'client' }, side: true,
    spec: { containers: [{ name: 'client', image: 'curlimages/curl:8.11.1', command: ['sleep', 'infinity'] }] } };
  const prNum = ['4c854', 'kw5fn'];
  function prPods(c, rs, ages) {
    return [0, 1].map(i => ({ name: rs + '-' + (rs === PR_RS2 && c.gen === 0 ? prNum[i] : podSuffix(rs + '/' + c.gen + '/' + i)), rs, ready: '1/1', status: 'Running', restarts: 0,
      age: ages[i], ip: i ? '10.244.2.' + (235 + c.gen) : '10.244.1.' + (192 + c.gen), node: i ? 'gurukul-worker2' : 'gurukul-worker', labels: { app: 'pay-api' } }));
  }
  const prApps = c => c.pods.filter(p => !p.side);
  const prVer = c => podSpec(c.manifest).containers[0].env?.find(e => e.name === 'VERSION')?.value;
  // Service ka targetPort Pod mein kis number par jaata hai? (naam → Pod ke container port ka naam; na mile toh Pod us port ke Endpoints mein nahi)
  function prResolve(c, target) {
    if (typeof target === 'number' || /^\d+$/.test(String(target))) return Number(target);
    const ports = c.specs[prApps(c)[0]?.rs]?.containers?.[0]?.ports || [];
    return ports.find(p => p.name === target)?.containerPort ?? null;
  }
  const prPorts = c => (c.svc.spec.ports || []).map(p => ({ ...p, backend: prResolve(c, p.targetPort ?? p.port) }));
  // Endpoints ka kram: kind out-n mein metrics (9090) pehle, phir 8080
  const prEp = c => prPorts(c).filter(p => p.backend).sort((a, b) => b.backend - a.backend).flatMap(p => prApps(c).map(x => x.ip + ':' + p.backend));
  const prOK = c => { const ps = prPorts(c), api = ps.find(p => p.port === 80), met = ps.find(p => p.port === 9090);
    return !c.deleted && !c.svcGone && prVer(c) === 'v2' && api?.backend === 8080 && met?.backend === 9090 && prApps(c).length === 2; };
  const prSeen = (s, out) => {
    const c = s.cluster, api = prPorts(c).find(p => p.port === 80);
    if (!api?.backend && (/TargetPort:\s+\S+\/TCP\nEndpoints:\s*\n/.test(out) || /ENDPOINTS[\s\S]*:9090(?![\s\S]*:8080)/.test(out) || /^pay-api-\w+\s+IPv4\s+9090\s/m.test(out))) record(s, 'noep', out);
    if (/\(web\)|name: web\b|"name":"web"/.test(out)) record(s, 'portname', out);
  };
  const prEpTable = c => { const ep = prEp(c); return ep.length > 3 ? ep.slice(0, 3).join(',') + ` + ${ep.length - 3} more...` : ep.join(',') || '<none>'; };
  function prDescribeSvc(c) {
    const pad = (k, v) => (k + ':').padEnd(26) + v;
    return [pad('Name', 'pay-api'), pad('Namespace', 'payments'), pad('Labels', '<none>'), pad('Annotations', '<none>'), pad('Selector', 'app=pay-api'), pad('Type', 'ClusterIP'),
      pad('IP Family Policy', 'SingleStack'), pad('IP Families', 'IPv4'), pad('IP', PR_IP), pad('IPs', PR_IP),
      ...prPorts(c).flatMap(p => [pad('Port', `${p.name || '<unset>'}  ${p.port}/TCP`), pad('TargetPort', `${p.targetPort ?? p.port}/TCP`),
        pad('Endpoints', p.backend ? prApps(c).map(x => x.ip + ':' + p.backend).join(',') : '')]),
      pad('Session Affinity', 'None'), pad('Internal Traffic Policy', 'Cluster'), pad('Events', '<none>')].join('\n');
  }
  function prSvcYaml(c) {
    const sp = c.svc.spec, last = JSON.stringify({ apiVersion: 'v1', kind: 'Service', metadata: { annotations: {}, name: 'pay-api', namespace: 'payments' }, spec: sp });
    return ['apiVersion: v1', 'kind: Service', 'metadata:', '  annotations:', '    kubectl.kubernetes.io/last-applied-configuration: |', '      ' + last,
      '  creationTimestamp: "2026-11-06T10:12:41Z"', '  name: pay-api', '  namespace: payments', '  resourceVersion: "588824"', '  uid: 5a638fb0-55b0-4349-ac57-17468d187e19', 'spec:',
      `  clusterIP: ${PR_IP}`, '  clusterIPs:', `  - ${PR_IP}`, '  internalTrafficPolicy: Cluster', '  ipFamilies:', '  - IPv4', '  ipFamilyPolicy: SingleStack', '  ports:',
      ...sp.ports.flatMap(p => [`  - name: ${p.name}`, `    port: ${p.port}`, '    protocol: TCP', `    targetPort: ${p.targetPort ?? p.port}`]),
      '  selector:', '    app: pay-api', '  sessionAffinity: None', '  type: ClusterIP', 'status:', '  loadBalancer: {}'].join('\n');
  }
  // Service ka badlaav (file ya patch). Naam ka rule (IANA_SVC_NAME): kind out-n "apply svc invalid targetPort name".
  function prSetSvc(s, doc, verb) {
    const c = s.cluster;
    for (const [i, p] of (doc.spec?.ports || []).entries()) {
      const t = p.targetPort;
      if (typeof t === 'string' && !/^\d+$/.test(t)) {
        const why = t.length > 15 ? 'must be no more than 15 characters' : !/^[a-z0-9-]+$/.test(t) ? 'must contain only alpha-numeric characters (a-z, 0-9), and hyphens (-)'
          : !/[a-z]/.test(t) ? 'must contain at least one letter (a-z)' : /--/.test(t) ? 'must not contain consecutive hyphens' : /^-|-$/.test(t) ? 'must not begin or end with a hyphen' : '';
        if (why) return bad(`The Service "pay-api" is invalid: spec.ports[${i}].targetPort: Invalid value: ${JSON.stringify(t)}: ${why}`);
      }
      if (p.port == null) return bad(`The Service "pay-api" is invalid: spec.ports[${i}].port: Invalid value: 0: must be between 1 and 65535, inclusive`);
    }
    const created = c.svcGone;
    if (!created && canon(doc.spec) === canon(c.svc.spec)) return 'service/pay-api unchanged';
    c.svc = KG.cloneCluster(doc); c.svcGone = false; changed(s);
    return 'service/pay-api ' + (created ? 'created' : verb);
  }
  // kubectl patch svc: json (op/path), merge (poori list badalti hai), strategic (ports "port" se milte hain)
  function prPatchSvc(s, m) {
    const c = s.cluster; if (c.svcGone) return notFound('services', 'pay-api');
    const args = words(m[1]), flag = k => { const i = args.findIndex(x => x === k || x.startsWith(k + '=')); return i < 0 ? undefined : args[i].includes('=') ? args[i].split('=').slice(1).join('=') : args[i + 1]; };
    let patch; try { patch = JSON.parse(flag('-p') ?? flag('--patch')); } catch { return bad('error: unable to parse patch (JSON chahiye)'); }
    const type = flag('--type') || 'strategic', doc = KG.cloneCluster(c.svc);
    if (type === 'json') {
      for (const op of patch) {
        const keys = String(op.path || '').split('/').slice(1); const last = keys.pop();
        const parent = keys.reduce((o, k) => o?.[Array.isArray(o) ? Number(k) : k], doc);
        if (!parent || !['replace', 'add', 'remove'].includes(op.op)) return bad('The request is invalid: the server rejected our request due to an error in our request');
        const k = Array.isArray(parent) ? (last === '-' ? parent.length : Number(last)) : last;
        if (op.op === 'remove') Array.isArray(parent) ? parent.splice(k, 1) : delete parent[k];
        else if (op.op === 'add' && Array.isArray(parent)) parent.splice(k, 0, op.value); else parent[k] = op.value;
      }
    } else {
      const merge = (d, p) => { for (const [k, v] of Object.entries(p || {})) {
        if (k === 'ports' && Array.isArray(v) && type === 'strategic') { d.ports = d.ports || []; for (const item of v) { const at = d.ports.find(x => x.port === item.port); at ? Object.assign(at, item) : d.ports.push(item); } }
        else if (v && typeof v === 'object' && !Array.isArray(v)) { d[k] = d[k] && typeof d[k] === 'object' ? d[k] : {}; merge(d[k], v); } else if (v === null) delete d[k]; else d[k] = v; } };
      merge(doc, patch);
    }
    return prSetSvc(s, doc, 'patched');
  }
  function prSync(c, verb) {
    if (verb === 'initial') return;
    const spec = podSpec(c.manifest), key = canon(spec) + '|' + (verb === 'restart' ? ++c.restarts : c.restarts);
    if (key === c.key) return;
    c.key = key; c.gen++; c.rev++;
    const rs = key === canon(PR_V2) + '|0' ? PR_RS2 : key === canon(PR_V1) + '|0' ? PR_RS1 : 'pay-api-' + rsHash(key).slice(0, 10);
    c.specs[rs] = KG.cloneCluster(spec); c.oldRS = c.rs; c.rs = rs; c.fresh = true;
    c.pods = [PR_CLIENT, ...prPods(c, rs, ['6s', '4s'])];
  }
  const prHttp = http({ host: 'pay-api', svcIP: PR_IP, port: 80, clientsOnly: true, kind: 'python', clients: [{ name: 'client', ip: PR_CLIENT.ip, node: PR_CLIENT.node }],
    get backends() { return []; }, endpointPort: () => null, svcGone: c => c.svcGone,
    svcPorts: { 80: c => c.svcGone ? null : prPorts(c).find(p => p.port === 80)?.backend ?? null, 9090: c => c.svcGone ? null : prPorts(c).find(p => p.port === 9090)?.backend ?? null },
    serve: (c, path, port) => port === 8080 ? { code: 200, body: `pay-api ${prVer(c)} ok`, raw: true } : port === 9090 ? { code: 200, body: 'up 1', raw: true } : { code: 0 },
    onRequest: (s, r) => { if (r.code === 200 && /pay-api v2 ok/.test(r.body) && prOK(s.cluster)) record(s, 'done', r.body); } });
  const prMission = controllerMission({
    file: prFile, source: prSource, nodeAge: '42d', fileDesc: 'pay-api Deployment (v2 release)',
    strict: true, names: c => [...c.pods.map(p => p.name), 'pay-api', 'client', PR_RS1, PR_RS2],
    strictTypes: 'pods?|po|deploy|deployments?|rs|replicasets?|svc|services?|ep|endpoints?|endpointslices?|all',
    cluster: { gen: 0, rev: 2, restarts: 0, key: canon(PR_V2) + '|0', rs: PR_RS2, oldRS: PR_RS1, specs: { [PR_RS1]: PR_V1, [PR_RS2]: PR_V2 }, svc: KG.yaml.parse(prSvcSource),
      pods: [PR_CLIENT, ...prPods({ gen: 0 }, PR_RS2, ['2m7s', '2m5s'])] },
    sync: prSync,
    status: c => ({ readyReplicas: prApps(c).length, availableReplicas: prApps(c).length, updatedReplicas: prApps(c).length }),
    age: () => '33d',
    specFor: (c, p) => p.side ? p.spec : c.specs[p.rs],
    podOptions: (c, p) => p.side ? { owner: null, started: 'Wed, 09 Dec 2026 01:53:12 +0000', stateStarted: 'Wed, 09 Dec 2026 01:53:13 +0000' } : { owner: 'ReplicaSet/' + p.rs,
      started: p.started || (c.gen ? `Wed, 09 Dec 2026 02:3${4 + Math.min(c.gen, 5)}:${p.node === 'gurukul-worker' ? '06' : '08'} +0000` : `Wed, 09 Dec 2026 02:31:${p.node === 'gurukul-worker' ? '53' : '55'} +0000`),
      stateStarted: c.gen ? `Wed, 09 Dec 2026 02:3${4 + Math.min(c.gen, 5)}:${p.node === 'gurukul-worker' ? '07' : '09'} +0000` : `Wed, 09 Dec 2026 02:31:${p.node === 'gurukul-worker' ? '54' : '56'} +0000`, events: [...podEvents(p.name, p.node, c.specs[p.rs], { age: p.age, started: p.age }),
      ['Warning', 'Unhealthy', p.age, 'kubelet', `spec.containers{api}: Readiness probe failed: Get "http://${p.ip}:8080/": dial tcp ${p.ip}:8080: connect: connection refused`]] },
    podEvidence: prSeen, controllerEvidence: prSeen,
    describe: (d, c) => describeDeploy(d, { created: 'Tue, 03 Nov 2026 10:12:41 +0000', revision: c.rev, newRS: c.rs, oldRS: c.oldRS ? c.oldRS + ' (0/0 replicas created)' : '<none>',
      events: c.gen === 0 ? [['Normal', 'ScalingReplicaSet', '2m7s', 'deployment-controller', `Scaled up replica set ${PR_RS2} from 0 to 1`],
        ['Normal', 'ScalingReplicaSet', '2m5s', 'deployment-controller', `Scaled down replica set ${PR_RS1} from 2 to 1`],
        ['Normal', 'ScalingReplicaSet', '2m5s', 'deployment-controller', `Scaled up replica set ${PR_RS2} from 1 to 2`],
        ['Normal', 'ScalingReplicaSet', '2m4s', 'deployment-controller', `Scaled down replica set ${PR_RS1} from 1 to 0`]]
        : [['Normal', 'ScalingReplicaSet', '6s', 'deployment-controller', `Scaled up replica set ${c.rs} from 0 to 1`], ['Normal', 'ScalingReplicaSet', '4s', 'deployment-controller', `Scaled down replica set ${c.oldRS} from 2 to 1`],
          ['Normal', 'ScalingReplicaSet', '4s', 'deployment-controller', `Scaled up replica set ${c.rs} from 1 to 2`], ['Normal', 'ScalingReplicaSet', '2s', 'deployment-controller', `Scaled down replica set ${c.oldRS} from 1 to 0`]] }),
    files: { [prSvcFile]: { editable: true, content: prSvcSource, desc: 'pay-api Service (platform repo se)', apply: (s, text, docs) => {
      const d = docs?.[0]; if (!d || docs.length !== 1 || d.kind !== 'Service' || d.metadata?.name !== 'pay-api') return bad('error: ek manifest chahiye');
      const err = KG.incidentKit.validateDoc(d, KG.yaml.parse(prSvcSource)); if (err) return bad(err.replace(/^\u0001/, 'Error from server (BadRequest): '));
      return prSetSvc(s, d, 'configured');
    } } },
    reads: [
      // curl -v jab Service us port par kahin nahi jaati (kind out-n "curl verbose")
      remote('(?:pod/)?client', 'curl (?:-sv|-vs|-v|-v -s|-s -v)(?: -m \\d+)? (?:http://)?pay-api(?::(80|9090))?/?', (s, m) => {
        const c = s.cluster; if (c.svcGone) return { unscripted: 'curl -v (Service ke bina)' };
        if (/:9090\b/.test(m[0]) || prPorts(c).find(p => p.port === 80)?.backend) return { unscripted: 'curl -v (kaam karte port par)' };
        return bad(`* Host pay-api:80 was resolved.\n* IPv6: (none)\n* IPv4: ${PR_IP}\n*   Trying ${PR_IP}:80...\n* connect to ${PR_IP} port 80 from ${PR_CLIENT.ip} port 39220 failed: Connection refused\n* Failed to connect to pay-api port 80 after 2 ms: Could not connect to server\n* closing connection #0\ncommand terminated with exit code 7`);
      }),
      // Pod IP par seedha (Service ke bina)
      remote('(?:pod/)?client', 'curl(?: -s| -m \\d+)* (?:http://)?(10\\.244\\.\\d+\\.\\d+):(8080|9090)/?', (s, m) => {
        const p = prApps(s.cluster).find(x => x.ip === m[1]);
        if (!p) return bad(`command terminated with exit code 28`);
        return m[2] === '8080' ? `pay-api ${prVer(s.cluster)} ok` : 'up 1';
      }),
      ...prHttp,
      rule('get (?:svc|services?)(?:[ /]pay-api)?( -o wide)?', (s, m) => {
        const c = s.cluster; if (c.svcGone) return /pay-api/.test(m[0]) ? notFound('services', 'pay-api') : 'No resources found in payments namespace.';
        return tbl([['NAME', 'TYPE', 'CLUSTER-IP', 'EXTERNAL-IP', 'PORT(S)', 'AGE', ...(m[1] ? ['SELECTOR'] : [])],
          ['pay-api', 'ClusterIP', PR_IP, '<none>', c.svc.spec.ports.map(p => p.port + '/TCP').join(','), '33d', ...(m[1] ? ['app=pay-api'] : [])]]);
      }),
      rule('get (?:svc|services?)[ /]pay-api -o ya?ml', s => s.cluster.svcGone ? notFound('services', 'pay-api') : prSvcYaml(s.cluster)),
      rule('describe (?:svc|services?)(?:[ /]pay-api)?', s => { if (s.cluster.svcGone) return notFound('services', 'pay-api'); const out = prDescribeSvc(s.cluster); prSeen(s, out); return out; }),
      rule('get (?:ep|endpoints?)(?:[ /]pay-api)?', s => { if (s.cluster.svcGone) return notFound('endpoints', 'pay-api');
        const out = 'Warning: v1 Endpoints is deprecated in v1.33+; use discovery.k8s.io/v1 EndpointSlice\n' + tbl([['NAME', 'ENDPOINTS', 'AGE'], ['pay-api', prEpTable(s.cluster), '33d']]);
        prSeen(s, out); return out; }),
      rule('get (?:endpointslices?(?:\\.discovery\\.k8s\\.io)?)(?: (?:-l|--selector)[ =]kubernetes\\.io/service-name=pay-api)?', s => {
        const c = s.cluster; if (c.svcGone) return 'No resources found in payments namespace.';
        const ports = prPorts(c).filter(p => p.backend).sort((a, b) => b.backend - a.backend).map(p => p.backend);
        const out = tbl([['NAME', 'ADDRESSTYPE', 'PORTS', 'ENDPOINTS', 'AGE'], ['pay-api-snd2j', 'IPv4', ports.join(',') || '<unset>', prApps(c).map(p => p.ip).join(','), '33d']]);
        prSeen(s, out); return out;
      }),
      rule('logs (?:pod/)?(pay-api-[\\w-]+|deploy(?:ment)?/pay-api)', (s, m) => {
        const c = s.cluster, p = /^deploy/.test(m[1]) ? prApps(c)[0] : prApps(c).find(x => x.name === m[1]);
        if (!p) return notFound('pods', m[1]);
        return (/^deploy/.test(m[1]) ? `Found 2 pods, using pod/${p.name}\n` : '') + `pay-api ${c.specs[p.rs].containers[0].env[0].value} api :8080, metrics :9090`;
      }),
      rule('get (?:rs|replicasets?(?:\\.apps)?)', s => { const c = s.cluster;
        return tbl([['NAME', 'DESIRED', 'CURRENT', 'READY', 'AGE'], ...Object.keys(c.specs).filter(rs => rs === c.rs || rs === c.oldRS || rs === PR_RS1).sort()
          .map(rs => rs === c.rs ? [rs, 2, 2, 2, c.gen ? '6s' : '2m7s'] : [rs, 0, 0, 0, rs === PR_RS1 ? '33d' : '6s'])]); }),
      rolloutView(dep, 'pay-api', c => ({ lines: 'deployment "pay-api" successfully rolled out',
        progress: !c.fresh ? undefined : (c.fresh = false) || 'Waiting for deployment "pay-api" rollout to finish: 1 out of 2 new replicas have been updated...\nWaiting for deployment "pay-api" rollout to finish: 1 old replicas are pending termination...' })),
      eventView(c => [...prApps(c).flatMap(p => getEvents([...podEvents(p.name, p.node, c.specs[p.rs], { age: p.age, started: p.age }),
        ['Warning', 'Unhealthy', p.age, 'kubelet', `Readiness probe failed: Get "http://${p.ip}:8080/": dial tcp ${p.ip}:8080: connect: connection refused`]], p.name))]),
    ],
    writes: (install, sync) => [
      rule('patch (?:svc|services?)[ /]pay-api (.+)', prPatchSvc),
      rule('delete (?:svc|services?)[ /]pay-api', s => { const c = s.cluster; if (c.svcGone) return notFound('services', 'pay-api'); c.svcGone = true; changed(s); return 'service "pay-api" deleted from payments namespace'; }),
      rule('rollout undo ' + dep + '[ /]pay-api', s => {
        const c = s.cluster, prev = c.oldRS && c.specs[c.oldRS];
        if (!prev) return bad('error: no rollout history found for deployment "pay-api"');
        c.manifest = KG.cloneCluster(c.manifest); c.manifest.spec.template.spec = KG.cloneCluster(prev); c.restarts = 0; sync(c, 'apply'); changed(s);
        return "Warning: resource deployments/pay-api was previously managed with 'kubectl apply'. Rolling back will not update the kubectl.kubernetes.io/last-applied-configuration annotation, which may cause unexpected behavior on future 'kubectl apply' operations. Consider using 'kubectl apply' with your previous configuration file instead.\ndeployment.apps/pay-api rolled back";
      }),
    ],
    goal: 'Checkout wapas chalao: client se curl pay-api par "pay-api v2 ok" aaye. v2 hi chalni chahiye (UPI timeout fix usi mein hai), aur Grafana ke liye metrics port 9090 bhi chalta rahe. Files: pay-api.yaml (Deployment), pay-api-svc.yaml (Service).',
    tasks: [seen('Pods Ready hain, phir bhi call refuse kyun? Service ke Endpoints dekho: kaunse port ke paas koi Pod nahi?', 'noep'),
      seen('Service "http" naam ka port dhoondhti hai. Pod ke ports ke naam kya hain?', 'portname'),
      after('Service ko sahi port tak pahunchao. Phir client se curl karo: "pay-api v2 ok".', 'done', prOK)],
    solution: ['kubectl exec client -- curl -s pay-api', 'kubectl exec client -- curl -s pay-api:9090', 'kubectl get pods', 'kubectl get endpoints pay-api', 'kubectl describe svc pay-api',
      'kubectl describe pod pay-api-c88bd988d-4c854', edit(prSvcFile, '    targetPort: http', '    targetPort: web'), 'kubectl apply -f pay-api-svc.yaml', 'kubectl get endpoints pay-api',
      'kubectl exec client -- curl -s pay-api'],
    why: ['Kuch nahi aaya, exit code 7: connection refused. Service ke paas is port ke liye koi Pod nahi.',
      'Metrics port (9090) chal raha hai! Service zinda hai, Pods bhi. Sirf api port toota.',
      'Dono Pods 1/1 Ready. Readiness port 8080 (number) par hai, naam se nahi.',
      'Endpoints mein sirf :9090. Port 8080 kisi Pod ke saath nahi juda.',
      'Port api: TargetPort http/TCP, Endpoints khaali. Service "http" naam ka port dhoondh rahi hai.',
      'Pod ke ports: 8080/TCP (web), 9090/TCP (metrics). v2 ne naam "http" se "web" kar diya. "http" naam ka port hai hi nahi.',
      'Service ko naya naam do: targetPort web.',
      'Service badli. Ab Kubernetes har Pod mein "web" naam dhoondhta hai, aur 8080 milta hai.',
      'Ab :8080 bhi Endpoints mein.',
      'pay-api v2 ok: checkout wapas.'],
    hints: ['Pods Ready hain aur metrics port chalta hai. Toh Service hai, Pods hain. kubectl describe svc pay-api: har port ke Endpoints alag dekho. Kaunsa khaali hai?',
      'api port ka TargetPort "http" naam hai. Pod ko describe karo: Ports line mein naam dekho. v2 ne naam badla hai. pay-api-svc.yaml mein targetPort ko naya naam (ya 8080) do, apply karo, phir curl.'],
    cause: 'Service ka targetPort number nahi, naam ho sakta hai: "http". Tab Kubernetes har Pod mein us naam ka container port dhoondhta hai. v2 mein developer ne port ka naam "http" se "web" kar diya. Ab kisi Pod mein "http" naam nahi, toh api port ke Endpoints khaali: Service ke paas bhejne ko koi Pod nahi, aur har call "connection refused". Metrics port ka naam nahi badla, isliye woh chalta raha. Readiness probe number (8080) par tha, isliye Pods Ready dikhe. Rollout green, dashboard green, checkout band.',
    successText: 'Checkout wapas: pay-api v2 ok. Metrics bhi chal rahe hain.<br>Agli baar: container port ka naam badlo toh pehle grep karo kaunsi Service (ya probe, ya NetworkPolicy) us naam ko use karti hai. Release ke baad describe svc: har port ke Endpoints bhare hone chahiye.',
  });

  KG.registerLevels('incidents', [
    level({
      start: './setup.sh', id: 'inc-psa-drain', dir: '52-psa-restricted', icon: '🛡️', title: 'Taala laga, darwaza band', badge: 'Pod Security',
      mission: psMission,
      story: 'Raat 2 baje node patching hua. Dono workers ek-ek karke drain hue, phir wapas aaye. Ab saare nodes Ready hain. Par <code>pay-api</code> 0/2 hai: ek bhi Pod nahi. Kisi ne <code>pay-api</code> ki file nahi badli. Payments band hain.',
      tools: 'Pods hi na hon, toh <code>kubectl describe rs</code> batata hai ki ReplicaSet naya Pod kyun nahi bana paaya. <code>kubectl get ns payments --show-labels</code> namespace ke labels dikhata hai. <b>Pod Security</b> = namespace par ek label, jo batata hai ki naye Pods kitne safe hone chahiye. <code>restricted</code> sabse sakht level hai: root user nahi, extra Linux powers nahi. <b>securityContext</b> = file ka woh hissa jahan Pod ya container ke security rules likhte hain.',
      objectives: ['FailedCreate ke message se pahuncho ki Pod Security rok rahi hai.', 'Label chhede bina, file mein restricted ke 4 fields likho.'],
      success: ['Main bata sakta hoon ki Pod Security ka label chalte Pods ko kyun nahi rokta.', 'Main restricted ke liye securityContext likh sakta hoon.'],
      first: [
        question('Security team ne 3 hafte pehle enforce=restricted lagaya. Tab pay-api kyun nahi ruka?', ['Label 3 hafte baad hi lagu hota hai', 'Label sirf naye Pods ko jaanchta hai', 'Label sirf naye Deployments par lagta hai'], 1,
          ['Label turant lagu hota hai. Usi pal se har naya Pod jaancha jaata hai.', 'Chalte Pods chalte rahe. Drain ke baad bane naye Pods ruk gaye.', 'Label Pods ko jaanchta hai, chahe woh Deployment ke hon ya seedhe bane hon.']),
        question('runAsNonRoot: true likha, par runAsUser nahi. Image root se chalti hai. Kya hoga?', ['Pod bana, par CreateContainerConfigError', 'API Pod ko mana kar degi (forbidden)', 'Pod chalega, Kubernetes khud user badlega'], 0,
          ['API ne field dekh kar Pod bana diya. Par kubelet ko image ka user root mila, toh container shuru hi nahi hua.', 'API sirf fields dekhti hai. runAsNonRoot true likha hai, toh API maan leti hai.', 'Kubernetes user nahi badalta. runAsUser tum do, ya image mein non-root user ho.'])],
      transfer: [
        question('Ek CronJob raat 1 baje chalti hai. Aaj namespace par enforce=restricted laga. CronJob ki file purani hai. Dikkat kab dikhegi?', ['Label lagate hi CronJob hat jaayegi', 'Raat 1 baje, jab naya Job Pod banayega', 'Kabhi nahi, CronJob par label nahi lagta'], 1,
          ['Label kuch delete nahi karta.', 'Job ka Pod naya Pod hai. Tab API rokegi, aur Job fail hogi. Isliye label lagate waqt ki Warning padho.', 'Label har naye Pod par lagta hai, kisi bhi controller ka ho.']),
        question('Label lagane se pehle kaise jaano ki kaun se Pods tootenge?', ['Label lagao, phir dekho kaun girta hai', 'kubectl label --dry-run=server se', 'Har Pod ko restart karke dekho'], 1,
          ['Production mein yeh khatarnak hai.', 'Dry run label nahi lagata. Par Warning mein batata hai ki kaun se chalte Pods rules todte hain.', 'Restart se hi toh Pods atkenge. Pehle jaano, phir badlo.'])],
      interview: [
        question('Teammate bola: "label hata do, payments wapas aa jaayega." Kya kahoge?', ['Haan, label hatao, kaam isi se chalega', 'Chalega, par security ka rule toot gaya', 'Label hatana kubectl se mumkin hi nahi hai'], 1,
          ['Pods aa jaayenge, par security team ka rule toot gaya. Asli dikkat apni file mein hai.', 'Pods aa jaayenge, par label security team ka hai. Sahi fix: apni file mein securityContext likho.', 'Permission ho toh label hat jaata hai. Yahi khatra hai.']),
        question('restricted ke liye kaunsa field sirf container level par likh sakte ho?', ['runAsNonRoot: true', 'allowPrivilegeEscalation', 'seccompProfile: RuntimeDefault'], 1,
          ['runAsNonRoot Pod level par bhi chalta hai.', 'Yeh Pod level par hota hi nahi. Wahan likho toh API "unknown field" bolti hai. capabilities bhi container level par hi.', 'seccompProfile Pod level par bhi chalta hai.']),
        question('Kal koi aur namespace par restricted lagega. Pehle se kaise bachoge?', ['Kisi ko bhi labels lagane mat do', 'Pehle warn label, Warnings theek karo', 'Har hafte saare Pods restart karte raho'], 1,
          ['Security bhi zaroori hai. Raasta hai: pehle dekho, phir lagao.', 'warn label kuch nahi rokta, sirf batata hai. Saari Warnings theek hon, tab enforce lagao.', 'Restart sirf jaldi todta hai. Pehle file theek karo.'])],
      cards: [['Pods ban hi nahi rahe, toh describe kise karein?', 'Ek level upar: kubectl describe rs. FailedCreate ka message batata hai kaun rok raha hai.'],
        ['"violates PodSecurity restricted"?', 'Namespace ka label. File mein securityContext ke 4 fields: runAsNonRoot, seccompProfile, allowPrivilegeEscalation false, capabilities drop ALL.'],
        ['CreateContainerConfigError: "image will run as root"?', 'runAsNonRoot ke saath runAsUser bhi do, jaise 10001.']],
      practice: 'ReplicaSet ko describe karo. Namespace ke labels dekho. File mein securityContext likho aur apply karo.',
    }),
    level({
      start: './setup.sh', id: 'inc-cron-overlap', dir: '53-cron-overlap', icon: '💸', title: 'Ek batch, do baar paisa', badge: 'Ek-Ek Karke',
      mission: cjMission,
      story: 'ChaiPay merchants ka paisa <code>payout-batch</code> CronJob se jaata hai: har minute ek batch. Raat 1:52 baje finance ka alert aaya: ek merchant ko batch 812 ka paisa do baar mila. Kisi ne CronJob ki file nahi badli. Bas aaj raat bank ki API slow hai.',
      tools: '<b>CronJob</b> = schedule par Job banane wala controller. <code>kubectl get jobs</code> mein har Job ka STATUS aur DURATION dikhta hai. <code>kubectl describe cronjob</code> mein <b>Concurrency Policy</b> hai: pichhla Job abhi chal raha ho toh naye Job ka kya karein. Allow = dono chalao (default). Forbid = naya mat chalao. Replace = purana rok kar naya chalao. <code>kubectl logs deploy/ledger-db</code> mein har payment ki line hai. Yahan samay aage badhane ke liye <code>sleep 200</code> likho (asli lab mein sach mein ruko).',
      objectives: ['Logs aur Jobs ki list se pahuncho ki do Jobs ek saath ek hi batch utha rahe hain.', 'Payouts band kiye bina, Concurrency Policy badal kar double payment roko.'],
      success: ['Main bata sakta hoon ki CronJob ke Jobs aapas mein kab takrate hain.', 'Main Allow, Forbid aur Replace mein se sahi policy chun sakta hoon.'],
      first: [
        question('Schedule har minute ka hai. Ek Job 93 second chalta hai. Policy Allow. Ek waqt par kitne Jobs?', ['Hamesha sirf ek hi Job', 'Kabhi-kabhi do Jobs ek saath', 'Teen, phir CronJob ruk jaata hai'], 1,
          ['Allow mein CronJob pichhle Job ka intezaar nahi karta.', '60s par naya Job aa jaata hai, aur purana abhi 33s aur chalega. Isi overlap mein dono ek hi batch uthate hain.', 'CronJob rukta nahi. Bas overlap hota rehta hai.']),
        question('Policy Replace karo toh is payout ka kya hoga?', ['Double ruk jaayega, sab theek', 'Koi bhi batch kabhi pay hi nahi hoga', 'Har batch ab teen baar pay hone lagega'], 1,
          ['Double ruka, par payment bhi ruki.', 'Replace har minute chalte Job ko rok deta hai. Job ko 90s chahiye, toh koi Job bank tak pahunchta hi nahi.', 'Replace purane Job ko hatata hai, saath nahi chalata.'])],
      transfer: [
        question('Backup CronJob har ghante chalta hai. 12 baje wala backup 70 minute chala. Policy Forbid. 1 baje wala backup?', ['1 baje, dono backup saath chalenge', '1:10 par, pehla khatam hote hi', '1 baje, purane ko rok kar naya chalega'], 1,
          ['Yeh Allow mein hota.', 'Forbid naya Job rokta hai, phenkta nahi. Pehla khatam hote hi chhoota hua Job der se chalta hai. Kitni der tak chalana theek hai, yeh startingDeadlineSeconds se tay karte hain.', 'Yeh Replace mein hota.']),
        question('Payout Job ko aisa kaise banao ki policy galat ho tab bhi double na ho?', ['Job mein sleep chhota kar do bas', 'Job pehle check kare: batch paid hai?', 'backoffLimit 0 se badha kar 5 kar do, bas'], 1,
          ['Bank ki speed tumhare haath mein nahi.', 'Isse idempotent kehte hain: ek kaam do baar ho, tab bhi asar ek hi baar. Paise wale Jobs ke liye sabse pakka bachaav.', 'backoffLimit retry ke liye hai. Retry se double ka khatra aur badhta hai.'])],
      interview: [
        question('Teammate bola: "CronJob suspend kar do, double band." Kya kahoge?', ['Sahi, suspend hi pakka fix hai', 'Double rukega, par saare payouts bhi', 'Suspend se CronJob delete ho jaata hai'], 1,
          ['Merchants ka paisa hi ruk jaayega.', 'suspend naye Jobs band karta hai. Payouts zaroori hain: policy badlo, CronJob chalne do.', 'suspend sirf naye Jobs rokta hai. CronJob rehta hai.']),
        question('Fix lagaya. Job ...52 pehle se chal raha hai, aur batch 813 Job ...51 bhej chuka hai. Kya karoge?', ['Kuch nahi, Forbid sab sambhal lega', 'Job ...52 ko delete karo, bank se pehle', 'CronJob hi delete karke dobara banao, bas'], 1,
          ['Forbid sirf naye Jobs rokta hai. Chalta Job ...52 batch 813 dobara bhejega.', '...52 ka batch 813 pehle hi pay ho chuka. Bank tak pahunchne se pehle use hata do: ek aur double bach gaya.', 'Isse chalte Jobs bhi marte hain. Zaroorat se zyada.']),
        question('Report wale CronJob ko sirf taaza data chahiye. Purani report adhoori reh jaaye toh koi baat nahi. Policy?', ['Allow, dono chalne do', 'Replace, naya hi chalao', 'Forbid, purana poora karo'], 1,
          ['Dono saath chalenge, aur purana data bhi aayega.', 'Replace purana rokta hai, naya chalata hai. Yahan wahi chahiye. Paise wale Job mein nahi.', 'Forbid mein taaza report ruk jaayegi.'])],
      cards: [['Ek kaam do baar ho gaya?', 'kubectl get jobs: kya do Jobs ek saath Running? Job ki DURATION schedule se lambi hai?'],
        ['Concurrency Policy?', 'Allow = saath chalao (default). Forbid = naya chhodo. Replace = purana rok kar naya.'],
        ['Paise wala CronJob?', 'Forbid lagao. Aur Job khud check kare ki kaam pehle ho chuka hai ya nahi.']],
      practice: 'ledger ke logs aur Jobs ki list dekho. Concurrency Policy Forbid karo. sleep 200, phir logs dobara.',
    }),
    level({
      start: './setup.sh', id: 'inc-ephemeral-evict', dir: '54-ephemeral-evict', icon: '📝', title: 'Disk khaali, phir bhi Evicted', badge: 'Log Ka Raasta',
      mission: evMission,
      story: 'Aaj raat <code>receipt-api</code> pehli baar prod mein aaya: har payment ki PDF receipt banata hai. 4 minute mein Pods ki list lambi ho gayi: kai Pods <b>Error</b>, aur jo chal rahe hain woh bhi 1 minute se purane nahi. Node ki disk 75% khaali hai. Memory bhi theek hai. Toh Pods ja kahan rahe hain?',
      tools: '<b>Evicted</b> = kubelet ne Pod ko node se nikaal diya. Evicted Pod restart nahi hota: Failed ho kar list mein pada rehta hai. <code>kubectl get pods</code> mein STATUS <b>Error</b> dikhta hai, "Evicted" nahi. Asli wajah <code>kubectl describe pod</code> mein: <b>Reason</b> aur <b>Message</b>. <b>ephemeral-storage</b> = container ki apni disk (uski files, uske logs, emptyDir). <code>kubectl exec POD -- du -sh FOLDER</code> = folder kitna bada hai. Yahan samay aage badhane ke liye <code>sleep 120</code> likho.',
      objectives: ['STATUS Error se describe tak jaa kar pahuncho ki Pod disk ki had (ephemeral-storage) ki wajah se gaya.', 'Had hataye bina, logs ka raasta badal kar Pods stable karo.'],
      success: ['Main Evicted Pod ko Error STATUS ke peeche se pehchan sakta hoon.', 'Main bata sakta hoon ki container ke andar file mein logs likhna disk kyun bharta hai.'],
      first: [
        question('Pod STATUS Error, RESTARTS 0. Pehla kadam?', ['Pod ke logs --previous padho', 'Pod ko describe karke dekho', 'Deployment ko restart karo'], 1,
          ['Evicted Pod ke logs nahi milte: container hi hat gaya.', 'describe mein Status, Reason aur Message: Evicted aur uski wajah wahin likhi hai.', 'Restart se naye Pods aayenge, wajah wahi rahegi.']),
        question('Message: "Pod ephemeral local storage usage exceeds the total limit of containers 100Mi." Kya bhara?', ['Node ki disk bhar gayi', 'Container ki apni disk bhari', 'Pod ki memory (RAM) bhar gayi'], 1,
          ['Node ki disk khaali hai. Yeh Pod ki apni had hai.', 'Container ki files, logs aur emptyDir mila kar 100Mi se zyada. Kubelet ne Pod nikaala.', 'Memory bharti toh OOMKilled hota, Evicted nahi.'])],
      transfer: [
        question('Logs ke liye emptyDir lagaya, sizeLimit nahi. Limit 100Mi. Kya hoga?', ['Ab Pod kabhi Evicted nahi hoga', 'Phir bhi Evicted, ~1 minute mein', 'emptyDir node ki disk bhar dega'], 1,
          ['emptyDir bhi node ki disk par hai, aur Pod ki had mein gina jaata hai.', 'Container ki disk + emptyDir mila kar ginte hain. File wahi speed se badhegi.', 'Pod ki had pehle tootegi: 100Mi par hi Evicted.']),
        question('Kisi ne ephemeral-storage limit hi hata di. Pods ab nahi marte. Theek hai?', ['Haan, problem khatam ho gayi', 'Nahi, ab node ki disk bharegi', 'Haan, kubelet file khud kaatega'], 1,
          ['File ab bhi ~1.6MB har second badh rahi hai.', 'Had nahi toh file badhti rahegi. Node ki disk bhari toh kubelet node ke kai Pods nikaalega, sirf yeh nahi.', 'Kubelet sirf stdout wale logs rotate karta hai, app ki apni file nahi.'])],
      interview: [
        question('Evicted Pods ki lambi list. Teammate: "delete pods --field-selector status.phase=Failed, ho gaya." Kya kahoge?', ['Sahi, list saaf toh kaam khatam', 'List saaf hogi, Pods phir bhi marenge', 'Isse chalte Pods bhi mar jaayenge'], 1,
          ['Failed Pods sirf record hain. Wajah wahi hai.', 'Safai theek hai, par pehle wajah: ~1 minute mein naye Pods phir Evicted.', 'Field selector sirf Failed Pods chunta hai.']),
        question('Logs stdout par bheje. Ab disk kyun nahi bharti?', ['stdout ke logs kahin nahi jaate', 'Kubelet purane log files kaat-ta hai', 'Stdout ka size limit mein nahi aata'], 1,
          ['Logs node par file mein jaate hain; kubectl logs wahi padhta hai.', 'Kubelet container logs ko rotate karta hai (~10Mi ki kuch files). Disk ek had mein rehti hai.', 'Container logs bhi ephemeral-storage mein gine jaate hain. Bas rotate hote hain.']),
        question('Message: Usage of EmptyDir volume "logs" exceeds the limit "50Mi". Kya bhara?', ['Container ki poori disk bhari', 'Sirf emptyDir volume "logs"', 'Node ki poori disk bhar gayi'], 1,
          ['Message alag hai: yeh volume ki apni sizeLimit hai.', 'emptyDir ki sizeLimit 50Mi par Pod Evicted. Volume mein kya likha ja raha hai, wahan dekho.', 'Node ki disk bharti toh message DiskPressure wala hota.'])],
      cards: [['STATUS Error, RESTARTS 0?', 'describe karo. Reason Evicted ho toh Message wajah batata hai.'],
        ['ephemeral-storage mein kya ginta hai?', 'Container ki files (writable layer), uske logs, aur emptyDir (disk wali).'],
        ['Logs kahan likho?', 'stdout par. Kubelet unhe rotate karta hai. Container ke andar file mein nahi.']],
      practice: 'Error wale Pod ko describe karo. du se dekho kya badh raha hai. LOG_FILE=/dev/stdout karo, limit wahi. sleep 120, phir Pods.',
    }),
    level({
      start: './setup.sh', id: 'inc-port-rename', dir: '55-port-rename', icon: '🔌', title: 'Naam badla, raasta toota', badge: 'Port Ka Naam',
      mission: prMission,
      story: 'pay-api v2 (UPI timeout fix) abhi release hua. Platform ka naya style guide bolta hai: HTTP port ka naam <code>web</code> ho. Developer ne container port ka naam <code>http</code> se <code>web</code> kar diya. Rollout green, dono Pods Ready, Grafana mein metrics aa rahe hain. Par 2 minute se checkout band: har call "connection refused".',
      tools: '<b>Service ka targetPort</b> number ho sakta hai (8080) ya <b>naam</b> ("http"). Naam ho toh Kubernetes har Pod mein us naam ka container port dhoondhta hai. <b>Endpoints</b> = Service ke peeche ke Pod IP:port. <code>kubectl describe svc</code> har Service port ke Endpoints alag dikhata hai. <code>kubectl exec client -- curl -s pay-api</code> = client Pod se call. curl ka exit code 7 = connect nahi hua.',
      objectives: ['Service ke har port ke Endpoints padh kar pahuncho ki kaunsa port toota.', 'Service aur Pod ke port naam milao, aur v2 rakhte hue checkout wapas lao.'],
      success: ['Main bata sakta hoon ki named targetPort kaise Pod ke port se judta hai.', 'Main release ke baad Service ke Endpoints jaanch sakta hoon.'],
      first: [
        question('Pods Ready, metrics chal rahe, par port 80 par connection refused. Pehle kya dekhoge?', ['Pods ke logs, error ke liye', 'Service ke har port ke Endpoints', 'Node ka firewall aur iptables'], 1,
          ['App chal rahi hai; request Pod tak pahunch hi nahi rahi.', 'describe svc: kis port ke paas Pods hain, kiske nahi. Wahi seedha batata hai.', 'Metrics port chal raha hai, toh network theek hai.']),
        question('Service: targetPort: http. Pod ke ports: 8080 (web), 9090 (metrics). Port 80 ka kya hoga?', ['8080 par chala jaayega, akela HTTP port', 'Endpoints khaali, connection refused', 'Pehle port (8080) par chala jaayega'], 1,
          ['Kubernetes naam se dhoondhta hai, andaaza nahi lagata.', '"http" naam ka port kisi Pod mein nahi. Us Service port ke paas koi Pod nahi.', 'List mein pehla port hona kuch nahi karta; sirf naam milaaya jaata hai.'])],
      transfer: [
        question('Readiness probe "port: http" (naam) par hota, aur v2 mein naam "web" ho jaata. Kya hota?', ['Kuch nahi, probe pehle jaisa chalta', 'Naye Pods kabhi Ready nahi; rollout ruk jaata', 'Probe apne aap 8080 dhoondh leta, sab theek rehta'], 1,
          ['Probe bhi naam se port dhoondhta hai. Naam na mile toh probe chalta hi nahi.', 'API Pod maan leti hai, par kubelet bolta hai: port "http" not found. Naya Pod 0/1, rollout ruk jaata, purane v1 Pods chalte rehte. Yahan probe number (8080) par tha, isliye sab green dikha.', 'Naam na mile toh kubelet number nahi dhoondhta.']),
        question('Fix ke teen raaste: targetPort web, targetPort 8080, ya Pod mein naam wapas http. Style guide "web" maangta hai. Kaunsa?', ['targetPort 8080, number pakka hai', 'targetPort web, naya naam', 'Pod mein naam wapas http'], 1,
          ['Chalega, par port number badla toh phir chupke se tootega. Naam isi se bachata hai.', 'Style guide bhi, aur aage port number badle toh bhi Service theek.', 'Chalega, par style guide ke khilaaf; agli release phir tod degi.'])],
      interview: [
        question('Teammate: "rollout restart karo, Endpoints refresh ho jaayenge." Kya kahoge?', ['Sahi, Endpoints refresh ho jaayenge', 'Naye Pods mein bhi naam "web" hi', 'Restart se Service bhi badal jaati hai'], 1,
          ['Endpoints pehle se sahi hain, Service ke hisaab se.', 'Naam template mein hai. Naye Pods, wahi naam, wahi khaali Endpoints.', 'Restart sirf Pods badalta hai.']),
        question('Teammate ne <code>--type merge</code> patch kiya. Ports list mein sirf port 80 (targetPort web) bheja. Kya hoga?', ['Port 80 theek, metrics wahi', 'Port 80 theek, metrics port gayab', 'Error aata hai, patch lagta hi nahi'], 1,
          ['Merge patch list ko poora badal deta hai.', 'List mein sirf ek port bacha. Grafana ke metrics band. Strategic patch ya json patch se sirf ek port badlo.', 'Patch lag jaata hai, chupke se.']),
        question('Release ke baad sab green, par ek Service port chupke se toota. Kaun sa check pakdega?', ['kubectl get pods: dono Pods 1/1 Ready', 'describe svc: har port ke Endpoints', 'kubectl get deploy: 2/2 Ready'], 1,
          ['Pods toh Ready the.', 'Har Service port ke Endpoints bhare hone chahiye. Khaali = koi Pod nahi.', 'Deployment bhi 2/2 tha.'])],
      cards: [['Pods Ready, par Service refuse?', 'describe svc: har port ke Endpoints dekho. Khaali = targetPort kisi Pod se nahi mila.'],
        ['Named targetPort?', 'Pod mein usi naam ka container port chahiye. Naam badlo toh Service bhi badlo.'],
        ['Release ke baad?', 'curl ke saath describe svc: har port ke Endpoints bhare hon.']],
      practice: 'curl karo, phir describe svc. Pod ke ports ke naam dekho. Service ka targetPort naye naam par, phir curl.',
    }),
  ]);
})();
