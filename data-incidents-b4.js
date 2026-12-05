/* 🚨 Prod Incidents — batch 4 (levels 13–16, real labs 32–35). Built by Claude, 2026-12-04.
   Har output kind v1.37 par capture kiya (record: kube-codex-xp/jobs/incidents/out/kind-outputs-b4.md). */
(function () {
  const { mission, level, question, edit, pod, rule, remote, record, seen, after, podSpec, qty, words, bad, notFound,
    describePod, describeDeploy, resourceChanges, objectRead, rsHash, podEvents, getEvents, eventsRule, podSuffix, tailOf, http } = KG.incidentKit;
  const dep = '(?:deploy|deployments?(?:\\.apps)?)';
  const worker = 'gurukul-worker', worker2 = 'gurukul-worker2';
  const nodes = [
    { name: 'gurukul-control-plane', status: 'Ready', roles: 'control-plane', age: '28h', version: 'v1.37.0' },
    { name: worker, status: 'Ready', roles: '<none>', age: '28h', version: 'v1.37.0' },
    { name: worker2, status: 'Ready', roles: '<none>', age: '28h', version: 'v1.37.0' }];
  // Pod naam ReplicaSet se: wahi template = wahi RS (asli Deployment jaisa). restartAt = rollout restart ki annotation.
  const tplKey = c => JSON.stringify(podSpec(c.manifest)) + '|' + (c.restartAt || 0);
  const rsName = (c, app, origKey, origRS) => tplKey(c) === origKey ? origRS : app + '-' + rsHash(tplKey(c));
  // `kubectl describe pod` kai Pods ke beech do khaali lines (kind capture).
  const many = list => list.join('\n\n\n');
  function rolloutRule(name, state) {
    return rule('rollout status ' + dep + '[ /]' + name + '((?: --\\S+)*)', (s, m) => {
      const st = state(s.cluster);
      if (st.done) return `deployment "${name}" successfully rolled out`;
      if (/--timeout/.test(m[1] || '')) return bad(st.waiting + '\nerror: timed out waiting for the condition');
      return st.waiting + '\n(simulator: asli kubectl yahan rukta rehta — --timeout=20s do)';
    });
  }

  // ───────────────────────── 13. inc-init-request ─────────────────────────
  const initFile = 'notify.yaml';
  const initSource = `apiVersion: apps/v1
kind: Deployment
metadata:
  name: notify
  namespace: payments
spec:
  replicas: 1
  selector:
    matchLabels:
      app: notify
  template:
    metadata:
      labels:
        app: notify
    spec:
      initContainers:
      - name: check-config
        image: busybox:1.36
        command:
        - sh
        - -c
        - 'grep -q "^gateway=" /config/notify.conf && echo "config ok: $(grep ^gateway= /config/notify.conf)" && touch /ready/config-ok'
        resources:
          requests:
            memory: 48Gi
        volumeMounts:
        - name: config
          mountPath: /config
        - name: ready
          mountPath: /ready
      containers:
      - name: notify
        image: busybox:1.36
        command:
        - sh
        - -c
        - 'test -f /ready/config-ok || { echo "config not checked"; exit 1; }; echo "notify started"; exec sleep infinity'
        resources:
          requests:
            memory: 32Mi
          limits:
            memory: 64Mi
        volumeMounts:
        - name: ready
          mountPath: /ready
      volumes:
      - name: config
        configMap:
          name: notify-config
      - name: ready
        emptyDir: {}
`;
  const INIT_KEY = JSON.stringify(podSpec(KG.yaml.parse(initSource))) + '|0';
  const INIT_RS = 'notify-688ccb5f9b', INIT_POD = 'notify-688ccb5f9b-zjqpc';
  // kind worker: allocatable 12247744Ki, pehle se 250Mi requests (describe node capture).
  const FREE = 12247744 * 1024 - 250 * 1048576;
  const SCHED = '0/3 nodes are available: 1 node(s) had untolerated taint(s), 2 Insufficient memory. preemption: 0/3 nodes are available: 3 Preemption is not helpful for scheduling.';
  const memOf = x => { const r = x.resources || {}; const v = r.requests?.memory ?? r.limits?.memory; return v == null ? 0 : qty(v); };
  // Pod ki asli request: sabse badi init request YA saare app containers ka jod — jo bada ho.
  const effective = ps => Math.max(0, ...(ps.initContainers || []).map(memOf), (ps.containers || []).reduce((a, x) => a + memOf(x), 0));
  const hasCheck = ps => {
    const ic = (ps.initContainers || []).find(x => x.name === 'check-config');
    return Boolean(ic && (ic.command || []).join(' ').includes('config-ok') && (ic.volumeMounts || []).some(v => v.mountPath === '/ready'));
  };
  const initHealthy = c => effective(podSpec(c.manifest)) <= FREE && hasCheck(podSpec(c.manifest)) && (c.manifest.spec.replicas ?? 1) > 0;
  function initSync(c) {
    const ps = podSpec(c.manifest), rs = rsName(c, 'notify', INIT_KEY, INIT_RS), n = c.manifest.spec.replicas ?? 1;
    if (!c.rsList.includes(rs)) c.rsList.push(rs);
    c.rs = rs;
    const tpl = KG.cloneCluster(ps);
    const fits = effective(ps) <= FREE;
    const pending = (name, t) => ({ name, labels: { app: 'notify' }, ready: '0/1', status: 'Pending', restarts: 0, age: name === INIT_POD ? '44s' : '6s', ip: '', node: null, tpl: t });
    let pods = [];
    if (n > 0 && fits) {
      // naya Pod chalta hai; purane Pending Pods hat jaate hain (rollout capture)
      pods = Array.from({ length: n }, (_, i) => {
        const name = rs + '-' + podSuffix(rs + i);
        const row = { ...pod(name, 'notify', '10.244.2.' + (127 + i), i % 2 ? worker : worker2), age: '1s', tpl };
        // init container hata diya: app khud check karta hai aur exit 1 (kind capture: Error, 2 (24s ago))
        return hasCheck(ps) ? row : { ...row, ready: '0/1', status: 'Error', restarts: '2 (24s ago)', age: '25s', crash: true };
      });
    } else if (n > 0) {
      const old = c.pods.find(p => p.name === INIT_POD) || pending(INIT_POD, KG.cloneCluster(podSpec(KG.yaml.parse(initSource))));
      pods = rs === INIT_RS ? [old] : [old, pending(rs + '-' + podSuffix(rs), tpl)];
    }
    pods.forEach(p => { p.respawn = { ...p, name: p.name.replace(/-[^-]+$/, '-' + podSuffix(p.name + 'r')) }; });
    c.pods = pods;
    const ok = pods.filter(p => p.status === 'Running').length;
    c.deployments = [{ name: 'notify', ready: ok + '/' + n, upToDate: n ? 1 : 0, available: ok, age: '44s' }];
  }
  const initDescribe = (c, p) => p.status === 'Pending'
    ? describePod(p, p.tpl, { unscheduled: true, events: [['Warning', 'FailedScheduling', '44s', 'default-scheduler', SCHED]] })
    : p.crash ? '(simulator: is Pod ka poora describe yahan nahi hai. Iska log padho: kubectl logs ' + p.name + ')'
      : describePod(p, p.tpl, { events: podEvents(p.name, p.node, p.tpl, { age: '2s', started: '1s' }) });
  function initEvents(c) {
    const rows = [];
    for (const p of c.pods) {
      if (p.status === 'Pending') rows.push([p.age, 'Warning', 'FailedScheduling', 'pod/' + p.name, SCHED]);
      else rows.push(...getEvents(podEvents(p.name, p.node, p.tpl, { age: '2s', started: '1s' }), p.name));
    }
    c.rsList.forEach((rs, i) => {
      const live = c.pods.filter(p => p.name.startsWith(rs + '-'));
      if (live.length || rs === INIT_RS) rows.push([i ? '6s' : '44s', 'Normal', 'SuccessfulCreate', 'replicaset/' + rs, 'Created pod: ' + (live[0] || { name: INIT_POD }).name]);
      rows.push([i ? '6s' : '44s', 'Normal', 'ScalingReplicaSet', 'deployment/notify', `Scaled up replica set ${rs} from 0 to 1`]);
      if (rs !== c.rs && c.pods.every(p => p.status !== 'Pending' || !p.name.startsWith(rs + '-')))
        rows.push(['1s', 'Normal', 'ScalingReplicaSet', 'deployment/notify', `Scaled down replica set ${rs} from 1 to 0`]);
    });
    return rows;
  }
  function initLogs(s, m) {
    const c = s.cluster, a = words(m[1]).filter(x => !['-n', '--namespace', 'payments'].includes(x));
    let ctr = null, target = null;
    for (let i = 0; i < a.length; i++) {
      const x = a[i];
      if (x === '-c' || x === '--container') ctr = a[++i];
      else if (/^(-c|--container)=/.test(x)) ctr = x.split('=')[1];
      else if (x === '--tail') i++;
      else if (!x.startsWith('-')) target = x;
    }
    if (!target) return bad('error: expected \'logs [-f] [-p] (POD | TYPE/NAME) [-c CONTAINER]\'.');
    let p, pre = '';
    if (/^deploy(?:ment)?s?\/notify$/.test(target)) {
      p = c.pods.find(x => x.status !== 'Pending') || c.pods[0];
      if (!p) return bad('error: timed out waiting for the condition');
      if (c.pods.length > 1) pre = `Found ${c.pods.length} pods, using pod/${p.name}\n`;
    } else {
      const name = target.replace(/^pods?\//, '');
      p = c.pods.find(x => x.name === name);
      if (!p) return notFound('pods', name);
    }
    const inits = (p.tpl.initContainers || []).map(x => x.name);
    const all = [...(p.tpl.containers || []).map(x => x.name), ...inits];
    if (ctr && !all.includes(ctr)) return bad(`error: container ${ctr} is not valid for pod ${p.name}`);
    if (!ctr && inits.length) pre += `Defaulted container "notify" out of: ${all.map(x => inits.includes(x) ? x + ' (init)' : x).join(', ')}\n`;
    const name = ctr || 'notify';
    let body = '';
    if (p.status !== 'Pending') {
      if (name === 'check-config') body = record(s, 'initlog', 'config ok: gateway=sms.chaipay.example');
      else body = p.crash ? 'config not checked' : 'notify started';
    }
    return tailOf((pre + body).replace(/\n$/, ''), m);
  }
  function setResources(install) {
    return rule('set resources ' + dep + '[ /]notify((?: \\S+)+)', (s, m) => {
      const a = words(m[1]);
      const flag = k => { const i = a.findIndex(x => x === k); return i >= 0 ? a[i + 1] : a.find(x => x.startsWith(k + '='))?.slice(k.length + 1); };
      const only = flag('-c') ?? flag('--containers');
      const parse = v => Object.fromEntries((v || '').split(',').filter(Boolean).map(x => x.split('=')));
      const req = parse(flag('--requests')), lim = parse(flag('--limits'));
      if (!Object.keys(req).length && !Object.keys(lim).length) return bad('error: you must specify an update to requests or limits (in the form of --requests/--limits)');
      const doc = KG.cloneCluster(s.cluster.manifest), ps = podSpec(doc);
      const targets = [...(ps.initContainers || []), ...ps.containers].filter(x => !only || only === '*' || x.name === only);
      if (!targets.length) return bad(`error: unable to find container named ${only}`);
      for (const x of targets) {
        x.resources = x.resources || {};
        if (Object.keys(req).length) x.resources.requests = { ...(x.resources.requests || {}), ...req };
        if (Object.keys(lim).length) x.resources.limits = { ...(x.resources.limits || {}), ...lim };
      }
      if (JSON.stringify(doc) === JSON.stringify(s.cluster.manifest)) return '';   // asli: kuch nahi badla toh kuch nahi chhapta
      for (const [i, x] of ps.containers.entries()) for (const [r, l] of Object.entries(x.resources?.limits || {})) {
        const q = x.resources?.requests?.[r];
        if (q != null && qty(q) > qty(l)) return bad(`error: failed to patch resources update to pod template Deployment.apps "notify" is invalid: spec.template.spec.containers[${i}].resources.requests: Invalid value: "${q}": must be less than or equal to ${r} limit of ${l}`);
      }
      return install(s, doc, 'resource requirements updated');
    });
  }
  const nodeCols = rule('get (?:nodes?|no) -o custom-columns=(\\S+)', (s, m) => {
    const cols = m[1].replace(/^['"]|['"]$/g, '').split(',').map(x => x.split(':'));
    const val = (n, path) => ({ '.metadata.name': n.name, '.status.allocatable.memory': '12247744Ki', '.status.allocatable.cpu': '14' }[path] ?? '<none>');
    return record(s, 'nodes', KG.oncall.tbl([cols.map(x => x[0]), ...nodes.map(n => cols.map(x => val(n, x[1])))]));
  });
  const initPods = c => c.pods;
  const initMission = mission({
    file: initFile, source: initSource, resource: 'deployment.apps',
    goal: 'notify ko kisi worker par chalao. check-config ka step rehna chahiye. Release file notify.yaml hai.',
    cluster: { nodes, rsList: [INIT_RS], rs: INIT_RS,
      pods: [{ name: INIT_POD, labels: { app: 'notify' }, ready: '0/1', status: 'Pending', restarts: 0, age: '44s', ip: '', node: null,
        tpl: podSpec(KG.yaml.parse(initSource)), respawn: { name: 'notify-688ccb5f9b-5mm5r', labels: { app: 'notify' }, ready: '0/1', status: 'Pending', restarts: 0, age: '1s', ip: '', node: null, tpl: podSpec(KG.yaml.parse(initSource)) } }],
      deployments: [{ name: 'notify', ready: '0/1', upToDate: 1, available: 0, age: '44s' }] },
    onInstall: s => initSync(s.cluster),
    reads: [
      rule('describe (?:po|pods?)(?:[ /](\\S+)| (?:-l|--selector)[ =]app=notify)?', (s, m) => {
        const c = s.cluster, list = m[1] ? initPods(c).filter(p => p.name === m[1]) : initPods(c);
        if (m[1] && !list.length) return notFound('pods', m[1]);
        if (!list.length) return 'No resources found in payments namespace.';
        const out = many(list.map(p => initDescribe(c, p)));
        if (/FailedScheduling/.test(out)) record(s, 'sched', out);
        if (/Init Containers:/.test(out) && list.some(p => p.status === 'Pending')) record(s, 'initreq', out);
        return out;
      }),
      rule('describe ' + dep + '(?:[ /]notify)?', s => {
        const c = s.cluster, ok = c.pods.some(p => p.status === 'Running');
        return describeDeploy(c.manifest, { newRS: c.rs, revision: c.rsList.indexOf(c.rs) + 1,
          status: { updated: 1, total: c.pods.length, available: ok ? 1 : 0, unavailable: ok ? 0 : 1 },
          conditions: ok ? undefined : [['Available', 'False', 'MinimumReplicasUnavailable'], ['Progressing', 'True', 'ReplicaSetUpdated']],
          events: [['Normal', 'ScalingReplicaSet', '44s', 'deployment-controller', 'Scaled up replica set ' + INIT_RS + ' from 0 to 1']] });
      }),
      objectRead(dep, 'notify', c => c.manifest, (s, out, mode) => {
        if (/initContainers|check-config/.test(mode + out) && out.includes(String(podSpec(s.cluster.manifest).initContainers?.[0]?.resources?.requests?.memory)))
          record(s, 'initreq', out);
      }),
      rule('get (?:rs|replicasets?(?:\\.apps)?)', s => KG.oncall.tbl([['NAME', 'DESIRED', 'CURRENT', 'READY', 'AGE'],
        ...s.cluster.rsList.map((rs, i) => { const n = s.cluster.pods.filter(p => p.name.startsWith(rs + '-')).length;
          return [rs, n, n, s.cluster.pods.filter(p => p.name.startsWith(rs + '-') && p.status === 'Running').length, i ? '6s' : '44s']; })])),
      eventsRule(s => initEvents(s.cluster), (s, out) => { if (/FailedScheduling/.test(out)) record(s, 'sched', out); }),
      rule('logs (.+)', initLogs),
      nodeCols,
      rolloutRule('notify', c => initHealthy(c) ? { done: true } : { waiting: c.pods.some(p => p.status === 'Running') && c.pods.length > 1
        ? 'Waiting for deployment "notify" rollout to finish: 1 old replicas are pending termination...'
        : 'Waiting for deployment "notify" rollout to finish: 0 of 1 updated replicas are available...' }),
      remote('(\\S+)', '(.+)', (s, m) => {
        const name = m[1].replace(/^(pod|deploy(?:ment)?)\//, '');
        const p = s.cluster.pods.find(x => x.name === name || (name === 'notify' && /deploy/.test(m[1])));
        if (!p && !/^deploy/.test(m[1])) return notFound('pods', name);
        const running = s.cluster.pods.find(x => x.status === 'Running');
        if (!running) return bad(`error: unable to upgrade connection: container not found ("notify")`);
        return bad('(simulator: is mission mein exec ki zaroorat nahi — logs aur describe padho)');
      }),
    ],
    writes: install => [...resourceChanges(dep, 'notify', install), setResources(install),
      rule('rollout restart ' + dep + '[ /]notify', s => { s.cluster.restartAt = (s.cluster.restartAt || 0) + 1; initSync(s.cluster); return 'deployment.apps/notify restarted'; }),
      rule('scale ' + dep + '[ /]notify --replicas[ =](\\d+)', (s, m) => {
        s.cluster.manifest = { ...s.cluster.manifest, spec: { ...s.cluster.manifest.spec, replicas: Number(m[1]) } };
        initSync(s.cluster); s.cluster.fixedAt = s.history.length; return 'deployment.apps/notify scaled'; })],
    tasks: [seen('Scheduler ka message padho: Pod kisi worker par kyun nahi baitha.', 'sched'),
      seen('check-config (init container) ki memory request padho.', 'initreq'),
      after('Fix ke baad check-config ka log padho.', 'initlog', initHealthy)],
    solution: ['kubectl get pods -o wide', 'kubectl describe pod -l app=notify',
      "kubectl get deploy notify -o jsonpath='{.spec.template.spec.initContainers[*].resources.requests.memory}'",
      'kubectl get nodes -o custom-columns=NAME:.metadata.name,ALLOCATABLE:.status.allocatable.memory',
      edit(initFile, 'memory: 48Gi', 'memory: 16Mi'), 'kubectl apply -f notify.yaml', 'kubectl logs deploy/notify -c check-config'],
    why: ['Pod Pending hai aur NODE khaali hai. Matlab scheduler ne use kahin rakha hi nahi.',
      'Event kehta hai "Insufficient memory". Init Containers mein check-config 48Gi maang raha hai.',
      'jsonpath sirf init container ki request dikhata hai: 48Gi.',
      'Har worker ke paas ~11.6Gi hai. 48Gi kisi par fit nahi hota.',
      'check-config sirf ek chhoti file padhta hai. 16Mi kaafi hai.',
      'Naya template aata hai. Scheduler ab Pod ko worker par rakh deta hai.',
      '"config ok" ka matlab check bhi chala aur Pod bhi.'],
    hints: ['Pending Pod ka event padho. Phir Pod ke HAR container ki memory request dekho, init container bhi.',
      'check-config ek baar chalne wala init container hai. Uski 48Gi request poore Pod ki request ban jaati hai. Kisi worker mein itni memory nahi.'],
    cause: 'check-config init container ne 48Gi maangi. Scheduler Pod ki request aise ginta hai: sabse badi init request, ya saare app containers ka jod — jo bada ho. 48Gi kisi worker par fit nahi hua.',
    successText: 'notify chal gaya aur check-config ne config bhi jaanchi.<br>Agli baar: Pending Pod mein init containers ki request bhi padho.',
  });

  // ───────────────────────── 14. inc-env-order ─────────────────────────
  const envFile = 'notify.yaml';
  const envSource = `apiVersion: apps/v1
kind: Deployment
metadata:
  name: notify
  namespace: payments
spec:
  replicas: 1
  selector:
    matchLabels:
      app: notify
  template:
    metadata:
      labels:
        app: notify
    spec:
      enableServiceLinks: false
      containers:
      - name: notify
        image: busybox:1.36
        env:
        - name: DEST_URL
          value: http://$(LEDGER_HOST):8080/receipt
        - name: LEDGER_HOST
          value: ledger
        command:
        - sh
        - -c
        - 'while true; do case "$DEST_URL" in *\\$*) echo "invalid destination: literal variable in DEST_URL ($DEST_URL)";; *) if wget -qO- -T 3 "$DEST_URL" >/dev/null 2>&1; then echo "receipt sent to $DEST_URL"; else echo "send failed: $DEST_URL"; fi;; esac; sleep 5; done'
`;
  const ENV_KEY = JSON.stringify(podSpec(KG.yaml.parse(envSource))) + '|0';
  const ENV_POD = 'notify-6f4b949c6c-btr99', ENV_RS = 'notify-6f4b949c6c';
  const ledgerRow = { ...pod('ledger-5445fb4f4d-8dfwf', 'ledger', '10.244.1.75', worker), age: '8s' };
  const LEDGER_SVC = '10.96.118.40';
  const ledgerHosts = ['ledger', 'ledger.payments', 'ledger.payments.svc', 'ledger.payments.svc.cluster.local'];
  // kubelet ka expansion: upar se neeche. $(VAR) sirf tab badalta hai jab VAR pehle aa chuka ho. $$ → $. Baaki jaisa ka taisa.
  function expandEnv(list) {
    const known = {}, out = [];
    for (const e of list || []) {
      const v = e.value == null ? '' : String(e.value).replace(/\$\$|\$\(([A-Za-z_][A-Za-z0-9_.-]*)\)/g,
        (all, name) => all === '$$' ? '$' : Object.hasOwn(known, name) ? known[name] : all);
      known[e.name] = v; out.push([e.name, v]);
    }
    return out;
  }
  const envOf = c => podSpec(c.manifest).containers[0].env || [];
  const finalEnv = c => Object.fromEntries(expandEnv(envOf(c)));
  // DEST_URL ka nateeja: kya ledger tak pahunchta hai? (wget -T 3 ke saath)
  function reach(url) {
    if (url.includes('$')) return 'literal';
    const u = url.match(/^http:\/\/([^/:]+)(?::(\d+))?(\/[^?]*)?$/);
    if (!u) return 'bad';
    if (!ledgerHosts.includes(u[1]) && u[1] !== LEDGER_SVC) return 'bad';
    return (u[2] || '80') === '8080' && u[3] === '/receipt' ? 'ok' : 'bad';
  }
  const envLog = c => {
    const url = finalEnv(c).DEST_URL ?? '', r = reach(url);
    const line = r === 'literal' ? `invalid destination: literal variable in DEST_URL (${url})` : r === 'ok' ? `receipt sent to ${url}` : `send failed: ${url}`;
    return [line, line, line].join('\n');
  };
  const envHealthy = c => (c.manifest.spec.replicas ?? 1) > 0 && envOf(c).find(e => e.name === 'DEST_URL')?.value?.includes('$(LEDGER_HOST)') &&
    reach(finalEnv(c).DEST_URL ?? '') === 'ok';
  function envSync(c) {
    const rs = rsName(c, 'notify', ENV_KEY, ENV_RS), n = c.manifest.spec.replicas ?? 1;
    const name = rs === ENV_RS ? ENV_POD : rs + '-' + podSuffix(rs);
    c.pods = [ledgerRow, ...Array.from({ length: n }, (_, i) => ({ ...pod(i ? rs + '-' + podSuffix(rs + i) : name, 'notify', '10.244.2.' + (128 + i), worker2), age: rs === ENV_RS ? '8s' : '6s' }))];
    c.pods.forEach(p => { p.respawn = { ...p, name: p.name.replace(/-[^-]+$/, '-' + podSuffix(p.name + 'r')) }; });
    c.deployments = [{ name: 'ledger', ready: '1/1', upToDate: 1, available: 1, age: '8s' }, { name: 'notify', ready: n + '/' + n, upToDate: n, available: n, age: '8s' }];
  }
  const notifyPods = c => c.pods.filter(p => p.labels.app === 'notify');
  const envTarget = '(deploy(?:ment)?/notify|(?:pod/)?notify-\\S+|(?:pod/)?ledger-\\S+|deploy(?:ment)?/ledger)';
  function envExec(s, m) {
    const c = s.cluster, who = m[1].replace(/^pod\//, '');
    const isLedger = /ledger/.test(who);
    if (!/^deploy/.test(who) && !c.pods.some(p => p.name === who)) return notFound('pods', who);
    const a = words(m[2]);
    const env = isLedger ? [] : expandEnv(envOf(c));
    const hostname = isLedger ? ledgerRow.name : notifyPods(c)[0]?.name;
    const full = [['PATH', '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin'], ['HOSTNAME', hostname], ...env,
      ['KUBERNETES_PORT_443_TCP_PROTO', 'tcp'], ['KUBERNETES_PORT_443_TCP_PORT', '443'], ['KUBERNETES_PORT_443_TCP_ADDR', '10.96.0.1'],
      ['KUBERNETES_SERVICE_HOST', '10.96.0.1'], ['KUBERNETES_SERVICE_PORT', '443'], ['KUBERNETES_SERVICE_PORT_HTTPS', '443'],
      ['KUBERNETES_PORT', 'tcp://10.96.0.1:443'], ['KUBERNETES_PORT_443_TCP', 'tcp://10.96.0.1:443'], ['HOME', '/root']];
    const get = k => full.find(x => x[0] === k)?.[1];
    if (a[0] === 'printenv' || a[0] === 'env') {
      if (a.length === 1) { const out = full.map(x => x.join('=')).join('\n'); if (!isLedger) record(s, 'dest', out); return out; }
      const vals = a.slice(1).map(get);
      if (vals.some(v => v == null)) return bad([...vals.filter(v => v != null), 'command terminated with exit code 1'].join('\n'));
      if (!isLedger && a.includes('DEST_URL')) record(s, 'dest', vals.join('\n'));
      return vals.join('\n');
    }
    if (a[0] === 'sh' && a[1] === '-c' && /^echo /.test(a[2] || '')) {
      const out = a[2].slice(5).replace(/^['"]|['"]$/g, '').replace(/\$\{?([A-Za-z_]\w*)\}?/g, (_, k) => get(k) ?? '');
      if (!isLedger && /DEST_URL/.test(a[2])) record(s, 'dest', out);
      return out;
    }
    if (a[0] === 'wget') {
      const url = a.find(x => /^https?:\/\//.test(x) || /^ledger/.test(x));
      if (!url) return bad('(simulator: wget ko URL do, jaise wget -qO- http://ledger:8080/receipt)');
      const u = (/^http/.test(url) ? url : 'http://' + url).match(/^http:\/\/([^/]+?)(?::(\d+))?(\/.*)?$/);
      if (!u || !(ledgerHosts.includes(u[1]) || u[1] === LEDGER_SVC)) return bad(`wget: bad address '${u ? u[1] + (u[2] ? ':' + u[2] : '') : url}'\ncommand terminated with exit code 1`);
      if ((u[2] || '80') !== '8080' || (u[3] || '/') !== '/receipt' || !a.some(x => /^-\w*q/.test(x)))
        return bad('(simulator: is mission mein ledger ko aise poochho: wget -qO- http://ledger:8080/receipt)');
      return 'saved';
    }
    return KG.incidentKit.missingTool(a[0]);
  }
  // Shell ka $(...) : single quotes ke bahar ho toh bash use command maan kar chalata hai (khaali value + "command not found").
  function shellSubst(raw) {
    let out = '', q = '', errs = [];
    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i];
      if (q !== '"' && ch === "'") { q = q ? '' : "'"; out += ch; continue; }
      if (q !== "'" && ch === '"') { q = q ? '' : '"'; out += ch; continue; }
      const sub = q !== "'" && raw.slice(i).match(/^\$\(([^)]*)\)/);
      if (sub) { errs.push(`bash: ${sub[1].trim().split(/\s+/)[0]}: command not found`); i += sub[0].length - 1; continue; }
      out += ch;
    }
    return { out, errs };
  }
  function setEnv(install) {
    return rule('set env ' + dep + '[ /]notify(.*)', (s, m) => {
      const sh = shellSubst(m[1]);
      const say = text => sh.errs.length ? { err: [...sh.errs, text?.err ?? text].filter(Boolean).join('\n') } : text;
      const a = words(sh.out).filter(x => !['-n', '--namespace', 'payments'].includes(x));
      if (a.includes('--list') || a.includes('-l')) {
        const out = '# Deployment notify, container notify\n' + envOf(s.cluster).map(e => e.name + '=' + (e.value ?? '')).join('\n');
        return record(s, 'order', out);
      }
      const doc = KG.cloneCluster(s.cluster.manifest), env = podSpec(doc).containers[0].env = podSpec(doc).containers[0].env || [];
      const changes = a.filter(x => !x.startsWith('-'));
      if (!changes.length) return bad('error: at least one environment variable must be provided');
      for (const x of changes) {
        if (/^[A-Za-z_][\w.-]*-$/.test(x)) { const i = env.findIndex(e => e.name === x.slice(0, -1)); if (i >= 0) env.splice(i, 1); continue; }
        const eq = x.indexOf('=');
        if (eq < 1) return bad(`error: environment variables must be of the form key=value: ${x}`);
        const name = x.slice(0, eq), value = x.slice(eq + 1), e = env.find(v => v.name === name);
        if (e) e.value = value; else env.push({ name, value });     // asli: purana naam apni jagah, naya naam aakhir mein
      }
      if (JSON.stringify(doc) === JSON.stringify(s.cluster.manifest)) return say('');   // kuch nahi badla → kuch nahi chhapta (kind capture)
      return say(install(s, doc, 'env updated'));
    });
  }
  const envDescribe = (c, p) => p.labels.app === 'ledger'
    ? describePod(p, { containers: [{ name: 'ledger', image: 'busybox:1.36', command: ['sh', '-c', 'mkdir -p /www && echo saved > /www/receipt && exec httpd -f -p 8080 -h /www'] }] }, { events: podEvents(p.name, p.node, { containers: [{ name: 'ledger', image: 'busybox:1.36' }] }) })
    : describePod(p, podSpec(c.manifest), { events: podEvents(p.name, p.node, podSpec(c.manifest), { age: p.age, started: p.age }) });
  const envMission = mission({
    file: envFile, source: envSource, resource: 'deployment.apps',
    goal: 'notify ki receipts ledger tak pahunchao. DEST_URL LEDGER_HOST se hi bane (hardcode nahi). Release file notify.yaml hai.',
    cluster: { nodes, pods: [ledgerRow, { ...pod(ENV_POD, 'notify', '10.244.2.128', worker2), age: '8s' }],
      deployments: [{ name: 'ledger', ready: '1/1', upToDate: 1, available: 1, age: '8s' }, { name: 'notify', ready: '1/1', upToDate: 1, available: 1, age: '8s' }],
      services: [{ name: 'ledger', type: 'ClusterIP', clusterIP: LEDGER_SVC, ports: '8080/TCP', age: '8s' }] },
    onInstall: s => envSync(s.cluster),
    reads: [
      rule('logs (?:--tail[ =]\\d+ )?(deploy(?:ment)?/notify|(?:pod/)?notify-\\S+)(?: --tail[ =]\\d+)?', (s, m) => {
        const who = m[1].replace(/^pod\//, '');
        if (!/^deploy/.test(who) && !notifyPods(s.cluster).some(p => p.name === who)) return notFound('pods', who);
        return record(s, 'log', tailOf(envLog(s.cluster), m));
      }),
      rule('logs (?:--tail[ =]\\d+ )?(deploy(?:ment)?/ledger|(?:pod/)?ledger-\\S+)(?: --tail[ =]\\d+)?', () => ''),
      remote(envTarget, '(.+)', envExec),
      rule('describe (?:po|pods?)(?:[ /](\\S+)| (?:-l|--selector)[ =]app=(\\w+))?', (s, m) => {
        const c = s.cluster, list = m[1] ? c.pods.filter(p => p.name === m[1]) : m[2] ? c.pods.filter(p => p.labels.app === m[2]) : c.pods;
        if (m[1] && !list.length) return notFound('pods', m[1]);
        if (!list.length) return 'No resources found in payments namespace.';
        const out = many(list.map(p => envDescribe(c, p)));
        if (list.some(p => p.labels.app === 'notify')) record(s, 'order', out);
        return out;
      }),
      rule('describe ' + dep + '(?:[ /]notify)', s => record(s, 'order', describeDeploy(s.cluster.manifest, { newRS: notifyPods(s.cluster)[0]?.name.replace(/-[^-]+$/, '') }))),
      objectRead(dep, 'notify', c => c.manifest, (s, out) => { if (out.includes('LEDGER_HOST') && out.includes('DEST_URL')) record(s, 'order', out); }),
      rule('get (?:svc|services?)(?:[ /]ledger)? -o wide', () => KG.oncall.tbl([['NAME', 'TYPE', 'CLUSTER-IP', 'EXTERNAL-IP', 'PORT(S)', 'AGE', 'SELECTOR'], ['ledger', 'ClusterIP', LEDGER_SVC, '<none>', '8080/TCP', '8s', 'app=ledger']])),
    ],
    writes: install => [...resourceChanges(dep, 'notify', install), setEnv(install),
      rule('rollout restart ' + dep + '[ /]notify', s => { s.cluster.restartAt = (s.cluster.restartAt || 0) + 1; envSync(s.cluster); return 'deployment.apps/notify restarted'; }),
      rolloutRule('notify', () => ({ done: true })),
      rule('scale ' + dep + '[ /]notify --replicas[ =](\\d+)', (s, m) => {
        s.cluster.manifest = { ...s.cluster.manifest, spec: { ...s.cluster.manifest.spec, replicas: Number(m[1]) } };
        envSync(s.cluster); s.cluster.fixedAt = s.history.length; return 'deployment.apps/notify scaled'; })],
    tasks: [seen('notify ka log padho.', 'log'), seen('Pod ke andar DEST_URL ki asli value padho.', 'dest'),
      seen('Deployment mein env ki list upar se neeche padho.', 'order'), after('Fix ke baad notify ka log dobara padho.', 'log', envHealthy)],
    solution: ['kubectl logs deploy/notify --tail=3', 'kubectl exec deploy/notify -- printenv DEST_URL', 'kubectl exec deploy/notify -- printenv LEDGER_HOST',
      "kubectl get deploy notify -o jsonpath='{.spec.template.spec.containers[0].env[*].name}'",
      edit(envFile, '        - name: DEST_URL\n          value: http://$(LEDGER_HOST):8080/receipt\n        - name: LEDGER_HOST\n          value: ledger',
        '        - name: LEDGER_HOST\n          value: ledger\n        - name: DEST_URL\n          value: http://$(LEDGER_HOST):8080/receipt'),
      'kubectl apply -f notify.yaml', 'kubectl logs deploy/notify --tail=2'],
    why: ['Log mein DEST_URL ke andar $(LEDGER_HOST) jaisa ka taisa dikhta hai.', 'Pod ke andar bhi DEST_URL mein variable bhara nahi gaya.',
      'LEDGER_HOST ki value "ledger" maujood hai. Toh value ki kami nahi hai.',
      'List mein DEST_URL pehle aata hai, LEDGER_HOST baad mein.',
      'LEDGER_HOST ko DEST_URL se upar rakho. Kubernetes upar se neeche bharta hai.',
      'Naya Pod nayi order ke saath banta hai.', '"receipt sent" ka matlab URL bhara aur ledger tak pahuncha.'],
    hints: ['notify ke andar DEST_URL ki final value padho. Phir Deployment ki env list ka order dekho.',
      'Kubernetes $(NAAM) ko tabhi bharta hai jab woh naam list mein PEHLE aa chuka ho. Yahan LEDGER_HOST, DEST_URL ke baad aata hai.'],
    cause: 'DEST_URL list mein LEDGER_HOST se pehle tha. Kubernetes env ko upar se neeche bharta hai, isliye $(LEDGER_HOST) bina bhare reh gaya.',
    successText: 'Receipts ledger tak pahunch gayi.<br>Agli baar: jo variable doosre mein use ho, use list mein pehle rakho.',
  });

  KG.registerLevels('incidents', [
    level({
      id: 'inc-init-request', dir: '32-init-request', icon: '🧮', title: 'Chhota app, bahut badi request', badge: 'Request Jaasoos', mission: initMission,
      story: 'ChaiPay ki SMS receipts band hain. Namespace <code>payments</code> mein naya notify Pod <code>Pending</code> hai. Notify app sirf 32Mi memory maangta hai. Release mein ek naya "config check" step juda tha.',
      tools: '<code>kubectl describe pod</code> mein Events padho. Wahan scheduler likhta hai ki Pod kahin kyun nahi baitha. Init container app se pehle ek baar chalta hai aur khatam ho jaata hai. <code>kubectl get nodes -o custom-columns=...</code> worker ki memory dikhata hai.',
      objectives: ['Pending Pod ka scheduler event padho.', 'Pod ke har container ki request jodo.'],
      success: ['Main bata sakta hoon ki scheduler Pod ki memory kaise ginta hai.', 'Main bina check hataye Pod chala sakta hoon.'],
      first: [
        question('Sabse pehle kya jaanchoge?', ['Notify ki memory limit badhaunga', 'Pending Pod ka scheduler event', 'Worker nodes restart karunga'], 1,
          ['Limit badhane se pehle dekho ki Pod ruka kyun hai.', 'Scheduler event mein Pod ke na baithne ki wajah likhi hoti hai.', 'Restart se scheduler ka faisla nahi badalta. Pehle wajah padho.']),
        question('Event "Insufficient memory" kehta hai. App 32Mi maangta hai. Ab kya padhoge?', ['Pod ke har container ki request', 'Notify ke logs aur restart count', 'Ledger Service ke endpoints'], 0,
          ['Pod mein app ke alawa aur containers bhi ho sakte hain. Sab ki request padho.', 'Pending Pod ka app abhi chala hi nahi. Logs khaali honge.', 'Endpoints traffic ke liye hain. Pod abhi kisi node par hai hi nahi.'])],
      transfer: [
        question('Init container 2Gi maangta hai. App ke do containers 300Mi + 300Mi. Scheduler kitni memory dhoondhega?', ['2.6Gi', '600Mi', '2.0Gi'], 2,
          ['Init container app se pehle chalke khatam hota hai. Uski request app ke saath nahi judti.', '600Mi app containers ka jod hai. Par init 2Gi bada hai.', 'Sabse badi init request (2Gi) ya app ka jod (600Mi) — jo bada ho. Yahan 2Gi.']),
        question('Teammate ne notify ki request 32Mi se 16Mi kar di. Pod abhi bhi Pending. Kyun?', ['Scheduler ko restart chahiye', 'Init ki badi request wahi hai', 'Limit bhi saath ghataani thi'], 1,
          ['Scheduler apne aap dobara koshish karta hai.', 'Pod ki asli request init ki 48Gi se tay ho rahi hai. App ki request ghatane se kuch nahi badla.', 'Limit scheduling mein nahi ginti. Request ginti hai.'])],
      interview: [
        question('Init container ki request zero kar di. Kya khatra hai?', ['Init ko memory hi nahi milegi', 'Pod BestEffort ban sakta hai', 'Init container skip ho jaayega'], 1,
          ['Request zero ho tab bhi container chalta hai.', 'Kisi container ki request na ho toh Pod ki QoS gir sakti hai. Memory tight hone par pehle wahi nikala jaata hai.', 'Init container hamesha chalta hai. Request se skip nahi hota.']),
        question('kubectl set resources bina -c ke chalaya. Kya badlega?', ['Sirf pehla app container', 'Sirf init containers', 'Init aur app dono par'], 2,
          ['-c na do toh saare containers badalte hain.', 'Init ke saath app containers bhi badalte hain.', 'Bina -c ke init aur app, dono containers ki request badal jaati hai.']),
        question('Pod Pending hai. Fix ke baad pehli jaanch kya hai?', ['Init container ka log padho', 'Node ka memory graph dekho', 'notify Service ko curl karo'], 0,
          ['"config ok" dikhata hai ki check chala aur Pod worker par baith gaya.', 'CPU graph se Pod ka check nahi dikhta.', 'notify ka koi Service nahi hai. Woh receipts bhejta hai.'])],
      cards: [['Pod ki memory request kaise ginti hai?', 'Sabse badi init request YA app containers ka jod. Jo bada ho.'],
        ['Pending Pod ke logs khaali kyun?', 'Container chala hi nahi. Pehle scheduler event padho.'],
        ['set resources -c kya karta hai?', 'Sirf us naam wale container ko badalta hai. Bina -c ke sab badalte hain.']],
      practice: 'Pending Pod ka event padho. check-config ki request theek karo. Phir uska log padho.',
    }),
    level({
      id: 'inc-env-order', dir: '33-env-order', icon: '🔗', title: 'Variable jo bhara hi nahi', badge: 'Order Jaasoos', mission: envMission,
      story: 'ChaiPay ki receipts ledger tak nahi pahunch rahi. Namespace <code>payments</code> mein notify chal raha hai, restart bhi nahi ho raha. Kal release mein ledger ka pata ek alag variable <code>LEDGER_HOST</code> mein daala gaya tha.',
      tools: '<code>kubectl exec deploy/notify -- printenv DEST_URL</code> Pod ke andar variable ki asli value dikhata hai. <code>-o jsonpath=\'{...env[*].name}\'</code> env ki list ka order dikhata hai. Kubernetes <code>$(NAAM)</code> ko khud bharta hai, shell nahi.',
      objectives: ['Pod ke andar DEST_URL ki asli value padho.', 'Env list ka order samjho.'],
      success: ['Main bata sakta hoon ki $(NAAM) kab bharta hai aur kab nahi.', 'Main bina URL hardcode kiye receipts chala sakta hoon.'],
      first: [
        question('Log mein URL ke andar $(LEDGER_HOST) dikh raha hai. Pehle kya jaanchoge?', ['Ledger Service ke endpoints', 'Pod mein DEST_URL ki value', 'Notify ki image ka version'], 1,
          ['Endpoints tab kaam aate jab URL sahi hota. Yahan URL hi adhoora hai.', 'printenv batata hai ki Pod ko asal mein kya value mili.', 'Image wahi hai. Value Kubernetes se aati hai, image se nahi.']),
        question('Pod mein LEDGER_HOST=ledger maujood hai. Phir DEST_URL kyun nahi bhara?', ['LEDGER_HOST list mein baad mein hai', 'LEDGER_HOST ki value hi galat hai', 'Container mein koi shell nahi hai'], 0,
          ['Kubernetes upar se neeche bharta hai. Baad wala naam pehle wale mein use nahi hota.', 'Value "ledger" sahi hai. Ledger Service ka naam bhi yahi hai.', '$(NAAM) Kubernetes bharta hai, container ka shell nahi.'])],
      transfer: [
        question('List: A=$(B)-x, B=hello, C=$(B)-y. Pod mein A aur C kya honge?', ['A=hello-x, C=hello-y', 'A=$(B)-x, C=hello-y', 'A=$(B)-x, C=$(B)-y'], 1,
          ['A ke time B abhi list mein nahi aaya tha.', 'A ke upar B nahi hai, isliye A literal rehta hai. C ke upar B hai, isliye C bhar jaata hai.', 'C ke upar B aa chuka hai. C bhar jaata hai.']),
        question('Teammate ne DEST_URL mein ${LEDGER_HOST} likh diya. Kya hoga?', ['Kubernetes ise bhar dega', 'Value jaisi ki taisi rahegi', 'Pod start hi nahi hoga'], 1,
          ['Kubernetes sirf $(NAAM) pehchanta hai, ${NAAM} nahi.', '${...} shell ka tareeka hai. Yahan koi shell value nahi bharta.', 'Pod chalega. Bas value literal rahegi.'])],
      interview: [
        question('kubectl set env se DEST_URL dobara usi value par set kiya. Order badlega?', ['Haan, naam aakhir mein jaayega', 'Nahi, naam apni jagah rahega', 'Haan, list alphabet se lagegi'], 1,
          ['Purana naam apni jagah rehta hai. Sirf naya naam aakhir mein judta hai.', 'set env maujood naam ki value badalta hai, jagah nahi.', 'Kubernetes list ko sort nahi karta.']),
        question('Terminal mein likha: kubectl set env deploy/notify DEST_URL=http://$(LEDGER_HOST):8080/receipt. Kya hua?', ['Kubernetes ko $(LEDGER_HOST) mila', 'Bash ne use command samjha', 'kubectl ne error de diya'], 1,
          ['Bina single quote ke bash pehle $(...) chalata hai. Kubernetes tak khaali value pahunchti hai.', 'Bash ne LEDGER_HOST naam ki command dhoondhi. Woh nahi mili, toh value khaali ho gayi.', 'kubectl ko toh khaali value mili. Woh khushi se laga deta hai.']),
        question('Literal $(NAAM) chahiye, bina bhare. Kya likhoge?', ['\\$(NAAM)', '$$(NAAM)', '"$(NAAM)"'], 1,
          ['Backslash yahan kaam nahi karta.', '$$ Kubernetes ke liye ek $ ban jaata hai. Value literal rehti hai.', 'Quotes YAML ke hain. Kubernetes phir bhi bhar dega.'])],
      cards: [['$(NAAM) kab bharta hai?', 'Jab NAAM list mein usse pehle aa chuka ho.'],
        ['${NAAM} Kubernetes bharta hai?', 'Nahi. Yeh shell ka tareeka hai. Kubernetes ise chhod deta hai.'],
        ['set env order badalta hai?', 'Nahi. Maujood naam apni jagah. Naya naam aakhir mein.']],
      practice: 'DEST_URL ki asli value padho. Env ka order dekho. LEDGER_HOST ko upar rakho.',
    }),
  ]);
})();
