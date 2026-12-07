/* 🚨 Prod Incidents — levels 17–20, real labs 36–39.
   Kind v1.37. Original transcripts in jobs/incidents/out/cap-b5 (out-5*.txt), extra observations in out/kind-outputs-b5.md. */
(function () {
  const { mission, level, question, edit, rule, record, seen, after, podSpec, words, bad, notFound, resourceChanges, objectRead,
    rsHash, podSuffix, tailOf, describeTable } = KG.incidentKit;
  const tbl = rows => KG.oncall.tbl(rows);
  const dep = '(?:deploy|deployments?(?:\\.apps)?)';
  const raw = (re, out) => ({ re, out });   // payments ke bahar wale commands (jaise -n default)

  // ───────────────────────── 20. inc-rbac-subject ─────────────────────────
  const rbFile = 'reporter-pods.yaml';
  const rbSource = `apiVersion: rbac.authorization.k8s.io/v1
kind: RoleBinding
metadata:
  name: reporter-pods
  namespace: payments
subjects:
- kind: ServiceAccount
  name: reporter
  namespace: default
roleRef:
  apiGroup: rbac.authorization.k8s.io
  kind: Role
  name: pod-reader
`;
  const SA_USER = 'system:serviceaccount:payments:reporter';
  const FORBIDDEN = `pods is forbidden: User "${SA_USER}" cannot list resource "pods" in API group "" in the namespace "payments"`;
  const LOG_FAIL = 'report failed: HTTP 403: ' + FORBIDDEN, LOG_OK = 'report ok: pod list mili';
  const RB_KIND = 'rolebindings?(?:\\.rbac\\.authorization\\.k8s\\.io)?';
  const reporterRS = 'reporter-6bc4c9f8b8';
  const reporterSpec = { serviceAccountName: 'reporter', containers: [{ name: 'reporter', image: 'curlimages/curl:8.11.1' }] };
  // Subject ka namespace khaali ho toh RoleBinding ka apna namespace maana jaata hai.
  const matches = (subj, ns, name) => (subj || []).some(x =>
    (x.kind === 'ServiceAccount' && x.name === name && (x.namespace || 'payments') === ns) ||
    (x.kind === 'User' && x.name === `system:serviceaccount:${ns}:${name}`) ||
    (x.kind === 'Group' && ['system:authenticated', 'system:serviceaccounts', 'system:serviceaccounts:' + ns].includes(x.name)));
  // Kis ServiceAccount ko kaunse roles mile: main RoleBinding + learner ke banaye RoleBindings + ClusterRoleBindings.
  function roles(c, ns, name) {
    const out = [];
    if (!c.deleted && matches(c.manifest.subjects, ns, name)) out.push('pod-reader');
    for (const b of c.extra) if (b.sa === ns + ':' + name) out.push(b.role);
    for (const b of c.admins) if (b.sa === ns + ':' + name) out.push('cluster-admin@all');
    return out;
  }
  function canI(c, ns, name, verb, resource, all) {
    const list = roles(c, ns, name);
    if (list.includes('cluster-admin@all')) return true;
    if (all) return false;
    if (list.includes('cluster-admin')) return true;
    return resource === 'pods' && ['get', 'list'].includes(verb) && list.includes('pod-reader');
  }
  const reporterOK = c => canI(c, 'payments', 'reporter', 'list', 'pods');
  const rbHealthy = c => reporterOK(c) && !canI(c, 'payments', 'reporter', 'get', 'secrets');
  // Reporter har 5 second mein ek line likhta hai. Har badlaav ke baad do nayi lines.
  function rbSync(c) {
    const line = reporterOK(c) ? LOG_OK : LOG_FAIL;
    c.log.push(line, line);
  }
  const reporterPod = c => c.pods[0];
  function rbWrite(s, text) { rbSync(s.cluster); s.cluster.fixedAt = s.history.length; return text; }
  const subjectRows = subj => {
    const rows = [['Kind', 'Name', 'Namespace'], ['----', '----', '---------'], ...(subj || []).map(x => [x.kind, x.name, x.namespace || ''])];
    const w = [0, 1].map(i => Math.max(...rows.map(r => r[i].length)) + 2);
    return rows.map(r => '  ' + r[0].padEnd(w[0]) + r[1].padEnd(w[1]) + r[2]).map(l => l.trimEnd());
  };
  function rbDescribe(doc) {
    return ['Name:         ' + doc.metadata.name, 'Labels:       <none>', 'Annotations:  <none>', 'Role:',
      '  Kind:  ' + doc.roleRef.kind, '  Name:  ' + doc.roleRef.name, 'Subjects:', ...subjectRows(doc.subjects)].join('\n');
  }
  // get rolebinding: kubectl har subject type ko ", " se jodta hai.
  function rbRows(c, wide, only) {
    const list = [...(c.deleted ? [] : [{ name: 'reporter-pods', role: 'Role/pod-reader', age: '12m', subjects: c.manifest.subjects || [] }]),
      ...c.extra.map(b => ({ name: b.name, role: b.role === 'pod-reader' ? 'Role/pod-reader' : 'ClusterRole/' + b.role, age: '0s',
        subjects: [{ kind: 'ServiceAccount', name: b.sa.split(':')[1], namespace: b.sa.split(':')[0] }] }))]
      .filter(b => !only || b.name === only);
    if (!list.length) return only ? notFound('rolebindings.rbac.authorization.k8s.io', only) : 'No resources found in payments namespace.';
    const pick = (b, kind, fmt) => b.subjects.filter(x => x.kind === kind).map(fmt).join(', ');
    return tbl([wide ? ['NAME', 'ROLE', 'AGE', 'USERS', 'GROUPS', 'SERVICEACCOUNTS'] : ['NAME', 'ROLE', 'AGE'],
      ...list.map(b => wide ? [b.name, b.role, b.age, pick(b, 'User', x => x.name), pick(b, 'Group', x => x.name),
        pick(b, 'ServiceAccount', x => (x.namespace || '') + '/' + x.name)] : [b.name, b.role, b.age])]);
  }
  const asUser = args => { const i = args.findIndex(a => a === '--as'); const v = i >= 0 ? args[i + 1] : args.find(a => a.startsWith('--as='))?.slice(5);
    const m = /^system:serviceaccount:([^:]+):([^:]+)$/.exec(v || ''); return v == null ? { admin: true } : m ? { ns: m[1], name: m[2] } : { other: v }; };
  const RESOURCES = { pods: 'pods', pod: 'pods', po: 'pods', secrets: 'secrets', secret: 'secrets',
    deployments: 'deployments', deployment: 'deployments', deploy: 'deployments', 'deployments.apps': 'deployments' };
  const CANI_LIST = `Resources                                       Non-Resource URLs                      Resource Names   Verbs
selfsubjectreviews.authentication.k8s.io        []                                     []               [create]
selfsubjectaccessreviews.authorization.k8s.io   []                                     []               [create]
selfsubjectrulesreviews.authorization.k8s.io    []                                     []               [create]
clustertrustbundles.certificates.k8s.io         []                                     []               [get list watch]
                                                [/.well-known/openid-configuration/]   []               [get]
                                                [/.well-known/openid-configuration]    []               [get]
                                                [/api/*]                               []               [get]
                                                [/api]                                 []               [get]
                                                [/apis/*]                              []               [get]
                                                [/apis]                                []               [get]
                                                [/healthz]                             []               [get]
                                                [/healthz]                             []               [get]
                                                [/livez]                               []               [get]
                                                [/livez]                               []               [get]
                                                [/openapi/*]                           []               [get]
                                                [/openapi]                             []               [get]
                                                [/openid/v1/jwks/]                     []               [get]
                                                [/openid/v1/jwks]                      []               [get]
                                                [/readyz]                              []               [get]
                                                [/readyz]                              []               [get]
                                                [/version/]                            []               [get]
                                                [/version/]                            []               [get]
                                                [/version]                             []               [get]
                                                [/version]                             []               [get]`;
  const podTable = c => tbl([['NAME', 'READY', 'STATUS', 'RESTARTS', 'AGE'], ...c.pods.map(p => [p.name, '1/1', 'Running', 0, p.age])]);
  const rbMission = mission({
    file: rbFile, source: rbSource, resource: 'rolebinding.rbac.authorization.k8s.io', manageDeletion: true,
    fileDesc: 'reporter ki RoleBinding',
    goal: 'Reporter ko payments ke Pods ki list padhne do. Secrets band rehne chahiye. RoleBinding ki file reporter-pods.yaml hai.',
    cluster: { pods: [{ name: reporterRS + '-lfmmh', age: '12m' }], deployments: [{ name: 'reporter' }], extra: [], admins: [],
      defaultSA: false, restarts: 0, log: [LOG_FAIL, LOG_FAIL, LOG_FAIL] },
    onInstall: s => rbSync(s.cluster),
    reads: [
      rule('logs (\\S+)((?: --tail[ =]\\d+| -f)*)', (s, m) => {
        const c = s.cluster, name = m[1].replace(/^pod\//, '');
        if (!/^deploy(?:ment)?\/reporter$/.test(m[1]) && name !== reporterPod(c).name) return notFound('pods', name);
        const out = tailOf(c.log.join('\n'), m);
        const last = out.split('\n').pop();
        if (last === LOG_FAIL) record(s, 'log403', out);
        if (last === LOG_OK) record(s, 'logok', out);
        return out;
      }),
      rule('get (?:pods?|po)(?: -o wide)?', s => podTable(s.cluster)),
      rule('get (?:pods?|po) (--as[ =]\\S+)', (s, m) => {
        const who = asUser(words(m[1]));
        if (who.ns && !canI(s.cluster, who.ns, who.name, 'list', 'pods'))
          return record(s, 'log403', bad(`Error from server (Forbidden): pods is forbidden: User "system:serviceaccount:${who.ns}:${who.name}" cannot list resource "pods" in API group "" in the namespace "payments"`));
        return podTable(s.cluster);
      }),
      rule('auth can-i (.+)', (s, m) => {
        const args = words(m[1]).filter((a, i, all) => !(['-n', '--namespace'].includes(a) || ['-n', '--namespace'].includes(all[i - 1])));
        const who = asUser(args), rest = args.filter(a => !a.startsWith('--as') && a !== 'system:serviceaccount:' + who.ns + ':' + who.name);
        if (who.other) return bad('(simulator) --as mein ServiceAccount ka poora naam do: system:serviceaccount:NAMESPACE:NAAM');
        if (rest.includes('--list')) {
          if (who.admin) return bad('(simulator) --list ke saath --as=system:serviceaccount:payments:reporter do.');
          const list = roles(s.cluster, who.ns, who.name);
          if (list.some(r => r.startsWith('cluster-admin'))) return bad('(simulator) cluster-admin ki --list bahut lambi hai. kubectl auth can-i get secrets --as=... poochho.');
          // Fix ke baad Role ki pods wali row clustertrustbundles ke neeche aati hai (kind capture).
          const lines = CANI_LIST.split('\n');
          if (list.length) lines.splice(5, 0, 'pods                                            []                                     []               [get list]');
          return record(s, 'cani', lines.join('\n'));
        }
        const all = rest.some(a => ['-A', '--all-namespaces'].includes(a));
        const [verb, res] = rest.filter(a => !a.startsWith('-'));
        if (!verb || !res) return bad('error: you must specify two arguments: verb resource or verb resource/resourceName.');
        const resource = RESOURCES[res.split('/')[0]];
        if (!resource) return bad('(simulator) Is mission mein pods, secrets ya deployments poochho.');
        const yes = who.admin || canI(s.cluster, who.ns, who.name, verb, resource, all);
        if (who.ns === 'payments' && who.name === 'reporter' && resource === 'pods') record(s, 'cani', yes ? 'yes' : 'no');
        return yes ? 'yes' : 'no';
      }),
      rule('get ' + RB_KIND + '(?:[ /](\\S+))?( -o wide)?', (s, m) => {
        const out = rbRows(s.cluster, Boolean(m[2]), m[1]);
        if (m[2] && typeof out === 'string' && /default\/reporter/.test(out)) record(s, 'subject', out);
        return out;
      }),
      rule('describe ' + RB_KIND + '(?:[ /](\\S+))?', (s, m) => {
        const c = s.cluster;
        if (m[1] && m[1] !== 'reporter-pods') {
          const b = c.extra.find(x => x.name === m[1]);
          if (!b) return notFound('rolebindings.rbac.authorization.k8s.io', m[1]);
          return rbDescribe({ metadata: { name: b.name }, roleRef: { kind: b.role === 'pod-reader' ? 'Role' : 'ClusterRole', name: b.role },
            subjects: [{ kind: 'ServiceAccount', name: b.sa.split(':')[1], namespace: b.sa.split(':')[0] }] });
        }
        if (c.deleted) return notFound('rolebindings.rbac.authorization.k8s.io', 'reporter-pods');
        return record(s, 'subject', rbDescribe(c.manifest));
      }),
      objectRead(RB_KIND, 'reporter-pods', c => c.deleted ? null : c.manifest, (s, out) => { if (/default/.test(out)) record(s, 'subject', out); }),
      rule('describe roles?(?:\\.rbac\\.authorization\\.k8s\\.io)?(?:[ /]pod-reader)?', () => `Name:         pod-reader
Labels:       <none>
Annotations:  <none>
PolicyRule:
  Resources  Non-Resource URLs  Resource Names  Verbs
  ---------  -----------------  --------------  -----
  pods       []                 []              [get list]`),
      rule('get (?:sa|serviceaccounts?)', () => tbl([['NAME', 'AGE'], ['default', '3d'], ['reporter', '12m']])),
      raw(/^kubectl (?:-n|--namespace)[ =]default get (?:sa|serviceaccounts?)(?: reporter)?$/, s => s.cluster.defaultSA
        ? tbl([['NAME', 'AGE'], ['reporter', '0s']]) : bad('Error from server (NotFound): serviceaccounts "reporter" not found')),
      objectRead(dep, 'reporter', () => ({ apiVersion: 'apps/v1', kind: 'Deployment', metadata: { name: 'reporter', namespace: 'payments' },
        spec: { replicas: 1, selector: { matchLabels: { app: 'reporter' } }, template: { metadata: { labels: { app: 'reporter' } }, spec: reporterSpec } } })),
      objectRead('(?:pods?|po)', null, c => ({ apiVersion: 'v1', kind: 'Pod', metadata: { name: reporterPod(c).name, namespace: 'payments' }, spec: reporterSpec })),
      rule('exec(?: -[it]+)* (\\S+) -- (.+)', (s, m) => {
        const name = m[1].replace(/^pod\//, '');
        if (!/^deploy(?:ment)?\/reporter$/.test(m[1]) && name !== reporterPod(s.cluster).name) return notFound('pods', name);
        if (/^cat \/var\/run\/secrets\/kubernetes\.io\/serviceaccount\/namespace$/.test(m[2])) return 'payments';
        return bad('(simulator: is mission mein exec ki zaroorat nahi — logs aur auth can-i padho)');
      }),
    ],
    writes: install => [
      ...resourceChanges(RB_KIND, 'reporter-pods', install),
      rule('delete ' + RB_KIND + '[ /](\\S+)', (s, m) => {
        const c = s.cluster, i = c.extra.findIndex(b => b.name === m[1]);
        if (i >= 0) { c.extra.splice(i, 1); return rbWrite(s, `rolebinding.rbac.authorization.k8s.io "${m[1]}" deleted from payments namespace`); }
        if (m[1] !== 'reporter-pods' || c.deleted) return notFound('rolebindings.rbac.authorization.k8s.io', m[1]);
        c.deleted = true;
        return rbWrite(s, 'rolebinding.rbac.authorization.k8s.io "reporter-pods" deleted from payments namespace');
      }),
      rule('create (rolebinding|clusterrolebinding) (.+)', (s, m) => {
        const c = s.cluster, args = words(m[2]), name = args.find(a => !a.startsWith('-'));
        const flag = key => args.find(a => a.startsWith(key + '='))?.slice(key.length + 1) ?? args[args.indexOf(key) + 1];
        const sa = args.includes('--serviceaccount') || args.some(a => a.startsWith('--serviceaccount=')) ? flag('--serviceaccount') : null;
        const role = m[1] === 'rolebinding' && (args.includes('--role') || args.some(a => a.startsWith('--role='))) ? flag('--role') : null;
        const cr = args.includes('--clusterrole') || args.some(a => a.startsWith('--clusterrole=')) ? flag('--clusterrole') : null;
        if (!name || !sa || !/^[^:]+:[^:]+$/.test(sa)) return bad('(simulator) Is mission mein likho: --serviceaccount=NAMESPACE:NAAM');
        if (m[1] === 'rolebinding') {
          if (role !== 'pod-reader' && cr !== 'cluster-admin') return bad('(simulator) Is mission mein --role=pod-reader ya --clusterrole=cluster-admin chalta hai.');
          if (name === 'reporter-pods' && !c.deleted || c.extra.some(b => b.name === name)) return bad(`error: failed to create rolebinding: rolebindings.rbac.authorization.k8s.io "${name}" already exists`);
          c.extra.push({ name, sa, role: role ? 'pod-reader' : 'cluster-admin' });
          return rbWrite(s, `rolebinding.rbac.authorization.k8s.io/${name} created`);
        }
        if (cr !== 'cluster-admin') return bad('(simulator) Is mission mein --clusterrole=cluster-admin chalta hai.');
        if (c.admins.some(b => b.name === name)) return bad(`error: failed to create clusterrolebinding: clusterrolebindings.rbac.authorization.k8s.io "${name}" already exists`);
        c.admins.push({ name, sa });
        return rbWrite(s, `clusterrolebinding.rbac.authorization.k8s.io/${name} created`);
      }),
      rule('delete clusterrolebindings?(?:\\.rbac\\.authorization\\.k8s\\.io)?[ /](\\S+)', (s, m) => {
        const c = s.cluster, i = c.admins.findIndex(b => b.name === m[1]);
        if (i < 0) return notFound('clusterrolebindings.rbac.authorization.k8s.io', m[1]);
        c.admins.splice(i, 1);
        return rbWrite(s, `clusterrolebinding.rbac.authorization.k8s.io "${m[1]}" deleted`);
      }),
      raw(/^kubectl (?:-n|--namespace)[ =]default create (?:sa|serviceaccount) reporter$/, s => {
        if (s.cluster.defaultSA) return bad('error: failed to create serviceaccount: serviceaccounts "reporter" already exists');
        s.cluster.defaultSA = true; return rbWrite(s, 'serviceaccount/reporter created');
      }),
      raw(/^kubectl (?:-n|--namespace)[ =]default delete (?:sa|serviceaccounts?)[ /]reporter$/, s => {
        if (!s.cluster.defaultSA) return bad('Error from server (NotFound): serviceaccounts "reporter" not found');
        s.cluster.defaultSA = false; return rbWrite(s, 'serviceaccount "reporter" deleted from default namespace');
      }),
      rule('rollout restart ' + dep + '[ /]reporter', s => {
        const c = s.cluster; c.restarts++;
        const rs = 'reporter-' + rsHash('reporter-restart-' + c.restarts);
        c.pods = [{ name: rs + '-' + podSuffix(rs + c.restarts), age: '4s' }];
        c.log = [];
        return rbWrite(s, 'deployment.apps/reporter restarted');
      }),
    ],
    tasks: [seen('Reporter ka log padho: API kya jawab de rahi hai.', 'log403'),
      seen('RoleBinding mein dekho: Role kis ServiceAccount ko diya gaya hai.', 'subject'),
      after('Fix ke baad reporter ka naya log padho. Secrets band rehne chahiye.', 'logok', rbHealthy)],
    solution: ['kubectl logs deploy/reporter --tail=2',
      'kubectl auth can-i list pods --as=system:serviceaccount:payments:reporter',
      'kubectl auth can-i list pods --as=system:serviceaccount:default:reporter',
      'kubectl describe rolebinding reporter-pods',
      edit(rbFile, 'namespace: default', 'namespace: payments'), 'kubectl apply -f reporter-pods.yaml',
      'kubectl auth can-i get secrets --as=system:serviceaccount:payments:reporter',
      'kubectl logs deploy/reporter --tail=2'],
    why: ['Log mein HTTP 403 hai. API ne reporter ko pehchana, par pods ki list mana ki.',
      'can-i "no" kehta hai. Matlab payments wale reporter ke paas permission nahi hai.',
      'default namespace ke reporter ke liye "yes" aata hai. Permission galat ServiceAccount ko mili hai.',
      'Subjects mein reporter ka namespace default likha hai. Asli reporter payments mein chalta hai.',
      'Subject ka namespace payments karo. Role wahi rehta hai: sirf pods ki get aur list.',
      'API RoleBinding badal deti hai. Reporter ka agla call allowed hoga.',
      '"no" aana chahiye. Report ko Secrets nahi chahiye, isliye woh band rehne chahiye.',
      '"report ok" ka matlab reporter ko pods ki list mil gayi.'],
    hints: ['Log ka 403 kehta hai ki permission nahi hai. auth can-i --as se reporter ki permission poochho. Phir RoleBinding ka Subjects hissa padho.',
      'ServiceAccount ka poora naam namespace ke saath hota hai: system:serviceaccount:payments:reporter. RoleBinding ka subject default/reporter ko permission de raha hai, payments/reporter ko nahi.'],
    cause: 'RoleBinding ek purane setup se copy hui thi. Subject mein namespace default reh gaya. Kubernetes ke liye default/reporter aur payments/reporter do alag ServiceAccounts hain. Isliye asli reporter ko pods ki list nahi mili.',
    successText: 'Reporter ko pods ki list mil gayi. Secrets abhi bhi band hain.<br>Agli baar: 403 dikhe toh pehle <code>auth can-i --as</code> chalao, phir RoleBinding ke subject ka namespace padho.',
  });

  // ───────────────────────── 19. inc-hpa-unknown ─────────────────────────
  const hpaFile = 'pay-api.yaml';
  const hpaSource = `apiVersion: apps/v1
kind: Deployment
metadata:
  name: pay-api
  namespace: payments
spec:
  replicas: 1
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
        image: busybox:1.36
        command:
        - sh
        - -c
        - mkdir -p /www && echo ok > /www/health && exec httpd -f -p 8080 -h /www
        resources:
          requests:
            cpu: 100m
      - name: log-agent
        image: busybox:1.36
        command:
        - sh
        - -c
        - while true; do sleep 10; done
`;
  const waitHpaSource = `#!/bin/sh
# HPA naye Pod ki CPU reading ka intezaar karta hai.
# metrics-server har ~15 second mein padhta hai. HPA bhi har 15 second mein jaanchta hai.
echo "90 second ruk rahe hain..."
sleep 90
kubectl get hpa pay-api
`;
  const HPA_KIND = '(?:hpa|horizontalpodautoscalers?(?:\\.autoscaling)?)';
  const NO_METRICS = 'failed to get cpu utilization: unable to get metrics for resource cpu: no metrics returned from resource metrics API';
  const UNREADY = 'failed to get cpu utilization: did not receive metrics for targeted pods (pods might be unready)';
  const missingMsg = (ctr, podName) => `failed to get cpu utilization: missing request for cpu in container ${ctr} of Pod ${podName}`;
  const computeMsg = msg => 'invalid metrics (1 invalid out of 1), first error is: failed to get cpu resource metric value: ' + msg;
  // kubectl ki umar: 2 minute tak seconds, 10 minute tak "3m8s", phir minutes.
  const age = sec => sec < 120 ? sec + 's' : sec < 600 ? Math.floor(sec / 60) + 'm' + (sec % 60 ? sec % 60 + 's' : '') : Math.floor(sec / 60) + 'm';
  const hpaCtrs = c => podSpec(c.manifest).containers || [];
  const hasCpu = ctr => ctr.resources?.requests?.cpu != null || ctr.resources?.limits?.cpu != null;
  const missingCtr = c => hpaCtrs(c).find(ctr => !hasCpu(ctr));
  // Fix tabhi maana jaata hai jab template badalne ke BAAD HPA ne nayi reading li ho.
  const hpaHealthy = c => ['pay-api', 'log-agent'].every(n => hpaCtrs(c).some(x => x.name === n)) && !missingCtr(c) && c.status.ok && c.status.t > (c.changedAt ?? -1);
  const hpaTplKey = c => JSON.stringify(podSpec(c.manifest)) + '|' + c.restarts;
  function hpaPod(c) {
    if (hpaTplKey(c) === c.firstKey) return 'pay-api-646df6d655-kk79w';
    const rs = 'pay-api-' + rsHash(hpaTplKey(c));
    return rs + '-' + podSuffix(rs);
  }
  function hpaEvent(c, msg) {
    for (const [reason, text] of [['FailedGetResourceMetric', msg], ['FailedComputeMetricsReplicas', computeMsg(msg)]]) {
      const e = c.events.find(x => x.reason === reason && x.msg === text);
      if (e) { e.last = c.t; e.count++; } else c.events.push({ reason, msg: text, first: c.t, last: c.t, count: 1 });
    }
  }
  // Template badla: naya Pod. HPA ka status agle 15-second ke chakkar tak purana rehta hai.
  function hpaTemplate(s) { const c = s.cluster; c.t += 5; c.changedAt = c.t; c.pod = hpaPod(c); c.pods = [{ name: c.pod }]; s.cluster.fixedAt = s.history.length; }
  // Intezaar: har 15 second HPA ek baar jaanchta hai.
  function hpaTick(c, seconds) {
    for (let i = 0; i < seconds / 15; i++) {
      c.t += 15;
      if (c.changedAt != null && c.t - c.changedAt <= 45) { c.status = { ok: false, msg: UNREADY }; hpaEvent(c, UNREADY); continue; }
      const miss = missingCtr(c);
      if (miss) { c.status = { ok: false, msg: missingMsg(miss.name, c.pod) }; hpaEvent(c, c.status.msg); }
      else c.status = { ok: true, t: c.t };
    }
  }
  function hpaGet(s) {
    const c = s.cluster, out = tbl([['NAME', 'REFERENCE', 'TARGETS', 'MINPODS', 'MAXPODS', 'REPLICAS', 'AGE'],
      ['pay-api', 'Deployment/pay-api', c.status.ok ? 'cpu: 0%/50%' : 'cpu: <unknown>/50%', c.min, c.max, 1, age(c.t)]]);
    if (!c.status.ok) record(s, 'unknown', out);
    else if (hpaHealthy(c)) record(s, 'pct', out);
    return out;
  }
  function hpaDescribe(s) {
    const c = s.cluster, pad = l => l.padEnd(55);
    const cond = c.status.ok
      ? [['AbleToScale', 'True', 'ScaleDownStabilized', 'recent recommendations were higher than current one, applying the highest recent recommendation'],
        ['ScalingActive', 'True', 'ValidMetricFound', 'the HPA was able to successfully calculate a replica count from cpu resource utilization (percentage of request)'],
        ['ScalingLimited', 'False', 'DesiredWithinRange', 'the desired count is within the acceptable range']]
      : [['AbleToScale', 'True', 'SucceededGetScale', "the HPA controller was able to get the target's current scale"],
        ['ScalingActive', 'False', 'FailedGetResourceMetric', 'the HPA was unable to compute the replica count: ' + c.status.msg]];
    const ev = c.events.slice().sort((a, b) => a.last - b.last).map(e => ['Warning', e.reason,
      age(c.t - e.last) + (e.count > 1 ? ` (x${e.count} over ${age(c.t - e.first)})` : ''), 'horizontal-pod-autoscaler', e.msg]);
    const out = [pad('Name:') + 'pay-api', pad('Namespace:') + 'payments', pad('Labels:') + '<none>', pad('Annotations:') + '<none>',
      pad('CreationTimestamp:') + 'Sat, 05 Dec 2026 18:33:15 +0000', pad('Reference:') + 'Deployment/pay-api', pad('Metrics:') + '( current / target )',
      pad('  resource cpu on pods  (as a percentage of request):') + (c.status.ok ? '0% (1m) / 50%' : '<unknown> / 50%'),
      pad('Min replicas:') + c.min, pad('Max replicas:') + c.max, pad('Deployment pods:') + (c.status.ok ? '1 current / 1 desired' : '1 current / 0 desired'),
      'Conditions:', describeTable([['Type', 'Status', 'Reason', 'Message'], ['----', '------', '------', '-------'], ...cond]),
      'Events:', describeTable([['Type', 'Reason', 'Age', 'From', 'Message'], ['----', '------', '----', '----', '-------'], ...ev])].join('\n');
    if (/missing request for cpu/.test(c.status.msg || '')) record(s, 'missing', out);
    return out;
  }
  function hpaTop(s, m) {
    const c = s.cluster, ctrs = hpaCtrs(c).slice().sort((a, b) => a.name.localeCompare(b.name));
    const use = { 'log-agent': '1m', 'pay-api': '0m' };
    const rows = [['POD', 'NAME', 'CPU(cores)', 'MEMORY(bytes)'], ...ctrs.map(x => [c.pod, x.name, use[x.name] || '0m', '0Mi'])];
    const w = [0, 1, 2, 3].map(i => Math.max(...rows.map(r => r[i].length)) + 3);
    const line = r => r.map((v, i) => v.padEnd(w[i])).join('');
    // Bina --containers: Pod ka jod (kind capture: pay-api 1m, 0Mi).
    if (!m[1]) { const pw = c.pod.length + 3; return 'NAME'.padEnd(pw) + 'CPU(cores)   MEMORY(bytes)   \n' + c.pod.padEnd(pw) + '1m'.padEnd(13) + '0Mi'.padEnd(16); }
    return record(s, 'top', rows.map(line).join('\n'));
  }
  function setResources(install) {
    return rule('set resources ' + dep + '[ /]pay-api (.+)', (s, m) => {
      const args = words(m[1]), doc = KG.cloneCluster(s.cluster.manifest), spec = podSpec(doc);
      const val = key => { const i = args.findIndex(a => a === key); return i >= 0 ? args[i + 1] : args.find(a => a.startsWith(key + '='))?.slice(key.length + 1); };
      const only = val('-c') ?? val('--containers');
      const targets = spec.containers.filter(x => only == null || only === '*' || only.split(',').includes(x.name));
      if (!targets.length) return bad(`error: unable to find container named ${only}`);
      for (const key of ['requests', 'limits']) {
        const text = val('--' + key);
        if (text == null) continue;
        for (const pair of text.split(',')) {
          const [k, v] = pair.split('=');
          for (const ctr of targets) { ctr.resources = ctr.resources || {}; ctr.resources[key] = { ...(ctr.resources[key] || {}), [k]: v }; }
        }
      }
      return install(s, doc, 'resource requirements updated');
    });
  }
  const hpaMission = mission({
    file: hpaFile, source: hpaSource, resource: 'deployment.apps', fileDesc: 'pay-api ki release file',
    goal: 'Sale ke liye HPA ko pay-api ki CPU padhni hai. log-agent sidecar bhi rehna chahiye. Release file pay-api.yaml hai. ./wait-hpa.sh HPA ki agli reading ka intezaar karta hai.',
    files: { 'wait-hpa.sh': { content: waitHpaSource, desc: 'HPA ki nayi reading aane tak ruko', apply: s => { hpaTick(s.cluster, 90); return '90 second ruk rahe hain...\n' + hpaGet(s); } } },
    cluster: { pods: [{ name: 'pay-api-646df6d655-kk79w' }], deployments: [{ name: 'pay-api' }], t: 76, min: 1, max: 4, restarts: 0, changedAt: null,
      status: { ok: false, msg: missingMsg('log-agent', 'pay-api-646df6d655-kk79w') },
      events: [{ reason: 'FailedGetResourceMetric', msg: NO_METRICS, first: 0, last: 15, count: 2 },
        { reason: 'FailedComputeMetricsReplicas', msg: computeMsg(NO_METRICS), first: 0, last: 15, count: 2 },
        { reason: 'FailedGetResourceMetric', msg: missingMsg('log-agent', 'pay-api-646df6d655-kk79w'), first: 30, last: 75, count: 4 },
        { reason: 'FailedComputeMetricsReplicas', msg: computeMsg(missingMsg('log-agent', 'pay-api-646df6d655-kk79w')), first: 30, last: 75, count: 4 }] },
    onInstall: s => hpaTemplate(s),
    reads: [
      rule('get ' + HPA_KIND + '(?:[ /]pay-api)?', hpaGet),
      rule('describe ' + HPA_KIND + '(?:[ /]pay-api)?', hpaDescribe),
      rule('top (?:pods?|po)( --containers)?', hpaTop),
      rule('get (?:pods?|po)(?: -o wide)?', s => tbl([['NAME', 'READY', 'STATUS', 'RESTARTS', 'AGE'], [s.cluster.pod, '2/2', 'Running', 0, age(s.cluster.t - (s.cluster.changedAt ?? 0))]])),
      // API khaali resources ko {} dikhati hai (kind capture: log-agent {}).
      objectRead(dep, 'pay-api', c => { const d = KG.cloneCluster(c.manifest); podSpec(d).containers.forEach(x => { x.resources = x.resources || {}; }); return d; }),
      objectRead(HPA_KIND, 'pay-api', c => ({ apiVersion: 'autoscaling/v2', kind: 'HorizontalPodAutoscaler', metadata: { name: 'pay-api', namespace: 'payments' },
        spec: { scaleTargetRef: { apiVersion: 'apps/v1', kind: 'Deployment', name: 'pay-api' }, minReplicas: c.min, maxReplicas: c.max,
          metrics: [{ type: 'Resource', resource: { name: 'cpu', target: { type: 'Utilization', averageUtilization: 50 } } }] } })),
    ],
    writes: install => [...resourceChanges(dep, 'pay-api', install), setResources(install),
      rule('rollout restart ' + dep + '[ /]pay-api', s => { s.cluster.restarts++; hpaTemplate(s); return 'deployment.apps/pay-api restarted'; }),
      rule('patch ' + HPA_KIND + '[ /]pay-api (.+)', (s, m) => {
        const args = words(m[1]), i = args.findIndex(a => a === '-p' || a === '--patch');
        let patch; try { patch = JSON.parse(i >= 0 ? args[i + 1] : args.find(a => /^(-p|--patch)=/.test(a)).replace(/^(-p|--patch)=/, '')); } catch { patch = null; }
        const keys = Object.keys(patch?.spec || {});
        if (!keys.length || keys.some(k => !['minReplicas', 'maxReplicas'].includes(k)) || keys.some(k => !Number.isInteger(patch.spec[k])))
          return bad('(simulator) Is mission mein HPA ka sirf minReplicas ya maxReplicas badalta hai: -p \'{"spec":{"maxReplicas":8}}\'');
        if (patch.spec.minReplicas != null) s.cluster.min = patch.spec.minReplicas;
        if (patch.spec.maxReplicas != null) s.cluster.max = patch.spec.maxReplicas;
        s.cluster.t += 5; s.cluster.fixedAt = s.history.length;
        return 'horizontalpodautoscaler.autoscaling/pay-api patched';
      })],
    tasks: [seen('HPA ki TARGETS column padho.', 'unknown'),
      seen('HPA ka ScalingActive message padho: CPU kyun nahi gini ja rahi.', 'missing'),
      after('Fix ke baad ./wait-hpa.sh chalao. HPA ko CPU ka percent dikhna chahiye.', 'pct', hpaHealthy)],
    solution: ['kubectl get hpa', 'kubectl describe hpa pay-api', 'kubectl top pod --containers',
      "kubectl get deploy pay-api -o jsonpath='{range .spec.template.spec.containers[*]}{.name}{\" \"}{.resources}{\"\\n\"}{end}'",
      'kubectl set resources deploy/pay-api -c log-agent --requests=cpu=10m', './wait-hpa.sh'],
    why: ['TARGETS mein &lt;unknown&gt; hai. HPA ko CPU ka percent mil hi nahi raha.',
      'ScalingActive False hai. Message kehta hai: log-agent container mein CPU request nahi hai.',
      'metrics-server dono containers ki CPU de raha hai. Reading aa rahi hai, percent nahi ban raha.',
      'pay-api ki request 100m hai. log-agent ki resources khaali hain.',
      'Percent = use ÷ request. HPA har container ki request maangta hai. log-agent ko chhoti request do.',
      'Naye Pod ki reading aane mein ~1 minute lagta hai. Phir TARGETS mein 0%/50% dikhta hai.'],
    hints: ['get hpa ki TARGETS column padho. Phir describe hpa mein ScalingActive ka message padho.',
      'HPA CPU ka percent Pod ke HAR container ki request se nikalta hai. log-agent sidecar mein CPU request hi nahi hai.'],
    cause: 'HPA CPU ka percent aise nikalta hai: Pod ka CPU use ÷ Pod ke saare containers ki CPU request. log-agent sidecar mein CPU request nahi thi. Isliye percent nahi bana, aur HPA ne scale nahi kiya.',
    successText: 'HPA ko CPU ka percent mil gaya. Ab load badhega toh pay-api scale hoga.<br>Agli baar: TARGETS mein &lt;unknown&gt; dikhe toh har container ki CPU request padho, sidecar ki bhi.',
  });
  hpaMission.cluster.firstKey = hpaTplKey(hpaMission.cluster);
  hpaMission.cluster.pod = 'pay-api-646df6d655-kk79w';

  // ───────────────────────── 17. inc-pdb-drain ─────────────────────────
  const drFile = 'ledger.yaml';
  const drSource = `apiVersion: apps/v1
kind: Deployment
metadata:
  name: ledger
  namespace: payments
spec:
  replicas: 1
  selector:
    matchLabels:
      app: ledger
  template:
    metadata:
      labels:
        app: ledger
    spec:
      containers:
      - name: ledger
        image: busybox:1.36
        command:
        - sh
        - -c
        - mkdir -p /www && echo saved > /www/receipt && httpd -f -p 8080 -h /www & trap "exit 0" TERM; wait
        readinessProbe:
          tcpSocket:
            port: 8080
          periodSeconds: 2
`;
  const W1 = 'gurukul-worker', W2 = 'gurukul-worker2';
  const PDB_KIND = '(?:pdb|poddisruptionbudgets?(?:\\.policy)?)';
  const DS_WARN = 'Warning: ignoring DaemonSet-managed Pods: kube-system/kindnet-nxc82, kube-system/kube-proxy-d8h4h';
  const DS_ERROR = ['error: unable to drain node "gurukul-worker" due to error: cannot delete DaemonSet-managed Pods (use --ignore-daemonsets to ignore): kube-system/kindnet-nxc82, kube-system/kube-proxy-d8h4h, continuing command...',
    'There are pending nodes to be drained:', ' gurukul-worker', 'cannot delete DaemonSet-managed Pods (use --ignore-daemonsets to ignore): kube-system/kindnet-nxc82, kube-system/kube-proxy-d8h4h'];
  const pdbBoth = p => 'The PodDisruptionBudget "ledger" is invalid: spec: Invalid value: ' + JSON.stringify({ MinAvailable: p.minAvailable, Selector: { matchLabels: { app: 'ledger' } },
    MaxUnavailable: p.maxUnavailable, UnhealthyPodEvictionPolicy: null }) + ': minAvailable and maxUnavailable cannot be both set';
  const drReplicas = c => c.manifest.spec?.replicas ?? 1;
  const drPdbOK = c => c.pdb && c.pdb.minAvailable === 1 && c.pdb.maxUnavailable == null;
  const drHealthy = c => drPdbOK(c) && drReplicas(c) >= 2;
  function drNewPod(c, node) {
    c.seq++;
    const ip = node === W1 ? '10.244.1.' + (164 + c.seq) : '10.244.2.' + (2 + c.seq);
    return { name: c.rs + '-' + podSuffix(c.rs + '#' + c.seq), node, ip, age: '2s' };
  }
  // Scheduler: ledger gurukul-worker ko pasand karta hai (preferred affinity). Cordon ho toh worker2.
  const drPlace = c => c.cordoned ? W2 : W1;
  function drScale(c) {
    const want = drReplicas(c);
    while (c.ledger.length < want) c.ledger.push(drNewPod(c, drPlace(c)));
    while (c.ledger.length > want) c.ledger.pop();
  }
  // Kitne Pods abhi nikal sakte hain (PDB ka ALLOWED DISRUPTIONS).
  function drAllowed(c) {
    const healthy = c.ledger.length, expected = drReplicas(c);
    if (!c.pdb) return Infinity;
    if (c.pdb.minAvailable != null) return Math.max(0, healthy - c.pdb.minAvailable);
    return Math.max(0, c.pdb.maxUnavailable - (expected - healthy));
  }
  function drNodes(c) {
    return tbl([['NAME', 'STATUS', 'ROLES', 'AGE', 'VERSION'], ['gurukul-control-plane', 'Ready', 'control-plane', '2d', 'v1.37.0'],
      [W1, c.cordoned ? 'Ready,SchedulingDisabled' : 'Ready', '<none>', '2d', 'v1.37.0'], [W2, 'Ready', '<none>', '2d', 'v1.37.0']]);
  }
  function drDrain(s, m) {
    const c = s.cluster, args = words(m[2] || ''), node = m[1];
    if (node !== W1) return bad('(simulator) Is mission mein platform team ko gurukul-worker chahiye.');
    const has = f => args.some(a => a === f || a.startsWith(f + '='));
    const tArg = args.find(a => a.startsWith('--timeout='))?.slice(10) ?? (args.includes('--timeout') ? args[args.indexOf('--timeout') + 1] : null);
    const timeout = tArg == null ? null : Number(/^(\d+)s?$/.exec(tArg)?.[1] ?? NaN);
    const out = [c.cordoned ? `node/${W1} already cordoned` : `node/${W1} cordoned`];
    c.cordoned = true;
    if (!has('--ignore-daemonsets')) return record(s, 'noDs', bad(out.concat(DS_ERROR).join('\n')));
    out.push(DS_WARN);
    const mine = c.ledger.filter(p => p.node === W1);
    if (has('--disable-eviction')) {
      for (const p of mine) out.push(`pod/${p.name} deleted`);
      c.ledger = c.ledger.filter(p => p.node !== W1);
      drScale(c);
      out.push(`node/${W1} drained`);
      s.cluster.fixedAt = s.history.length;
      return out.join('\n');
    }
    if (!mine.length) { out.push(`node/${W1} drained`); return drDone(s, out); }
    let allow = drAllowed(c);
    if (allow >= 1) {
      // Pehle round mein jitne allowed hain utne niklte hain. Baaki ko 5 second baad dobara koshish.
      const first = mine.slice(0, allow), wait = mine.slice(allow);
      mine.slice().reverse().forEach(p => out.push(`evicting pod payments/${p.name}`));
      wait.forEach(p => out.push(`error when evicting pods/"${p.name}" -n "payments" (will retry after 5s): Cannot evict pod as it would violate the pod's disruption budget.`));
      first.forEach(p => out.push(`pod/${p.name} evicted`));
      c.ledger = c.ledger.filter(p => !first.includes(p)); drScale(c);
      for (const p of wait) {
        out.push(`evicting pod payments/${p.name}`, `pod/${p.name} evicted`);
        c.ledger = c.ledger.filter(x => x !== p); drScale(c);
      }
      out.push(`node/${W1} drained`);
      return drDone(s, out);
    }
    // Budget 0: kubectl har 5 second dobara koshish karta hai. --timeout na ho toh hamesha.
    const p = mine[0], err = `error when evicting pods/"${p.name}" -n "payments" (will retry after 5s): Cannot evict pod as it would violate the pod's disruption budget.`;
    const rounds = timeout == null || Number.isNaN(timeout) ? 3 : Math.max(1, Math.floor(timeout / 5));
    for (let i = 0; i < rounds; i++) out.push(`evicting pod payments/${p.name}`, err);
    record(s, 'blocked', out.join('\n'));
    if (timeout == null || Number.isNaN(timeout))
      return out.join('\n') + '\n(simulator: asli kubectl yahan rukta rehta aur har 5 second koshish karta. --timeout=30s do.)';
    const gt = `error when evicting pods/"${p.name}" -n "payments": global timeout reached: ${timeout}s`;
    out.push(`evicting pod payments/${p.name}`, `There are pending pods in node "${W1}" when an error occurred: ${gt}`, `pod/${p.name}`,
      `error: unable to drain node "${W1}" due to error: ${gt}, continuing command...`, 'There are pending nodes to be drained:', ` ${W1}`, gt);
    return bad(out.join('\n'));
  }
  function drDone(s, out) {
    const c = s.cluster;
    if (drHealthy(c)) c.drainOK = s.history.length;
    return record(s, 'drained', out.join('\n'));
  }
  function drPods(c) {
    return tbl([['NAME', 'READY', 'STATUS', 'RESTARTS', 'AGE', 'IP', 'NODE', 'NOMINATED NODE', 'READINESS GATES'],
      ['client', '1/1', 'Running', 0, '6m', '10.244.2.2', W2, '<none>', '<none>'],
      ...c.ledger.map(p => [p.name, '1/1', 'Running', 0, p.age, p.ip, p.node, '<none>', '<none>'])]);
  }
  function drPdbGet(s) {
    const c = s.cluster;
    if (!c.pdb) return 'No resources found in payments namespace.';
    const a = drAllowed(c);
    return record(s, 'pdb', tbl([['NAME', 'MIN AVAILABLE', 'MAX UNAVAILABLE', 'ALLOWED DISRUPTIONS', 'AGE'],
      ['ledger', c.pdb.minAvailable ?? 'N/A', c.pdb.maxUnavailable ?? 'N/A', a, '6m']]));
  }
  function drPdbDescribe(s) {
    const c = s.cluster;
    if (!c.pdb) return notFound('poddisruptionbudgets.policy', 'ledger');
    const expected = drReplicas(c), desired = c.pdb.minAvailable ?? Math.max(0, expected - c.pdb.maxUnavailable);
    const w = c.pdb.minAvailable != null ? 16 : 18, row = (k, v) => k.padEnd(w) + v;
    return record(s, 'pdb', [row('Name:', 'ledger'), row('Namespace:', 'payments'),
      c.pdb.minAvailable != null ? row('Min available:', c.pdb.minAvailable) : row('Max unavailable:', c.pdb.maxUnavailable),
      row('Selector:', 'app=ledger'), 'Status:', '    Allowed disruptions:  ' + drAllowed(c), '    Current:              ' + c.ledger.length,
      '    Desired:              ' + desired, '    Total:                ' + expected, 'Events:                   <none>'].join('\n'));
  }
  const drMission = mission({
    file: drFile, source: drSource, resource: 'deployment.apps', fileDesc: 'ledger ki release file',
    goal: 'gurukul-worker ko kernel patch ke liye drain karo. Drain ke dauraan bhi ledger ka kam se kam 1 Pod chalna chahiye. Budget (PDB) mat badlo. Patch ke baad worker wapas chalu karo.',
    cluster: { pods: [], deployments: [{ name: 'ledger' }], rs: 'ledger-6d6b466cbb', seq: 0, cordoned: false, pdb: { minAvailable: 1 },
      ledger: [{ name: 'ledger-6d6b466cbb-7b7zb', node: W1, ip: '10.244.1.164', age: '6m' }], drainOK: null, uncordonAt: null, restarts: 0 },
    onInstall: s => drScale(s.cluster),
    reads: [
      rule('get (?:pods?|po)(?: -o wide)?', s => drPods(s.cluster)),
      rule('get (?:nodes?|no)', s => drNodes(s.cluster)),
      rule('get ' + PDB_KIND + '(?:[ /]ledger)?', drPdbGet),
      rule('describe ' + PDB_KIND + '(?:[ /]ledger)?', drPdbDescribe),
      objectRead(PDB_KIND, 'ledger', c => c.pdb ? { apiVersion: 'policy/v1', kind: 'PodDisruptionBudget', metadata: { name: 'ledger', namespace: 'payments' },
        spec: { ...c.pdb, selector: { matchLabels: { app: 'ledger' } } } } : null, s => record(s, 'pdb', 'yaml')),
      rule('get events --field-selector[ =]reason=EvictionBlocked', () => 'No resources found in payments namespace.'),
      rule('logs (\\S+)', (s, m) => /ledger/.test(m[1]) ? '' : notFound('pods', m[1].replace(/^(pod|deploy(?:ment)?)\//, ''))),
    ],
    writes: install => [...resourceChanges(dep, 'ledger', install),
      raw(/^kubectl drain (\S+)((?: \S+)*)$/, drDrain),
      raw(/^kubectl cordon (\S+)$/, (s, m) => { if (m[1] !== W1) return bad('(simulator) Is mission mein gurukul-worker hai.');
        const was = s.cluster.cordoned; s.cluster.cordoned = true; return `node/${W1} ${was ? 'already cordoned' : 'cordoned'}`; }),
      raw(/^kubectl uncordon (\S+)$/, (s, m) => { if (m[1] !== W1) return bad('(simulator) Is mission mein gurukul-worker hai.');
        const c = s.cluster, was = c.cordoned; c.cordoned = false; c.uncordonAt = s.history.length; return `node/${W1} ${was ? 'uncordoned' : 'already uncordoned'}`; }),
      rule('scale ' + dep + '[ /]ledger --replicas[ =](\\d+)', (s, m) => {
        const doc = KG.cloneCluster(s.cluster.manifest); doc.spec.replicas = Number(m[1]);
        const out = install(s, doc, 'scaled'); return out;
      }),
      rule('rollout restart ' + dep + '[ /]ledger', s => {
        const c = s.cluster; c.restarts++; c.rs = 'ledger-' + rsHash('ledger-restart-' + c.restarts); c.ledger = []; drScale(c);
        c.fixedAt = s.history.length; return 'deployment.apps/ledger restarted';
      }),
      rule('patch ' + PDB_KIND + '[ /]ledger (.+)', (s, m) => {
        const c = s.cluster, args = words(m[1]);
        if (!c.pdb) return notFound('poddisruptionbudgets.policy', 'ledger');
        const val = k => { const i = args.findIndex(a => a === k); return i >= 0 ? args[i + 1] : args.find(a => a.startsWith(k + '='))?.slice(k.length + 1); };
        let patch; try { patch = JSON.parse(val('-p') ?? val('--patch')); } catch { return bad('The request is invalid: the server rejected our request due to an error in our request'); }
        const next = { ...c.pdb };
        if ((val('--type') || 'strategic') === 'json') {
          for (const op of patch) {
            const key = (/^\/spec\/(minAvailable|maxUnavailable)$/.exec(op.path) || [])[1];
            if (!key) return bad('(simulator) Is mission mein PDB ka sirf minAvailable ya maxUnavailable badalta hai.');
            if (op.op === 'remove') delete next[key]; else next[key] = op.value;
          }
        } else for (const [k, v] of Object.entries(patch.spec || {})) {
          if (!['minAvailable', 'maxUnavailable'].includes(k)) return bad('(simulator) Is mission mein PDB ka sirf minAvailable ya maxUnavailable badalta hai.');
          if (v === null) delete next[k]; else next[k] = v;
        }
        if (next.minAvailable != null && next.maxUnavailable != null) return bad(pdbBoth(next));
        c.pdb = next; c.fixedAt = s.history.length;
        return 'poddisruptionbudget.policy/ledger patched';
      }),
      rule('delete ' + PDB_KIND + '[ /]ledger', s => {
        if (!s.cluster.pdb) return notFound('poddisruptionbudgets.policy', 'ledger');
        s.cluster.pdb = null; s.cluster.fixedAt = s.history.length;
        return 'poddisruptionbudget.policy "ledger" deleted from payments namespace';
      })],
    tasks: [seen('Drain ka output padho: kaunsa Pod nahi nikal raha aur kyun.', 'blocked'),
      seen('Ledger ka PodDisruptionBudget padho.', 'pdb'),
      { text: 'Drain poora karo. Budget minAvailable: 1 hi rehna chahiye.', check: s => drHealthy(s.cluster) && s.cluster.drainOK != null },
      { text: 'Patch ho gaya. gurukul-worker ko wapas chalu karo (uncordon).', check: s => drHealthy(s.cluster) && s.cluster.drainOK != null && s.cluster.uncordonAt > s.cluster.drainOK }],
    solution: ['kubectl drain gurukul-worker --ignore-daemonsets --delete-emptydir-data --timeout=15s', 'kubectl uncordon gurukul-worker',
      'kubectl get pdb', 'kubectl describe pdb ledger', 'kubectl scale deploy/ledger --replicas=2', 'kubectl get pdb',
      'kubectl drain gurukul-worker --ignore-daemonsets --delete-emptydir-data --timeout=90s', 'kubectl get pods -o wide', 'kubectl uncordon gurukul-worker'],
    why: ['Drain baar-baar ledger ka ek hi Pod nikalne ki koshish karta hai. Har baar "disruption budget" mana karta hai.',
      'Drain ruka, par worker cordon reh gaya. Pehle use wapas chalu karo, warna naya Pod wahan nahi aayega.',
      'ALLOWED DISRUPTIONS 0 hai. Abhi ek bhi ledger Pod nikala nahi ja sakta.',
      'Budget kehta hai: kam se kam 1 ledger Pod chalna chahiye. Ledger ka sirf 1 Pod hai.',
      'Doosra Pod aata hai. Budget wahi rehta hai, sirf Pods badhte hain.',
      'ALLOWED DISRUPTIONS ab 1 hai. Ek Pod nikal sakta hai.',
      'Drain pehla Pod nikalta hai. Naya Pod worker2 par aata hai. Phir doosra Pod nikalta hai.',
      'Dono ledger Pods ab gurukul-worker2 par hain. Ledger ek pal bhi band nahi hua.',
      'Drain worker ko cordon chhod deta hai. Patch ke baad uncordon karo.'],
    hints: ['Drain ke output mein "disruption budget" padho. Phir kubectl get pdb mein ALLOWED DISRUPTIONS dekho.',
      'Budget minAvailable: 1 hai aur ledger ka sirf 1 Pod hai. Ek bhi Pod nikla toh budget toot jaayega. Budget mat chhedo. Ledger ke Pods badhao.'],
    cause: 'Ledger ka sirf 1 Pod tha. Uska budget (PDB) kehta tha ki kam se kam 1 Pod chalna chahiye. Drain us Pod ko nikal nahi sakta tha, isliye baar-baar koshish karta raha.',
    successText: 'Worker drain hua, patch hua, aur wapas chalu hai. Ledger ek pal ke liye bhi band nahi hua.<br>Agli baar: drain atke toh <code>kubectl get pdb</code> ka ALLOWED DISRUPTIONS padho.',
  });

  // ───────────────────────── 18. inc-netpol-dns ─────────────────────────
  const npFile = 'notify-to-ledger.yaml';
  const npSource = `apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: notify-to-ledger
  namespace: payments
spec:
  podSelector:
    matchLabels:
      app: notify
  policyTypes:
  - Egress
  egress:
  - to:
    - podSelector:
        matchLabels:
          app: ledger
    ports:
    - protocol: TCP
      port: 8080
`;
  const NP_KIND = '(?:netpol|networkpolic(?:y|ies)(?:\\.networking\\.k8s\\.io)?)';
  const LEDGER_SVC = '10.96.5.252', LEDGER_POD = '10.244.2.242', ANALYTICS_POD = '10.244.1.163';
  const npNs = { payments: { 'kubernetes.io/metadata.name': 'payments' }, 'kube-system': { 'kubernetes.io/metadata.name': 'kube-system' } };
  // Notify kahan jaana chahta hai: Pod ke labels, namespace, port aur naam wale ports (CoreDNS: dns, dns-tcp).
  const DEST = {
    dns: { ns: 'kube-system', labels: { 'k8s-app': 'kube-dns' }, ip: '10.244.0.3', names: { dns: ['UDP', 53], 'dns-tcp': ['TCP', 53] } },
    ledger: { ns: 'payments', labels: { app: 'ledger' }, ip: LEDGER_POD, names: {} },
    analytics: { ns: 'payments', labels: { app: 'analytics' }, ip: ANALYTICS_POD, names: {} },
    outside: { ns: null, labels: null, ip: '1.1.1.1', names: {} },
  };
  const selects = (sel, labels) => sel != null && labels != null && Object.entries(sel.matchLabels || {}).every(([k, v]) => labels[k] === v) &&
    (sel.matchExpressions || []).every(e => e.operator === 'In' ? e.values?.includes(labels[e.key]) : e.operator === 'NotIn' ? !e.values?.includes(labels[e.key])
      : e.operator === 'Exists' ? labels[e.key] != null : e.operator === 'DoesNotExist' ? labels[e.key] == null : false);
  const ipNum = ip => ip.split('.').reduce((a, b) => a * 256 + Number(b), 0);
  const inCidr = (ip, cidr) => { const [base, bits] = cidr.split('/'); const size = 2 ** (32 - Number(bits)); return Math.floor(ipNum(ip) / size) === Math.floor(ipNum(base) / size); };
  function peerMatches(peer, d) {
    if (peer.ipBlock) return inCidr(d.ip, peer.ipBlock.cidr) && !(peer.ipBlock.except || []).some(x => inCidr(d.ip, x));
    if (!d.ns) return false;
    const nsOk = peer.namespaceSelector ? selects(peer.namespaceSelector, npNs[d.ns]) : d.ns === 'payments';
    return nsOk && (peer.podSelector ? selects(peer.podSelector, d.labels) : true);
  }
  const portMatches = (rule, d, proto, port) => !rule.ports?.length || rule.ports.some(p => (p.protocol || 'TCP') === proto &&
    (p.port == null || (typeof p.port === 'number' ? (p.endPort ? port >= p.port && port <= p.endPort : p.port === port)
      : (d.names[p.port] || [])[0] === proto && d.names[p.port][1] === port)));
  function npPolicies(c) {
    const out = [];
    if (c.deny) out.push({ metadata: { name: 'default-deny-egress' }, spec: { podSelector: {}, policyTypes: ['Egress'] } });
    if (!c.npDeleted) out.push(c.manifest);
    return out;
  }
  // NetworkPolicy ka rule: notify ko chunne wali policies ke rules ka jod. Koi policy na chune toh sab khula.
  function allowed(c, key, proto, port) {
    const d = DEST[key];
    const mine = npPolicies(c).filter(p => (p.spec.policyTypes || []).includes('Egress') && selects(p.spec.podSelector || {}, { app: 'notify' }));
    if (!mine.length) return true;
    return mine.some(p => (p.spec.egress || []).some(r => portMatches(r, d, proto, port) && (!r.to?.length || r.to.some(peer => peerMatches(peer, d)))));
  }
  const dnsOK = c => allowed(c, 'dns', 'UDP', 53);
  const receiptOK = c => dnsOK(c) && allowed(c, 'ledger', 'TCP', 8080);
  const npHealthy = c => receiptOK(c) && !allowed(c, 'analytics', 'TCP', 8080);
  const LOG_BAD = "send failed: wget: bad address 'ledger:8080'", LOG_TIMEOUT = 'send failed: wget: download timed out', LOG_SENT = 'receipt sent';
  function npSync(c) { const line = receiptOK(c) ? LOG_SENT : dnsOK(c) ? LOG_TIMEOUT : LOG_BAD; c.log.push(line, line); }
  function npWrite(s, text) { npSync(s.cluster); s.cluster.fixedAt = s.history.length; return text; }
  const fmtSel = sel => { const parts = [...Object.entries(sel?.matchLabels || {}).sort().map(([k, v]) => k + '=' + v),
    ...(sel?.matchExpressions || []).map(e => e.key + (e.operator === 'Exists' ? '' : e.operator === 'DoesNotExist' ? '' : ' ' + e.operator.toLowerCase() + ' (' + (e.values || []).join(',') + ')'))];
    return parts.length ? parts.join(',') : '<none>'; };
  function npDescribe(p) {
    const types = p.spec.policyTypes || [], sel = fmtSel(p.spec.podSelector);
    const lines = ['Name:         ' + p.metadata.name, 'Namespace:    payments', 'Created on:   2026-12-05 18:31:15 +0000 UTC', 'Labels:       <none>', 'Annotations:  <none>', 'Spec:',
      '  PodSelector:     ' + (sel === '<none>' ? '<none> (Allowing the specific traffic to all pods in this namespace)' : sel)];
    lines.push(types.includes('Ingress') ? '  Allowing ingress traffic:\n    <none> (Selected pods are isolated for ingress connectivity)' : '  Not affecting ingress traffic');
    if (!types.includes('Egress')) lines.push('  Not affecting egress traffic');
    else {
      lines.push('  Allowing egress traffic:');
      const rules = p.spec.egress || [];
      if (!rules.length) lines.push('    <none> (Selected pods are isolated for egress connectivity)');
      rules.forEach((r, i) => {
        if (!r.ports?.length) lines.push('    To Port: <any> (traffic allowed to all ports)');
        else r.ports.forEach(x => lines.push(`    To Port: ${x.port == null ? '<any>' : x.port}${x.endPort ? '-' + x.endPort : ''}/${x.protocol || 'TCP'}`));
        if (!r.to?.length) lines.push('    To: <any> (traffic not restricted by destination)');
        else {
          lines.push('    To:');
          for (const t of r.to) {
            if (t.namespaceSelector) lines.push('      NamespaceSelector: ' + fmtSel(t.namespaceSelector));
            if (t.podSelector) lines.push('      PodSelector: ' + fmtSel(t.podSelector));
            if (t.ipBlock) lines.push('      IPBlock:', '        CIDR: ' + t.ipBlock.cidr, '        Except: ' + (t.ipBlock.except || []).join(', '));
          }
        }
        if (i < rules.length - 1) lines.push('    ----------');
      });
    }
    lines.push('  Policy Types: ' + types.join(', '));
    return lines.join('\n');
  }
  const DNS_TIMEOUT = ';; connection timed out; no servers could be reached\n\ncommand terminated with exit code 1';
  const WGET_TIMEOUT = 'wget: download timed out\ncommand terminated with exit code 1';
  function npExec(s, m) {
    const c = s.cluster, args = words(m[2]);
    if (!/^(?:deploy(?:ment)?\/notify|(?:pod\/)?notify-59bd54957c-84xgn)$/.test(m[1])) {
      if (/^(?:deploy(?:ment)?\/)?(?:ledger|analytics)/.test(m[1].replace(/^pod\//, ''))) return bad('(simulator: is mission mein notify ke andar se jaancho — kubectl exec deploy/notify -- ...)');
      return notFound('pods', m[1].replace(/^(pod|deploy(?:ment)?)\//, ''));
    }
    if (args[0] === 'cat' && args[1] === '/etc/resolv.conf') return 'search payments.svc.cluster.local svc.cluster.local cluster.local\nnameserver 10.96.0.10\noptions ndots:5';
    if (args[0] === 'nslookup' && args.length === 2) {
      if (!dnsOK(c)) return record(s, 'dns', bad(DNS_TIMEOUT));
      return NSLOOKUP[args[1]] || bad('(simulator) Is mission mein nslookup ledger ya nslookup ledger.payments.svc.cluster.local. chalao.');
    }
    if (args[0] === 'wget') {
      const url = args.find(a => /^https?:\/\//.test(a)); const u = url && /^https?:\/\/([^/:]+)(?::(\d+))?(\/\S*)?$/.exec(url);
      if (!u) return bad('(simulator) Is mission mein likho: wget -qO- -T 3 http://ledger:8080/receipt');
      const host = u[1], port = Number(u[2] || 80), path = u[3] || '/';
      const byName = { ledger: 'ledger', 'ledger.payments': 'ledger', 'ledger.payments.svc': 'ledger', 'ledger.payments.svc.cluster.local': 'ledger' };
      let key = byName[host];
      if (key && !dnsOK(c)) return bad(`wget: bad address '${host}${u[2] ? ':' + u[2] : ''}'\ncommand terminated with exit code 1`);
      if (!key) key = host === LEDGER_SVC || host === LEDGER_POD ? 'ledger' : host === ANALYTICS_POD ? 'analytics' : /^\d+\.\d+\.\d+\.\d+$/.test(host) ? 'outside' : null;
      if (!key) return bad('(simulator) Is mission mein ledger, ledger ka ClusterIP ya analytics ka Pod IP try karo.');
      if (!allowed(c, key, 'TCP', port)) return bad(WGET_TIMEOUT);
      if (key === 'ledger' && port === 8080 && path === '/receipt') { if (!dnsOK(c) && /^\d/.test(host)) record(s, 'dns', 'saved'); return 'saved'; }
      if (key === 'analytics' && port === 8080 && path === '/data') return 'data';
      return bad('(simulator) Is mission mein ledger par /receipt aur analytics par /data hai.');
    }
    return bad('(simulator: is mission mein nslookup, wget aur cat /etc/resolv.conf chalte hain)');
  }
  const NSLOOKUP = {
  'ledger': `Server:\t\t10.96.0.10\nAddress:\t10.96.0.10:53\n\nName:\tledger.payments.svc.cluster.local\nAddress: ${LEDGER_SVC}\n\n** server can't find ledger.cluster.local: NXDOMAIN\n\n** server can't find ledger.cluster.local: NXDOMAIN\n\n\n** server can't find ledger.svc.cluster.local: NXDOMAIN\n\n** server can't find ledger.svc.cluster.local: NXDOMAIN\n\ncommand terminated with exit code 1`,
    'ledger.payments.svc.cluster.local.': `Server:\t\t10.96.0.10\nAddress:\t10.96.0.10:53\n\nName:\tledger.payments.svc.cluster.local\nAddress: ${LEDGER_SVC}\n\n`,
  };
  const npMission = mission({
    file: npFile, source: npSource, resource: 'networkpolicy.networking.k8s.io', manageDeletion: true, fileDesc: 'notify ki egress policy',
    goal: 'Notify ki receipts phir se ledger tak pahunchao. Analytics tak notify ka raasta band rehna chahiye. Policy file notify-to-ledger.yaml hai.',
    cluster: { pods: [{ name: 'notify-59bd54957c-84xgn' }], deployments: [{ name: 'notify' }], deny: true, npDeleted: false,
      log: [LOG_SENT, LOG_BAD, LOG_BAD] },
    onInstall: s => { s.cluster.npDeleted = false; npWrite(s, ''); },
    reads: [
      rule('logs (\\S+)((?: --tail[ =]\\d+)*)', (s, m) => {
        if (!/^(?:deploy(?:ment)?\/notify|(?:pod\/)?notify-59bd54957c-84xgn)$/.test(m[1])) return notFound('pods', m[1].replace(/^(pod|deploy(?:ment)?)\//, ''));
        const out = tailOf(s.cluster.log.join('\n'), m), last = out.split('\n').pop();
        if (last === LOG_BAD) record(s, 'badaddr', out);
        if (last === LOG_SENT) record(s, 'sent', out);
        return out;
      }),
      rule('exec(?: -[it]+)* (\\S+) -- (.+)', npExec),
      rule('get (?:pods?|po)(?: -o wide)?', () => tbl([['NAME', 'READY', 'STATUS', 'RESTARTS', 'AGE', 'IP', 'NODE', 'NOMINATED NODE', 'READINESS GATES'],
        ['analytics', '1/1', 'Running', 0, '5m', ANALYTICS_POD, 'gurukul-worker', '<none>', '<none>'],
        ['ledger-5fc948565c-z5nvk', '1/1', 'Running', 0, '5m', LEDGER_POD, 'gurukul-worker2', '<none>', '<none>'],
        ['notify-59bd54957c-84xgn', '1/1', 'Running', 0, '5m', '10.244.2.243', 'gurukul-worker2', '<none>', '<none>']])),
      rule('get (?:svc|services?)(?:[ /]ledger)?', () => tbl([['NAME', 'TYPE', 'CLUSTER-IP', 'EXTERNAL-IP', 'PORT(S)', 'AGE'], ['ledger', 'ClusterIP', LEDGER_SVC, '<none>', '8080/TCP', '5m']])),
      rule('get ' + NP_KIND, s => { const list = npPolicies(s.cluster);
        return list.length ? tbl([['NAME', 'POD-SELECTOR', 'AGE'], ...list.map(p => [p.metadata.name, fmtSel(p.spec.podSelector), '5m'])]) : 'No resources found in payments namespace.'; }),
      rule('describe ' + NP_KIND + '(?:[ /](\\S+))?', (s, m) => {
        const list = npPolicies(s.cluster).filter(p => !m[1] || p.metadata.name === m[1]);
        if (!list.length) return m[1] ? notFound('networkpolicies.networking.k8s.io', m[1]) : 'No resources found in payments namespace.';
        const out = list.map(npDescribe).join('\n\n\n');
        if (/To Port: 8080\/TCP/.test(out)) record(s, 'policy', out);
        return out;
      }),
      objectRead(NP_KIND, 'notify-to-ledger', c => c.npDeleted ? null : c.manifest, s => record(s, 'policy', 'yaml')),
      raw(/^kubectl (?:-n|--namespace)[ =]kube-system get (?:pods?|po) (?:-l|--selector)[ =]k8s-app=kube-dns --show-labels$/, () => `NAME                       READY   STATUS    RESTARTS   AGE   LABELS
coredns-559f6c778d-h5wdd   1/1     Running   0          2d    k8s-app=kube-dns,pod-template-hash=559f6c778d
coredns-559f6c778d-rwnmv   1/1     Running   0          2d    k8s-app=kube-dns,pod-template-hash=559f6c778d`),
      raw(/^kubectl get (?:ns|namespaces?) kube-system --show-labels$/, () => `NAME          STATUS   AGE   LABELS
kube-system   Active   2d    kubernetes.io/metadata.name=kube-system`),
    ],
    writes: install => [...resourceChanges(NP_KIND, 'notify-to-ledger', install),
      rule('delete ' + NP_KIND + ' (.+)', (s, m) => {
        const c = s.cluster, names = words(m[1]), out = [];
        for (const n of names) {
          if (n === 'default-deny-egress' && c.deny) c.deny = false;
          else if (n === 'notify-to-ledger' && !c.npDeleted) { c.npDeleted = true; c.deleted = true; }
          else { out.push(`Error from server (NotFound): networkpolicies.networking.k8s.io "${n}" not found`); continue; }
          out.push(`networkpolicy.networking.k8s.io "${n}" deleted from payments namespace`);
        }
        npWrite(s, '');
        return out.some(x => x.startsWith('Error')) ? bad(out.join('\n')) : out.join('\n');
      })],
    tasks: [seen('Notify ka log padho: receipt kyun fail ho rahi hai.', 'badaddr'),
      seen('Pata karo: dikkat DNS mein hai ya ledger ke raaste mein.', 'dns'),
      after('Fix ke baad notify ka naya log padho. Analytics band rehna chahiye.', 'sent', npHealthy)],
    solution: ['kubectl logs deploy/notify --tail=2', 'kubectl exec deploy/notify -- nslookup ledger.payments.svc.cluster.local.',
      'kubectl get svc ledger', `kubectl exec deploy/notify -- wget -qO- -T 3 http://${LEDGER_SVC}:8080/receipt`,
      'kubectl describe netpol notify-to-ledger',
      edit(npFile, '      port: 8080\n', '      port: 8080\n  - to:\n    - namespaceSelector:\n        matchLabels:\n          kubernetes.io/metadata.name: kube-system\n      podSelector:\n        matchLabels:\n          k8s-app: kube-dns\n    ports:\n    - protocol: UDP\n      port: 53\n    - protocol: TCP\n      port: 53\n'),
      'kubectl apply -f notify-to-ledger.yaml', `kubectl exec deploy/notify -- wget -qO- -T 3 http://${ANALYTICS_POD}:8080/data`,
      'kubectl logs deploy/notify --tail=2'],
    why: ['"bad address" ka matlab: wget ko ledger naam ka IP nahi mila. Yeh naam ki dikkat hai.',
      'DNS server tak sawaal pahuncha hi nahi. Jawab "connection timed out" hai.',
      'Ledger ka ClusterIP yahan se milta hai.',
      'IP se seedha call chal gayi. Matlab ledger ka raasta khula hai. Sirf DNS band hai.',
      'Policy sirf ledger:8080 ki taraf jaane deti hai. DNS (port 53) ka koi rule nahi hai.',
      'Naya rule: kube-system ke kube-dns Pods tak port 53, UDP aur TCP dono.',
      'Policy badal gayi. Notify ab naam ka IP pooch sakta hai.',
      'Analytics abhi bhi band hai. Fix ne sirf DNS khola, sab kuch nahi.',
      '"receipt sent" ka matlab naam mila aur ledger tak call pahunchi.'],
    hints: ['Log mein "bad address" hai. Notify se ledger ka naam nslookup karo. Phir ledger ke ClusterIP par seedha wget karke dekho.',
      'Egress policy lagte hi har bahar jaane wala packet band ho jaata hai, DNS bhi. CoreDNS kube-system namespace mein hai. Policy mein uske liye port 53 (UDP aur TCP) ka rule chahiye.'],
    cause: 'Security team ne notify ke liye egress band kiya. Sirf ledger:8080 khula rakha. DNS ka port 53 bhool gaye. Notify ledger naam ka IP hi nahi pooch paaya, isliye receipts ruk gayi.',
    successText: 'Receipts phir se ja rahi hain. Analytics tak raasta abhi bhi band hai.<br>Agli baar: egress policy likho toh sabse pehle DNS ka rule likho.',
  });

  KG.registerLevels('incidents', [
    level({
      id: 'inc-pdb-drain', dir: '36-pdb-drain', icon: '🧯', title: 'Drain atka, worker patch nahi hua', badge: 'Drain Jaasoos', mission: drMission,
      story: 'Raat 2 baje platform team ko gurukul-worker par kernel patch lagana hai. Pehle us worker ko khaali karna hai: <code>kubectl drain</code>. Drain chala, par khatam hi nahi ho raha. Patch ki window 30 minute ki hai.',
      tools: '<code>kubectl drain</code> worker ko cordon karta hai, phir uske Pods ko ek-ek karke nikalta (evict karta) hai. PodDisruptionBudget (PDB) ek budget hai: kam se kam kitne Pods chalte rehne chahiye. <code>kubectl get pdb</code> ka ALLOWED DISRUPTIONS batata hai ki abhi kitne Pods nikal sakte hain.',
      objectives: ['Drain ka error padho aur PDB se milao.', 'Budget todhe bina drain poora karo.'],
      success: ['Main bata sakta hoon ki ALLOWED DISRUPTIONS 0 ka matlab kya hai.', 'Main drain ke baad worker ko wapas chalu karna nahi bhoolta.'],
      first: [
        question('Drain baar-baar "will retry after 5s" likh raha hai. Pehle kya padhoge?', ['Worker ka kernel aur system log', 'Ledger ka PodDisruptionBudget', 'kube-proxy ke Pods'], 1,
          ['Kernel abhi badla hi nahi. Drain Pods par atka hai.', 'Error mein "disruption budget" likha hai. Budget hi batayega ki Pod kyun nahi nikal raha.', 'kube-proxy DaemonSet hai. --ignore-daemonsets use chhod deta hai.']),
        question('Drain ke beech mein Ctrl+C dabaya. Worker ka kya haal hoga?', ['Cordon hi reh jaata hai', 'Apne aap uncordon hota hai', 'Worker restart ho jaata hai'], 0,
          ['Drain pehle cordon karta hai. Ruk jaaye toh cordon wahi rehta hai. Naye Pods wahan nahi aayenge.', 'Uncordon tumhe khud karna padta hai.', 'Drain worker ko restart nahi karta.'])],
      transfer: [
        question('PDB minAvailable: 2 hai. Deployment ke 2 replicas hain. ALLOWED DISRUPTIONS kitna?', ['0', '1', '2'], 0,
          ['2 chal rahe hain aur 2 chahiye. Ek bhi nahi nikal sakta.', '1 tab hota jab 3 Pods chal rahe hote.', '2 tab hota jab budget 0 hota.']),
        question('Teammate ne drain mein --disable-eviction laga diya. Drain chal gaya. Kya galat hua?', ['Kuch nahi, yahi sahi tareeka hai', 'Budget ko chhod kar Pod delete hua', 'DaemonSet Pods bhi hat gaye'], 1,
          ['Yeh flag PDB ko poori tarah chhod deta hai.', 'Eviction band karke drain seedha Pod delete karta hai. Budget ka check hua hi nahi, aur ledger band hua.', 'DaemonSet Pods --ignore-daemonsets se chhodte hain, is flag se nahi.'])],
      interview: [
        question('2 replicas ke baad bhi drain mein 1 request fail hui. Kyun?', ['PDB ne galat Pod nikala', 'Endpoint hatne mein der lagti hai', 'Doosra Pod bhi usi waqt band ho gaya'], 1,
          ['PDB ne ek-ek karke hi nikala.', 'Pod band hua, par kuch clients tak "Pod gaya" ki khabar thodi der se pahunchi. preStop mein chhota sleep isse bachata hai.', 'Doosra Pod chal raha tha. Budget ne yahi pakka kiya.']),
        question('Har team PDB mein maxUnavailable: 0 laga de toh kya hoga?', ['Upgrades aur drains atak jaayenge', 'Cluster ka CPU aur memory bach jaayega', 'Pods tez start honge'], 0,
          ['Budget kabhi ek bhi Pod nikalne nahi dega. Har drain atakega.', 'PDB CPU nahi bachata.', 'PDB start time nahi badalta.']),
        question('Drain se pehle kaunsa check sabse kaam ka hai?', ['kubectl top nodes', 'kubectl get pdb -A', 'kubectl get events -A'], 1,
          ['CPU se drain ka budget nahi dikhta.', 'Har namespace ka ALLOWED DISRUPTIONS dekho. 0 wale budgets drain rokenge.', 'Events purani baatein dikhate hain. Budget ka abhi ka haal nahi.'])],
      cards: [['ALLOWED DISRUPTIONS 0 matlab?', 'Abhi ek bhi Pod nahi nikal sakta. Drain atkega.'],
        ['Drain ke baad kya bhoolna nahi?', 'kubectl uncordon. Drain worker ko cordon chhod deta hai.'],
        ['1 replica + minAvailable: 1 ka fix?', 'Budget mat chhedo. Replicas badhao, phir drain karo.']],
      practice: 'Drain chalao aur atakne do. get pdb padho. Ledger ke Pods badhao. Drain poora karo. Phir uncordon.',
    }),
    level({
      id: 'inc-netpol-dns', dir: '37-netpol-dns', icon: '🧱', title: 'Policy lagi, receipts gayab', badge: 'Policy Jaasoos', mission: npMission,
      story: 'Security team ne namespace <code>payments</code> mein naya egress rule lagaya: koi Pod bahar sirf wahin jaaye jahan zaroori hai. Notify ke liye ek policy bani: sirf ledger:8080 tak jaane do. Policy lagte hi SMS receipts band ho gayi.',
      tools: 'NetworkPolicy ek firewall jaisi hai. Kisi Pod par egress policy lagi, toh uska har bahar jaane wala packet band hai. Sirf policy ke rules wala raasta khulta hai. <code>kubectl describe netpol</code> rules ko seedhi bhasha mein dikhata hai. <code>kubectl exec deploy/notify -- nslookup NAAM</code> Pod ke andar se DNS poochta hai.',
      objectives: ['Naam ki dikkat aur raaste ki dikkat alag karo.', 'Policy mein sirf zaroori raasta kholo.'],
      success: ['Main bata sakta hoon ki egress policy DNS ko bhi kyun rokti hai.', 'Main policy hataye bina receipts chala sakta hoon.'],
      first: [
        question('Log mein "bad address ledger:8080" hai. Iska matlab kya hai?', ['Ledger ka port galat hai', 'Ledger naam ka IP nahi mila', 'Ledger ne request mana ki'], 1,
          ['Port galat hota toh connection error aata.', '"bad address" busybox ka DNS error hai. Naam se IP hi nahi bana.', 'Request ledger tak pahunchi hi nahi.']),
        question('Naam ki dikkat hai ya raaste ki? Kaunsa test do mein se ek ko hata dega?', ['Ledger ke ClusterIP par wget', 'Ledger ka Pod restart karna', 'Notify ki image badalna'], 0,
          ['IP par call chali toh raasta khula hai. Sirf naam (DNS) ki dikkat hai.', 'Restart se policy nahi badalti.', 'Image badalne se policy nahi badalti.'])],
      transfer: [
        question('DNS rule mein sirf podSelector k8s-app: kube-dns likha. Phir bhi DNS band. Kyun?', ['DNS ke liye UDP nahi, TCP chahiye tha', 'Selector payments mein dhoondhta hai', 'CoreDNS ka label galat hai'], 1,
          ['DNS zyada tar UDP 53 use karta hai.', 'namespaceSelector na ho toh podSelector policy ke apne namespace mein dhoondhta hai. CoreDNS kube-system mein hai.', 'Label sahi hai: k8s-app=kube-dns.']),
        question('Teammate ne sirf default-deny-egress delete kiya. Receipts phir bhi band. Kyun?', ['Notify ki apni policy bhi egress rokti hai', 'Policy delete hone mein ek ghanta lagta hai', 'Default-deny phir se ban jaata hai'], 0,
          ['notify-to-ledger bhi notify ko chunti hai. Uske rules ke bahar sab band hai, DNS bhi.', 'Policy turant hat jaati hai.', 'Koi use dobara nahi banata.'])],
      interview: [
        question('Dono policies delete kar di. Receipts chal padi. Isme khatra kya hai?', ['Notify ab kahin bhi jaa sakta hai', 'Ledger ke saare jawab slow ho jaayenge', 'DNS cache bhar jaayega'], 0,
          ['Analytics jaise andar ke systems tak bhi raasta khul gaya. Security ka kaam bekaar.', 'Policy hatane se ledger slow nahi hota.', 'Policy ka DNS cache se lena-dena nahi.']),
        question('DNS rule mein sirf UDP 53 khola, TCP nahi. Kab dikkat aayegi?', ['Kabhi nahi, DNS sirf UDP hai', 'Bade DNS jawab par', 'Har pehli request par'], 1,
          ['Bada jawab UDP mein na aaye toh DNS TCP par dobara poochta hai.', 'Bade jawab (bahut records) TCP par aate hain. TCP 53 bhi kholo.', 'Chhote jawab UDP par theek chalte hain.']),
        question('Egress policy likhne se pehle kya pakka karoge?', ['Har Pod ka CPU use', 'App kis naam aur port par jaata hai', 'Node ka kernel aur OS ka version kya hai'], 1,
          ['CPU se egress ke raaste nahi dikhte.', 'App ke saare raaste likho: DNS, database, API. Jo chhoota woh band ho jaayega.', 'Kernel se policy ke rules nahi bante.'])],
      cards: [['Egress policy aur DNS?', 'Egress band = DNS bhi band. kube-system ke kube-dns tak port 53 (UDP+TCP) kholo.'],
        ['podSelector bina namespaceSelector?', 'Sirf policy ke apne namespace ke Pods chunta hai.'],
        ['Naam ya raasta — kaise alag karein?', 'ClusterIP par seedha call karo. Chali toh dikkat DNS mein hai.']],
      practice: 'Notify ka log padho. nslookup aur ClusterIP par wget se dikkat alag karo. Policy mein DNS ka rule jodo. Analytics band rehna chahiye.',
    }),
    level({
      id: 'inc-hpa-unknown', dir: '38-hpa-unknown', icon: '📈', title: 'Sale ka din, HPA so raha hai', badge: 'Autoscale Jaasoos', mission: hpaMission,
      story: 'Aaj ChaiPay ki badi sale hai. Pay-api par load badhne wala hai. Platform team ne HPA lagaya hai: CPU 50% se upar gayi toh Pods badhenge. Sale shuru hone wali hai. Par HPA abhi bhi 1 Pod par ruka hai, aur kisi ko pata nahi kyun.',
      tools: '<code>kubectl get hpa</code> ki TARGETS column abhi ka CPU percent aur target dikhati hai. <code>kubectl describe hpa</code> ke Conditions batate hain ki HPA kaam kar pa raha hai ya nahi. <code>kubectl top pod --containers</code> har container ki CPU dikhata hai. Yeh reading metrics-server se aati hai.',
      objectives: ['HPA ki TARGETS aur Conditions padho.', 'Samjho ki CPU ka percent kis request se banta hai.'],
      success: ['Main bata sakta hoon ki TARGETS mein unknown ka matlab kya hai.', 'Main sidecar hataye bina HPA chala sakta hoon.'],
      first: [
        question('HPA ki TARGETS mein cpu: unknown/50% hai. Pehle kya padhoge?', ['describe hpa ke Conditions', 'pay-api container ke logs', 'Node ki CPU graph aur load'], 0,
          ['Conditions mein HPA khud likhta hai ki woh CPU kyun nahi gin paa raha.', 'App ke logs mein HPA ki baat nahi hoti.', 'Node ki CPU se Pod ka percent nahi banta.']),
        question('HPA CPU ka percent kaise nikalta hai?', ['CPU use ÷ container ki CPU limit', 'CPU use ÷ Pod ki CPU request', 'CPU use ÷ node ki CPU'], 1,
          ['Utilization limit se nahi, request se nikalta hai.', 'Pod ka CPU use ÷ Pod ke saare containers ki CPU request. Isliye har container ki request chahiye.', 'Node ki CPU se HPA ka percent nahi banta.'])],
      transfer: [
        question('Pod mein 3 containers hain. Do ki CPU request hai, ek ki nahi. HPA kya karega?', ['Do containers se percent nikalega', 'Percent nahi banega, unknown rahega', 'Teesre ki request 0 maan lega'], 1,
          ['HPA Pod ke saare containers ki request jodta hai. Ek bhi kam ho toh jod nahi banta.', 'Ek container ki request missing hai. HPA percent nahi bana paata aur TARGETS unknown rehta hai.', 'HPA khud koi value nahi maanta. Woh error deta hai.']),
        question('Teammate ne maxReplicas 4 se 8 kar diya. Kya hoga?', ['HPA turant 8 Pods banayega', 'Kuch nahi, CPU abhi bhi unknown', 'HPA reset hokar theek ho jaayega'], 1,
          ['HPA ko CPU ka percent hi nahi mila. Woh kuch scale nahi karega.', 'maxReplicas sirf upar ki seema hai. Percent ki dikkat wahi hai.', 'Patch se HPA reset nahi hota. Request ki kami wahi rehti hai.'])],
      interview: [
        question('Sidecar ko CPU request dena kyun theek hai? Use hatana kyun nahi?', ['Sidecar ke bina HPA chalta hi nahi', 'Sidecar logs bhejta hai, woh bhi zaroori hai', 'Request dene se sidecar ka kaam tez chalta hai'], 1,
          ['HPA bina sidecar ke bhi chalta hai. Par logs kho jaayenge.', 'Sidecar ka apna kaam hai. Chhoti request do aur kaam chalne do.', 'Request se speed nahi badhti. Request scheduler aur HPA ke liye hai.']),
        question('metrics-server band hai. TARGETS mein kya dikhega?', ['cpu: 0%/50% dikhega', 'cpu: unknown/50% dikhega', 'HPA delete ho jaayega'], 1,
          ['0% tab dikhta hai jab reading aati hai aur load nahi hota.', 'Reading hi nahi aati. HPA percent nahi bana paata. Pehle kubectl top nodes se metrics-server jaancho.', 'HPA delete nahi hota. Woh bas scale nahi karta.']),
        question('Container par sirf CPU limit hai, request nahi. HPA ka kya hoga?', ['Percent banega, request = limit', 'Percent nahi banega kabhi', 'HPA limit ko 0 maan kar chalega'], 0,
          ['Request na likho aur limit likho, toh Kubernetes request ko limit ke barabar rakh deta hai.', 'Pod mein request limit se aa jaati hai. Isliye percent banta hai.', 'Limit hi request ban jaati hai, 0 nahi.'])],
      cards: [['TARGETS mein unknown kyun aata hai?', 'HPA ko percent nahi mila. describe hpa ka ScalingActive message padho.'],
        ['HPA CPU percent kaise nikalta hai?', 'Pod ka CPU use ÷ Pod ke HAR container ki CPU request.'],
        ['Sirf ek container ki CPU se scale karna hai?', 'HPA mein type: ContainerResource likho, saath mein container ka naam.']],
      practice: 'get hpa aur describe hpa padho. log-agent ko chhoti CPU request do. HPA mein CPU ka percent dikhna chahiye.',
    }),
    level({
      id: 'inc-rbac-subject', dir: '39-rbac-subject', icon: '🪪', title: 'Permission mili, par galat reporter ko', badge: 'RBAC Jaasoos', mission: rbMission,
      story: 'ChaiPay ka reporter app har 5 second mein namespace <code>payments</code> ke Pods ki list padhta hai. Is list se on-call team ki subah ki report banti hai. Kal raat RBAC ki file ek purane setup se copy hui. Aaj subah report khaali aayi.',
      tools: '<code>kubectl logs</code> app ka jawab dikhata hai. <code>kubectl auth can-i VERB RESOURCE --as=system:serviceaccount:NS:NAAM</code> poochta hai: kya yeh ServiceAccount yeh kaam kar sakta hai? Jawab sirf yes ya no aata hai. <code>kubectl describe rolebinding</code> dikhata hai ki Role kisko diya gaya hai.',
      objectives: ['403 ka matlab samjho aur auth can-i se permission poochho.', 'RoleBinding ka subject padho aur sirf zaroori permission do.'],
      success: ['Main bata sakta hoon ki ServiceAccount ka poora naam kya hota hai.', 'Main bina cluster-admin diye reporter ko chala sakta hoon.'],
      first: [
        question('Reporter ke log mein HTTP 403 hai. 403 ka matlab kya hai?', ['Server ne pehchana, par kaam mana kiya', 'Token galat hai, login hi nahi hua', 'API server tak request pahunchi hi nahi'], 0,
          ['403 Forbidden hai. API jaanti hai ki tum kaun ho, par yeh kaam allowed nahi.', 'Login fail ho toh 401 aata hai, 403 nahi.', 'Request na pahunche toh HTTP code hi nahi milta. Timeout ya connection error aata hai.']),
        question('Kaunsa command seedha batayega ki reporter pods list kar sakta hai ya nahi?', ['kubectl describe serviceaccount reporter', 'kubectl auth can-i list pods --as=…', 'kubectl get pods -o wide'], 1,
          ['ServiceAccount ke describe mein uski permissions nahi dikhti.', 'auth can-i API se wahi sawaal poochta hai jo app poochta hai. Jawab yes ya no.', 'Yeh tumhari permission se chalta hai, reporter ki nahi.'])],
      transfer: [
        question('RoleBinding namespace shop mein hai. Subject: ServiceAccount api, namespace khaali. Permission kise milegi?', ['Har namespace ke api ko', 'shop namespace ke api ko', 'Kisi ko nahi, error aayega'], 1,
          ['RoleBinding sirf apne namespace mein kaam karti hai.', 'Namespace khaali ho toh RoleBinding ka apna namespace maana jaata hai.', 'RoleBinding mein ServiceAccount ka namespace chhodna allowed hai.']),
        question('Kisi ne RoleBinding ka roleRef badalna chaha. API ne "field is immutable" bola. Ab kya karoge?', ['apply --force-conflicts se badlo', 'RoleBinding delete karke nayi banao', 'Role ka naam badal kar dekho'], 1,
          ['--force-conflicts field ke maalik ka jhagda suljhata hai. roleRef phir bhi nahi badalta.', 'roleRef ban jaane ke baad nahi badalta. Nayi RoleBinding banana hi raasta hai.', 'Role ka naam badalne se RoleBinding ka roleRef nahi badalta.'])],
      interview: [
        question('Teammate ne reporter ko cluster-admin de diya. Report chal gayi. Isme kya galat hai?', ['Reporter ab Secrets bhi padh sakta hai', 'cluster-admin se app slow ho jaata hai', 'cluster-admin sirf Users ke liye hai'], 0,
          ['Reporter ko sirf pods ki list chahiye. cluster-admin poore cluster ki chaabi hai. Token leak hua toh sab khatre mein.', 'Permission se app ki speed nahi badalti.', 'cluster-admin ServiceAccount ko bhi diya ja sakta hai. Isi liye yeh khatarnaak hai.']),
        question('Namespace ops ke ServiceAccount bot ko payments ke pods padhne hain. Kaise doge?', ['ops mein Role aur RoleBinding banao', 'payments mein RoleBinding, subject ops/bot', 'ClusterRoleBinding se bot ko poora view do'], 1,
          ['ops ki RoleBinding sirf ops namespace mein kaam karti hai.', 'RoleBinding payments mein banao. Subject mein bot aur namespace ops likho.', 'Yeh bot ko har namespace padhne deta hai. Zaroorat se zyada hai.']),
        question('auth can-i "yes" bolta hai. Par app ko abhi bhi 403 milta hai. Kya jaanchoge?', ['Node ki ghadi ka time sahi hai ya nahi', 'Pod kis ServiceAccount se chal raha hai', 'API server ka TLS certificate'], 1,
          ['Ghadi galat ho toh token ka error alag aata hai.', 'Shayad Pod kisi aur ServiceAccount se chal raha hai. spec.serviceAccountName padho.', 'Certificate galat ho toh TLS error aata hai, 403 nahi.'])],
      cards: [['403 aur 401 mein kya fark hai?', '401: API ne tumhe pehchana nahi. 403: pehchana, par yeh kaam allowed nahi.'],
        ['ServiceAccount ka username kya hota hai?', 'system:serviceaccount:NAMESPACE:NAAM. Namespace naam ka hissa hai.'],
        ['RoleBinding ka roleRef badalna hai. Kya karoge?', 'roleRef nahi badalta. RoleBinding delete karke nayi banao.']],
      practice: 'Reporter ka log padho. auth can-i se permission jaancho. RoleBinding ka subject theek karo. Secrets band rehne chahiye.',
    }),
  ]);
})();
