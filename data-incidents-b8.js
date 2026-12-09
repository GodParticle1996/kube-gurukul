/* 🚨 Prod Incidents — levels 29–32, real labs 48–51.
   Kind v1.37. Original transcripts: jobs/incidents/out/cap-b8 (out-w*, out-j*, out-r*, out-d, out-x, out-y, out-z, out-u), notes in out/kind-outputs-b8.md. */
(function () {
  const { level, question, edit, rule, record, seen, after, changed, words, bad, notFound, podSpec, podSuffix, rsHash, remote,
    describeDeploy, describePod, controllerMission, mission, resourceView, eventView, rolloutView, tabwrite, tailOf,
    podEvents, getEvents, eventsRule, describeTable, patchRule } = KG.incidentKit;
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

  // ───────────────────────── 29. inc-webhook-deadlock ─────────────────────────
  const whFile = 'policy-guard-webhook.yaml';
  const whSource = `# Security team ka webhook: jis namespace par chaipay.io/policy=enforced label hai,
# wahan har naya Pod policy-guard se poochh kar banta hai.
apiVersion: admissionregistration.k8s.io/v1
kind: ValidatingWebhookConfiguration
metadata:
  name: policy-guard
webhooks:
- name: policy-guard.chaipay.io
  admissionReviewVersions: ["v1"]
  sideEffects: None
  failurePolicy: Fail
  timeoutSeconds: 5
  namespaceSelector:
    matchLabels:
      chaipay.io/policy: enforced
  rules:
  - apiGroups: [""]
    apiVersions: ["v1"]
    operations: ["CREATE"]
    resources: ["pods"]
  clientConfig:
    service:
      namespace: platform
      name: policy-guard
      path: /validate
`;
  const WH_DRILL = `#!/usr/bin/env bash
# Platform team ki upgrade script jaisa: guard ke saare Pods band (0), phir naya (1).
kubectl -n platform scale deploy/policy-guard --replicas=0
kubectl -n platform wait --for=delete pod -l app=policy-guard --timeout=60s
kubectl -n platform scale deploy/policy-guard --replicas=1
kubectl -n platform rollout status deploy/policy-guard --timeout=60s
`;
  // kind out-w2 / out-w3 / out-x (cap48*): asli errors, RS aur Pod naam. CA ek lab ka throwaway certificate hai.
  const WH_CA = 'LS0tLS1CRUdJTiBDRVJUSUZJQ0FURS0tLS0tCk1JSURGVENDQWYyZ0F3SUJBZ0lVZXdaYmluUXZJbk5FeGdUT3Z2Z1Y0d3NZSTVVd0RRWUpLb1pJaHZjTkFRRUwKQlFBd0dqRVlNQllHQTFVRUF3d1BjRzlzYVdONUxXZDFZWEprTFdOaE1CNFhEVEkyTVRJd09UQXdOVGd4TUZvWApEVEkzTURFd09EQXdOVGd4TUZvd0dqRVlNQllHQTFVRUF3d1BjRzlzYVdONUxXZDFZWEprTFdOaE1JSUJJakFOCkJna3Foa2lHOXcwQkFRRUZBQU9DQVE4QU1JSUJDZ0tDQVFFQTBocE4wVXAxSFNNVXJHOERrRUVKeEFSRUFJcVcKVGo3bkZaZ0NMSkVycW5USWY3U2tRd1hPeGI4MVFqTDhkaHd2MlZha09obWh3NlpaamNpNmlINXFTR21KV0FpVApzSENXSHlSbE1mUkRPN2VNSGFoQmNjS01NcGtFeGNrM0lnL0dvYmd4UzRGNkJyTXYwQnc5L2tSa0h0UVJlelBYCkJ3YkxLN2VVMDZJa0hKZ1ZBeVJzRHFsUld3SU9xa2hQY3BvNzBHb3k0VkZYazhUZVF5a3E3OGZlQnIyaDJ4Y2oKSlE2ak1LTGFoTHFldU16U3g1clc0YmI4OGRqeVBKUnpnamlSTjVBYTF1K3BiUEVVSjdWWGFrbENEN0RnTTV3bQpTYURvdFN2V1RCUmZoUnppenRYaUhvaFBGdmlMRGZUUWtCTUVkV0lkbDJVT2JoNm5aNXdnSElQRlV3SURBUUFCCm8xTXdVVEFkQmdOVkhRNEVGZ1FVM3dpOENuQ2t4ZkJwcjg4NXhob1RCaUZ2SEp3d0h3WURWUjBqQkJnd0ZvQVUKM3dpOENuQ2t4ZkJwcjg4NXhob1RCaUZ2SEp3d0R3WURWUjBUQVFIL0JBVXdBd0VCL3pBTkJna3Foa2lHOXcwQgpBUXNGQUFPQ0FRRUFWNWNhdFBNUjhxTG1EMDFFS2xXVncwVWsremQyYmFSWUgrL0xmZlN4K3h5L2ttNGlwN0hlCkpBWklmSWxPT0lqNXNHK2h6czZuSUg4RHQyTlp1MG5tbDdXR0d0MDkyM2lOYUtMNFY0T0xKRUNBangySkRKQ28KekI3MDRFL24zQnBlekhpS3REOHhvLy9ZYXcxL2dMQXJXNjVNUXRsZFJIZUhjZkVoRkhBUmRYeXE2clZYeFlDWgp6dHBEeUlTOFNBMHQ5bXJKK1hrK2VDZ2JFV1dla0VybDhQdWtoV2o2cmlQZE5zODk4UmNjZlAyRG9YcXFyZjBKCnZRai9hUUM3ZlptcjhkMng4bkdBd0hiYzdUQ3RhUUpwdVMzZDF3ajBKNnRhSWFVRXpkaW55SGRMakdodXgvRGoKdWRNa0tmQnVpRHdaWTZORjlLV3Q0OTlMcFhnOVVkOTFydz09Ci0tLS0tRU5EIENFUlRJRklDQVRFLS0tLS0K';
  const WH_DOWN = 'Internal error occurred: failed calling webhook "policy-guard.chaipay.io": failed to call webhook: Post "https://policy-guard.platform.svc:443/validate?timeout=5s": dial tcp 10.96.181.5:443: connect: connection refused';
  const WH_DENY = 'admission webhook "policy-guard.chaipay.io" denied the request: policy-guard: har Pod par \'team\' label chahiye';
  const WH_G0 = 'policy-guard-d7ffb86f', WH_P1 = 'pay-api-55c4c68845', WH_P2 = 'pay-api-69f7484fb8';
  const WH_GUARD_LABELS = { app: 'policy-guard', team: 'platform' }, WH_PAY_LABELS = { app: 'pay-api', team: 'payments' };
  const whSelMatch = (sel, labels) => !sel || (Object.entries(sel.matchLabels || {}).every(([k, v]) => labels[k] === v) &&
    (sel.matchExpressions || []).every(e => { const has = e.key in labels, v = labels[e.key];
      return e.operator === 'In' ? has && e.values.includes(v) : e.operator === 'NotIn' ? !has || !e.values.includes(v) : e.operator === 'Exists' ? has : !has; }));
  const whHook = c => c.deleted ? null : c.manifest.webhooks?.[0];
  // Is namespace mein in labels wala naya Pod banega? 'allow' | 'deny' (guard ne mana kiya) | 'down' (guard band, failurePolicy Fail)
  function whCheck(c, ns, labels) {
    const w = whHook(c);
    if (!w || !whSelMatch(w.namespaceSelector, c.ns[ns]) || !whSelMatch(w.objectSelector, labels)) return 'allow';
    if (c.guard.pods.length) return labels.team ? 'allow' : 'deny';
    return w.failurePolicy === 'Ignore' ? 'allow' : 'down';
  }
  const whGuardFree = c => { const w = whHook(c); return !w || !whSelMatch(w.namespaceSelector, c.ns.platform) || !whSelMatch(w.objectSelector, WH_GUARD_LABELS); };
  function whReconcile(c) {
    const g = c.guard;
    if (g.pods.length > g.replicas) g.pods = g.pods.slice(0, g.replicas);
    if (g.pods.length < g.replicas) {
      if (whCheck(c, 'platform', WH_GUARD_LABELS) === 'allow') {
        while (g.pods.length < g.replicas) g.pods.push({ name: g.rs + '-' + (g.rs === 'policy-guard-7bfd6957f8' && !g.pods.length ? 'qc9rf' : podSuffix(g.rs + g.pods.length + c.history)), age: '14s' });
        g.failing = false;
      } else g.failing = true;
    }
    if (c.pay.want && whCheck(c, 'payments', WH_PAY_LABELS) === 'allow') { c.pay.live = c.pay.want; c.pay.want = null; c.pay.fresh = true; }
  }
  const whOK = c => { const w = whHook(c);
    return !!w && (w.failurePolicy ?? 'Fail') === 'Fail' && whCheck(c, 'payments', { run: 'probe' }) === 'deny' && whGuardFree(c) && c.guard.pods.length >= 1 && !c.pay.want && !whSelMatch(w.namespaceSelector, c.ns['kube-system']); };
  const whPayPods = c => c.pay.live === WH_P1
    ? [{ name: WH_P1 + '-24s9g', node: 'gurukul-worker', ip: '10.244.1.140', age: '3d4h' }, { name: WH_P1 + '-rlrxt', node: 'gurukul-worker2', ip: '10.244.2.196', age: '3d4h' }]
    : [{ name: WH_P2 + '-9nzkl', node: 'gurukul-worker2', ip: '10.244.2.201', age: '2s' }, { name: WH_P2 + '-dxrqh', node: 'gurukul-worker', ip: '10.244.1.143', age: '1s' }];
  const whRelease = v => ({ apiVersion: 'apps/v1', kind: 'Deployment', metadata: { name: 'pay-api', namespace: 'payments' },
    spec: { replicas: 2, selector: { matchLabels: { app: 'pay-api' } }, template: { metadata: { labels: WH_PAY_LABELS }, spec: { containers: [{ name: 'api', image: 'nginx:1.27-alpine', env: [{ name: 'RELEASE', value: v }] }] } } } });
  const whGuardDoc = () => ({ apiVersion: 'apps/v1', kind: 'Deployment', metadata: { name: 'policy-guard', namespace: 'platform' },
    spec: { replicas: 1, selector: { matchLabels: { app: 'policy-guard' } }, template: { metadata: { labels: WH_GUARD_LABELS }, spec: {
      containers: [{ name: 'guard', image: 'python:3.12-alpine', command: ['python', '/app/guard.py'], ports: [{ containerPort: 8443 }],
        readinessProbe: { tcpSocket: { port: 8443 }, periodSeconds: 2 }, volumeMounts: [{ name: 'code', mountPath: '/app' }, { name: 'tls', mountPath: '/tls' }] }],
      volumes: [{ name: 'code', configMap: { name: 'guard-code' } }, { name: 'tls', secret: { secretName: 'guard-tls' } }] } } } });
  const whFailed = (age, from) => ['Warning', 'FailedCreate', age, 'replicaset-controller', 'Error creating: ' + WH_DOWN];
  const whSeen = (s, out, key) => { if (/failed calling webhook/.test(out)) record(s, key, out); };
  const whNsLabels = (c, n) => Object.entries(c.ns[n] || { 'kubernetes.io/metadata.name': n }).sort().map(([k, v]) => k + '=' + v).join(',');
  const WH_NS_UID = { payments: '6c1f0e1a-58b2-4f0d-9a43-2b7c9e81d4a0', platform: '0b9e6d3c-7a14-4e5f-8c21-93f4a6b1e7d2', 'kube-system': 'e2a7c4b9-1f36-4d8e-b5a0-6c9d3e7f1a24', default: '9d4b2e6f-3c81-4a7e-9f05-1b8c6d2a4e93' };
  // Task 3: webhook ka selector AUR namespaces ke labels, dono dekhne chahiye.
  const whEvidence = (s, key) => { record(s, key); const e = s.cluster.evidence; if (e.vwcsel && e.nslabels) record(s, 'selector'); };
  const nsRows = c => ['default', 'kube-node-lease', 'kube-public', 'kube-system', 'local-path-storage', 'payments', 'platform'];
  // ---- payments namespace (prompt ka namespace) ----
  const whPayReads = [
    rule('get (?:pods?|po)( -o wide)?', (s, m) => tbl([['NAME', 'READY', 'STATUS', 'RESTARTS', 'AGE', ...(m[1] ? ['IP', 'NODE', 'NOMINATED NODE', 'READINESS GATES'] : [])],
      ...whPayPods(s.cluster).map(p => [p.name, '1/1', 'Running', 0, p.age, ...(m[1] ? [p.ip, p.node, '<none>', '<none>'] : [])])])),
    rule(`get ${dep}(?:[ /]pay-api)?`, s => { const w = s.cluster.pay.want;
      return tbl([['NAME', 'READY', 'UP-TO-DATE', 'AVAILABLE', 'AGE'], ['pay-api', '2/2', w ? 0 : 2, 2, '3d4h']]); }),
    rule('get (?:rs|replicasets?(?:\\.apps)?)', s => { const p = s.cluster.pay;
      return tbl([['NAME', 'DESIRED', 'CURRENT', 'READY', 'AGE'], [WH_P1, p.live === WH_P1 ? 2 : 0, p.live === WH_P1 ? 2 : 0, p.live === WH_P1 ? 2 : 0, '3d4h'],
        [WH_P2, p.want ? 1 : 2, p.want ? 0 : 2, p.want ? 0 : 2, '14m']]); }),
    rule('describe (?:rs|replicasets?(?:\\.apps)?)(?:[ /](pay-api-[\\w]+))?', (s, m) => {
      const p = s.cluster.pay, names = m[1] ? [m[1]] : [WH_P1, WH_P2];
      if (m[1] && ![WH_P1, WH_P2].includes(m[1])) return notFound('replicasets.apps', m[1]);
      const out = names.map(n => n === WH_P2
        ? describeRS(n, whRelease('v2'), { current: p.want ? 0 : 2, desired: p.want ? 1 : 2, ready: p.want ? 0 : 2, revision: 2, max: 3,
          failing: !!p.want, events: p.want ? [whFailed('3s (x41 over 14m)')] : [['Normal', 'SuccessfulCreate', '2s', 'replicaset-controller', 'Created pod: ' + WH_P2 + '-9nzkl'], ['Normal', 'SuccessfulCreate', '1s', 'replicaset-controller', 'Created pod: ' + WH_P2 + '-dxrqh']] })
        : describeRS(n, whRelease('v1'), { current: p.live === WH_P1 ? 2 : 0, desired: p.live === WH_P1 ? 2 : 0, ready: p.live === WH_P1 ? 2 : 0, revision: 1, max: 3,
          events: p.live === WH_P1 ? [] : [['Normal', 'SuccessfulDelete', '1s', 'replicaset-controller', 'Deleted pod: ' + WH_P1 + '-24s9g'], ['Normal', 'SuccessfulDelete', '1s', 'replicaset-controller', 'Deleted pod: ' + WH_P1 + '-rlrxt']] })).join('\n\n\n');
      whSeen(s, out, 'paystuck'); return out;
    }),
    rule(`describe ${dep}(?:[ /]pay-api)?`, s => { const p = s.cluster.pay, stuck = !!p.want;
      const out = describeDeploy(whRelease('v2'), { revision: 2, status: { updated: stuck ? 0 : 2, total: 2, available: 2, unavailable: stuck ? 1 : 0 },
        conditions: stuck ? [['Available', 'True', 'MinimumReplicasAvailable'], ['Progressing', 'True', 'NewReplicaSetCreated'], ['ReplicaFailure', 'True', 'FailedCreate']] : undefined,
        oldRS: stuck ? WH_P1 + ' (2/2 replicas created)' : WH_P1 + ' (0/0 replicas created)', newRS: WH_P2, newCount: stuck ? '0/1' : '2/2',
        events: [['Normal', 'ScalingReplicaSet', '3d4h', 'deployment-controller', `Scaled up replica set ${WH_P1} from 0 to 2`], ['Normal', 'ScalingReplicaSet', '14m', 'deployment-controller', `Scaled up replica set ${WH_P2} from 0 to 1`],
          ...(stuck ? [] : [['Normal', 'ScalingReplicaSet', '1s', 'deployment-controller', `Scaled down replica set ${WH_P1} from 2 to 1`], ['Normal', 'ScalingReplicaSet', '1s', 'deployment-controller', `Scaled up replica set ${WH_P2} from 1 to 2`],
            ['Normal', 'ScalingReplicaSet', '1s', 'deployment-controller', `Scaled down replica set ${WH_P1} from 1 to 0`]])] });
      return out; }),
    eventView(c => c.pay.want ? [['14m', 'Normal', 'ScalingReplicaSet', 'deployment/pay-api', `Scaled up replica set ${WH_P2} from 0 to 1`], ['3s', 'Warning', 'FailedCreate', 'replicaset/' + WH_P2, 'Error creating: ' + WH_DOWN]]
      : [['2s', 'Normal', 'SuccessfulCreate', 'replicaset/' + WH_P2, 'Created pod: ' + WH_P2 + '-9nzkl'], ['1s', 'Normal', 'SuccessfulCreate', 'replicaset/' + WH_P2, 'Created pod: ' + WH_P2 + '-dxrqh'],
        ['1s', 'Normal', 'ScalingReplicaSet', 'deployment/pay-api', `Scaled down replica set ${WH_P1} from 1 to 0`]], (s, out) => whSeen(s, out, 'paystuck')),
    rule(`rollout status ${dep}[ /]pay-api(?: (?:--watch(?:=false|=true)?|--timeout[ =][\\w.]+))*`, (s, m) => {
      const p = s.cluster.pay;
      if (p.want) { const l = 'Waiting for deployment "pay-api" rollout to finish: 0 out of 2 new replicas have been updated...'; return m[0].includes('--timeout') ? bad(l + '\nerror: timed out waiting for the condition') : l; }
      const fresh = p.fresh; p.fresh = false;
      const out = (fresh ? ['0 out of 2 new replicas have been updated...', '1 out of 2 new replicas have been updated...', '1 old replicas are pending termination...']
        .map(x => 'Waiting for deployment "pay-api" rollout to finish: ' + x).join('\n') + '\n' : '') + 'deployment "pay-api" successfully rolled out';
      if (whOK(s.cluster) && s.cluster.drilled > (s.cluster.fixedAt ?? Infinity)) record(s, 'done', out);
      return out;
    }),
    rule('logs (?:deploy(?:ment)?/pay-api|pay-api-[\\w-]+)', () => ''),
  ];
  // ---- platform namespace (-n platform aage ya peeche) ----
  const PLAT = /^kubectl (?:(?:-n|--namespace)[ =]platform (.+)|(.+?) (?:-n|--namespace)[ =]platform)$/;
  function whPlatform(s, rest) {
    const c = s.cluster, g = c.guard, x = re => rest.match(re);
    let m;
    if ((m = x(/^get (?:pods?|po)(?: -l app=policy-guard)?( -o wide)?$/))) {
      if (!g.pods.length) return 'No resources found in platform namespace.';
      return tbl([['NAME', 'READY', 'STATUS', 'RESTARTS', 'AGE', ...(m[1] ? ['IP', 'NODE', 'NOMINATED NODE', 'READINESS GATES'] : [])],
        ...g.pods.map((p, i) => [p.name, '1/1', 'Running', 0, p.age, ...(m[1] ? ['10.244.2.' + (190 + i), 'gurukul-worker2', '<none>', '<none>'] : [])])]);
    }
    if (x(/^get (?:deploy|deployments?(?:\.apps)?)(?:[ /]policy-guard)?$/))
      return tbl([['NAME', 'READY', 'UP-TO-DATE', 'AVAILABLE', 'AGE'], ['policy-guard', g.pods.length + '/' + g.replicas, g.pods.length, g.pods.length, '12d']]);
    if (x(/^get (?:rs|replicasets?(?:\.apps)?)$/))
      return tbl([['NAME', 'DESIRED', 'CURRENT', 'READY', 'AGE'], ...g.sets.map(n => n === g.rs ? [n, g.replicas, g.pods.length, g.pods.length, n === WH_G0 ? '12d' : '5s']
        : [n, g.failing && n === g.sets[g.sets.indexOf(g.rs) - 1] ? g.replicas : 0, 0, 0, '12d'])]);
    if ((m = x(/^describe (?:rs|replicasets?(?:\.apps)?)(?:[ /](policy-guard-[\w]+))?(?: -l app=policy-guard)?$/))) {
      if (m[1] && !g.sets.includes(m[1])) return notFound('replicasets.apps', m[1]);
      const out = (m[1] ? [m[1]] : [...g.sets].reverse()).map(n => describeRS(n, whGuardDoc(), { ns: 'platform', current: n === g.rs ? g.pods.length : 0, desired: n === g.rs ? g.replicas : 0, ready: n === g.rs ? g.pods.length : 0,
        revision: g.sets.indexOf(n) + 1, max: g.replicas + 1, failing: n === g.rs && g.failing,
        events: n === g.rs && g.failing ? [['Normal', 'SuccessfulCreate', '22m', 'replicaset-controller', 'Created pod: ' + WH_G0 + '-2lg7k'], ['Normal', 'SuccessfulDelete', '22m', 'replicaset-controller', 'Deleted pod: ' + WH_G0 + '-2lg7k'],
          whFailed('8s (x31 over 22m)')] : g.pods.map(p => ['Normal', 'SuccessfulCreate', p.age, 'replicaset-controller', 'Created pod: ' + p.name]) })).join('\n\n\n');
      whSeen(s, out, 'guardstuck'); return out;
    }
    if (x(/^describe (?:deploy|deployments?(?:\.apps)?)(?:[ /]policy-guard)?$/)) {
      const n = g.pods.length, out = describeDeploy(whGuardDoc(), { revision: g.sets.length, status: { updated: n, total: n, available: n, unavailable: g.replicas - n },
        conditions: g.failing ? [['Progressing', 'True', 'NewReplicaSetAvailable'], ['Available', 'False', 'MinimumReplicasUnavailable'], ['ReplicaFailure', 'True', 'FailedCreate']] : undefined,
        oldRS: g.sets.filter(r => r !== g.rs).map(r => r + ' (0/0 replicas created)').join(', ') || '<none>', newRS: g.rs, newCount: n + '/' + g.replicas,
        events: [['Normal', 'ScalingReplicaSet', '22m', 'deployment-controller', `Scaled down replica set ${WH_G0} from 1 to 0`], ['Normal', 'ScalingReplicaSet', '22m (x2 over 12d)', 'deployment-controller', `Scaled up replica set ${WH_G0} from 0 to 1`]] });
      return out.replace('Namespace:\tpayments', 'Namespace:\tplatform').replace(/Namespace:(\s+)payments/, 'Namespace:$1platform');
    }
    if (x(/^get (?:ev|events?)(?: --sort-by[ =]\S+)?$/)) {
      const out = g.failing ? tbl([['LAST SEEN', 'TYPE', 'REASON', 'OBJECT', 'MESSAGE'], ['22m', 'Normal', 'Killing', 'pod/' + WH_G0 + '-2lg7k', 'Stopping container guard'],
        ['22m', 'Normal', 'ScalingReplicaSet', 'deployment/policy-guard', `Scaled down replica set ${WH_G0} from 1 to 0`], ['22m', 'Normal', 'ScalingReplicaSet', 'deployment/policy-guard', `Scaled up replica set ${WH_G0} from 0 to 1`],
        ['8s', 'Warning', 'FailedCreate', 'replicaset/' + g.rs, 'Error creating: ' + WH_DOWN]])
        : tbl([['LAST SEEN', 'TYPE', 'REASON', 'OBJECT', 'MESSAGE'], ...g.pods.map(p => [p.age, 'Normal', 'Started', 'pod/' + p.name, 'Container started'])]);
      whSeen(s, out, 'guardstuck'); return out;
    }
    if (x(/^logs (?:deploy(?:ment)?\/policy-guard|policy-guard-[\w-]+)(?: --tail[ =]\d+)?$/))
      return g.pods.length ? 'policy-guard: 8443 par sun raha hoon' : bad('error: timed out waiting for the condition');
    if (x(/^get (?:svc|services?)(?:[ /]policy-guard)?$/)) return tbl([['NAME', 'TYPE', 'CLUSTER-IP', 'EXTERNAL-IP', 'PORT(S)', 'AGE'], ['policy-guard', 'ClusterIP', '10.96.181.5', '<none>', '443/TCP', '12d']]);
    if (x(/^get (?:endpoints|ep)$/))   // kind v1.37: v1 Endpoints par warning, phir purani table
      return 'Warning: v1 Endpoints is deprecated in v1.33+; use discovery.k8s.io/v1 EndpointSlice\n' + tbl([['NAME', 'ENDPOINTS', 'AGE'], ['policy-guard', g.pods.map((p, i) => '10.244.2.' + (190 + i) + ':8443').join(','), '12d']]);
    if (x(/^get endpointslices?(?:\.discovery\.k8s\.io)?$/))
      return tbl([['NAME', 'ADDRESSTYPE', 'PORTS', 'ENDPOINTS', 'AGE'], ['policy-guard-q7t6t', 'IPv4', g.pods.length ? '8443' : '<unset>', g.pods.length ? g.pods.map((p, i) => '10.244.2.' + (190 + i)).join(',') : '<unset>', '12d']]);
    if (x(/^describe (?:svc|services?)(?:[ /]policy-guard)?$/)) return `Name:                     policy-guard
Namespace:                platform
Labels:                   <none>
Annotations:              <none>
Selector:                 app=policy-guard
Type:                     ClusterIP
IP Family Policy:         SingleStack
IP Families:              IPv4
IP:                       10.96.181.5
IPs:                      10.96.181.5
Port:                     <unset>  443/TCP
TargetPort:               8443/TCP
Endpoints:                ${g.pods.map((p, i) => '10.244.2.' + (190 + i) + ':8443').join(',')}
Session Affinity:         None
Internal Traffic Policy:  Cluster
Events:                   <none>`;
    if (x(/^rollout status (?:deploy|deployments?(?:\.apps)?)[ /]policy-guard(?: --timeout[ =][\w.]+)?$/)) {
      if (!g.pods.length) { const l = 'Waiting for deployment "policy-guard" rollout to finish: 0 out of 1 new replicas have been updated...'; return /--timeout/.test(rest) ? bad(l + '\nerror: timed out waiting for the condition') : l; }
      return 'deployment "policy-guard" successfully rolled out';
    }
    if ((m = x(/^scale (?:deploy|deployments?(?:\.apps)?)[ /]policy-guard --replicas[ =](\d+)$/))) { g.replicas = Number(m[1]); if (!g.replicas) g.pods = []; whReconcile(c); changed(s); return 'deployment.apps/policy-guard scaled'; }
    if (x(/^rollout restart (?:deploy|deployments?(?:\.apps)?)[ /]policy-guard$/)) {
      const n = g.rs === WH_G0 ? 'policy-guard-7bfd6957f8' : 'policy-guard-' + rsHash(g.rs + c.history).slice(0, 10);
      if (!g.sets.includes(n)) g.sets.push(n); g.rs = n; g.pods = []; whReconcile(c); changed(s); return 'deployment.apps/policy-guard restarted';
    }
    if ((m = x(/^delete (?:pods?|po)(?: -l app=policy-guard|[ /](policy-guard-[\w-]+))$/))) {
      if (!g.pods.length) return m[1] ? notFound('pods', m[1]) : 'No resources found';
      const gone = m[1] ? g.pods.filter(p => p.name === m[1]) : g.pods; if (!gone.length) return notFound('pods', m[1]);
      g.pods = g.pods.filter(p => !gone.includes(p)); whReconcile(c); changed(s);
      return gone.map(p => `pod "${p.name}" deleted from platform namespace`).join('\n');
    }
    if ((m = x(/^run (\S+) --image[ =]\S+((?: -l \S+| --labels[ =]\S+| --restart[ =]\w+)*) --dry-run[ =]server(?: -- .+)?$/))) return whRun(c, 'platform', m);
    return null;
  }
  function whRun(c, ns, m) {
    const labels = { run: m[1] };
    for (const kv of ((m[2] || '').match(/(?:-l |--labels[ =])(\S+)/g) || []).flatMap(t => t.replace(/^(?:-l |--labels[ =])/, '').split(',')))
      { const [k, v] = kv.split('='); if (k) labels[k] = v ?? ''; }
    const r = whCheck(c, ns, labels);
    return r === 'allow' ? `pod/${m[1]} created (server dry run)` : r === 'deny' ? bad('Error from server: ' + WH_DENY) : bad('Error from server (InternalError): ' + WH_DOWN);
  }
  const whVwcYaml = c => {
    const doc = { apiVersion: 'admissionregistration.k8s.io/v1', kind: 'ValidatingWebhookConfiguration',
      metadata: { creationTimestamp: '2026-11-26T09:12:40Z', generation: c.gen, name: 'policy-guard', resourceVersion: String(579225 + c.gen), uid: '2f4132db-7ee7-430a-b94f-bfd48b71fb6d' },
      webhooks: (c.manifest.webhooks || []).map(w => ({ admissionReviewVersions: w.admissionReviewVersions, clientConfig: { caBundle: WH_CA, service: { ...w.clientConfig.service, port: 443 } },
        failurePolicy: w.failurePolicy ?? 'Fail', matchPolicy: 'Equivalent', name: w.name, namespaceSelector: w.namespaceSelector ?? {}, objectSelector: w.objectSelector ?? {},
        rules: (w.rules || []).map(r => ({ ...r, scope: '*' })), sideEffects: w.sideEffects, timeoutSeconds: w.timeoutSeconds ?? 10 })) };
    if (!doc.webhooks.length) delete doc.webhooks;   // API khaali list nahi rakhti (omitempty)
    return withApplied(KG.incidentKit.format(doc), c.applied);
  };
  function whSelDescribe(title, sel) {
    const L = ['  ' + title + ':'];
    if (sel?.matchExpressions?.length) { L.push('    Match Expressions:');
      for (const e of sel.matchExpressions) L.push('      Key:       ' + e.key, '      Operator:  ' + e.operator, ...(e.values?.length ? ['      Values:', ...e.values.map(v => '        ' + v)] : [])); }
    const ml = Object.entries(sel?.matchLabels || {});
    if (ml.length) { const w = Math.max(...ml.map(([k]) => k.length)) + 3; L.push('    Match Labels:', ...ml.map(([k, v]) => ('      ' + k + ':').padEnd(w + 6) + v)); }
    return L;
  }
  const whDescribe = c => { const w = c.manifest.webhooks?.[0];
    // kind out-z: webhooks: [] → Webhooks wala hissa hi nahi chhapta.
    if (!w) return ['Name:         policy-guard', 'Namespace:    ', 'Labels:       <none>', 'Annotations:  <none>', 'API Version:  admissionregistration.k8s.io/v1',
      'Kind:         ValidatingWebhookConfiguration', 'Metadata:', '  Creation Timestamp:  2026-11-26T09:12:40Z', '  Generation:          ' + c.gen, '  Resource Version:    ' + (579225 + c.gen),
      '  UID:                 2f4132db-7ee7-430a-b94f-bfd48b71fb6d', 'Events:                <none>'].join('\n');
    return ['Name:         policy-guard', 'Namespace:    ', 'Labels:       <none>', 'Annotations:  <none>', 'API Version:  admissionregistration.k8s.io/v1',
      'Kind:         ValidatingWebhookConfiguration', 'Metadata:', '  Creation Timestamp:  2026-11-26T09:12:40Z', '  Generation:          ' + c.gen, '  Resource Version:    ' + (579225 + c.gen),
      '  UID:                 2f4132db-7ee7-430a-b94f-bfd48b71fb6d', 'Webhooks:', '  Admission Review Versions:', '    v1', '  Client Config:', '    Ca Bundle:  ' + WH_CA, '    Service:',
      '      Name:        policy-guard', '      Namespace:   platform', '      Path:        /validate', '      Port:        443', '  Failure Policy:  ' + (w.failurePolicy ?? 'Fail'),
      '  Match Policy:    Equivalent', '  Name:            policy-guard.chaipay.io', ...whSelDescribe('Namespace Selector', w.namespaceSelector),
      ...(w.objectSelector && (w.objectSelector.matchLabels || w.objectSelector.matchExpressions) ? whSelDescribe('Object Selector', w.objectSelector) : ['  Object Selector:']),
      '  Rules:', '    API Groups:', '      ', '    API Versions:', '      v1', '    Operations:', '      CREATE', '    Resources:', '      pods', '    Scope:          *',
      '  Side Effects:     ' + w.sideEffects, '  Timeout Seconds:  ' + (w.timeoutSeconds ?? 10), 'Events:             <none>'].join('\n'); };
  const WH_VWC = '(?:validatingwebhookconfigurations?(?:\\.admissionregistration\\.k8s\\.io)?)';
  const whMission = mission({
    resource: 'validatingwebhookconfiguration.admissionregistration.k8s.io', file: whFile, source: whSource, fileDesc: 'Security team ka webhook (platform repo)', manageDeletion: true,
    cluster: { gen: 1, history: 0, drilled: -1, applied: KG.yaml.parse(whSource),
      ns: { payments: { 'chaipay.io/policy': 'enforced', 'kubernetes.io/metadata.name': 'payments' }, platform: { 'chaipay.io/policy': 'enforced', 'kubernetes.io/metadata.name': 'platform' },
        'kube-system': { 'kubernetes.io/metadata.name': 'kube-system' }, default: { 'kubernetes.io/metadata.name': 'default' } },
      guard: { replicas: 1, rs: WH_G0, sets: [WH_G0], pods: [], failing: true }, pay: { live: WH_P1, want: WH_P2 }, pods: [] },
    strict: true, strictTypes: 'pods?|po|deploy|deployments?(?:\\.apps)?|rs|replicasets?|ns|namespaces?|validatingwebhookconfigurations?|svc|services?|endpoints|ep|all',
    names: c => [...whPayPods(c).map(p => p.name), 'pay-api', 'policy-guard', WH_P1, WH_P2, 'payments', 'platform', 'kube-system', 'default'],
    // kind out-z: values ek list honi chahiye. Galti par asli (lamba) error, aur kuch nahi badalta.
    precheck: (s, doc) => {
      const bad = (doc.webhooks || []).some(w => [w.namespaceSelector, w.objectSelector].some(sel => (sel?.matchExpressions || []).some(e => e.values != null && !Array.isArray(e.values))));
      if (!bad) return '';
      const json = KG.incidentKit.goJSON({ ...doc, metadata: { annotations: {}, ...doc.metadata } }).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
      return 'The request is invalid: patch: Invalid value: "map[metadata:map[annotations:map[kubectl.kubernetes.io/last-applied-configuration:' + json + '\\n]]]": cannot restore slice from string';
    },
    onInstall: s => { s.cluster.gen++; s.cluster.history++; whReconcile(s.cluster); },
    files: { 'guard-upgrade.sh': { content: WH_DRILL, desc: 'Platform team ki upgrade script jaisa: guard ke saare Pods band, phir naya', apply: s => {
      const c = s.cluster, g = c.guard, old = g.pods[0]?.name;
      g.replicas = 0; g.pods = []; whReconcile(c); g.replicas = 1; c.history++; whReconcile(c);
      // kind: wait --for=delete -l ... jab koi Pod na ho → kuch nahi chhapta, exit 0.
      const out = ['deployment.apps/policy-guard scaled', ...(old ? [`pod/${old} condition met`] : []), 'deployment.apps/policy-guard scaled'];
      if (!g.pods.length) return bad(out.join('\n') + '\nWaiting for deployment "policy-guard" rollout to finish: 0 out of 1 new replicas have been updated...\nerror: timed out waiting for the condition');
      c.drilled = s.history.length;
      return out.join('\n') + '\nWaiting for deployment "policy-guard" rollout to finish: 0 of 1 updated replicas are available...\ndeployment "policy-guard" successfully rolled out';
    } } },
    reads: [
      { re: PLAT, out: (s, m) => { if (!m?.[1] && !m?.[2]) return ''; const r = whPlatform(s, m[1] || m[2]); return r ?? { unscripted: 'kubectl -n platform ' + (m[1] || m[2]).split(' ')[0] }; } },
      ...whPayReads,
      rule(`get ${WH_VWC}(?:[ /](policy-guard))?((?: -o[ =]?yaml| --output[ =]yaml)?)`, (s, m) => {
        const c = s.cluster;
        if (c.deleted) return m[1] ? bad('Error from server (NotFound): validatingwebhookconfigurations.admissionregistration.k8s.io "policy-guard" not found') : 'No resources found';
        if (m[2]) { const out = whVwcYaml(c); whEvidence(s, 'vwcsel'); return out; }
        return tbl([['NAME', 'WEBHOOKS', 'AGE'], ['policy-guard', (c.manifest.webhooks || []).length, '12d']]);
      }),
      rule(`describe ${WH_VWC}(?:[ /]policy-guard)?`, s => { const c = s.cluster;
        if (c.deleted) return bad('Error from server (NotFound): validatingwebhookconfigurations.admissionregistration.k8s.io "policy-guard" not found');
        const out = whDescribe(c); whEvidence(s, 'vwcsel'); return out; }),
      rule('get (?:ns|namespaces?)(?:[ /](payments|platform|kube-system|default))?( --show-labels)?', (s, m) => {
        const c = s.cluster, list = m[1] ? [m[1]] : nsRows(c), lab = n => whNsLabels(c, n);
        const age = n => n === 'payments' || n === 'platform' ? '41d' : '5d2h';
        const out = tbl([['NAME', 'STATUS', 'AGE', ...(m[2] ? ['LABELS'] : [])], ...list.map(n => [n, 'Active', age(n), ...(m[2] ? [lab(n)] : [])])]);
        if (m[2]) whEvidence(s, 'nslabels'); return out;
      }),
      rule('get (?:ns|namespaces?) -l chaipay\\.io/policy=enforced( --show-labels)?', (s, m) => {
        const c = s.cluster, list = nsRows(c).filter(n => c.ns[n]?.['chaipay.io/policy'] === 'enforced');
        if (!list.length) return 'No resources found';
        const out = tbl([['NAME', 'STATUS', 'AGE', ...(m[1] ? ['LABELS'] : [])], ...list.map(n => [n, 'Active', '41d', ...(m[1] ? [whNsLabels(c, n)] : [])])]);
        whEvidence(s, 'nslabels'); return out;
      }),
      rule('get (?:ns|namespaces?)[ /](payments|platform|kube-system|default) (?:-o[ =]?|--output[ =])yaml', (s, m) => {
        const c = s.cluster, l = c.ns[m[1]], out = KG.incidentKit.format({ apiVersion: 'v1', kind: 'Namespace', metadata: { creationTimestamp: m[1] === 'payments' || m[1] === 'platform' ? '2026-10-28T08:01:13Z' : '2026-12-03T19:40:02Z',
          labels: Object.fromEntries(Object.entries(l).sort()), name: m[1], resourceVersion: String({ payments: 571433, platform: 571434, 'kube-system': 4, default: 2 }[m[1]] + c.gen), uid: WH_NS_UID[m[1]] },
          spec: { finalizers: ['kubernetes'] }, status: { phase: 'Active' } });
        whEvidence(s, 'nslabels'); return out;
      }),
      rule('describe (?:ns|namespaces?)[ /](payments|platform|kube-system|default)', (s, m) => {
        const c = s.cluster, lab = Object.entries(c.ns[m[1]]).sort().map(([k, v]) => k + '=' + v);
        whEvidence(s, 'nslabels');
        return ['Name:         ' + m[1], 'Labels:       ' + lab.join('\n              '), 'Annotations:  <none>', 'Status:       Active', '', 'No resource quota.', '', 'No LimitRange resource.'].join('\n');
      }),
      rule('run (\\S+) --image[ =]\\S+((?: -l \\S+| --labels[ =]\\S+| --restart[ =]\\w+)*) --dry-run[ =]server(?: -- .+)?', (s, m) => whRun(s.cluster, 'payments', m)),
    ],
    writes: install => [
      patchRule(WH_VWC, 'policy-guard', install),
      rule(`delete ${WH_VWC}[ /]policy-guard`, s => { const c = s.cluster;
        if (c.deleted) return bad('Error from server (NotFound): validatingwebhookconfigurations.admissionregistration.k8s.io "policy-guard" not found');
        c.deleted = true; whReconcile(c); changed(s); return 'validatingwebhookconfiguration.admissionregistration.k8s.io "policy-guard" deleted'; }),
      // key kabhi '-' par khatam nahi hoti: "key-" = label hatao, "key=val" = lagao (kind out-z).
      rule('label (?:ns|namespaces?)[ /]?(payments|platform) ([A-Za-z0-9][\\w./-]*?)(?:=([\\w.-]*)|(-))( --overwrite)?', (s, m) => {
        const c = s.cluster, l = c.ns[m[1]], key = m[2], remove = m[4] === '-';
        // kind out-z: API yeh label wapas namespace ke naam par rakh deti hai, kubectl phir bhi "labeled" bolta hai.
        if (key === 'kubernetes.io/metadata.name') return m[3] === m[1] || remove || m[5] || !(key in l) ? `namespace/${m[1]} labeled` : bad(`error: '${key}' already has a value (${l[key]}), and --overwrite is false`);
        if (remove) { if (!(key in l)) return `label "${key}" not found.\nnamespace/${m[1]} not labeled`; delete l[key]; whReconcile(c); changed(s); return `namespace/${m[1]} unlabeled`; }
        if (l[key] === m[3]) return `namespace/${m[1]} not labeled`;
        if (key in l && !m[5]) return bad(`error: '${key}' already has a value (${l[key]}), and --overwrite is false`);
        l[key] = m[3] ?? ''; whReconcile(c); changed(s); return `namespace/${m[1]} labeled`;
      }),
      rule(`rollout restart ${dep}[ /]pay-api`, s => { whReconcile(s.cluster); return 'deployment.apps/pay-api restarted'; }),
    ],
    goal: 'pay-api ki v2 release poori karo, aur policy-guard wapas chalao. Policy payments par lagi rahe: guard band ho toh bhi payments mein bina jaanch Pod na bane (failurePolicy Fail). Aur agla guard upgrade phir se cluster na roke. File policy-guard-webhook.yaml hai.',
    tasks: [seen('pay-api ka naya Pod kyun nahi ban raha? Naye ReplicaSet ke Events padho.', 'paystuck'),
      seen('policy-guard khud kyun nahi chal raha? platform namespace mein uska ReplicaSet dekho.', 'guardstuck'),
      seen('Webhook kin namespaces ko jaanchta hai? Webhook ka selector aur namespaces ke labels padho.', 'selector'),
      after('Fix ke baad guard ka upgrade drill chalao (./guard-upgrade.sh), phir pay-api ka rollout status: dono chalne chahiye.', 'done', whOK)],
    solution: ['kubectl rollout status deploy/pay-api --timeout=10s', 'kubectl describe rs ' + WH_P2, 'kubectl -n platform get pods', 'kubectl -n platform describe rs',
      'kubectl describe validatingwebhookconfiguration policy-guard', 'kubectl get ns --show-labels',
      edit(whFile, '    matchLabels:\n      chaipay.io/policy: enforced\n', '    matchLabels:\n      chaipay.io/policy: enforced\n    matchExpressions:\n    - key: kubernetes.io/metadata.name\n      operator: NotIn\n      values: ["platform"]\n'),
      'kubectl apply -f policy-guard-webhook.yaml', 'kubectl -n platform get pods', './guard-upgrade.sh', 'kubectl rollout status deploy/pay-api'],
    why: ['pay-api ka rollout atka: 0 naye Pods.',
      'Naye ReplicaSet ke Events: FailedCreate. API ko Pod banane se pehle webhook "policy-guard" se poochhna tha, aur guard ka address "connection refused" de raha hai.',
      'platform namespace mein guard ka ek bhi Pod nahi.',
      'Guard ke apne ReplicaSet ka bhi wahi FailedCreate. Guard ka naya Pod bhi isi webhook se poochh kar banta hai. Guard band, toh guard ban nahi sakta.',
      'Webhook ka selector: jis namespace par chaipay.io/policy=enforced ho. failurePolicy Fail: guard na mile toh Pod mana.',
      'payments aur platform, dono par label hai. Kal raat security team ne har namespace par lagaya tha.',
      'Guard ka namespace webhook se bahar. kubernetes.io/metadata.name label Kubernetes khud har namespace par lagata hai, koi use badal nahi sakta.',
      'Naya selector laga.',
      'ReplicaSet ne dobara try kiya: guard ka Pod chal gaya. (Asli cluster mein, der se fail ho rahe ReplicaSet ke retry mein minute lag sakte hain. Jaldi chahiye toh kubectl rollout restart.)',
      'Drill: guard band, phir naya. Ab guard khud ko nahi rokta.',
      'Guard chala, toh pay-api ke naye Pods bhi ban gaye (team label ke saath). Release poori.'],
    hints: ['pay-api ke naye ReplicaSet ko describe karo: Events mein FailedCreate ka message padho. Phir guard ka haal dekho: kubectl -n platform get pods, aur uske ReplicaSet ke Events.',
      'Guard ka naya Pod bhi isi webhook se poochh kar banta hai, aur guard band hai. Guard ke apne namespace (platform) ko webhook ke namespaceSelector se bahar rakho: kubernetes.io/metadata.name NotIn [platform]. failurePolicy Fail hi rehne do.'],
    cause: 'Webhook 12 din se tha. Kal raat security team ne har namespace par chaipay.io/policy=enforced label lagaya, guard ke apne namespace platform par bhi. Raat 2 baje upgrade script ne guard ke saare Pods ek saath band kiye. Phir naya guard Pod banna tha. Par naya Pod banane se pehle API ko guard se poochhna tha, aur guard band tha. failurePolicy Fail ki wajah se API ne mana kar diya. Guard kabhi wapas nahi aaya, aur payments namespace mein bhi koi naya Pod nahi ban pa raha tha. (Normal rolling update mein purana guard chalta rehta, aur naya Pod ban jaata. Gol ghera tab banta hai jab guard ke saare Pods ek saath jaate hain.)',
    successText: 'Guard wapas hai, pay-api v2 chal raha hai, aur policy payments par abhi bhi lagi hai.<br>Agli baar: webhook ke apne namespace (aur kube-system) ko hamesha uske selector se bahar rakho. Warna webhook band hone par woh khud ko bhi wapas nahi la sakta.<br>Dhyaan: platform namespace mein ab policy nahi lagti. Wahan sirf guard chalao, aur RBAC se lock karo, taaki koi aur wahan Pod na bana sake.',
  });
  { const f = whMission.files[whFile], orig = f.apply;
    f.apply = (s, text, docs) => { const out = orig(s, text, docs); if (!/^error|invalid/i.test(out) && docs?.[0]) s.cluster.applied = KG.cloneCluster(docs[0]); return out; }; }
  // ───────────────────────── 30. inc-job-lost-logs ─────────────────────────
  const jbFile = 'ledger-migrate.yaml';
  const jbSource = `apiVersion: batch/v1
kind: Job
metadata:
  name: ledger-migrate
  namespace: payments
spec:
  backoffLimit: 2
  template:
    spec:
      restartPolicy: OnFailure
      containers:
      - name: migrate
        image: busybox:1.36
        env:
        - name: DB_HOST
          value: ledger-db
        command: ["sh", "-c"]
        args:
        - |
          ns=$(cat /var/run/secrets/kubernetes.io/serviceaccount/namespace)
          echo "migration v42 shuru: DB_HOST=$DB_HOST"
          if ! nslookup "$DB_HOST.$ns.svc.cluster.local" >/dev/null 2>&1; then echo "ERROR: DB host $DB_HOST nahi mila"; exit 1; fi
          echo "step 1/2: upi_handle column ✓"; sleep 2
          echo "step 2/2: index ✓"; echo "migration v42 poori"
`;
  // kind out-j / out-j2 / out-x (cap49*): asli Pod naam, uid aur log lines.
  const JB_UID0 = 'cfa62490-f18d-4cee-a885-51c52f3bdc6e', JB_POD0 = 'ledger-migrate-5qgkh';
  const JB_DB = { name: 'ledger-pg-6d9f8c7b5d-x4k2p', labels: { app: 'ledger-pg' }, ready: '1/1', status: 'Running', restarts: 0, age: '3d4h', ip: '10.244.2.168', node: 'gurukul-worker2', side: true,
    spec: { terminationGracePeriodSeconds: 1, containers: [{ name: 'pg', image: 'python:3.12-alpine', command: ['python3', '-m', 'http.server', '5432'] }] } };
  const JB_SVCS = { 'ledger-pg': '10.96.122.84' };
  const jbHost = d => podSpec(d).containers[0].env?.find(e => e.name === 'DB_HOST')?.value ?? '';
  const jbLog = (host, ok) => [`migration v42 shuru: DB_HOST=${host}`, ...(ok ? ['step 1/2: upi_handle column ✓', 'step 2/2: index ✓', 'migration v42 poori'] : [`ERROR: DB host ${host} nahi mila`])];
  const jbUid = seed => { const h = KG.incidentKit.execId('job/' + seed); return [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20, 32)].join('-'); };
  const jbLabels = uid => ({ 'batch.kubernetes.io/controller-uid': uid, 'batch.kubernetes.io/job-name': 'ledger-migrate', 'controller-uid': uid, 'job-name': 'ledger-migrate' });
  // Job ko chalao: DB naam mila → Complete. Na mila → OnFailure: Pod usi mein restart, backoffLimit par Pod delete. Never: har try ka naya Pod bachta hai.
  function jbRun(c, first) {
    const d = c.manifest, ps = podSpec(d), host = jbHost(d), ok = host in JB_SVCS || c.aliases.includes(host);
    const n = ++c.runs, uid = first ? JB_UID0 : jbUid(String(n)), bl = d.spec.backoffLimit ?? 6, never = ps.restartPolicy === 'Never';
    const pod = (i, status, age) => ({ name: first && i === 0 ? JB_POD0 : 'ledger-migrate-' + podSuffix('jb' + n + '-' + i), labels: jbLabels(uid), ready: '0/1', status, restarts: 0, age,
      ip: '10.244.1.' + (120 + i), node: 'gurukul-worker', log: jbLog(host, ok) });
    c.uid = uid; c.ok = ok; c.never = never; c.bl = bl;
    if (ok) { c.status = 'Complete'; c.dur = '6s'; c.age = '6s'; c.jobPods = [pod(0, 'Completed', '6s')]; c.gone = []; }
    else if (never) {
      const ages = Array.from({ length: bl + 1 }, (_, i) => [37, 26, 6, 4, 3, 2, 2][i] ?? 2);
      c.status = 'Failed'; c.dur = bl === 2 ? '37s' : (bl + 1) * 10 + 's'; c.age = c.dur; c.jobPods = ages.map((a, i) => pod(i, 'Error', a + 's')); c.gone = [];
    } else {
      const p = pod(0, 'Error', '20s'); c.status = 'Failed'; c.dur = '20s'; c.age = first ? '3m12s' : '21s'; c.jobPods = []; c.gone = [p.name];
    }
    c.patched = false;
  }
  const jbOK = c => !c.deleted && c.status === 'Complete' && c.never && jbHost(c.manifest) === 'ledger-pg' && !c.aliases.length;
  const jbAll = c => [JB_DB, ...c.jobPods].sort((a, b) => a.name < b.name ? -1 : 1);
  // Go-struct JSON jaisa (kind v1.37 out-j "WRONG edit restartPolicy in place"): naya template, field order wahi.
  function jbImmutable(c, d) {
    const ps = podSpec(d) || {}, nil = v => v ?? null;
    const ctr = x => ({ Name: x.name ?? '', Image: x.image ?? '', Command: nil(x.command), Args: nil(x.args), WorkingDir: x.workingDir ?? '', Ports: nil(x.ports), EnvFrom: nil(x.envFrom),
      Env: x.env ? x.env.map(e => ({ Name: e.name, Value: e.value ?? '', ValueFrom: null })) : null,
      Resources: { Limits: nil(x.resources?.limits), Requests: nil(x.resources?.requests), Claims: null }, ResizePolicy: null, RestartPolicy: nil(x.restartPolicy), RestartPolicyRules: null,
      VolumeMounts: null, VolumeDevices: null, LivenessProbe: null, ReadinessProbe: null, StartupProbe: null, Lifecycle: null, TerminationMessagePath: '/dev/termination-log',
      TerminationMessagePolicy: 'File', ImagePullPolicy: 'IfNotPresent', SecurityContext: null, Stdin: false, StdinOnce: false, TTY: false });
    const spec = { Volumes: null, InitContainers: null, Containers: (ps.containers || []).map(ctr), EphemeralContainers: null, RestartPolicy: ps.restartPolicy ?? '',
      TerminationGracePeriodSeconds: 30, ActiveDeadlineSeconds: null, DNSPolicy: 'ClusterFirst', NodeSelector: null, ServiceAccountName: '', DeprecatedServiceAccount: '',
      AutomountServiceAccountToken: null, NodeName: '', HostNetwork: false, HostPID: false, HostIPC: false, ShareProcessNamespace: null,
      SecurityContext: { SELinuxOptions: null, WindowsOptions: null, RunAsUser: null, RunAsGroup: null, RunAsNonRoot: null, SupplementalGroups: null, SupplementalGroupsPolicy: null,
        FSGroup: null, Sysctls: null, FSGroupChangePolicy: null, SeccompProfile: null, AppArmorProfile: null, SELinuxChangePolicy: null },
      ImagePullSecrets: null, Hostname: '', Subdomain: '', Affinity: null, SchedulerName: 'default-scheduler', Tolerations: null, HostAliases: null, PriorityClassName: '', Priority: null,
      DNSConfig: null, ReadinessGates: null, RuntimeClassName: null, EnableServiceLinks: null, PreemptionPolicy: null, Overhead: null, TopologySpreadConstraints: null,
      SetHostnameAsFQDN: null, OS: null, HostUsers: null, SchedulingGates: null, ResourceClaims: null, Resources: null, HostnameOverride: null, SchedulingGroup: null, EvictionResponders: null };
    const json = JSON.stringify({ labels: jbLabels(c.uid), Spec: spec }).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
    return `The Job "ledger-migrate" is invalid: spec.template: Invalid value: ${json}: field is immutable`;
  }
  const jbDoc = c => ({ ...c.manifest, metadata: { ...c.manifest.metadata, labels: jbLabels(c.uid) },
    spec: { ...c.manifest.spec, completionMode: 'NonIndexed', completions: 1, manualSelector: false, parallelism: 1, podReplacementPolicy: 'TerminatingOrFailed',
      selector: { matchLabels: { 'batch.kubernetes.io/controller-uid': c.uid } }, suspend: false,
      template: { metadata: { labels: jbLabels(c.uid) }, spec: podSpec(c.manifest) } },
    status: c.status === 'Complete' ? { completionTime: '2026-12-08T21:45:33Z', conditions: [{ type: 'Complete', status: 'True' }], ready: 0, startTime: '2026-12-08T21:45:27Z', succeeded: 1, terminating: 0 }
      : { conditions: [{ message: 'Job has reached the specified backoff limit', reason: 'BackoffLimitExceeded', status: 'True', type: 'FailureTarget' },
        { message: 'Job has reached the specified backoff limit', reason: 'BackoffLimitExceeded', status: 'True', type: 'Failed' }],
        failed: c.never ? c.jobPods.length : 1, ready: 0, startTime: '2026-12-08T21:45:27Z', terminating: 0 } });
  function jbEvents(c) {
    const ev = c.jobPods.filter(p => p.status !== 'Running').map((p, i) => ['Normal', 'SuccessfulCreate', p.age, 'job-controller', 'Created pod: ' + p.name]);
    if (c.status === 'Complete') return [...ev, ['Normal', 'Completed', '0s', 'job-controller', 'Job completed']];
    if (!c.never) return [['Normal', 'SuccessfulCreate', c.first ? '3m12s' : '21s', 'job-controller', 'Created pod: ' + c.gone[0]],
      ['Normal', 'SuccessfulDelete', c.first ? '2m55s' : '4s', 'job-controller', 'Deleted pod: ' + c.gone[0]],
      ['Warning', 'BackoffLimitExceeded', c.first ? '2m54s' : '3s', 'job-controller', 'Job has reached the specified backoff limit']];
    return [...ev.sort((a, b) => parseInt(b[2]) - parseInt(a[2])), ['Warning', 'BackoffLimitExceeded', '4s', 'job-controller', 'Job has reached the specified backoff limit']];
  }
  function jbDescribe(c) {
    const d = c.manifest, ps = podSpec(d), ctr = ps.containers[0], lab = jbLabels(c.uid), pad = '                  ';
    const labLines = Object.keys(lab).map((k, i) => (i ? pad : '') + k + '=' + lab[k]).join('\n');
    const tLab = Object.keys(lab).map((k, i) => (i ? '           ' : '') + k + '=' + lab[k]).join('\n');
    const done = c.status === 'Complete';
    const counts = done ? '0 Active (0 Ready) / 1 Succeeded / 0 Failed' : `0 Active (0 Ready) / 0 Succeeded / ${c.never ? c.jobPods.length : 1} Failed`;
    const ev = jbEvents(c);
    return `Name:             ledger-migrate
Namespace:        payments
Selector:         batch.kubernetes.io/controller-uid=${c.uid}
Labels:           ${labLines}
Annotations:      <none>
Parallelism:      1
Completions:      1
Completion Mode:  NonIndexed
Suspend:          false
Backoff Limit:    ${c.bl}
Start Time:       Tue, 08 Dec 2026 21:45:27 +0000
${done ? 'Completed At:     Tue, 08 Dec 2026 21:45:33 +0000\nDuration:         6s\n' : ''}Pods Statuses:    ${counts}
Pod Template:
  Labels:  ${tLab}
  Containers:
   ${ctr.name}:
    Image:      ${ctr.image}
    Port:       <none>
    Host Port:  <none>
    Command:
${(ctr.command || []).map(x => '      ' + x).join('\n')}
    Args:
${(ctr.args || []).flatMap(a => String(a).split('\n')).map(l => l ? '      ' + l : '      ').join('\n')}
    Environment:
${(ctr.env || []).map(e => `      ${e.name}:     ${e.value ?? ''}`).join('\n')}
    Mounts:        <none>
  Volumes:         <none>
  Node-Selectors:  <none>
  Tolerations:     <none>
Events:
${describeTable([['Type', 'Reason', 'Age', 'From', 'Message'], ['----', '------', '----', '----', '-------'], ...ev])}`;
  }
  const jbSeen = (s, out) => {
    if (/SuccessfulDelete.*Deleted pod: ledger-migrate|timed out waiting for the condition/.test(out) && !s.cluster.never) record(s, 'gone', out);
    if (/DB host ledger-db nahi mila/.test(out)) record(s, 'cause', out);
    // Doosra raasta: Job ka DB_HOST (ledger-db) aur asli Services ki list, dono dekhe → galat naam pakda.
    if (/DB_HOST:\s+ledger-db/.test(out)) record(s, 'hostseen');
    const e = s.cluster.evidence; if (e.hostseen && e.svcseen) record(s, 'cause');
  };
  const jbSvcs = c => ({ ...JB_SVCS, ...Object.fromEntries(c.aliases.map((a, i) => [a, '10.96.' + (140 + i) + '.12'])) });
  const JB_JOB = '(?:jobs?(?:\\.batch)?)';
  const jbJobs = resourceView({ aliases: '(?:jobs?(?:\\.batch)?)', resource: 'jobs.batch',
    objects: c => c.deleted ? [] : [jbDoc(c)],
    columns: w => ['NAME', 'STATUS', 'COMPLETIONS', 'DURATION', 'AGE', ...(w ? ['CONTAINERS', 'IMAGES', 'SELECTOR'] : [])],
    cells: (d, w, c) => ['ledger-migrate', c.status, c.status === 'Complete' ? '1/1' : '0/1', c.dur, c.age, ...(w ? ['migrate', 'busybox:1.36', 'batch.kubernetes.io/controller-uid=' + c.uid] : [])],
    describe: (d, c) => jbDescribe(c),
    observe: (s, out) => { jbSeen(s, out); if (/ledger-migrate\s+Complete/.test(out) && jbOK(s.cluster)) record(s, 'done', out); } });
  const jbPods = resourceView({ aliases: '(?:pods?|po)', resource: 'pods',
    objects: c => jbAll(c).map(p => ({ apiVersion: 'v1', kind: 'Pod', metadata: { name: p.name, namespace: 'payments', labels: p.labels },
      spec: { ...(p.spec || podSpec(c.manifest)), nodeName: p.node }, status: { phase: p.status === 'Running' ? 'Running' : p.status === 'Completed' ? 'Succeeded' : 'Failed', podIP: p.ip } })),
    columns: w => ['NAME', 'READY', 'STATUS', 'RESTARTS', 'AGE', ...(w ? ['IP', 'NODE', 'NOMINATED NODE', 'READINESS GATES'] : [])],
    cells: (d, w, c) => { const p = jbAll(c).find(x => x.name === d.metadata.name); return [p.name, p.ready, p.status, p.restarts, p.age, ...(w ? [p.ip, p.node, '<none>', '<none>'] : [])]; },
    describe: (d, c) => { const p = jbAll(c).find(x => x.name === d.metadata.name);
      if (p.side) return describePod(p, p.spec, { owner: 'ReplicaSet/ledger-pg-6d9f8c7b5d' });
      return describePod(p, podSpec(c.manifest), { owner: 'Job/ledger-migrate', started: 'Tue, 08 Dec 2026 21:45:27 +0000', phase: p.status === 'Completed' ? 'Succeeded' : 'Failed',
        state: ['    State:\tTerminated', `      Reason:\t${p.status === 'Completed' ? 'Completed' : 'Error'}`, `      Exit Code:\t${p.status === 'Completed' ? 0 : 1}`,
          '      Started:\tTue, 08 Dec 2026 21:45:28 +0000', '      Finished:\tTue, 08 Dec 2026 21:45:28 +0000'],
        events: podEvents(p.name, p.node, podSpec(c.manifest), { age: p.age, started: p.age }) }); } });
  const jbMission = mission({
    resource: 'job.batch', file: jbFile, source: jbSource, fileDesc: 'Raat ki release ka migration Job', manageDeletion: true,
    cluster: (() => { const c = { runs: 0, aliases: [], deleted: false, pods: [], manifest: KG.yaml.parse(jbSource) }; jbRun(c, true); c.first = true; delete c.manifest; return c; })(),
    precheck: (s, d) => {
      const c = s.cluster;
      c.creating = c.deleted;
      if (!c.deleted && canon(podSpec(d)) !== canon(podSpec(c.manifest))) return jbImmutable(c, d);
      return '';
    },
    onInstall: s => { const c = s.cluster; if (c.creating) { c.first = false; jbRun(c, false); } else c.bl = c.manifest.spec.backoffLimit ?? 6; c.creating = false; },
    reads: [jbJobs, jbPods,
      rule('get (?:svc|services?)( -o wide)?', (s, m) => {
        const all = jbSvcs(s.cluster); record(s, 'svcseen'); jbSeen(s, '');
        return tbl([['NAME', 'TYPE', 'CLUSTER-IP', 'EXTERNAL-IP', 'PORT(S)', 'AGE', ...(m[1] ? ['SELECTOR'] : [])],
          ...Object.keys(all).sort().map(n => [n, 'ClusterIP', all[n], '<none>', '5432/TCP', n === 'ledger-pg' ? '3d4h' : '5s', ...(m[1] ? ['app=' + n] : [])])]);
      }),
      // DB ki taraf ke reads (kind lab49 jaisa): Service, Deployment, Endpoints.
      rule('describe (?:svc|services?)[ /](ledger-pg|[a-z][\\w-]*)', (s, m) => {
        const all = jbSvcs(s.cluster); if (!(m[1] in all)) return notFound('services', m[1]);
        const real = m[1] === 'ledger-pg'; record(s, 'svcseen'); jbSeen(s, '');
        // ledger-pg: file se bani (label nahi, port ka naam nahi). Alias: `create service clusterip` (label app=NAAM, port naam 5432-5432).
        return [['Name:', m[1]], ['Namespace:', 'payments'], ['Labels:', real ? '<none>' : 'app=' + m[1]], ['Annotations:', '<none>'], ['Selector:', 'app=' + m[1]], ['Type:', 'ClusterIP'],
          ['IP Family Policy:', 'SingleStack'], ['IP Families:', 'IPv4'], ['IP:', all[m[1]]], ['IPs:', all[m[1]]], ['Port:', (real ? '<unset>' : '5432-5432') + '  5432/TCP'], ['TargetPort:', '5432/TCP'],
          ['Endpoints:', real ? JB_DB.ip + ':5432' : ''], ['Session Affinity:', 'None'], ['Internal Traffic Policy:', 'Cluster'], ['Events:', '<none>']].map(([k, v]) => k.padEnd(26) + v).join('\n');
      }),
      rule('get (?:deploy|deployments?(?:\\.apps)?)(?:[ /]ledger-pg)?', () => tbl([['NAME', 'READY', 'UP-TO-DATE', 'AVAILABLE', 'AGE'], ['ledger-pg', '1/1', 1, 1, '3d4h']])),
      rule('get (?:endpoints|ep)', s => 'Warning: v1 Endpoints is deprecated in v1.33+; use discovery.k8s.io/v1 EndpointSlice\n' +
        tbl([['NAME', 'ENDPOINTS', 'AGE'], ...Object.keys(jbSvcs(s.cluster)).sort().map(n => [n, n === 'ledger-pg' ? JB_DB.ip + ':5432' : '', n === 'ledger-pg' ? '3d4h' : '5s'])])),
      rule('logs (?:-l |--selector[ =])job-name=ledger-migrate((?: --tail[ =]\\d+)*)', (s, m) => {
        const c = s.cluster; if (!c.jobPods.length) return 'No resources found in payments namespace.';
        const n = Number((m[1].match(/--tail[ =](\d+)/) || [0, 10])[1]);   // -l par kubectl default --tail=10
        const out = c.jobPods.map(p => p.log.slice(-n).join('\n')).join('\n'); jbSeen(s, out); return out;
      }),
      rule('logs (?:-f |--follow |--tail[ =]\\d+ |--timestamps )*(?:jobs?|job\\.batch)/ledger-migrate((?: --tail[ =]\\d+| --timestamps| -f| --follow)*)', (s, m) => {
        const c = s.cluster;
        if (c.deleted) return notFound('jobs.batch', 'ledger-migrate');
        if (!c.jobPods.length) { const out = bad('error: timed out waiting for the condition'); jbSeen(s, out.err); return out; }
        const p = c.jobPods[0], out = (c.jobPods.length > 1 ? `Found ${c.jobPods.length} pods, using pod/${p.name}\n` : '') + tailOf(p.log.join('\n'), m);
        jbSeen(s, out); if (c.status === 'Complete' && jbOK(c)) record(s, 'done', out);
        return out;
      }),
      rule('logs (?:pod/)?(ledger-migrate-[a-z0-9]{5})((?: --previous| -p| --tail[ =]\\d+)*)', (s, m) => {
        const p = s.cluster.jobPods.find(x => x.name === m[1]);
        if (!p) return bad(`error: error from server (NotFound): pods "${m[1]}" not found in namespace "payments"`);
        if (/--previous|-p\b/.test(m[2] || '')) return bad(`Error from server (BadRequest): previous terminated container "migrate" in pod "${p.name}" not found`);
        const out = tailOf(p.log.join('\n'), m); jbSeen(s, out); return out;
      }),
      rule('logs (?:pod/)?(ledger-pg-[\\w-]+|deploy(?:ment)?/ledger-pg)', () => ''),
      rule('wait --for=condition=(complete|failed) (?:jobs?|job\\.batch)/ledger-migrate(?: --timeout[ =][\\w.]+)?', (s, m) => {
        const c = s.cluster;
        if (c.deleted) return notFound('jobs.batch', 'ledger-migrate');
        if ((m[1] === 'complete') !== (c.status === 'Complete')) return bad('error: timed out waiting for the condition on jobs/ledger-migrate');
        const out = 'job.batch/ledger-migrate condition met';
        if (m[1] === 'complete' && jbOK(c)) record(s, 'done', out);
        return out;
      }),
      eventsRule(s => {
        const c = s.cluster;
        if (c.deleted) return [];
        const rows = jbEvents(c).map(([type, reason, age, , msg]) => [age, type, reason, 'job/ledger-migrate', msg]);
        if (!c.never && c.status === 'Failed') {
          const p = c.gone[0], a = c.first ? '2m56s' : '5s';
          rows.unshift([c.first ? '3m12s' : '21s', 'Normal', 'Scheduled', 'pod/' + p, `Successfully assigned payments/${p} to gurukul-worker`]);
          rows.splice(2, 0, [a, 'Normal', 'Pulled', 'pod/' + p, 'Container image "busybox:1.36" already present on machine and can be accessed by the pod'],
            [a, 'Normal', 'Created', 'pod/' + p, 'Container created'], [a, 'Normal', 'Started', 'pod/' + p, 'Container started'],
            [a, 'Warning', 'BackOff', 'pod/' + p, `Back-off restarting failed container migrate in pod ${p}_payments(2dd7aff3-26a2-422b-a462-7f1b6ef3a890)`]);
        }
        return rows;
      }, jbSeen),
    ],
    writes: install => [
      patchRule('(?:jobs?|job\\.batch)', 'ledger-migrate', install),
      rule('set env (?:jobs?|job\\.batch)/ledger-migrate ([A-Za-z_]\\w*)=(\\S+)', (s, m) => {
        const c = s.cluster; if (c.deleted) return notFound('jobs.batch', 'ledger-migrate');
        const d = KG.cloneCluster(c.manifest), ctr = podSpec(d).containers[0];
        ctr.env = (ctr.env || []).filter(e => e.name !== m[1]).concat({ name: m[1], value: m[2] });
        return bad(jbImmutable(c, d));
      }),
      rule('delete (?:' + JB_JOB + '[ /]ledger-migrate|-f ledger-migrate\\.yaml)( --ignore-not-found(?:=true)?| --wait(?:=\\w+)?)*', (s, m) => {
        const c = s.cluster; if (c.deleted) return /--ignore-not-found/.test(m[0]) ? '' : notFound('jobs.batch', 'ledger-migrate');
        c.deleted = true; c.jobPods = []; changed(s);
        return 'job.batch "ledger-migrate" deleted from payments namespace';
      }),
      // kind out-z: create -f — Job na ho toh "created", ho toh AlreadyExists.
      rule('create -f ' + jbFile.replace('.', '\\.'), s => {
        const c = s.cluster;
        if (!c.deleted) return bad(`Error from server (AlreadyExists): error when creating "${jbFile}": jobs.batch "ledger-migrate" already exists`);
        let doc; try { doc = KG.yaml.parse(s.edited?.[jbFile] ?? jbSource); } catch { return bad(`error: error parsing ${jbFile}`); }
        return install(s, doc, 'created');
      }),
      // kind out (test-b8 lab49 ALT): delete line, phir "replaced".
      rule('replace --force -f ' + jbFile.replace('.', '\\.'), s => {
        const c = s.cluster, text = s.edited?.[jbFile] ?? jbSource;
        let doc; try { doc = KG.yaml.parse(text); } catch { return bad(`error: error parsing ${jbFile}`); }
        const was = !c.deleted; c.deleted = true; c.jobPods = [];
        const out = install(s, doc, 'replaced');
        if (typeof out === 'object') return out;
        return (was ? 'job.batch "ledger-migrate" deleted from payments namespace\n' : '') + 'job.batch/ledger-migrate replaced';
      }),
      rule('create (?:service|svc) clusterip (ledger-db|[a-z][\\w-]*) --tcp[ =]5432:5432', (s, m) => {
        const c = s.cluster; if (c.aliases.includes(m[1]) || m[1] in JB_SVCS) return bad(`error: failed to create ClusterIP service: services "${m[1]}" already exists`);
        c.aliases.push(m[1]); changed(s); return 'service/' + m[1] + ' created';
      }),
      rule('delete (?:svc|services?)[ /](ledger-db|[a-z][\\w-]*)', (s, m) => {
        const c = s.cluster;
        if (m[1] === 'ledger-pg') return bad('Ruko: ledger-pg asli DB ki Service hai. Use mat hatao.');
        if (!c.aliases.includes(m[1])) return notFound('services', m[1]);
        c.aliases = c.aliases.filter(a => a !== m[1]); changed(s); return `service "${m[1]}" deleted from payments namespace`;
      }),
    ],
    goal: 'Migration v42 poora karo: Job ledger-migrate Complete ho. Aur agli baar Job fail ho, toh uske logs bache rahein. File ledger-migrate.yaml hai. DB ki Service ledger-pg ko mat chhedo, aur koi nakli (alias) Service bhi mat chhodo.',
    strict: true, names: c => [...c.jobPods.map(p => p.name), JB_DB.name, 'ledger-migrate', ...Object.keys(jbSvcs(c))],
    strictTypes: 'pods?|po|jobs?|svc|services?|deploy|deployments?|endpoints|ep|endpointslices?|all',
    tasks: [seen('Job ke logs maango. Na milein, toh Job ko describe karo: uske Pod ka kya hua?', 'gone'),
      seen('Asli error dhoondho: fail hone wala Pod bachao aur uske logs padho (ya Job ka DB_HOST asli Services ki list se milao).', 'cause'),
      after('Migration poora: Job Complete, restartPolicy Never, DB_HOST asli Service ka naam, aur koi nakli alias Service nahi.', 'done', jbOK)],
    solution: ['kubectl get jobs', 'kubectl get pods', 'kubectl logs job/ledger-migrate', 'kubectl describe job ledger-migrate',
      edit(jbFile, 'restartPolicy: OnFailure', 'restartPolicy: Never'), 'kubectl delete job ledger-migrate', 'kubectl apply -f ledger-migrate.yaml',
      'kubectl logs job/ledger-migrate', 'kubectl get svc',
      edit(jbFile, 'value: ledger-db', 'value: ledger-pg'), 'kubectl delete job ledger-migrate', 'kubectl apply -f ledger-migrate.yaml', 'kubectl get jobs'],
    why: ['Job Failed hai, COMPLETIONS 0/1.',
      'Job ka koi Pod nahi dikhta. Sirf DB ka Pod hai.',
      'kubectl logs ko koi Pod hi nahi mila: "timed out waiting for the condition".',
      'Events: Pod bana, phir job-controller ne use delete kiya ("Deleted pod"), phir BackoffLimitExceeded.',
      'restartPolicy Never: har try ka naya Pod banta hai, aur fail hua Pod bachta hai.',
      'Job ki template badal nahi sakti. Isliye purani Job delete.',
      'Nayi Job, Never ke saath. Phir fail, par is baar 3 Pods bache.',
      'Logs: "ERROR: DB host ledger-db nahi mila". Asli wajah mil gayi.',
      'DB ki Service ka naam ledger-pg hai, ledger-db nahi.',
      'DB_HOST theek kiya.',
      'Purani (fail) Job delete: Job ki template badal nahi sakti, isliye nayi file se nayi Job banani padegi.',
      'Nayi Job, sahi DB naam aur Never ke saath.',
      'Job Complete, 1/1.'],
    hints: ['Logs nahi mile? kubectl describe job ledger-migrate chalao. Events mein dekho: Pod bana, phir kisne delete kiya? Phir file mein restartPolicy dekho.',
      'restartPolicy: OnFailure mein container usi Pod ke andar restart hota hai. backoffLimit par Job us Pod ko delete kar deti hai, logs ke saath. Never karo. Job template badal nahi sakti, isliye: delete job, phir apply. Ab Pod bachega, uske logs padho.'],
    cause: 'Migration Job mein restartPolicy: OnFailure tha. DB_HOST mein galat naam tha (ledger-db), toh container baar-baar fail hua, usi Pod ke andar. backoffLimit (2) poora hote hi job-controller ne Pod delete kar diya. Pod ke saath uske logs bhi gaye. Isliye kisi ko pata hi nahi chala ki error kya tha.',
    successText: 'Migration v42 poora. Ab Job fail ho, toh har try ka Pod aur uske logs bachte hain.<br>Agli baar: Job mein restartPolicy Never rakho. OnFailure par backoffLimit ke baad Pod, logs ke saath, delete ho jaata hai.',
  });
  // File bina badle dobara apply: asli kubectl "unchanged" kehta hai.
  { const f = jbMission.files[jbFile], apply = f.apply;
    f.apply = (s, text, docs) => !s.cluster.deleted && docs?.length === 1 && canon(docs[0]) === canon(s.cluster.manifest) ? 'job.batch/ledger-migrate unchanged' : apply(s, text, docs); }
  // ───────────────────────── 31. inc-limitrange-oom ─────────────────────────
  const rlFile = 'risk-scorer.yaml';
  const RL_PY = `import os, time, http.server
print("risk-scorer", os.environ["MODEL_VERSION"], ": model load ho raha hai (~200 MB)", flush=True)
model = b"w" * (200 * 1024 * 1024)
print("model ready, port 8080", flush=True)
class H(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200); self.end_headers(); self.wfile.write(b"score 0.12\\n")
    def log_message(self, *a): pass
http.server.HTTPServer(("", 8080), H).serve_forever()`;
  const rlSource = `apiVersion: apps/v1
kind: Deployment
metadata:
  name: risk-scorer
  namespace: payments
spec:
  replicas: 2
  selector:
    matchLabels:
      app: risk-scorer
  template:
    metadata:
      labels:
        app: risk-scorer
    spec:
      containers:
      - name: scorer
        image: python:3.12-alpine
        env:
        - name: MODEL_VERSION
          value: v8
        command: ["python", "-c"]
        args:
        - |
${RL_PY.split('\n').map(l => '          ' + l).join('\n')}
        readinessProbe:
          tcpSocket:
            port: 8080
          periodSeconds: 3
`;
  const LR_SOURCE = `# Platform team ki namespace defaults: jo container limit na likhe, use yeh milti hai.
apiVersion: v1
kind: LimitRange
metadata:
  name: platform-defaults
  namespace: payments
spec:
  limits:
  - type: Container
    default:
      cpu: 500m
      memory: 128Mi
    defaultRequest:
      cpu: 100m
      memory: 64Mi
`;
  // kind out-r / out-r2 / out-x (cap50*): RS naam, Pod naam, OOMKilled 137, model ~220Mi.
  const RL_V7 = 'risk-scorer-7f484449d4', RL_V8 = 'risk-scorer-5fb9f65d97', RL_MODEL = 220 * 1048576;
  const rlVer = spec => spec.containers[0].env?.find(e => e.name === 'MODEL_VERSION')?.value || '';
  const rlV8Spec = KG.yaml.parse(rlSource).spec.template.spec;
  const rlV7Spec = (() => { const sp = KG.cloneCluster(rlV8Spec); sp.containers[0].env[0].value = 'v7'; return sp; })();
  const RL_KEY_V7 = canon(rlV7Spec) + '|0', RL_KEY_V8 = canon(rlV8Spec) + '|0';
  const mib = v => KG.incidentKit.qty(v) / 1048576;
  // Naya Pod banate waqt API kya karti hai: request na ho toh limit wali; LimitRange khaali jagah bharti hai; request > limit → Pod invalid.
  function rlCreate(c, spec, name) {
    const r = spec.containers[0].resources || {}, lim = { ...(r.limits || {}) }, req = { ...(r.requests || {}) }, set = { req: [], lim: [] };
    for (const k of Object.keys(lim)) if (req[k] == null) req[k] = lim[k];
    if (c.lr) for (const [k, dl, dr] of [['cpu', '500m', '100m'], ['memory', '128Mi', '64Mi']]) {
      if (req[k] == null) { req[k] = dr; set.req.push(k); }
      if (lim[k] == null) { lim[k] = dl; set.lim.push(k); }
    }
    const parts = [set.req.length && set.req.join(', ') + ' request for container scorer', set.lim.length && set.lim.join(', ') + ' limit for container scorer'].filter(Boolean);
    const ann = parts.length ? ['kubernetes.io/limit-ranger: LimitRanger plugin set: ' + parts.join('; ')] : [];
    if (req.memory && lim.memory && KG.incidentKit.qty(req.memory) > KG.incidentKit.qty(lim.memory))
      return { kind: 'invalid', msg: `Error creating: Pod "${name}-${podSuffix(name + 'inv')}" is invalid: spec.containers[0].resources.requests: Invalid value: "${req.memory}": must be less than or equal to memory limit of ${lim.memory}` };
    const res = { ...(Object.keys(lim).length ? { limits: lim } : {}), ...(Object.keys(req).length ? { requests: req } : {}) };
    return { kind: lim.memory && KG.incidentKit.qty(lim.memory) < RL_MODEL ? 'oom' : 'ok', res, ann };
  }
  const rlPod = (rs, sfx, o) => ({ name: rs + '-' + sfx, labels: { app: 'risk-scorer' }, rs, ready: '1/1', status: 'Running', restarts: 0, rc: 0, age: '41s', ip: '10.244.1.101', node: 'gurukul-worker', ...o });
  const rlCrash = (rs, sfx, made, o) => rlPod(rs, sfx, { ready: '0/1', status: 'CrashLoopBackOff', crash: true, res: made.res, ann: made.ann, rc: 4, restarts: '4 (31s ago)', age: '6m12s', ip: '10.244.2.172', node: 'gurukul-worker2', ...o });
  function rlSync(c, verb) {
    if (verb === 'initial') return;
    if (verb === 'restart') c.restarts++;
    const spec = podSpec(c.manifest), key = canon(spec) + '|' + c.restarts;
    let set = c.sets.find(x => x.key === key);
    if (!set) { set = { name: key === RL_KEY_V8 ? RL_V8 : 'risk-scorer-' + rsHash(key).slice(0, 10), key, spec: KG.cloneCluster(spec), revision: ++c.rev }; c.sets.push(set); }
    else if (set.name !== c.want && (set.name !== c.live || c.want)) set.revision = ++c.rev;
    const live = c.pods.filter(p => p.rs === c.live);
    if (set.name === c.live) { c.want = null; c.failMsg = null; c.pods = live; return; }
    const made = rlCreate(c, set.spec, set.name);
    if (made.kind === 'ok') {
      c.history.push(c.live); c.live = set.name; c.want = null; c.failMsg = null; c.rolled = true; c.fresh = true;
      c.pods = [rlPod(set.name, podSuffix(set.name + 'a'), { res: made.res, ann: made.ann, age: '41s', ip: '10.244.2.177', node: 'gurukul-worker2' }),
        rlPod(set.name, podSuffix(set.name + 'b'), { res: made.res, ann: made.ann, age: '29s', ip: '10.244.1.104', node: 'gurukul-worker' })];
    } else if (made.kind === 'oom') {
      c.want = set.name; c.failMsg = null;
      c.pods = [...live, rlCrash(set.name, set.name === RL_V8 ? 'npcdz' : podSuffix(set.name + 'c'), made, { age: '47s', restarts: '2 (20s ago)', rc: 2 })];
    } else { c.want = set.name; c.failMsg = made.msg; c.pods = live; }
    rlSort(c);
  }
  const rlSort = c => c.pods.sort((a, b) => a.name < b.name ? -1 : 1);   // kubectl rows naam se sort karta hai
  const rlTpl = c => podSpec(c.manifest).containers[0].resources || {};
  const rlOK = c => {
    if (!c.lr || c.deleted || c.want || rlVer(podSpec(c.manifest)) !== 'v8') return false;
    const r = rlTpl(c), lim = r.limits?.memory, req = r.requests?.memory ?? lim;
    return !!lim && mib(lim) >= 256 && mib(lim) <= 2048 && mib(req) >= 200 && mib(req) <= mib(lim) && (c.manifest.spec.replicas ?? 1) === 2
      && c.pods.length === 2 && c.pods.every(p => !p.crash && p.rs === c.live);
  };
  // Rollout poora hua par fix adhoora ho → chup rehne ke bajaye seedhi baat (review #48).
  const rlTip = c => {
    const r = rlTpl(c), lim = r.limits?.memory, req = r.requests?.memory ?? lim;
    if (rlVer(podSpec(c.manifest)) !== 'v8' || c.deleted) return '';
    if ((c.manifest.spec.replicas ?? 1) !== 2) return '\nTip: release 2 replicas ki hai. Scale wapas 2 karo.';
    if (!lim) return '\nTip: file mein memory limit likho. Abhi LimitRange ki default lag rahi hai, ya LimitRange hat gayi hai.';
    if (mib(lim) < 256) return `\nTip: limit ${lim} model (~220Mi) ke bahut paas hai. Thodi jagah chhodo: kam se kam 256Mi.`;
    if (mib(lim) > 2048) return `\nTip: limit ${lim} bahut badi hai. Node par itni memory nahi hai; asli cluster mein aisa Pod Pending reh jaata.`;
    if (mib(req) < 200) return `\nTip: request ${req} asli use (~220Mi) se bahut kam hai. Scheduler node par utni hi jagah pakki karega. Request asli use ke paas rakho.`;
    return '';
  };
  const RL_EVENTS_STUCK = p => [
    ['Normal', 'Scheduled', '6m12s', 'default-scheduler', `Successfully assigned payments/${p.name} to ${p.node}`],
    ['Warning', 'BackOff', '28s (x24 over 6m4s)', 'kubelet', `spec.containers{scorer}: Back-off restarting failed container scorer in pod ${p.name}_payments(d870090d-b92b-4a76-8352-0f7f43b059ee)`],
    ['Normal', 'Pulled', '2s (x5 over 6m12s)', 'kubelet', 'spec.containers{scorer}: Container image "python:3.12-alpine" already present on machine and can be accessed by the pod'],
    ['Normal', 'Created', '2s (x5 over 6m12s)', 'kubelet', 'spec.containers{scorer}: Container created'],
    ['Normal', 'Started', '2s (x5 over 6m11s)', 'kubelet', 'spec.containers{scorer}: Container started'],
    ['Warning', 'Unhealthy', '2s (x9 over 6m11s)', 'kubelet', `spec.containers{scorer}: Readiness probe failed: dial tcp ${p.ip}:8080: connect: connection refused`]];
  const rlSpecFor = (c, p) => { const sp = KG.cloneCluster((c.sets.find(x => x.name === p.rs) || c.sets[0]).spec); if (p.res) sp.containers[0].resources = p.res; else delete sp.containers[0].resources; return sp; };
  const rlSeen = (s, out) => {
    if (/OOMKilled/.test(out)) record(s, 'oom', out);
    if (/LimitRanger plugin set|Default Limit|kind: LimitRange|platform-defaults\s+20/.test(out)) record(s, 'lr', out);
  };
  const rlLR = resourceView({ aliases: '(?:limits|limitranges?)', resource: 'limitranges',
    objects: c => c.lr ? [{ ...KG.yaml.parse(LR_SOURCE), metadata: { creationTimestamp: '2026-12-08T07:42:00Z', name: 'platform-defaults', namespace: 'payments', uid: '8896e77f-95aa-4bbc-93da-47df9ac43700' } }] : [],
    columns: () => ['NAME', 'CREATED AT'], cells: () => ['platform-defaults', '2026-12-08T07:42:00Z'],
    describe: () => `Name:       platform-defaults
Namespace:  payments
Type        Resource  Min  Max  Default Request  Default Limit  Max Limit/Request Ratio
----        --------  ---  ---  ---------------  -------------  -----------------------
Container   cpu       -    -    100m             500m           -
Container   memory    -    -    64Mi             128Mi          -`,
    observe: rlSeen });
  const rlSets = c => c.sets.map(x => {
    const mine = c.pods.filter(p => p.rs === x.name);
    const desired = x.name === c.live ? 2 : x.name === c.want ? 1 : 0;
    return { ...x, desired, current: mine.length, ready: mine.filter(p => !p.crash).length, age: x.name === RL_V7 ? '3d2h' : x.name === RL_V8 ? '6m12s' : '47s' };
  });
  const rlRS = resourceView({ aliases: '(?:rs|replicasets?(?:\\.apps)?)', resource: 'replicasets.apps',
    objects: c => c.deleted ? [] : rlSets(c).sort((a, b) => a.name < b.name ? -1 : 1).map(x => ({ apiVersion: 'apps/v1', kind: 'ReplicaSet',
      metadata: { name: x.name, namespace: 'payments', labels: { app: 'risk-scorer' } }, spec: { replicas: x.desired }, status: { replicas: x.current, readyReplicas: x.ready }, age: x.age })),
    columns: () => ['NAME', 'DESIRED', 'CURRENT', 'READY', 'AGE'], cells: d => [d.metadata.name, d.spec.replicas, d.status.replicas, d.status.readyReplicas, d.age],
    describe: (d, c) => { const set = c.sets.find(x => x.name === d.metadata.name), mine = c.pods.filter(p => p.rs === set.name);
      const doc = { metadata: { name: 'risk-scorer' }, spec: { replicas: 2, selector: { matchLabels: { app: 'risk-scorer' } }, template: { metadata: { labels: { app: 'risk-scorer' } }, spec: set.spec } } };
      const failing = set.name === c.want && !!c.failMsg;
      return describeRS(set.name, doc, { current: d.status.replicas, desired: d.spec.replicas, ready: d.status.readyReplicas, revision: set.revision, max: 3, failing,
        events: failing ? [['Warning', 'FailedCreate', '0s (x9 over 11s)', 'replicaset-controller', '(combined from similar events): ' + c.failMsg]]
          : mine.filter(p => !/[dh]/.test(p.age)).map(p => ['Normal', 'SuccessfulCreate', p.age, 'replicaset-controller', 'Created pod: ' + p.name]) }); },
    observe: rlSeen });
  function rlEvents(c) {
    if (c.want && c.failMsg) return [['11s', 'Normal', 'ScalingReplicaSet', 'deployment/risk-scorer', `Scaled up replica set ${c.want} from 0 to 1`],
      ['0s', 'Warning', 'FailedCreate', 'replicaset/' + c.want, c.failMsg]];
    const p = c.pods.find(x => x.crash);
    if (p) return [['6m12s', 'Normal', 'ScalingReplicaSet', 'deployment/risk-scorer', `Scaled up replica set ${p.rs} from 0 to 1`],
      ['6m12s', 'Normal', 'SuccessfulCreate', 'replicaset/' + p.rs, 'Created pod: ' + p.name], ...getEvents(RL_EVENTS_STUCK(p), p.name)];
    return c.pods.flatMap(x => getEvents(podEvents(x.name, x.node, rlSpecFor(c, x), { age: x.age, started: x.age }), x.name));
  }
  const rlMission = controllerMission({
    file: rlFile, source: rlSource, nodeAge: '3d20h',
    strict: true, names: c => [...c.pods.map(p => p.name), ...c.sets.map(x => x.name), 'risk-scorer', 'platform-defaults'],
    strictTypes: 'pods?|po|deploy|deployments?|rs|replicasets?|limits|limitranges?|all',
    cluster: (() => {
      const c = { restarts: 0, rev: 2, live: RL_V7, want: RL_V8, history: [], lr: true, failMsg: null,
        sets: [{ name: RL_V7, key: RL_KEY_V7, spec: KG.cloneCluster(rlV7Spec), revision: 1 }, { name: RL_V8, key: RL_KEY_V8, spec: KG.cloneCluster(rlV8Spec), revision: 2 }] };
      c.pods = [rlPod(RL_V7, '6rbrm', { age: '3d2h', ip: '10.244.2.170', node: 'gurukul-worker2' }), rlPod(RL_V7, 't6l8n', { age: '3d2h', ip: '10.244.1.98' }),
        rlCrash(RL_V8, 'npcdz', rlCreate(c, rlV8Spec, RL_V8))];
      rlSort(c); return c;
    })(),
    sync: rlSync,
    status: c => { const ok = c.pods.filter(p => !p.crash).length;
      return { readyReplicas: ok, availableReplicas: ok, updatedReplicas: c.pods.filter(p => p.rs === (c.want || c.live)).length }; },
    age: () => '3d2h',
    specFor: rlSpecFor,
    // CrashLoopBackOff mein bhi Pod ka phase Running hota hai (kind out-r: "Status: Running").
    podStatus: (c, p) => p.crash ? { containerStatuses: [{ image: 'docker.io/library/python:3.12-alpine',
      lastState: { terminated: { exitCode: 137, finishedAt: '2026-12-08T21:47:59Z', reason: 'OOMKilled', startedAt: '2026-12-08T21:47:58Z' } },
      name: 'scorer', ready: false, resources: p.res, restartCount: p.rc, started: false,
      state: { waiting: { message: `back-off 1m20s restarting failed container=scorer pod=${p.name}_payments(d870090d-b92b-4a76-8352-0f7f43b059ee)`, reason: 'CrashLoopBackOff' } } }] }
      : { containerStatuses: [{ image: 'docker.io/library/python:3.12-alpine', lastState: {}, name: 'scorer', ready: true, ...(p.res ? { resources: p.res } : {}), restartCount: 0, started: true,
        state: { running: { startedAt: p.age === '3d2h' ? '2026-12-04T19:41:02Z' : '2026-12-08T21:48:31Z' } } }] },
    podOptions: (c, p) => ({ owner: 'ReplicaSet/' + p.rs, annotations: p.ann || [], phase: 'Running',
      ...(p.crash ? { started: p.age === '6m12s' ? 'Tue, 08 Dec 2026 21:41:47 +0000' : 'Tue, 08 Dec 2026 21:47:12 +0000', state: ['    State:\tWaiting', '      Reason:\tCrashLoopBackOff', '    Last State:\tTerminated', '      Reason:\tOOMKilled', '      Exit Code:\t137',
        '      Started:\tTue, 08 Dec 2026 21:47:58 +0000', '      Finished:\tTue, 08 Dec 2026 21:47:59 +0000'], events: RL_EVENTS_STUCK(p) }
        : { events: podEvents(p.name, p.node, rlSpecFor(c, p), { age: p.age, started: p.age }) }) }),
    podEvidence: rlSeen,
    describe: (d, c) => {
      const crash = c.pods.some(p => p.crash), ok = c.pods.filter(p => !p.crash).length, upd = c.want ? (crash ? 1 : 0) : 2;
      const old = c.sets.filter(x => x.name !== (c.want || c.live)).map(x => `${x.name} (${x.name === c.live && c.want ? '2/2' : '0/0'} replicas created)`);
      const rev = Math.max(...c.sets.map(x => x.revision));
      return describeDeploy(d, { status: { updated: upd, total: c.pods.length, available: ok, unavailable: c.want ? 1 : 0 }, revision: rev,
        conditions: c.want ? [['Available', 'True', 'MinimumReplicasAvailable'], ['Progressing', 'True', 'ReplicaSetUpdated'], ...(c.failMsg ? [['ReplicaFailure', 'True', 'FailedCreate']] : [])] : undefined,
        oldRS: old.join(', ') || '<none>', newRS: c.want || c.live, newCount: c.want ? (crash ? '1/1' : '0/1') : '2/2',
        events: c.want ? [['Normal', 'ScalingReplicaSet', crash ? '6m12s' : '11s', 'deployment-controller', `Scaled up replica set ${c.want} from 0 to 1`]]
          : c.rolled ? [['Normal', 'ScalingReplicaSet', '41s', 'deployment-controller', `Scaled up replica set ${c.live} from 0 to 1`],
            ['Normal', 'ScalingReplicaSet', '29s', 'deployment-controller', `Scaled down replica set ${c.history[c.history.length - 1]} from 2 to 1`],
            ['Normal', 'ScalingReplicaSet', '29s', 'deployment-controller', `Scaled up replica set ${c.live} from 1 to 2`],
            ['Normal', 'ScalingReplicaSet', '17s', 'deployment-controller', `Scaled down replica set ${c.history[c.history.length - 1]} from 1 to 0`]]
          : c.undone ? [['Normal', 'ScalingReplicaSet', '6m12s', 'deployment-controller', `Scaled up replica set ${c.undone} from 0 to 1`],
            ['Normal', 'ScalingReplicaSet', '2s', 'deployment-controller', `Scaled down replica set ${c.undone} from 1 to 0`]] : [] });
    },
    files: { 'platform-defaults.yaml': { content: LR_SOURCE, desc: 'Platform team ki LimitRange (unki repo se)', apply: s => {
      const c = s.cluster; if (c.lr) return 'limitrange/platform-defaults unchanged';
      c.lr = true; changed(s); return 'limitrange/platform-defaults created'; } } },
    reads: [rlRS, rlLR, eventView(rlEvents, rlSeen),
      doneWhen(rolloutView(dep, 'risk-scorer', c => c.want
        ? { blocked: true, lines: `Waiting for deployment "risk-scorer" rollout to finish: ${c.pods.some(p => p.crash) ? 1 : 0} out of 2 new replicas have been updated...` }
        : { lines: 'deployment "risk-scorer" successfully rolled out' + rlTip(c),
          progress: !c.fresh ? undefined : (c.fresh = false) || Array(4).fill('Waiting for deployment "risk-scorer" rollout to finish: 1 out of 2 new replicas have been updated...').join('\n') +
            '\nWaiting for deployment "risk-scorer" rollout to finish: 1 old replicas are pending termination...' }), rlOK),
      rule('rollout history ' + dep + '[ /]risk-scorer', s => 'deployment.apps/risk-scorer \nREVISION  CHANGE-CAUSE\n' +
        s.cluster.sets.map(x => x.revision).sort((a, b) => a - b).map(r => String(r).padEnd(10) + '<none>').join('\n') + '\n'),
      rule('logs (?:pod/)?(risk-scorer-[\\w-]+|deploy(?:ment)?/risk-scorer)((?: --previous| -p| --tail[ =]\\d+)*)', (s, m) => {
        const c = s.cluster, byDeploy = /^deploy/.test(m[1]);
        const p = byDeploy ? c.pods.find(x => !x.crash) || c.pods[0] : c.pods.find(x => x.name === m[1]);
        if (!p) return notFound('pods', m[1]);
        const v = rlVer((c.sets.find(x => x.name === p.rs) || c.sets[0]).spec), head = `risk-scorer ${v} : model load ho raha hai (~200 MB)`;
        if (/--previous|-p\b/.test(m[2] || '')) {
          if (!p.crash) return bad(`Error from server (BadRequest): previous terminated container "scorer" in pod "${p.name}" not found`);
          return head;
        }
        const out = p.crash ? head : head + '\nmodel ready, port 8080';
        return (byDeploy ? `Found ${c.pods.length} pods, using pod/${p.name}\n` : '') + tailOf(out, m);
      }),
      // kind out-y (cap-b9): crash Pod par exec → container hi nahi; purane Pod par memory.max = "max" (koi limit nahi).
      remote('(?:pod/)?(risk-scorer-[\\w-]+)(?: -c scorer| --container[ =]scorer)?', '(.+)', (s, m) => {
        const c = s.cluster, p = c.pods.find(x => x.name === m[1]);
        if (!p) return notFound('pods', m[1]);
        if (p.crash) return bad('error: unable to upgrade connection: container not found ("scorer")');
        if (/^cat \/sys\/fs\/cgroup\/memory\.max$/.test(m[2])) { const lim = p.res?.limits?.memory; return lim ? String(KG.incidentKit.qty(lim)) : 'max'; }
        return { pass: true };
      }),
      rule('top (?:pods?|po) --containers', s => {
        const rows = s.cluster.pods.filter(p => !p.crash);
        const out = tbl([['POD', 'NAME', 'CPU(cores)', 'MEMORY(bytes)'], ...rows.map(p => [p.name, 'scorer', '1m', p.rs === RL_V7 ? '220Mi' : '212Mi'])]);
        record(s, 'usage', out); return out;
      }),
      rule('top (?:pods?|po)(?: (risk-scorer-[\\w-]+))?', (s, m) => {
        const c = s.cluster, rows = c.pods.filter(p => !p.crash && (!m[1] || p.name === m[1]));
        if (m[1] && !rows.length) return bad(`error: metrics not available yet`);
        const out = tbl([['NAME', 'CPU(cores)', 'MEMORY(bytes)'], ...rows.map(p => [p.name, '1m', p.rs === RL_V7 ? '220Mi' : '212Mi'])]);
        record(s, 'usage', out); return out;
      }),
    ],
    writes: (install, sync) => [
      rule('delete (?:limits|limitranges?)[ /]platform-defaults', s => {
        const c = s.cluster; if (!c.lr) return notFound('limitranges', 'platform-defaults');
        c.lr = false; changed(s); return 'limitrange "platform-defaults" deleted from payments namespace';
      }),
      rule('rollout undo ' + dep + '[ /]risk-scorer', s => {
        const c = s.cluster, cur = canon(podSpec(c.manifest)) + '|' + c.restarts;
        const prev = c.sets.filter(x => x.key !== cur).sort((a, b) => b.revision - a.revision)[0];
        if (!prev) return bad('error: no rollout history found for deployment "risk-scorer"');
        c.manifest = KG.cloneCluster(c.manifest); c.manifest.spec.template.spec = KG.cloneCluster(prev.spec); c.restarts = Number(prev.key.split('|').pop());
        const was = c.want; sync(c, 'apply'); if (was && !c.want && c.live !== was) c.undone = was; changed(s);
        return "Warning: resource deployments/risk-scorer was previously managed with 'kubectl apply'. Rolling back will not update the kubectl.kubernetes.io/last-applied-configuration annotation, which may cause unexpected behavior on future 'kubectl apply' operations. Consider using 'kubectl apply' with your previous configuration file instead.\ndeployment.apps/risk-scorer rolled back";
      }),
      rule('delete (?:pods?|po)[ /](risk-scorer-[\\w-]+)', (s, m) => {
        const c = s.cluster, p = c.pods.find(x => x.name === m[1]);
        if (!p) return notFound('pods', m[1]);
        // Naya Pod usi ReplicaSet ka, par abhi ki LimitRange ke saath bante waqt (kind out-r2: v7 ka naya Pod bhi OOMKilled).
        const set = c.sets.find(x => x.name === p.rs), made = rlCreate(c, set.spec, set.name), sfx = podSuffix(p.name + 'd');
        if (made.kind === 'oom') Object.assign(p, rlCrash(p.rs, sfx, made, { age: '35s', restarts: '2 (32s ago)', rc: 2, ip: p.ip, node: p.node }));
        else if (made.kind === 'ok') {
          Object.assign(p, rlPod(p.rs, sfx, { res: made.res, ann: made.ann, age: '5s', ip: p.ip, node: p.node }));
          if (p.rs === c.want) { c.want = null; c.failMsg = null; c.history.push(c.live); c.live = p.rs; c.rolled = true; c.fresh = true;
            c.pods = [p, rlPod(p.rs, podSuffix(p.name + 'e'), { res: made.res, ann: made.ann, age: '3s', ip: '10.244.1.106' })]; }
        } else c.pods = c.pods.filter(x => x !== p);
        rlSort(c); changed(s);
        return `pod "${m[1]}" deleted from payments namespace`;
      }),
    ],
    goal: 'risk-scorer v8 ki release poori karo: dono Pods v8 par, Ready, aur OOMKilled nahi. Platform team ki LimitRange (platform-defaults) ko mat hatao. File risk-scorer.yaml hai.',
    tasks: [seen('Naya Pod baar-baar kyun gir raha hai? Pod ko describe karo: Last State aur Limits dekho.', 'oom'),
      seen('Limit aayi kahan se? File mein toh likhi nahi. Pod ki Annotations ya namespace ki LimitRange dekho.', 'lr'),
      seen('Model asal mein kitni memory leta hai? Purane chalte Pods ko naapo (kubectl top pod).', 'usage'),
      after('Fix ke baad rollout status: v8 ke dono Pods chal rahe, aur file mein apni memory request aur limit likhi hai.', 'done', rlOK)],
    solution: ['kubectl get pods', 'kubectl describe pod ' + RL_V8 + '-npcdz', 'kubectl describe limitrange platform-defaults', 'kubectl top pod',
      edit(rlFile, '        readinessProbe:\n', '        resources:\n          requests:\n            memory: 256Mi\n          limits:\n            memory: 384Mi\n        readinessProbe:\n'),
      'kubectl apply -f risk-scorer.yaml', 'kubectl rollout status deploy/risk-scorer'],
    why: ['Naya v8 Pod 0/1, CrashLoopBackOff. Purane v7 Pods theek chal rahe hain.',
      'Last State: OOMKilled, Exit Code 137. Limits mein memory 128Mi. Annotation: "LimitRanger plugin set ... memory limit". Yeh limit file se nahi aayi.',
      'Namespace ki LimitRange: jo container limit na likhe, use 128Mi milti hai.',
      'Purane Pods (LimitRange se pehle bane) 220Mi le rahe hain. 128Mi mein model load hote hi container mara.',
      'File mein apni memory: request 256Mi (asli use ke paas), limit 384Mi (thodi jagah ke saath). Ab LimitRange memory nahi bharegi. CPU file mein nahi likha, isliye CPU ki request/limit abhi bhi LimitRange se aati hai (100m/500m).',
      'Deployment nayi template ke saath rollout karta hai.',
      'Rollout poora, dono Pods v8 par.'],
    hints: ['Naye Pod ko describe karo. Last State mein Reason dekho, aur Limits mein memory. Phir socho: file mein toh limit thi hi nahi, toh aayi kahan se? Annotations padho.',
      'Namespace mein LimitRange hai. Jo container apni limit nahi likhta, use 128Mi default milti hai. kubectl top pod se purane Pod ki asli memory naapo, phir file mein apni request aur limit likho: request asli use ke paas, limit kam se kam 256Mi (thodi jagah chhodo). LimitRange ko mat hatao.'],
    cause: 'Pichhli raat platform team ne payments namespace mein LimitRange lagayi. Jo container apni limit nahi likhta, use ab 128Mi memory limit milti hai. risk-scorer ne kabhi limit likhi hi nahi thi. Purane v7 Pods LimitRange se pehle bane the, isliye bina limit chal rahe the. v8 ka naya Pod bana toh use 128Mi mila. Model ~220Mi leta hai, isliye load hote hi container OOMKilled hua, baar-baar.',
    successText: 'risk-scorer v8 par hai. Memory ki request aur limit ab file mein likhi hai.<br>Agli baar: hamesha apni memory request aur limit likho. Na likho, toh namespace ki LimitRange chupchaap apni default daal deti hai. Aur rollout undo yahan nahi bachata: purane template ke naye Pod ko bhi wahi default milti hai.',
  });
  // ───────────────────────── 32. inc-peer-dns ─────────────────────────
  const rfFile = 'ledger-raft-svc.yaml';
  const rfSource = `# ledger-raft ke Pods ek-doosre ko isi Service ke naam se dhoondhte hain:
# ledger-raft-0.ledger-raft, ledger-raft-1.ledger-raft, ledger-raft-2.ledger-raft
apiVersion: v1
kind: Service
metadata:
  name: ledger-raft
  namespace: payments
spec:
  clusterIP: None
  selector:
    app: ledger-raft
  ports:
  - name: peer
    port: 7000
`;
  const RF_CLIENT_SRC = `# Apps ledger se isi Service par baat karti hain (port 8080).
apiVersion: v1
kind: Service
metadata:
  name: ledger
  namespace: payments
spec:
  selector:
    app: ledger-raft
  ports:
  - name: api
    port: 8080
`;
  const RF_SCRIPT = `trap 'exit 0' TERM
ns=$(cat /var/run/secrets/kubernetes.io/serviceaccount/namespace)
while true; do
  n=0
  for i in 0 1 2; do nslookup ledger-raft-$i.ledger-raft.$ns.svc.cluster.local >/dev/null 2>&1 && n=$((n+1)); done
  if [ $n -ge 2 ]; then
    [ -f /tmp/ready ] || echo "quorum mila: $n/3 peers. Leader election ho gaya."
    touch /tmp/ready
  else
    rm -f /tmp/ready; echo "peers mile: $n/3. Quorum ke liye 2 chahiye. Ruk raha hoon..."
  fi
  sleep 5 & wait $!
done
`;
  const RF_STS_SRC = `# Kal ki release (revision 2): Pod tabhi Ready jab use quorum mile.
# Isse ledger Service (client) sirf leader wale Pods ko traffic deti hai.
apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: ledger-raft
  namespace: payments
spec:
  serviceName: ledger-raft
  replicas: 3
  podManagementPolicy: Parallel
  selector:
    matchLabels:
      app: ledger-raft
  template:
    metadata:
      labels:
        app: ledger-raft
    spec:
      terminationGracePeriodSeconds: 2
      containers:
      - name: raft
        image: busybox:1.36
        command: ["sh", "-c"]
        args:
        - |
${RF_SCRIPT.split('\n').map(l => l ? '          ' + l : '').join('\n')}
        readinessProbe:
          exec:
            command: ["cat", "/tmp/ready"]
          periodSeconds: 3
`;
  const rfSts = KG.yaml.parse(RF_STS_SRC), rfClient = KG.yaml.parse(RF_CLIENT_SRC);
  const RF_FQ = 'payments.svc.cluster.local', RF_CLIENT_IP = '10.96.78.156', RF_CREATED = 'Sun, 15 Nov 2026 10:12:09 +0000';
  // kind out-d: pehli baar ke IP aur nodes. Restart ke baad naye IP (gen badhta hai).
  const RF_IP0 = ['10.244.1.99', '10.244.2.171', '10.244.1.100'], RF_NODE = ['gurukul-worker', 'gurukul-worker2', 'gurukul-worker'];
  const rfIP = (c, i) => c.gens[i] ? '10.244.' + (i === 1 ? 2 : 1) + '.' + (160 + 3 * c.gens[i] + i) : RF_IP0[i];
  const rfSelOK = c => !c.deleted && c.manifest.spec?.selector?.app === 'ledger-raft' && (c.manifest.spec.ports || []).some(p => p.port === 7000);
  const rfPublish = c => !c.deleted && c.manifest.spec?.publishNotReadyAddresses === true;
  const rfQuorum = c => rfSelOK(c) && (rfPublish(c) || c.noProbe);   // peers DNS mein dikhte hain → 2/3 mile → quorum
  const rfReady = c => c.noProbe || rfQuorum(c);
  const rfOK = c => rfQuorum(c) && rfPublish(c) && !c.noProbe && !c.clientPublish;
  const rfAge = (c, i) => c.gens[i] ? ['40s', '38s', '39s'][i] : '14m';
  const rfPods = c => [0, 1, 2].map(i => ({ name: 'ledger-raft-' + i, i, ip: rfIP(c, i), node: RF_NODE[i], age: rfAge(c, i),
    ready: rfReady(c) ? '1/1' : '0/1', status: 'Running', restarts: 0,
    labels: { app: 'ledger-raft', 'apps.kubernetes.io/pod-index': String(i), 'controller-revision-hash': 'ledger-raft-' + (c.noProbe ? '7c9d5f6b48' : '5b795849bb'), 'statefulset.kubernetes.io/pod-name': 'ledger-raft-' + i } }));
  const rfSpec = c => { const sp = KG.cloneCluster(rfSts.spec.template.spec); if (c.noProbe) delete sp.containers[0].readinessProbe; return sp; };
  const RF_STUCK = 'peers mile: 0/3. Quorum ke liye 2 chahiye. Ruk raha hoon...', RF_WON = 'quorum mila: 3/3 peers. Leader election ho gaya.';
  function rfLogs(c, i) {
    const fresh = !!c.gens[i], lines = Array(fresh ? (c.noProbe ? 1 : 2) : 20).fill(RF_STUCK);
    if (rfQuorum(c)) lines.push(RF_WON);
    return lines.join('\n');
  }
  const rfPodEvents = (c, p) => {
    const ev = podEvents(p.name, p.node, rfSpec(c), { age: p.age, started: p.age });
    if (!rfReady(c)) ev.push(['Warning', 'Unhealthy', p.age === '14m' ? '2s (x280 over 14m)' : '2s (x9 over 25s)', 'kubelet', "spec.containers{raft}: Readiness probe failed: cat: can't open '/tmp/ready': No such file or directory"]);
    return ev;
  };
  const NS_HEAD = 'Server:\t\t10.96.0.10\nAddress:\t10.96.0.10:53\n';
  const nx = name => bad(NS_HEAD + `\n** server can't find ${name}: NXDOMAIN\n\n** server can't find ${name}: NXDOMAIN\n\ncommand terminated with exit code 1`);
  const found = (name, ips) => NS_HEAD + '\n\n' + ips.map(ip => `Name:\t${name}\nAddress: ${ip}`).join('\n') + '\n';
  // Headless slice: sab Pods dikhte hain; ready = Pod Ready, ya publishNotReadyAddresses (out-d, out-u).
  const rfSliceOrder = [1, 2, 0];
  const rfDescribeSvc = (c, headless) => {
    const pods = rfPods(c), show = headless ? (rfSelOK(c) && (rfPublish(c) || rfReady(c))) : (rfReady(c) || c.clientPublish);
    const port = headless ? 7000 : 8080, eps = show ? rfSliceOrder.map(i => pods[i].ip + ':' + port).join(',') : '';
    const sel = headless ? Object.entries(c.manifest.spec?.selector || {}).map(([k, v]) => k + '=' + v).join(',') : 'app=ledger-raft';
    return [['Name:', headless ? 'ledger-raft' : 'ledger'], ['Namespace:', 'payments'], ['Labels:', '<none>'], ['Annotations:', '<none>'], ['Selector:', sel],
      ['Type:', 'ClusterIP'], ['IP Family Policy:', 'SingleStack'], ['IP Families:', 'IPv4'], ['IP:', headless ? 'None' : RF_CLIENT_IP], ['IPs:', headless ? 'None' : RF_CLIENT_IP],
      ['Port:', headless ? 'peer  7000/TCP' : 'api  8080/TCP'], ['TargetPort:', port + '/TCP'], ['Endpoints:', eps], ['Session Affinity:', 'None'],
      ['Internal Traffic Policy:', 'Cluster'], ['Events:', '<none>']].map(([k, v]) => k.padEnd(26) + v).join('\n');
  };
  function rfDescribeSts(c) {
    const d = KG.cloneCluster(rfSts); d.spec.template.spec = rfSpec(c);
    const template = describeDeploy(d).split('Pod Template:\n')[1].split('\nConditions:')[0];
    const restarted = c.gens.some(Boolean);
    const ev = restarted ? [...[2, 1, 0].filter(i => c.gens[i]).map(i => ['Normal', 'SuccessfulDelete', '45s', 'statefulset-controller', `Delete Pod ledger-raft-${i} in StatefulSet ledger-raft successful`]),
      ...[0, 1, 2].filter(i => c.gens[i]).map(i => ['Normal', 'SuccessfulCreate', rfAge(c, i), 'statefulset-controller', `Create Pod ledger-raft-${i} in StatefulSet ledger-raft successful`])]
      : [0, 1, 2].map(i => ['Normal', 'SuccessfulCreate', '14m', 'statefulset-controller', `Create Pod ledger-raft-${i} in StatefulSet ledger-raft successful`]);
    return `Name:                   ledger-raft
Namespace:              payments
CreationTimestamp:      ${RF_CREATED}
Selector:               app=ledger-raft
Labels:                 <none>
Annotations:            <none>
Service Name:           ledger-raft
Pod Management Policy:  Parallel
Replicas:               3 desired | 3 total
Update Strategy:        RollingUpdate
  Partition:            0
  MaxUnavailable:       1
Persistent Volume Claim Retention Policy:
  WhenDeleted:  Retain
  WhenScaled:   Retain
Pods Status:    3 Running / 0 Waiting / 0 Succeeded / 0 Failed
Pod Template:
${template}
${'Volume Claims:'.padEnd(19)}<none>
Events:
` + describeTable([['Type', 'Reason', 'Age', 'From', 'Message'], ['----', '------', '----', '----', '-------'], ...ev]);
  }
  const rfSvcYaml = c => {
    const sp = c.manifest.spec;
    const doc = { apiVersion: 'v1', kind: 'Service', metadata: { creationTimestamp: '2026-11-15T10:12:09Z', name: 'ledger-raft', namespace: 'payments', resourceVersion: String(4411820 + c.gen), uid: 'b987e2e9-5704-4a8f-a283-4e2fa0265aaa' },
      spec: { ...sp, clusterIP: 'None', clusterIPs: ['None'], internalTrafficPolicy: sp.internalTrafficPolicy || 'Cluster', ipFamilies: ['IPv4'], ipFamilyPolicy: 'SingleStack',
        ports: (sp.ports || []).map(p => ({ protocol: 'TCP', targetPort: p.port, ...p })), sessionAffinity: 'None', type: 'ClusterIP' }, status: { loadBalancer: {} } };
    return withApplied(KG.incidentKit.format(doc), c.applied);
  };
  // ControllerRevision: wahi template wapas aaye toh purani revision naya number le leti hai (out-u: undo ke baad history 2, 3).
  function rfTemplate(c, probe) {
    if (!probe === c.noProbe) return false;
    const max = Math.max(...c.revs.map(r => r.n)), old = c.revs.find(r => r.probe === probe);
    c.revs = c.revs.filter(r => r !== old).concat({ n: max + 1, probe }); c.noProbe = !probe; rfRestart(c, [0, 1, 2]); return true;
  }
  const rfRestart = (c, which) => { for (const i of which) c.gens[i] = (c.gens[i] || 0) + 1; c.gen++; };
  // kind out-z: publishNotReadyAddresses mein string ("true") → API mana karti hai, kuch nahi badalta.
  const rfTypeErr = doc => 'The request is invalid: patch: Invalid value: "map[metadata:map[annotations:map[kubectl.kubernetes.io/last-applied-configuration:' +
    KG.incidentKit.goJSON({ ...doc, metadata: { annotations: {}, ...doc.metadata } }).replace(/\\/g, '\\\\').replace(/"/g, '\\"') +
    '\\n]] spec:map[publishNotReadyAddresses:' + doc.spec.publishNotReadyAddresses + ']]": unrecognized type: bool';
  const rfPatchTypeErr = v => bad('The request is invalid: patch: Invalid value: "map[spec:map[publishNotReadyAddresses:' + v + ']]": unrecognized type: bool');
  const rfNoHeadless = () => bad('Error from server (NotFound): services "ledger-raft" not found');
  // StatefulSet ka JSON/merge patch: sirf readinessProbe hatana/lagana samjha jaata hai.
  function rfPatchSts(s, args) {
    const c = s.cluster, a = words(args), get = k => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : a.find(x => x.startsWith(k + '='))?.slice(k.length + 1); };
    let patch; try { patch = JSON.parse(get('-p') ?? get('--patch')); } catch { return bad('error: unable to parse the patch: invalid JSON'); }
    const json = get('--type') === 'json', txt = JSON.stringify(patch);
    const removes = json ? patch.some(op => op.op === 'remove' && /\/containers\/0\/readinessProbe$/.test(op.path)) : /"readinessProbe":null/.test(txt);
    if (!removes) return bad('Yahan StatefulSet par sirf readinessProbe hatana chalta hai. Asli dikkat Pods ki DNS mein hai: Service dekho.');
    if (!rfTemplate(c, false)) return 'statefulset.apps/ledger-raft patched (no change)';
    changed(s); return 'statefulset.apps/ledger-raft patched';
  }
  const STS = '(?:sts|statefulsets?(?:\\.apps)?)', SVC = '(?:svc|services?)';
  // exec ke aam roop: `-c raft`, `pod/` prefix (kind: dono chalte hain).
  const RF_EXEC = '(?:-c raft |--container[ =]raft )?(?:pod/)?(ledger-raft-[0-2])(?: -c raft| --container[ =]raft)?';
  const rfMission = mission({
    resource: 'service', file: rfFile, source: rfSource, fileDesc: 'ledger-raft ki headless Service (peers ke liye)', manageDeletion: true,
    strict: true, names: c => [...rfPods(c).map(p => p.name), 'ledger-raft', 'ledger'],
    strictTypes: 'pods?|po|sts|statefulsets?|svc|services?|endpoints|ep|endpointslices?|all',
    cluster: { gen: 0, gens: [0, 0, 0], noProbe: false, revs: [{ n: 1, probe: false }, { n: 2, probe: true }], clientPublish: false, applied: KG.yaml.parse(rfSource), pods: [] },
    precheck: (s, doc) => {
      if (doc.spec?.publishNotReadyAddresses != null && typeof doc.spec.publishNotReadyAddresses !== 'boolean') return rfTypeErr(doc);
      if (doc.spec && doc.spec.clusterIP == null) doc.spec.clusterIP = 'None';   // file se hataya toh bhi API purana None rakhti hai (out-y)
      return '';
    },
    onInstall: s => { s.cluster.gen++; },
    files: {
      'ledger-svc.yaml': { editable: true, content: RF_CLIENT_SRC, desc: 'ledger ki client Service (apps isse baat karti hain)', apply: (s, text, docs) => {
        const d = docs?.[0]; if (!d || d.kind !== 'Service' || d.metadata?.name !== 'ledger') return bad('error: ek manifest chahiye');
        const err = KG.incidentKit.validateDoc(d, rfClient); if (err) return bad(err);
        if (d.spec?.publishNotReadyAddresses != null && typeof d.spec.publishNotReadyAddresses !== 'boolean') return bad(rfTypeErr(d));
        const pub = d.spec?.publishNotReadyAddresses === true, c = s.cluster;
        if (pub === c.clientPublish && canon(d.spec) === canon({ ...rfClient.spec, ...(pub ? { publishNotReadyAddresses: true } : {}) })) return 'service/ledger unchanged';
        c.clientPublish = pub; changed(s); return 'service/ledger configured';
      } },
      'ledger-raft.yaml': { editable: true, content: RF_STS_SRC, desc: 'ledger-raft StatefulSet (kal ki release, revision 2)', apply: (s, text, docs) => {
        const d = docs?.[0]; if (!d || d.kind !== 'StatefulSet') return bad('error: ek manifest chahiye');
        const c = s.cluster, probe = !!d.spec?.template?.spec?.containers?.[0]?.readinessProbe;
        const rest = x => { const y = KG.cloneCluster(x); delete y.spec.template.spec.containers[0].readinessProbe; return canon(y); };
        if (rest(d) !== rest(rfSts)) return bad('Yahan StatefulSet mein sirf readinessProbe ka badlaav chalta hai. Asli dikkat Pods ki DNS mein hai: Service dekho.');
        if (!rfTemplate(c, probe)) return 'statefulset.apps/ledger-raft unchanged';
        changed(s); return 'statefulset.apps/ledger-raft configured';
      } },
    },
    reads: [
      rule('get (?:pods?|po)(?: -l app=ledger-raft)?( -o wide)?', (s, m) => tbl([['NAME', 'READY', 'STATUS', 'RESTARTS', 'AGE', ...(m[1] ? ['IP', 'NODE', 'NOMINATED NODE', 'READINESS GATES'] : [])],
        ...rfPods(s.cluster).map(p => [p.name, p.ready, p.status, 0, p.age, ...(m[1] ? [p.ip, p.node, '<none>', '<none>'] : [])])])),
      rule(`get ${STS}(?:[ /]ledger-raft)?( -o wide)?`, (s, m) => tbl([['NAME', 'READY', 'AGE', ...(m[1] ? ['CONTAINERS', 'IMAGES'] : [])],
        ['ledger-raft', (rfReady(s.cluster) ? 3 : 0) + '/3', '23d', ...(m[1] ? ['raft', 'busybox:1.36'] : [])]])),
      rule(`describe ${STS}(?:[ /]ledger-raft)?`, s => rfDescribeSts(s.cluster)),
      rule('describe (?:pods?|po)[ /](ledger-raft-[0-2])', (s, m) => { const c = s.cluster, p = rfPods(c)[Number(m[1].slice(-1))];
        return describePod(p, rfSpec(c), { owner: 'StatefulSet/ledger-raft', events: rfPodEvents(c, p), started: c.gens[p.i] ? 'Tue, 08 Dec 2026 21:58:01 +0000' : 'Tue, 08 Dec 2026 21:44:12 +0000', stateStarted: c.gens[p.i] ? 'Tue, 08 Dec 2026 21:58:02 +0000' : 'Tue, 08 Dec 2026 21:44:13 +0000' }); }),
      rule('logs (?:-f |--follow |-c raft |--container[ =]raft )*(?:pod/)?(ledger-raft-[0-2])((?: --tail[ =]\\d+| -f| --follow| -c raft| --container[ =]raft)*)', (s, m) => {
        const c = s.cluster, out = tailOf(rfLogs(c, Number(m[1].slice(-1))), m);
        if (out.includes(RF_STUCK)) record(s, 'stuck', out);
        if (out.includes(RF_WON) && rfOK(c)) record(s, 'quorum', out);
        return out;
      }),
      // kind out-z2: logs ke baaki aam roop.
      rule(`logs ${STS}/ledger-raft((?: --tail[ =]\\d+| -f| --follow| -c raft| --container[ =]raft)*)`, (s, m) => {
        const c = s.cluster, out = tailOf(rfLogs(c, 0), m);
        if (out.includes(RF_STUCK)) record(s, 'stuck', out);
        if (out.includes(RF_WON) && rfOK(c)) record(s, 'quorum', out);
        return 'Found 3 pods, using pod/ledger-raft-0\n' + out;
      }),
      rule('logs (?:-l |--selector[ =])app=ledger-raft((?: --tail[ =]\\d+| -c raft| --container[ =]raft)*)', (s, m) => {
        const c = s.cluster, n = Number((m[1].match(/--tail[ =](\d+)/) || [0, 10])[1]);   // -l par kubectl default --tail=10 leta hai
        const out = [0, 1, 2].map(i => rfLogs(c, i).split('\n').slice(-n).join('\n')).join('\n');
        if (out.includes(RF_STUCK)) record(s, 'stuck', out);
        if (out.includes(RF_WON) && rfOK(c)) record(s, 'quorum', out);
        return out;
      }),
      rule('logs (?:pod/)?(ledger-raft-[0-2]) (?:-p|--previous)(?:=true)?', (s, m) => bad(`Error from server (BadRequest): previous terminated container "raft" in pod "${m[1]}" not found`)),
      rule('logs (?:pod/)?(ledger-raft-[0-2]) (?:-c |--container[ =])(?!raft$)(\\S+)', (s, m) => bad(`error: container ${m[2]} is not valid for pod ${m[1]} out of: raft`)),
      rule(`get ${SVC}(?:[ /](ledger-raft|ledger))?( -o wide)?`, (s, m) => {
        const c = s.cluster;
        if (m[1] === 'ledger-raft' && c.deleted) return rfNoHeadless();
        const rows = [['ledger', 'ClusterIP', RF_CLIENT_IP, '<none>', '8080/TCP', '23d', 'app=ledger-raft'], ...(c.deleted ? [] : [['ledger-raft', 'ClusterIP', 'None', '<none>', '7000/TCP', '23d', 'app=ledger-raft']])]
          .filter(r => !m[1] || r[0] === m[1]);
        return tbl([['NAME', 'TYPE', 'CLUSTER-IP', 'EXTERNAL-IP', 'PORT(S)', 'AGE', ...(m[2] ? ['SELECTOR'] : [])], ...rows.map(r => m[2] ? r : r.slice(0, 6))]);
      }),
      rule(`get ${SVC}[ /]ledger-raft (?:-o[ =]?|--output[ =])yaml`, s => s.cluster.deleted ? rfNoHeadless() : rfSvcYaml(s.cluster)),
      rule(`describe ${SVC}[ /](ledger-raft|ledger)`, (s, m) => m[1] === 'ledger-raft' && s.cluster.deleted ? rfNoHeadless() : rfDescribeSvc(s.cluster, m[1] === 'ledger-raft')),
      rule('get endpointslices?(?:\\.discovery\\.k8s\\.io)?(?: -l kubernetes\\.io/service-name=(ledger-raft|ledger))?', (s, m) => {
        const c = s.cluster, pods = rfPods(c), ips = rfSliceOrder.map(i => pods[i].ip).join(',');
        const rows = [['ledger-raft-9bf75', 'IPv4', '7000', c.deleted ? '' : ips, '23d'], ['ledger-x5p7m', 'IPv4', '8080', ips, '23d']]
          .filter(r => !c.deleted || r[0] !== 'ledger-raft-9bf75').filter(r => !m[1] || r[0].startsWith(m[1] + '-'));
        return rows.length ? tbl([['NAME', 'ADDRESSTYPE', 'PORTS', 'ENDPOINTS', 'AGE'], ...rows]) : 'No resources found in payments namespace.';
      }),
      rule('get (?:endpoints|ep)', s => { const c = s.cluster, pods = rfPods(c), list = port => pods.map(p => p.ip).sort().map(ip => ip + ':' + port).join(',');
        return 'Warning: v1 Endpoints is deprecated in v1.33+; use discovery.k8s.io/v1 EndpointSlice\n' + tbl([['NAME', 'ENDPOINTS', 'AGE'],
          ['ledger', rfReady(c) || c.clientPublish ? list(8080) : '', '23d'], ...(c.deleted ? [] : [['ledger-raft', rfSelOK(c) && (rfReady(c) || rfPublish(c)) ? list(7000) : '', '23d']])]); }),
      rule(`rollout status ${STS}[ /]ledger-raft(?: (?:--watch(?:=false|=true)?|--timeout[ =][\\w.]+))*`, (s, m) => {
        const c = s.cluster;
        if (!rfReady(c)) { const l = 'Waiting for 3 pods to be ready...'; return m[0].includes('--timeout') ? bad(l + '\nerror: timed out waiting for the condition') : l; }
        const out = 'partitioned roll out complete: 3 new pods have been updated...';
        if (rfOK(c)) record(s, 'quorum', out);
        return out;
      }),
      rule(`rollout history ${STS}[ /]ledger-raft`, s => 'statefulset.apps/ledger-raft \nREVISION  CHANGE-CAUSE\n' + s.cluster.revs.map(r => r.n).sort((a, b) => a - b).map(n => String(n).padEnd(10) + '<none>\n').join('') + '\n'),
      eventView(c => !rfReady(c) ? [0, 1, 2].map(i => ['2s', 'Warning', 'Unhealthy', 'pod/ledger-raft-' + i, "Readiness probe failed: cat: can't open '/tmp/ready': No such file or directory"])
        : c.gens.some(Boolean) ? [0, 1, 2].map(i => [rfAge(c, i), 'Normal', 'Started', 'pod/ledger-raft-' + i, 'Container started']) : [], () => {}),
      remote(RF_EXEC, 'nslookup (\\S+)(?: 10\\.96\\.0\\.10)?', (s, m) => {
        const c = s.cluster, q = m[2], pods = rfPods(c);
        let x;
        if ((x = q.match(/^ledger-raft-([0-2])\.ledger-raft$/))) return bad(nx(q).err + '\nTip: busybox ka nslookup aadhe naam (ledger-raft-1.ledger-raft) ko poora nahi karta, isliye yeh hamesha NXDOMAIN deta hai. Poora naam likho: ' + q + '.' + RF_FQ);
        if (!q.includes('.')) return bad(`Tip: poora naam likho: ${q}.${RF_FQ}. Chhota naam busybox ka nslookup theek se poora nahi karta.`);
        // Cluster DNS khud theek hai: Kubernetes ke apne naam milte hain (kind v1.37: kubernetes → 10.96.0.1, kube-dns → 10.96.0.10).
        const sys = { 'kubernetes.default.svc.cluster.local': '10.96.0.1', 'kube-dns.kube-system.svc.cluster.local': '10.96.0.10' }[q.replace(/\.$/, '')];
        if (sys) { const out = found(q.replace(/\.$/, ''), [sys]); return sys === '10.96.0.10' ? out.replace('\n\n\n', '\n\n') : out; }
        if (!/\.cluster\.local\.?$/.test(q)) return bad('Tip: yahan bahar (internet) ke naam nahi dekhe jaate. Cluster ke andar ke poore naam dekho, jaise ledger-raft-1.ledger-raft.' + RF_FQ);
        if ((x = q.match(new RegExp('^ledger-raft-([0-2])\\.ledger-raft\\.' + RF_FQ.replace(/\./g, '\\.') + '\\.?$')))) {
          if (!rfQuorum(c) && !(rfSelOK(c) && rfReady(c))) { record(s, 'nxdomain'); return nx(q.replace(/\.$/, '')); }
          return found(q.replace(/\.$/, ''), [pods[Number(x[1])].ip]);
        }
        if (q.replace(/\.$/, '') === 'ledger-raft.' + RF_FQ) {
          if (!rfQuorum(c) && !(rfSelOK(c) && rfReady(c))) { record(s, 'nxdomain'); return nx(q.replace(/\.$/, '')); }
          return found(q.replace(/\.$/, ''), [2, 1, 0].map(i => pods[i].ip));
        }
        if (q.replace(/\.$/, '') === 'ledger.' + RF_FQ) return found(q.replace(/\.$/, ''), [RF_CLIENT_IP]);
        return nx(q.replace(/\.$/, ''));
      }),
      remote(RF_EXEC, 'cat /tmp/ready', s => rfReady(s.cluster) && !s.cluster.noProbe ? '' : rfReady(s.cluster) ? ''
        : bad("cat: can't open '/tmp/ready': No such file or directory\ncommand terminated with exit code 1")),
    ],
    writes: install => [
      rule(`patch ${SVC}[ /]ledger-raft .*"publishNotReadyAddresses": ?"([^"]*)".*`, (s, m) => rfPatchTypeErr(m[1])),
      patchRule(SVC, 'ledger-raft', install),
      rule(`patch ${SVC}[ /]ledger (.+)`, (s, m) => {
        const c = s.cluster, a = words(m[1]), i = a.findIndex(x => x === '-p' || x === '--patch');
        let p; try { p = JSON.parse(i >= 0 ? a[i + 1] : a.find(x => /^(?:-p|--patch)=/.test(x)).replace(/^[^=]+=/, '')); } catch { return bad('error: unable to parse the patch: invalid JSON'); }
        const v = Array.isArray(p) ? p.find(op => /\/spec\/publishNotReadyAddresses$/.test(op.path))?.value : p?.spec?.publishNotReadyAddresses;
        if (v === undefined) return bad('Yahan ledger Service par sirf publishNotReadyAddresses ka patch chalta hai.');
        if (typeof v !== 'boolean') return rfPatchTypeErr(v);
        if (Boolean(v) === c.clientPublish) return 'service/ledger patched (no change)';
        c.clientPublish = Boolean(v); changed(s); return 'service/ledger patched';
      }),
      rule(`delete ${SVC}[ /]ledger-raft`, s => { const c = s.cluster; if (c.deleted) return rfNoHeadless();
        c.deleted = true; changed(s); return 'service "ledger-raft" deleted from payments namespace'; }),
      rule(`patch ${STS}[ /]ledger-raft (.+)`, (s, m) => rfPatchSts(s, m[1])),
      rule(`rollout restart ${STS}[ /]ledger-raft`, s => { rfRestart(s.cluster, [0, 1, 2]); changed(s); return 'statefulset.apps/ledger-raft restarted'; }),
      rule(`rollout undo ${STS}[ /]ledger-raft`, s => { const c = s.cluster, prev = [...c.revs].sort((a, b) => b.n - a.n)[1];
        rfTemplate(c, prev.probe); changed(s);
        return "Warning: resource statefulsets/ledger-raft was previously managed with 'kubectl apply'. Rolling back will not update the kubectl.kubernetes.io/last-applied-configuration annotation, which may cause unexpected behavior on future 'kubectl apply' operations. Consider using 'kubectl apply' with your previous configuration file instead.\nstatefulset.apps/ledger-raft rolled back"; }),
      rule('delete (?:pods?|po)(?:[ /](ledger-raft-[0-2])| --all| -l app=ledger-raft)', (s, m) => {
        const which = m[1] ? [Number(m[1].slice(-1))] : [0, 1, 2]; rfRestart(s.cluster, which); changed(s);
        return which.map(i => `pod "ledger-raft-${i}" deleted from payments namespace`).join('\n');
      }),
    ],
    goal: 'ledger-raft ke teeno Pods ko quorum dilao, taaki ledger writes wapas chalein. Readiness probe (quorum ke baad hi Ready) kal ki release ka naya rule hai: use mat hatao. Aur apps wali ledger Service sirf Ready Pods ko traffic de. File ledger-raft-svc.yaml hai.',
    tasks: [seen('Pods Ready kyun nahi? Kisi ek Pod ke logs padho.', 'stuck'),
      seen('Peers ek-doosre ko dhoondh paate hain? Pod ke andar se peer ka poora naam nslookup karo: ledger-raft-1.ledger-raft.payments.svc.cluster.local', 'nxdomain'),
      after('Fix ke baad StatefulSet ka rollout status (ya logs mein "quorum mila"). Readiness probe aur ledger Service waise hi rahein.', 'quorum', rfOK)],
    solution: ['kubectl get pods', 'kubectl logs ledger-raft-0', 'kubectl exec ledger-raft-0 -- nslookup ledger-raft-1.ledger-raft.payments.svc.cluster.local', 'kubectl describe svc ledger-raft',
      edit(rfFile, 'spec:\n  clusterIP: None\n', 'spec:\n  clusterIP: None\n  publishNotReadyAddresses: true\n'),
      'kubectl apply -f ledger-raft-svc.yaml', 'kubectl get pods', 'kubectl rollout status sts/ledger-raft'],
    why: ['Teeno Pods Running hain, par 0/1 Ready.',
      'Har Pod bol raha hai: "peers mile: 0/3". Use 2 peers chahiye, tab quorum banega.',
      'Peer ka naam DNS mein hai hi nahi (NXDOMAIN). Headless Service sirf Ready Pods ke naam DNS mein daalti hai.',
      'Endpoints khaali: koi Pod Ready nahi. Ready hone ke liye quorum chahiye, aur quorum ke liye DNS. Gol ghera (deadlock).',
      'publishNotReadyAddresses: true: headless Service ab har Pod ka naam DNS mein daalti hai, Ready ho ya nahi. Peers ko bas ek-doosre ka pata chahiye.',
      'Sirf headless Service badli. Apps wali ledger Service ab bhi sirf Ready Pods ko traffic deti hai.',
      'Kuch second mein teeno 1/1: peers mile, quorum bana, readiness pass.',
      'StatefulSet poora Ready.'],
    hints: ['Logs batate hain ki Pod kis cheez ka intezaar kar raha hai. Phir Pod ke andar se peer ka poora DNS naam nslookup karo: ledger-raft-1.ledger-raft.payments.svc.cluster.local',
      'Headless Service DNS mein sirf Ready Pods ke naam daalti hai. Par Pod Ready tabhi hota hai jab peers DNS mein mil jaayein. Headless Service (ledger-raft) mein publishNotReadyAddresses: true lagao. Readiness probe ko mat chhedo.'],
    cause: 'Kal ki release mein readiness probe aaya: Pod tabhi Ready jab use quorum mile. Rolling update mein yeh chal gaya, kyunki purane Pods Ready the aur DNS mein the. Raat ko node pool ke upgrade mein teeno Pods ek saath restart hue. Ab koi bhi Ready nahi, isliye headless Service ne kisi ka naam DNS mein nahi daala. Peers ek-doosre ko dhoondh nahi paaye, quorum nahi bana, aur koi Ready nahi hua. Gol ghera.',
    successText: 'Teeno ledger-raft Pods Ready hain. Quorum bana, ledger writes wapas.<br>Agli baar: peers ke liye wali headless Service par publishNotReadyAddresses: true lagao. Readiness sirf traffic ke liye hai, peers ko dhoondhne ke liye nahi.',
  });
  // File se apply → last-applied bhi badalta hai (patch se nahi).
  { const f = rfMission.files[rfFile], orig = f.apply;
    f.apply = (s, text, docs) => {
      // kind out-z: wahi file dobara → "unchanged".
      if (!s.cluster.deleted && docs?.length === 1 && canon(docs[0]) === canon(s.cluster.applied)) return 'service/ledger-raft unchanged';
      const out = orig(s, text, docs); if (typeof out === 'string' && !/^error|invalid/i.test(out) && docs?.[0]) s.cluster.applied = KG.cloneCluster(docs[0]); return out; }; }

  KG.registerLevels('incidents', [
    level({
      start: './setup.sh', id: 'inc-webhook-deadlock', dir: '48-webhook-deadlock', icon: '🛂', title: 'Chowkidaar ne khud ko roka', badge: 'Webhook Ka Taala', mission: whMission,
      story: 'Yahan do cheezon ka naam <code>policy-guard</code> hai. <b>Webhook</b> ek rule-list hai: woh API ko bolti hai ki naya Pod banne se pehle guard se poochho. <b>Guard</b> <code>platform</code> namespace ka Pod hai, jo haan ya na bolta hai. Webhook 12 din se laga hai. Kal raat security team ne har namespace par label <code>chaipay.io/policy=enforced</code> laga diya, <code>platform</code> par bhi. Raat 2 baje platform team ki upgrade script ne guard ke saare Pods band kiye, phir naya Pod maanga. Guard tab se wapas nahi aaya. 14 minute se pay-api v2 ka rollout bhi atka hai. Wahi upgrade script yahan <code>./guard-upgrade.sh</code> hai.',
      tools: '<code>kubectl describe rs</code> ke Events batate hain ki ReplicaSet naya Pod kyun nahi bana paaya. <code>kubectl -n platform ...</code> se guard ka namespace dekho. <code>kubectl describe validatingwebhookconfiguration policy-guard</code> batata hai ki webhook kin namespaces ko jaanchta hai. <code>kubectl get ns --show-labels</code> namespaces ke labels dikhata hai. <code>kubectl run x --image=busybox --dry-run=server</code> Pod banaye bina webhook ka jawab dikhata hai.',
      objectives: ['FailedCreate ke message se pahuncho ki Pod ko webhook rok raha hai.', 'Webhook ka selector aise badlo ki guard khud ko na roke, aur policy lagi rahe.'],
      success: ['Main bata sakta hoon ki failurePolicy Fail wala webhook khud ko kaise rok leta hai.', 'Main jaanta hoon ki webhook ke selector se kaunse namespaces bahar rakhne chahiye.'],
      first: [
        question('pay-api ka naya ReplicaSet 0/1. Event: "failed calling webhook ... connection refused". Iska matlab?', ['Image pull mein dikkat hai, registry band', 'Guard ko bulaya, par guard nahi mila', 'Node par Pod ke liye jagah nahi'], 1,
          ['Image ki dikkat Pod bante hi aati hai. Yahan Pod bana hi nahi.', 'API Pod banane se pehle webhook (guard) se poochhti hai. Guard ke address par koi sun nahi raha.', 'Jagah ki dikkat scheduler bolta hai ("Insufficient ..."). Yahan Pod bana hi nahi.']),
        question('failurePolicy: Fail hai, aur guard band. Naya Pod?', ['Bina jaanch ban jaata hai', 'API Pod ko mana kar deti hai', 'Guard ke aane ka intezaar karta hai'], 1,
          ['Yeh Ignore ka kaam hai.', 'Fail ka matlab: guard se jawab na mile, toh mana. ReplicaSet baad mein phir try karta hai.', 'API intezaar nahi karti. Mana karti hai, aur ReplicaSet baar-baar try karta hai.'])],
      transfer: [
        question('cert-manager ka webhook bhi failurePolicy Fail hai, aur uska selector cert-manager ka apna namespace bhi pakadta hai. cert-manager ka Pod gira. Kya hoga?', ['Kuch nahi, kyunki Kubernetes webhook ke apne Pods chhod deta hai', 'Wahi gol ghera: naya cert-manager Pod nahi banega', 'Sirf certificates thodi der se banenge'], 1,
          ['Kubernetes khud kuch nahi chhodta. Selector jo pakde, woh jaanch mein.', 'Naya Pod banane ke liye webhook chahiye, aur webhook usi Pod mein hai.', 'Certificates hi nahi, us namespace ka koi Pod nahi banega.']),
        question('Webhook ka selector kube-system bhi pakadta hai. Guard band. Sabse bada khatra?', ['Sirf payments ke Pods rukenge', 'CoreDNS jaise system Pods bhi nahi banenge', 'Kuch nahi, kyunki system Pods hamesha bahar hote hain'], 1,
          ['Selector jo pakde, sab rukte hain.', 'System Pod gira toh wapas nahi aayega. Poora cluster beemar.', 'Validating webhooks kube-system ko apne aap nahi chhodte. Selector mein khud bahar rakho.'])],
      interview: [
        question('Teammate bola: "failurePolicy Ignore kar do." Kya hoga?', ['Sab theek: guard bhi chalega aur policy bhi lagi rahegi', 'Guard band hote hi policy chupchaap band', 'API Ignore wali value mana kar degi'], 1,
          ['Abhi theek dikhega. Par jab bhi guard band hoga, policy bina awaaz band.', 'Ignore: guard na mile toh Pod bina jaanch ban jaata hai. Security team ko pata bhi nahi chalega.', 'Ignore ek sahi value hai (Fail ya Ignore).']),
        question('Webhook config hi delete kar do?', ['Guard aur pay-api chalenge, par policy khatam', 'Cluster ka API server restart hoga', 'Kuch nahi hoga, guard khud webhook wapas lagata hai'], 0,
          ['Atkaav khul jaayega. Par security team ki policy bhi gayi.', 'API server ko kuch nahi hota.', 'Webhook config security team ki repo se aati hai. Guard use nahi banata.']),
        question('Guard ka agla upgrade cluster na roke, iska pakka raasta?', ['Guard ke 3 replicas kar do, bas', 'Guard ka namespace selector se bahar (NotIn)', 'payments namespace ka policy label hata do aur dobara lagao'], 1,
          ['Replicas madad karte hain. Par teeno ek saath gire (upgrade script, node band), toh wahi gol ghera.', 'Guard ke apne Pods jaanch mein hi nahi. Guard hamesha wapas aa sakta hai.', 'payments ka label hatane se policy hi hat jaati hai. Guard phir bhi atka rehta hai.'])],
      cards: [['ReplicaSet Event: "failed calling webhook ... connection refused"?', 'Webhook ka server (guard) band hai. failurePolicy Fail hai, toh har naya Pod mana.'],
        ['Webhook khud ko rok raha hai?', 'Uske apne namespace ko selector se bahar rakho: kubernetes.io/metadata.name NotIn [us namespace]. Us namespace mein sirf guard chalao.'],
        ['Webhook ka jawab bina Pod banaye dekhna hai?', 'kubectl run test --image=busybox --dry-run=server']],
      practice: 'Guard ke ReplicaSet ke Events padho. Webhook ke selector se guard ka namespace bahar karo. Phir ./guard-upgrade.sh chalao aur pay-api ka rollout dekho.',
    }),
    level({
      start: './setup.sh', id: 'inc-job-lost-logs', dir: '49-job-lost-logs', icon: '🧾', title: 'Job fail, logs gayab', badge: 'Job Ka Saboot', mission: jbMission,
      story: 'Raat 1 baje ledger ka migration v42 chala. Woh ek Job hai. Job Failed ho gayi. Aaj ki release is migration ke bina nahi ja sakti. On-call ne logs maange, par Job ka koi Pod hi nahi mila. Kisi ko nahi pata ki error kya tha.',
      tools: '<code>kubectl get jobs</code> Job ka haal dikhata hai. <code>kubectl describe job</code> ke Events batate hain ki Job ne apne Pods ke saath kya kiya. <code>kubectl logs job/NAAM</code> Job ke kisi Pod ke logs dikhata hai. <code>kubectl get svc</code> Services ke asli naam dikhata hai. <b>restartPolicy</b> = container fail ho toh kya ho. <code>OnFailure</code> = usi Pod ke andar container dobara chalao. <b>backoffLimit</b> = Job kitni baar dobara try karegi, phir haar maan legi. <b>job-controller</b> = Kubernetes ka woh hissa jo Job ke Pods banata aur hatata hai.',
      objectives: ['Samjho ki Job ka Pod, logs ke saath, kab delete hota hai.', 'Fail Pod bacha kar asli error dhoondho, phir fix karo.'],
      success: ['Main bata sakta hoon ki OnFailure aur Never mein logs ka kya hota hai.', 'Main jaanta hoon ki Job ki template badalni ho toh kya karna padta hai.'],
      first: [
        question('Job Failed. kubectl logs job/ledger-migrate: "timed out waiting for the condition". Kyun?', ['Job ka koi Pod bacha hi nahi', 'Logs wali disk bhar gayi', 'Job ko logs padhne ki permission nahi'], 0,
          ['kubectl logs ko Pod chahiye. Job ne Pod delete kar diya.', 'Disk bharti toh Pod Evicted dikhta.', 'Permission ki dikkat "forbidden" bolti hai.']),
        question('restartPolicy OnFailure, backoffLimit 2. Container 3 baar fail. Kya hota hai?', ['Har try ka naya Pod, sab bachte hain', 'Ek hi Pod, phir Job use hata deti hai', 'Job bina ruke hamesha retry karti rehti hai, chupchaap'], 1,
          ['Yeh doosri restartPolicy mein hota hai. Abhi wali mein nahi.', 'OnFailure mein container usi Pod mein restart hota hai. backoffLimit par job-controller Pod delete karta hai, logs ke saath.', 'backoffLimit isi ko rokta hai.'])],
      transfer: [
        question('ttlSecondsAfterFinished: 60 laga hai, restartPolicy Never. Job fail. 5 minute baad logs milenge?', ['Mil jaayenge, kyunki Never laga hai', 'Nahi: TTL ne Job aur Pods hata diye', 'Sirf aakhri Pod bacha rahega, baaki sab gaye'], 1,
          ['Never Pods bachata hai, par TTL Job ke saath sab hata deta hai.', 'TTL khatam hote hi Job delete, uske Pods bhi. Logs chahiye toh TTL lamba rakho, ya logs bahar bhejo.', 'TTL poori Job hatata hai, saare Pods ke saath.']),
        question('Job ki image badalni hai. Badli file ka kubectl apply kya bolega?', ['Job configured, naya Pod turant banega', 'Error: Job ki template badal nahi sakti', 'Job unchanged, kyunki woh chal chuki hai, kuch nahi badla'], 1,
          ['Job ki template bante hi pakki ho jaati hai.', 'spec.template immutable hai (ek baar banne ke baad badal nahi sakti). Job delete karo phir apply, ya kubectl replace --force.', 'apply badlav dekhta hai, aur API use mana karti hai.'])],
      interview: [
        question('Teammate bola: "backoffLimit 6 kar do." Kya hoga?', ['Job phir se chalegi aur pass ho jaayegi', 'Patch ho jaayega, par Failed Job dobara nahi chalti', 'API mana karegi: backoffLimit badal hi nahi sakta, immutable'], 1,
          ['Failed Job khatam ho chuki. Number badalne se dobara nahi chalti.', 'API patch le leti hai ("patched"), par Job Failed hi rehti hai.', 'backoffLimit badal sakte ho. Bas Failed Job par asar nahi.']),
        question('Teammate ne ledger-db naam ki nayi Service banayi jo DB ko point kare. Job pass. Sahi?', ['Haan, yahi sabse saaf fix hai', 'Chalta hai, par galat naam ab hamesha ke liye zinda', 'Nahi chalega: ek Pod ke liye DNS mein do Service naam nahi ho sakte'], 1,
          ['Ab do naam, ek DB. Agli baar koi galat naam hi use karega.', 'Asli galti file mein hai. Fix wahin karo, aur jhootha naam mat banao.', 'Ek Pod par kai Services point kar sakti hain.']),
        question('Never mein har fail try ka Pod bachta hai. Iska kharcha kya?', ['Kuch nahi, hamesha Never rakho', 'Fail Pods jama hote hain, unhe saaf karna padta hai', 'Job kabhi Complete nahi hoti, hamesha Failed dikhti hai'], 1,
          ['Bache hue Pods jama hote rehte hain.', 'TTL (ttlSecondsAfterFinished) ya CronJob ki history limit se purane Pods saaf karo.', 'Job pass ho toh Complete hoti hai.'])],
      cards: [['kubectl logs job/X: "timed out waiting for the condition"?', 'Job ka koi Pod nahi bacha. describe job ke Events dekho: "Deleted pod".'],
        ['Job ke fail Pods aur logs bachane hain?', 'restartPolicy: Never. Har try ka naya Pod, aur fail Pod bacha rehta hai.'],
        ['Job ki template badalni hai?', 'Template bante hi pakki ho jaati hai (immutable). Badalni ho toh Job delete karo, phir apply. Ya kubectl replace --force -f.']],
      practice: 'Job ko describe karo aur Events mein "Deleted pod" dekho. restartPolicy Never karo, Job dobara chalao, fail Pod ke logs padho, phir DB_HOST theek karo.',
    }),
    level({
      start: './setup.sh', id: 'inc-limitrange-oom', dir: '50-limitrange-oom', icon: '📏', title: 'Bina likhi limit', badge: 'Chhupi Limit', mission: rlMission,
      story: '<code>risk-scorer</code> har payment ka fraud score deta hai. Aaj CI ne v8 bheja: naya model. File mein sirf <code>MODEL_VERSION</code> badla hai. 6 minute se rollout atka hai. Naya Pod baar-baar gir raha hai. Purane v7 Pods theek chal rahe hain.',
      tools: '<code>kubectl describe pod</code> mein Last State (kyun mara), Limits aur Annotations dikhte hain. <code>kubectl describe limitrange</code> namespace ki default limits dikhata hai. <code>kubectl top pod</code> Pod ki asli memory dikhata hai. File mein <code>resources:</code> se apni request aur limit likhte hain. <b>Request</b> = node par itni memory pakki mile (scheduler isi se Pod rakhta hai). <b>Limit</b> = isse upar gaye toh container maara jaata hai (OOMKilled).',
      objectives: ['OOMKilled wali limit kahan se aayi, dhoondho: file se nahi, LimitRange se.', 'Asli use naap kar sahi request aur limit likho.'],
      success: ['Main bata sakta hoon ki bina limit wale container ko limit kahan se milti hai.', 'Main asli use dekh kar request aur limit chun sakta hoon.'],
      first: [
        question('Naya Pod: Last State OOMKilled, Exit Code 137. Matlab?', ['App ke code ne khud band kiya', 'Container ne apni memory limit paar ki', 'Node ki disk bhar gayi, isliye kubelet ne Pod hataya'], 1,
          ['Khud band hota toh Reason "Error" hota, OOMKilled nahi.', 'Memory limit se upar gaya, toh kernel ne process maara. 137 = 128 + 9 (SIGKILL).', 'Disk bharne par Pod "Evicted" hota hai.']),
        question('File mein resources likhe hi nahi. Pod mein memory limit 128Mi kahan se aayi?', ['Node ki default limit', 'Namespace ki LimitRange', 'Docker image ke andar se aayi limit'], 1,
          ['Node ki koi default container limit nahi hoti.', 'LimitRange bina limit wale container mein default daal deti hai. Pod ki Annotations mein "LimitRanger plugin set" likha hota hai.', 'Image limit tay nahi karti.'])],
      transfer: [
        question('Namespace mein ResourceQuota hai (limits.memory), par LimitRange nahi. Bina resources wala Pod?', ['Bina limit chal jaayega', 'API mana karegi: limits likhna zaroori', 'Quota apni default limit daal degi, jaise LimitRange'], 1,
          ['Quota ko har Pod ki limit ginni hai. Bina limit, ginti nahi ho sakti.', 'Error mein "must specify limits.memory" aata hai. Isliye quota ke saath LimitRange bhi lagate hain.', 'Quota default nahi deti. Woh sirf ginti karti hai.']),
        question('Sirf limits.memory: 512Mi likha, request nahi. Pod ki memory request?', ['64Mi: LimitRange ki default', '512Mi: request limit jitni ban jaati hai', 'Zero: request likhi hi nahi, toh koi nahi milegi'], 1,
          ['LimitRange request tabhi daalti hai jab limit bhi na likhi ho.', 'Limit likhi ho aur request nahi, toh Kubernetes request = limit rakhta hai.', 'Request khaali nahi rehti.'])],
      interview: [
        question('Teammate bola: "LimitRange delete kar do." Kya hoga?', ['Kuch nahi badlega, Pods waise hi rahenge', 'Rollout chalega, par sab teams ki defaults gayi', 'API mana karegi: LimitRange platform team ki hai, delete nahi hoti'], 1,
          ['Naye Pods ko phir limit nahi milegi, toh rollout chal jaayega. Badlav toh hai.', 'Platform team ne defaults sabke liye lagaye the. Apni file theek karo, unki cheez mat hatao.', 'Permission ho toh delete ho jaati hai. Yahi khatra hai.']),
        question('Teammate bola: "rollout undo kar do, v7 chal raha tha." Kya hoga?', ['v7 chalega, aur hamesha theek rahega', 'Abhi theek dikhega, par naya v7 Pod bhi OOM hoga', 'Undo fail hoga, kyunki v7 ka purana ReplicaSet mit chuka hai'], 1,
          ['Purane v7 Pods LimitRange se pehle bane the. Naya v7 Pod bhi 128Mi paayega.', 'Koi v7 Pod delete, evict ya drain hua, toh uski jagah bane naye Pod ko 128Mi milegi, aur woh OOMKilled hoga. (Container ka usi Pod mein restart limit nahi badalta.) Time bomb.', 'Purana ReplicaSet bacha rehta hai. Undo wahi use karta hai.']),
        question('Request aur limit kaise chunoge?', ['Dono 128Mi, LimitRange jaisa', 'Request asli use ke paas, limit thodi upar', 'Request 1Gi, limit 4Gi taaki kabhi OOM na ho'], 1,
          ['Model 220Mi leta hai. 128Mi mein marega.', 'Request scheduler ke liye (node par itni jagah pakki). Limit mein thodi jagah, taaki load par na mare.', 'Bahut badi request node ki jagah barbaad karti hai.'])],
      cards: [['OOMKilled, par file mein limit hai hi nahi?', 'Namespace ki LimitRange default limit daalti hai. Pod ki Annotations dekho: "LimitRanger plugin set".'],
        ['Memory ka asli use?', 'kubectl top pod. Request usi ke paas, limit thodi upar.'],
        ['rollout undo se bachoge?', 'Nahi. Purane template ke naye Pod ko bhi wahi default limit milegi.']],
      practice: 'Naye Pod ko describe karo: OOMKilled aur limit kahan se aayi, dekho. kubectl top pod se purane Pod ko naapo. File mein request aur limit likho.',
    }),
    level({
      start: './setup.sh', id: 'inc-peer-dns', dir: '51-peer-dns', icon: '🗳️', title: 'Quorum ka gol ghera', badge: 'Peer Ka Pata', mission: rfMission,
      story: '<code>ledger-raft</code> ChaiPay ka ledger hai: 3 Pods ka StatefulSet. Teeno milkar leader chunte hain. Iske liye quorum chahiye: 3 mein se 2. Kal ki release mein ek naya rule aaya: Pod tabhi Ready hoga jab use quorum mile. Isse apps ka traffic bina leader wale Pod par nahi jaata. Release theek chali. Raat ko node pool ka upgrade hua, aur teeno Pods ek saath restart hue. 14 minute se 0/3 Ready. Ledger writes band.',
      tools: '<code>kubectl logs</code> batata hai ki Pod kis cheez ka intezaar kar raha hai. <code>kubectl exec POD -- nslookup NAAM</code> Pod ke andar se DNS poochhta hai. Poora naam likho, jaise <code>ledger-raft-1.ledger-raft.payments.svc.cluster.local</code>. Chhota naam likhoge toh busybox use poora nahi karta, aur naam sahi hote hue bhi NXDOMAIN aata hai. <b>NXDOMAIN</b> = DNS bola: yeh naam mujhe mila hi nahi. <b>Headless Service</b> = aisi Service jiska CLUSTER-IP <code>None</code> hai. Woh ek IP nahi deti; DNS mein har Pod ka apna naam deti hai (<code>ledger-raft-0.ledger-raft…</code>). <code>kubectl describe svc</code> ke Endpoints batate hain ki Service kin Pods ko maanti hai.',
      objectives: ['Readiness aur DNS ka gol ghera (deadlock) pehchano.', 'Peers ki DNS aur apps ka traffic alag Services se sambhalo.'],
      success: ['Main bata sakta hoon ki headless Service Not Ready Pods ka naam kyun chhupati hai.', 'Main jaanta hoon ki publishNotReadyAddresses kis Service par lagani hai.'],
      first: [
        question('Logs: "peers mile: 0/3". Pods Running, par 0/1 Ready. Pehle kya dekhoge?', ['Pod ke andar se peer ka DNS naam', 'Node ki CPU aur memory', 'Image ka tag, aur registry se pull hua ya nahi'], 0,
          ['Pod khud bol raha hai ki peers nahi mile. Peers DNS se dhoondhe jaate hain.', 'Pods Running hain. Node ki dikkat hoti toh Pending ya Evicted dikhte.', 'Image pull hua tabhi container Running hai.']),
        question('Headless Service (default) DNS mein kin Pods ke naam daalti hai?', ['Sirf Ready Pods ke naam', 'Saare Running Pods, Ready ho ya nahi', 'Har bana hua Pod'], 0,
          ['Yahi gol ghere ki jad hai: Not Ready Pod DNS mein nahi.', 'Yeh Service ki ek alag setting se hota hai. Default mein nahi.', 'Pending Pod ka toh IP bhi nahi hota.'])],
      transfer: [
        question('Ek aur quorum wala StatefulSet: podManagementPolicy OrderedReady, readiness quorum par. Pehli baar deploy. Kya hoga?', ['Teeno Pods aayenge aur quorum banega', 'Sirf pod-0 banega, aur woh hamesha Not Ready', 'Pods ulte order mein banenge: pehle 2, phir 1, phir 0'], 1,
          ['OrderedReady agla Pod tabhi banata hai jab pichhla Ready ho.', 'pod-0 ko Ready hone ke liye peers chahiye, aur peers pod-0 ke Ready hone ka intezaar karte hain.', 'Banne ka order 0, 1, 2 hai. Ulta order delete ke time hota hai.']),
        question('publishNotReadyAddresses: true apps wali ledger Service par lagao toh?', ['Kuch nahi badlega, sab waisa hi', 'Apps ka traffic Not Ready Pods par bhi', 'Peers ko DNS mil jaayega, aur quorum ban jaayega'], 1,
          ['Endpoints badal jaate hain: Not Ready Pods bhi aa jaate hain.', 'Bina leader wale Pod par writes jaayengi. Wahi bug jo kal ki release ne roka tha.', 'Peers ledger-raft (headless) se dhoondhte hain, ledger se nahi.'])],
      interview: [
        question('Teammate bola: "readiness probe hata do, kal tak sab chal raha tha." Kya hoga?', ['Quorum banega, par Pods quorum se pehle hi Ready', 'Kuch nahi badlega, Pods 0/1 rahenge', 'StatefulSet ki update API mana karegi, probe zaroori'], 0,
          ['Bina probe har Pod turant Ready. Quorum se pehle hi apps ka traffic aa jaata hai.', 'Probe hata, toh Pods turant Ready ho jaate hain.', 'Probe zaroori nahi hota.']),
        question('Teeno Pods delete kar do?', ['Naye Pods aate hi quorum turant ban jaayega', 'Naye Pods phir usi gol ghere mein atkenge', 'StatefulSet naye Pods nahi banayega'], 1,
          ['Naye Pods bhi Not Ready shuru hote hain, toh DNS mein nahi.', 'Raat ko yahi hua tha: teeno ek saath restart. Delete karna wahi dohrana hai.', 'StatefulSet hamesha naye Pods banata hai.']),
        question('Kal ki release rolling update mein kyun chal gayi?', ['Rolling update mein DNS ki zaroorat hi nahi hoti', 'Purane Pods Ready the, isliye DNS mein the', 'Release ne Service bhi badli thi'], 1,
          ['Naye Pod ko bhi peers DNS se hi milte hain.', 'Ek-ek Pod badla. Baaki do Ready the, toh DNS mein the. Naye Pod ko 2 peers mil gaye.', 'Service nahi badli thi. Sirf readiness probe aaya.'])],
      cards: [['StatefulSet 0/3, logs: "peers nahi mile"?', 'Pod ke andar se peer ka poora DNS naam nslookup karo. NXDOMAIN (naam nahi mila) = headless Service Not Ready Pods ke naam chhupa rahi hai.'],
        ['Peers ko DNS chahiye, par apps ko sirf Ready Pods?', 'Peers wali headless Service par publishNotReadyAddresses: true. Apps wali Service waisi hi rahe.'],
        ['busybox nslookup NXDOMAIN, par naam sahi lagta hai?', 'Poora naam likho: POD.SERVICE.NAMESPACE.svc.cluster.local']],
      practice: 'Pod ke logs aur nslookup se gol ghera dekho. Headless Service par publishNotReadyAddresses: true lagao. Readiness probe aur apps wali Service ko mat chhedo.',
    }),
  ]);
})();
