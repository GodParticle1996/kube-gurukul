/* 🚨 Prod Incidents — levels 21–24, real labs 40–43.
   Kind v1.37. Original transcripts: jobs/incidents/out/cap-b6 (out-q, out-q2, out-p2, out-s, out-f), notes in out/kind-outputs-b6.md. */
(function () {
  const { level, question, edit, rule, record, seen, after, podSpec, words, bad, notFound, objectRead,
    rsHash, podSuffix, describeTable, describeDeploy, describePod, controllerMission, resourceView, eventView, eligibleNodes, tabwrite, qty, remote, rolloutView, tailOf, eventsRule, getEvents, podEvents } = KG.incidentKit;
  const tbl = rows => KG.oncall.tbl(rows);
  const dep = '(?:deploy|deployments?(?:\\.apps)?)';
  const raw = (re, out) => ({ re, out });

  // ───────────────────────── 21. inc-quota-surge ─────────────────────────
  const qFile = 'ledger.yaml';
  const qSource = `apiVersion: apps/v1
kind: Deployment
metadata:
  name: ledger
  namespace: payments
spec:
  replicas: 3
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
        image: nginx:1.27-alpine
        env:
        - name: LEDGER_VERSION
          value: v2
        resources:
          requests:
            cpu: 200m
            memory: 64Mi
          limits:
            memory: 64Mi
`;
  const Q_OLD = 'ledger-666c54bd7f', Q_NEW = 'ledger-f7584cbf8', Q_RESTART = 'ledger-5bcfff5495';
  const QUOTA_KIND = '(?:quota|resourcequotas?)';
  const milli = v => Math.round(qty(v ?? 0) * 1000);
  const cpuText = m => m % 1000 === 0 ? String(m / 1000) : m + 'm';
  const qVersion = spec => spec.containers[0].env?.find(e => e.name === 'LEDGER_VERSION')?.value || '';
  const qReq = spec => milli(spec.containers[0].resources?.requests?.cpu);
  const W1 = 'gurukul-worker', W2 = 'gurukul-worker2';
  const WAIT0 = 'Waiting for deployment "ledger" rollout to finish: 0 out of 3 new replicas have been updated...';
  const DEADLINE = 'error: deployment "ledger" exceeded its progress deadline';
  // Pehle se chalti v1 template: wahi file, bas LEDGER_VERSION v1.
  const v1Spec = (() => { const d = KG.yaml.parse(qSource); d.spec.template.spec.containers[0].env[0].value = 'v1'; return d.spec.template.spec; })();
  const keyOf = (spec, restarts) => JSON.stringify(spec) + '|' + restarts;
  const KEY_V1 = keyOf(v1Spec, 0), KEY_V2 = keyOf(KG.yaml.parse(qSource).spec.template.spec, 0);
  const qPodRow = (rs, suffix, i, age) => ({ name: rs + '-' + suffix, labels: { app: 'ledger', 'pod-template-hash': rs.slice(7) },
    ready: '1/1', status: 'Running', restarts: 0, age, ip: ['10.244.1.201', '10.244.2.38', '10.244.2.39'][i % 3], node: [W1, W2, W2][i % 3], rs });
  const OLD_SUFFIX = ['68g5j', 'pflvk', 'pjtqv'];
  const qFails = rs => {
    // Kind capture: 9 alag FailedCreate events, phir "(combined from similar events)".
    const names = rs === Q_NEW ? ['xgzcs', 'kcl28', 'lgmxm', '8sq9c', 'zqq4k', 'jbtms', 'r7pnk', 's2pws', 'cvprk', '75l4n']
      : Array.from({ length: 10 }, (_, i) => podSuffix(rs + i));
    return names.map(n => `pods "${rs}-${n}" is forbidden: exceeded quota: payments-quota, requested: requests.cpu=200m, used: requests.cpu=600m, limited: requests.cpu=600m`);
  };
  function qSync(c, verb) {
    if (verb === 'restart') c.restarts++;
    const spec = podSpec(c.manifest), key = keyOf(spec, c.restarts);
    let set = c.sets.find(x => x.key === key);
    if (!set) {
      const name = key === KEY_V1 ? Q_OLD : key === KEY_V2 ? Q_NEW : c.restarts === 1 && keyOf(spec, 0) === KEY_V2 ? Q_RESTART : 'ledger-' + rsHash(key).slice(0, 10);
      set = { name, key, spec: KG.cloneCluster(spec), revision: ++c.rev, age: '0s' };
      c.sets.push(set);
    } else if (set.name !== c.live) set.revision = ++c.rev;
    const n = c.manifest.spec.replicas ?? 1, st = c.manifest.spec.strategy || {}, ru = st.rollingUpdate || {};
    const count = (v, round) => String(v).endsWith('%') ? round(n * parseFloat(v) / 100) : Number(v);
    const recreate = st.type === 'Recreate';
    const surge = recreate ? 0 : count(ru.maxSurge ?? '25%', Math.ceil), unav = recreate ? n : count(ru.maxUnavailable ?? '25%', Math.floor);
    c.maxReplicas = n + surge;
    const live = c.sets.find(x => x.name === c.live), req = qReq(set.spec), liveReq = qReq(live.spec);
    const fit = Math.min(n, Math.floor(c.hard / Math.max(req, 1)));
    if (set.name === c.live) {
      c.stuck = false; c.want = null;
      if (c.pods.length > fit) c.pods = c.pods.slice(0, fit);
      while (c.pods.length < fit) c.pods.push(qPodRow(set.name, podSuffix(set.name + c.pods.length + c.restarts), c.pods.length, '6s'));
      c.short = n - c.pods.length;
      return;
    }
    const free = c.hard - c.pods.length * liveReq;
    const viaSurge = surge >= 1 && free >= req, viaKill = unav >= 1 && free + liveReq * Math.min(unav, c.pods.length) >= req;
    if (recreate || viaSurge || viaKill) {
      const old = c.live;
      c.live = set.name; c.stuck = false; c.want = null; c.deadline = false; c.rolled = true;
      c.minDuring = recreate ? 0 : viaSurge ? n : n - unav;
      c.pods = Array.from({ length: fit }, (_, i) => qPodRow(set.name, set.name === Q_RESTART ? ['6pj94', 'lm9wf', 'vm52s'][i] ?? podSuffix(set.name + i) : podSuffix(set.name + i), i, ['3s', '4s', '1s'][i] || '2s'));
      c.short = n - fit;
      c.history.push(old);
      return;
    }
    c.stuck = true; c.want = set.name; c.wantDesired = Math.max(1, Math.min(surge, n)); c.short = 0; c.stuckOn = set.name;
    if (verb !== 'initial') c.deadline = false;
  }
  const qSets = c => c.sets.map(x => {
    const desired = x.name === c.live ? c.pods.length + (c.short || 0) : x.name === c.want ? c.wantDesired : 0;
    const current = x.name === c.live ? c.pods.length : 0;
    return { ...x, desired, current, ready: current, age: x.name === Q_OLD ? '26h' : x.name === Q_NEW ? '9m' : x.age };
  });
  const qStatus = c => {
    const ready = c.pods.length, desiredSum = qSets(c).reduce((a, x) => a + x.desired, 0);
    return { readyReplicas: ready, availableReplicas: ready, updatedReplicas: c.stuck ? 0 : ready, unavailable: Math.max(0, desiredSum - ready) };
  };
  const qOK = c => !c.deleted && !c.stuck && !c.short && qVersion(c.sets.find(x => x.name === c.live).spec) === 'v2' && c.pods.length === 3 &&
    c.hard === 600 && qReq(podSpec(c.manifest)) === 200 && c.minDuring >= 2 && podSpec(c.manifest).containers[0].image === 'nginx:1.27-alpine';
  // Fix ke baad (maxSurge 0, maxUnavailable 1): pehle purana Pod ghatta hai, phir naya badhta hai — ek-ek karke.
  const qRollEvents = c => {
    const from = c.history[c.history.length - 1], to = c.live;
    // Atke rollout ka pehla event (nayi ReplicaSet 0 → 1) bhi list mein rehta hai (kind capture: describe deploy after fix).
    const early = c.stuckOn === to ? [['9m', 'Normal', 'ScalingReplicaSet', `Scaled up replica set ${to} from 0 to 1`]] : [];
    return [...early, ['20s', 'Normal', 'ScalingReplicaSet', `Scaled down replica set ${from} from 3 to 2`], ['18s', 'Normal', 'ScalingReplicaSet', `Scaled up replica set ${to} from 1 to 2`],
      ['15s', 'Normal', 'ScalingReplicaSet', `Scaled down replica set ${from} from 2 to 1`], ['13s', 'Normal', 'ScalingReplicaSet', `Scaled up replica set ${to} from 2 to 3`],
      ['10s', 'Normal', 'ScalingReplicaSet', `Scaled down replica set ${from} from 1 to 0`]];
  };
  function qEvents(c) {
    if (!c.stuck) return c.rolled ? qRollEvents(c).map(([age, type, reason, msg]) => [age, type, reason, 'deployment/ledger', msg]) : [];
    const f = qFails(c.want);
    return [['9m', 'Normal', 'ScalingReplicaSet', 'deployment/ledger', `Scaled up replica set ${c.want} from 0 to ${c.wantDesired}`],
      ...f.slice(0, 9).map(m => ['9m', 'Warning', 'FailedCreate', 'replicaset/' + c.want, 'Error creating: ' + m]),
      ['3m39s', 'Warning', 'FailedCreate', 'replicaset/' + c.want, '(combined from similar events): Error creating: ' + f[9]]];
  }
  function rsDescribe(x, c) {
    const fake = { metadata: { name: 'ledger' }, spec: { replicas: 3, selector: { matchLabels: { app: 'ledger' } },
      template: { metadata: { labels: { app: 'ledger', 'pod-template-hash': x.name.slice(7) } }, spec: x.spec } } };
    const tpl = describeDeploy(fake).split('\n');
    const pt = tpl.slice(tpl.indexOf('Pod Template:'), tpl.indexOf('Conditions:')).join('\n');
    const head = tabwrite([`Name:\t${x.name}`, 'Namespace:\tpayments', `Selector:\tapp=ledger,pod-template-hash=${x.name.slice(7)}`,
      'Labels:\tapp=ledger', `\tpod-template-hash=${x.name.slice(7)}`,
      'Annotations:\tdeployment.kubernetes.io/desired-replicas: 3', `\tdeployment.kubernetes.io/max-replicas: ${c.maxReplicas}`, `\tdeployment.kubernetes.io/revision: ${x.revision}`,
      'Controlled By:\tDeployment/ledger', `Replicas:\t${x.current} current / ${x.desired} desired`, `Pods Status:\t${x.current} Running / 0 Waiting / 0 Succeeded / 0 Failed`]);
    // "Events:" usi tabwriter block mein hai jismein Tolerations (kind capture): value ki column wahi.
    const last = pt.split('\n').pop(), col = last.indexOf('<none>');
    if (x.name !== c.want) return head + '\n' + pt + '\n' + 'Events:'.padEnd(col) + '<none>';
    const f = qFails(x.name);
    const ev = [...f.slice(0, 9).map(m => ['Warning', 'FailedCreate', '9m', 'replicaset-controller', 'Error creating: ' + m]),
      ['Warning', 'FailedCreate', '3m39s (x14 over 9m)', 'replicaset-controller', '(combined from similar events): Error creating: ' + f[9]]];
    return head + '\n' + pt + '\nConditions:\n  Type             Status  Reason\n  ----             ------  ------\n  ReplicaFailure   True    FailedCreate\nEvents:\n' +
      describeTable([['Type', 'Reason', 'Age', 'From', 'Message'], ['----', '------', '----', '----', '-------'], ...ev]);
  }
  const quotaSeen = (s, out) => { if (/exceeded quota/.test(out)) record(s, 'quota', out); };
  const qRS = resourceView({ aliases: '(?:rs|replicasets?(?:\\.apps)?)', resource: 'replicasets.apps',
    objects: c => c.deleted ? [] : qSets(c).sort((a, b) => a.name < b.name ? -1 : 1).map(x => ({ apiVersion: 'apps/v1', kind: 'ReplicaSet',
      metadata: { name: x.name, namespace: 'payments', labels: { app: 'ledger', 'pod-template-hash': x.name.slice(7) } },
      spec: { replicas: x.desired, template: { spec: x.spec } }, status: { replicas: x.current, readyReplicas: x.ready }, age: x.age, x })),
    columns: w => ['NAME', 'DESIRED', 'CURRENT', 'READY', 'AGE', ...(w ? ['CONTAINERS', 'IMAGES', 'SELECTOR'] : [])],
    cells: (d, w) => [d.metadata.name, d.spec.replicas, d.status.replicas, d.status.readyReplicas, d.age,
      ...(w ? ['ledger', d.spec.template.spec.containers[0].image, 'app=ledger,pod-template-hash=' + d.metadata.name.slice(7)] : [])],
    describe: (d, c) => rsDescribe(qSets(c).find(x => x.name === d.metadata.name), c),
    observe: (s, out) => { quotaSeen(s, out); if (/DESIRED/.test(out) && s.cluster.stuck) record(s, 'sets', out); } });
  const quotaUsed = c => c.pods.length * qReq(c.sets.find(x => x.name === c.live).spec);
  const qMission = controllerMission({
    file: qFile, source: qSource, nodeAge: '3d20h',
    cluster: { hard: 600, restarts: 0, rev: 1, sets: [{ name: Q_OLD, key: KEY_V1, spec: KG.cloneCluster(v1Spec), revision: 1 }], live: Q_OLD,
      pods: OLD_SUFFIX.map((x, i) => qPodRow(Q_OLD, x, i, '26h')), history: [], deadline: true, minDuring: 3 },
    sync: (c, verb) => { qSync(c, verb); if (verb === 'initial') c.deadline = true; },
    status: qStatus, age: () => '26h',
    specFor: (c, p) => (c.sets.find(x => x.name === p.rs) || c.sets[0]).spec,
    podOptions: (c, p) => ({ owner: 'ReplicaSet/' + p.rs }),
    describe: (d, c) => {
      const st = qStatus(c), live = c.live;
      const deadline = [['Available', 'True', 'MinimumReplicasAvailable'], ['ReplicaFailure', 'True', 'FailedCreate'], ['Progressing', 'False', 'ProgressDeadlineExceeded']];
      const fresh = [['Available', 'True', 'MinimumReplicasAvailable'], ['Progressing', 'True', 'NewReplicaSetCreated'], ['ReplicaFailure', 'True', 'FailedCreate']];
      const out = describeDeploy(d, { status: { updated: st.updatedReplicas, total: c.pods.length, available: c.pods.length, unavailable: st.unavailable },
        conditions: c.stuck ? (c.deadline ? deadline : fresh) : undefined, revision: Math.max(...c.sets.map(x => x.revision)),
        // Rollout ke baad purani ReplicaSets "(0/0 replicas created)" ke saath dikhti hain (kind capture).
        oldRS: c.stuck ? [`${live} (${c.pods.length}/${c.pods.length} replicas created)`, ...c.sets.filter(x => x.name !== live && x.name !== c.want).map(x => x.name + ' (0/0 replicas created)')].join(', ')
          : c.sets.filter(x => x.name !== live).map(x => x.name + ' (0/0 replicas created)').join(', ') || '<none>',
        newRS: c.stuck ? c.want : live, newCount: c.stuck ? `0/${c.wantDesired}` : null,
        events: c.stuck ? [['Normal', 'ScalingReplicaSet', '9m', 'deployment-controller', `Scaled up replica set ${c.want} from 0 to ${c.wantDesired}`]]
          : c.rolled ? qRollEvents(c).map(([age, type, reason, msg]) => [type, reason, age, 'deployment-controller', msg]) : [] });
      return out;
    },
    reads: [qRS,
      eventView(c => qEvents(c), quotaSeen),
      rule(`(?:get ${QUOTA_KIND}(?:[ /]payments-quota)?)`, (s) => record(s, 'math', tbl([['NAME', 'REQUEST', 'LIMIT', 'AGE'],
        ['payments-quota', `requests.cpu: ${cpuText(quotaUsed(s.cluster))}/${cpuText(s.cluster.hard)}`, '', '26h']]))),
      rule(`describe ${QUOTA_KIND}(?:[ /]payments-quota)?`, s => record(s, 'math', `Name:         payments-quota
Namespace:    payments
Resource      Used  Hard
--------      ----  ----
requests.cpu  ${cpuText(quotaUsed(s.cluster)).padEnd(4)}  ${cpuText(s.cluster.hard)}`)),
      rule('rollout status ' + dep + '[ /]ledger((?: (?:--watch(?:=\\w+)?|-w|--timeout[ =][\\w.]+))*)', (s, m) => {
        const c = s.cluster;
        if (c.deleted) return notFound('deployments.apps', 'ledger');
        if (c.stuck) {
          if (c.deadline) return bad(DEADLINE);
          if (/--timeout/.test(m[1] || '')) return bad(WAIT0 + '\nerror: timed out waiting for the condition');
          c.deadline = true;
          return bad(WAIT0 + '\n' + DEADLINE);
        }
        if (c.short) return bad(`Waiting for deployment "ledger" rollout to finish: ${c.pods.length} of ${c.pods.length + c.short} updated replicas are available...` +
          (/--timeout/.test(m[1] || '') ? '\nerror: timed out waiting for the condition' : ''));
        let out = 'deployment "ledger" successfully rolled out';
        if (c.rolled && c.statusAt !== c.fixedAt) out = [0, 1, 2].map(i => `Waiting for deployment "ledger" rollout to finish: ${i} out of 3 new replicas have been updated...`)
          .concat('Waiting for deployment "ledger" rollout to finish: 2 of 3 updated replicas are available...', out).join('\n');
        c.statusAt = c.fixedAt;
        return qOK(c) ? record(s, 'done', out) : out;
      }),
      rule('rollout history ' + dep + '[ /]ledger', s => 'deployment.apps/ledger \nREVISION  CHANGE-CAUSE\n' +
        [...new Set(s.cluster.sets.map(x => x.revision))].sort((a, b) => a - b).map(r => String(r).padEnd(10) + '<none>').join('\n') + '\n'),
      remote('(\\S+)', 'printenv LEDGER_VERSION', (s, m) => {
        const c = s.cluster, name = m[1].replace(/^pod\//, '');
        const p = /^deploy(?:ment)?\/ledger$/.test(m[1]) ? c.pods[0] : c.pods.find(x => x.name === name);
        return p ? qVersion(c.sets.find(x => x.name === p.rs).spec) : notFound('pods', name);
      }),
    ],
    writes: (install, sync) => [
      rule('rollout undo ' + dep + '[ /]ledger', s => {
        const c = s.cluster;
        if (c.deleted) return notFound('deployments.apps', 'ledger');
        const prev = c.stuck ? c.sets.find(x => x.name === c.live) : c.sets.find(x => x.name === c.history[c.history.length - 1]);
        if (!prev) return bad('error: no rollout history found for deployment "ledger"');
        c.manifest.spec.template.spec = KG.cloneCluster(prev.spec); c.restarts = Number(prev.key.split('|').pop());
        sync(c, 'undo'); s.cluster.fixedAt = s.history.length;
        return "Warning: resource deployments/ledger was previously managed with 'kubectl apply'. Rolling back will not update the kubectl.kubernetes.io/last-applied-configuration annotation, which may cause unexpected behavior on future 'kubectl apply' operations. Consider using 'kubectl apply' with your previous configuration file instead.\ndeployment.apps/ledger rolled back";
      }),
      rule(`patch ${QUOTA_KIND}[ /]payments-quota (.+)`, (s, m) => {
        const args = words(m[1]), i = args.findIndex(a => a === '-p' || a === '--patch');
        let v;
        try { v = JSON.parse(i >= 0 ? args[i + 1] : args.find(a => a.startsWith('-p=') || a.startsWith('--patch=')).split('=').slice(1).join('=')).spec.hard['requests.cpu']; } catch { v = null; }
        if (v == null || Number.isNaN(milli(v))) return bad('(simulator) Is mission mein quota ka sirf spec.hard."requests.cpu" badla ja sakta hai.');
        s.cluster.hard = milli(v); sync(s.cluster, 'quota'); s.cluster.fixedAt = s.history.length;
        return 'resourcequota/payments-quota patched';
      }),
      rule('delete (?:pod|po)[ /](ledger-[\\w-]+)', (s, m) => {
        const p = s.cluster.pods.find(x => x.name === m[1]);
        if (!p) return notFound('pods', m[1]);
        p.name = p.rs + '-' + podSuffix(p.name + 'x'); p.age = '7s';
        return `pod "${m[1]}" deleted from payments namespace`;
      }),
    ],
    goal: 'Ledger ki v2 release poori karo. Quota platform team ka hai: 600m hi rehna chahiye. Rollout ke dauraan kam se kam 2 Pods chalne chahiye. File ledger.yaml hai.',
    tasks: [seen('Nayi ReplicaSet ka event padho: naya Pod kyun nahi bana?', 'quota'),
      seen('Quota ka hisaab dekho: kitna CPU use hua, kitna bacha.', 'math'),
      after('Fix ke baad rollout status dekho. Teeno Pods v2 par, quota 600m hi.', 'done', qOK)],
    solution: ['kubectl get deploy ledger', 'kubectl get rs', 'kubectl describe rs ' + Q_NEW, 'kubectl describe quota payments-quota',
      edit(qFile, 'maxSurge: 25%\n      maxUnavailable: 25%', 'maxSurge: 0\n      maxUnavailable: 1'), 'kubectl apply -f ledger.yaml',
      'kubectl rollout status deploy/ledger'],
    why: ['READY 3/3 hai, par UP-TO-DATE 0. Matlab teeno Pods purani release ke hain.',
      'Nayi ReplicaSet 1 Pod chahti hai, par CURRENT 0 hai. Pod bana hi nahi.',
      'Events mein asli wajah hai: exceeded quota. Naya Pod 200m maangta hai, quota mein jagah 0 hai.',
      'Quota 600m ka hai. 3 purane Pods × 200m = 600m. Ek bhi extra Pod ki jagah nahi.',
      'maxSurge 0: koi extra Pod nahi. maxUnavailable 1: pehle ek purana Pod hatega, phir uski jagah naya banega.',
      'Deployment nayi strategy ke saath rollout dobara shuru karta hai.',
      'Ek-ek karke teeno Pods v2 par aa gaye. Har waqt kam se kam 2 Pods chale. Quota 600m hi raha.'],
    hints: ['Deployment sirf itna batata hai ki rollout atka hai. Nayi ReplicaSet ko describe karo. Uske Events mein asli wajah hai.',
      'Quota pura bhara hai (600m/600m). Rolling update pehle ek extra Pod banata hai, uski jagah nahi hai. Extra Pod ki jagah pehle ek purana Pod hatao: maxSurge 0, maxUnavailable 1.'],
    cause: 'Quota bilkul 3 Pods jitna tha. Default rolling update (maxSurge 25%) pehle ek chautha Pod banata hai, phir purana hatata hai. Chauthe Pod ke liye quota mein jagah nahi thi. Isliye nayi ReplicaSet ka Pod kabhi bana hi nahi, aur rollout deadline par ruk gaya.',
    successText: 'Ledger v2 par chal raha hai. Quota 600m hi raha.<br>Agli baar: rollout atke aur Pods theek dikhen, toh nayi ReplicaSet ke Events padho.',
  });

  // ───────────────────────── 23. inc-spread-taint ─────────────────────────
  const spFile = 'fraud-check.yaml';
  const spSource = `apiVersion: apps/v1
kind: Deployment
metadata:
  name: fraud-check
  namespace: payments
spec:
  replicas: 3
  selector:
    matchLabels:
      app: fraud-check
  template:
    metadata:
      labels:
        app: fraud-check
    spec:
      topologySpreadConstraints:
      - maxSkew: 1
        topologyKey: kubernetes.io/hostname
        whenUnsatisfiable: DoNotSchedule
        labelSelector:
          matchLabels:
            app: fraud-check
      containers:
      - name: fraud-check
        image: nginx:1.27-alpine
        resources:
          requests:
            cpu: 50m
            memory: 32Mi
`;
  const CP = 'gurukul-control-plane', CP_TAINT = 'node-role.kubernetes.io/control-plane';
  const SP_OLD = 'fraud-check-546cf648dc', SP_FIX = 'fraud-check-6f9469845b';
  // Keys sort karke: YAML mein field kahin bhi likho, template wahi toh naam wahi.
  const canon = v => Array.isArray(v) ? '[' + v.map(canon).join(',') + ']' : v && typeof v === 'object'
    ? '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}' : JSON.stringify(v);
  const SP_KEY0 = canon(KG.yaml.parse(spSource).spec.template.spec) + '|0';
  const SP_KEY_FIX = (() => { const d = KG.yaml.parse(spSource); d.spec.template.spec.topologySpreadConstraints[0].nodeTaintsPolicy = 'Honor'; return canon(d.spec.template.spec) + '|0'; })();
  // Kind capture ke naam/IP: pehli template aur Honor wali template.
  const SP_NAMES = { [SP_OLD]: [['7rzqn', '10.244.1.201'], ['z4sjr', '10.244.2.38'], ['8q22q']], [SP_FIX]: [['cqgcg', '10.244.1.207'], ['hhm6p', '10.244.2.40'], ['q5j5n', '10.244.1.208'], ['n4589', '10.244.2.41'], ['tnj6j', '10.244.1.209']] };
  const tolerates = (spec, taint) => (spec.tolerations || []).some(v => (!v.effect || v.effect === taint.effect) &&
    (v.operator === 'Exists' ? (!v.key || v.key === taint.key) : v.key === taint.key && (v.value || '') === (taint.value || '')));
  // Scheduler ka filter: har naye Pod ke liye skew = (us domain ke Pods + 1) − sabse kam wale domain ke Pods.
  function spPlace(c) {
    const spec = podSpec(c.manifest), cons = spec.topologySpreadConstraints || [];
    const okNodes = eligibleNodes(c).map(n => n.metadata.name);
    // nodeAffinityPolicy Honor (default): domain mein sirf woh nodes jo selector/affinity se match karein — taint alag se dekha jaata hai.
    const affNodes = eligibleNodes({ manifest: c.manifest, nodes: c.nodes.map(n => ({ ...n, spec: {} })) }).map(n => n.metadata.name);
    const order = ['gurukul-worker', 'gurukul-worker2', CP];
    const nodes = order.map(n => c.nodes.find(x => x.metadata.name === n));
    const domainNodes = t => nodes.filter(n => n.metadata.labels[t.topologyKey] != null &&
      (t.nodeTaintsPolicy !== 'Honor' || (n.spec.taints || []).every(x => tolerates(spec, x))) &&
      (t.nodeAffinityPolicy === 'Ignore' || affNodes.includes(n.metadata.name)));
    const placed = c.pods.filter(p => p.node && p.node !== '<none>');
    for (const p of c.pods.filter(p => !p.node || p.node === '<none>')) {
      const reasons = {};
      const counts = t => { const m = {}; for (const n of domainNodes(t)) m[n.metadata.labels[t.topologyKey]] = 0;
        for (const q of placed) { const v = c.nodes.find(x => x.metadata.name === q.node).metadata.labels[t.topologyKey]; if (v in m) m[v]++; } return m; };
      const fits = nodes.filter(n => {
        const name = n.metadata.name;
        if ((n.spec.taints || []).some(x => !tolerates(spec, x))) { reasons.taint = (reasons.taint || 0) + 1; return false; }
        if (!okNodes.includes(name)) { reasons.affinity = (reasons.affinity || 0) + 1; return false; }
        for (const t of cons.filter(t => t.whenUnsatisfiable === 'DoNotSchedule')) {
          const m = counts(t), v = n.metadata.labels[t.topologyKey];
          if (v == null || (m[v] ?? 0) + 1 - Math.min(...Object.values(m)) > t.maxSkew) { reasons.spread = (reasons.spread || 0) + 1; return false; }
        }
        return true;
      });
      if (!fits.length) { p.reasons = reasons; continue; }
      const load = n => placed.filter(q => q.node === n.metadata.name).length;
      const best = fits.reduce((a, b) => load(b) < load(a) ? b : a);
      const ips = { 'gurukul-worker': '10.244.1.', 'gurukul-worker2': '10.244.2.', [CP]: '10.244.0.' };
      Object.assign(p, { node: best.metadata.name, ip: (p.ip && p.ip !== '<none>' ? p.ip : null) || ips[best.metadata.name] + (best.metadata.name === CP ? 7 : 210 + placed.length), ready: '1/1', status: 'Running', reasons: null });
      placed.push(p);
    }
  }
  function spSync(c, verb) {
    if (verb === 'restart') c.restarts++;
    const spec = podSpec(c.manifest), key = canon(spec) + '|' + c.restarts, n = c.manifest.spec.replicas ?? 1;
    const rs = key === SP_KEY0 ? SP_OLD : key === SP_KEY_FIX ? SP_FIX : 'fraud-check-' + rsHash(key).slice(0, 10);
    if (rs !== c.rs) { if (c.rs) c.oldSets.push(c.rs); c.rs = rs; c.pods = []; c.rolled = verb !== 'initial'; }
    c.pods = c.pods.slice(0, n);
    for (let i = c.pods.length; i < n; i++) {
      const known = SP_NAMES[rs]?.[i];
      c.pods.push({ name: rs + '-' + (known ? known[0] : podSuffix(rs + i)), labels: { app: 'fraud-check', 'pod-template-hash': rs.slice(12) },
        ready: '0/1', status: 'Pending', restarts: 0, age: verb === 'initial' ? '4m' : ['5s', '9s', '2s', '6s', '6s'][i] || '3s', ip: known?.[1], node: null });
    }
    if (verb === 'initial') { c.pods[0].node = 'gurukul-worker'; c.pods[1].node = 'gurukul-worker2'; c.pods[0].ready = c.pods[1].ready = '1/1'; c.pods[0].status = c.pods[1].status = 'Running'; c.pods[0].age = c.pods[1].age = '26h'; }
    spPlace(c);
    for (const p of c.pods) if (!p.node) { p.node = '<none>'; p.ip = '<none>'; }
  }
  const spPending = c => c.pods.filter(p => p.status === 'Pending');
  const schedMsg = r => {
    const parts = [], pre = [];
    if (r.taint) parts.push(`${r.taint} node(s) had untolerated taint(s)`);
    if (r.affinity) parts.push(`${r.affinity} node(s) didn't match Pod's node affinity/selector`);
    if (r.spread) parts.push(`${r.spread} node(s) didn't match pod topology spread constraints`);
    const notHelp = (r.taint || 0) + (r.affinity || 0);
    if (notHelp) pre.push(`${notHelp} Preemption is not helpful for scheduling`);
    if (r.spread) pre.push(`${r.spread} No preemption victims found for incoming pod`);
    return `0/3 nodes are available: ${parts.sort().join(', ')}. preemption: 0/3 nodes are available: ${pre.join(', ')}.`;
  };
  const spCons = c => (podSpec(c.manifest).topologySpreadConstraints || []).find(t => t.topologyKey === 'kubernetes.io/hostname');
  const spOK = c => {
    const t = spCons(c), spec = podSpec(c.manifest);
    if (c.deleted || !t || t.maxSkew !== 1 || t.whenUnsatisfiable !== 'DoNotSchedule' || c.pods.length !== 3 || spPending(c).length) return false;
    if (tolerates(spec, { key: CP_TAINT, effect: 'NoSchedule' }) || !c.nodes[0].spec.taints?.length || c.pods.some(p => p.node === CP)) return false;
    const w = ['gurukul-worker', 'gurukul-worker2'].map(n => c.pods.filter(p => p.node === n).length);
    return Math.abs(w[0] - w[1]) <= 1;
  };
  const spreadSeen = (s, out) => { if (/didn't match pod topology spread constraints/.test(out)) record(s, 'spread', out); };
  const spEvents = c => [
    ...spPending(c).map(p => [p.age === '4m' ? '4m' : '5s', 'Warning', 'FailedScheduling', 'pod/' + p.name, schedMsg(p.reasons || {})]),
    ...(c.rolled ? [] : [['4m', 'Normal', 'SuccessfulCreate', 'replicaset/' + SP_OLD, 'Created pod: ' + SP_OLD + '-8q22q'],
      ['4m', 'Normal', 'ScalingReplicaSet', 'deployment/fraud-check', `Scaled up replica set ${SP_OLD} from 2 to 3`]])];
  const SP_EXPLAIN = `KIND:       Pod
VERSION:    v1

FIELD: nodeTaintsPolicy <string>
ENUM:
    Honor
    Ignore

DESCRIPTION:
    NodeTaintsPolicy indicates how we will treat node taints when calculating
    pod topology spread skew. Options are: - Honor: nodes without taints, along
    with tainted nodes for which the incoming pod has a toleration, are
    included. - Ignore: node taints are ignored. All nodes are included.

    If this value is nil, the behavior is equivalent to the Ignore policy.

    Possible enum values:
     - \`"Honor"\` means use this scheduling directive when calculating pod
    topology spread skew.
     - \`"Ignore"\` means ignore this scheduling directive when calculating pod
    topology spread skew.

`;
  const taintCell = n => n.spec.taints?.length ? '[' + n.spec.taints.map(t => `map[effect:${t.effect} key:${t.key}]`).join(' ') + ']' : '<none>';
  const spMission = controllerMission({
    file: spFile, source: spSource, nodeAge: '3d20h',
    cluster: { restarts: 0, rs: null, oldSets: [], pods: [] },
    sync: spSync,
    status: c => { const r = c.pods.filter(p => p.status === 'Running').length; return { readyReplicas: r, availableReplicas: r, updatedReplicas: c.pods.length }; },
    age: () => '26h',
    podOptions: (c, p) => p.status === 'Pending' ? { unscheduled: true, kapi: 'kube-api-access-x7rzf',
      events: [['Warning', 'FailedScheduling', p.age === '4m' ? '4m' : '5s', 'default-scheduler', schedMsg(p.reasons || {})]] } : {},
    podEvidence: (s, out, o) => { spreadSeen(s, out); if (o.mode === 'wide' && spOK(s.cluster)) record(s, 'wide', out); },
    // Taint dikhna chahiye: describe node (Taints: ...:NoSchedule) ya custom-columns (effect:NoSchedule).
    nodeEvidence: (s, out) => { if (/control-plane:NoSchedule|effect:NoSchedule/.test(out)) record(s, 'nodes', out); },
    describe: (d, c) => {
      const r = c.pods.filter(p => p.status === 'Running').length, n = c.pods.length;
      return describeDeploy(d, { status: { updated: n, total: n, available: r, unavailable: n - r }, newRS: c.rs,
        oldRS: c.oldSets.length ? c.oldSets.map(x => x + ' (0/0 replicas created)').join(', ') : '<none>',
        conditions: r < n ? [['Progressing', 'True', 'NewReplicaSetAvailable'], ['Available', 'False', 'MinimumReplicasUnavailable']] : undefined,
        events: c.rolled ? [['Normal', 'ScalingReplicaSet', '9s', 'deployment-controller', `Scaled up replica set ${c.rs} from 0 to 1`],
          ['Normal', 'ScalingReplicaSet', '5s', 'deployment-controller', `Scaled up replica set ${c.rs} from 1 to ${n}`]]
          : [['Normal', 'ScalingReplicaSet', '4m', 'deployment-controller', `Scaled up replica set ${SP_OLD} from 2 to 3`]] });
    },
    preReads: [
      raw(/^kubectl get (?:nodes?|no) -o custom-columns[ =](\S+)$/, (s, m) => {
        const cols = String(m[1] || '').replace(/^['"]|['"]$/g, '').split(',').map(x => x.split(':'));
        if (cols.some(x => x.length !== 2)) return bad('error: custom-columns format specified but no custom columns given');
        const cell = (n, path) => path === '.metadata.name' ? n.metadata.name : path === '.spec.taints' ? taintCell(n) : '<none>';
        const out = tbl([cols.map(x => x[0]), ...s.cluster.nodes.map(n => cols.map(x => cell(n, x[1])))]);
        if (/control-plane/.test(out)) record(s, 'nodes', out);
        return out;
      }),
    ],
    reads: [eventView(spEvents, spreadSeen),
      rolloutView(dep, 'fraud-check', c => {
        const r = c.pods.filter(p => p.status === 'Running').length, n = c.pods.length;
        if (r < n) return { blocked: true, lines: `Waiting for deployment "fraud-check" rollout to finish: ${r} of ${n} updated replicas are available...` };
        return { lines: 'deployment "fraud-check" successfully rolled out',
          progress: [1, 2].map(i => `Waiting for deployment "fraud-check" rollout to finish: ${i} out of ${n} new replicas have been updated...`)
            .concat('Waiting for deployment "fraud-check" rollout to finish: 1 old replicas are pending termination...').join('\n') };
      }),
      raw(/^kubectl explain (?:pods?|po)\.spec\.topologySpreadConstraints\.nodeTaintsPolicy$/, () => SP_EXPLAIN),
      raw(/^kubectl explain (\S+)$/, (s, m) => bad(`(simulator) Is mission mein yeh chalta hai: kubectl explain pod.spec.topologySpreadConstraints.nodeTaintsPolicy`)),
    ],
    writes: (install, sync) => [
      raw(/^kubectl taint (?:nodes?|no) gurukul-control-plane node-role\.kubernetes\.io\/control-plane(?::NoSchedule)?(-?)$/, (s, m) => {
        const node = s.cluster.nodes[0];
        if (m[1]) {
          if (!node.spec.taints?.length) return bad(`error: taint "${CP_TAINT}" not found`);
          node.spec = {}; spPlace(s.cluster); s.cluster.fixedAt = s.history.length; return 'node/gurukul-control-plane untainted';
        }
        if (node.spec.taints?.length) return bad(`error: node gurukul-control-plane already has ${CP_TAINT} taint(s) with same effect(s) and --overwrite is false`);
        node.spec = { taints: [{ key: CP_TAINT, effect: 'NoSchedule' }] }; s.cluster.fixedAt = s.history.length; return 'node/gurukul-control-plane tainted';
      }),
      rule('delete (?:pod|po)[ /](fraud-check-[\\w-]+)', (s, m) => {
        const c = s.cluster, i = c.pods.findIndex(x => x.name === m[1]);
        if (i < 0) return notFound('pods', m[1]);
        const p = c.pods[i];
        c.pods[i] = { ...p, name: c.rs + '-' + podSuffix(p.name + 'x'), node: null, ip: undefined, ready: '0/1', status: 'Pending', age: '3s' };
        spPlace(c); for (const q of c.pods) if (!q.node) { q.node = '<none>'; q.ip = '<none>'; }
        return `pod "${m[1]}" deleted from payments namespace`;
      }),
    ],
    goal: 'fraud-check ke 3 Pods chalao. Rule wahi rahe: ek worker par doosre se 1 se zyada Pod nahi (maxSkew 1, DoNotSchedule). Control-plane par app nahi chalni chahiye. File fraud-check.yaml hai.',
    tasks: [seen('Pending Pod ka event padho: scheduler ne kya bola?', 'spread'),
      seen('Nodes dekho: kitne hain, aur control-plane par kaunsa taint hai?', 'nodes'),
      after('Fix ke baad Pods -o wide dekho: teeno workers par, control-plane khaali.', 'wide', spOK)],
    solution: ['kubectl get pods -o wide', 'kubectl describe pod ' + SP_OLD + '-8q22q', 'kubectl get nodes',
      'kubectl get nodes -o custom-columns=NAME:.metadata.name,TAINTS:.spec.taints', 'kubectl explain pod.spec.topologySpreadConstraints.nodeTaintsPolicy',
      edit(spFile, 'whenUnsatisfiable: DoNotSchedule', 'whenUnsatisfiable: DoNotSchedule\n        nodeTaintsPolicy: Honor'), 'kubectl apply -f fraud-check.yaml',
      'kubectl rollout status deploy/fraud-check', 'kubectl get pods -o wide'],
    why: ['Do Pods dono workers par hain. Teesra Pending hai, kisi node par nahi.',
      'Scheduler: 1 node par taint, aur 2 workers spread rule tod rahe hain. Workers par CPU ki kami nahi likhi.',
      'Cluster mein 3 nodes hain: 1 control-plane, 2 workers.',
      'Control-plane par NoSchedule taint hai. fraud-check wahan nahi ja sakta.',
      'Default Ignore hai: taint wala node bhi ginti mein aata hai. Control-plane par 0 Pods, isliye kisi worker par teesra Pod skew 2 bana deta.',
      'Honor: sirf woh nodes gine jaate hain jahan Pod ja sakta hai. Ab domains sirf 2 workers hain.',
      'Template badli. Naye Pods nayi ginti se lagte hain.',
      'Teeno naye Pods chal gaye.',
      'Ek worker par 2, doosre par 1. Skew 1 hai. Control-plane khaali hai.'],
    hints: ['Pending Pod ko describe karo. Scheduler ka message padho: kitne nodes, aur har node kyun mana hua?',
      'Spread ki ginti mein control-plane bhi aata hai (0 Pods), jabki wahan taint hai. nodeTaintsPolicy: Honor lagao, taaki ginti sirf un nodes ki ho jahan Pod ja sakta hai.'],
    cause: 'Spread rule kehta tha: kisi node par doosre se 1 se zyada Pod nahi. Default nodeTaintsPolicy Ignore hai, isliye control-plane bhi ginti mein tha, 0 Pods ke saath. Teesra Pod kisi worker par jaata toh skew 2 hota. Control-plane par taint tha. Isliye teesra Pod kahin nahi gaya.',
    successText: 'fraud-check ke teeno Pods workers par chal rahe hain. Rule bhi wahi raha.<br>Agli baar: spread wala Pod Pending ho, toh dekho ki ginti mein kaunse nodes aa rahe hain.',
  });

  // ── L22: inc-pid1-sigterm — PID 1 par shell, SIGTERM worker tak nahi pahunchta ──
  const nFile = 'notify.yaml';
  const nSource = `apiVersion: apps/v1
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
      containers:
      - name: notify
        image: busybox:1.36
        command: ["sh", "-c"]
        args:
        - |
          echo "notify v7 start"
          sh /app/worker.sh
          echo "notify worker band"
        volumeMounts:
        - name: app
          mountPath: /app
      volumes:
      - name: app
        configMap:
          name: notify-worker
`;
  const WORKER_SH = `J=1; STOP=0
trap 'echo "SIGTERM mila: job $J poori karke band"; STOP=1' TERM
echo "notify worker shuru"
while true; do
  echo "job $J: SMS bhej raha"
  sleep 4
  echo "job $J: done"
  [ "$STOP" = 1 ] && exit 0
  J=$((J+1))
done
`;
  // Kind capture (out-p3/out-p4): har template ki ReplicaSet aur Pods ke naam.
  const nVariant = f => { const d = KG.yaml.parse(nSource); f(d.spec.template.spec, d.spec.template.spec.containers[0]); return canon(d.spec.template.spec) + '|0'; };
  const N_SCRIPT = s => [s.replace('sh /app/worker.sh\n', 'exec sh /app/worker.sh\n')];
  const N_RS = {
    [nVariant(() => {})]: 'notify-7b88dd7654',
    [nVariant((ps, c) => { c.args = N_SCRIPT(c.args[0]); })]: 'notify-6b44948db9',
    [nVariant((ps, c) => { c.command = ['sh', '/app/worker.sh']; delete c.args; })]: 'notify-6c575b75c8',
    [nVariant(ps => { ps.terminationGracePeriodSeconds = 45; })]: 'notify-db597cfc8',
    [nVariant((ps, c) => { c.lifecycle = { preStop: { exec: { command: ['sleep', '5'] } } }; })]: 'notify-6bd96d4dcb',
    [nVariant((ps, c) => { c.args = ['echo "notify v7 start"\nsh /app/worker.sh\n']; })]: 'notify-b5b6c544f',
  };
  const N_PODS = { 'notify-7b88dd7654': ['zmdqp', 'wd68j', 'fsgnr', 'hs6vs'], 'notify-6b44948db9': ['452zn', '6gdzq'], 'notify-6c575b75c8': ['l58wh'],
    'notify-db597cfc8': ['nxdrq'], 'notify-6bd96d4dcb': ['8hxld'], 'notify-b5b6c544f': ['p22qp'] };
  // Container ka PID 1 kaun hai, aur worker tak SIGTERM pahunchta hai ya nahi.
  function nMode(ps) {
    const c = ps.containers[0], cmd = c.command || [], args = c.args || [];
    const sh = x => /^(?:\/bin\/)?sh$/.test(x);
    const mount = (c.volumeMounts || []).some(m => m.mountPath === '/app') && (ps.volumes || []).some(v => v.configMap?.name === 'notify-worker');
    if (c.image !== 'busybox:1.36' || !mount) return { mode: 'unknown' };
    if (cmd.length === 2 && sh(cmd[0]) && cmd[1] === '/app/worker.sh' && !args.length) return { mode: 'exec', pid1: cmd.join(' ') };
    let script;
    if (cmd.length === 2 && sh(cmd[0]) && cmd[1] === '-c' && args.length === 1) script = String(args[0]);
    else if (cmd.length === 3 && sh(cmd[0]) && cmd[1] === '-c' && !args.length) script = String(cmd[2]);
    else return { mode: 'unknown' };
    const lines = script.split('\n').map(l => l.trim()).filter(Boolean), start = lines[0] === 'echo "notify v7 start"';
    const shellLine = 'sh -c ' + script.replace(/\n/g, ' ');
    const ex = lines.find(l => /^exec (?:\/bin\/)?sh \/app\/worker\.sh$/.test(l));
    if (ex) return { mode: 'exec', pid1: ex.slice(5), start };
    if (lines.some(l => /^(?:\/bin\/)?sh \/app\/worker\.sh &$/.test(l)) && lines.some(l => /^trap .*kill .*TERM/.test(l)) && lines.some(l => /^wait\b/.test(l)))
      return { mode: 'trap', pid1: shellLine, start, band: lines.includes('echo "notify worker band"') };
    if (lines.some(l => /^(?:\/bin\/)?sh \/app\/worker\.sh$/.test(l))) return { mode: 'shell', pid1: shellLine, start };
    return { mode: 'unknown' };
  }
  const nGrace = ps => ps.terminationGracePeriodSeconds ?? 30;
  const nPreStop = ps => { const cmd = ps.containers[0].lifecycle?.preStop?.exec?.command || []; const w = cmd.length === 2 && cmd[0] === 'sleep' ? cmd : cmd[0] && /^(?:\/bin\/)?sh$/.test(cmd[0]) && cmd[1] === '-c' ? words(cmd[2] || '') : [];
    return w.length === 2 && w[0] === 'sleep' && /^\d+$/.test(String(w[1])) ? Number(w[1]) : 0; };
  const nNewPod = (c, rs, jobs, age) => {
    const used = c.used[rs] = (c.used[rs] || 0) + 1, known = N_PODS[rs]?.[used - 1];
    const node = used % 2 ? 'gurukul-worker2' : 'gurukul-worker';
    return { name: rs + '-' + (known || podSuffix(rs + used)), labels: { app: 'notify', 'pod-template-hash': rs.slice(7) }, ready: '1/1', status: 'Running',
      restarts: 0, age, ip: (node === 'gurukul-worker2' ? '10.244.2.' : '10.244.1.') + (45 + used + c.seq++), node, jobs };
  };
  function nSync(c, verb) {
    if (verb === 'restart') c.restarts++;
    const key = canon(podSpec(c.manifest)) + '|' + c.restarts;
    const rs = N_RS[key] || 'notify-' + rsHash(key).slice(0, 10);
    if (rs !== c.rs) { if (c.rs) { c.oldSets = [c.rs, ...c.oldSets.filter(x => x !== c.rs && x !== rs)]; c.killed.push(c.pods[0]?.name); } c.rs = rs; c.rolled = verb !== 'initial'; c.pods = [nNewPod(c, rs, verb === 'initial' ? 12 : 3, verb === 'initial' ? '47s' : '6s')]; }
    if (c.deleted) c.pods = [];
  }
  const nOK = c => !c.deleted && ['exec', 'trap'].includes(nMode(podSpec(c.manifest)).mode) && c.pods.length === 1;
  const nLog = (c, p) => {
    const m = nMode(podSpec(c.manifest)), out = [];
    if (m.mode === 'unknown') return null;
    if (m.start) out.push('notify v7 start');
    out.push('notify worker shuru');
    for (let j = 1; j < p.jobs; j++) out.push(`job ${j}: SMS bhej raha`, `job ${j}: done`);
    out.push(`job ${p.jobs}: SMS bhej raha`);
    return out;
  };
  const LAB41 = 'Is command ke saath asli lab 41 mein chala ke dekho.';
  // Pod band karo (deploy ki tarah): mode ke hisaab se waqt aur aakhri logs. Kind capture: shell 31s/46s/32s, exec/trap 1s.
  function nStop(s) {
    const c = s.cluster, p = c.pods[0], ps = podSpec(c.manifest), m = nMode(ps);
    if (!p || m.mode === 'unknown') return null;
    const g = nGrace(ps), pre = nPreStop(ps), J = p.jobs, clean = m.mode !== 'shell';
    const took = clean ? 1 + pre : g + 1 + (pre ? 1 : 0);
    const log = nLog(c, p);
    if (clean) log.push(`SIGTERM mila: job ${J} poori karke band`, `job ${J}: done`, ...(m.mode === 'trap' && m.band ? ['notify worker band'] : []));
    c.killed.push(p.name); c.pods = [nNewPod(c, c.rs, 2, '3s')];
    return { pod: p.name, took, log, clean };
  }
  const nTestSource = `#!/usr/bin/env bash
# Deploy jaisa shutdown: notify ka Pod delete karo, aur dekho woh kaise band hua.
set -euo pipefail
pod=$(kubectl get pod -l app=notify --field-selector=status.phase=Running -o jsonpath='{.items[0].metadata.name}')
kubectl logs -f "$pod" > shutdown.log 2>&1 &
logger=$!
sleep 1
start=$(date +%s)
kubectl delete pod "$pod"
echo "Band hone mein $(( $(date +%s) - start ))s lage."
sleep 1
kill "$logger" 2>/dev/null || true
echo "--- $pod ke aakhri logs:"
tail -3 shutdown.log
`;
  function nTest(s) {
    const r = nStop(s);
    if (!r) return LAB41;
    const out = [`pod "${r.pod}" deleted from payments namespace`, `Band hone mein ${r.took}s lage.`, `--- ${r.pod} ke aakhri logs:`, ...r.log.slice(-3)].join('\n');
    record(s, r.clean ? 'clean' : 'cut', out);
    return out;
  }
  const NTARGET = '(deploy(?:ment)?/notify|notify-[\\w-]+)';
  const nPod = (s, t) => /^deploy/.test(t) ? s.cluster.pods[0] : s.cluster.pods.find(p => p.name === t);
  const psOut = (c, p, last) => {
    const m = nMode(podSpec(c.manifest));
    if (m.mode === 'unknown') return null;
    const rows = m.mode === 'exec' ? [[1, m.pid1], [11, last]] : [[1, m.pid1], [11, 'sh /app/worker.sh'], [12, last]];
    return ['PID   USER     TIME  COMMAND', ...rows.map(([pid, cmd]) => String(pid).padStart(5) + ' root      0:00 ' + cmd)].join('\n');
  };
  const nMission = controllerMission({
    file: nFile, source: nSource, nodeAge: '3d20h',
    cluster: { restarts: 0, rs: null, oldSets: [], pods: [], used: {}, seq: 0, killed: [] },
    sync: nSync,
    status: c => { const r = c.pods.length; return { readyReplicas: r, availableReplicas: r, updatedReplicas: r }; },
    age: () => '26h',
    describe: (d, c) => describeDeploy(d, { status: { updated: 1, total: 1, available: 1, unavailable: 0 }, newRS: c.rs,
      oldRS: c.oldSets.length ? c.oldSets.map(x => x + ' (0/0 replicas created)').join(', ') : '<none>',
      events: c.rolled ? [['Normal', 'ScalingReplicaSet', '9s', 'deployment-controller', `Scaled up replica set ${c.rs} from 0 to 1`],
        ['Normal', 'ScalingReplicaSet', '8s', 'deployment-controller', `Scaled down replica set ${c.oldSets[0]} from 1 to 0`]] : [] }),
    files: { 'shutdown-test.sh': { content: nTestSource, desc: 'Pod ko deploy ki tarah band karo, waqt aur logs dekho', apply: nTest } },
    reads: [
      rolloutView(dep, 'notify', () => ({ lines: 'deployment "notify" successfully rolled out',
        progress: 'Waiting for deployment "notify" rollout to finish: 1 old replicas are pending termination...\nWaiting for deployment "notify" rollout to finish: 1 old replicas are pending termination...' })),
      remote(NTARGET, '(ps(?: aux| -ef)?)', (s, m) => {
        const p = nPod(s, m[1]); if (!p) return notFound('pods', m[1]);
        const out = psOut(s.cluster, p, m[2]); if (!out) return LAB41;
        record(s, 'pid1', out); return out;
      }),
      remote(NTARGET, 'cat /proc/1/cmdline', (s, m) => {
        const p = nPod(s, m[1]); if (!p) return notFound('pods', m[1]);
        const md = nMode(podSpec(s.cluster.manifest)); if (md.mode === 'unknown') return LAB41;
        // Args NUL se alag hote hain; terminal mein NUL dikhta nahi.
        const c0 = podSpec(s.cluster.manifest).containers[0], out = [...(c0.command || []), ...(c0.args || [])].join('');
        record(s, 'pid1', out); return out;
      }),
      remote(NTARGET, 'cat /app/worker\\.sh', (s, m) => nPod(s, m[1]) ? WORKER_SH.replace(/\n$/, '') : notFound('pods', m[1])),
      remote(NTARGET, 'kill(?: -(TERM|15|s TERM|9|KILL))? 1', (s, m) => {
        const p = nPod(s, m[1]); if (!p) return notFound('pods', m[1]);
        const md = nMode(podSpec(s.cluster.manifest)), term = !m[2] || /TERM|15/.test(m[2]);
        // PID 1 ko andar se: shell SIGTERM ko andekha karta hai; SIGKILL kernel rok deta hai. Worker PID 1 ho toh trap chalta hai.
        if (term && ['exec', 'trap'].includes(md.mode)) {
          p.prevLog = [...nLog(s.cluster, p), `SIGTERM mila: job ${p.jobs} poori karke band`, `job ${p.jobs}: done`, ...(md.mode === 'trap' && md.band ? ['notify worker band'] : [])];
          p.restarts = '1 (8s ago)'; p.age = '19s'; p.jobs = 2;
        }
        return '';
      }),
      rule('logs (\\S+)((?: --tail[ =]\\d+| -f| --previous| -p)*)', (s, m) => {
        const t = (m[1] || '').replace(/^pod\//, ''), p = nPod(s, t.replace(/^deploy(?:ment)?\//, 'deploy/'));
        if (!p) return notFound('pods', t.replace(/^deploy(?:ment)?s?\//, ''));
        if (/--previous|-p\b/.test(m[2] || '')) return p.prevLog ? tailOf(p.prevLog.join('\n'), m) : bad(`Error from server (BadRequest): previous terminated container "notify" in pod "${p.name}" not found`);
        const log = nLog(s.cluster, p); return log ? tailOf(log.join('\n'), m) : LAB41;
      }),
      raw(/^kubectl get (?:cm|configmaps?)[ /]notify-worker -o[ =]?yaml$/, () => `apiVersion: v1
data:
  worker.sh: |
${WORKER_SH.replace(/\n$/, '').split('\n').map(l => '    ' + l).join('\n')}
kind: ConfigMap
metadata:
  creationTimestamp: "2026-12-06T14:56:54Z"
  name: notify-worker
  namespace: payments
  resourceVersion: "407485"
  uid: 2a0d80bd-06f9-427b-906d-1667c0c9bf4f`),
      eventsRule(s => {
        const c = s.cluster, p = c.pods[0];
        return [...c.killed.filter(Boolean).slice(-2).map(n => ['5s', 'Normal', 'Killing', 'pod/' + n, 'Stopping container notify']),
          ...(p ? getEvents(podEvents(p.name, p.node, podSpec(c.manifest), { age: '4s', started: '3s' }), p.name) : [])];
      }),
    ],
    writes: () => [
      rule('delete (?:pod|po)[ /](notify-[\\w-]+)', (s, m) => {
        if (!s.cluster.pods.some(p => p.name === m[1])) return notFound('pods', m[1]);
        const r = nStop(s); return r ? `pod "${r.pod}" deleted from payments namespace` : LAB41;
      }),
    ],
    goal: 'notify ka Pod band ho toh worker ko SIGTERM mile: chalu SMS job poora ho, aur Pod kuch second mein band ho. File notify.yaml hai. Worker script (ConfigMap notify-worker) theek hai, use mat badlo.',
    tasks: [seen('./shutdown-test.sh chalao: Pod band hone mein kitna waqt laga, aur chalu job ka kya hua?', 'cut'),
      seen('Pod ke andar ps chalao: PID 1 par kaun hai?', 'pid1'),
      after('Fix ke baad ./shutdown-test.sh dobara: SIGTERM mila, job poora, kuch second mein band.', 'clean', nOK)],
    solution: ['kubectl get pods', './shutdown-test.sh', 'kubectl get pods', 'kubectl exec deploy/notify -- ps', 'kubectl exec deploy/notify -- cat /app/worker.sh',
      edit(nFile, '          sh /app/worker.sh\n', '          exec sh /app/worker.sh\n'), 'kubectl apply -f notify.yaml', 'kubectl rollout status deploy/notify',
      'kubectl exec deploy/notify -- ps', './shutdown-test.sh'],
    why: ['Ek notify Pod chal raha hai.',
      'Delete mein 31 second lage: 30 second ka grace period, phir zabardasti band. Job 12 beech mein kata. "SIGTERM mila" kabhi nahi chhapa.',
      'Naya Pod aa gaya. Kata hua SMS job dobara chalega. Isi se duplicate SMS jaata hai.',
      'PID 1 par sh -c hai. worker.sh uska bachcha (PID 11) hai. Kubernetes SIGTERM sirf PID 1 ko bhejta hai.',
      'Worker mein trap hai: signal mile toh job poora karke band ho. Par signal worker tak pahunchta hi nahi.',
      'exec se shell khud worker ban jaata hai. Ab worker hi PID 1 hai.',
      'Template badli. Naya Pod bana.',
      'Rollout poora hua.',
      'Ab PID 1 = sh /app/worker.sh.',
      'SIGTERM mila, job poora hua, aur Pod 1 second mein band hua.'],
    hints: ['Shutdown test ke logs mein "SIGTERM mila" dhoondho. Nahi mila? Toh signal kise gaya? Pod ke andar ps chalao.',
      'PID 1 par shell (sh -c) hai. Shell SIGTERM worker tak nahi bhejta. Worker wali line ke aage exec lagao, taaki worker khud PID 1 bane.'],
    cause: 'Container ka command sh -c tha. Shell PID 1 bana, aur worker uska bachcha. Kubernetes SIGTERM sirf PID 1 ko bhejta hai. Shell ne signal aage nahi bheja, aur khud bhi band nahi hua. 30 second baad SIGKILL aaya, aur chalu SMS job beech mein kat gaya.',
    successText: 'Worker ab PID 1 hai. SIGTERM milte hi chalu SMS poora karke band hota hai, 1 second mein.<br>Agli baar: Pod band hone mein ~30 second lage, toh pehle dekho PID 1 kaun hai.',
  });

  // ── L24: inc-ns-finalizer — namespace Terminating mein atka, finalizer ka maalik band ──
  const fFile = 'report-operator.yaml';
  const fSource = `apiVersion: apps/v1
kind: Deployment
metadata:
  name: report-operator
  namespace: payments
spec:
  replicas: 0
  selector:
    matchLabels:
      app: report-operator
  template:
    metadata:
      labels:
        app: report-operator
    spec:
      serviceAccountName: report-operator
      containers:
      - name: operator
        image: python:3.12-alpine
        command: [python3, -u, /app/report_operator.py]
        volumeMounts:
        - name: app
          mountPath: /app
      volumes:
      - name: app
        configMap:
          name: report-operator
`;
  const OLD_NS = 'payments-old', FIN = 'chaipay.io/s3-cleanup', F_RS = 'report-operator-54c48c66d9';
  const F_TEMPLATE = canon(KG.yaml.parse(fSource).spec.template);
  const S3_START = ['2026-09/refunds.csv', '2026-09/settlement.csv', '2026-10/settlement.csv'];
  const fIntact = c => canon(c.manifest.spec.template) === F_TEMPLATE;
  const fRunning = c => !c.deleted && (c.manifest.spec.replicas ?? 1) >= 1;
  // Operator chalte hi (har 3 second) deleting report dekhta hai: S3 saaf, phir finalizer hatata hai.
  function fSync(c) {
    c.pods = fRunning(c) ? [{ name: F_RS + '-pfc7b', labels: { app: 'report-operator', 'pod-template-hash': F_RS.slice(16) },
      ready: '1/1', status: 'Running', restarts: 0, age: '12s', ip: '10.244.2.52', node: 'gurukul-worker2' }] : [];
    if (!fRunning(c) || !fIntact(c)) return;
    if (!c.opLog) c.opLog = ['report-operator shuru: reports par nazar'];
    if (c.report === 'deleting') {
      const gone = c.s3.filter(f => f.startsWith('2026-09/'));
      c.s3 = c.s3.filter(f => !gone.includes(f));
      c.opLog.push(`s3 cleanup: s3://chaipay-reports/2026-09/ ke ${gone.length} files delete kiye (${OLD_NS}/q3-report)`, `finalizer hataya: ${OLD_NS}/q3-report`);
      c.report = 'gone'; c.ns = 'gone';
    }
  }
  const fOK = c => c.ns === 'gone' && c.report === 'gone' && !c.s3.some(f => f.startsWith('2026-09/')) && c.s3.includes('2026-10/settlement.csv') && fRunning(c) && fIntact(c);
  const NS_TIME = 'Mon, 07 Dec 2026 12:36:37 +0000';
  const NS_CONDS = [['NamespaceDeletionDiscoveryFailure', 'False', NS_TIME, 'ResourcesDiscovered', 'All resources successfully discovered'],
    ['NamespaceDeletionGroupVersionParsingFailure', 'False', NS_TIME, 'ParsedGroupVersions', 'All legacy kube types successfully parsed'],
    ['NamespaceDeletionContentFailure', 'False', NS_TIME, 'ContentDeleted', 'All content successfully deleted, may be waiting on finalization'],
    ['NamespaceContentRemaining', 'True', NS_TIME, 'SomeResourcesRemain', 'Some resources are remaining: reports.chaipay.io has 1 resource instances'],
    ['NamespaceFinalizersRemaining', 'True', NS_TIME, 'SomeFinalizersRemain', `Some content in the namespace has finalizers remaining: ${FIN} in 1 resource instances`]];
  // kubectl describe ki tables: har column ke baad 2 space (get wali tables 3 deti hain).
  const pad2 = rows => rows.map(r => r.map((v, i) => i === r.length - 1 ? v : v.padEnd(Math.max(...rows.map(x => x[i].length)) + 2)).join('')).join('\n');
  const nsDescribe = () => `Name:         ${OLD_NS}
Labels:       kubernetes.io/metadata.name=${OLD_NS}
Annotations:  <none>
Status:       Terminating
Conditions:
` + pad2([['  Type', 'Status', 'LastTransitionTime', 'Reason', 'Message'], ['  ----', '------', '------------------', '------', '-------'], ...NS_CONDS.map(r => ['  ' + r[0], ...r.slice(1)])]) +
    '\n\nNo resource quota.\n\nNo LimitRange resource.';
  const nsYaml = () => `apiVersion: v1
kind: Namespace
metadata:
  creationTimestamp: "2026-05-09T10:12:44Z"
  deletionTimestamp: "2026-12-07T12:36:32Z"
  labels:
    kubernetes.io/metadata.name: ${OLD_NS}
  name: ${OLD_NS}
  resourceVersion: "403751"
  uid: 9aa23e52-e1cf-4feb-b610-a853b8360709
spec:
  finalizers:
  - kubernetes
status:
  conditions:
` + NS_CONDS.map(r => {
      const msg = r[4].includes(': ') ? `'${r[4]}'` : r[4];
      return `  - lastTransitionTime: "2026-12-07T12:36:37Z"\n    message: ${msg}\n    reason: ${r[3]}\n    status: "${r[1]}"\n    type: ${r[0]}`;
    }).join('\n').replace(`message: 'Some content in the namespace has finalizers remaining: ${FIN} in 1 resource instances'`,
      `message: 'Some content in the namespace has finalizers remaining: ${FIN}\n      in 1 resource instances'`) + '\n  phase: Terminating';
  const reportYaml = () => `apiVersion: chaipay.io/v1
kind: Report
metadata:
  creationTimestamp: "2026-10-01T00:05:12Z"
  deletionGracePeriodSeconds: 0
  deletionTimestamp: "2026-12-07T12:36:37Z"
  finalizers:
  - ${FIN}
  generation: 2
  name: q3-report
  namespace: ${OLD_NS}
  resourceVersion: "403747"
  uid: 2dd686ab-bf3f-4614-b32c-e2f61b8cf27e
spec:
  bucket: chaipay-reports
  month: 2026-09`;
  const reportDescribe = () => `Name:         q3-report
Namespace:    ${OLD_NS}
Labels:       <none>
Annotations:  <none>
API Version:  chaipay.io/v1
Kind:         Report
Metadata:
  Creation Timestamp:             2026-10-01T00:05:12Z
  Deletion Grace Period Seconds:  0
  Deletion Timestamp:             2026-12-07T12:36:37Z
  Finalizers:
    ${FIN}
  Generation:        2
  Resource Version:  403747
  UID:               2dd686ab-bf3f-4614-b32c-e2f61b8cf27e
Spec:
  Bucket:  chaipay-reports
  Month:   2026-09
Events:    <none>`;
  const stuckSeen = (s, out) => { if (out.includes(FIN) && /finalizers remaining|Finalizers:|finalizers:/.test(out)) record(s, 'stuck', out); };
  const NS_ROWS = [['default', 'Active', '3d20h'], ['kube-node-lease', 'Active', '3d20h'], ['kube-public', 'Active', '3d20h'], ['kube-system', 'Active', '3d20h'],
    ['local-path-storage', 'Active', '3d20h'], ['payments', 'Active', '212d'], [OLD_NS, 'Terminating', '212d']];
  // kubectl ke -n / -A flags alag karo: baaki command aur namespace.
  const nsFlags = cmd => {
    const all = /(?:^| )(?:-A|--all-namespaces)(?= |$)/.test(cmd), n = cmd.match(/(?:^| )(?:-n|--namespace)[ =](\S+)/);
    return { ns: all ? '*' : n ? n[1] : 'payments', rest: cmd.replace(/ ?(?:-n|--namespace)[ =]\S+/g, '').replace(/ ?(?:-A|--all-namespaces)(?= |$)/g, '').trim() };
  };
  const REPORT = '(?:reports?(?:\\.chaipay\\.io)?|report\\.chaipay\\.io)';
  const notTerminated = ns => `Error from server (NotFound): namespaces "${ns}" not found`;
  function reportCmd(s, cmd) {
    const c = s.cluster, { ns, rest } = nsFlags(cmd);
    const here = c.report !== 'gone' && (ns === OLD_NS || ns === '*');
    const none = ns === '*' ? 'No resources found' : `No resources found in ${ns} namespace.`;
    let m;
    if ((m = rest.match(new RegExp('^get ' + REPORT + '$')))) {
      if (!here) return none;
      return ns === '*' ? tbl([['NAMESPACE', 'NAME', 'AGE'], [OLD_NS, 'q3-report', '67d']]) : tbl([['NAME', 'AGE'], ['q3-report', '67d']]);
    }
    if ((m = rest.match(new RegExp('^(get|describe) ' + REPORT + '[ /](\\S+)( -o yaml| -o=yaml| --output[ =]yaml)?$')))) {
      if (m[2] !== 'q3-report' || ns !== OLD_NS || c.report === 'gone') return bad(`Error from server (NotFound): reports.chaipay.io "${m[2]}" not found`);
      const out = m[1] === 'describe' ? reportDescribe() : m[3] ? reportYaml() : tbl([['NAME', 'AGE'], ['q3-report', '67d']]);
      stuckSeen(s, out); return out;
    }
    if ((m = rest.match(new RegExp('^patch ' + REPORT + '[ /](\\S+) (.+)$')))) {
      if (m[1] !== 'q3-report' || ns !== OLD_NS || c.report === 'gone') return bad(`Error from server (NotFound): reports.chaipay.io "${m[1]}" not found`);
      if (!/finalizers/.test(m[2])) return bad('(simulator: is mission mein report ka sirf finalizers wala patch chalta hai)');
      // Finalizer haath se hataya: report aur namespace chale jaate hain, par S3 ka kaam kisi ne nahi kiya.
      c.report = 'gone'; c.ns = 'gone'; c.bypass = true; c.fixedAt = s.history.length;
      return 'report.chaipay.io/q3-report patched';
    }
    if ((m = rest.match(new RegExp('^delete ' + REPORT + '[ /](\\S+)')))) {
      if (m[1] !== 'q3-report' || ns !== OLD_NS || c.report === 'gone') return bad(`Error from server (NotFound): reports.chaipay.io "${m[1]}" not found`);
      return `report.chaipay.io "q3-report" deleted from ${OLD_NS} namespace\n(kubectl yahan ruk jaata hai: report pehle se delete ho rahi hai, finalizer ka intezaar hai. Ctrl+C.)`;
    }
    return bad('(simulator: reports ke liye get, describe, patch, delete chalte hain)');
  }
  const s3Source = `#!/usr/bin/env bash
# S3 bucket dekho. Lab mein bucket ki jagah ConfigMap s3-chaipay-reports hai.
out=$(kubectl get configmap s3-chaipay-reports -o go-template='{{range .data}}s3://chaipay-reports/{{.}}{{"\\n"}}{{end}}') || exit 1
if [ -n "$out" ]; then echo "$out"; else echo "(bucket khaali)"; fi
`;
  const s3RmSource = `#!/usr/bin/env bash
# Haath se S3 cleanup (runbook). Sirf tab chalao jab operator yeh kaam na kar sake.
set -euo pipefail
month=\${1:?"Mahina do, jaise: ./s3-rm.sh 2026-09"}
found=0
while read -r key path; do
  [[ "$path" == "$month"/* ]] || continue
  kubectl patch configmap s3-chaipay-reports --type=json -p="[{\\"op\\":\\"remove\\",\\"path\\":\\"/data/$key\\"}]" >/dev/null
  echo "delete: s3://chaipay-reports/$path"
  found=1
done < <(kubectl get configmap s3-chaipay-reports -o go-template='{{range $k, $v := .data}}{{$k}} {{$v}}{{"\\n"}}{{end}}')
[[ $found == 1 ]] || echo "s3://chaipay-reports/$month/ mein koi file nahi."
`;
  function s3Ls(s) {
    const out = s.cluster.s3.map(f => 's3://chaipay-reports/' + f).join('\n') || '(bucket khaali)';
    if (fOK(s.cluster)) record(s, 's3', out);
    return out;
  }
  function s3Rm(s, text, docs, args) {
    const month = (args || [])[0];
    if (!month) return './s3-rm.sh: line 4: 1: Mahina do, jaise: ./s3-rm.sh 2026-09';
    const c = s.cluster, gone = c.s3.filter(f => f.startsWith(month + '/'));
    if (!gone.length) return `s3://chaipay-reports/${month}/ mein koi file nahi.`;
    c.s3 = c.s3.filter(f => !gone.includes(f)); c.fixedAt = s.history.length;
    return gone.map(f => 'delete: s3://chaipay-reports/' + f).join('\n');
  }
  const fMission = controllerMission({
    file: fFile, source: fSource, nodeAge: '3d20h',
    cluster: { report: 'deleting', ns: 'terminating', s3: S3_START.slice(), pods: [] },
    sync: (c, verb) => fSync(c, verb),
    status: c => { const r = c.pods.length; return { readyReplicas: r, availableReplicas: r, updatedReplicas: r }; },
    age: () => '212d',
    controllerEvidence: (s, out) => { if (/report-operator +0\/0|0 desired \| 0 updated/.test(out)) record(s, 'owner', out); },
    describe: (d, c) => {
      const r = c.pods.length;
      return describeDeploy(d, { status: { updated: r, total: r, available: r, unavailable: 0 }, newRS: F_RS, newCount: r + '/' + r,
        events: r ? [['Normal', 'ScalingReplicaSet', '14s', 'deployment-controller', `Scaled up replica set ${F_RS} from 0 to 1`]] : [] });
    },
    files: { 's3-ls.sh': { content: s3Source, desc: 'S3 bucket ki files dekho', apply: s3Ls },
      's3-rm.sh': { content: s3RmSource, desc: 'Haath se ek mahine ki S3 files hatao (runbook)', apply: s3Rm } },
    reads: [
      raw(/^kubectl get (?:ns|namespaces?)(?: -o wide)?$/, s => tbl([['NAME', 'STATUS', 'AGE'], ...NS_ROWS.filter(r => r[0] !== OLD_NS || s.cluster.ns !== 'gone')])),
      raw(/^kubectl (get|describe) (?:ns|namespaces?)[ /](\S+)(?: (-o[ =]?yaml|-o[ =]?json|--output[ =](?:yaml|json)))?$/, (s, m) => {
        const c = s.cluster, row = NS_ROWS.find(r => r[0] === m[2]);
        if (!row || (m[2] === OLD_NS && c.ns === 'gone')) return bad(notTerminated(m[2]));
        if (m[2] !== OLD_NS) return m[1] === 'get' && !m[3] ? tbl([['NAME', 'STATUS', 'AGE'], row]) : '(simulator: is mission mein payments-old namespace dekho)';
        if (m[1] === 'describe') { const out = nsDescribe(); stuckSeen(s, out); return out; }
        if (!m[3]) return tbl([['NAME', 'STATUS', 'AGE'], row]);
        if (/json/.test(m[3])) return '(simulator: -o yaml se dekho; json mein bhi wahi fields hain)';
        const out = nsYaml(); stuckSeen(s, out); return out;
      }),
      raw(/^kubectl get all (?:-n|--namespace)[ =]payments-old$/, s => s.cluster.ns === 'gone' ? `No resources found in ${OLD_NS} namespace.` : `No resources found in ${OLD_NS} namespace.`),
      raw(/^kubectl get (?:crds?|customresourcedefinitions?)(?: reports\.chaipay\.io)?$/, () => tbl([['NAME', 'SCOPE', 'VERSIONS', 'CREATED AT'], ['reports.chaipay.io', 'Namespaced', 'v1(storage)', '2026-05-09T10:11:02Z']])),
      raw(/^kubectl api-resources --api-group[ =]chaipay\.io$/, () => tbl([['NAME', 'SHORTNAMES', 'APIVERSION', 'NAMESPACED', 'KIND'], ['reports', '', 'chaipay.io/v1', 'true', 'Report']])),
      raw(new RegExp('^kubectl (?=(?:.* )?' + REPORT + '(?:[ /]|$))(.+)$'), (s, m) => reportCmd(s, m[1] || '')),
      rule('logs (\\S+)((?: --tail[ =]\\d+| -f)*)', (s, m) => {
        const c = s.cluster, t = (m[1] || '').replace(/^pod\//, '');
        const isDeploy = /^deploy(?:ment)?s?(?:\.apps)?\/report-operator$/.test(t);
        if (!isDeploy && !c.pods.some(p => p.name === t)) return notFound('pods', t.replace(/^deploy(?:ment)?s?(?:\.apps)?\//, ''));
        if (!c.pods.length) return bad('error: timed out waiting for the condition');
        if (!fIntact(c)) return '(simulator: operator ki Pod template badli hai. Is badlaav ke saath asli lab 43 mein chala ke dekho.)';
        return tailOf(c.opLog.join('\n'), m);
      }),
      // Asli capture: kubectl create configmap x -n payments-old (namespace Terminating).
      raw(/^kubectl create (?:configmap|cm) (\S+)(?: .*)? (?:-n|--namespace)[ =]payments-old(?: .*)?$/, (s, m) => s.cluster.ns === 'gone'
        ? bad(`error: failed to create configmap: namespaces "${OLD_NS}" not found`)
        : bad(`error: failed to create configmap: configmaps "${m[1]}" is forbidden: unable to create new content in namespace ${OLD_NS} because it is being terminated`)),
      raw(/^kubectl replace --raw .*finalize.*$/, () => '(simulator: yeh force wala raasta hai. Asli lab 43 mein chala ke dekho: namespace chala jaata hai, par report API mein atki rehti hai aur S3 saaf nahi hota.)'),
    ],
    writes: () => [
      raw(/^kubectl patch (?:ns|namespaces?)[ /]payments-old .+$/, s => s.cluster.ns === 'gone' ? bad(notTerminated(OLD_NS)) : `namespace/${OLD_NS} patched (no change)`),
      raw(/^kubectl delete (?:ns|namespaces?)[ /]?payments-old(?: .*)?$/, s => s.cluster.ns === 'gone' ? bad(notTerminated(OLD_NS)) :
        `namespace "${OLD_NS}" deleted\n(kubectl yahan ruk jaata hai: namespace pehle se delete ho raha hai. Ctrl+C.)`),
    ],
    goal: 'payments-old namespace ko poora hatao. Shart: S3 mein Q3 (2026-09) ki files saaf hon, 2026-10 ki files bachi rahein, aur koi report peeche atki na rahe. Operator ki file report-operator.yaml hai.',
    tasks: [seen('Namespace kyun atka hai? Bacha hua finalizer dhoondho.', 'stuck'),
      seen('Finalizer ka kaam kaun karta hai? Uska Deployment dekho.', 'owner'),
      after('Fix ke baad ./s3-ls.sh chalao: Q3 ki files gayab, aur payments-old bhi.', 's3', fOK)],
    solution: ['kubectl get ns payments-old', 'kubectl describe ns payments-old', 'kubectl get reports -n payments-old',
      'kubectl describe report q3-report -n payments-old', './s3-ls.sh', 'kubectl get deploy', 'kubectl scale deploy report-operator --replicas=1',
      'kubectl logs deploy/report-operator', 'kubectl get ns payments-old', './s3-ls.sh'],
    why: ['Namespace 2 ghante se Terminating mein hai.',
      'Conditions: ek reports.chaipay.io bachi hai, aur us par finalizer chaipay.io/s3-cleanup hai.',
      'Report q3-report abhi bhi hai. Namespace tab tak nahi jaata jab tak andar ki har cheez na jaaye.',
      'Report par deletionTimestamp laga hai, par finalizer bacha hai. Koi controller use hataayega, tabhi report jaayegi.',
      'S3 mein Q3 (2026-09) ki 2 files abhi bhi hain. Finalizer ka kaam yahi tha: delete se pehle inhe saaf karna.',
      'report-operator 0/0 hai. Finalizer ka maalik band pada hai.',
      'Operator chalu karo. Woh khud S3 saaf karke finalizer hatayega.',
      'Log: 2 files delete hui, phir finalizer hata.',
      'Namespace ab nahi hai.',
      'Sirf 2026-10 ki file bachi. Q3 ki files saaf.'],
    hints: ['Namespace ko describe karo. Conditions mein likha hai ki kaunsi cheez bachi hai, aur us par kaunsa finalizer hai.',
      'Finalizer chaipay.io/s3-cleanup ka kaam report-operator karta hai. Kya woh chal raha hai? kubectl get deploy dekho.'],
    cause: 'q3-report par finalizer chaipay.io/s3-cleanup tha. Matlab: delete se pehle S3 ki files saaf karo, phir finalizer hatao. Yeh kaam report-operator karta hai. Kharcha bachane ke liye kisi ne use 0 replicas par kar diya tha. Isliye report atki, aur uske saath namespace bhi.',
    successText: 'payments-old chala gaya. Q3 ki S3 files operator ne saaf ki. Koi report peeche nahi atki.<br>Agli baar: namespace atke toh pehle conditions padho, aur finalizer ke maalik ko dhoondho. Zabardasti mat hatao.',
  });

  KG.registerLevels('incidents', [
    level({
      start: './setup.sh', id: 'inc-quota-surge', dir: '40-quota-surge', icon: '🧮', title: 'Quota bhara, rollout atka', badge: 'Quota Hisaabi', mission: qMission,
      story: 'ChaiPay ka ledger namespace <code>payments</code> mein 3 Pods par chalta hai. Platform team ne namespace par CPU ka quota lagaya hai: kul 600m. Aaj CI ne ledger ki v2 release bheji. CI ne "deploy timeout" bola. Pods sab Running dikh rahe hain. Par customers ko abhi bhi purana v1 dikh raha hai.',
      tools: '<code>kubectl get rs</code> har ReplicaSet (Pods ka ek version) dikhata hai. <code>kubectl describe rs NAAM</code> ke Events batate hain ki Pod kyun nahi bana. <code>kubectl describe quota</code> batata hai kitna use hua aur kitni seema hai.',
      objectives: ['Rollout atke toh nayi ReplicaSet ke Events padho.', 'Quota ke hisaab se rolling update ki strategy chuno.'],
      success: ['Main bata sakta hoon ki maxSurge ko quota mein jagah kyun chahiye.', 'Main bina quota badhaye rollout poora kar sakta hoon.'],
      first: [
        question('Rollout atka hai, par saare Pods Running hain. Pod na banne ki wajah kahan likhi hoti hai?', ['Purane Pods ke logs mein', 'Nayi ReplicaSet ke Events mein', 'Worker node ke describe mein'], 1,
          ['Purane Pods theek chal rahe hain. Unke logs mein naye Pod ki baat nahi hoti.', 'Pod ReplicaSet banata hai. Pod na bane toh error ReplicaSet ke Events mein aata hai.', 'Pod bana hi nahi, toh node tak baat pahunchi hi nahi.']),
        question('Default rolling update (maxSurge 25%, 3 replicas) pehla kadam kya leta hai?', ['Pehle ek purana Pod hatata hai', 'Pehle ek extra naya Pod banata hai', 'Saare Pods ek saath badalta hai'], 1,
          ['Yeh maxUnavailable ka kaam hai. 3 ka 25% neeche round hokar 0 hai.', '3 ka 25% upar round hokar 1 hai. Isliye pehle chautha Pod banta hai.', 'Yeh Recreate strategy karti hai, rolling update nahi.'])],
      transfer: [
        question('Quota 1000m, har Pod 200m, 4 replicas. Kya default rolling update chalega?', ['Haan, 1 extra Pod ki jagah hai', 'Nahi, quota pura bhara hai', 'Nahi, maxSurge 0 karna padega'], 0,
          ['4 × 200m = 800m use. 200m bacha hai, ek extra Pod ke liye kaafi.', '800m use hua hai, 1000m nahi. Jagah bachi hai.', 'Jagah hai, toh default surge chal jaayega.']),
        question('Kisi ne maxSurge 0 aur maxUnavailable 0 dono likhe. Kya hoga?', ['Rollout bahut dheere chalega', 'API file ko mana kar degi', 'Rollout bina ruke poora hoga'], 1,
          ['Dheere nahi, chal hi nahi sakta. Na extra Pod, na koi Pod hata sakta.', 'Dono 0 hon toh rollout aage badh hi nahi sakta. API error deti hai: may not be 0 when maxSurge is 0.', 'Koi Pod na bane aur na hate, toh version badal hi nahi sakta.'])],
      interview: [
        question('Teammate bola: "Quota 800m kar do, sab theek ho jaayega." Isme kya dikkat hai?', ['Quota badalne se saare chalte Pods restart ho jaate hain', 'Quota platform team ki seema hai, chupke se mat badlo', 'Quota sirf memory par lagta hai, CPU par nahi'], 1,
          ['Quota badalne se chalte Pods par koi asar nahi hota.', 'Quota namespaces ke beech cluster baantne ke liye hai. Badalna hai toh platform team se baat karo. Strategy badal kar bhi rollout ho jaata hai.', 'Quota CPU, memory, Pods ki ginti, sab par lag sakta hai.']),
        question('Rollout status bola "exceeded its progress deadline". Iska matlab kya hai?', ['Deployment ne rollout rollback kar diya', 'Tay samay mein rollout aage nahi badha', 'Purane Pods band ho gaye'], 1,
          ['Deadline par Kubernetes khud rollback nahi karta. Sirf condition likhta hai.', 'progressDeadlineSeconds tak koi pragati nahi hui. Kubernetes condition Progressing=False likh deta hai.', 'Purane Pods chalte rehte hain. Isliye app chal toh raha hai, par purani release par.']),
        question('maxSurge 0 + maxUnavailable 1 ki keemat kya hai?', ['Rollout ke dauraan ek Pod kam chalta hai', 'Naya version kabhi poora nahi aa paata', 'Quota apne aap double ho jaata hai, chupke se'], 0,
          ['3 mein se 2 Pods hi traffic lete hain jab ek badal raha ho. Load sambhalne layak ho toh theek hai.', 'Aata hai. Bas ek-ek karke.', 'Quota wahi rehta hai. Bas extra Pod nahi banta.'])],
      cards: [['Rollout atka, Pods Running. Pehle kya padhoge?', 'Nayi ReplicaSet: kubectl describe rs NAAM. Events mein FailedCreate ka message.'],
        ['maxSurge ko quota mein kya chahiye?', 'Ek extra Pod ki jagah. Quota pura bhara ho toh maxSurge 0 aur maxUnavailable 1 lo.'],
        ['ProgressDeadlineExceeded se rollback hota hai?', 'Nahi. Sirf condition likhi jaati hai. Purane Pods chalte rehte hain.']],
      practice: 'Quota 600m mein ledger ki v2 release bhejo. Nayi ReplicaSet ka event padho. Bina quota chhede rollout poora karo.',
    }),
    level({
      id: 'inc-pid1-sigterm', dir: '41-pid1-sigterm', icon: '📴', title: 'Shell ne SIGTERM nigal liya', badge: 'Signal Raahi', mission: nMission,
      story: 'ChaiPay ka notify worker payment ke SMS bhejta hai. Har deploy ke baad do shikayatein aati hain. Pehli: rollout dheema hai, har purana Pod band hone mein ~30 second leta hai. Doosri: kuch customers ko ek hi SMS do baar milta hai. Worker mein SIGTERM ka handler hai, jo chalu job poora karke band hota hai. Par uska log kabhi nahi dikhta.',
      tools: '<code>./shutdown-test.sh</code> Pod ko delete karta hai, jaise deploy karta hai, aur batata hai ki kitna waqt laga. <code>kubectl exec POD -- ps</code> container ke andar ke processes dikhata hai. PID 1 container ka pehla process hai. Kubernetes band karte waqt SIGTERM sirf usi ko bhejta hai.',
      objectives: ['Pod ke andar PID 1 dhoondho.', 'Command aisa likho ki signal app tak pahunche.'],
      success: ['Main bata sakta hoon ki sh -c wala Pod 30 second kyun leta hai.', 'Main exec se app ko PID 1 bana sakta hoon.'],
      first: [
        question('Pod 30 second baad band hua, log mein "SIGTERM mila" nahi. Pehle kya dekhoge?', ['Node ki CPU aur memory', 'Container mein PID 1 kaun hai', 'Service ke endpoints ki list'], 1,
          ['Node theek hai. Pod ke andar signal ka raasta dekho.', 'Kubernetes SIGTERM sirf PID 1 ko bhejta hai. Wahan shell baitha ho toh app ko signal nahi milta.', 'Endpoints traffic ke liye hain, shutdown ke signal ke liye nahi.']),
        question('Kubernetes Pod band karte waqt SIGTERM kise bhejta hai?', ['Har process ko ek saath', 'Container ke PID 1 ko', 'Sabse naye process ko'], 1,
          ['Nahi. Signal sirf ek process ko jaata hai.', 'Sirf PID 1 ko. Baaki processes tak signal pahunchana PID 1 ka kaam hai.', 'Process ki umar se koi farak nahi padta.'])],
      transfer: [
        question('Teammate ne grace period 30 se 120 kar diya. Kya hoga?', ['Job poora hoga, aur Pod jaldi band hoga', 'Pod 120s rukega, job phir bhi kategi', 'Pod turant band ho jaayega'], 1,
          ['Signal ab bhi worker tak nahi jaata. Woh kabhi khud band nahi hoga.', 'Shell signal andekha karta hai. 120 second baad SIGKILL aata hai, aur chalu job kat jaata hai. Deploy aur dheema.', 'Grace period badhane se Pod aur der se band hota hai.']),
        question('Script: "setup.sh" phir "exec node server.js". Ab PID 1 kaun hai?', ['sh -c wala shell', 'setup.sh script', 'node server.js'], 2,
          ['exec ke baad shell khud node ban jaata hai. Shell bachta hi nahi.', 'setup.sh pehle chalke khatam ho gaya.', 'exec shell ko node se badal deta hai. Ab SIGTERM seedha node ko milega.'])],
      interview: [
        question('preStop mein sleep 5 lagaya. Kya SIGTERM wali dikkat theek hui?', ['Haan, app ko 5 second mile', 'Nahi, signal ab bhi shell ko jaata hai', 'Haan, preStop signal aage bhejta hai'], 1,
          ['5 second milte hain, par app ko pata hi nahi chalta ki band hona hai.', 'preStop pehle chalta hai, phir SIGTERM PID 1 (shell) ko jaata hai. Job phir bhi kat-ta hai.', 'preStop signal nahi bhejta. Woh sirf ek command chalata hai.']),
        question('exec ki jagah trap wrapper kab chahiye?', ['App ke baad bhi script ko kuch karna ho', 'Jab app bahut zyada memory leta ho', 'Jab Pod mein sirf ek hi container chal raha ho'], 0,
          ['exec ke baad shell khatam ho jaata hai. Baad mein kuch chalana ho toh trap + wait se signal aage bhejo.', 'Memory ka signal se lena-dena nahi.', 'Containers ki ginti se farak nahi padta.']),
        question('tini ya dumb-init jaisa chhota init kya karta hai?', ['Container ki memory limit badhata hai', 'Signal aage bhejta, zombies saaf karta', 'Image ka size aadha kar deta hai'], 1,
          ['Limits Kubernetes tay karta hai, init nahi.', 'Woh PID 1 banta hai. Signal app ko bhejta hai, aur mare hue child processes saaf karta hai.', 'Init chhota hai, par image chhoti nahi karta.'])],
      cards: [['Pod ~30s baad marta hai, app ne SIGTERM nahi suna. Shak?', 'PID 1 par shell (sh -c) hai. kubectl exec POD -- ps se dekho.'],
        ['Shell script mein app ko PID 1 kaise banao?', 'App wali line ke aage exec likho. Ya command mein seedha app likho, bina sh -c.'],
        ['Grace period ya preStop badhane se fix hota hai?', 'Nahi. Signal ab bhi shell ko jaata hai. Pod bas aur der se marta hai.']],
      practice: 'notify ka shutdown test chalao. PID 1 dekho. Command badlo taaki worker ko SIGTERM mile, aur dobara test karo.',
    }),
    level({
      id: 'inc-spread-taint', dir: '42-spread-taint', icon: '🧲', title: 'Teesra Pod kahin fit nahi', badge: 'Spread Ginti', mission: spMission,
      story: 'ChaiPay ka fraud-check har payment ko check karta hai. Ek node gire toh saare Pods na girein, isliye Deployment mein spread rule hai: kisi node par doosre se 1 se zyada Pod nahi. Kal raat traffic badha. Kisi ne replicas 2 se 3 kiye. Teesra Pod 4 minute se Pending hai. Dono workers par CPU aur memory khaali hai.',
      tools: '<code>kubectl describe pod NAAM</code> ke Events mein scheduler batata hai ki har node kyun mana hua. <code>kubectl get nodes -o custom-columns=...</code> se har node ke taints dikhte hain. <code>kubectl explain FIELD</code> kisi field ka matlab aur default batata hai.',
      objectives: ['Spread wale Pending Pod ka scheduler message padho.', 'nodeTaintsPolicy se chuno ki ginti mein kaunse nodes aayein.'],
      success: ['Main bata sakta hoon ki taint wala node spread ki ginti mein kyun aata hai.', 'Main rule dheela kiye bina teeno Pods chala sakta hoon.'],
      first: [
        question('Spread wala Pod Pending hai, workers par CPU khaali hai. Scheduler ki wajah kahan likhi hai?', ['Deployment ke logs mein', 'Pending Pod ke Events mein', 'Worker ke kubelet logs mein'], 1,
          ['Deployment ke logs nahi hote. Logs containers ke hote hain.', 'Scheduler FailedScheduling event Pod par likhta hai. Har node ki wajah usi message mein hai.', 'Pod kisi node par gaya hi nahi. Kubelet ko uski khabar nahi.']),
        question('maxSkew 1 ka matlab kya hai?', ['Har node par zyada se zyada 1 Pod chal sakta hai', 'Bhare aur khaali node mein fark 1 tak', 'Ek baar mein sirf 1 Pod schedule hoga'], 1,
          ['Ek node par kai Pods ho sakte hain. Bas fark 1 se zyada na ho.', 'Skew = sabse zyada Pods wala node minus sabse kam wala. Yeh 1 se upar nahi jaana chahiye.', 'Scheduling ek-ek Pod hoti hai, par maxSkew ka isse lena-dena nahi.'])],
      transfer: [
        question('3 workers, ek par spot=true taint hai. Spread rule (maxSkew 1, default policy) ke saath 4 Pods. Kya hoga?', ['Charon Pods do workers par chalenge', 'Sirf 2 Pods chalenge, 2 Pending rahenge', 'Ek Pod spot wale node par chala jaayega'], 1,
          ['Spot node ginti mein hai, 0 Pods ke saath. Kisi worker par 2 Pods hote hi skew 2 ho jaata.', '1 aur 1 tak theek hai. Teesra Pod kahin bhi jaaye, skew 2 banta. Isliye 2 Pending.', 'Pod spot ka taint nahi sehta. Isliye wahan nahi jaa sakta.']),
        question('nodeTaintsPolicy: Honor lagaya. Ab kaunse nodes ginti mein aate hain?', ['Saare nodes, taint ho ya na ho', 'Jahan Pod ja sakta hai, sirf woh nodes', 'Sirf woh nodes jin par taint laga hai'], 1,
          ['Yeh Ignore hai, jo default hai.', 'Honor mein woh node gine jaate hain jinka taint Pod sehta hai, ya jin par taint nahi.', 'Ulta hai. Taint wale nodes hi bahar hote hain, agar Pod unka taint nahi sehta.'])],
      interview: [
        question('Teammate bola: "Control-plane ka taint hata do, teesra Pod wahan chala jaayega." Dikkat?', ['Taint hatane se saare workers restart ho jaate hain', 'App Pods control-plane par chalenge, API server ke saath', 'Kubernetes control-plane ka taint hatane hi nahi deta'], 1,
          ['Taint hatane se koi node restart nahi hota.', 'Control-plane cluster chalata hai. App wahan chale toh CPU aur memory ki ladai hoti hai. Ginti theek karo, taint mat hatao.', 'Hata sakte ho. Isliye yeh galti aasaani se ho jaati hai.']),
        question('Kisi ne whenUnsatisfiable: ScheduleAnyway kar diya. Isme kya keemat hai?', ['Teesra Pod kabhi schedule nahi hoga', 'Pod chal jaayega, par spread pakka nahi', 'Saare Pods ek hi node par jaayenge'], 1,
          ['ScheduleAnyway Pod ko rokta nahi. Woh chal jaata hai.', 'Scheduler spread ko sirf pasand maanta hai. Kabhi node bhar gaya toh 3 Pods ek hi node par ho sakte hain.', 'Scheduler ab bhi spread ki koshish karta hai. Bas rokta nahi.']),
        question('Naya worker pool joda (taint: gpu=true). Spread wale Pods achanak Pending. Pehla shak?', ['GPU pool spread ki ginti mein aa gaya', 'Naye GPU nodes par CPU bahut kam hai', 'Deployment ka selector kisi ne tod diya'], 0,
          ['Default Ignore mein GPU nodes bhi gine jaate hain, 0 Pods ke saath. Skew bigad jaata hai.', 'CPU kam hota toh message mein Insufficient cpu likha hota.', 'Selector toota hota toh Pods bante hi nahi, Pending nahi rehte.'])],
      cards: [['Spread Pod Pending, workers khaali. Pehle kya padhoge?', 'kubectl describe pod NAAM. Events mein "topology spread constraints" aur "untolerated taint" dekho.'],
        ['nodeTaintsPolicy: Ignore vs Honor?', 'Ignore (default): taint wale nodes bhi gine jaate hain. Honor: sirf woh nodes jahan Pod ja sakta hai.'],
        ['Control-plane ka taint hatana fix hai?', 'Nahi. App control-plane par chalne lagega. Spread ki ginti theek karo.']],
      practice: 'fraud-check ke teesre Pod ka event padho. Nodes ke taints dekho. Spread rule wahi rakh kar teeno Pods workers par chalao.',
    }),
    level({
      start: './setup.sh', id: 'inc-ns-finalizer', dir: '43-ns-finalizer', icon: '🧹', title: 'Namespace hatta hi nahi', badge: 'Finalizer Khoji', mission: fMission,
      story: 'ChaiPay ka purana <code>payments-old</code> namespace band karna tha. Do ghante pehle kisi ne <code>kubectl delete ns payments-old</code> chalaya. Namespace tab se <code>Terminating</code> mein atka hai. Release team usi naam se naya environment banana chahti hai, par ban nahi raha. Slack par kisi ne Reddit ka "force delete" command bheja hai.',
      tools: '<code>kubectl describe ns NAAM</code> ke Conditions batate hain ki namespace kyun atka hai. Finalizer ek "pehle yeh kaam karo" wala tag hai: jab tak koi controller use na hataye, object delete nahi hota. <code>./s3-ls.sh</code> S3 bucket ki files dikhata hai.',
      objectives: ['Atke namespace ke Conditions se bacha hua object aur finalizer dhoondho.', 'Finalizer ke maalik controller ko chalao, zabardasti mat hatao.'],
      success: ['Main bata sakta hoon ki finalizer object ko kyun rokta hai.', 'Main bina data chhode namespace hata sakta hoon.'],
      first: [
        question('Namespace Terminating mein atka hai. Sabse pehle kya padhoge?', ['Namespace ke Conditions', 'API server ke logs', 'Har worker node ka describe'], 0,
          ['Conditions batate hain kaunsa object bacha hai, aur us par kaunsa finalizer hai.', 'API server theek chal raha hai. Usse pehle namespace ki apni report padho.', 'Namespace kisi node par nahi chalta. Node se kuch nahi milega.']),
        question('Report par deletionTimestamp hai, par finalizer bacha hai. Iska matlab?', ['Report delete ho chuki hai', 'Delete shuru hai, kaam baaki hai', 'Report kabhi delete nahi hogi'], 1,
          ['API mein abhi bhi hai. Finalizer hatne tak rahegi.', 'deletionTimestamp = delete ka order aa gaya. Finalizer = pehle koi kaam karna hai. Woh kaam controller karta hai.', 'Controller finalizer hata de, toh turant delete ho jaayegi.'])],
      transfer: [
        question('PVC Terminating mein atka. Finalizer kubernetes.io/pvc-protection hai. Pehla shak?', ['Storage class ka provisioner toot gaya hai', 'Koi Pod abhi bhi PVC use kar raha hai', 'Namespace ka quota bhara hai'], 1,
          ['Storage class ka is finalizer se lena-dena nahi.', 'Yeh finalizer tab tak rehta hai jab tak koi Pod PVC use kar raha ho. Pehle woh Pod dhoondho.', 'Quota naye objects rokta hai, delete nahi.']),
        question('Operator ka CRD hi delete ho gaya, aur reports par finalizer bache hain. Kya hoga?', ['Reports turant gayab ho jaayengi', 'CRD bhi delete hone mein atak jaayega', 'Reports doosre namespace mein chali jaayengi'], 1,
          ['Finalizer wali cheezein khud nahi jaati.', 'CRD tab tak nahi jaata jab tak uske saare objects na jaayein. Finalizer unhe rok ke rakhta hai.', 'Objects kabhi namespace nahi badalte.'])],
      interview: [
        question('Teammate bola: "Namespace ka finalizer [] kar do, Reddit pe yahi likha hai." Kya hoga?', ['Namespace turant saaf hoga, sab theek', 'Patch "no change" dega, namespace wahin', 'Cluster ka API server restart hoga'], 1,
          ['Seedha patch se namespace ka finalizer nahi hatta. Uske liye /finalize API lagta hai.', 'spec.finalizers sirf /finalize se badalta hai. Aur us raaste se report API mein atki reh jaati hai.', 'API server ko kuch nahi hota.']),
        question('/finalize se namespace hata diya. Baad mein kya dikkat aayegi?', ['Kuch nahi, sab saaf ho gaya', 'Report API mein atki, S3 ki files bachi', 'Us naam ka naya namespace kabhi nahi banega'], 1,
          ['Namespace gaya, par andar ki report finalizer ke saath bachi hai.', 'Report bina namespace ke API mein rehti hai. Usi naam ka namespace banao toh woh wapas dikhti hai. S3 kisi ne saaf nahi kiya.', 'Ban jaayega. Bas purani report usme wapas dikhegi.']),
        question('Report ka finalizer haath se hata diya. Ab kya karna padega?', ['Kuch nahi, controller baad mein kar dega', 'Controller ka kaam (S3 cleanup) khud karna', 'Namespace phir se delete karna'], 1,
          ['Report ab nahi hai. Controller ko kuch dikhega hi nahi.', 'Finalizer haath se hataya, toh uska kaam bhi haath se karna padega. Isliye pehle controller ko chalao.', 'Namespace toh chala jaayega. Dikkat S3 mein bachi files ki hai.'])],
      cards: [['Namespace Terminating mein atka. Pehla command?', 'kubectl describe ns NAAM. Conditions mein bacha object aur uska finalizer.'],
        ['Finalizer kaun hatata hai?', 'Woh controller jisne use lagaya. Pehle use dhoondho aur chalao.'],
        ['/finalize ya finalizer patch kab?', 'Aakhri raasta. Pehle pata karo controller ka kaam kya tha, aur woh kaam khud karo.']],
      practice: 'payments-old ke Conditions padho. Finalizer ka maalik dhoondho. Use chalao, aur S3 mein Q3 ki files saaf hone do.',
    }),
  ]);
})();
