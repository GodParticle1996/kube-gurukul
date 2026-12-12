/* 🚨 Prod Incidents — levels 37–40, real labs 56–59.
   Kind v1.37. Original transcripts: jobs/incidents/out/cap-b10 (out-ro*, out-pfp, out-hpa*, out-ka), notes in out/kind-outputs-b10.md. */
(function () {
  const { level, question, edit, rule, record, seen, after, changed, words, bad, notFound, podSpec, podSuffix, rsHash, remote,
    describeDeploy, describePod, controllerMission, mission, resourceView, eventView, rolloutView, tabwrite, tailOf,
    podEvents, getEvents, eventsRule, describeTable, patchRule, execId, storedManifest, http, format } = KG.incidentKit;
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

  // ───────────────────────── 37. inc-readonly-root ─────────────────────────
  const roFile = 'web.yaml';
  const roDeploy = (rel, hard) => `apiVersion: apps/v1
kind: Deployment
metadata:
  name: web
  namespace: payments
spec:
  replicas: 2
  selector:
    matchLabels:
      app: web
  template:
    metadata:
      labels:
        app: web
    spec:
      containers:
      - name: nginx
        image: nginx:1.27-alpine
        env:
        - name: RELEASE
          value: ${rel}
        ports:
        - containerPort: 80
        readinessProbe:
          httpGet:
            path: /
            port: 80
          periodSeconds: 2
${hard ? '        # SEC-112 (security audit): container apni image ki files nahi badal sakta\n        securityContext:\n          readOnlyRootFilesystem: true\n' : ''}`;
  const roSource = roDeploy('v2', true);
  /* kind cap-b10 (out-ro, out-ro2, out-ro3, out-ro4): nginx:1.27-alpine (nginx/1.27.5) + readOnlyRootFilesystem.
     RS naam captured templates ke hain: v1 559d7795c5, v2 6f99bbffb8, sirf-cache 7fd7897d94, sirf-tmp 6fd4d78bc6, fix (cache+run) 6c87db8f78. */
  const RO_V1 = 'web-559d7795c5', RO_V2 = 'web-6f99bbffb8';
  const roSpecOf = text => KG.yaml.parse(text).spec.template.spec;
  const roWith = (mounts, vols) => { const sp = roSpecOf(roSource); sp.containers[0].volumeMounts = mounts.map(([name, mountPath]) => ({ name, mountPath }));
    sp.volumes = vols.map(name => ({ name, emptyDir: {} })); return sp; };
  const RO_KNOWN = [[RO_V1, roSpecOf(roDeploy('v1', false))], [RO_V2, roSpecOf(roSource)],
    ['web-7fd7897d94', roWith([['cache', '/var/cache/nginx']], ['cache'])], ['web-6fd4d78bc6', roWith([['tmp', '/tmp']], ['tmp'])],
    ['web-6c87db8f78', roWith([['cache', '/var/cache/nginx'], ['run', '/run']], ['cache', 'run'])]].map(([n, sp]) => [n, canon(sp)]);
  const RO_SFX = { [RO_V2]: 'v7vsj', 'web-7fd7897d94': 'xfptn', 'web-6fd4d78bc6': 'prltx', 'web-6c87db8f78': ['c468x', 'htlb2'] };
  const roRel = spec => spec.containers[0].env?.find(e => e.name === 'RELEASE')?.value || '';
  const roHard = spec => spec.containers[0].securityContext?.readOnlyRootFilesystem === true;
  // nginx kahan likhta hai: temp folders (is kram mein) aur pid file. emptyDir / hostPath / pvc likhne layak; configMap/secret nahi.
  const RO_TEMPS = ['client_temp', 'proxy_temp', 'fastcgi_temp', 'uwsgi_temp', 'scgi_temp'];
  function roRun(spec) {
    const ct = spec.containers[0], vols = Object.fromEntries((spec.volumes || []).map(v => [v.name, v]));
    const mounts = (ct.volumeMounts || []).map(m => ({ path: m.mountPath.replace(/(.)\/+$/, '$1'), rw: !m.readOnly && !['configMap', 'secret', 'projected', 'downwardAPI'].some(k => vols[m.name]?.[k]) }));
    const at = p => mounts.find(m => m.path === p);
    if (mounts.some(m => !m.path.startsWith('/'))) return { kind: 'odd' };
    if (at('/etc/nginx')) return { kind: 'crash', err: 'conf' };
    if (!roHard(spec)) return { kind: 'ok', open: true };
    const cache = at('/var/cache/nginx');
    if (!cache) {
      if (at('/var/cache') || at('/var')) return { kind: 'crash', err: 'parent' };
      const miss = RO_TEMPS.find(t => !at('/var/cache/nginx/' + t)?.rw);
      return { kind: 'crash', err: 'temp', dir: miss };
    }
    if (!cache.rw) return { kind: 'crash', err: 'temp', dir: 'client_temp' };
    const run = at('/run') || at('/var/run');
    if (!run?.rw) return { kind: 'crash', err: 'pid' };
    if (at('/usr/share/nginx/html') || at('/usr/share/nginx') || at('/usr/share') || at('/usr')) return { kind: 'html' };
    return { kind: 'ok' };
  }
  const roTime = c => `2026/12/09 15:${String(4 + Math.min(c.gen || 0, 9) * 2).padStart(2, '0')}:52`;
  const RO_HEAD = ['/docker-entrypoint.sh: /docker-entrypoint.d/ is not empty, will attempt to perform configuration', '/docker-entrypoint.sh: Looking for shell scripts in /docker-entrypoint.d/',
    '/docker-entrypoint.sh: Launching /docker-entrypoint.d/10-listen-on-ipv6-by-default.sh'];
  const RO_MID = ['/docker-entrypoint.sh: Sourcing /docker-entrypoint.d/15-local-resolvers.envsh', '/docker-entrypoint.sh: Launching /docker-entrypoint.d/20-envsubst-on-templates.sh',
    '/docker-entrypoint.sh: Launching /docker-entrypoint.d/30-tune-worker-processes.sh', '/docker-entrypoint.sh: Configuration complete; ready for start up'];
  // "OS: Linux …" wali line jaan-boojh kar nahi dikhayi (host ka kernel naam).
  const roNotice = t => ['using the "epoll" event method', 'nginx/1.27.5', 'built by gcc 14.2.0 (Alpine 14.2.0) ', 'getrlimit(RLIMIT_NOFILE): 1073741816:1073741816'].map(x => `${t} [notice] 1#1: ${x}`);
  function roLogs(c, p) {
    const t = p.t || '2026/12/09 15:04:52', run = p.run || { kind: 'ok' };
    const ipv6 = run.err === 'conf' ? ['10-listen-on-ipv6-by-default.sh: info: /etc/nginx/conf.d/default.conf is not a file or does not exist']
      : run.open ? ['10-listen-on-ipv6-by-default.sh: info: Getting the checksum of /etc/nginx/conf.d/default.conf', '10-listen-on-ipv6-by-default.sh: info: Enabled listen on IPv6 in /etc/nginx/conf.d/default.conf']
        : ['10-listen-on-ipv6-by-default.sh: info: can not modify /etc/nginx/conf.d/default.conf (read-only file system?)'];
    const L = [...RO_HEAD, ...ipv6, ...RO_MID], emerg = msg => L.push(`${t} [emerg] 1#1: ${msg}`, `nginx: [emerg] ${msg}`);
    if (run.err === 'conf') emerg('open() "/etc/nginx/nginx.conf" failed (2: No such file or directory)');
    else if (run.err === 'parent') emerg('mkdir() "/var/cache/nginx/client_temp" failed (2: No such file or directory)');
    else if (run.err === 'temp') emerg(`mkdir() "/var/cache/nginx/${run.dir}" failed (30: Read-only file system)`);
    else if (run.err === 'pid') { L.push(...roNotice(t)); emerg('open() "/run/nginx.pid" failed (30: Read-only file system)'); }
    else {
      L.push(...roNotice(t), `${t} [notice] 1#1: start worker processes`);
      const ip = p.node === 'gurukul-worker' ? '10.244.1.1' : '10.244.2.1', hm = t.slice(11, 16), day = '09/Dec/2026:' + hm;
      if (run.kind === 'html') for (let i = 0; i < 3; i++) L.push(`${ip} - - [${day}:${String(10 + i * 2).padStart(2, '0')} +0000] "GET / HTTP/1.1" 403 153 "-" "kube-probe/1.37" "-"`,
        `${t.slice(0, 17)}${String(10 + i * 2).padStart(2, '0')} [error] ${25 + i}#${25 + i}: *${i + 1} directory index of "/usr/share/nginx/html/" is forbidden, client: ${ip}, server: localhost, request: "GET / HTTP/1.1", host: "${p.ip}:80"`);
      else for (let i = 0; i < 3; i++) L.push(`${ip} - - [${day}:${String(40 + i * 2).padStart(2, '0')} +0000] "GET / HTTP/1.1" 200 615 "-" "kube-probe/1.37" "-"`);
    }
    return L.join('\n');
  }
  const roPod = (rs, sfx, o) => ({ name: rs + '-' + sfx, labels: { app: 'web' }, rs, ready: '1/1', status: 'Running', restarts: 0, rc: 0, age: '6d', ip: '10.244.2.31', node: 'gurukul-worker2', ...o });
  const roCrash = (rs, sfx, run, o) => roPod(rs, sfx, { ready: '0/1', status: 'CrashLoopBackOff', crash: true, run, rc: 2, restarts: '2 (20s ago)', age: '40s', ip: '10.244.1.36', node: 'gurukul-worker', ...o });
  const roSort = c => c.pods.sort((a, b) => a.name < b.name ? -1 : 1);
  const roWeb = c => c.pods.filter(p => !p.side);
  const roSetName = key => RO_KNOWN.find(([, k]) => k === key.split('|')[0] && key.endsWith('|0'))?.[0] || 'web-' + rsHash(key).slice(0, 10);
  // client Pod (side) har sync ke baad list mein wapas: get pods mein dikhe, par web ki ginti mein nahi.
  function roSync(c, verb) { const side = c.pods.filter(p => p.side); roSync0(c, verb); if (!c.pods.some(p => p.side)) c.pods.push(...side); roSort(c); }
  function roSync0(c, verb) {
    if (verb === 'initial') return;
    if (verb === 'restart') c.restarts++;
    const spec = podSpec(c.manifest), key = canon(spec) + '|' + c.restarts;
    let set = c.sets.find(x => x.key === key);
    if (!set) { set = { name: roSetName(key), key, spec: KG.cloneCluster(spec), revision: ++c.rev }; c.sets.push(set); }
    else if (set.name !== c.want && set.name !== c.live) set.revision = ++c.rev;
    const live = c.pods.filter(p => p.rs === c.live);
    if (set.name === c.live) { c.want = null; c.pods = live; roSort(c); return; }
    const run = roRun(set.spec); c.gen++;
    const sfx = i => [].concat(RO_SFX[set.name] || [])[i] || podSuffix(set.name + '/' + c.gen + '/' + i);
    if (run.kind === 'ok') {
      c.history.push(c.live); c.live = set.name; c.want = null; c.rolled = true; c.fresh = true;
      c.pods = [roPod(set.name, sfx(0), { run, age: '3s', ip: '10.244.2.80', node: 'gurukul-worker2', t: roTime(c) }),
        roPod(set.name, sfx(1), { run, age: '2s', ip: '10.244.1.' + (40 + c.gen), node: 'gurukul-worker', t: roTime(c) })];
    } else if (run.kind === 'html') {
      c.want = set.name;
      c.pods = [...live, roPod(set.name, sfx(0), { run, ready: '0/1', unready: true, age: '35s', ip: '10.244.1.66', node: 'gurukul-worker', t: roTime(c) })];
    } else {
      c.want = set.name;
      c.pods = [...live, roCrash(set.name, sfx(0), run, { t: roTime(c), ip: '10.244.1.' + (36 + c.gen) })];
    }
    roSort(c);
  }
  const roLive = c => c.sets.find(x => x.name === c.live).spec;
  const roOK = c => !c.deleted && !c.want && roHard(roLive(c)) && roRel(roLive(c)) === 'v2' && roWeb(c).length === 2 && roWeb(c).every(p => p.rs === c.live && !p.crash && !p.unready);
  const roTip = c => {
    const sp = roLive(c);
    if (c.deleted) return '';
    if (roRel(sp) !== 'v2') return '\nTip: yeh v1 hai. v1 mein SEC-112 hardening nahi hai, toh security ticket band nahi hoga. v2 hi chahiye.';
    if (!roHard(sp)) return '\nTip: v2 chal gaya, par readOnlyRootFilesystem hata diya. SEC-112 ki shart toot gayi. Hardening rakho, nginx ko sirf zaroori folders likhne do.';
    return '';
  };
  const roSpecFor = (c, p) => (c.sets.find(x => x.name === p.rs) || c.sets[0]).spec;
  const roSeen = (s, out) => {
    if (/\(30: Read-only file system\)/.test(out)) record(s, 'rofs', out);
  };
  const RO_UID = '93c28d5a-4bfe-4b14-ae1a-080e45da4a88';
  const roCrashEvents = p => p.age === '18m' ? [
    ['Normal', 'Scheduled', '18m', 'default-scheduler', `Successfully assigned payments/${p.name} to ${p.node}`],
    ['Normal', 'Pulled', '2m41s (x9 over 18m)', 'kubelet', 'spec.containers{nginx}: Container image "nginx:1.27-alpine" already present on machine and can be accessed by the pod'],
    ['Normal', 'Created', '2m41s (x9 over 18m)', 'kubelet', 'spec.containers{nginx}: Container created'],
    ['Normal', 'Started', '2m41s (x9 over 18m)', 'kubelet', 'spec.containers{nginx}: Container started'],
    ['Warning', 'Unhealthy', '2m41s (x9 over 18m)', 'kubelet', `spec.containers{nginx}: Readiness probe failed: Get "http://${p.ip}:80/": dial tcp ${p.ip}:80: connect: connection refused`],
    ['Warning', 'BackOff', '9s (x81 over 18m)', 'kubelet', `spec.containers{nginx}: Back-off restarting failed container nginx in pod ${p.name}_payments(${RO_UID})`]]
    : [['Normal', 'Scheduled', '40s', 'default-scheduler', `Successfully assigned payments/${p.name} to ${p.node}`],
      ['Normal', 'Pulled', '20s (x3 over 39s)', 'kubelet', 'spec.containers{nginx}: Container image "nginx:1.27-alpine" already present on machine and can be accessed by the pod'],
      ['Normal', 'Created', '20s (x3 over 39s)', 'kubelet', 'spec.containers{nginx}: Container created'],
      ['Normal', 'Started', '20s (x3 over 39s)', 'kubelet', 'spec.containers{nginx}: Container started'],
      ['Warning', 'Unhealthy', '20s (x3 over 38s)', 'kubelet', `spec.containers{nginx}: Readiness probe failed: Get "http://${p.ip}:80/": dial tcp ${p.ip}:80: connect: connection refused`],
      ['Warning', 'BackOff', '7s (x4 over 37s)', 'kubelet', `spec.containers{nginx}: Back-off restarting failed container nginx in pod ${p.name}_payments(${RO_UID})`]];
  const roHtmlEvents = (p, spec) => [...podEvents(p.name, p.node, spec, { age: p.age, started: p.age }).slice(0, 4),
    ['Warning', 'Unhealthy', '1s (x16 over 34s)', 'kubelet', 'spec.containers{nginx}: Readiness probe failed: HTTP probe failed with statuscode: 403']];
  const roSets = c => c.sets.map(x => {
    const mine = c.pods.filter(p => p.rs === x.name);
    return { ...x, desired: x.name === c.live ? 2 : x.name === c.want ? 1 : 0, current: mine.length, ready: mine.filter(p => !p.crash && !p.unready).length,
      age: x.name === RO_V1 ? '6d' : x.name === RO_V2 ? '18m' : x.name === c.live && c.rolled ? '3s' : '40s' };
  });
  const roRS = resourceView({ aliases: '(?:rs|replicasets?(?:\\.apps)?)', resource: 'replicasets.apps',
    objects: c => c.deleted ? [] : roSets(c).filter(x => x.name === RO_V1 || x.desired || x.current || c.history.includes(x.name) || x.name === RO_V2 || x.revision > 2)
      .sort((a, b) => a.name < b.name ? -1 : 1).map(x => ({ apiVersion: 'apps/v1', kind: 'ReplicaSet',
        metadata: { name: x.name, namespace: 'payments', labels: { app: 'web' } }, spec: { replicas: x.desired }, status: { replicas: x.current, readyReplicas: x.ready }, age: x.age })),
    columns: () => ['NAME', 'DESIRED', 'CURRENT', 'READY', 'AGE'], cells: d => [d.metadata.name, d.spec.replicas, d.status.replicas, d.status.readyReplicas, d.age],
    describe: (d, c) => { const set = c.sets.find(x => x.name === d.metadata.name), mine = c.pods.filter(p => p.rs === set.name);
      const doc = { metadata: { name: 'web' }, spec: { replicas: 2, selector: { matchLabels: { app: 'web' } }, template: { metadata: { labels: { app: 'web' } }, spec: set.spec } } };
      return describeRS(set.name, doc, { current: d.status.replicas, desired: d.spec.replicas, ready: d.status.readyReplicas, revision: set.revision, max: 3,
        events: mine.filter(p => !/d$/.test(p.age)).map(p => ['Normal', 'SuccessfulCreate', p.age, 'replicaset-controller', 'Created pod: ' + p.name]) }); } });
  function roEvents(c) {
    const p = c.pods.find(x => x.crash || x.unready);
    if (p) return [[p.age, 'Normal', 'ScalingReplicaSet', 'deployment/web', `Scaled up replica set ${p.rs} from 0 to 1`],
      [p.age, 'Normal', 'SuccessfulCreate', 'replicaset/' + p.rs, 'Created pod: ' + p.name], ...getEvents(p.crash ? roCrashEvents(p) : roHtmlEvents(p, roSpecFor(c, p)), p.name)];
    return roWeb(c).filter(x => !/d$/.test(x.age)).flatMap(x => getEvents(podEvents(x.name, x.node, roSpecFor(c, x), { age: x.age, started: x.age }), x.name));
  }
  // client se curl (kind out-ro4: nginx ka welcome page, 615 bytes; html dhakne par 403).
  const RO_PAGE = `<!DOCTYPE html>
<html>
<head>
<title>Welcome to nginx!</title>
<style>
html { color-scheme: light dark; }
body { width: 35em; margin: 0 auto;
font-family: Tahoma, Verdana, Arial, sans-serif; }
</style>
</head>
<body>
<h1>Welcome to nginx!</h1>
<p>If you see this page, the nginx web server is successfully installed and
working. Further configuration is required.</p>

<p>For online documentation and support please refer to
<a href="http://nginx.org/">nginx.org</a>.<br/>
Commercial support is available at
<a href="http://nginx.com/">nginx.com</a>.</p>

<p><em>Thank you for using nginx.</em></p>
</body>
</html>`;
  const RO_HEADERS = 'HTTP/1.1 200 OK\nServer: nginx/1.27.5\nDate: Wed, 09 Dec 2026 15:10:10 GMT\nContent-Type: text/html\nContent-Length: 615\nLast-Modified: Wed, 16 Apr 2025 12:55:34 GMT\nConnection: keep-alive\nETag: "67ffa8c6-267"\nAccept-Ranges: bytes';
  const RO_CLIENT = { name: 'client', ready: '1/1', status: 'Running', restarts: 0, age: '6d', ip: '10.244.2.17', node: 'gurukul-worker2', labels: { run: 'client' }, side: true,
    spec: { containers: [{ name: 'client', image: 'curlimages/curl:8.11.1', command: ['sleep', 'infinity'] }] } };
  const roMission = controllerMission({
    file: roFile, source: roSource, nodeAge: '42d', fileDesc: 'web Deployment (v2, SEC-112 hardening)',
    strict: true, names: c => [...c.pods.map(p => p.name), ...c.sets.map(x => x.name), 'web', 'client'],
    strictTypes: 'pods?|po|deploy|deployments?|rs|replicasets?|all',
    cluster: (() => {
      const c = { restarts: 0, rev: 2, gen: 0, live: RO_V1, want: RO_V2, history: [],
        sets: [{ name: RO_V1, key: canon(roSpecOf(roDeploy('v1', false))) + '|0', spec: roSpecOf(roDeploy('v1', false)), revision: 1 },
          { name: RO_V2, key: canon(roSpecOf(roSource)) + '|0', spec: roSpecOf(roSource), revision: 2 }] };
      c.pods = [roPod(RO_V1, '5ltpd', { ip: '10.244.2.31', node: 'gurukul-worker2', run: { kind: 'ok', open: true }, t: '2026/12/03 10:12:44' }),
        roPod(RO_V1, 'pqb55', { ip: '10.244.1.29', node: 'gurukul-worker', run: { kind: 'ok', open: true }, t: '2026/12/03 10:12:44' }),
        roCrash(RO_V2, 'v7vsj', { kind: 'crash', err: 'temp', dir: 'client_temp' }, { age: '18m', rc: 8, restarts: '8 (2m41s ago)', t: '2026/12/09 15:04:52' })];
      c.pods.push(RO_CLIENT); roSort(c); return c;
    })(),
    sync: roSync,
    status: c => { const ok = roWeb(c).filter(p => !p.crash && !p.unready).length;
      return { readyReplicas: ok, availableReplicas: ok, updatedReplicas: roWeb(c).filter(p => p.rs === (c.want || c.live)).length }; },
    age: () => '6d',
    specFor: (c, p) => p.side ? p.spec : roSpecFor(c, p),
    // CrashLoopBackOff mein bhi Pod ka phase Running (kind out-ro2: "Status: Running").
    podStatus: (c, p) => p.crash ? { containerStatuses: [{ image: 'docker.io/library/nginx:1.27-alpine',
      lastState: { terminated: { exitCode: 1, finishedAt: '2026-12-09T15:04:52Z', reason: 'Error', startedAt: '2026-12-09T15:04:52Z' } },
      name: 'nginx', ready: false, restartCount: p.rc, started: false,
      state: { waiting: { message: `back-off 2m40s restarting failed container=nginx pod=${p.name}_payments(${RO_UID})`, reason: 'CrashLoopBackOff' } } }] }
      : { containerStatuses: [{ image: 'docker.io/library/nginx:1.27-alpine', lastState: {}, name: 'nginx', ready: !p.unready, restartCount: 0, started: true,
        state: { running: { startedAt: p.age === '6d' ? '2026-12-03T10:12:44Z' : '2026-12-09T15:06:39Z' } } }] },
    podOptions: (c, p) => p.side ? { owner: null } : ({ owner: 'ReplicaSet/' + p.rs, phase: 'Running',
      ...(p.crash ? { started: p.age === '18m' ? 'Wed, 09 Dec 2026 14:48:13 +0000' : 'Wed, 09 Dec 2026 15:05:12 +0000', state: ['    State:\tWaiting', '      Reason:\tCrashLoopBackOff', '    Last State:\tTerminated', '      Reason:\tError', '      Exit Code:\t1',
        '      Started:\tWed, 09 Dec 2026 15:04:52 +0000', '      Finished:\tWed, 09 Dec 2026 15:04:52 +0000'], events: roCrashEvents(p) }
        : p.unready ? { started: 'Wed, 09 Dec 2026 15:11:08 +0000', stateStarted: 'Wed, 09 Dec 2026 15:11:09 +0000', events: roHtmlEvents(p, roSpecFor(c, p)) }
          : { started: p.age === '6d' ? 'Thu, 03 Dec 2026 10:12:43 +0000' : 'Wed, 09 Dec 2026 15:06:38 +0000', stateStarted: p.age === '6d' ? 'Thu, 03 Dec 2026 10:12:44 +0000' : 'Wed, 09 Dec 2026 15:06:39 +0000',
            events: podEvents(p.name, p.node, roSpecFor(c, p), { age: p.age, started: p.age }) }) }),
    podEvidence: roSeen,
    describe: (d, c) => {
      const bad = roWeb(c).some(p => p.crash || p.unready), ok = roWeb(c).filter(p => !p.crash && !p.unready).length;
      const old = c.sets.filter(x => x.name !== (c.want || c.live) && (x.name === c.live || c.history.includes(x.name) || x.revision <= 2 || c.pods.some(p => p.rs === x.name)))
        .map(x => `${x.name} (${x.name === c.live && c.want ? '2/2' : '0/0'} replicas created)`);
      const rev = Math.max(...c.sets.map(x => x.revision));
      return describeDeploy(d, { created: 'Thu, 03 Dec 2026 10:12:41 +0000', status: { updated: c.want ? (bad ? 1 : 0) : 2, total: roWeb(c).length, available: ok, unavailable: c.want ? 1 : 0 }, revision: rev,
        conditions: c.want ? [['Available', 'True', 'MinimumReplicasAvailable'], ['Progressing', 'True', 'ReplicaSetUpdated']] : undefined,
        oldRS: old.join(', ') || '<none>', newRS: c.want || c.live, newCount: c.want ? '1/1' : '2/2',
        events: c.want ? [['Normal', 'ScalingReplicaSet', c.pods.find(p => p.rs === c.want)?.age || '18m', 'deployment-controller', `Scaled up replica set ${c.want} from 0 to 1`]]
          : c.rolled ? [['Normal', 'ScalingReplicaSet', '3s', 'deployment-controller', `Scaled up replica set ${c.live} from 0 to 1`],
            ['Normal', 'ScalingReplicaSet', '2s', 'deployment-controller', `Scaled down replica set ${c.history[c.history.length - 1]} from 2 to 1`],
            ['Normal', 'ScalingReplicaSet', '2s', 'deployment-controller', `Scaled up replica set ${c.live} from 1 to 2`],
            ['Normal', 'ScalingReplicaSet', '1s', 'deployment-controller', `Scaled down replica set ${c.history[c.history.length - 1]} from 1 to 0`]] : [] });
    },
    precheck: (s, doc) => {
      const ct = doc.spec?.template?.spec?.containers?.[0];
      if ((ct?.volumeMounts || []).some(m => typeof m.mountPath === 'string' && !m.mountPath.startsWith('/'))) return '(simulator) mountPath hamesha / se shuru karo, jaise /var/cache/nginx. (Asli API ise maan leti hai, par container mein yeh galat jagah ban jaata.)';
      return '';
    },
    reads: [roRS, eventView(roEvents, roSeen),
      doneWhen(rolloutView(dep, 'web', c => c.want
        ? { blocked: true, lines: 'Waiting for deployment "web" rollout to finish: 1 out of 2 new replicas have been updated...' }
        : { lines: 'deployment "web" successfully rolled out' + roTip(c),
          progress: !c.fresh ? undefined : (c.fresh = false) || 'Waiting for deployment "web" rollout to finish: 1 out of 2 new replicas have been updated...\nWaiting for deployment "web" rollout to finish: 1 old replicas are pending termination...' }), roOK),
      rule('rollout history ' + dep + '[ /]web', s => 'deployment.apps/web \nREVISION  CHANGE-CAUSE\n' +
        s.cluster.sets.map(x => x.revision).sort((a, b) => a - b).map(r => String(r).padEnd(10) + '<none>').join('\n') + '\n'),
      rule('logs (?:pod/)?(web-[\\w-]+|deploy(?:ment)?/web)((?: --previous| -p| --tail[ =]\\d+)*)', (s, m) => {
        const c = s.cluster, byDeploy = /^deploy/.test(m[1]);
        const p = byDeploy ? c.pods.find(x => x.rs === c.live) || c.pods[0] : c.pods.find(x => x.name === m[1]);
        if (!p) return notFound('pods', m[1]);
        if (/--previous|-p\b/.test(m[2] || '') && !p.crash) return bad(`Error from server (BadRequest): previous terminated container "nginx" in pod "${p.name}" not found`);
        let out = (byDeploy ? `Found ${roWeb(c).length} pods, using pod/${p.name}\n` : '') + tailOf(roLogs(c, p), m);
        roSeen(s, out);
        // review b10/b11: fix pehle kar diya toh crash wala Pod bacha hi nahi — kaam 1 atak jaata tha.
        if (!c.evidence.rofs && !c.pods.some(x => x.crash)) out += '\n(simulator) Ab koi Pod crash nahi kar raha, toh purani galti in logs mein nahi dikhti. Kaam 1 ka saboot dekhna ho: kubectl rollout undo deploy/web (toota v2 wapas aayega), uske naye Pod ke logs padho, phir apna fix dobara apply karo.';
        return out;
      }),
      // kind out-ro2 / out-ro4: band hardening wale Pod mein likhna mana; v1 Pod mein chal jaata hai (exit 0, kuch nahi chhapta).
      // exec deploy/web: kubectl ek Ready Pod chunta hai, koi extra line nahi chhaapta (kind cap-b10).
      remote('(?:pod/)?(web-[\\w-]+|deploy(?:ment)?/web)(?: -c nginx| --container[ =]nginx)?', '(.+)', (s, m) => {
        const c = s.cluster, p = /^deploy/.test(m[1]) ? roWeb(c).find(x => !x.crash && !x.unready) || roWeb(c)[0] : c.pods.find(x => x.name === m[1]);
        if (!p) return notFound('pods', m[1]);
        if (p.crash) return bad('error: unable to upgrade connection: container not found ("nginx")');
        const cmd = m[2].trim(), open = p.run?.open;
        const t = cmd.match(/^touch ((?:\/usr\/share\/nginx\/html|\/etc\/nginx|\/usr\/bin|\/bin)\/[\w.-]+)$/);
        const e = cmd.match(/^sh -c ["']echo [^>]*> ?((?:\/usr\/share\/nginx\/html|\/etc\/nginx)\/[\w.-]+)["']$/);
        if (t || e) {
          if (open) return '';
          const out = t ? `touch: ${t[1]}: Read-only file system\ncommand terminated with exit code 1` : `sh: can't create ${e[1]}: Read-only file system\ncommand terminated with exit code 1`;
          // proof sirf tab ginte hain jab rollout ka saboot (kaam 2) pehle aa chuka ho — kaam ulte kram mein na jeetein.
          if (p.rs === c.live && roOK(c) && c.evidence.done > c.fixedAt) record(s, 'proof', out);
          return bad(out);
        }
        if (/^ls (?:-\w+ )?\/var\/cache\/nginx\/?$/.test(cmd)) return 'client_temp\nfastcgi_temp\nproxy_temp\nscgi_temp\nuwsgi_temp';
        if (/^ls (?:-\w+ )?\/run\/?$/.test(cmd)) return 'nginx.pid\nsecrets';
        return { unscripted: 'kubectl exec ' + words(cmd)[0] };
      }),
      remote('(?:pod/)?client', 'curl((?: -[sSiIfL]+| -m \\d+)*) (?:http://)?web(?:\\.payments(?:\\.svc(?:\\.cluster\\.local)?)?)?(?::80)?/?(?:index\\.html)?', (s, m) => {
        const flags = m[1] || '';
        if (s.cluster.deleted) return bad(`curl: (7) Failed to connect to web port 80 after 1 ms: Could not connect to server\ncommand terminated with exit code 7`);
        if (/I/.test(flags)) return RO_HEADERS + '\n';
        return (/i/.test(flags) ? RO_HEADERS + '\n\n' : '') + RO_PAGE;
      }),
    ],
    writes: (install, sync) => [
      rule('rollout undo ' + dep + '[ /]web', s => {
        const c = s.cluster, cur = canon(podSpec(c.manifest)) + '|' + c.restarts;
        const prev = c.sets.filter(x => x.key !== cur).sort((a, b) => b.revision - a.revision)[0];
        if (!prev) return bad('error: no rollout history found for deployment "web"');
        c.manifest = KG.cloneCluster(c.manifest); c.manifest.spec.template.spec = KG.cloneCluster(prev.spec); c.restarts = Number(prev.key.split('|').pop());
        sync(c, 'apply'); changed(s);
        return "Warning: resource deployments/web was previously managed with 'kubectl apply'. Rolling back will not update the kubectl.kubernetes.io/last-applied-configuration annotation, which may cause unexpected behavior on future 'kubectl apply' operations. Consider using 'kubectl apply' with your previous configuration file instead.\ndeployment.apps/web rolled back";
      }),
      rule('delete (?:pods?|po)[ /](web-[\\w-]+)', (s, m) => {
        const c = s.cluster, p = c.pods.find(x => x.name === m[1]);
        if (!p) return notFound('pods', m[1]);
        const fresh = podSuffix(p.name + 'd');
        if (p.crash) Object.assign(p, roCrash(p.rs, fresh, p.run, { age: '4s', rc: 1, restarts: '1 (2s ago)', ip: p.ip, node: p.node, t: p.t }));
        else Object.assign(p, roPod(p.rs, fresh, { ...p, name: undefined, age: '4s' }), { name: p.rs + '-' + fresh });
        roSort(c); changed(s);
        return `pod "${m[1]}" deleted from payments namespace`;
      }),
    ],
    goal: 'web v2 ki release poori karo: dono Pods v2 par aur Ready. SEC-112 ki shart: readOnlyRootFilesystem: true rehna chahiye. Saboot: naye Pod mein site ki file badalne ki koshish "Read-only file system" de. File web.yaml hai.',
    tasks: [seen('Naya v2 Pod baar-baar kyun gir raha hai? Uske logs padho: nginx kya nahi kar paa raha?', 'rofs'),
      after('nginx ko sirf zaroori folders likhne do (hardening rakh kar). Phir rollout status: v2 ke dono Pods Ready.', 'done', roOK),
      after('Saboot: naye Pod mein exec karke /usr/share/nginx/html mein ek file banane ki koshish karo. "Read-only file system" aana chahiye.', 'proof', roOK)],
    solution: ['kubectl get pods', 'kubectl logs ' + RO_V2 + '-v7vsj',
      edit(roFile, '          readOnlyRootFilesystem: true\n', '          readOnlyRootFilesystem: true\n        volumeMounts:\n        - name: cache\n          mountPath: /var/cache/nginx\n        - name: run\n          mountPath: /run\n      volumes:\n      - name: cache\n        emptyDir: {}\n      - name: run\n        emptyDir: {}\n'),
      'kubectl apply -f web.yaml', 'kubectl rollout status deploy/web', 'kubectl get pods',
      'kubectl exec web-6c87db8f78-c468x -- touch /usr/share/nginx/html/hack.html'],
    why: ['Purane v1 Pods 1/1 chal rahe hain. Naya v2 Pod 0/1, CrashLoopBackOff, 8 restarts.',
      'nginx shuru hote hi /var/cache/nginx/client_temp folder banata hai. Read-only file system: bana nahi paaya, toh band.',
      'Hardening rehne do. Sirf do jagah emptyDir (Pod ke saath bani khaali, likhne layak jagah): /var/cache/nginx (temp folders) aur /run (nginx.pid). Sirf cache wala fix karte toh agla error aata: open() "/run/nginx.pid" failed.',
      'Nayi template ke saath rollout.',
      'Dono naye Pods Ready. v1 ke Pods band.',
      'Pods ki list: sirf naye v2 Pods.',
      'Site ki files ab bhi read-only. Hardening zinda hai, aur nginx chal raha hai.'],
    hints: ['Naye Pod ke logs padho (kubectl logs <pod>). Aakhri lines mein [emerg]: nginx kaunsi jagah likhna chahta hai, aur kya error aaya?',
      'readOnlyRootFilesystem image ke saare folders ko read-only kar deta hai. nginx ko do jagah likhna hai: /var/cache/nginx (temp folders) aur /run (nginx.pid). web.yaml mein dono par emptyDir volume lagao (volumes + volumeMounts). Hardening ko mat hatao.'],
    cause: 'Security audit (SEC-112) ne har container ke liye readOnlyRootFilesystem: true maanga. Isse image ke saare folders read-only ho jaate hain, taaki koi attacker files na badal sake. Par nginx shuru hote hi kuch jagah likhta hai: /var/cache/nginx mein temp folders (client_temp waghera) aur /run mein nginx.pid. Read-only par mkdir fail, toh nginx exit 1, aur Pod CrashLoopBackOff. Readiness probe ki wajah se naya Pod kabhi Ready nahi hua, isliye purane v1 Pods traffic sambhalte rahe aur rollout atka raha.',
    successText: 'web v2 chal raha hai, hardening ke saath. Image ki files read-only hain, aur nginx sirf apne do emptyDir folders mein likhta hai.<br>Agli baar: readOnlyRootFilesystem lagao toh pehle app ke logs dekho: kis folder mein likhta hai (temp, cache, pid, /tmp). Sirf unhi par emptyDir lagao. Poore / ya site ke folder par nahi.',
  });
  // ───────────────────────── 38. inc-pod-failure-policy ─────────────────────────
  const pfFile = 'refund-batch.yaml';
  const pfSource = `# refund-batch: raat ko din bhar ke refunds bank ko bhejti hai.
# Exit codes (payments team ka contract):
#   0  = saare refunds chale gaye
#   1  = bank ne timeout diya (dobara chalao, aksar theek ho jaata hai)
#   42 = input file mein galat data (dobara chalana bekaar, insaan ko dekhna hoga)
apiVersion: batch/v1
kind: Job
metadata:
  name: refund-batch
  namespace: payments
spec:
  backoffLimit: 4
  template:
    spec:
      restartPolicy: Never
      containers:
      - name: refund
        image: busybox:1.36
        command: ["sh", "-c"]
        args:
        - |
          echo "refund-batch: 120 rows padh raha hoon"
          echo "row 41: amount NaN hai, galat input"
          exit 42
`;
  /* kind cap-b10 out-pfp / out-pfp2: backoffLimit 4 → 5 Pods (har ek exit 42), ~2m40s, BackoffLimitExceeded.
     podFailurePolicy FailJob [42] → 1 Pod, reason PodFailurePolicy. Policy purani Job par → podReplacementPolicy + "field is immutable". */
  const PF_UID0 = '1bc45714-621c-493e-9949-0cad3edf53fd';
  const PF_PODS0 = ['r2t2h', 'q25ms', 'h8zdz', 'j9mkd', 'jp9kr'], PF_AGES0 = ['2m41s', '2m30s', '2m10s', '90s', '10s'];
  const PF_UID1 = 'fb56b26f-b5cd-41cb-9ef7-ae115dc73256';
  // kubectl ki AGE jaisi: 2 minute tak seconds, 10 minute tak m+s.
  const pfAge = n => n < 120 ? n + 's' : n < 600 ? Math.floor(n / 60) + 'm' + (n % 60 ? n % 60 + 's' : '') : Math.floor(n / 60) + 'm';
  // Pod banne ka waqt (s): retry ka intezaar 10s, 20s, 40s, 80s, 160s... (kind: 15:01:28, :39, :59, 15:02:39, 15:03:59)
  const PF_T = [0, 11, 31, 71, 151, 311, 631];
  const pfUid = seed => { const h = KG.incidentKit.execId('pf/' + seed); return [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20, 32)].join('-'); };
  const pfLabels = uid => ({ 'batch.kubernetes.io/controller-uid': uid, 'batch.kubernetes.io/job-name': 'refund-batch', 'controller-uid': uid, 'job-name': 'refund-batch' });
  const pfScript = d => (podSpec(d).containers[0].args || []).join('\n');
  // Container ka exit code: script mein jo "exit N" pehle aaye (bina if ke script) — input wahi rehta hai toh 42.
  const pfExit = d => { const m = pfScript(d).match(/^\s*exit (\d+)\s*$/m); return m ? Number(m[1]) : 0; };
  // podFailurePolicy ka faisla (Kubernetes jaisa: rules kram mein, pehla milta hua jeet-ta hai; koi na mile toh Count).
  function pfAction(d, code) {
    for (const [i, r] of (d.spec.podFailurePolicy?.rules || []).entries()) {
      const e = r.onExitCodes; if (!e) continue;
      if (e.containerName && e.containerName !== 'refund') continue;
      const hit = e.operator === 'In' ? (e.values || []).includes(code) : e.operator === 'NotIn' ? !(e.values || []).includes(code) && code !== 0 : false;
      if (hit) return { action: r.action, index: i };
    }
    return { action: 'Count' };
  }
  const pfLog = ['refund-batch: 120 rows padh raha hoon', 'row 41: amount NaN hai, galat input'];
  function pfRun(c, first) {
    const d = c.manifest, n = ++c.runs, uid = first ? PF_UID0 : n === 2 ? PF_UID1 : pfUid(String(n)), bl = d.spec.backoffLimit ?? 6, code = pfExit(d);
    const pod = (i, age) => ({ name: 'refund-batch-' + (first ? PF_PODS0[i] : n === 2 && i === 0 ? 'lxmrl' : podSuffix('pf' + n + '-' + i)), labels: pfLabels(uid), ready: '0/1',
      status: code ? 'Error' : 'Completed', restarts: 0, age, ip: '10.244.' + (i % 2 ? 2 : 1) + '.' + (140 + i), node: i % 2 ? 'gurukul-worker2' : 'gurukul-worker', code });
    c.uid = uid; c.bl = bl; c.first = first; c.ignored = false; c.gone = [];
    if (!code) { c.status = 'Complete'; c.reason = null; c.dur = '4s'; c.age = '6s'; c.jobPods = [pod(0, '6s')]; return; }
    const act = pfAction(d, code);
    if (act.action === 'FailJob') { c.status = 'Failed'; c.reason = 'PodFailurePolicy'; c.rule = act.index; c.dur = '10s'; c.age = '10s'; c.jobPods = [pod(0, '10s')]; return; }
    // kind cap-pfp2: Ignore par fail ginti nahi hoti, Job retry karti rehti hai (kabhi Failed nahi).
    if (act.action === 'Ignore') { c.status = 'Running'; c.reason = null; c.ignored = true; c.dur = '75s'; c.age = '75s'; c.jobPods = ['75s', '65s', '45s', '5s'].map((a, i) => pod(i, a)); return; }
    // Failed Job: DURATION = AGE (kind). backoffLimit 0 wala kind run: 21s par dekha.
    const k = Math.min(bl, PF_T.length - 1), obs = bl === 0 ? 21 : PF_T[k] + 10;
    c.status = 'Failed'; c.reason = 'BackoffLimitExceeded'; c.dur = c.age = first ? '2m40s' : pfAge(obs);
    c.jobPods = Array.from({ length: k + 1 }, (_, i) => pod(i, first ? PF_AGES0[i] : pfAge(obs - PF_T[i])));
  }
  const pfOKPolicy = d => podSpec(d).restartPolicy === 'Never' && (d.spec.backoffLimit ?? 6) >= 2 && pfAction(d, 42).action === 'FailJob' && pfAction(d, 1).action === 'Count';
  const pfOK = c => !c.deleted && pfExit(c.manifest) === 42 && c.status === 'Failed' && c.reason === 'PodFailurePolicy' && c.jobPods.length === 1 && pfOKPolicy(c.manifest);
  const pfTip = c => {
    const d = c.manifest;
    if (c.deleted) return '';
    if (c.first) return c.bl !== 4 ? '\nTip: yeh Job pehle hi Failed hai. backoffLimit badalne se Failed Job dobara nahi chalti, aur exit 42 aur exit 1 mein fark bhi nahi aata.' : '';
    if (pfExit(d) !== 42) return '\nTip: script ya input badalna data team ka kaam hai. Job ko sikhana hai ki galat input (exit 42) par turant ruke.';
    if ((d.spec.backoffLimit ?? 6) < 2 && c.reason === 'BackoffLimitExceeded') return '\nTip: Job ek Pod ke baad ruki, par bank timeout (exit 1) par bhi ab retry nahi hoga. Sirf exit 42 par turant ruko; retry rehne do.';
    if (c.reason === 'PodFailurePolicy' && pfAction(d, 1).action !== 'Count') return '\nTip: exit 42 par ruki, theek. Par policy exit 1 (bank timeout) ko bhi rok rahi hai. Timeout par retry chahiye.';
    if (c.reason === 'PodFailurePolicy' && (d.spec.backoffLimit ?? 6) < 2) return '\nTip: backoffLimit itna kam hai ki bank timeout par retry ka mauka hi nahi. 4 rehne do.';
    return '';
  };
  const pfDoc = c => ({ ...c.manifest, metadata: { ...c.manifest.metadata, labels: pfLabels(c.uid) },
    spec: { ...c.manifest.spec, completionMode: 'NonIndexed', completions: 1, manualSelector: false, parallelism: 1, podReplacementPolicy: c.manifest.spec.podFailurePolicy ? 'Failed' : 'TerminatingOrFailed',
      selector: { matchLabels: { 'batch.kubernetes.io/controller-uid': c.uid } }, suspend: false, template: { metadata: { labels: pfLabels(c.uid) }, spec: podSpec(c.manifest) } },
    status: pfStatus(c) });
  function pfStatus(c) {
    if (c.status === 'Complete') return { completionTime: '2026-12-09T15:04:21Z', conditions: [{ type: 'SuccessCriteriaMet', status: 'True' }, { type: 'Complete', status: 'True' }], ready: 0, startTime: '2026-12-09T15:04:17Z', succeeded: 1, terminating: 0 };
    if (c.status === 'Running') return { ready: 0, startTime: '2026-12-09T15:04:15Z', terminating: 0, uncountedTerminatedPods: {} };
    const msg = c.reason === 'PodFailurePolicy' ? `Container refund for pod payments/${c.jobPods[0].name} failed with exit code 42 matching FailJob rule at index ${c.rule}` : 'Job has reached the specified backoff limit';
    const t = c.first ? '2026-12-09T15:04:02Z' : '2026-12-09T15:04:18Z';
    return { conditions: ['FailureTarget', 'Failed'].map(type => ({ lastProbeTime: t, lastTransitionTime: t, message: msg, reason: c.reason, status: 'True', type })),
      failed: c.jobPods.length, ready: 0, startTime: c.first ? '2026-12-09T15:01:28Z' : '2026-12-09T15:04:15Z', terminating: 0, uncountedTerminatedPods: {} };
  }
  function pfEvents(c) {
    const evAge = a => { const m = String(a).match(/^(?:(\d+)m)?(?:(\d+)s)?$/); return pfAge((Number(m?.[1] || 0) * 60 + Number(m?.[2] || 0)) + 2); };
    const FIRST_EV = ['2m43s', '2m32s', '2m12s', '92s', '12s'];
    const ev = c.jobPods.map((p, i) => ['Normal', 'SuccessfulCreate', c.first ? FIRST_EV[i] : c.reason === 'PodFailurePolicy' || c.ignored ? p.age : evAge(p.age), 'job-controller', 'Created pod: ' + p.name]);
    if (c.status === 'Complete') return [...ev, ['Normal', 'Completed', '2s', 'job-controller', 'Job completed']];
    if (c.status === 'Running') return ev;
    if (c.reason === 'PodFailurePolicy') return [...ev, ['Warning', 'PodFailurePolicy', '7s', 'job-controller', pfStatus(c).conditions[0].message]];
    return [...ev, ['Warning', 'BackoffLimitExceeded', c.first ? '9s' : c.bl === 0 ? '17s' : '7s', 'job-controller', 'Job has reached the specified backoff limit']];
  }
  function pfDescribe(c) {
    const d = c.manifest, ctr = podSpec(d).containers[0], lab = pfLabels(c.uid), pad = '                  ';
    const labLines = Object.keys(lab).map((k, i) => (i ? pad : '') + k + '=' + lab[k]).join('\n');
    const tLab = Object.keys(lab).map((k, i) => (i ? '           ' : '') + k + '=' + lab[k]).join('\n');
    const n = c.jobPods.length, counts = c.status === 'Complete' ? '0 Active (0 Ready) / 1 Succeeded / 0 Failed' : c.status === 'Running' ? '0 Active (0 Ready) / 0 Succeeded / 0 Failed' : `0 Active (0 Ready) / 0 Succeeded / ${n} Failed`;
    return `Name:             refund-batch
Namespace:        payments
Selector:         batch.kubernetes.io/controller-uid=${c.uid}
Labels:           ${labLines}
Annotations:      <none>
Parallelism:      1
Completions:      1
Completion Mode:  NonIndexed
Suspend:          false
Backoff Limit:    ${c.bl}
Start Time:       ${c.first ? 'Wed, 09 Dec 2026 15:01:28 +0000' : 'Wed, 09 Dec 2026 15:04:15 +0000'}
${c.status === 'Complete' ? 'Completed At:     Wed, 09 Dec 2026 15:04:21 +0000\nDuration:         4s\n' : ''}Pods Statuses:    ${counts}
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
    Environment:   <none>
    Mounts:        <none>
  Volumes:         <none>
  Node-Selectors:  <none>
  Tolerations:     <none>
Events:
${describeTable([['Type', 'Reason', 'Age', 'From', 'Message'], ['----', '------', '----', '----', '-------'], ...pfEvents(c)])}`;
  }
  const pfSeen = (s, out) => {
    if (/Exit Code:\s+42|exitCode: 42|"exitCode":42/.test(out)) record(s, 'code42', out);
    if (pfOK(s.cluster) && /PodFailurePolicy|refund-batch\s+Failed\s+0\/1/.test(out)) record(s, 'done', out);
  };
  const pfJobs = resourceView({ aliases: '(?:jobs?(?:\\.batch)?)', resource: 'jobs.batch',
    objects: c => c.deleted ? [] : [pfDoc(c)],
    columns: w => ['NAME', 'STATUS', 'COMPLETIONS', 'DURATION', 'AGE', ...(w ? ['CONTAINERS', 'IMAGES', 'SELECTOR'] : [])],
    cells: (d, w, c) => ['refund-batch', c.status, c.status === 'Complete' ? '1/1' : '0/1', c.dur, c.age, ...(w ? ['refund', 'busybox:1.36', 'batch.kubernetes.io/controller-uid=' + c.uid] : [])],
    describe: (d, c) => pfDescribe(c) + pfTip(c),
    observe: pfSeen });
  const pfPods = resourceView({ aliases: '(?:pods?|po)', resource: 'pods',
    objects: c => c.jobPods.filter(p => !(c.gone || []).includes(p.name)).sort((a, b) => a.name < b.name ? -1 : 1).map(p => ({ apiVersion: 'v1', kind: 'Pod', metadata: { name: p.name, namespace: 'payments', labels: p.labels },
      spec: { ...podSpec(c.manifest), nodeName: p.node }, status: { phase: p.status === 'Completed' ? 'Succeeded' : 'Failed', podIP: p.ip,
        containerStatuses: [{ name: 'refund', image: 'docker.io/library/busybox:1.36', ready: false, restartCount: 0, started: false,
          state: { terminated: { exitCode: p.code, reason: p.code ? 'Error' : 'Completed' } } }] } })),
    columns: w => ['NAME', 'READY', 'STATUS', 'RESTARTS', 'AGE', ...(w ? ['IP', 'NODE', 'NOMINATED NODE', 'READINESS GATES'] : [])],
    cells: (d, w, c) => { const p = c.jobPods.find(x => x.name === d.metadata.name); return [p.name, p.ready, p.status, p.restarts, p.age, ...(w ? [p.ip, p.node, '<none>', '<none>'] : [])]; },
    describe: (d, c) => { const p = c.jobPods.find(x => x.name === d.metadata.name);
      return describePod(p, podSpec(c.manifest), { owner: 'Job/refund-batch', started: 'Wed, 09 Dec 2026 15:01:28 +0000', phase: p.code ? 'Failed' : 'Succeeded', readyToStart: false,
        state: ['    State:\tTerminated', `      Reason:\t${p.code ? 'Error' : 'Completed'}`, `      Exit Code:\t${p.code}`,
          '      Started:\tWed, 09 Dec 2026 15:01:29 +0000', '      Finished:\tWed, 09 Dec 2026 15:01:29 +0000'],
        events: podEvents(p.name, p.node, podSpec(c.manifest), { age: p.age, started: p.age }) }); },
    observe: pfSeen });
  const PF_JOB = '(?:jobs?(?:\\.batch)?)';
  // Go struct jaisa JSON (kind: "Invalid value: {"Rules":[...]}: field is immutable").
  const pfGoPolicy = pol => !pol ? 'null' : JSON.stringify({ Rules: (pol.rules || []).map(r => ({ Action: r.action ?? '',
    OnExitCodes: r.onExitCodes ? { ContainerName: r.onExitCodes.containerName ?? null, Operator: r.onExitCodes.operator ?? '', Values: r.onExitCodes.values ?? null } : null,
    OnPodConditions: r.onPodConditions ? r.onPodConditions.map(x => ({ Type: x.type ?? '', Status: x.status ?? 'True' })) : null })) });
  // API ki jaanch (kind v1.37 cap-pfp2 ke asli messages).
  function pfPolicyError(d) {
    const errs = [], names = [...(podSpec(d).containers || []), ...(podSpec(d).initContainers || [])].map(x => x.name);
    for (const [i, r] of (d.spec.podFailurePolicy.rules || []).entries()) {
      const at = `spec.podFailurePolicy.rules[${i}]`;
      if (!['Count', 'FailIndex', 'FailJob', 'Ignore'].includes(r.action)) errs.push(`${at}.action: Unsupported value: "${r.action ?? ''}": supported values: "Count", "FailIndex", "FailJob", "Ignore"`);
      if (r.action === 'FailIndex') return '(simulator) FailIndex sirf Indexed Job (backoffLimitPerIndex) ke liye hai. Yeh Job NonIndexed hai: FailJob use karo.';
      if (!r.onExitCodes === !r.onPodConditions) { errs.push(`${at}: Invalid value: specifying one of OnExitCodes and OnPodConditions is required`); continue; }
      const e = r.onExitCodes; if (!e) continue;
      if (e.containerName && !names.includes(e.containerName)) errs.push(`${at}.onExitCodes.containerName: Invalid value: "${e.containerName}": must be one of the container or initContainer names in the pod template`);
      if (!['In', 'NotIn'].includes(e.operator)) errs.push(`${at}.onExitCodes.operator: Unsupported value: "${e.operator ?? ''}": supported values: "In", "NotIn"`);
      const v = Array.isArray(e.values) ? e.values : [];
      if (!v.length) { errs.push(`${at}.onExitCodes.values: Invalid value: []: at least one value is required`); continue; }
      v.forEach((x, j) => {
        if (e.operator === 'In' && x === 0) errs.push(`${at}.onExitCodes.values[${j}]: Invalid value: 0: must not be 0 for the In operator`);
        if (v.slice(0, j).includes(x)) errs.push(`${at}.onExitCodes.values[${j}]: Duplicate value: ${x}`);
      });
      if (v.some((x, j) => j && x < v[j - 1])) errs.push(`${at}.onExitCodes.values: Invalid value: [${v.join(',')}]: must be ordered`);
    }
    if (!errs.length) return '';
    return errs.length === 1 ? `The Job "refund-batch" is invalid: ${errs[0]}` : `The Job "refund-batch" is invalid: \n${errs.map(x => '* ' + x).join('\n')}`;
  }
  const pfMission = mission({
    resource: 'job.batch', file: pfFile, source: pfSource, fileDesc: 'Raat ki refund Job (payments team)', manageDeletion: true,
    cluster: (() => { const c = { runs: 0, deleted: false, pods: [], manifest: KG.yaml.parse(pfSource) }; pfRun(c, true); delete c.manifest; return c; })(),
    precheck: (s, d) => {
      const c = s.cluster, pol = d.spec?.podFailurePolicy;
      c.creating = c.deleted;
      if (pol) {
        if (podSpec(d)?.restartPolicy !== 'Never') return `The Job "refund-batch" is invalid: spec.template.spec.restartPolicy: Invalid value: "${podSpec(d)?.restartPolicy}": only "Never" is supported when podFailurePolicy is specified`;
        const err = pfPolicyError(d); if (err) return err;
      }
      if (!c.deleted && canon(d.spec) !== canon(c.manifest.spec)) {
        const old = c.manifest.spec.podFailurePolicy || null;
        if (canon(pol || null) !== canon(old))
          return pol && !old ? `The Job "refund-batch" is invalid: \n* spec.podReplacementPolicy: Unsupported value: "TerminatingOrFailed": supported values: "Failed"\n* spec.podFailurePolicy: Invalid value: ${pfGoPolicy(pol)}: field is immutable`
            : `The Job "refund-batch" is invalid: spec.podFailurePolicy: Invalid value: ${pfGoPolicy(pol)}: field is immutable`;
        // kind: purani Job ka sirf backoffLimit badla → "configured" (par Failed Job Failed hi rehti hai).
        const same = (a, b) => canon({ ...a, backoffLimit: 0 }) === canon({ ...b, backoffLimit: 0 });
        if (!same(d.spec, c.manifest.spec))
          return '(simulator) Purani Job ki template (script, image, restartPolicy) badal nahi sakti: "field is immutable". Purani Job delete karo, phir apply.';
      }
      return '';
    },
    onInstall: s => { const c = s.cluster; c.justRan = !!c.creating; if (c.creating) pfRun(c, false); else c.bl = c.manifest.spec.backoffLimit ?? 6; c.creating = false; },
    afterInstall: s => s.cluster.justRan ? `\n(simulator) Job ko chalne diya: ab jo dikhega woh ~${s.cluster.age} baad ka haal hai.` : '',
    reads: [pfJobs, pfPods,
      rule('logs (?:-l |--selector[ =])job-name=refund-batch((?: --tail[ =]\\d+)*)', (s, m) => {
        const c = s.cluster, live = c.jobPods.filter(p => !(c.gone || []).includes(p.name)); if (!live.length) return 'No resources found in payments namespace.';
        const n = Number((m[1].match(/--tail[ =](\d+)/) || [0, 10])[1]);
        return live.map(() => pfLog.slice(-n).join('\n')).join('\n');
      }),
      rule('logs (?:(?:jobs?|job\\.batch)/refund-batch|(?:pod/)?(refund-batch-[a-z0-9]{5}))((?: --previous| -p| --tail[ =]\\d+)*)', (s, m) => {
        const c = s.cluster;
        if (!m[1] && c.deleted) return notFound('jobs.batch', 'refund-batch');
        const live = c.jobPods.filter(p => !(c.gone || []).includes(p.name));
        const p = m[1] ? live.find(x => x.name === m[1]) : [...live].sort((a, b) => a.name < b.name ? 1 : -1)[0];
        if (!p) return m[1] ? bad(`error: error from server (NotFound): pods "${m[1]}" not found in namespace "payments"`) : bad('error: timed out waiting for the condition');
        if (/--previous|-p\b/.test(m[2] || '')) return bad(`Error from server (BadRequest): previous terminated container "refund" in pod "${p.name}" not found`);
        return (!m[1] && live.length > 1 ? `Found ${live.length} pods, using pod/${p.name}\n` : '') + tailOf((p.code ? pfLog : [pfLog[0]]).join('\n'), m);
      }),
      rule('wait --for=condition=(complete|failed) (?:jobs?|job\\.batch)/refund-batch(?: --timeout[ =][\\w.]+)?', (s, m) => {
        const c = s.cluster;
        if (c.deleted) return notFound('jobs.batch', 'refund-batch');
        if ((m[1] === 'complete' ? 'Complete' : 'Failed') !== c.status) return bad('error: timed out waiting for the condition on jobs/refund-batch');
        const out = 'job.batch/refund-batch condition met'; pfSeen(s, 'PodFailurePolicy'); return out;
      }),
      eventsRule(s => { const c = s.cluster; return c.deleted ? [] : pfEvents(c).map(([type, reason, age, , msg]) => [age, type, reason, 'job/refund-batch', msg]); }, pfSeen),
    ],
    writes: install => [
      // Pod delete: sirf list se hatta hai. Job ke counters (failed: 5) aur events wahi rehte hain (asli Job jaisa).
      rule('delete (?:pods?|po)[ /](refund-batch-[a-z0-9]{5})', (s, m) => {
        const c = s.cluster; if (!c.jobPods.some(p => p.name === m[1]) || (c.gone || []).includes(m[1])) return notFound('pods', m[1]);
        (c.gone ||= []).push(m[1]); return `pod "${m[1]}" deleted from payments namespace`;
      }),
      rule('delete (?:' + PF_JOB + '[ /]refund-batch|-f refund-batch\\.yaml)( --ignore-not-found(?:=true)?| --wait(?:=\\w+)?)*', (s, m) => {
        const c = s.cluster; if (c.deleted) return /--ignore-not-found/.test(m[0]) ? '' : notFound('jobs.batch', 'refund-batch');
        c.deleted = true; c.jobPods = []; changed(s);
        return 'job.batch "refund-batch" deleted from payments namespace';
      }),
      rule('create -f ' + pfFile.replace('.', '\\.'), s => {
        const c = s.cluster;
        if (!c.deleted) return bad(`Error from server (AlreadyExists): error when creating "${pfFile}": jobs.batch "refund-batch" already exists`);
        let doc; try { doc = KG.yaml.parse(s.edited?.[pfFile] ?? pfSource); } catch { return bad(`error: error parsing ${pfFile}`); }
        return install(s, doc, 'created');
      }),
      rule('replace --force -f ' + pfFile.replace('.', '\\.'), s => {
        const c = s.cluster, text = s.edited?.[pfFile] ?? pfSource;
        let doc; try { doc = KG.yaml.parse(text); } catch { return bad(`error: error parsing ${pfFile}`); }
        const was = !c.deleted; c.deleted = true; c.jobPods = [];
        const out = install(s, doc, 'replaced');
        // kind (cap-b10): pehle delete hota hai, phir create. Create fail = Job gayab (deleted line + error).
        if (typeof out === 'object') { if (was) changed(s); return was && out.err ? { out: 'job.batch "refund-batch" deleted from payments namespace', err: out.err } : out; }
        return (was ? 'job.batch "refund-batch" deleted from payments namespace\n' : '') + 'job.batch/refund-batch replaced';
      }),
    ],
    goal: 'Refund Job ko exit codes samjhao: galat input (exit 42) par Job pehle hi Pod ke baad ruk jaaye. Bank timeout (exit 1) par retry hote rahein (backoffLimit 4). Script aur input mat badlo. File refund-batch.yaml hai.',
    strict: true, names: c => [...c.jobPods.map(p => p.name), 'refund-batch'],
    strictTypes: 'pods?|po|jobs?|all',
    tasks: [seen('Job ne kitni baar koshish ki, aur har Pod ka exit code kya tha? Ek Pod ko describe karo.', 'code42'),
      after('Job ko batao: exit 42 par turant ruko, exit 1 par retry. Nayi Job pehle Pod ke baad Failed ho (reason PodFailurePolicy).', 'done', pfOK)],
    solution: ['kubectl get jobs', 'kubectl get pods', 'kubectl logs job/refund-batch', 'kubectl describe pod refund-batch-r2t2h', 'cat refund-batch.yaml',
      edit(pfFile, '  backoffLimit: 4\n', '  backoffLimit: 4\n  podFailurePolicy:\n    rules:\n    - action: FailJob\n      onExitCodes:\n        containerName: refund\n        operator: In\n        values: [42]\n    - action: Ignore\n      onPodConditions:\n      - type: DisruptionTarget\n'),
      'kubectl apply -f refund-batch.yaml', 'kubectl delete job refund-batch', 'kubectl apply -f refund-batch.yaml', 'kubectl get pods', 'kubectl describe job refund-batch'],
    why: ['Job Failed, 0/1, 2m40s laga.',
      'Paanch Pods, sab Error. backoffLimit 4 = 1 try + 4 retry.',
      'Har try mein wahi line: row 41 galat. Retry se input nahi badalta.',
      'Exit Code 42. File ke contract mein 42 = galat input, retry bekaar.',
      'File ke upar likha hai: 1 = bank timeout (retry karo), 42 = galat input (retry bekaar).',
      'podFailurePolicy: exit 42 par FailJob (turant ruko). Exit 1 par koi rule nahi, toh normal ginti aur retry. DisruptionTarget (node drain) par Ignore: hamari galti nahi, ginti mat karo.',
      'Purani Job par policy nahi lagti: "field is immutable". Job ki spec badal nahi sakti.',
      'Purani Job delete.',
      'Nayi Job, policy ke saath.',
      'Sirf ek Pod bana.',
      'Event PodFailurePolicy: exit code 42 matching FailJob rule at index 0. Pehle hi Pod par ruki.'],
    hints: ['Ek fail Pod ko describe karo: Exit Code kya hai? Phir cat refund-batch.yaml: upar exit codes ka matlab likha hai. Kaunsa code retry se kabhi theek nahi hoga?',
      'Job mein spec.podFailurePolicy likho: rule action FailJob, onExitCodes (containerName refund, operator In, values [42]). Exit 1 ke liye koi rule mat do (normal retry). Purani Job par policy nahi lagegi: delete job, phir apply.'],
    cause: 'refund-batch ka backoffLimit 4 hai: Job 5 baar tak koshish karti hai. Kal raat input file ki row 41 galat thi (amount NaN). Script ne exit 42 diya, jiska matlab hai "galat input, retry bekaar". Par Job har exit code ko ek jaisa ginti hai, toh usne wahi file 5 baar padhi, beech mein badhte intezaar ke saath (10s, 20s, 40s, 80s). Prod mein har try 12 minute ka hai: alert ek ghante baad aaya, aur settlement ka waqt nikal gaya.',
    successText: 'Ab galat input par Job pehle hi Pod ke baad rukti hai (PodFailurePolicy), aur alert turant aata hai. Bank timeout par retry ab bhi hota hai.<br>Agli baar: Job ke exit codes ka matlab likho, aur podFailurePolicy se Job ko sikhao: kaunsi galti retry se theek hoti hai (ginti karo), kaunsi nahi (FailJob), aur kaunsi hamari nahi (node drain: Ignore).',
  });
  // File bina badle dobara apply: asli kubectl "unchanged" kehta hai.
  { const f = pfMission.files[pfFile], apply = f.apply;
    f.apply = (s, text, docs) => !s.cluster.deleted && docs?.length === 1 && canon(docs[0]) === canon(s.cluster.manifest) ? 'job.batch/refund-batch unchanged' : apply(s, text, docs); }
  // ───────────────────────── 39. inc-hpa-replicas ─────────────────────────
  const hpFile = 'pay-api.yaml';
  const hpDeploy = (ver, rep) => `# pay-api: CI har release par yahi file chalata hai: kubectl apply -f pay-api.yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: pay-api
  namespace: payments
spec:
${rep == null ? '' : `  replicas: ${rep}\n`}  selector:
    matchLabels:
      app: pay-api
  template:
    metadata:
      labels:
        app: pay-api
    spec:
      containers:
      - name: api
        image: nginx:1.27-alpine
        env:
        - name: VERSION
          value: ${ver}
        resources:
          requests:
            cpu: 50m
            memory: 32Mi
        readinessProbe:
          httpGet:
            path: /
            port: 80
          periodSeconds: 2
`;
  const hpSource = hpDeploy('v2', 2);
  /* kind cap-b10 out-hpa / out-hpa3 (HPA min 6, max 10):
     file mein replicas 2 → apply par 6 se 2, phir ~10s baad HPA "New size: 6; reason: Current number of replicas below Spec.MinReplicas".
     replicas line hatao (last-applied mein thi) → field hat-ta hai, default 1 → ~12s tak 1 Pod.
     pehle `apply set-last-applied` (bina replicas) → phir apply → 6 hi rehte hain. RS hash template se (namespace se nahi). */
  const HP_V1 = 'pay-api-894447b76', HP_V2 = 'pay-api-589b5d9db5', HP_V3 = 'pay-api-85bf95f774';
  const hpSpecOf = ver => KG.yaml.parse(hpDeploy(ver, null)).spec.template.spec;
  const HP_KNOWN = [[HP_V1, canon(hpSpecOf('v1'))], [HP_V2, canon(hpSpecOf('v2'))], [HP_V3, canon(hpSpecOf('v3'))]];
  const HP_SFX = { [HP_V2]: ['nt8kt', 'xk6q4', 'fj895', 'rd4t4', '2prz6', 'fk5zl'] };
  const hpRel = spec => spec.containers?.[0]?.env?.find(e => e.name === 'VERSION')?.value || '';
  const hpSetName = key => HP_KNOWN.find(([, k]) => k === key.split('|')[0] && key.endsWith('|0'))?.[0] || 'pay-api-' + rsHash(key).slice(0, 10);
  const hpPod = (rs, i, gen, age) => ({ name: rs + '-' + ((gen === 0 && HP_SFX[rs] || [])[i] || podSuffix(rs + '/' + gen + '/' + i)), labels: { app: 'pay-api' }, rs, ready: '1/1', status: 'Running',
    restarts: 0, age, ip: '10.244.' + (i % 2 ? 2 : 1) + '.' + (60 + gen * 7 + i), node: i % 2 ? 'gurukul-worker2' : 'gurukul-worker' });
  const hpSort = c => c.pods.sort((a, b) => a.name < b.name ? -1 : 1);
  // Rolling update ke events (kind out-hpa): neeche gire toh purana RS seedha N par, naya ek-ek karke; phir HPA wapas 6.
  function hpRollEvents(oldRS, newRS, n) {
    const ev = [];
    if (n >= 6) {
      ev.push([newRS, 0, 2], [oldRS, 6, 5], [newRS, 2, 3], [oldRS, 5, 4], [newRS, 3, 4], [oldRS, 4, 3], [newRS, 4, 5]);
      return ev.map(([rs, a, b]) => `Scaled ${b > a ? 'up' : 'down'} replica set ${rs} from ${a} to ${b}`).concat('(combined from similar events): Scaled down replica set ' + oldRS + ' from 1 to 0');
    }
    ev.push(`Scaled down replica set ${oldRS} from 6 to ${n}`);
    for (let i = 0; i < n; i++) { ev.push(`Scaled up replica set ${newRS} from ${i} to ${i + 1}`); ev.push(`Scaled down replica set ${oldRS} from ${n - i} to ${n - i - 1}`); }
    ev.push(`Scaled up replica set ${newRS} from ${n} to 6`);
    return ev;
  }
  function hpSync(c, verb) {
    if (verb === 'initial') { c.manifest.spec.replicas = c.replicas; return; }
    if (verb === 'restart') c.restarts++;
    const spec = podSpec(c.manifest), key = canon(spec) + '|' + c.restarts;
    let set = c.sets.find(x => x.key === key);
    if (!set) { set = { name: hpSetName(key), key, spec: KG.cloneCluster(spec), revision: ++c.rev }; c.sets.push(set); }
    else if (set.name !== c.live) set.revision = ++c.rev;
    // Apply (file) ka 3-way faisla wrapper (c.pending) mein; scale/set env jaise seedhe badlaav mein manifest ka replicas.
    const want = c.pending ? c.pending.rep : (c.manifest.spec.replicas ?? c.replicas);
    const moved = set.name !== c.live, low = want < c.min, high = want > c.max;
    const fin = low ? c.min : high ? c.max : want;
    const t = ++c.gen, rows = [];
    if (moved) {
      const msgs = hpRollEvents(c.live, set.name, low ? want : 6);
      rows.push(...msgs.map(m => ['Normal', 'ScalingReplicaSet', m]));
      c.history.push(c.live); c.live = set.name; c.rolled = true;
      c.pods = Array.from({ length: fin }, (_, i) => hpPod(set.name, i, t, low && i >= want ? '4s' : low ? '16s' : (5 - Math.floor(i / 2)) + 's'));
    } else if (want !== c.replicas) {
      rows.push(['Normal', 'ScalingReplicaSet', `Scaled ${want > c.replicas ? 'up' : 'down'} replica set ${c.live} from ${c.replicas} to ${want}`]);
      if (low) rows.push(['Normal', 'ScalingReplicaSet', `Scaled up replica set ${c.live} from ${want} to ${c.min}`]);
      const keep = c.pods.filter(p => p.rs === c.live).slice(0, Math.min(want, fin));
      c.pods = [...keep, ...Array.from({ length: Math.max(0, fin - keep.length) }, (_, i) => hpPod(c.live, keep.length + i, t, '4s'))];
    }
    if (low) c.hpaEv.push({ age: '4s', msg: `New size: ${c.min}; reason: Current number of replicas below Spec.MinReplicas` });
    if (high) c.hpaEv.push({ age: '4s', msg: `New size: ${c.max}; reason: Current number of replicas above Spec.MaxReplicas` });
    c.deployEv = rows.length ? rows.map(([a, b, m]) => [a, b, low && /to 6$|from \d to 6/.test(m) && !/down/.test(m) ? '4s' : '16s', m]) : c.deployEv;
    if (rows.length) { c.generation += low || high ? 2 : 1; c.fresh = true; }
    c.lastDrop = low ? want : null;
    if (moved && hpRel(set.spec) === 'v3') c.v3drop = low; else if (low) c.v3drop = true;
    c.replicas = fin; c.manifest.spec.replicas = fin;
    hpSort(c);
  }
  const hpLive = c => c.sets.find(x => x.name === c.live).spec;
  const hpFileRep = c => c.lastApplied?.spec?.replicas;
  const hpOK = c => !c.deleted && hpRel(hpLive(c)) === 'v3' && c.replicas === 6 && hpFileRep(c) == null && !c.v3drop && c.min === 6 && c.max === 10
    && c.pods.length === 6 && c.pods.every(p => p.rs === c.live);
  const hpTip = c => {
    if (c.deleted || hpRel(hpLive(c)) !== 'v3') return '';
    if (c.v3drop && c.lastDrop != null) return `\nTip: v3 aa gaya, par deploy ke waqt Pods kuch second ke liye ${c.lastDrop} reh gaye (kubectl describe deploy pay-api ke Events dekho). Raat 9 baje yeh 503 hota.` +
      (hpFileRep(c) == null ? ' Ab last-applied mein replicas nahi, toh agla apply safe hai. Saaf deploy dobara karke dekho: kubectl rollout undo deploy/pay-api, phir kubectl apply -f pay-api.yaml.' : ' File mein abhi bhi replicas hai.');
    if (c.v3drop) return '\nTip: v3 ke deploy mein ek baar Pods 6 se neeche gire the. Saaf deploy dobara: kubectl rollout undo deploy/pay-api, phir kubectl apply -f pay-api.yaml.';
    if (hpFileRep(c) != null) return `\nTip: abhi ${c.replicas} Pods hain, par file mein replicas: ${hpFileRep(c)} hai. Peak par HPA 9 karega, aur agla deploy phir ${hpFileRep(c)} laga dega. Pods ki ginti HPA ka kaam hai: file se replicas hatao.`;
    return '';
  };
  const hpSeen = (s, out) => {
    if (/from 6 to [1-5]\b|below Spec\.MinReplicas|^\+  replicas: [1-5]$/m.test(out)) record(s, 'dip', out);
    if (hpOK(s.cluster) && /pay-api\s+6\/6|successfully rolled out/.test(out)) record(s, 'done', out);
  };
  const hpSpecFor = (c, p) => (c.sets.find(x => x.name === p.rs) || c.sets[0]).spec;
  const hpSets = c => c.sets.map(x => { const mine = c.pods.filter(p => p.rs === x.name);
    return { ...x, desired: x.name === c.live ? c.replicas : 0, current: mine.length, ready: mine.length, age: x.name === HP_V1 ? '35d' : x.name === HP_V2 ? '20m' : x.name === c.live ? '16s' : '2m' }; });
  const hpRS = resourceView({ aliases: '(?:rs|replicasets?(?:\\.apps)?)', resource: 'replicasets.apps',
    objects: c => c.deleted ? [] : hpSets(c).filter(x => x.revision >= 1).sort((a, b) => a.name < b.name ? -1 : 1).map(x => ({ apiVersion: 'apps/v1', kind: 'ReplicaSet',
      metadata: { name: x.name, namespace: 'payments', labels: { app: 'pay-api' } }, spec: { replicas: x.desired }, status: { replicas: x.current, readyReplicas: x.ready }, age: x.age })),
    columns: () => ['NAME', 'DESIRED', 'CURRENT', 'READY', 'AGE'], cells: d => [d.metadata.name, d.spec.replicas, d.status.replicas, d.status.readyReplicas, d.age] });
  // HPA (kind out-hpa "describe hpa"): metrics milte hain, load kam hai (2%), isliye ScalingLimited TooFewReplicas.
  const hpaEvRows = c => {
    const ev = [];
    for (const e of c.hpaEv) { const last = ev.find(x => x.msg === e.msg); if (last) { last.n++; last.first = last.first || last.age; last.age = e.age; } else ev.push({ ...e, n: 1 }); }
    return ev.map(e => ['Normal', 'SuccessfulRescale', e.age + (e.n > 1 ? ` (x${e.n} over ${e.first})` : ''), 'horizontal-pod-autoscaler', e.msg]);
  };
  function hpaDescribe(s) {
    const c = s.cluster, pad = l => l.padEnd(55);
    const out = [pad('Name:') + 'pay-api', pad('Namespace:') + 'payments', pad('Labels:') + '<none>', pad('Annotations:') + '<none>',
      pad('CreationTimestamp:') + 'Wed, 04 Nov 2026 09:12:41 +0000', pad('Reference:') + 'Deployment/pay-api', pad('Metrics:') + '( current / target )',
      pad('  resource cpu on pods  (as a percentage of request):') + '2% (1m) / 70%', pad('Min replicas:') + c.min, pad('Max replicas:') + c.max,
      pad('Deployment pods:') + `${c.replicas} current / ${c.replicas} desired`,
      'Conditions:', describeTable([['Type', 'Status', 'Reason', 'Message'], ['----', '------', '------', '-------'],
        ['AbleToScale', 'True', 'ScaleDownStabilized', 'recent recommendations were higher than current one, applying the highest recent recommendation'],
        ['ScaledToZero', 'False', 'NotScaledToZero', 'the HPA controller did not scale the workload to zero'],
        ['ScalingActive', 'True', 'ValidMetricFound', 'the HPA was able to successfully calculate a replica count from cpu resource utilization (percentage of request)'],
        ['ScalingLimited', 'True', 'TooFewReplicas', 'the desired replica count is less than the minimum replica count']]),
      'Events:', describeTable([['Type', 'Reason', 'Age', 'From', 'Message'], ['----', '------', '----', '----', '-------'], ...hpaEvRows(c)])].join('\n');
    hpSeen(s, out); return out;
  }
  // kubectl diff (kind out-hpa "diff v2" / "diff v3 norep"): last-applied ki line LIVE wali hi rehti hai; generation +1.
  function hpDiff(s) {
    const c = s.cluster;
    let doc; try { doc = KG.yaml.parse(s.edited?.[hpFile] ?? hpSource); } catch { return bad(`error: error parsing ${hpFile}`); }
    const live = hpLive(c), next = podSpec(doc) || {}, rep = hpRep(c, doc);
    const repCh = rep !== c.replicas, relCh = hpRel(next) !== hpRel(live);
    if (canon({ ...next, containers: next.containers?.map(x => ({ ...x, env: [] })) }) !== canon({ ...live, containers: live.containers.map(x => ({ ...x, env: [] })) }))
      return { unscripted: 'kubectl diff (VERSION aur replicas ke alawa badlaav)' };
    if (!repCh && !relCh) return '';
    const P = 'apps.v1.Deployment.payments.pay-api', T = '2026-12-09 15:02:21.473061733 +0000';
    const L = [`diff -u -N /tmp/LIVE-539859735/${P} /tmp/MERGED-1620686925/${P}`, `--- /tmp/LIVE-539859735/${P}\t${T}`, `+++ /tmp/MERGED-1620686925/${P}\t${T}`,
      repCh ? '@@ -6,14 +6,14 @@' : '@@ -6,7 +6,7 @@', '    kubectl.kubernetes.io/last-applied-configuration: |', '      ' + JSON.stringify(sortKeys(c.lastApplied)),
      '  creationTimestamp: "2026-11-04T09:12:40Z"', `-  generation: ${c.generation}`, `+  generation: ${c.generation + 1}`, '  name: pay-api', '  namespace: payments', '  resourceVersion: "671728"'];
    if (repCh) L.push('  uid: d566f66f-5457-4404-a17b-38baead0970a', 'spec:', '  progressDeadlineSeconds: 600', `-  replicas: ${c.replicas}`, `+  replicas: ${rep}`, '  revisionHistoryLimit: 10', '  selector:', '    matchLabels:');
    if (relCh) L.push('@@ -31,7 +31,7 @@', '      containers:', '      - env:', '        - name: VERSION', `-          value: ${hpRel(live)}`, `+          value: ${hpRel(next)}`,
      '        image: nginx:1.27-alpine', '        imagePullPolicy: IfNotPresent', '        name: api');
    const out = L.join('\n'); hpSeen(s, out); return out;
  }
  // Client-side apply ka 3-way faisla: file mein replicas → wahi; file mein nahi par last-applied mein tha → field hata, default 1; dono mein nahi → live jaisa.
  const hpRep = (c, doc) => doc.spec?.replicas != null ? doc.spec.replicas : hpFileRep(c) != null ? 1 : c.replicas;
  const hpEvents = c => [...(c.deployEv || []).map(([type, reason, age, msg]) => [age, type, reason, 'deployment/pay-api', msg]),
    ...hpaEvRows(c).map(([type, reason, age, , msg]) => [age, type, reason, 'horizontalpodautoscaler/pay-api', msg])];
  const HPA_RE = '(?:hpa|horizontalpodautoscalers?(?:\\.autoscaling)?)';
  const hpMission = controllerMission({
    file: hpFile, source: hpSource, nodeAge: '42d', fileDesc: 'pay-api Deployment (CI yahi apply karta hai)',
    // review b10/b11: replicas ko patch se chhedna pehle chupchaap "patched" deta tha, kuch badalta nahi tha.
    preReads: [rule('patch ' + dep + '[ /]pay-api (.*)', (s, m) => /replicas/.test(m[1])
      ? '(simulator) Is mission mein replicas ka patch scripted nahi. Live object badalne se file ki galti nahi jaati: CI ka agla kubectl apply phir file wala replicas lagayega. Asli kaam file aur last-applied mein hai.'
      : { pass: true })],
    strict: true, names: c => [...c.pods.map(p => p.name), ...c.sets.map(x => x.name), 'pay-api'],
    strictTypes: 'pods?|po|deploy|deployments?|rs|replicasets?|hpa|horizontalpodautoscalers?|all',
    cluster: (() => {
      const la = KG.yaml.parse(hpSource); la.metadata.annotations = {};
      const c = { restarts: 0, rev: 2, gen: 0, generation: 4, live: HP_V2, history: [HP_V1], replicas: 6, min: 6, max: 10, lastApplied: la, v3drop: false, lastDrop: null,
        sets: [{ name: HP_V1, key: HP_KNOWN[0][1] + '|0', spec: hpSpecOf('v1'), revision: 1 }, { name: HP_V2, key: HP_KNOWN[1][1] + '|0', spec: hpSpecOf('v2'), revision: 2 }],
        hpaEv: [{ age: '20m', msg: 'New size: 6; reason: Current number of replicas below Spec.MinReplicas' }],
        deployEv: hpRollEvents(HP_V1, HP_V2, 2).map(m => ['Normal', 'ScalingReplicaSet', '20m', m]) };
      c.pods = Array.from({ length: 6 }, (_, i) => hpPod(HP_V2, i, 0, '20m'));
      hpSort(c); return c;
    })(),
    sync: hpSync,
    // mission() shuru mein manifest file se banata hai (replicas 2); live ginti HPA ki (c.replicas) — views padhne se pehle yahan bharo.
    status: c => (c.manifest.spec.replicas = c.replicas, { readyReplicas: c.pods.length, availableReplicas: c.pods.length, updatedReplicas: c.pods.filter(p => p.rs === c.live).length }),
    age: () => '35d',
    specFor: (c, p) => hpSpecFor(c, p),
    podOptions: (c, p) => ({ owner: 'ReplicaSet/' + p.rs, phase: 'Running', events: podEvents(p.name, p.node, hpSpecFor(c, p), { age: p.age, started: p.age }) }),
    controllerEvidence: hpSeen,
    describe: (d, c) => describeDeploy({ ...d, spec: { ...d.spec, replicas: c.replicas } }, { created: 'Wed, 04 Nov 2026 09:12:40 +0000', revision: Math.max(...c.sets.map(x => x.revision)),
      oldRS: c.history.slice(-1).map(n => n + ' (0/0 replicas created)').join(', ') || '<none>', newRS: c.live, newCount: `${c.replicas}/${c.replicas}`,
      events: (c.deployEv || []).map(([type, reason, age, msg]) => [type, reason, age, 'deployment-controller', msg]) }),
    precheck: (s, doc) => {
      const r = doc.spec?.replicas;
      if (r != null && !(Number.isInteger(r) && r >= 0)) return `The Deployment "pay-api" is invalid: spec.replicas: Invalid value: ${JSON.stringify(r)}: must be greater than or equal to 0`;
      return '';
    },
    reads: [hpRS, eventView(hpEvents, hpSeen),
      doneWhen(rolloutView(dep, 'pay-api', c => ({ lines: 'deployment "pay-api" successfully rolled out' + hpTip(c),
        progress: !c.fresh || c.lastDrop != null ? undefined : (c.fresh = false) || 'Waiting for deployment "pay-api" rollout to finish: 5 of 6 updated replicas are available...' })), hpOK),
      rule('rollout history ' + dep + '[ /]pay-api', s => 'deployment.apps/pay-api \nREVISION  CHANGE-CAUSE\n' +
        s.cluster.sets.map(x => x.revision).sort((a, b) => a - b).map(r => String(r).padEnd(10) + '<none>').join('\n') + '\n'),
      rule('get ' + HPA_RE + '(?:[ /]pay-api)?( -o wide)?', s => {
        const c = s.cluster, out = tbl([['NAME', 'REFERENCE', 'TARGETS', 'MINPODS', 'MAXPODS', 'REPLICAS', 'AGE'], ['pay-api', 'Deployment/pay-api', 'cpu: 2%/70%', c.min, c.max, c.replicas, '35d']]);
        hpSeen(s, out); return out;
      }),
      rule('describe ' + HPA_RE + '(?:[ /]pay-api)?', hpaDescribe),
      rule('diff -f ' + hpFile.replace('.', '\\.'), hpDiff),
      rule('apply view-last-applied ' + dep + '[ /]pay-api(?: -o yaml)?', s => format(sortKeys(s.cluster.lastApplied))),
      // kind out-hpa "explain replicas"
      rule('explain (?:deploy(?:ment)?s?(?:\\.apps)?)\\.spec\\.replicas', () => 'GROUP:      apps\nKIND:       Deployment\nVERSION:    v1\n\nFIELD: replicas <integer>\n\n\nDESCRIPTION:\n    Number of desired pods. This is a pointer to distinguish between explicit\n    zero and not specified. Defaults to 1.\n    \n'),
      rule('logs (?:pod/)?(pay-api-[\\w-]+|deploy(?:ment)?/pay-api)', () => '(simulator) Is mission mein pay-api ke access logs nahi banaye gaye. 503 ka saboot HPA aur Deployment ke events mein hai: kubectl describe hpa pay-api'),
    ],
    writes: (install, sync) => [
      // Pod delete: ReplicaSet turant naya Pod banata hai (review b10/b11: pehle Pod hamesha ke liye gayab ho jaata tha).
      rule('delete (?:pods?|po)[ /](pay-api-[\\w-]+)', (s, m) => {
        const p = s.cluster.pods.find(x => x.name === m[1]); if (!p) return notFound('pods', m[1]);
        p.name = p.rs + '-' + podSuffix(p.name + '/del/' + s.history.length); p.age = '3s'; hpSort(s.cluster);
        return `pod "${m[1]}" deleted from payments namespace`;
      }),
      // kind out-hpa "set-last-applied": har baar "configured"; live object nahi badalta.
      rule('apply set-last-applied -f ' + hpFile.replace('.', '\\.') + '(?: --create-annotation(?:=true|=false)?)?', s => {
        const c = s.cluster; if (c.deleted) return notFound('deployments.apps', 'pay-api');
        let doc; try { doc = KG.yaml.parse(s.edited?.[hpFile] ?? hpSource); } catch { return bad(`error: error parsing ${hpFile}`); }
        c.lastApplied = doc; changed(s); return 'deployment.apps/pay-api configured';
      }),
      rule('apply edit-last-applied .*', () => '(simulator) edit-last-applied ek editor kholta hai, jo yahan nahi chalta. Wahi kaam: file se replicas hatao, phir kubectl apply set-last-applied -f pay-api.yaml'),
      // kind test-58 ALT-SSA: bina replicas ki file → "serverside-applied", Pods 6 hi; last-applied bhi nayi file (bina replicas, bina "annotations":{}).
      rule('apply (.*--server-side(?:=true)?(?: .*)?)', (s, m) => {
        // review b10/b11: --server-side -f ke pehle/baad, --force-conflicts, --field-manager — sab asli kubectl jaise
        const a = words(m[1]); let file = null;
        for (let i = 0; i < a.length; i++) {
          const x = a[i];
          if (x === '-f' || x === '--filename') file = a[++i];
          else if (/^(?:-f|--filename)=/.test(x)) file = x.split('=').slice(1).join('=');
          else if (x === '--field-manager') i++;
          else if (!/^(?:--server-side(?:=true)?|--force-conflicts(?:=true)?|--field-manager=\S+)$/.test(x)) return { pass: true };
        }
        if (file !== hpFile) return { pass: true };
        const c = s.cluster;
        let doc; try { doc = KG.yaml.parse(s.edited?.[hpFile] ?? hpSource); } catch { return bad(`error: error parsing ${hpFile}`); }
        if (doc.spec?.replicas != null) return '(simulator) File mein abhi replicas hai: server-side apply mein HPA ke saath us field ka jhagda (conflict) hota hai. Pehle file se replicas hatao.';
        const copy = JSON.parse(JSON.stringify(doc));
        c.pending = { rep: c.replicas };
        const out = install(s, doc, 'serverside-applied');
        c.pending = null;
        if (typeof out === 'string') c.lastApplied = copy;
        return out;
      }),
      rule('(?:delete|edit|patch|scale|replace|label) ' + HPA_RE + '.*|autoscale .*', () => bad('(simulator) HPA mat chhedo: peak (raat 9 baje) par yahi 6 se 10 Pods karta hai. Dikkat HPA mein nahi, deploy ki file mein hai.')),
      rule('rollout undo ' + dep + '[ /]pay-api', s => {
        const c = s.cluster, cur = canon(podSpec(c.manifest)) + '|' + c.restarts;
        const prev = c.sets.filter(x => x.key !== cur).sort((a, b) => b.revision - a.revision)[0];
        if (!prev) return bad('error: no rollout history found for deployment "pay-api"');
        c.manifest = KG.cloneCluster(c.manifest); c.manifest.spec.template.spec = KG.cloneCluster(prev.spec); c.manifest.spec.replicas = c.replicas; c.restarts = Number(prev.key.split('|').pop());
        sync(c, 'apply'); changed(s);
        return KG.incidentKit.undoWarn('deployments', 'pay-api') + '\ndeployment.apps/pay-api rolled back';
      }),
    ],
    goal: 'Raat 9 baje se pehle pay-api v3 release karo (file pay-api.yaml). Deploy ke waqt Deployment ki replicas ki ginti 6 se neeche na jaaye (HPA ka min). Pods ki ginti HPA sambhalta hai (min 6, max 10): HPA mat chhedo. Agle har deploy ke liye bhi file theek rakho.',
    tasks: [seen('20 minute pehle checkout par 503 kyun aaye? HPA ya Deployment ke events dekho: Pods kitne tak gire, aur kisne wapas badhaye?', 'dip'),
      after('v3 live, 6/6 Pods, file mein replicas nahi, aur v3 ke deploy mein replicas ki ginti 6 se neeche nahi gayi.', 'done', hpOK)],
    solution: ['kubectl get deploy pay-api', 'kubectl get hpa', 'kubectl describe hpa pay-api', 'kubectl describe deploy pay-api', 'kubectl diff -f pay-api.yaml',
      edit(hpFile, '  replicas: 2\n', ''), 'kubectl diff -f pay-api.yaml', 'kubectl apply set-last-applied -f pay-api.yaml', 'kubectl diff -f pay-api.yaml',
      edit(hpFile, 'value: v2', 'value: v3'), 'kubectl diff -f pay-api.yaml', 'kubectl apply -f pay-api.yaml', 'kubectl rollout status deploy/pay-api'],
    why: ['6/6 Pods. Abhi sab theek dikhta hai.',
      'HPA: min 6, max 10. Ginti HPA sambhalta hai.',
      'HPA ke event: "New size: 6; reason: Current number of replicas below Spec.MinReplicas". Matlab kisi ne Pods 6 se kam kiye the.',
      'Deployment ke events: purana ReplicaSet seedha 6 se 2. Deploy ne hi Pods giraye.',
      'diff: file apply hui toh replicas 6 se 2. File mein replicas: 2 likha hai, toh har deploy HPA ka kaam ulat deta hai.',
      'File se replicas line hatayi.',
      'Ab diff: replicas 6 se 1! Pichhli apply ki yaad (last-applied) mein replicas 2 tha. kubectl sochta hai tumne field hataya, toh API default 1 lagati hai.',
      'set-last-applied: kubectl ki yaad ko nayi file (bina replicas) se badlo. Live Pods ko kuch nahi hota.',
      'Ab diff khaali: koi badlaav nahi. replicas ab HPA ka.',
      'Ab release: VERSION v3.',
      'diff mein sirf VERSION badla. replicas ki koi line nahi.',
      'Deploy. HPA ke 6 Pods ke saath rolling update.',
      'Rollout poora: v3 ke 6 Pods. Replicas ki ginti 6 se neeche nahi gayi. (Rollout ke beech 1 Pod kuch second unavailable dikh sakta hai: 25% maxUnavailable. Yeh normal hai, 6 se 2 wali giravat nahi.)'],
    hints: ['kubectl describe hpa pay-api ke Events padho: HPA ne Pods kyun badhaye? Phir kubectl diff -f pay-api.yaml chalao: apply se pehle dikhata hai kya badlega.',
      'File ka replicas: 2 har deploy par HPA ke 6 ko 2 kar deta hai. replicas line hatao. Par seedha apply mat karo: kubectl ko pichhli file yaad hai (last-applied), woh field hatayega aur default 1 lagega. Pehle kubectl apply set-last-applied -f pay-api.yaml, phir diff, phir v3 aur apply.'],
    cause: 'pay-api par HPA laga hai (min 6, max 10). Par CI wali file mein abhi bhi purana replicas: 2 likha tha. Har kubectl apply file ka 2 lagata hai: Pods 6 se 2, aur ~10 second baad HPA unhe wapas 6 karta hai. Un 10 second mein 2 Pods pe poora traffic: 503. Peak par HPA 9 Pods rakhta, toh deploy 9 se 2 kar deta.',
    successText: 'v3 live hai, aur deploy ke waqt replicas ki ginti 6 se neeche nahi gayi. Ab file mein replicas nahi: Pods ki ginti sirf HPA ki.<br>Agli baar: HPA lagao toh Deployment ki file se replicas hatao. Pehle kubectl apply set-last-applied se kubectl ki yaad se bhi hatao, warna pehli apply 1 Pod kar degi. Apply se pehle kubectl diff.',
  });
  // File apply: client-side 3-way faisla (c.pending), "unchanged", aur last-applied ki yaad.
  { const f = hpMission.files[hpFile], apply = f.apply;
    f.apply = (s, text, docs) => {
      const c = s.cluster, doc = docs?.length === 1 ? docs[0] : null;
      if (!doc || c.deleted) return apply(s, text, docs);
      const la = { ...KG.cloneCluster(doc), metadata: { ...doc.metadata, annotations: {} } };
      if (canon(sortKeys(la)) === canon(sortKeys(c.lastApplied)) && canon(podSpec(doc)) === canon(hpLive(c)) && hpRep(c, doc) === c.replicas) return 'deployment.apps/pay-api unchanged';
      c.pending = { rep: hpRep(c, doc) };
      const out = apply(s, text, docs);
      c.pending = null;
      if (typeof out === 'string') c.lastApplied = la;
      return out;
    }; }
  // ───────────────────────── 40. inc-keepalive-skew ─────────────────────────
  const kaFile = 'pay-api.yaml';
  const kaSource = `# pay-api Deployment.
# pay-api ke env (server ki settings):
#   MAX_REQUESTS_PER_CONN = ek connection par kitni requests; phir server "Connection: close" bhej kar
#                           connection band karta hai. Khaali ya 0 = koi had nahi.
apiVersion: apps/v1
kind: Deployment
metadata:
  name: pay-api
  namespace: payments
spec:
  replicas: 6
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
        command: ["python", "-u", "/app/server.py"]
        ports:
        - name: http
          containerPort: 8080
        readinessProbe:
          httpGet:
            path: /healthz
            port: http
          periodSeconds: 2
        resources:
          requests:
            cpu: 50m
            memory: 32Mi
        volumeMounts:
        - name: code
          mountPath: /app
      volumes:
      - name: code
        configMap:
          name: pay-api-code
`;
  /* kind cap-b10 out-ka: checkout ke 6 keep-alive connections. 2 se 6 Pods: saare connections purane 2 Pods par (4 + 2),
     naye 4 Pods ko "0 requests". Naya curl naye Pods tak jaata hai (kube-proxy theek). rollout restart: ek baar baat (2,2,1,1),
     agla scale phir khaali. MAX_REQUESTS_PER_CONN=50: connections badalte rehte hain, scale ke baad ~sab Pods ko traffic. */
  const KA_RS0 = 'pay-api-65c77d99d8', KA_RS_RESTART = 'pay-api-7d59c547c9';
  const KA_SFX = { [KA_RS0]: ['f6rv7', 'qz84n', '6g9wf', '8jq7k', 'l5s2q', 'vzjdl'], [KA_RS_RESTART]: ['8hxxx', '8z92s', '98jvx', 'f4886', '7khg9', 'ctngm', 'db2pw', 'wggk5'],
    fix: ['d7vzj', 'dfwl8', 'l64l2', 'ljppc', 'lxhzg', 'mmcnc', 'pjbp9', 'smndm', 'xtsg8', 'zbbbt'] };
  const KA_IPS = ['10.244.1.17', '10.244.2.49', '10.244.2.56', '10.244.1.23', '10.244.2.55', '10.244.1.22', '10.244.1.31', '10.244.2.63', '10.244.1.35', '10.244.2.67'];
  const kaMax = spec => { const v = spec.containers?.[0]?.env?.find(e => e.name === 'MAX_REQUESTS_PER_CONN')?.value; return v == null || v === '' ? 0 : Number(v); };
  const kaFixed = spec => { const n = kaMax(spec); return n >= 10 && n <= 1000; };
  const kaApi = c => c.pods.filter(p => !p.side);
  const KA_CHECKOUT = { name: 'checkout-75dfcb5d64-mklpw', side: true, owner: 'ReplicaSet/checkout-75dfcb5d64', labels: { app: 'checkout' }, ready: '1/1', status: 'Running', restarts: 0, age: '3h', ip: '10.244.2.51', node: 'gurukul-worker2',
    spec: { containers: [{ name: 'checkout', image: 'python:3.12-alpine', command: ['python', '-u', '/app/client.py'] }] } };
  const KA_CLIENT = { name: 'client', side: true, owner: null, labels: { run: 'client' }, ready: '1/1', status: 'Running', restarts: 0, age: '3h', ip: '10.244.2.50', node: 'gurukul-worker2',
    spec: { containers: [{ name: 'client', image: 'curlimages/curl:8.11.1', command: ['sleep', 'infinity'] }] } };
  const kaPod = (rs, i, age, conns, key) => ({ name: rs + '-' + ((KA_SFX[key || rs] || [])[i] || podSuffix(rs + '/' + i)), labels: { app: 'pay-api' }, rs, ready: '1/1', status: 'Running',
    restarts: 0, age, ip: KA_IPS[i % KA_IPS.length], node: KA_IPS[i % KA_IPS.length].startsWith('10.244.1.') ? 'gurukul-worker' : 'gurukul-worker2', conns });
  const kaSort = c => { c.pods.sort((a, b) => (a.side ? 0 : 1) - (b.side ? 0 : 1) || (a.name < b.name ? -1 : 1)); };
  // Connections toot-te hain (purane Pods gaye) → checkout naye connections banata hai: kind par 4 Pods par 2,2,1,1.
  const kaSpread = pods => { const order = [2, 2, 1, 1]; pods.forEach((p, i) => { p.conns = order[i] || 0; }); };
  // Ek 10s window: pinned = ~98 requests per connection; churn = connections ghoomte hain (kind "after fix+scale" jaise number).
  const KA_CHURN = [100, 9, 12, 90, 98, 146, 112, 61, 70, 98, 50, 10, 115, 88, 89, 30, 79, 50, 19, 50, 100, 49, 120, 86, 31, 118, 59, 30];
  const KA_JIT = [0, -1, 2, -2, 1, 0, -3, 2];
  function kaWindow(c) {
    const n = c.win++, api = kaApi(c).slice().sort((a, b) => a.name < b.name ? -1 : 1);
    const counts = api.map((p, i) => c.churn ? (KA_CHURN[(n * 7 + i * 3) % KA_CHURN.length] * ((n + i) % 9 === 4 ? 0 : 1)) : p.conns ? p.conns * 98 + KA_JIT[(n + i) % KA_JIT.length] : 0);
    return { rows: api.map((p, i) => ({ p, n: counts[i] })), err: false };
  }
  function kaTick(c, k = 3) { for (let i = 0; i < k; i++) c.windows.push(kaWindow(c)); }
  const kaLine = w => 'checkout: pichhle 10s → ' + (w.rows.filter(x => x.n).map(x => `${x.p.name}=${x.n}`).join(', ') || 'koi jawab nahi') + (w.err ? ' (errors 6)' : '');
  function kaSync(c, verb) {
    if (verb === 'initial') return;
    if (verb === 'restart') c.restarts++;
    const spec = podSpec(c.manifest), key = canon(spec) + '|' + c.restarts, want = c.manifest.spec.replicas ?? 1;
    let set = c.sets.find(x => x.key === key);
    if (!set) { set = { name: key === c.sets[0].key ? KA_RS0 : c.restarts === 1 && canon(spec) === canon(c.sets[0].spec) ? KA_RS_RESTART : 'pay-api-' + rsHash(key).slice(0, 10), key, spec: KG.cloneCluster(spec), revision: ++c.rev }; c.sets.push(set); }
    else if (set.name !== c.live) set.revision = ++c.rev;
    const fixed = kaFixed(set.spec), side = c.pods.filter(p => p.side);
    let api = kaApi(c);
    if (set.name !== c.live) {
      c.live = set.name; c.gen++;
      api = Array.from({ length: want }, (_, i) => kaPod(set.name, i, '40s', 0, fixed && set.name !== KA_RS_RESTART ? 'fix' : undefined));
      kaSpread(api); c.scaledAfterFix = fixed && want >= 8; c.windows = c.windows.slice(-6);
    } else if (want > api.length) {
      const sfxKey = fixed && set.name !== KA_RS_RESTART ? 'fix' : undefined;
      api = [...api, ...Array.from({ length: want - api.length }, (_, i) => kaPod(set.name, api.length + i, '20s', 0, sfxKey))];
      if (fixed) c.scaledAfterFix = true;
    } else if (want < api.length) {
      const drop = api.slice(want), keep = api.slice(0, want), lost = drop.reduce((n, p) => n + p.conns, 0);
      if (lost) keep[0].conns += lost; api = keep;
    }
    // churn = connections kabhi-kabhi band hote hain (koi bhi had 1..1000). Jeet ke liye kaFixed (10..1000) alag se chahiye.
    c.churn = kaMax(set.spec) > 0 && kaMax(set.spec) <= 1000;
    c.pods = [...side, ...api]; kaSort(c); kaTick(c);
  }
  const kaLive = c => c.sets.find(x => x.name === c.live).spec;
  const kaOK = c => !c.deleted && kaFixed(kaLive(c)) && c.scaledAfterFix && kaApi(c).length >= 8 && kaApi(c).every(p => p.rs === c.live);
  const kaTip = c => {
    const n = kaMax(kaLive(c));
    if (n > 0 && n < 10) return `\nTip: MAX_REQUESTS_PER_CONN=${n}: lagbhag har request par naya TCP connection. Load toh bantega, par har baar naya handshake: latency aur CPU dono badhenge. 50-100 jaisa number rakho.`;
    if (n > 1000) return `\nTip: MAX_REQUESTS_PER_CONN=${n}: ~98 requests/s par ek connection ko badalne mein ${Math.round(n / 98)} second. Naye Pods tak traffic bahut der se pahunchega.`;
    if (!n && c.gen > 0) return '\nTip: connections abhi bhi kabhi band nahi hote. Restart se ek baar baat gaye, par agla scale-up phir khaali Pods dega.';
    return '';
  };
  const kaSeen = (s, out) => {
    const c = s.cluster;
    // Saboot: naya Pod khaali (0 requests) ya checkout ke logs mein sirf kuch hi Pods.
    if (!c.churn && / 0 requests, 0 khule connections/.test(out)) record(s, 'skew', out);
    if (/checkout: pichhle 10s/.test(out) && !c.churn && kaApi(c).some(p => !p.conns)) record(s, 'skew', out);
    if (kaOK(c) && /checkout: pichhle 10s/.test(out)) {
      const fresh = kaApi(c).slice(6).map(p => p.name);
      if (fresh.some(n => new RegExp(n + '=[1-9]').test(out))) record(s, 'spread', out);
    }
  };
  const kaPodLog = (c, p) => {
    const start = `pay-api start: port 8080, MAX_REQUESTS_PER_CONN=${kaMax(kaLive(c)) || 'unlimited'}`;
    const lines = c.windows.slice(-3).map(w => { const x = w.rows.find(y => y.p.name === p.name); const n = x ? x.n : 0;
      return `pay-api: pichhle 10s mein ${n} requests, ${c.churn ? (n ? (n % 3) : 0) : p.conns} khule connections`; });
    return [start, ...lines].join('\n');
  };
  const kaTop = c => {
    const body = [[KA_CHECKOUT.name, '38m', '14Mi'], ['client', '0m', '0Mi'],
      ...kaApi(c).map(p => { const w = c.windows[c.windows.length - 1].rows.find(x => x.p.name === p.name)?.n || 0;
        return [p.name, Math.max(1, Math.round(w / 18)) + 'm', (w > 150 ? 23 : w > 50 ? 20 : 11) + 'Mi']; })].sort((a, b) => a[0] < b[0] ? -1 : 1);
    const rows = [['NAME', 'CPU(cores)', 'MEMORY(bytes)'], ...body];
    return rows.map(r => r[0].padEnd(Math.max(...rows.map(x => x[0].length)) + 3) + r[1].padEnd(13) + r[2].padEnd(16)).join('\n');
  };
  const kaEndpoints = c => { const ips = kaApi(c).map(p => p.ip + ':8080'); return ips.slice(0, 3).join(',') + (ips.length > 3 ? ` + ${ips.length - 3} more...` : ''); };
  const kaCurlOrder = [0, 3, 2, 5, 4, 5, 1, 2];
  const kaMission = controllerMission({
    file: kaFile, source: kaSource, nodeAge: '42d', fileDesc: 'pay-api Deployment (server ki settings upar likhi hain)',
    strict: true, names: c => [...c.pods.map(p => p.name), ...c.sets.map(x => x.name), 'pay-api', 'checkout', 'client'],
    strictTypes: 'pods?|po|deploy|deployments?|rs|replicasets?|svc|services?|endpoints|ep|endpointslices?|all',
    cluster: (() => {
      const c = { restarts: 0, rev: 1, gen: 0, win: 0, churn: false, scaledAfterFix: false, live: KA_RS0, curl: 0,
        sets: [{ name: KA_RS0, key: canon(KG.yaml.parse(kaSource).spec.template.spec) + '|0', spec: KG.yaml.parse(kaSource).spec.template.spec, revision: 1 }] };
      const api = Array.from({ length: 6 }, (_, i) => kaPod(KA_RS0, i, i < 2 ? '3h' : '20m', [4, 2][i] || 0));
      c.pods = [KA_CHECKOUT, KA_CLIENT, ...api]; kaSort(c);
      c.windows = []; kaTick(c, 6); c.windows[0].err = true;
      return c;
    })(),
    sync: kaSync,
    status: c => { const n = kaApi(c).length; return { readyReplicas: n, availableReplicas: n, updatedReplicas: kaApi(c).filter(p => p.rs === c.live).length }; },
    age: () => '3h',
    specFor: (c, p) => p.side ? p.spec : (c.sets.find(x => x.name === p.rs) || c.sets[0]).spec,
    podOptions: (c, p) => ({ owner: p.side ? p.owner : 'ReplicaSet/' + p.rs, phase: 'Running', events: /h$/.test(p.age) ? [] : podEvents(p.name, p.node, p.side ? p.spec : kaLive(c), { age: p.age, started: p.age }) }),
    podEvidence: kaSeen,
    precheck: (s, doc) => {
      const env = doc.spec?.template?.spec?.containers?.[0]?.env || [];
      if (env.some(e => e && e.value != null && typeof e.value !== 'string')) return '(simulator) env ki value hamesha string ho: value: "50" (quotes ke saath). Asli API number par "cannot unmarshal number" error deti hai.';
      return '';
    },
    reads: [
      rule('logs (?:deploy(?:ment)?/checkout|(?:pod/)?checkout-[\\w-]+)((?: --tail[ =]\\d+| --since[ =]\\w+| -f| --follow)*)', (s, m) => {
        const c = s.cluster, all = ['checkout start: 6 keep-alive connections pay-api ki taraf', ...c.windows.map(kaLine)];
        const out = tailOf(all.join('\n'), m); kaSeen(s, out); return out;
      }),
      rule('logs (?:pod/)?(pay-api-[a-z0-9]{9,10}-[a-z0-9]{5}|deploy(?:ment)?/pay-api)((?: --tail[ =]\\d+| --since[ =]\\w+)*)', (s, m) => {
        const c = s.cluster, byDeploy = /^deploy/.test(m[1]), api = kaApi(c);
        const p = byDeploy ? api.find(x => /h$/.test(x.age)) || api[0] : api.find(x => x.name === m[1]);
        if (!p) return notFound('pods', m[1]);
        const out = (byDeploy ? `Found ${api.length} pods, using pod/${p.name}\n` : '') + tailOf(kaPodLog(c, p), m);
        kaSeen(s, out); return out;
      }),
      rule('top (?:pods?|po)', s => kaTop(s.cluster)),
      rule('get (?:endpoints|ep)(?:[ /]pay-api)?', s => 'Warning: v1 Endpoints is deprecated in v1.33+; use discovery.k8s.io/v1 EndpointSlice\n' + tbl([['NAME', 'ENDPOINTS', 'AGE'], ['pay-api', kaEndpoints(s.cluster), '3h']])),
      rule('get endpointslices?(?:\\.discovery\\.k8s\\.io)?', s => tbl([['NAME', 'ADDRESSTYPE', 'PORTS', 'ENDPOINTS', 'AGE'], ['pay-api-4s5q4', 'IPv4', '8080',
        (ips => ips.slice(0, 3).join(',') + (ips.length > 3 ? ` + ${ips.length - 3} more...` : ''))(kaApi(s.cluster).map(p => p.ip)), '3h']])),
      rule('get (?:svc|services?)(?:[ /]pay-api)?( -o wide)?', (s, m) => tbl([['NAME', 'TYPE', 'CLUSTER-IP', 'EXTERNAL-IP', 'PORT(S)', 'AGE', ...(m[1] ? ['SELECTOR'] : [])], ['pay-api', 'ClusterIP', '10.96.248.232', '<none>', '80/TCP', '3h', ...(m[1] ? ['app=pay-api'] : [])]])),
      rule('describe (?:svc|services?)[ /]pay-api', s => [['Name:', 'pay-api'], ['Namespace:', 'payments'], ['Labels:', '<none>'], ['Annotations:', '<none>'], ['Selector:', 'app=pay-api'], ['Type:', 'ClusterIP'],
        ['IP Family Policy:', 'SingleStack'], ['IP Families:', 'IPv4'], ['IP:', '10.96.248.232'], ['IPs:', '10.96.248.232'], ['Port:', '<unset>  80/TCP'], ['TargetPort:', 'http/TCP'],
        ['Endpoints:', kaEndpoints(s.cluster)], ['Session Affinity:', 'None'], ['Internal Traffic Policy:', 'Cluster'], ['Events:', '<none>']].map(([k, v]) => k.padEnd(26) + v).join('\n')),
      // kind out-ka "curl x6 new conns": har naya curl = naya connection → kube-proxy naye Pods tak bhi bhejta hai.
      remote('(?:pod/)?client', 'curl((?: -[sSiIfLv]+| -m \\d+)*) (?:http://)?pay-api(?:\\.payments(?:\\.svc(?:\\.cluster\\.local)?)?)?(?::80)?(?:/[\\w/-]*)?', (s, m) => {
        const c = s.cluster, api = kaApi(c).slice().sort((a, b) => a.name < b.name ? -1 : 1), p = api[kaCurlOrder[c.curl++ % kaCurlOrder.length] % api.length];
        const body = p.name + '\n', head = `HTTP/1.1 200 OK\nServer: BaseHTTP/0.6 Python/3.12.16\nDate: Wed, 09 Dec 2026 19:12:0${c.curl % 10} GMT\nContent-Type: text/plain\nContent-Length: ${body.length}` +
          (c.churn && kaMax(kaLive(c)) === 1 ? '\nConnection: close' : '');
        const f = m[1] || '', vnote = /v/.test(f) ? '(simulator) curl -v ki lambi stderr (connect, TLS, headers) yahan nahi dikhayi jaati. Headers ke liye -si chalao.\n' : '';
        return vnote + (/I/.test(f) ? head + '\n' : (/i/.test(f) ? head + '\n\n' : '') + p.name);
      }),
      rule('get (?:rs|replicasets?(?:\\.apps)?)', s => tbl([['NAME', 'DESIRED', 'CURRENT', 'READY', 'AGE'], ...s.cluster.sets.slice().sort((a, b) => a.name < b.name ? -1 : 1).map(x => {
        const n = kaApi(s.cluster).filter(p => p.rs === x.name).length; return [x.name, n, n, n, x.name === KA_RS0 ? '3h' : '40s']; }),
      ['checkout-75dfcb5d64', 1, 1, 1, '3h']])),
      rolloutView(dep, 'pay-api', c => ({ lines: 'deployment "pay-api" successfully rolled out' + kaTip(c) })),
    ],
    writes: (install, sync) => [
      rule('rollout restart ' + dep + '[ /]checkout', s => {
        const c = s.cluster; kaSpread(kaApi(c).slice().sort((a, b) => a.name < b.name ? -1 : 1)); kaTick(c); changed(s);
        return 'deployment.apps/checkout restarted';
      }),
      rule('delete (?:pods?|po)[ /](pay-api-[\\w-]+|checkout-[\\w-]+)', () => '(simulator) Is mission mein Pod delete scripted nahi. Asli cluster mein ReplicaSet turant naya Pod bana deta. Wajah connections mein hai, Pod mein nahi.'),
    ],
    goal: 'Sale chal rahi hai. pay-api ke 6 Pods mein se sirf 2 kaam kar rahe hain. Aisa fix karo ki load har Pod par bante, aur aage ke scale-up mein naye Pods ko bhi traffic mile. Saboot: fix ke baad pay-api 8 Pods karo, aur checkout ke logs mein naye Pods dikhne chahiye. checkout ka code nahi badal sakte (doosri team ka hai).',
    tasks: [seen('Naye Pods ko traffic kyun nahi? checkout aur pay-api ke logs padho. Client se seedha curl karke bhi dekho.', 'skew'),
      after('Fix ke baad 8 Pods, aur checkout ke logs mein naye Pods ko bhi requests.', 'spread', kaOK)],
    solution: ['kubectl get pods', 'kubectl logs deploy/checkout --tail=3', 'kubectl logs pay-api-65c77d99d8-6g9wf', 'kubectl logs pay-api-65c77d99d8-f6rv7',
      'kubectl exec client -- curl -s pay-api', 'kubectl exec client -- curl -s pay-api', 'cat pay-api.yaml',
      edit(kaFile, '        image: python:3.12-alpine\n', '        image: python:3.12-alpine\n        env:\n        - name: MAX_REQUESTS_PER_CONN\n          value: "50"\n'),
      'kubectl apply -f pay-api.yaml', 'kubectl rollout status deploy/pay-api', 'kubectl scale deploy/pay-api --replicas=8', 'kubectl logs deploy/checkout --tail=2'],
    why: ['6 pay-api Pods, sab Ready. 2 purane (3h), 4 naye (20m).',
      'checkout ke logs: har 10s mein sirf 2 Pods ke naam. Ek ko ~392, doosre ko ~198 requests.',
      'Naya Pod: 0 requests, 0 khule connections. Woh Ready hai, Service mein bhi hai, par koi aata hi nahi.',
      'Purana Pod: 4 khule connections. Aur start line: MAX_REQUESTS_PER_CONN=unlimited.',
      'Naya curl naye Pod tak gaya! Service aur kube-proxy theek hain: woh naye connection ko baant-te hain.',
      'Doosra curl bhi kisi aur Pod par. Dikkat purane connections ki hai: checkout ke 6 connections 3 ghante se khule hain.',
      'File ke upar likha hai: MAX_REQUESTS_PER_CONN se server connection ko kuch requests ke baad band karta hai.',
      'Had 50: har connection ~50 requests ke baad band, checkout naya banata hai, aur kube-proxy use kisi bhi Pod par bhejta hai.',
      'Apply: naye Pods aayenge, purane band honge. Purane connections toot kar naye Pods par bante hain.',
      'Rollout poora. Saare Pods naye, had ke saath.',
      'Saboot ke liye 2 Pods aur.',
      'checkout ke logs mein naye Pods ke naam bhi: load bant gaya.'],
    hints: ['Ek naye Pod ke logs aur ek purane Pod ke logs milao: connections kitne khule hain? Phir client se 2-3 baar curl karo: naya connection kahan jaata hai?',
      'kube-proxy sirf naye connection ko Pod chunta hai. checkout ke connections kabhi band nahi hote (keep-alive), toh woh purane Pods se chipke hain. pay-api ko had do: env MAX_REQUESTS_PER_CONN="50" (file mein ya kubectl set env), apply, phir scale 8 aur checkout ke logs.'],
    cause: 'checkout pay-api ko 6 keep-alive connections se call karta hai: ek baar connection bana, phir usi par hazaaron requests. Service (kube-proxy) sirf naye connection ke waqt Pod chunta hai. Sale se pehle 2 Pods the, toh saare 6 connections unhi par bane. 2 se 6 Pods kiye, par koi naya connection bana hi nahi, toh 4 naye Pods khaali baithe rahe aur 2 purane overload.',
    successText: 'Ab har connection ~50 requests ke baad band hota hai, aur checkout naya connection banata hai. Naye Pods ko bhi traffic milta hai, scale-up ab sach mein kaam karta hai.<br>Agli baar: keep-alive (HTTP/1.1, gRPC, DB pool) ke saath Service load ko sirf connection ke waqt baant-ti hai. Server par connection ki umar ya requests ki had rakho (jaise MAX_REQUESTS_PER_CONN, max-connection-age), ya L7 load balancer/service mesh lagao.',
  });

  KG.registerLevels('incidents', [
    level({
      start: './setup.sh', id: 'inc-readonly-root', dir: '56-readonly-root', icon: '🧊', title: 'Read-only disk, nginx band', badge: 'Read-only Root', mission: roMission,
      story: 'Security audit ka ticket SEC-112: aaj raat tak har container mein <code>readOnlyRootFilesystem: true</code>. Developer ne ChaiPay ki website (<code>web</code>, nginx) ki file mein yeh line daal kar v2 bheja. 18 minute se rollout atka hai: naya Pod baar-baar gir raha hai. Purane v1 Pods site chala rahe hain, par unme hardening nahi hai. Ticket aaj band karna hai.',
      tools: '<code>readOnlyRootFilesystem: true</code> = container apni image ke folders mein kuch nahi likh sakta (attacker bhi nahi). <code>kubectl logs &lt;pod&gt;</code> batata hai app kahan likhna chahta tha. <b>emptyDir</b> = Pod ke saath bani ek khaali, likhne layak jagah (Pod gaya, jagah gayi). File mein <code>volumes:</code> (jagah banao) aur <code>volumeMounts:</code> (container mein kis folder par lagao) dono chahiye.',
      objectives: ['Logs se pakdo ki read-only hone par app kahan likhna chahta tha.', 'Hardening rakh kar sirf zaroori folders par emptyDir lagao.'],
      success: ['Main logs se bata sakta hoon ki app ko kaunsa folder likhna hai.', 'Main readOnlyRootFilesystem ke saath app chala sakta hoon, bina hardening hataye.'],
      first: [
        question('<code>readOnlyRootFilesystem: true</code> se kya hota hai?', ['Container image ke folders mein kuch nahi likh sakta', 'Container ka network band ho jaata hai', 'Container sirf root user se chalta hai, baaki users se nahi'], 0,
          ['Image ki saari files sirf padhne layak. Koi attacker andar ghus bhi jaaye, toh files nahi badal sakta.', 'Network par koi asar nahi. Yeh sirf files ki baat hai.', 'User se iska lena-dena nahi. Woh runAsNonRoot/runAsUser ka kaam hai.']),
        question('Logs: <code>mkdir() "/var/cache/nginx/client_temp" failed (30: Read-only file system)</code>. Matlab?', ['nginx ka config galat hai', 'nginx ko ek folder banana tha, par jagah read-only hai', 'Node ki disk poori bhar chuki hai, ab kuch nahi likha ja sakta'], 1,
          ['Config galat hota toh error mein nginx.conf ki line aati.', 'nginx shuru hote hi apne temp folders banata hai. Read-only par mkdir fail, toh nginx band.', 'Disk bharne ka error "No space left on device" hota hai.'])],
      transfer: [
        question('Kisi ne sirf <code>/tmp</code> par emptyDir lagaya. Kya hoga?', ['nginx chal jaayega', 'Wahi client_temp wala error aayega', 'Poora container ab likhne layak ho jaayega'], 1,
          ['nginx /tmp mein nahi likhta. Uske temp folders /var/cache/nginx mein hain.', 'Haan (kind par dekha): logs mein wahi line. Jagah wahi do jahan app likhta hai.', 'emptyDir sirf apne folder ko likhne layak banata hai, baaki sab read-only rehta hai.']),
        question('emptyDir <code>/var/cache</code> par lagaya (nginx folder ke upar wala). Kya hoga?', ['Chal jaayega, upar wala folder bhi likhne layak hai', 'Naya error: No such file or directory', 'API mana karegi'], 1,
          ['Likhne layak toh hai, par emptyDir khaali hai: andar ka nginx folder chhup gaya. nginx sirf aakhri folder (client_temp) banata hai, uske upar wala nahi.', 'Haan (kind par dekha): mkdir() ".../client_temp" failed (2: No such file or directory). Mount ne asli folder dhak diya.', 'API ko folder ki parwah nahi. Pod banega, phir nginx girega.'])],
      interview: [
        question('Teammate bola: "readOnlyRootFilesystem hata do, rollout chal jaayega." Kya kahoge?', ['Sahi hai, security baad mein dekh lenge', 'Chalega, par audit ki shart toot jaayegi', 'API mana kar degi: securityContext badal nahi sakte, Deployment immutable hai'], 1,
          ['Ticket aaj band karna hai. Hardening hatana ticket ko ulta kholna hai.', 'Rollout toh chalega, par SEC-112 fail. Sahi fix: hardening rakho, nginx ko sirf zaroori folders do.', 'Deployment ka template badal sakta hai. Rok-tok sirf kuch objects (jaise Job) mein hai.']),
        question('Fix ke baad galti se <code>kubectl rollout undo</code> chal gaya. Kya hoga?', ['Wapas v1 aa jaayega, bina hardening', 'Pichhla revision aayega: aapki aakhri galat koshish', 'Kuch nahi hoga: undo sirf CI wale revisions par chalta hai, haath se bane par nahi'], 1,
          ['Undo ek kadam peeche jaata hai, seedha v1 nahi. v1 tak jaane ke liye --to-revision chahiye.', 'Haan (kind par dekha): sirf-cache wali koshish wapas aayi, aur naya Pod phir CrashLoopBackOff. Har apply ek naya revision hai.', 'Har badlaav ek revision hai, kisi ne bhi kiya ho.']),
        question('Kaise pata karoge ki kis folder par emptyDir chahiye?', ['Har folder par emptyDir laga do', 'Logs padho: jis path par Read-only aaya, wahi do; ek-ek karke', 'Image ka poora root (/) ek emptyDir par mount kar do, phir kuch bhi read-only nahi rahega'], 1,
          ['Har folder par lagaoge toh image ki asli files (config, site) chhup jaayengi.', 'nginx pehle temp folder par gira, uske baad nginx.pid par. Ek theek karo, logs phir padho.', 'Root ko dhakna hardening ka ulta hai, aur image ki saari files bhi gayab.'])],
      cards: [['CrashLoopBackOff, logs mein "Read-only file system"?', 'readOnlyRootFilesystem. App jahan likhta hai (temp, cache, pid), sirf wahan emptyDir lagao.'],
        ['nginx ko kahan likhna hai?', '/var/cache/nginx (temp folders) aur /run (nginx.pid). Ek fix karo, logs mein agla dikhega.'],
        ['Hardening zinda hai, kaise jaanchun?', 'Pod mein exec karke image ke folder mein file banao. "Read-only file system" aana chahiye.']],
      practice: 'Naye Pod ke logs padho. Jo path read-only bola, us par emptyDir lagao. Logs phir padho: agla path? Sab theek hone par rollout status, phir exec se saboot.',
    }),
    level({
      start: './setup.sh', id: 'inc-pod-failure-policy', dir: '57-pod-failure-policy', icon: '🧾', title: 'Galat input, paanch baar', badge: 'Pod Failure Policy', mission: pfMission,
      story: 'Raat 1 baje refund Job <code>refund-batch</code> din bhar ke refunds bank ko bhejti hai. Kal input file ki row 41 galat thi. Job ne wahi file 5 baar padhi, har baar badhte intezaar ke saath. Prod mein har try 12 minute ka hai: alert ek ghante baad aaya, aur bank ka settlement ka waqt nikal gaya. 300 customers ka refund ek din late. Aaj raat se pehle Job ko sikhana hai: galat input par turant ruko.',
      tools: '<b>Exit code</b> = container band hote waqt ka number (0 = sab theek). <code>backoffLimit</code> = Job kitni baar dobara koshish kare. <code>podFailurePolicy</code> = Job ko batao kaunse exit code par kya karna hai: <b>FailJob</b> (turant ruko), <b>Ignore</b> (ginti mat karo), <b>Count</b> (normal ginti, retry). Purani Job ki spec zyada badal nahi sakti: delete karo, phir apply.',
      objectives: ['Pods ke exit code se pakdo ki retry se kabhi theek hone wali galti nahi thi.', 'podFailurePolicy se Job ko exit codes ka matlab sikhao, retry bhi bachao.'],
      success: ['Main bata sakta hoon kaunsi galti retry se theek hoti hai aur kaunsi nahi.', 'Main podFailurePolicy likh kar Job ko galat input par turant rok sakta hoon.'],
      first: [
        question('Job ke 5 Pods, sab Exit Code 42. File kehti hai: 42 = galat input. Retry se kya milega?', ['Kuch nahi: input wahi hai, nateeja wahi', 'Shayad agli baar chal jaaye', 'Agli koshish naye node par jaayegi, toh nateeja alag aayega'], 0,
          ['Haan. Retry tab kaam aata hai jab galti thodi der ki ho (jaise timeout). Galat data har baar galat hi rahega.', 'Input file nahi badli. Script har baar row 41 par hi girega.', 'Node badalne se file ka data nahi badalta.']),
        question('<code>backoffLimit: 4</code> ka matlab?', ['Job 4 minute tak chalegi', '1 koshish + 4 retry, phir Failed', 'Ek saath 4 Pods chalenge, jo pehle khatam ho woh jeetega'], 1,
          ['Waqt ki had activeDeadlineSeconds hai, backoffLimit nahi.', 'Haan (kind par dekha): 5 Pods bane, phir BackoffLimitExceeded.', 'Ek saath chalne wale Pods parallelism se tay hote hain.'])],
      transfer: [
        question('Kisi ne bola: "backoffLimit 0 kar do, ek baar mein ruk jaayegi." Kya galat hai?', ['Kuch galat nahi', 'Bank timeout (exit 1) par bhi retry band ho jaayega', 'API mana karegi: backoffLimit 0 allowed nahi, kam se kam 1 chahiye'], 1,
          ['Galat input par toh ruk jaayegi, par timeout aksar retry se theek hota hai. Ab woh bhi seedha Failed.', 'Haan. backoffLimit har galti ke liye ek jaisa hai. Fark sirf podFailurePolicy kar sakti hai.', 'API 0 maan leti hai (kind par chala: 1 Pod, phir Failed).']),
        question('Rule <code>action: Ignore</code> exit 42 par laga diya. Kya hoga?', ['Job turant ruk jaayegi', 'Job kabhi Failed nahi hogi, retry karti rahegi', 'Job ek baar aur koshish karegi, phir ruk jaayegi'], 1,
          ['Turant rukne ka action FailJob hai.', 'Haan (kind par dekha): Pods bante rahe, Failed ginti 0. Ignore = "yeh galti gino hi mat". Yeh node drain jaise mamle ke liye hai.', 'Ignore ginti hi nahi karta, toh backoffLimit kabhi poora nahi hota.'])],
      interview: [
        question('Purani (Failed) Job par policy jod kar <code>kubectl apply</code> kiya. Kya hoga?', ['configured, aur Job phir chalegi', 'Error: spec.podFailurePolicy field is immutable', 'Kuch nahi badlega, apply chupchaap file ko ignore karega'], 1,
          ['Job ki zyada spec bante hi pakki ho jaati hai.', 'Haan (kind par dekha). Purani Job delete karo, phir apply. Ya kubectl replace --force.', 'apply chup nahi rehta. API saaf error deti hai.']),
        question('Policy mein exit 42 par FailJob hai. Exit 1 (bank timeout) aaya. Kya hoga?', ['Job turant ruk jaayegi', 'Normal ginti: retry hoga, backoffLimit tak', 'Exit 1 ka koi rule nahi, toh Pod chhod diya jaayega aur ginti nahi hogi'], 1,
          ['FailJob sirf us code par hai jo rule mein likha hai (42).', 'Haan. Koi rule match na ho toh Job pehle jaisa ginti karti hai. Kind par dekha: pehla try exit 1, doosra exit 0, Job Complete.', 'Rule na mile toh default Count hai: normal ginti aur retry.']),
        question('Policy mein ek aur rule kyun: <code>Ignore</code> on <code>DisruptionTarget</code>?', ['Taaki galat input par Job na ruke', 'Node drain ya eviction par Pod gaya toh ginti na ho', 'Taaki container ke saare non-zero exit codes ignore ho jaayein, sirf 0 wala Pod gina jaaye'], 1,
          ['Galat input wala rule FailJob hai. Ignore wala doosri baat ke liye hai.', 'Haan (kind par dekha): Pod evict kiya, naya Pod bana, Failed ginti 0. Hamari galti nahi thi, toh retry ka mauka kyun kam ho?', 'Yeh rule exit code nahi, Pod ki condition dekhta hai.'])],
      cards: [['Job baar-baar fail, har baar wahi exit code?', 'Galti retry se theek hone wali hai ya nahi? Nahi toh podFailurePolicy: FailJob us code par.'],
        ['Kaunsa rule kya karta hai?', 'FailJob = turant ruko. Ignore = ginti mat karo. Count = normal ginti. Koi rule na mile = Count.'],
        ['Purani Job par policy?', 'Nahi lagti (field is immutable). Delete karo, phir apply. restartPolicy Never zaroori.']],
      practice: 'Ek fail Pod describe karo: Exit Code? File ka contract padho. Policy likho: 42 par FailJob, drain par Ignore. Purani Job delete, phir apply. Ek hi Pod banna chahiye.',
    }),
    level({
      start: './setup.sh', id: 'inc-hpa-replicas', dir: '58-hpa-replicas', icon: '📉', title: 'Deploy aaya, Pods gire', badge: 'HPA vs replicas', mission: hpMission,
      story: '20 minute pehle pay-api v2 release hua. Release ke saath 10 second tak checkout par 503. Abhi sab theek dikhta hai: 6/6 Pods. pay-api par HPA laga hai (min 6, max 10), toh Pods kam kaise hue? Aaj raat 9 baje (peak) se pehle v3 bhi jaana hai. Peak par yahi hua toh 9 se 2 Pods: poora checkout band.',
      tools: '<b>HPA</b> (HorizontalPodAutoscaler) = load dekh kar Deployment ke Pods badhata-ghatata hai. <code>kubectl diff -f file</code> = apply se pehle dikhata hai cluster mein kya badlega. <b>last-applied</b> = pichhli <code>kubectl apply</code> ki file ki copy, jo kubectl Deployment par chhupa kar rakhta hai. Agli apply isi se tay karti hai ki kaunsi field tumne hatayi.',
      objectives: ['Events aur diff se pakdo ki deploy hi Pods gira raha hai.', 'File se replicas aise hatao ki ek baar bhi Pods 6 se neeche na girein.'],
      success: ['Main bata sakta hoon ki HPA ke saath file mein replicas kyun nahi hona chahiye.', 'Main kubectl diff aur last-applied se safe deploy kar sakta hoon.'],
      first: [
        question('HPA ka event: <code>New size: 6; reason: Current number of replicas below Spec.MinReplicas</code>. Matlab?', ['Load badha, isliye HPA ne Pods badhaye', 'Kisi ne Pods 6 se kam kiye, HPA ne wapas min par laaye', 'HPA ka min 6 se badal kar kisi aur number par set ho gaya'], 1,
          ['Load wala reason alag hota hai (cpu utilization above target).', 'Haan. HPA ne sirf apni had (min 6) wapas lagayi. Kam kisne kiye? Deployment ke events dekho.', 'Min wahi 6 hai. Event bata raha hai ki Pods us se neeche gaye the.']),
        question('File mein <code>replicas: 2</code>, HPA min 6. Har <code>kubectl apply</code> par kya hota hai?', ['Kuch nahi, HPA ki chalti hai', 'Pods 2 ho jaate hain, phir kuch second baad HPA 6 karta hai', 'API mana kar deti hai: HPA wale Deployment ka replicas koi aur nahi badal sakta'], 1,
          ['Dono ek hi field (spec.replicas) likhte hain. Jo baad mein likhe, uski chalti hai.', 'Haan (kind par dekha): 6 se 2, phir ~10 second baad HPA wapas 6.', 'API rokti nahi. Dono likh sakte hain.'])],
      transfer: [
        question('File se <code>replicas</code> line hata kar seedha apply kiya. Kya hoga?', ['6 hi rahenge', 'Kuch second ke liye 1 Pod', 'API error deti hai: replicas field zaroori hai, ise hata nahi sakte'], 1,
          ['Pichhli apply ki yaad (last-applied) mein replicas tha. kubectl samajhta hai tumne field hataya.', 'Haan (kind par dekha): field hata, API ne default 1 lagaya, ~12 second baad HPA ne 6 kiye.', 'replicas zaroori nahi. Na ho toh default 1 lagta hai.']),
        question('<code>kubectl apply set-last-applied -f pay-api.yaml</code> kya karta hai?', ['Pods turant badal deta hai', 'Sirf kubectl ki yaad (last-applied) badalta hai, live Pods nahi', 'HPA ko bata deta hai ki ab se Pods ki ginti file ke hisaab se rakhe'], 1,
          ['Live object ka spec nahi badalta. kind par: Pods 6 hi rahe.', 'Haan. Ab yaad mein replicas nahi, toh agli apply us field ko chhuegi hi nahi.', 'HPA ko is annotation se koi lena-dena nahi.'])],
      interview: [
        question('Teammate bola: "File mein <code>replicas: 6</code> likh do, min ke barabar." Kya kahoge?', ['Sahi hai, ab kabhi nahi girenge', 'Abhi theek, par peak par HPA 9 karega aur deploy 6 kar dega', 'Galat: API mana karegi, kyunki file ka replicas HPA ke min ke barabar nahi ho sakta'], 1,
          ['Peak par HPA ne 9 kiye hon, toh deploy unhe 6 par laayega.', 'Haan. Ginti ka ek hi maalik ho: HPA. File mein replicas hi na ho.', 'API ko HPA ke min ki parwah nahi.']),
        question('Apply se pehle <code>kubectl diff -f pay-api.yaml</code> kyun?', ['Sirf YAML ki galti pakadne ke liye', 'Dekhne ke liye ki cluster mein sach mein kya badlega, jaise replicas 6 se 2', 'Taaki apply tez chale, kyunki diff pehle se cluster ki copy le leta hai'], 1,
          ['YAML galti toh apply bhi pakad leta. diff asli badlaav dikhata hai.', 'Haan. Is incident mein diff ne pehle hi dikha diya tha: -  replicas: 6 / +  replicas: 2.', 'diff apply ko tez nahi karta. Woh sirf dikhata hai.']),
        question('GitOps (Argo CD) mein yahi dikkat ho toh?', ['Kuch nahi hoga, Argo sirf naye objects banata hai, purane nahi chhoota', 'Argo bhi replicas laga dega: file se hatao, ya ignoreDifferences', 'Argo HPA ko hi hata dega, kyunki HPA ka object Git ki file mein nahi hai'], 1,
          ['Argo bhi file ko sach maanta hai, toh wahi ladai.', 'Haan. Sabse saaf: file mein replicas hi nahi. Argo mein ignoreDifferences bhi ek raasta hai.', 'HPA bhi Git mein ho sakta hai. Ladai sirf replicas field ki hai.'])],
      cards: [['HPA hai, phir bhi deploy par Pods girte hain?', 'Deploy ki file mein replicas likha hai. Har apply HPA ki ginti ulat deta hai.'],
        ['File se replicas kaise hatayein?', 'Pehle kubectl apply set-last-applied -f file (bina replicas). Phir diff, phir apply. Seedha hatane par ek baar 1 Pod.'],
        ['Deploy se pehle kya?', 'kubectl diff -f file. replicas ki line dikhe toh ruko.']],
      practice: 'describe hpa ke events padho. diff chalao: replicas kahan ja raha hai? File se line hatao, diff phir chalao. set-last-applied, diff khaali, phir v3 aur apply.',
    }),
    level({
      start: './setup.sh', id: 'inc-keepalive-skew', dir: '59-keepalive-skew', icon: '🧷', title: 'Pods badhaye, load nahi bata', badge: 'Keep-alive skew', mission: kaMission,
      story: 'Raat 7 baje Diwali sale shuru hui. 6:50 par on-call ne pay-api 2 se 6 Pods kiye. Par 7:10 par bhi checkout slow hai. Dashboard ajeeb hai: 2 purane Pods par saara kaam, 4 naye Pods khaali baithe hain. Sab Ready hain, Service mein bhi hain. Agla step: 6 se 10? Ruko, pehle samjho.',
      tools: '<b>Keep-alive</b> = ek TCP connection khol kar usi par baar-baar requests bhejna (har request par naya connection nahi). Service (kube-proxy) Pod sirf <b>naya connection</b> bante waqt chunta hai. <code>kubectl logs</code> se har Pod ka hisaab dekho. <code>kubectl exec client -- curl</code> = ek naya connection.',
      objectives: ['Logs aur curl se pakdo ki dikkat Service mein nahi, purane connections mein hai.', 'Server par connection ki had lagao, aur scale-up se saboot do.'],
      success: ['Main bata sakta hoon ki keep-alive ke saath scale-up kyun kaam nahi karta.', 'Main connection ki had laga kar naye Pods tak traffic pahuncha sakta hoon.'],
      first: [
        question('Naya Pod Ready hai, Service ke Endpoints mein hai, par logs mein <code>0 requests, 0 khule connections</code>. Sabse pehle kya shak?', ['Pod ka readiness probe galat hai, isliye usko traffic nahi', 'Clients ke connections purane Pods se chipke hain', 'Service ka selector galat hai'], 1,
          ['Probe galat hota toh Pod Ready nahi hota, aur Endpoints mein bhi nahi.', 'Haan. Service Pod sirf naye connection par chunti hai. Purane connections purane Pods par hi rehte hain.', 'Selector galat hota toh naya Pod Endpoints mein hi nahi hota.']),
        question('Client se 3 baar <code>curl pay-api</code>: teen alag Pods (naye bhi). Isse kya pata chala?', ['Service theek hai: naye connections baant-ti hai', 'Service toot gayi hai, kabhi bhi kahin bhejti hai', 'curl ke connections bhi purane Pods se chipak jaayenge'], 0,
          ['Haan (kind par dekha). Har curl naya connection hai. Dikkat sirf un connections ki hai jo kabhi band nahi hote.', 'Random baantna toh kube-proxy ka kaam hi hai.', 'curl har baar naya connection banata hai, aur kaam ke baad band karta hai.'])],
      transfer: [
        question('<code>kubectl rollout restart deploy/pay-api</code> se kya hoga?', ['Hamesha ke liye theek', 'Ek baar connections baat jaayenge, par agla scale-up phir khaali Pods dega', 'Kuch nahi, connections restart ke baad bhi purane Pods par chipke rahenge'], 1,
          ['Restart ke baad connections phir kabhi band nahi hote.', 'Haan (kind par dekha): restart ke baad 4 Pods par 2,2,1,1. Phir 8 kiye: 2 naye Pods ko 0.', 'Purane Pods band hote hain, toh unke connections tootenge.']),
        question('<code>MAX_REQUESTS_PER_CONN=1</code> rakh diya. Kya dikkat?', ['Koi dikkat nahi', 'Har request par naya TCP connection: latency aur CPU badhega', 'Server pehli request ke baad crash ho jaayega, kyunki use connection band karne ki aadat nahi'], 1,
          ['Load bantega, par keep-alive ka fayda hi khatam.', 'Haan. 50-100 jaisi had: connection badalta bhi rahe, aur handshake ka kharch bhi kam.', 'Server crash nahi hota. Bas har jawab ke saath Connection: close bhejta hai.'])],
      interview: [
        question('gRPC (HTTP/2) mein bhi yahi dikkat hoti hai?', ['Nahi, gRPC har call ke liye naya connection kholta hai', 'Haan: ek connection par saari calls; max-connection-age lagao', 'Sirf tab, jab Service type ClusterIP ki jagah NodePort ho'], 1,
          ['gRPC toh aur zyada: ek hi connection par hazaaron calls ek saath.', 'Haan. gRPC server par MaxConnectionAge, ya client-side balancing, ya service mesh (L7).', 'Service ke type se fark nahi. kube-proxy har type mein connection ke level par hi kaam karta hai.']),
        question('Doosri team bole: "checkout ko restart kar dete hain har scale ke baad." Kya kahoge?', ['Theek hai', 'Kaam toh karega, par har scale par yaad rakhna padega; had server par lagao', 'Galat: checkout restart karne se pay-api ke Pods bhi restart ho jaayenge'], 1,
          ['HPA raat 3 baje scale kare toh kaun restart karega?', 'Haan. Fix aisa ho jo apne aap chale: connection ki had pay-api par.', 'Dono alag Deployments hain. Ek ka restart doosre ko nahi chhoota.']),
        question('Sabse pakka saboot kya hai ki keep-alive connections hi wajah hain?', ['CPU dashboard: purane Pods ka CPU sabse zyada', 'Pods ki requests ginti: naye 0, purane bhare; curl naye tak jaata hai', 'kubectl describe svc pay-api ke Endpoints mein naye Pods nahi dikhenge'], 1,
          ['CPU se dikhta hai ki load atka hai. Par kyun atka (connections), yeh CPU nahi batata.', 'Haan. Ginti se pata chalta hai ki load kahan hai. curl se pata chalta hai ki Service theek hai.', 'Endpoints mein naye Pods dikhte hain. Isi liye yeh dikkat chupi rehti hai.'])],
      cards: [['Pods badhaye, naye Pods khaali?', 'Keep-alive connections purane Pods se chipke hain. Service sirf naye connection ko baant-ti hai.'],
        ['Fix kya?', 'Server par connection ki had: requests ya umar (MAX_REQUESTS_PER_CONN, max-connection-age). Ya L7 load balancer.'],
        ['Restart kyun nahi?', 'Ek baar baat-ta hai. Agla scale-up phir khaali Pods.']],
      practice: 'Naye aur purane Pod ke logs milao. Client se 2-3 baar curl. File ke upar server ki settings padho. Had lagao, apply, phir 8 Pods aur checkout ke logs.',
    }),
  ]);
})();
