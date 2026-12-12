/* 🚨 Prod Incidents — levels 41–44, real labs 60–63.
   Kind v1.37. Original transcripts: jobs/incidents/out/cap-b11 (out-fs*, out-ix*, out-rs*, out-etp*). */
(function () {
  const { level, question, edit, rule, record, seen, after, changed, words, bad, notFound, podSpec, podSuffix, rsHash, remote,
    describeDeploy, describePod, controllerMission, mission, resourceView, eventView, rolloutView, tabwrite, tailOf,
    podEvents, getEvents, eventsRule, describeTable, patchRule, execId, storedManifest, http, format, qty } = KG.incidentKit;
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

  // ───────────────────────── 41. inc-secret-fsgroup ─────────────────────────
  const fsFile = 'signer.yaml';
  const fsSource = `# signer: har payment par bank ke liye signature banata hai.
# TLS key Secret signer-tls se /etc/tls mein aati hai.
# 2025: "key sirf owner padhe" — defaultMode 0400 (owner = root).
# Kal raat (SEC-212 audit): signer ab root nahi chalega — runAsNonRoot, runAsUser 10001, runAsGroup 10001.
apiVersion: apps/v1
kind: Deployment
metadata:
  name: signer
  namespace: payments
spec:
  replicas: 2
  selector:
    matchLabels:
      app: signer
  template:
    metadata:
      labels:
        app: signer
    spec:
      securityContext:
        runAsNonRoot: true
        runAsUser: 10001
        runAsGroup: 10001
      containers:
      - name: signer
        image: python:3.12-alpine
        command: ["python", "-u", "/app/signer.py"]
        volumeMounts:
        - name: tls
          mountPath: /etc/tls
          readOnly: true
        - name: code
          mountPath: /app
      volumes:
      - name: tls
        secret:
          secretName: signer-tls
          defaultMode: 0400
      - name: code
        configMap:
          name: signer-code
`;
  /* kind cap-b11 out-fs / out-fs2 / out-fs3: Secret files root:root (uid 0, gid 0), defaultMode 0400 → uid 10001 PermissionError.
     fsGroup 10001 → files 0:10001 -r--r----- (mode | 0440), chal gaya. 0444 → chal gaya par sab padh sakte. 0440 + runAsGroup 10001 → denied.
     supplementalGroups [10001] → denied. Decimal 400 = 0620 → denied. runAsUser 0 + runAsNonRoot → CreateContainerConfigError. */
  const FS_RS = { old: 'signer-56b849c8fb', audit: 'signer-6c96fd94fc' };
  const FS_SFX = { [FS_RS.audit]: ['74rrk', 'tcck9'] };
  const FS_KNOWN = [['signer-78ff66b774', ['2p2nm', 'cxpfd']], ['signer-65bfd6cc97', ['cx4qw', 'qwnnm']], ['signer-5586b6bc89', ['8mw4c']]];
  // defaultMode: YAML 1.1 mein 0400 = octal (kubectl aise hi padhta hai); 400 = decimal (= 0620). Quotes = string = galat type.
  const fsNum = v => typeof v === 'number' ? v : typeof v === 'string' && /^0[0-7]+$/.test(v) ? parseInt(v, 8) : v;
  const fsOct = n => '0' + n.toString(8).padStart(3, '0');
  const fsTls = spec => (spec.volumes || []).find(v => v?.secret?.secretName === 'signer-tls');
  function fsAccess(spec) {
    const sc = spec.securityContext || {}, csc = spec.containers?.[0]?.securityContext || {};
    const uid = csc.runAsUser ?? sc.runAsUser ?? 0, gid = csc.runAsGroup ?? sc.runAsGroup ?? 0, nonRoot = csc.runAsNonRoot ?? sc.runAsNonRoot;
    const vol = fsTls(spec)?.secret || {}, item = (vol.items || []).find(i => i.key === 'tls.key');
    const base = fsNum(item?.mode ?? vol.defaultMode ?? 0o644), fsg = sc.fsGroup;
    const mode = fsg != null ? base | 0o440 : base, fileGid = fsg ?? 0;
    const groups = [...new Set([...(fsg != null ? [fsg] : []), ...(sc.supplementalGroups || []), gid])];
    const canRead = uid === 0 || (groups.includes(fileGid) && (mode & 0o040)) || (mode & 0o004);
    const state = nonRoot && uid === 0 ? 'nonroot' : canRead ? 'ok' : 'perm';
    return { uid, gid, nonRoot, groups, mode, fileGid, state, items: !!vol.items };
  }
  const fsAudit = a => a.nonRoot === true && a.uid === 10001 && a.gid === 10001;
  const fsGood = a => a.state === 'ok' && fsAudit(a) && !(a.mode & 0o004) && !(a.mode & 0o031) && a.fileGid !== 0;
  const fsPerm = m => (m & 0o400 ? 'r' : '-') + (m & 0o200 ? 'w' : '-') + (m & 0o100 ? 'x' : '-') + (m & 0o040 ? 'r' : '-') + (m & 0o020 ? 'w' : '-') + (m & 0o010 ? 'x' : '-') + (m & 0o004 ? 'r' : '-') + (m & 0o002 ? 'w' : '-') + (m & 0o001 ? 'x' : '-');
  const FS_IPS = ['10.244.2.253', '10.244.1.240', '10.244.1.244', '10.244.2.4', '10.244.1.9', '10.244.2.8'];
  const fsPod = (rs, i, state, age) => {
    const sfx = (FS_SFX[rs] || FS_KNOWN.find(k => k[0] === rs)?.[1] || [])[i] || podSuffix(rs + '/' + i), ip = FS_IPS[(rs.length + i * 3) % FS_IPS.length];
    return { name: rs + '-' + sfx, labels: { app: 'signer' }, rs, state, age, ip, node: ip.startsWith('10.244.1.') ? 'gurukul-worker' : 'gurukul-worker2',
      ready: state === 'ok' ? '1/1' : '0/1', status: state === 'ok' ? 'Running' : state === 'nonroot' ? 'CreateContainerConfigError' : 'CrashLoopBackOff',
      restarts: state === 'perm' ? (age === '4m' ? '5 (52s ago)' : '1 (9s ago)') : 0 };
  };
  const fsSpecKey = spec => canon(spec);
  function fsSync(c, verb) {
    if (verb === 'initial' || c.deleted) return;
    if (verb === 'restart') c.restarts++;
    const spec = podSpec(c.manifest), key = fsSpecKey(spec) + '|' + c.restarts, want = c.manifest.spec.replicas ?? 1;
    let set = c.sets.find(x => x.key === key);
    if (!set) {
      const a = fsAccess(spec), sc = spec.securityContext || {};
      const name = c.restarts ? 'signer-' + rsHash(key).slice(0, 10)
        : fsGood(a) && sc.fsGroup === 10001 && !a.items && fsNum(fsTls(spec).secret.defaultMode) === 0o400 && Object.keys(sc).length === 4 ? 'signer-78ff66b774'
        : a.state === 'ok' && fsNum(fsTls(spec)?.secret?.defaultMode) === 0o444 && Object.keys(sc).length === 3 && fsAudit(a) ? 'signer-65bfd6cc97'
        : a.state === 'nonroot' && a.gid === 10001 && Object.keys(sc).length === 3 ? 'signer-5586b6bc89' : 'signer-' + rsHash(key).slice(0, 10);
      set = { name, key, spec: KG.cloneCluster(spec), revision: ++c.rev }; c.sets.push(set);
    } else if (set.name !== c.live) set.revision = ++c.rev;
    const a = fsAccess(set.spec);
    if (set.name !== c.live) {
      if (a.state === 'nonroot') {
        // kind out-fs3: naya Pod kabhi start nahi hota → kabhi "available" nahi → purane Pods wahin, rollout atka.
        c.pods = [...c.pods.filter(p => p.rs !== set.name), fsPod(set.name, 0, 'nonroot', '12s')];
        c.pending = set.name;
      } else {
        // probe nahi hai: crash wala Pod bhi ek pal ke liye "available" → purane hat jaate hain (kind out-fs3: 0/2 available).
        c.pods = Array.from({ length: want }, (_, i) => fsPod(set.name, i, a.state, a.state === 'ok' ? '20s' : '48s'));
        c.live = set.name; c.pending = null;
      }
    } else {
      c.pending = null;
      const cur = c.pods.filter(p => p.rs === set.name);
      c.pods = want > cur.length ? [...cur, ...Array.from({ length: want - cur.length }, (_, i) => fsPod(set.name, cur.length + i, a.state, '10s'))] : cur.slice(0, want);
    }
    c.pods.sort((x, y) => x.name < y.name ? -1 : 1);
  }
  const fsLiveSpec = c => c.sets.find(x => x.name === c.live).spec;
  const fsOK = c => !c.deleted && !c.pending && fsGood(fsAccess(fsLiveSpec(c))) && c.pods.length >= 2 && c.pods.every(p => p.rs === c.live && p.state === 'ok');
  const fsTip = c => {
    const a = fsAccess(fsLiveSpec(c));
    if (c.pending) return '\nTip: naya Pod CreateContainerConfigError mein hai. describe pod ke Events padho.';
    if (a.state === 'perm') return '';
    if (!fsAudit(a)) return '\nTip: signer chal gaya, par audit ki shart toot gayi (runAsNonRoot true, runAsUser 10001, runAsGroup 10001). Audit wapas fail hoga.';
    if (a.mode & 0o004) return `\nTip: chal gaya, par key ab ${fsPerm(a.mode)} hai: container ka har user use padh sakta hai. Private key ke liye yeh audit mein phir pakda jaayega.`;
    if (a.fileGid === 0) return '\nTip: chal gaya, par sirf isliye ki process root group (gid 0) mein hai. Key ka group root hi hai.';
    if (a.mode & 0o031) return `\nTip: chal gaya, par key ab ${fsPerm(a.mode)} hai: group ko likhne ya chalane ki chhoot bhi mil gayi. defaultMode octal mein likho, aage 0 ke saath (0440). Bina 0 ke 440 = decimal = 0670.`;
    return '';
  };
  const FS_TRACE = ['signer: /etc/tls/tls.key padh raha hoon', 'Traceback (most recent call last):', '  File "/app/signer.py", line 3, in <module>',
    "    key = open('/etc/tls/tls.key').read()", '          ^^^^^^^^^^^^^^^^^^^^^^^^', "PermissionError: [Errno 13] Permission denied: '/etc/tls/tls.key'"].join('\n');
  const FS_OKLOG = 'signer: /etc/tls/tls.key padh raha hoon\nsigner ready: key 114 bytes, port 8443';
  const fsLog = p => p.state === 'ok' ? FS_OKLOG : FS_TRACE;
  const fsSeen = (s, out) => {
    if (/PermissionError: \[Errno 13\] Permission denied: '\/etc\/tls\/tls\.key'/.test(out)) record(s, 'perm', out);
  };
  const fsEvents = (c, p) => {
    const spec = c.sets.find(x => x.name === p.rs).spec, at = p.age;
    if (p.state === 'ok') return podEvents(p.name, p.node, spec, { age: at, started: at });
    if (p.state === 'nonroot') return [['Normal', 'Scheduled', at, 'default-scheduler', `Successfully assigned payments/${p.name} to ${p.node}`],
      ['Normal', 'Pulled', '11s (x2 over 11s)', 'kubelet', 'spec.containers{signer}: Container image "python:3.12-alpine" already present on machine and can be accessed by the pod'],
      ['Warning', 'Failed', '11s (x2 over 11s)', 'kubelet', `spec.containers{signer}: Error: container's runAsUser breaks non-root policy (pod: "${p.name}_payments(${fsUid(p.name)})", container: signer)`]];
    const x = at === '4m' ? '(x6 over 4m)' : '(x2 over 48s)', t = at === '4m' ? '54s' : '9s';
    return [['Normal', 'Scheduled', at, 'default-scheduler', `Successfully assigned payments/${p.name} to ${p.node}`],
      ...['Pulled', 'Created', 'Started'].map((r, i) => ['Normal', r, `${t} ${x}`, 'kubelet', 'spec.containers{signer}: ' + ['Container image "python:3.12-alpine" already present on machine and can be accessed by the pod', 'Container created', 'Container started'][i]]),
      ['Warning', 'BackOff', at === '4m' ? '12s (x19 over 4m)' : '7s (x3 over 47s)', 'kubelet', `spec.containers{signer}: Back-off restarting failed container signer in pod ${p.name}_payments(${fsUid(p.name)})`]];
  };
  const fsUid = name => { const h = execId('fs/' + name); return [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20, 32)].join('-'); };
  // ls -l(n) /etc/tls/..data — Secret files ka owner hamesha root (0); group = fsGroup ya 0.
  function fsLs(c, p, flags, path) {
    const a = fsAccess(c.sets.find(x => x.name === p.rs).spec), n = /n/.test(flags), grp = n || a.fileGid ? String(a.fileGid) : 'root', own = n ? '0' : 'root';
    if (/\.\.data/.test(path)) {
      const row = (sz, f) => `${fsPerm(a.mode).replace(/^/, '-')}    1 ${own.padEnd(8)} ${grp.padEnd(8)} ${String(sz).padStart(9)} Dec  9 16:19 ${f}`;
      return ['total 8', row(8, 'tls.crt'), row(114, 'tls.key')].join('\n');
    }
    const ln = f => `lrwxrwxrwx    1 ${own.padEnd(8)} ${grp.padEnd(8)}        14 Dec  9 16:19 ${f} -> ..data/${f}`;
    return ['total 0', ln('tls.crt'), ln('tls.key')].join('\n');
  }
  const fsMission = controllerMission({
    file: fsFile, source: fsSource, nodeAge: '42d', fileDesc: 'signer Deployment (audit ka change upar likha hai)',
    strict: true, names: c => [...c.pods.map(p => p.name), ...c.sets.map(x => x.name), 'signer', 'signer-tls', 'signer-code'],
    strictTypes: 'pods?|po|deploy|deployments?|rs|replicasets?|secrets?|all',
    cluster: (() => {
      const c = { restarts: 0, rev: 2, live: FS_RS.audit, pending: null, sets: [] };
      const spec = KG.yaml.parse(fsSource).spec.template.spec; fsTls(spec).secret.defaultMode = 256;
      const old = KG.cloneCluster(spec); delete old.securityContext;
      c.sets = [{ name: FS_RS.old, key: fsSpecKey(old) + '|0', spec: old, revision: 1 }, { name: FS_RS.audit, key: fsSpecKey(spec) + '|0', spec, revision: 2 }];
      c.pods = [0, 1].map(i => fsPod(FS_RS.audit, i, 'perm', '4m'));
      return c;
    })(),
    sync: fsSync,
    status: c => { const ok = c.pods.filter(p => p.state === 'ok' && p.rs === c.live).length; return { readyReplicas: ok, availableReplicas: ok, updatedReplicas: c.pods.filter(p => p.rs === (c.pending || c.live)).length }; },
    age: () => '210d',
    specFor: (c, p) => c.sets.find(x => x.name === p.rs).spec,
    podOptions: (c, p) => ({ owner: 'ReplicaSet/' + p.rs, phase: p.state === 'nonroot' ? 'Pending' : 'Running', events: fsEvents(c, p),
      ...(p.state === 'nonroot' ? { waiting: 'CreateContainerConfigError' } : {}),
      ...(p.state === 'perm' ? { state: ['    State:\tWaiting', '      Reason:\tCrashLoopBackOff', '    Last State:\tTerminated', '      Reason:\tError', '      Exit Code:\t1',
        '      Started:\tWed, 09 Dec 2026 16:18:44 +0000', '      Finished:\tWed, 09 Dec 2026 16:18:44 +0000'] } : {}) }),
    podEvidence: fsSeen,
    precheck: (s, doc) => {
      const text = s.edited?.[fsFile] ?? '', vol = fsTls(doc.spec?.template?.spec || {});
      if (/defaultMode:\s*["'][^"']*["']/.test(text) || (vol && typeof fsNum(vol.secret.defaultMode) === 'string')) return '\u0001unrecognized type: int32';
      const sc = doc.spec?.template?.spec?.securityContext;
      if (sc?.fsGroup != null && Number.isInteger(sc.fsGroup) && (sc.fsGroup < 0 || sc.fsGroup > 2147483647))
        return `The Deployment "signer" is invalid: spec.template.spec.securityContext.fsGroup: Invalid value: ${sc.fsGroup}: must be between 0 and 2147483647, inclusive`;
      if (vol) {
        const m = fsNum(vol.secret.defaultMode);
        if (m != null && (m < 0 || m > 0o777)) return `The Deployment "signer" is invalid: \n* spec.template.spec.volumes[0].secret.defaultMode: Invalid value: ${m}: must be a number between 0 and 0777 (octal), both inclusive\n* spec.template.spec.containers[0].volumeMounts[0].name: Not found: "tls"`;
        if (m != null) vol.secret.defaultMode = m;
        if (vol.secret.items && !vol.secret.items.some(i => i.key === 'tls.key')) return '(simulator) items mein tls.key nahi hai: signer ko key hi nahi milegi. Is mission mein items mat hatao, defaultMode ya fsGroup se kaam karo.';
        for (const i of vol.secret.items || []) if (i.mode != null) i.mode = fsNum(i.mode);
      }
      if (!vol) return '(simulator) signer-tls wala volume hata diya: signer ko key hi nahi milegi.';
      return '';
    },
    reads: [
      rule('logs (?:(?:pod/)?(signer-[a-z0-9]{9,10}-[a-z0-9]{5})|deploy(?:ment)?/signer)((?: --previous| -p| --tail[ =]\\d+)*)', (s, m) => {
        const c = s.cluster, p = m[1] ? c.pods.find(x => x.name === m[1]) : c.pods.find(x => x.rs === c.live) || c.pods[0];
        if (!p) return notFound('pods', m[1]);
        if (p.state === 'nonroot') return bad(`Error from server (BadRequest): container "signer" in pod "${p.name}" is waiting to start: CreateContainerConfigError`);
        if (/--previous|-p\b/.test(m[2] || '') && p.state === 'ok') return bad(`Error from server (BadRequest): previous terminated container "signer" in pod "${p.name}" not found`);
        const out = (!m[1] && c.pods.length > 1 ? `Found ${c.pods.length} pods, using pod/${p.name}\n` : '') + tailOf(fsLog(p), m);
        fsSeen(s, out); return out;
      }),
      remote('(?:(?:pod/)?(signer-[a-z0-9]{9,10}-[a-z0-9]{5})|deploy(?:ment)?/signer)', '(id|whoami|ls(?: -[lnahA]+)? /etc/tls(?:/\\.\\.data)?(?:/tls\\.(?:key|crt))?/?|stat .*|cat /etc/tls(?:/\\.\\.data)?/tls\\.key(?: \\| head -1)?)', (s, m) => {
        const c = s.cluster, name = m[0].match(/signer-[a-z0-9]{9,10}-[a-z0-9]{5}/)?.[0], p = name ? c.pods.find(x => x.name === name) : c.pods.find(x => x.rs === c.live && x.state === 'ok') || c.pods[0];
        if (!p) return notFound('pods', name);
        if (p.state !== 'ok') return bad('error: unable to upgrade connection: container not found ("signer")');
        const a = fsAccess(c.sets.find(x => x.name === p.rs).spec), cmd = m[2] || '';
        if (/^id/.test(cmd)) return `uid=${a.uid}${a.uid === 0 ? '(root)' : ''} gid=${a.gid}${a.gid === 0 ? '(root)' : ''} groups=${a.groups.map(g => g + (g === 0 ? '(root)' : '')).join(',')}`;
        if (/^whoami/.test(cmd)) return a.uid === 0 ? 'root' : bad(`whoami: unknown uid ${a.uid}\ncommand terminated with exit code 1`);
        if (/^cat/.test(cmd)) return '-----BEGIN PRIVATE KEY-----' + (/head/.test(cmd) ? '' : '\nMC4CAQAwBQYDK2VwBCIEIDEMOKEYDEMOKEYDEMOKEYDEMOKEYDEMOKEYDEMO\n-----END PRIVATE KEY-----');
        if (/^stat/.test(cmd)) return '(simulator) stat ka output yahan scripted nahi. Wahi jaankari (owner, group, mode): kubectl exec deploy/signer -- ls -ln /etc/tls/..data/';
        const f = cmd.match(/ls(?: -([lnahA]+))? (\S+)/), one = f[2].match(/tls\.(?:key|crt)$/)?.[0];
        if (!/l/.test(f[1] || '')) return one || 'tls.crt\ntls.key';
        let out = fsLs(c, p, f[1], one && !/\.\.data/.test(f[2]) ? '/etc/tls' : f[2]);
        if (one) out = out.split('\n').filter(l => l.endsWith(' ' + one) || l.includes(' ' + one + ' ->')).join('\n');
        if (/[aA]/.test(f[1]) && !one) out = '(simulator) -a wali chhupi lines (., .., ..data) yahan nahi dikhayi jaati.\n' + out;
        if (fsOK(c) && /\.\.data/.test(f[2])) record(s, 'done', out);
        return out;
      }),
      rule('get secrets?(?:[ /]signer-tls)?', () => tbl([['NAME', 'TYPE', 'DATA', 'AGE'], ['signer-tls', 'Opaque', '2', '210d']])),
      rule('describe secrets?[ /]signer-tls', () => 'Name:         signer-tls\nNamespace:    payments\nLabels:       <none>\nAnnotations:  <none>\n\nType:  Opaque\n\nData\n====\ntls.crt:  8 bytes\ntls.key:  114 bytes'),
      rule('get (?:rs|replicasets?(?:\\.apps)?)', s => tbl([['NAME', 'DESIRED', 'CURRENT', 'READY', 'AGE'], ...s.cluster.sets.slice().sort((a, b) => a.name < b.name ? -1 : 1).map(x => {
        const n = s.cluster.pods.filter(p => p.rs === x.name), r = n.filter(p => p.state === 'ok').length; return [x.name, n.length, n.length, r, x.name === FS_RS.old ? '210d' : x.name === FS_RS.audit ? '4m' : '20s']; })])),
      rule('explain (?:pods?|po)\\.spec\\.securityContext\\.fsGroup', () => 'KIND:       Pod\nVERSION:    v1\n\nFIELD: fsGroup <integer>\n\n\nDESCRIPTION:\n    A special supplemental group that applies to all containers in a pod. Some\n    volume types allow the Kubelet to change the ownership of that volume to be\n    owned by the pod:\n    \n    1. The owning GID will be the FSGroup\n    2. The setgid bit is set (new files created in the volume will be owned by\n    FSGroup)\n    3. The permission bits are OR\'d with rw-rw----\n    \n    If unset, the Kubelet will not modify the ownership and permissions of any\n    volume.\n    Note that this field cannot be set when spec.os.name is windows.'),
      rolloutView(dep, 'signer', c => {
        const want = c.manifest.spec.replicas ?? 1, ok = c.pods.filter(p => p.state === 'ok' && p.rs === c.live).length;
        if (c.pending) return { blocked: true, lines: `Waiting for deployment "signer" rollout to finish: 1 out of ${want} new replicas have been updated...` + fsTip(c) };
        if (ok < want) return { blocked: true, lines: `Waiting for deployment "signer" rollout to finish: ${ok} of ${want} updated replicas are available...` };
        return { lines: 'deployment "signer" successfully rolled out' + fsTip(c) };
      }),
    ],
    writes: () => [
      rule('patch (?:pods?|po)[ /](signer-[\\w-]+) .+', (s, m) => s.cluster.pods.some(p => p.name === m[1])
        ? bad(`The Pod "${m[1]}" is invalid: spec: Forbidden: pod updates may not change fields other than \`spec.containers[*].image\`,\`spec.initContainers[*].image\`,\`spec.activeDeadlineSeconds\`,\`spec.tolerations\` (only additions to existing tolerations),\`spec.terminationGracePeriodSeconds\` (allow it to be set to 1 if it was previously negative)`)
        : notFound('pods', m[1])),
      rule('delete (?:pods?|po)[ /](signer-[\\w-]+)', () => '(simulator) Is mission mein Pod delete scripted nahi. Asli cluster mein ReplicaSet wahi spec se naya Pod banata, aur woh bhi waise hi crash hota.'),
    ],
    goal: 'signer ke dono Pods crash ho rahe hain, aur har payment fail hai. signer ko wapas chalao. Audit ki teen settings (runAsNonRoot: true, runAsUser: 10001, runAsGroup: 10001) mat hatao. Key file doosre users ke liye khuli na ho (0444 nahi). Fix ke baad saboot: Pod ke andar key file ka mode aur group dikhao. File signer.yaml hai.',
    tasks: [seen('Pods crash kyun ho rahe hain? Pod ke logs padho.', 'perm'),
      after('Audit ki settings rakhte hue signer chalao (rollout poora). Phir saboot: Pod ke andar ls -ln /etc/tls/..data/ se key ka owner, group aur mode dikhao.', 'done', fsOK)],
    solution: ['kubectl get pods', 'kubectl logs signer-6c96fd94fc-74rrk', 'cat signer.yaml',
      edit(fsFile, '        runAsGroup: 10001\n', '        runAsGroup: 10001\n        fsGroup: 10001\n'),
      'kubectl apply -f signer.yaml', 'kubectl rollout status deploy/signer', 'kubectl exec deploy/signer -- id', 'kubectl exec deploy/signer -- ls -ln /etc/tls/..data/'],
    why: ['Dono Pods CrashLoopBackOff, 5 restarts.',
      'PermissionError: /etc/tls/tls.key padh nahi sakta. Code ya Secret nahi badla, sirf user badla.',
      'defaultMode 0400 = sirf owner padhe. Secret ki files ka owner root (uid 0) hota hai. Pehle signer root tha, toh chal gaya. Ab uid 10001 hai: na owner, na group.',
      'fsGroup: 10001 = kubelet volume ki files ka group 10001 kar deta hai aur group ko read deta hai (0400 → 0440). Process bhi group 10001 mein aa jaata hai.',
      'Apply: naye Pods fsGroup ke saath.',
      'Rollout poora, dono Pods Running.',
      'uid=10001 gid=10001 groups=10001: abhi bhi root nahi. Audit theek.',
      '-r--r----- 0 10001: owner root, group 10001 padh sakta hai, baaki koi nahi.'],
    hints: ['Pod ke logs padho: kaunsi file nahi khul rahi? Phir file mein dekho: woh file kis mode se aati hai, aur signer ab kis user se chalta hai?',
      'Secret ki files ka owner root hai, mode 0400 (sirf owner). Pod ke securityContext mein fsGroup: 10001 likho: kubelet files ka group 10001 karke group ko read de dega. Apply, phir rollout status.'],
    cause: 'Secret volume ki files ka owner hamesha root (uid 0) hota hai. 2025 mein key ko "sirf owner padhe" (defaultMode 0400) kiya gaya. Tab signer root se chalta tha, toh koi dikkat nahi. Kal raat audit ne signer ko uid 10001 par chalaya. Ab signer na file ka owner hai, na uske group mein: PermissionError. Deployment mein readiness probe nahi thi, toh crash wale naye Pods ek pal "available" dikhe aur purane Pods hat gaye: dono Pods down.',
    successText: 'signer ab uid 10001 se chalta hai, aur key sirf group 10001 padh sakta hai (-r--r-----). Audit bhi khush, payments bhi chal rahe hain.<br>Agli baar: runAsUser badlo toh fsGroup bhi socho. Volume ki files ka owner root rehta hai. fsGroup se kubelet group badal deta hai. Aur readiness probe rakho, taaki crash wala Pod purane Pods ko na hataaye.',
  });
  fsMission.cluster.manifest.spec.template.spec.volumes[0].secret.defaultMode = 256;
  // File bina badle dobara apply: asli kubectl "unchanged" kehta hai.
  { const f = fsMission.files[fsFile], apply = f.apply;
    f.apply = (s, text, docs) => { if (!s.cluster.deleted && docs?.length === 1) { const d = KG.cloneCluster(docs[0]), v = fsTls(podSpec(d)); if (v && /^0[0-7]+$/.test(String(v.secret.defaultMode))) v.secret.defaultMode = fsNum(v.secret.defaultMode);
      if (canon(d) === canon(s.cluster.manifest)) return 'deployment.apps/signer unchanged'; } return apply(s, text, docs); }; }
  // ───────────────────────── 42. inc-indexed-job ─────────────────────────
  const ixFile = 'settle.yaml';
  const ixSource = `# settle: raat 1 baje 10 banks ki settlement file banati hai. Har bank = ek shard (index 0-9).
# Har shard apna bank JOB_COMPLETION_INDEX se jaanta hai. Prod mein ek shard ~20 minute chalta hai.
# Exit codes (payments team ka contract, refund-batch jaisa):
#   0  = file ban gayi
#   1  = bank ka server timeout (dobara chalao, aksar theek ho jaata hai)
#   42 = bank ki input file kharab (dobara chalana bekaar, us bank ki team ko dekhna hoga)
apiVersion: batch/v1
kind: Job
metadata:
  name: settle
  namespace: payments
spec:
  completions: 10
  parallelism: 3
  completionMode: Indexed
  backoffLimit: 2
  template:
    spec:
      restartPolicy: Never
      containers:
      - name: export
        image: busybox:1.36
        command: ["sh", "-c"]
        args:
        - |
          f=/data/bank-$JOB_COMPLETION_INDEX.csv
          echo "shard $JOB_COMPLETION_INDEX: bank-$JOB_COMPLETION_INDEX ki settlement file bana raha hoon"
          sleep 2
          if ! head -1 "$f" | grep -q '^txn_id,amount,currency$'; then
            echo "shard $JOB_COMPLETION_INDEX: $f ka header kharab (galat data)"; exit 42
          fi
          sleep 18
          echo "shard $JOB_COMPLETION_INDEX: ho gaya"
        volumeMounts:
        - name: bank-files
          mountPath: /data
      volumes:
      - name: bank-files
        configMap:
          name: bank-files
`;
  /* kind cap-b11 out-ix / out-ix2 / out-ix3 / out-ix4: 10 shards, parallelism 3, shard 1 exit 42.
     backoffLimit poori Job ka ek budget: 2 → Failed 2/10 (shards 3,4 beech mein maare). 3 → 2/10. 4 → 4/10. 6 (default) → 6/10. 50 → Running, shard 1 baar-baar.
     backoffLimitPerIndex 1 → Failed 9/10, reason FailedIndexes, failedIndexes "1". FailIndex [42] → shard 1 sirf ek Pod. maxFailedIndexes 0 → 0/10.
     FailJob [42] → 0/10, reason PodFailurePolicy. describe job mein perIndex wali Job ka "Backoff Limit: 2147483647". */
  const IX_OUT = {
    bl2: { dur: 51, comp: '0,2', reason: 'BackoffLimitExceeded', pods: [['0-rtds6', 'C', 51], ['1-zsbtj', 'E', 51], ['1-k7f6r', 'E', 38], ['1-dg4bt', 'E', 28], ['2-vww5h', 'C', 51]], killed: [['3-k99xd', 28, 23], ['4-lrzx8', 28, 23]], warn: 6 },
    bl3: { dur: 50, comp: '0,2', reason: 'BackoffLimitExceeded', pods: [['0-rhtpv', 'C', 50], ['1-r4xhb', 'E', 50], ['1-pqnzd', 'E', 37], ['1-mwx49', 'E', 27], ['1-ccxq7', 'E', 15], ['2-g2d82', 'C', 50]], killed: [['3-465bm', 27, 10], ['4-67bdx', 27, 10]], warn: 5 },
    bl4: { dur: 71, comp: '0,2-4', reason: 'BackoffLimitExceeded', pods: [['0-msn78', 'C', 71], ['1-78xgj', 'E', 71], ['1-w664p', 'E', 58], ['1-zxzd8', 'E', 48], ['1-7r2mh', 'E', 35], ['1-lwbtf', 'E', 25], ['2-xlt8q', 'C', 71], ['3-pps2p', 'C', 48], ['4-jkk2k', 'C', 48]], killed: [['5-kszfs', 25, 21], ['6-7vfbg', 25, 21]], warn: 4 },
    bl6: { dur: 97, comp: '0,2-6', reason: 'BackoffLimitExceeded', pods: [['0-6j7qq', 'C', 97], ['1-5qltl', 'E', 97], ['1-vk54v', 'E', 85], ['1-bjg7j', 'E', 74], ['1-6p97m', 'E', 61], ['1-c9sjx', 'E', 51], ['1-7n8jd', 'E', 38], ['1-mgv52', 'E', 28], ['2-9vkrs', 'C', 97], ['3-9pq7w', 'C', 74], ['4-xdv84', 'C', 74], ['5-v7rqf', 'C', 51], ['6-b5pvp', 'C', 51]], killed: [['7-9vqln', 28, 23], ['8-bxxmt', 28, 23]], warn: 6 },
    big: { dur: 100, comp: '0,2-8', running: true, pods: [['0-q8m2x', 'C', 100], ['1-j4t25', 'E', 100], ['1-5t9r7', 'E', 87], ['1-qjkc6', 'E', 77], ['1-ggpkk', 'E', 64], ['1-wbgvv', 'E', 54], ['1-66kf9', 'E', 41], ['1-9svc4', 'E', 31], ['1-lsvh8', 'E', 18], ['1-mprpv', 'E', 8],
      ['2-r7kq4', 'C', 100], ['3-bn5w2', 'C', 77], ['4-hx9tz', 'C', 77], ['5-c2wl6', 'C', 54], ['6-v4dmp', 'C', 54], ['7-k8fzs', 'C', 31], ['8-t6gqn', 'C', 31], ['9-w2xhj', 'R', 8]], killed: [] },
    pi: { dur: 86, comp: '0,2-9', failedIdx: '1', reason: 'FailedIndexes', pods: [['0-vf4vz', 'C', 86], ['1-8hjgw', 'E', 86], ['1-4wzm4', 'E', 74], ['2-99d6h', 'C', 86], ['3-27km7', 'C', 69], ['4-zpf92', 'C', 63], ['5-ghhnq', 'C', 63], ['6-gqshb', 'C', 46], ['7-frw58', 'C', 40], ['8-kxxjz', 'C', 40], ['9-gghkv', 'C', 23]], killed: [], warn: 0 },
    pifi: { dur: 78, comp: '0,2-9', failedIdx: '1', reason: 'FailedIndexes', pods: [['0-mlg4z', 'C', 78], ['1-kbk4w', 'E', 78], ['2-2zb8g', 'C', 78], ['3-6ct9s', 'C', 73], ['4-96mdk', 'C', 55], ['5-rjf6q', 'C', 55], ['6-dv9s4', 'C', 50], ['7-6crb7', 'C', 32], ['8-qc8hh', 'C', 32], ['9-87rp6', 'C', 27]], killed: [], warn: 4 },
    mf0: { dur: 30, comp: '', failedIdx: '1', reason: 'MaxFailedIndexesExceeded', pods: [['1-7jdlf', 'E', 30], ['1-b5cgj', 'E', 17]], killed: [['0-b7kmk', 30, 12], ['2-wmk46', 30, 12]], warn: 8 },
    failjob: { dur: 30, comp: '', reason: 'PodFailurePolicy', pods: [['1-rjl4z', 'E', 30]], killed: [['0-x6tdn', 30, 26], ['2-pl8fv', 30, 26]], warn: 26 },
  };
  const IX_UID0 = '0067d6bd-dc9a-4b17-808f-f57b4d72e62e';
  const ixUid = seed => { const h = execId('ix/' + seed); return [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20, 32)].join('-'); };
  const ixAge = n => n < 120 ? n + 's' : Math.floor(n / 60) + 'm' + (n % 60 ? n % 60 + 's' : '');
  const ixRules = d => d.spec.podFailurePolicy?.rules || [];
  function ixAction(d, code) {
    for (const [i, r] of ixRules(d).entries()) {
      const e = r.onExitCodes; if (!e) continue;
      if (e.containerName && e.containerName !== 'export') continue;
      const hit = e.operator === 'In' ? (e.values || []).includes(code) : e.operator === 'NotIn' ? !(e.values || []).includes(code) && code !== 0 : false;
      if (hit) return { action: r.action, index: i };
    }
    return { action: 'Count' };
  }
  // Nayi Job ka nateeja (kind ke recorded runs). null = record nahi kiya.
  function ixKind(d) {
    const s = d.spec, pi = s.backoffLimitPerIndex, act = ixAction(d, 42).action, bl = s.backoffLimit ?? 6;
    if (act === 'FailJob') return 'failjob';
    if (act === 'Ignore') return null;
    if (pi != null) {
      if (s.maxFailedIndexes === 0) return 'mf0';
      return act === 'FailIndex' || pi === 0 ? 'pifi' : 'pi';
    }
    return { 2: 'bl2', 3: 'bl3', 4: 'bl4', 6: 'bl6' }[bl] || (bl >= 20 ? 'big' : null);
  }
  function ixRun(c, d, first) {
    const k = first ? 'first' : ixKind(d), o = first ? { ...IX_OUT.bl2, dur: 53, pods: [['0-4qjnn', 'C', 53], ['1-cc7wq', 'E', 53], ['1-4jxn2', 'E', 40], ['1-qlmtk', 'E', 30], ['2-bfk85', 'C', 53]], killed: [['3-7mvj8', 29, 24], ['4-grcwf', 29, 24]], warn: 7 } : IX_OUT[k];
    const n = ++c.runs, uid = first ? IX_UID0 : ixUid(String(n)), pi = d.spec.backoffLimitPerIndex;
    let pods = o.pods.map(([sfx, st, age]) => ({ index: Number(sfx[0]), name: 'settle-' + (first || n === 2 || k !== c.lastKind ? sfx : sfx[0] + '-' + podSuffix('ix' + n + sfx).slice(0, 5)), st, age }));
    // perIndex 2+ (FailIndex ke bina): shard 1 ke aur retries.
    if (k === 'pi' && pi > 1) for (let r = 2; r <= pi; r++) pods.push({ index: 1, name: 'settle-1-' + podSuffix('ixr' + n + r).slice(0, 5), st: 'E', age: 74 - (r - 1) * 18 });
    if (k === 'mf0' && ixAction(d, 42).action === 'FailIndex') pods = pods.slice(0, 1);
    pods.forEach((p, i) => { p.ip = '10.244.' + (i % 2 ? 2 : 1) + '.' + (60 + i * 3); p.node = i % 2 ? 'gurukul-worker2' : 'gurukul-worker'; });
    // c.all: Job ke saare Pods (counters aur events isi se). Pod delete sirf c.pods se hatata hai — asli Job ke status.failed nahi ghatte.
    Object.assign(c, { kind: k, out: o, uid, pods, all: pods.slice(), first, lastKind: k });
  }
  const ixStatus = c => c.out.running ? 'Running' : 'Failed';
  const ixAll = c => c.all || c.pods;
  const ixCounts = c => ({ ok: ixAll(c).filter(p => p.st === 'C').length, bad: ixAll(c).filter(p => p.st === 'E').length + c.out.killed.length, run: c.pods.filter(p => p.st === 'R').length });
  const ixGood = d => d.spec.completionMode === 'Indexed' && (d.spec.backoffLimitPerIndex ?? 0) >= 1 && d.spec.maxFailedIndexes !== 0 && ixAction(d, 42).action === 'FailIndex' && ixAction(d, 1).action === 'Count';
  // review b10/b11: goal kehta hai exit 42 par retry na ho — isliye jeet sirf FailIndex ke saath ('pifi').
  const ixOK = c => !c.deleted && !c.first && c.kind === 'pifi' && ixGood(c.manifest);
  const ixMsg = c => ({ BackoffLimitExceeded: 'Job has reached the specified backoff limit', FailedIndexes: 'Job has failed indexes', MaxFailedIndexesExceeded: 'Job has exceeded the specified maximal number of failed indexes',
    PodFailurePolicy: `Container export for pod payments/${c.pods[0]?.name} failed with exit code 42 matching FailJob rule at index ${ixAction(c.manifest, 42).index}` })[c.out.reason];
  const ixTip = c => {
    if (c.deleted) return '';
    const d = c.manifest, pi = d.spec.backoffLimitPerIndex;
    if (c.first) return c.patched ? '\nTip: yeh Job pehle hi Failed hai. Field badalne se Failed Job dobara nahi chalti. Nayi Job chahiye (delete, phir apply).' : '';
    if (/^bl/.test(c.kind)) return '\nTip: backoffLimit poori Job ka ek hi budget hai. Shard 1 ki retries ne budget kha liya, aur chalte shards bhi band kar diye. Har shard ka apna budget chahiye.';
    if (c.kind === 'big') return '\nTip: Job ab bhi shard 1 ko baar-baar chala rahi hai. Exit 42 = galat data, retry bekaar. Job tab khatam hogi jab shard 1 ki saari retries khatam hongi.';
    if (c.kind === 'mf0') return '\nTip: maxFailedIndexes 0 = ek bhi shard fail toh poori Job band. Yahi toh nahi chahiye tha.';
    if (c.kind === 'failjob') return '\nTip: FailJob poori Job rok deta hai. Yahan sirf us bank ka shard rukna chahiye (FailIndex).';
    if (c.kind === 'pi') return '\nTip: 9 banks ki file ban gayi. Par shard 1 ki kharab file (exit 42) ko Job ne phir bhi retry kiya — bekaar kaam. podFailurePolicy mein exit 42 par FailIndex lagao.';
    if (pi === 0 || ixAction(d, 1).action !== 'Count') return '\nTip: shard 1 akela ruka, theek. Par bank timeout (exit 1) par bhi ab retry nahi hoga. backoffLimitPerIndex kam se kam 1 rakho.';
    return '';
  };
  const ixLabels = (c, idx) => ({ 'batch.kubernetes.io/controller-uid': c.uid, ...(idx != null ? { 'batch.kubernetes.io/job-completion-index': String(idx) } : {}),
    'batch.kubernetes.io/job-name': 'settle', 'controller-uid': c.uid, 'job-name': 'settle' });
  function ixJobStatus(c) {
    const n = ixCounts(c), t = '2026-12-09T20:00:54Z';
    if (c.out.running) return { active: 1, completedIndexes: c.out.comp, failed: n.bad, ready: 1, startTime: '2026-12-09T19:59:14Z', succeeded: n.ok, terminating: 0, uncountedTerminatedPods: {} };
    return { ...(c.out.comp ? { completedIndexes: c.out.comp } : {}), conditions: ['FailureTarget', 'Failed'].map(type => ({ lastProbeTime: t, lastTransitionTime: t, message: ixMsg(c), reason: c.out.reason, status: 'True', type })),
      failed: n.bad, ...(c.out.failedIdx ? { failedIndexes: c.out.failedIdx } : {}), ready: 0, startTime: c.first ? '2026-12-09T19:58:47Z' : '2026-12-09T19:59:36Z', succeeded: n.ok, terminating: 0, uncountedTerminatedPods: {} };
  }
  const ixDoc = c => ({ ...c.manifest, metadata: { ...c.manifest.metadata, labels: ixLabels(c) },
    spec: { ...c.manifest.spec, backoffLimit: c.manifest.spec.backoffLimitPerIndex != null ? 2147483647 : c.manifest.spec.backoffLimit ?? 6, manualSelector: false,
      podReplacementPolicy: c.manifest.spec.podFailurePolicy ? 'Failed' : 'TerminatingOrFailed', selector: { matchLabels: { 'batch.kubernetes.io/controller-uid': c.uid } }, suspend: false,
      template: { metadata: { labels: ixLabels(c) }, spec: podSpec(c.manifest) } }, status: ixJobStatus(c) });
  function ixEvents(c) {
    const creates = [...ixAll(c).map(p => [p.age, p.name]), ...c.out.killed.map(([sfx, made]) => [made, 'settle-' + sfx])].sort((a, b) => b[0] - a[0] || (a[1] < b[1] ? -1 : 1));
    const ev = creates.slice(0, 9).map(([age, name]) => ['Normal', 'SuccessfulCreate', ixAge(age), 'job-controller', 'Created pod: ' + name]);
    const rest = creates.slice(9);
    if (rest.length) ev.push(['Normal', 'SuccessfulCreate', ixAge(rest[rest.length - 1][0]) + (rest.length > 1 ? ` (x${rest.length} over ${ixAge(rest[0][0])})` : ''), 'job-controller', '(combined from similar events): Created pod: ' + rest[rest.length - 1][1]]);
    for (const [sfx, , gone] of c.out.killed) ev.push(['Normal', 'SuccessfulDelete', ixAge(gone), 'job-controller', 'Deleted pod: settle-' + sfx]);
    if (!c.out.running) ev.push(['Warning', c.out.reason, ixAge(c.out.warn), 'job-controller', ixMsg(c)]);
    return ev;
  }
  const ixArgs = d => (podSpec(d).containers[0].args || []).flatMap(a => String(a).split('\n'));
  function ixDescribe(c) {
    const d = c.manifest, ctr = podSpec(d).containers[0], lab = ixLabels(c), n = ixCounts(c), pad = '                    ';
    const labLines = Object.keys(lab).map((k, i) => (i ? pad : '') + k + '=' + lab[k]).join('\n');
    const tLab = Object.keys(lab).map((k, i) => (i ? '           ' : '') + k + '=' + lab[k]).join('\n');
    return `Name:               settle
Namespace:          payments
Selector:           batch.kubernetes.io/controller-uid=${c.uid}
Labels:             ${labLines}
Annotations:        <none>
Parallelism:        ${d.spec.parallelism ?? 1}
Completions:        ${d.spec.completions}
Completion Mode:    Indexed
Suspend:            false
Backoff Limit:      ${d.spec.backoffLimitPerIndex != null ? 2147483647 : d.spec.backoffLimit ?? 6}
Start Time:         ${c.first ? 'Wed, 09 Dec 2026 19:58:47 +0000' : 'Wed, 09 Dec 2026 19:59:36 +0000'}
Pods Statuses:      ${n.run} Active (${n.run} Ready) / ${n.ok} Succeeded / ${n.bad} Failed
Completed Indexes:  ${c.out.comp || '<none>'}
Pod Template:
  Labels:  ${tLab}
  Containers:
   export:
    Image:      ${ctr.image}
    Port:       <none>
    Host Port:  <none>
    Command:
${(ctr.command || []).map(x => '      ' + x).join('\n')}
    Args:
${ixArgs(d).map(l => '      ' + l).join('\n')}
    Environment:  <none>
    Mounts:
      /data from bank-files (rw)
  Volumes:
   bank-files:
    Type:          ConfigMap (a volume populated by a ConfigMap)
    Name:          bank-files
    Optional:      false
  Node-Selectors:  <none>
  Tolerations:     <none>
Events:
${describeTable([['Type', 'Reason', 'Age', 'From', 'Message'], ['----', '------', '----', '----', '-------'], ...ixEvents(c)])}`;
  }
  const ixSeen = (s, out) => {
    const c = s.cluster;
    if (c.first && /Deleted pod: settle-[34]-/.test(out)) record(s, 'killed', out);
    if (ixOK(c) && /settle\s+Failed\s+9\/10|Completed Indexes:\s+0,2-9|failedIndexes"?:\s*"?1/.test(out)) record(s, 'done', out);
  };
  const ixLog = (p, idx) => {
    const head = `shard ${idx}: bank-${idx} ki settlement file bana raha hoon`;
    return p.st === 'E' ? head + `\nshard ${idx}: /data/bank-${idx}.csv ka header kharab (galat data)` : p.st === 'R' ? head : head + `\nshard ${idx}: ho gaya`;
  };
  const IX_JOB = '(?:jobs?(?:\\.batch)?)';
  const ixJobs = resourceView({ aliases: IX_JOB, resource: 'jobs.batch',
    objects: c => c.deleted ? [] : [ixDoc(c)],
    columns: w => ['NAME', 'STATUS', 'COMPLETIONS', 'DURATION', 'AGE', ...(w ? ['CONTAINERS', 'IMAGES', 'SELECTOR'] : [])],
    cells: (d, w, c) => ['settle', ixStatus(c), ixCounts(c).ok + '/' + c.manifest.spec.completions, ixAge(c.out.dur), ixAge(c.out.dur), ...(w ? ['export', 'busybox:1.36', 'batch.kubernetes.io/controller-uid=' + c.uid] : [])],
    describe: (d, c) => ixDescribe(c) + ixTip(c),
    observe: ixSeen });
  const ixPodSt = p => ({ C: 'Completed', E: 'Error', R: 'Running' })[p.st];
  const ixPods = resourceView({ aliases: '(?:pods?|po)', resource: 'pods',
    objects: c => [...c.pods].sort((a, b) => a.name < b.name ? -1 : 1).map(p => ({ apiVersion: 'v1', kind: 'Pod',
      metadata: { name: p.name, namespace: 'payments', labels: ixLabels(c, p.index), annotations: { 'batch.kubernetes.io/job-completion-index': String(p.index) } },
      spec: { ...podSpec(c.manifest), nodeName: p.node }, status: { phase: { C: 'Succeeded', E: 'Failed', R: 'Running' }[p.st], podIP: p.ip,
        containerStatuses: [{ name: 'export', image: 'docker.io/library/busybox:1.36', ready: p.st === 'R', restartCount: 0, started: p.st === 'R',
          state: p.st === 'R' ? { running: {} } : { terminated: { exitCode: p.st === 'E' ? 42 : 0, reason: p.st === 'E' ? 'Error' : 'Completed' } } }] } })),
    columns: w => ['NAME', 'READY', 'STATUS', 'RESTARTS', 'AGE', ...(w ? ['IP', 'NODE', 'NOMINATED NODE', 'READINESS GATES'] : [])],
    cells: (d, w, c) => { const p = c.pods.find(x => x.name === d.metadata.name); return [p.name, p.st === 'R' ? '1/1' : '0/1', ixPodSt(p), 0, ixAge(p.age), ...(w ? [p.ip, p.node, '<none>', '<none>'] : [])]; },
    describe: (d, c) => { const p = c.pods.find(x => x.name === d.metadata.name), spec = podSpec(c.manifest);
      const ctr = { ...spec.containers[0], env: [{ name: 'JOB_COMPLETION_INDEX', valueFrom: { fieldRef: { apiVersion: 'v1', fieldPath: "metadata.labels['batch.kubernetes.io/job-completion-index']" } } }] };
      return describePod({ ...p, labels: ixLabels(c, p.index), ready: p.st === 'R' ? '1/1' : '0/1', status: ixPodSt(p), restarts: 0 }, { ...spec, containers: [ctr] }, { owner: 'Job/settle', started: 'Wed, 09 Dec 2026 19:59:00 +0000',
        annotations: ['batch.kubernetes.io/job-completion-index: ' + p.index], phase: { C: 'Succeeded', E: 'Failed', R: 'Running' }[p.st], readyToStart: p.st === 'R',
        state: p.st === 'R' ? undefined : ['    State:\tTerminated', `      Reason:\t${p.st === 'E' ? 'Error' : 'Completed'}`, `      Exit Code:\t${p.st === 'E' ? 42 : 0}`,
          '      Started:\tWed, 09 Dec 2026 19:59:00 +0000', `      Finished:\tWed, 09 Dec 2026 19:59:${p.st === 'E' ? '02' : '20'} +0000`],
        events: podEvents(p.name, p.node, spec, { age: ixAge(p.age), started: ixAge(p.age) }) }); },
    observe: ixSeen });
  // API ki jaanch (kind v1.37 cap-b11 out-ix2 / out-ix4 ke asli messages).
  function ixError(d) {
    const s = d.spec || {}, at = 'The Job "settle" is invalid: ';
    if (s.backoffLimitPerIndex != null && s.completionMode !== 'Indexed') return at + `spec.backoffLimitPerIndex: Invalid value: ${s.backoffLimitPerIndex}: requires indexed completion mode`;
    if (s.backoffLimitPerIndex != null && s.backoffLimitPerIndex < 0) return at + `spec.backoffLimitPerIndex: Invalid value: ${s.backoffLimitPerIndex}: must be greater than or equal to 0`;
    if (s.maxFailedIndexes != null && s.backoffLimitPerIndex == null) return at + 'spec.backoffLimitPerIndex: Required value: when maxFailedIndexes is specified';
    if (s.maxFailedIndexes != null && s.maxFailedIndexes < 0) return at + `spec.maxFailedIndexes: Invalid value: ${s.maxFailedIndexes}: must be greater than or equal to 0`;
    if (s.maxFailedIndexes != null && s.maxFailedIndexes > s.completions) return at + `spec.maxFailedIndexes: Invalid value: ${s.maxFailedIndexes}: must be less than or equal to completions`;
    for (const [i, r] of ixRules(d).entries()) {
      if (r.action === 'FailIndex' && s.backoffLimitPerIndex == null) return at + `spec.podFailurePolicy.rules[${i}].action: Invalid value: "FailIndex": requires the backoffLimitPerIndex to be set`;
      if (!['Count', 'FailIndex', 'FailJob', 'Ignore'].includes(r.action)) return at + `spec.podFailurePolicy.rules[${i}].action: Unsupported value: "${r.action ?? ''}": supported values: "Count", "FailIndex", "FailJob", "Ignore"`;
      const e = r.onExitCodes;
      if (e && !['In', 'NotIn'].includes(e.operator)) return at + `spec.podFailurePolicy.rules[${i}].onExitCodes.operator: Unsupported value: "${e.operator ?? ''}": supported values: "In", "NotIn"`;
      if (e?.containerName && e.containerName !== 'export') return at + `spec.podFailurePolicy.rules[${i}].onExitCodes.containerName: Invalid value: "${e.containerName}": must be one of the container or initContainer names in the pod template`;
      if (e && !(e.values || []).length) return at + `spec.podFailurePolicy.rules[${i}].onExitCodes.values: Invalid value: []: at least one value is required`;
    }
    if (s.podFailurePolicy && podSpec(d).restartPolicy !== 'Never') return at + `spec.template.spec.restartPolicy: Invalid value: "${podSpec(d).restartPolicy}": only "Never" is supported when podFailurePolicy is specified`;
    return '';
  }
  const ixMutable = ['backoffLimit', 'maxFailedIndexes', 'parallelism'];
  const ixSame = (a, b) => canon(Object.fromEntries(Object.entries(a).filter(([k]) => !ixMutable.includes(k)))) === canon(Object.fromEntries(Object.entries(b).filter(([k]) => !ixMutable.includes(k))));
  const ixMission = mission({
    resource: 'job.batch', file: ixFile, source: ixSource, fileDesc: 'Raat ki settlement Job (10 banks, har bank ek shard)', manageDeletion: true,
    files: { 'bank-files.txt': { editable: false, apply: () => ({ err: 'error: yeh banks ki files ka header hai, manifest nahi. Sirf padhne ke liye: cat bank-files.txt' }), desc: 'Banks ki input files ka pehla line (header)', content: 'bank-0.csv  txn_id,amount,currency\nbank-1.csv  TXN;AMT;CUR      <- bank-1 ne format badal diya\nbank-2.csv  txn_id,amount,currency\n... bank-3 se bank-9 tak: txn_id,amount,currency\n' } },
    cluster: (() => { const c = { runs: 0, deleted: false, manifest: KG.yaml.parse(ixSource) }; ixRun(c, c.manifest, true); delete c.manifest; return c; })(),
    precheck: (s, d) => {
      const c = s.cluster, err = ixError(d); c.creating = c.deleted;
      if (err) return err;
      if (d.spec.completionMode !== 'Indexed') return '(simulator) completionMode: Indexed mat hatao. Har shard ko apna bank number JOB_COMPLETION_INDEX se milta hai.';
      if (d.spec.completions !== 10) return '(simulator) 10 banks = 10 shards. completions: 10 rehne do.';
      if (canon(podSpec(d)) !== canon(podSpec(KG.yaml.parse(ixSource)))) return '(simulator) Script aur bank files data team ki hain. Job ki settings se kaam karo, script mat badlo.';
      if (!c.deleted && !ixSame(d.spec, c.manifest.spec)) {
        const pi = d.spec.backoffLimitPerIndex, old = c.manifest.spec.backoffLimitPerIndex;
        const rest = { ...d.spec, backoffLimitPerIndex: old }, only = ixSame(rest, c.manifest.spec);
        if (pi !== old && only) return `The Job "settle" is invalid: spec.backoffLimitPerIndex: Invalid value: ${pi ?? 'null'}: field is immutable`;
        return '(simulator) Purani Job ki yeh fields badal nahi sakti ("field is immutable"). Pehle kubectl delete job settle, phir apply.';
      }
      if (c.creating && !ixKind(d)) return d.spec.podFailurePolicy && ixAction(d, 42).action === 'Ignore'
        ? '(simulator) Ignore par shard 1 ki galti gini hi nahi jaati: woh hamesha retry hota rahega. Yeh raasta is mission mein record nahi kiya.'
        : `(simulator) backoffLimit ${d.spec.backoffLimit} kind par record nahi kiya. 2, 3, 4, 6 ya 20+ try karo. Ya socho: ek shard ki galti baaki shards ko kyun roke?`;
      return '';
    },
    onInstall: s => { const c = s.cluster; c.justRan = !!c.creating; if (c.creating) ixRun(c, c.manifest, false); else c.patched = true; c.creating = false; },
    afterInstall: s => s.cluster.justRan ? `\n(simulator) Job ko chalne diya: ab jo dikhega woh ~${ixAge(s.cluster.out.dur)} baad ka haal hai.` : '',
    reads: [ixJobs, ixPods,
      rule('logs (?:-l |--selector[ =])[\'"]?job-name=settle(?:,batch\\.kubernetes\\.io/job-completion-index=(\\d))?[\'"]?((?: --tail[ =]\\d+)*)', (s, m) => {
        const c = s.cluster, list = c.pods.filter(p => m[1] == null || p.index === Number(m[1]));
        if (!list.length) return 'No resources found in payments namespace.';
        const out = [...list].sort((a, b) => b.age - a.age).map(p => tailOf(ixLog(p, p.index), [m[2] || ''])).join('\n'); ixSeen(s, out); return out;
      }),
      rule('logs (?:pod/)?(settle-\\d-[a-z0-9]{5})((?: --previous| -p| --tail[ =]\\d+)*)', (s, m) => {
        const p = s.cluster.pods.find(x => x.name === m[1]);
        if (!p) return bad(`error: error from server (NotFound): pods "${m[1]}" not found in namespace "payments"`);
        if (/--previous|-p\b/.test(m[2] || '')) return bad(`Error from server (BadRequest): previous terminated container "export" in pod "${p.name}" not found`);
        return tailOf(ixLog(p, p.index), m);
      }),
      rule('logs (?:jobs?|job\\.batch)/settle.*', () => ({ unscripted: 'kubectl logs job/settle (10 shards: -l job-name=settle,batch.kubernetes.io/job-completion-index=1 use karo)' })),
      rule('wait --for=condition=(complete|failed) (?:jobs?|job\\.batch)/settle(?: --timeout[ =][\\w.]+)?', (s, m) => {
        const c = s.cluster;
        if (c.deleted) return notFound('jobs.batch', 'settle');
        if (m[1] !== 'failed' || c.out.running) return bad('error: timed out waiting for the condition on jobs/settle');
        return 'job.batch/settle condition met';
      }),
      eventsRule(s => { const c = s.cluster; return c.deleted ? [] : ixEvents(c).map(([type, reason, age, , msg]) => [age.replace(/ \(x.*/, ''), type, reason, 'job/settle', msg]); }, ixSeen),
      rule('get (?:cm|configmaps?)(?:[ /]bank-files)?', () => tbl([['NAME', 'DATA', 'AGE'], ['bank-files', '10', '3h'], ['kube-root-ca.crt', '1', '210d']])),
    ],
    writes: install => [
      rule('delete (?:' + IX_JOB + '[ /]settle|-f settle\\.yaml)( --ignore-not-found(?:=true)?| --wait(?:=\\w+)?)*', (s, m) => {
        const c = s.cluster; if (c.deleted) return /--ignore-not-found/.test(m[0]) ? '' : notFound('jobs.batch', 'settle');
        c.deleted = true; c.pods = []; changed(s);
        return 'job.batch "settle" deleted from payments namespace';
      }),
      rule('create -f settle\\.yaml', s => {
        if (!s.cluster.deleted) return bad('Error from server (AlreadyExists): error when creating "settle.yaml": jobs.batch "settle" already exists');
        let doc; try { doc = KG.yaml.parse(s.edited?.[ixFile] ?? ixSource); } catch { return bad('error: error parsing settle.yaml'); }
        return install(s, doc, 'created');
      }),
      rule('replace --force -f settle\\.yaml', s => {
        const c = s.cluster;
        let doc; try { doc = KG.yaml.parse(s.edited?.[ixFile] ?? ixSource); } catch { return bad('error: error parsing settle.yaml'); }
        const was = !c.deleted; c.deleted = true; c.pods = [];
        const out = install(s, doc, 'replaced');
        if (typeof out === 'object') { if (was) changed(s); return was && out.err ? { out: 'job.batch "settle" deleted from payments namespace', err: out.err } : out; }
        return (was ? 'job.batch "settle" deleted from payments namespace\n' : '') + 'job.batch/settle replaced';
      }),
      rule('patch ' + IX_JOB + '[ /]settle --type[ =]merge -p (.+)', (s, m) => {
        const c = s.cluster; if (c.deleted) return notFound('jobs.batch', 'settle');
        let p; try { p = JSON.parse(words(m[1])[0]); } catch { return bad('error: unable to parse "' + m[1] + '": yaml: did not find expected node content'); }
        const d = KG.cloneCluster(c.manifest); Object.assign(d.spec, p.spec || {});
        const out = install(s, d, 'patched'); return typeof out === 'string' ? 'job.batch/settle patched' : out;
      }),
    ],
    goal: 'Raat ki settlement Job fail hui: 10 mein se sirf 2 banks ki file bani. Aisa karo ki ek bank ki kharab file baaki 9 banks ko na roke. Bank timeout (exit 1) par retry ho, kharab file (exit 42) par bekaar retry na ho. Script aur bank files mat badlo. Saboot: nayi Job mein 9/10 banks ki file bane, sirf shard 1 fail. File settle.yaml hai.',
    strict: true, names: c => [...c.pods.map(p => p.name), 'settle', 'bank-files'],
    strictTypes: 'pods?|po|jobs?|cm|configmaps?|all',
    tasks: [seen('Sirf 2 banks hi kyun? describe job padho: kaunse shards chal rahe the, aur unka kya hua?', 'killed'),
      after('Har shard ko apna retry budget do. Nayi Job mein 9/10 banks bane, sirf shard 1 fail (get job ya describe job se saboot).', 'done', ixOK)],
    solution: ['kubectl get jobs', 'kubectl get pods', 'kubectl describe job settle', 'kubectl logs -l job-name=settle,batch.kubernetes.io/job-completion-index=1', 'cat bank-files.txt', 'cat settle.yaml',
      edit(ixFile, '  backoffLimit: 2\n', '  backoffLimitPerIndex: 1\n  maxFailedIndexes: 3\n  podFailurePolicy:\n    rules:\n    - action: FailIndex\n      onExitCodes:\n        containerName: export\n        operator: In\n        values: [42]\n'),
      'kubectl delete job settle', 'kubectl apply -f settle.yaml', 'kubectl get pods', 'kubectl get job settle'],
    why: ['Job Failed, 2/10. Sirf 2 banks ki file bani.',
      'Shard 0 aur 2 Completed. Shard 1 ke teen Pods, teeno Error. Shard 3 aur 4 dikhte hi nahi.',
      'Events: shard 3 aur 4 bane, phir "Deleted pod". backoffLimit 2 poori Job ka budget hai: shard 1 ki 3 galtiyon ne budget khatam kiya, aur Job ne chalte shards bhi band kar diye.',
      'Shard 1 ki har koshish mein wahi line: header kharab. Retry se file nahi badalti.',
      'bank-1 ne file ka format badal diya. Yeh us bank ki team theek karegi. Baaki 9 banks ki file theek hai.',
      'Contract: exit 1 = timeout (retry karo), 42 = galat data (retry bekaar).',
      'backoffLimitPerIndex 1: har shard ka apna budget (1 retry, bank timeout ke liye). maxFailedIndexes 3: 3 se zyada banks fail hon tabhi poori Job roko. FailIndex [42]: galat data par us shard ko turant fail karo, baaki chalte rahein.',
      'Purani (Failed) Job delete. Job ki zyada-tar settings baad mein badal nahi sakti, isliye nayi Job.',
      'Nayi Job, har shard ke apne budget ke saath.',
      'Saare shards chale. Shard 1 ka sirf ek Pod (FailIndex: koi retry nahi).',
      'Failed 9/10: 9 banks ki file ban gayi. Sirf bank-1 fail, aur woh us bank ki team ko jaayega.'],
    hints: ['describe job ke Events padho: "Deleted pod" kis shard ka hai? backoffLimit kis cheez ka budget hai: ek shard ka, ya poori Job ka?',
      'Indexed Job mein har shard ko alag budget de sakte ho: spec.backoffLimitPerIndex (backoffLimit ki jagah). Saath mein podFailurePolicy: exit 42 par action FailIndex. Purani Job par nahi lagega: delete job, phir apply.'],
    cause: 'settle Job 10 banks ke 10 shards chalati hai, 3 ek saath. backoffLimit 2 poori Job ka ek budget hai, har shard ka nahi. Kal bank-1 ne apni file ka format badal diya: shard 1 ne exit 42 diya, Job ne use do baar aur chalaya, aur teesri galti par poori Job Failed kar di. Us waqt shard 3 aur 4 chal rahe the: Job ne unhe bhi maar diya. Ek bank ki galti se 8 banks ki settlement ruk gayi.',
    successText: 'Ab har bank ka shard apne budget se chalta hai. bank-1 ki kharab file sirf shard 1 ko rokti hai, aur 9 banks ki file time par jaati hai.<br>Agli baar: jo Job alag-alag cheezon par kaam kare (banks, users, files), use Indexed banao aur backoffLimitPerIndex do. Galat data par FailIndex, timeout par retry. maxFailedIndexes se batao kab poori Job roki jaaye.',
  });
  { const f = ixMission.files[ixFile], apply = f.apply;
    f.apply = (s, text, docs) => !s.cluster.deleted && docs?.length === 1 && canon(docs[0]) === canon(s.cluster.manifest) ? 'job.batch/settle unchanged' : apply(s, text, docs); }
  // ───────────────────────── 43. inc-inplace-resize ─────────────────────────
  const rzFile = 'rate-cache.yaml';
  const rzSource = `# rate-cache: FX rates ka cache. checkout har payment par isse rate leta hai.
# Sirf EK Pod: vendor ka FX feed licence ek hi connection deta hai. Isliye strategy Recreate
# (pehle purana Pod band, phir naya). Naya Pod cache banane mein ~20 minute leta hai.
apiVersion: apps/v1
kind: Deployment
metadata:
  name: rate-cache
  namespace: payments
spec:
  replicas: 1
  strategy:
    type: Recreate
  selector:
    matchLabels:
      app: rate-cache
  template:
    metadata:
      labels:
        app: rate-cache
    spec:
      containers:
      - name: cache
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
            cpu: 100m
            memory: 64Mi
          limits:
            cpu: 200m
            memory: 128Mi
        volumeMounts:
        - name: code
          mountPath: /app
      volumes:
      - name: code
        configMap:
          name: rate-cache-code
`;
  /* kind cap-b11 out-rs / out-rs2: limit 200m par cpu.max "20000 100000", nr_throttled 369/414, checkout p50 ~150ms.
     kubectl patch pod --subresource resize (limits cpu 1, requests 500m): "patched", restart 0, ResizeStarted/ResizeCompleted, p50 10ms, top 314m.
     Bina subresource: spec Forbidden. QoS badla: "Pod QOS Class may not change as a result of resizing". Deployment ka template wahi (200m), history 1.
     Recreate + set resources deploy: purana Pod 30s Terminating, naya 0/1 warm-up, checkout "0 rate calls (errors=14)". */
  const RZ_POD = 'rate-cache-6dddbbc5f-blds4', RZ_RS = 'rate-cache-6dddbbc5f';
  const RZ_CHECKOUT = { name: 'checkout-6bbfb8b9bb-sxjcm', side: true, owner: 'ReplicaSet/checkout-6bbfb8b9bb', labels: { app: 'checkout' }, ready: '1/1', status: 'Running', restarts: 0, age: '6h', ip: '10.244.1.88', node: 'gurukul-worker',
    spec: { containers: [{ name: 'checkout', image: 'python:3.12-alpine', command: ['python', '-u', '/app/load.py'] }] } };
  const RZ_SLOW = [[209, 147, 247], [205, 149, 247], [199, 149, 338], [207, 149, 246]], RZ_FAST = [[644, 10, 24], [646, 10, 27], [627, 11, 33], [655, 10, 22], [635, 10, 37]];
  const rzRes = c => c.cache.res;
  const rzFast = c => c.cache && c.cache.ready && qty(rzRes(c).limits?.cpu ?? '0') >= 0.5;
  const rzQos = r => { const l = r.limits || {}, q = { ...l, ...(r.requests || {}) }; return !Object.keys(q).length ? 'BestEffort' : l.cpu && l.memory && q.cpu === l.cpu && q.memory === l.memory && qty(q.cpu) === qty(l.cpu) ? 'Guaranteed' : 'Burstable'; };
  const rzCache = (name, res, age) => ({ name, rs: name.split('-').slice(0, -1).join('-'), labels: { app: 'rate-cache' }, res: KG.cloneCluster(res), ready: true, status: 'Running', restarts: 0, age, ip: '10.244.2.71', node: 'gurukul-worker2', gen: 1, resized: false });
  function rzWin(c, kind) {
    const n = c.win++, pick = (a) => a[n % a.length];
    if (kind === 'down') return `checkout: 10s mein 0 rate calls (errors=${14 + n % 3})`;
    if (kind === 'edge') return 'checkout: 10s mein 283 rate calls, p50=10ms p99=26ms errors=19';
    if (kind === 'mid') return 'checkout: 10s mein 284 rate calls, p50=62ms p99=250ms';
    const [calls, p50, p99] = pick(kind === 'fast' ? RZ_FAST : RZ_SLOW);
    return `checkout: 10s mein ${calls} rate calls, p50=${p50}ms p99=${p99}ms`;
  }
  const rzTick = (c, kind, k = 3) => { for (let i = 0; i < k; i++) c.windows.push(rzWin(c, kind)); c.windows = c.windows.slice(-8); };
  // Restart (Recreate): purana Pod band → naya Pod 20 minute warm-up → checkout band. Har read ke saath waqt aage badhta hai.
  function rzRestart(c, spec) {
    const res = spec.containers[0].resources || {};
    c.windows.push(rzWin(c, rzFast(c) ? 'fast' : 'slow'), rzWin(c, 'edge')); rzTick(c, 'down', 2);
    c.outage = true; c.phase = 'term'; c.oldCache = c.cache;
    const hash = canon(res) === canon(KG.yaml.parse(rzSource).spec.template.spec.containers[0].resources) ? 'rate-cache-' + rsHash('rz' + c.restarts + c.rev).slice(0, 9) : 'rate-cache-7c9fb54986';
    c.next = { ...rzCache(hash + '-' + (hash === 'rate-cache-7c9fb54986' ? 'jsx87' : podSuffix(hash).slice(0, 5)), res, '8s'), ready: false };
    c.cache = null; rzRefresh(c);
  }
  function rzAdvance(c) {
    if (!c.phase) return;
    if (c.phase === 'term') { c.phase = 'warm'; c.warmLeft = 3; c.cache = c.next; c.oldCache = null; rzTick(c, 'down', 1); }
    else if (c.phase === 'warm' && --c.warmLeft > 0) rzTick(c, 'down', 1);
    else if (c.phase === 'warm') { c.phase = null; c.cache.ready = true; c.cache.age = '20m'; rzTick(c, rzFast(c) ? 'fast' : 'slow', 1); }
    rzRefresh(c);
  }
  function rzSync(c, verb) {
    if (verb === 'initial' || c.deleted) return;
    if (verb === 'restart') c.restarts++;
    const spec = podSpec(c.manifest), key = canon(spec) + '|' + c.restarts;
    if (key === c.liveKey) return;
    c.liveKey = key; c.rev++;
    rzRestart(c, spec);
  }
  const rzPods = c => [RZ_CHECKOUT, ...(c.oldCache ? [{ ...c.oldCache, status: 'Terminating' }] : []), ...(c.cache ? [c.cache] : [])]
    .map(p => p.side ? p : { ...p, ready: p.ready === true || (p.status === 'Terminating') ? '1/1' : p.ready === false ? '0/1' : p.ready }).sort((a, b) => a.name < b.name ? -1 : 1);
  const rzRefresh = c => { c.pods = rzPods(c); };
  const rzOK = c => !c.deleted && c.cache?.resized && rzFast(c) && !c.phase;
  const rzTip = c => c.outage && !c.tipped ? (c.tipped = true, '\nTip: Recreate ki wajah se purana Pod pehle band hua, aur naya Pod abhi cache bana raha hai. Prod mein checkout ~20 minute band. Yahi toh bachana tha: bina restart CPU badhao.') : '';
  const rzSeen = (s, out) => {
    const c = s.cluster;
    if (!c.cache?.resized && /rate-cache-\S+\s+20[01]m\s/.test(out)) record(s, 'throttle', out);
    if (/nr_throttled [1-9]/.test(out)) record(s, 'throttle', out);
    if (rzOK(c) && /p50=1\dms/.test(out)) record(s, 'done', out);
  };
  const rzTop = c => {
    const rows = [['NAME', 'CPU(cores)', 'MEMORY(bytes)'], [RZ_CHECKOUT.name, rzFast(c) ? '46m' : '23m', rzFast(c) ? '11Mi' : '10Mi']];
    if (c.cache) rows.push([c.cache.name, !c.cache.ready ? '3m' : rzFast(c) ? '314m' : Math.min(201, Math.round(qty(rzRes(c).limits?.cpu || '1') * 1000) + 1) + 'm', '12Mi']);
    const w = Math.max(...rows.map(r => r[0].length)) + 3;
    return rows.map(r => r[0].padEnd(w) + r[1].padEnd(13) + r[2].padEnd(16)).join('\n');
  };
  const rzLogCache = p => 'rate-cache: FX rates ka cache bana raha hoon (~20 minute)' + (p.ready ? '\nrate-cache: cache warm, 06:10:03 se requests le raha hoon' : '');
  const rzEvents = (c, p) => {
    const base = podEvents(p.name, p.node, podSpec(c.manifest), { age: p.age, started: p.age });
    if (p.ready === '0/1') base.push(['Warning', 'Unhealthy', '2s (x4 over 8s)', 'kubelet', 'spec.containers{cache}: Readiness probe failed: HTTP probe failed with statuscode: 503']);
    if (p.resized) {
      const j = JSON.stringify({ containers: [{ name: 'cache', resources: { limits: p.res.limits, requests: p.res.requests } }], generation: p.gen });
      base.push(['Normal', 'ResizeStarted', '4s', 'kubelet', 'Pod resize started: ' + j], ['Normal', 'ResizeCompleted', '4s', 'kubelet', 'Pod resize completed: ' + j]);
    }
    return base;
  };
  // Bina resize ke Pod resources badlo toh API ek diff bhi chhaapti hai (kind: "@@ -156,7 +156,7 @@ ... Resources").
  // Sirf CPU badlne ka diff jaana-pehchana hai; memory badle toh sirf pehli line.
  const rzDiff = (old, next) => {
    const L = r => ['   "Env": null,', '   "Resources": {', '    "Limits": {', `     "cpu": "${r.limits.cpu}",`, `     "memory": "${r.limits.memory}"`, '    },',
      '    "Requests": {', `     "cpu": "${r.requests.cpu}",`, `     "memory": "${r.requests.memory}"`, '    },', '    "Claims": null'];
    const a = L(old), b = L(next), ch = a.map((x, i) => x !== b[i] ? i : -1).filter(i => i >= 0);
    if (!ch.length || ch.some(i => i !== 3 && i !== 7)) return '';
    const lo = Math.max(0, ch[0] - 3), hi = ch[ch.length - 1] + 3, n = hi - lo + 1, out = [`@@ -${156 + lo},${n} +${156 + lo},${n} @@`];
    for (let i = lo; i <= hi; i++) out.push(...(ch.includes(i) ? ['-' + a[i], '+' + b[i]] : [' ' + a[i]]));
    return '\n' + out.join('\n');
  };
  const rzForbidden = (name, p, ctr, prefix = '') => {
    const next = KG.cloneCluster(p.res);
    for (const r of ['requests', 'limits']) Object.assign(next[r] ||= {}, ctr?.resources?.[r] || {});
    return prefix + `The Pod "${name}" is invalid: spec: Forbidden: pod updates may not change fields other than \`spec.containers[*].image\`,\`spec.initContainers[*].image\`,\`spec.activeDeadlineSeconds\`,\`spec.tolerations\` (only additions to existing tolerations),\`spec.terminationGracePeriodSeconds\` (allow it to be set to 1 if it was previously negative)` + rzDiff(p.res, next);
  };
  // kubectl patch pod ... --subresource resize (strategic merge, container naam se).
  function rzResize(s, name, args) {
    const c = s.cluster, p = c.cache && c.cache.name === name ? c.cache : null;
    const flag = (k, sh) => { const i = args.findIndex(x => x === k || x === sh); return i >= 0 ? args[i + 1] : args.find(x => x.startsWith(k + '='))?.split('=').slice(1).join('='); };
    if (!p) return c.oldCache?.name === name ? bad(`Error from server (NotFound): pods "${name}" not found`) : notFound('pods', name);
    const sub = flag('--subresource'), type = flag('--type') || 'strategic';
    let patch; try { patch = JSON.parse(flag('--patch', '-p')); } catch { return bad('error: unable to parse patch: invalid JSON'); }
    const ctrs = patch?.spec?.containers;
    if (sub !== 'resize') {
      const touches = JSON.stringify(patch).includes('resources');
      return touches ? bad(rzForbidden(name, p, (ctrs || [])[0]))
        : { unscripted: 'kubectl patch pod (resources ke bina)' };
    }
    if (type !== 'strategic') return '(simulator) resize ke liye default (strategic) patch use karo: containers ko naam se milata hai.';
    if (!Array.isArray(ctrs) || ctrs.some(x => x.name !== 'cache')) return '(simulator) container ka naam "cache" hai: {"spec":{"containers":[{"name":"cache","resources":{...}}]}}';
    const next = KG.cloneCluster(p.res);
    for (const r of ['requests', 'limits']) Object.assign(next[r] ||= {}, ctrs[0].resources?.[r] || {});
    for (const r of ['requests', 'limits']) for (const v of Object.values(next[r])) if (Number.isNaN(qty(v))) return bad('Error from server (BadRequest): Pod in version "v1" cannot be handled as a Pod: quantities must match the regular expression \'^([+-]?[0-9.]+)([eEinumkKMGTP]*[-+]?[0-9]*)$\'');
    for (const [res, lim] of Object.entries(next.limits)) { const req = next.requests[res]; if (req != null && qty(req) > qty(lim)) return bad(`The Pod "${name}" is invalid: spec.containers[0].resources.requests: Invalid value: "${req}": must be less than or equal to ${res} limit of ${lim}`); }
    if (rzQos(next) !== rzQos(p.res)) return bad(`The Pod "${name}" is invalid: spec: Invalid value: "${rzQos(p.res)}": Pod QOS Class may not change as a result of resizing`);
    if (qty(next.requests.cpu) > 8) return bad(`Error from server (Forbidden): pods "${name}" is forbidden: node didn't have enough allocatable resources: cpu, requested: ${Math.round(qty(next.requests.cpu) * 1000)}, allocatable: 8000`);
    if (qty(next.limits.memory) < qty(p.res.limits.memory) || qty(next.requests.memory) < qty(p.res.requests.memory)) return '(simulator) memory kam karna is mission mein record nahi kiya. Yahan dikkat CPU ki hai.';
    if (canon(next) === canon(p.res)) return `pod/${name} patched (no change)`;
    p.res = next; p.resized = true; p.gen++; rzRefresh(c); changed(s);
    rzTick(c, 'mid', 1); rzTick(c, rzFast(c) ? 'fast' : 'slow', 2);
    return `pod/${name} patched`;
  }
  const rzMission = controllerMission({
    file: rzFile, source: rzSource, nodeAge: '42d', fileDesc: 'rate-cache Deployment (licence aur warm-up upar likha hai)',
    strict: true, names: c => [...rzPods(c).map(p => p.name), RZ_RS, 'rate-cache', 'checkout', 'rate-cache-code'],
    strictTypes: 'pods?|po|deploy|deployments?|rs|replicasets?|svc|services?|all',
    cluster: (() => {
      const res = KG.yaml.parse(rzSource).spec.template.spec.containers[0].resources;
      const c = { restarts: 0, rev: 1, win: 0, outage: false, phase: null, oldCache: null, next: null, windows: [], cache: rzCache(RZ_POD, res, '6h') };
      c.liveKey = canon(KG.yaml.parse(rzSource).spec.template.spec) + '|0';
      rzTick(c, 'slow', 6); rzRefresh(c);
      return c;
    })(),
    sync: rzSync,
    status: c => { const r = c.cache?.ready ? 1 : 0; return { readyReplicas: r, availableReplicas: r, updatedReplicas: c.cache ? 1 : 0 }; },
    age: () => '210d',
    specFor: (c, p) => p.side ? p.spec : (() => { const sp = KG.cloneCluster(podSpec(c.manifest)); sp.containers[0].resources = KG.cloneCluster(p.res); return sp; })(),
    podOptions: (c, p) => p.side ? { owner: p.owner, events: [] } : { owner: 'ReplicaSet/' + p.rs, phase: 'Running', started: p.age === '6h' ? 'Wed, 09 Dec 2026 14:31:05 +0000' : 'Wed, 09 Dec 2026 20:31:40 +0000', events: p.status === 'Terminating' ? [] : rzEvents(c, p) },
    podStatus: (c, p) => p.side ? {} : { containerStatuses: [{ name: 'cache', ready: p.ready === '1/1', restartCount: 0, resources: KG.cloneCluster(p.res), started: true, state: { running: {} } }], qosClass: rzQos(p.res) },
    podEvidence: (s, out) => { rzAdvance(s.cluster); rzSeen(s, out); },
    precheck: (s, doc) => (doc.spec?.replicas ?? 1) !== 1 ? '(simulator) Vendor ka licence sirf ek connection deta hai: doosra Pod FX feed se jud hi nahi payega. replicas 1 hi rakho.' : '',
    reads: [
      rule('logs (?:deploy(?:ment)?/checkout|(?:pod/)?checkout-[\\w-]+)((?: --tail[ =]\\d+| --since[ =]\\w+| -f| --follow)*)', (s, m) => {
        const c = s.cluster; rzAdvance(c);
        const out = tailOf(['checkout: rate-cache ko har payment par call kar raha hoon', ...c.windows].join('\n'), m) + rzTip(c); rzSeen(s, out); return out;
      }),
      rule('logs (?:deploy(?:ment)?/rate-cache|(?:pod/)?(rate-cache-[a-z0-9]{9,10}-[a-z0-9]{5}))((?: --tail[ =]\\d+)*)', (s, m) => {
        const c = s.cluster, p = m[1] ? (c.cache?.name === m[1] ? c.cache : c.oldCache?.name === m[1] ? c.oldCache : null) : c.cache || c.oldCache;
        if (!p) return m[1] ? notFound('pods', m[1]) : bad('error: timed out waiting for the condition');
        return tailOf(rzLogCache(p), m);
      }),
      rule('top (?:pods?|po)', s => { rzAdvance(s.cluster); const out = rzTop(s.cluster); rzSeen(s, out); return out; }),
      remote('(?:(?:pod/)?rate-cache-[a-z0-9]{9,10}-[a-z0-9]{5}|deploy(?:ment)?/rate-cache)', 'cat /sys/fs/cgroup/(cpu\\.max|cpu\\.stat)', (s, m) => {
        const c = s.cluster; if (!c.cache) return bad('error: unable to upgrade connection: container not found ("cache")');
        if (m[1] === 'cpu.max') { const l = c.cache.res.limits?.cpu; return (l ? Math.round(qty(l) * 100000) : 'max') + ' 100000'; }
        if (c.cache.resized || c.outage) return { unscripted: 'cpu.stat (resize/restart ke baad)' };
        const out = 'usage_usec 82512345\nuser_usec 80312001\nsystem_usec 2200344\nnr_periods 414\nnr_throttled 369\nthrottled_usec 45310565'; rzSeen(s, out); return out;
      }),
      rule('get (?:rs|replicasets?(?:\\.apps)?)', s => { const c = s.cluster, live = c.cache?.rs || c.next?.rs;
        const sets = [...new Set([RZ_RS, live].filter(Boolean))].sort();
        return tbl([['NAME', 'DESIRED', 'CURRENT', 'READY', 'AGE'], ['checkout-6bbfb8b9bb', 1, 1, 1, '6h'], ...sets.map(n => { const on = n === live, r = on && c.cache?.ready ? 1 : 0; return [n, on ? 1 : 0, on && c.cache ? 1 : 0, r, n === RZ_RS ? '6h' : '8s']; })]); }),
      rule('get (?:svc|services?)(?:[ /]rate-cache)?', () => tbl([['NAME', 'TYPE', 'CLUSTER-IP', 'EXTERNAL-IP', 'PORT(S)', 'AGE'], ['rate-cache', 'ClusterIP', '10.96.41.207', '<none>', '80/TCP', '210d']])),
      rolloutView(dep, 'rate-cache', c => {
        if (c.phase) { if (c.phase === 'term') rzAdvance(c); c.warmLeft = 1; rzAdvance(c);
          return { lines: 'Waiting for deployment "rate-cache" rollout to finish: 0 of 1 updated replicas are available...\ndeployment "rate-cache" successfully rolled out\n(simulator) asli prod mein yeh ~20 minute ruka. Itni der checkout band raha.' }; }
        return { lines: 'deployment "rate-cache" successfully rolled out' };
      }),
    ],
    writes: () => [
      rule('patch (?:pods?|po)[ /](rate-cache-[\\w-]+) (.+)', (s, m) => rzResize(s, m[1], words(m[2]))),
      rule('set resources (?:pods?|po)[ /](rate-cache-[\\w-]+) (.+)', (s, m) => {
        const c = s.cluster; if (c.cache?.name !== m[1]) return notFound('pods', m[1]);
        const res = {}; for (const [, k, v] of m[2].matchAll(/--(limits|requests)[ =](\S+)/g)) res[k] = Object.fromEntries(v.split(',').map(x => x.split('=')));
        return bad(rzForbidden(m[1], c.cache, { resources: res }, 'error: failed to patch resources update to pod template ').replace('error: failed to patch resources update to pod template The Pod', 'error: failed to patch resources update to pod template Pod'));
      }),
      rule('delete (?:pods?|po)[ /](rate-cache-[\\w-]+)', (s, m) => {
        const c = s.cluster; if (c.cache?.name !== m[1]) return notFound('pods', m[1]);
        c.restarts++; c.liveKey = canon(podSpec(c.manifest)) + '|' + c.restarts; rzRestart(c, podSpec(c.manifest)); changed(s);
        return `pod "${m[1]}" deleted from payments namespace`;
      }),
    ],
    goal: 'Diwali sale chal rahi hai, aur checkout slow hai. rate-cache ko zyada CPU do, par Pod restart nahi hona chahiye: naya Pod 20 minute cache banata hai, aur tab tak checkout band. Saboot: checkout ke logs mein p50 phir ~10ms.',
    tasks: [seen('checkout slow kyun? rate-cache ka CPU use (kubectl top pods) uski limit se milao.', 'throttle'),
      after('Bina restart rate-cache ka CPU badhao. Saboot: checkout ke logs mein p50 ~10ms, aur Pod wahi (RESTARTS 0).', 'done', rzOK)],
    solution: ['kubectl get pods', 'kubectl logs deploy/checkout --tail=3', 'kubectl top pods', 'kubectl describe pod ' + RZ_POD, 'kubectl exec ' + RZ_POD + ' -- cat /sys/fs/cgroup/cpu.stat', 'cat rate-cache.yaml',
      'kubectl patch pod ' + RZ_POD + ' --subresource resize -p \'{"spec":{"containers":[{"name":"cache","resources":{"requests":{"cpu":"500m"},"limits":{"cpu":"1"}}}]}}\'',
      'kubectl get pods', 'kubectl describe pod ' + RZ_POD, 'kubectl logs deploy/checkout --tail=2'],
    why: ['rate-cache ka ek Pod, Running, 6 ghante se. Koi restart nahi.',
      'checkout: p50 ~150ms. Normal 10ms hota hai.',
      'rate-cache 201m CPU le raha hai. Ab limit dekho.',
      'Limits: cpu 200m. Pod apni had par atka hai.',
      'nr_throttled 369 / nr_periods 414: 10 mein se 9 baar CPU ki had ne Pod ko roka (throttling).',
      'Deployment mein limit 200m, aur strategy Recreate. File se badla toh naya Pod banega: 20 minute warm-up.',
      'Kubernetes 1.33+ mein Pod ka CPU bina restart badal sakte ho: resize subresource. Requests 500m, limit 1.',
      'Wahi Pod, RESTARTS 0.',
      'Limits cpu 1. Events: ResizeStarted aur ResizeCompleted.',
      'p50 10ms. Sale bach gayi.'],
    hints: ['kubectl top pods mein rate-cache ka CPU, aur describe pod mein uski Limits. Dono milao. Phir file ke upar padho: restart kitna mehenga hai?',
      'Pod ka spec seedha patch nahi hota, par resources ke liye ek alag raasta hai: kubectl patch pod <naam> --subresource resize -p \'{"spec":{"containers":[{"name":"cache","resources":{...}}]}}\'. QoS (Burstable) wahi rakho.'],
    cause: 'rate-cache ka CPU limit 200m hai. Sale mein load badha, aur Pod har 100ms mein sirf 20ms CPU le paaya: baaki waqt Linux ne use roka (throttling). checkout ka p50 10ms se 150ms ho gaya. Deployment badalna sahi lagta hai, par strategy Recreate hai: purana Pod band, naya Pod 20 minute cache banata hai. Sale ke beech yeh outage hota.',
    successText: 'rate-cache ko bina restart 1 CPU mil gaya, aur checkout phir 10ms par hai.<br>Agli baar: resize sirf is Pod ko badalta hai, Deployment ko nahi. Agla rollout phir 200m laayega. Maintenance window mein file mein bhi likho aur apply karo. Aur limit itni tight mat rakho ki sale ka load us par atke.',
  });
  // ───────────────────────── 44. inc-etp-local ─────────────────────────
  const etFile = 'pay-gw.yaml';
  const etSource = `# pay-gw: bank partner (NovaBank) ki payments yahan aati hain.
# Bank ka load balancer dono workers par NodePort 30480 bhejta hai (round-robin, health check nahi).
# Fraud check bank ka asli IP dekhta hai (BANK_IP). Isliye Service pay-gw: externalTrafficPolicy Local
# (Local = node sirf apne Pods ko bhejta hai, aur client ka IP nahi badalta).
apiVersion: apps/v1
kind: Deployment
metadata:
  name: pay-gw
  namespace: payments
spec:
  replicas: 2
  selector:
    matchLabels:
      app: pay-gw
  template:
    metadata:
      labels:
        app: pay-gw
    spec:
      containers:
      - name: gw
        image: python:3.12-alpine
        command: ["python", "-u", "/app/server.py"]
        env:
        - name: BANK_IP
          value: "172.18.0.2"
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
          mountPath: /app
      volumes:
      - name: code
        configMap:
          name: pay-gw-code
`;
  /* kind cap-b11 out-etp / out-etp2 / out-etp3 (iptables kube-proxy): dono Pods worker par → worker2 par "has no local endpoints" DROP,
     bank ke LB ko har doosri request par curl exit 28 (2s timeout). eTP Cluster: sab 200, par client IP 10.244.1.1 / 172.18.0.4 (fraud fail).
     Required anti-affinity / DoNotSchedule spread + matchLabelKeys [pod-template-hash] → 1+1. Bina matchLabelKeys (maxSurge 1) → rollout atka (Pending).
     Atke rollout par matchLabelKeys jodna → phir bhi atka; rollout undo → wapas dono worker par. maxSurge 0 + anti-affinity → 1+1 (restart mein 1 timeout).
     preferred anti-affinity → dono worker2 par. Bina rule: restart / ek Pod delete → is baar baat gaye (kismat). scale 4 → 2+2, wapas 2 → dono worker. */
  const ET_W = ['gurukul-worker', 'gurukul-worker2'], ET_NIP = { 'gurukul-worker': '172.18.0.3', 'gurukul-worker2': '172.18.0.4' };
  const ET_RS0 = 'pay-gw-7bbc8fd479';
  const ET_LB = { name: 'bank-lb', side: true, owner: null, labels: { run: 'bank-lb' }, ready: '1/1', status: 'Running', restarts: 0, age: '9h', ip: '172.18.0.2', node: 'gurukul-control-plane',
    spec: { hostNetwork: true, nodeName: 'gurukul-control-plane', tolerations: [{ operator: 'Exists' }], containers: [{ name: 'lb', image: 'curlimages/curl:8.11.1', command: ['sh', '-c', '/lb/loop.sh'] }] } };
  function etRules(spec) {
    // review b10/b11: matchExpressions (app In [pay-gw]) bhi utna hi sahi hai jitna matchLabels.
    const aa = spec.affinity?.podAntiAffinity, ok = t => t?.topologyKey === 'kubernetes.io/hostname' && KG.incidentKit.selectorMatches(t?.labelSelector, { app: 'pay-gw' })
      && !KG.incidentKit.selectorMatches(t?.labelSelector, { app: 'pay-gw-x' });
    const keys = t => (t?.matchLabelKeys || []).includes('pod-template-hash');
    const hardAA = (aa?.requiredDuringSchedulingIgnoredDuringExecution || []).filter(ok);
    const soft = (aa?.preferredDuringSchedulingIgnoredDuringExecution || []).some(x => ok(x.podAffinityTerm));
    const spread = (spec.topologySpreadConstraints || []).filter(t => ok(t) && t.whenUnsatisfiable === 'DoNotSchedule' && t.maxSkew === 1);
    const hard = hardAA.length ? 'aa' : spread.length ? 'spread' : null;
    return { hard, keys: hard === 'aa' ? hardAA.every(keys) : hard === 'spread' ? spread.every(keys) : false, soft };
  }
  const etStrategy = d => ({ surge: d.spec.strategy?.rollingUpdate?.maxSurge ?? '25%', unavail: d.spec.strategy?.rollingUpdate?.maxUnavailable ?? '25%' });
  const etNoSurge = d => { const s = etStrategy(d); return (s.surge === 0 || s.surge === '0%') && (s.unavail === 1 || s.unavail === '50%'); };
  const ET_IP = { 'gurukul-worker': n => '10.244.1.' + (150 + n % 90), 'gurukul-worker2': n => '10.244.2.' + (160 + n % 90) };
  const etPod = (c, rs, node, sfx, age, status = 'Running') => ({ name: rs + '-' + (sfx || podSuffix(rs + '/' + (c.n++)).slice(0, 5)), rs, labels: { app: 'pay-gw' },
    ready: status === 'Running' ? '1/1' : '0/1', status, restarts: 0, age, node: status === 'Pending' ? '<none>' : node, ip: status === 'Pending' ? '<none>' : ET_IP[node](c.n++) });
  const etApi = c => c.pods.filter(p => !p.side);
  const etServing = c => ET_W.filter(n => etApi(c).some(p => p.node === n && p.status === 'Running'));
  const etSort = c => c.pods.sort((a, b) => (a.side ? 0 : 1) - (b.side ? 0 : 1) || (a.name < b.name ? -1 : 1));
  // Naya template / restart: kind par dekhe nateeje ke hisaab se Pods ki jagah.
  function etRoll(c, rs) {
    const d = c.manifest, r = etRules(podSpec(d)), want = d.spec.replicas ?? 1, prevSpread = etServing(c).length === 2;
    c.deadlock = null; c.blip = 0;
    if (c.stuckOld && !r.hard) {
      // Bina rule wala template: purane Pod ka rule worker2 rokta hai, toh naye Pods worker par (kind: rollout undo jaisa).
      const other = ET_W.find(n => n !== c.stuckOld.node); c.stuckOld = null; c.lucky = true;
      c.pods = [ET_LB, ...Array.from({ length: want }, () => etPod(c, rs, other, null, '25s'))]; etSort(c); return;
    }
    if (c.stuckOld) {
      // Atke rollout par naya template: purana Pod (bina matchLabelKeys wala rule) ek node par baitha hai, aur woh naye Pods ko rokta hai.
      const keep = c.stuckOld, other = ET_W.find(n => n !== keep.node);
      if (rs === keep.rs) {
        // undo se wapas usi atke version par.
        c.pods = [ET_LB, keep, ...etApi(c).filter(p => p !== keep && p.status === 'Running' && p.node === other).slice(0, 1), etPod(c, rs, null, null, '20s', 'Pending')];
        c.deadlock = { msg: r.hard, reason: 'self' }; etSort(c); return;
      }
      c.pods = [ET_LB, keep, etPod(c, rs, other, null, '2m'), etPod(c, rs, null, null, '119s', 'Pending')];
      c.deadlock = { msg: r.hard === 'spread' ? 'spread' : 'aa', reason: 'old' }; etSort(c); return;
    }
    if (r.hard && !r.keys && !etNoSurge(d)) {
      // Deadlock: naya Pod 1 worker2 par, Pod 2 Pending; purana ek Pod worker par.
      // Naya Pod sirf us node par ja sakta hai jahan koi pay-gw nahi. Dono par purane hon toh naya seedha Pending.
      const old = etApi(c).filter(p => p.status === 'Running'), free = ET_W.find(n => !old.some(p => p.node === n));
      if (!free) { c.pods = [ET_LB, ...old, etPod(c, rs, null, null, '24s', 'Pending')]; c.deadlock = { msg: r.hard, reason: 'self', none: true }; etSort(c); return; }
      const fresh = etPod(c, rs, free, null, '25s'), keepOld = old.find(p => p.node !== free) || old[0];
      c.pods = [ET_LB, { ...keepOld }, fresh, etPod(c, rs, null, null, '24s', 'Pending')];
      c.deadlock = { msg: r.hard, reason: 'self' }; c.stuckOld = fresh; etSort(c); return;
    }
    let nodes;
    if (r.hard) { nodes = want <= 2 ? ET_W.slice(0, want) : r.hard === 'aa' ? [...ET_W, ...Array(want - 2).fill(null)] : Array.from({ length: want }, (_, i) => ET_W[i % 2]); if (!r.keys) c.blip = 1; }
    else if (r.soft) nodes = Array(want).fill('gurukul-worker2');
    else nodes = Array.from({ length: want }, (_, i) => ET_W[(i + 1) % 2]);
    c.pods = [ET_LB, ...nodes.map(n => n ? etPod(c, rs, n, null, '20s') : etPod(c, rs, null, null, '20s', 'Pending'))];
    c.lucky = !r.hard; etSort(c);
  }
  function etSync(c, verb) {
    if (verb === 'initial' || c.deleted) return;
    if (verb === 'restart') c.restarts++;
    const spec = podSpec(c.manifest), key = canon(spec) + '|' + c.restarts, want = c.manifest.spec.replicas ?? 1;
    if (key === c.liveKey) {
      // Sirf replicas badle.
      const api = etApi(c).filter(p => p.status !== 'Pending'), r = etRules(spec);
      if (want > api.length) {
        const add = []; for (let i = api.length; i < want; i++) {
          const count = n => [...api, ...add].filter(p => p.node === n).length, n = count('gurukul-worker2') <= count('gurukul-worker') ? 'gurukul-worker2' : 'gurukul-worker';
          add.push(r.hard === 'aa' && count(n) ? etPod(c, c.live, null, null, '2s', 'Pending') : etPod(c, c.live, n, null, '2s'));
        }
        c.pods = [ET_LB, ...api, ...add];
      } else c.pods = [ET_LB, ...[...api].sort((a, b) => (a.age === '2s') - (b.age === '2s')).slice(0, want)];
      etSort(c); return;
    }
    c.history.push({ key: c.liveKey, spec: c.liveSpec, rs: c.live });
    c.liveKey = key; c.liveSpec = KG.cloneCluster(spec); c.rev++;
    c.live = 'pay-gw-' + rsHash(key).slice(0, 10);
    etRoll(c, c.live);
  }
  const etOK = c => {
    if (c.deleted || c.deadlock || c.etp !== 'Local') return false;
    const d = c.manifest, r = etRules(podSpec(d));
    return !!r.hard && (r.keys || etNoSurge(d)) && etServing(c).length === 2 && etApi(c).every(p => p.status === 'Running' && p.rs === c.live);
  };
  // Bank ke LB ka nazariya: har request ek worker par (round-robin). Local: us node par Ready Pod chahiye.
  function etWindow(c) {
    const lines = [], serving = etServing(c);
    for (let i = 0; i < 4; i++) {
      const node = ET_W[i % 2], ip = ET_NIP[node], t = c.clock; c.clock += 1.5;
      const hh = n => String(Math.floor(n)).padStart(2, '0'), ts = `06:${hh(12 + Math.floor(t / 60) % 48)}:${hh(t % 60)}`;
      const pods = etApi(c).filter(p => p.status === 'Running' && (c.etp === 'Cluster' || p.node === node));
      if (c.etp === 'Local' && !serving.includes(node)) { lines.push(`${ts} ${ip}:30480 -> TIMEOUT 2.00${2 + i % 3}s (curl exit 28)`); continue; }
      const p = pods[(c.hits++) % pods.length];
      lines.push(`${ts} ${ip}:30480 -> 200 in 0.00${1 + i % 3}s (${p.name})`);
      p.log = [...(p.log || []), `${ts} /pay client=${c.etp === 'Local' ? '172.18.0.2' : p.node === node ? '10.244.' + (node === 'gurukul-worker' ? 1 : 2) + '.1' : ip} (${c.etp === 'Local' ? 'ok' : 'FRAUD-CHECK FAIL: anjaan IP'})`].slice(-6);
    }
    return lines;
  }
  const etLbLogs = (c, k = 2) => { for (let i = 0; i < k; i++) c.lb.push(...etWindow(c)); c.lb = c.lb.slice(-12); return c.lb; };
  const etTip = c => {
    if (c.deleted) return '';
    if (c.etp === 'Cluster') return '\nTip: ab har request 200, par pay-gw ko bank ka IP nahi dikhta (fraud check fail). Local wapas karo, aur Pods ko dono nodes par rakho.';
    if (c.deadlock) return c.deadlock.reason === 'old' ? `\nTip: ${c.stuckOld.node.replace('gurukul-', '')} par ek Pod purane rule (bina matchLabelKeys) ke saath baitha hai, aur woh naye Pods ko bhi rokta hai. Pehle rule hata kar apply karo. Woh Pod chala jaaye, tab rule + matchLabelKeys lagao.`
      : '\nTip: naya Pod Pending: "didn\'t match pod anti-affinity rules". Naya Pod purane Pods se bhi door bhaagta hai, aur purane tab tak nahi hatenge jab tak naye Ready na hon. Nikalne ke liye: kubectl rollout undo, phir rule + matchLabelKeys.';
    const r = etRules(podSpec(c.manifest));
    if (r.soft && !r.hard) return '\nTip: preferred sirf "koshish" hai. Rollout ke beech dono Pods ek hi node par aa gaye.';
    if (c.lucky && etServing(c).length === 2) return '\nTip: is baar Pods baat gaye, par koi rule nahi. Agli maintenance (drain) ke baad phir dono ek node par aa sakte hain.';
    if (r.hard && !r.keys && etNoSurge(c.manifest) && c.blip) return '\nTip: chal gaya. Par maxSurge 0 = rollout mein pehle ek Pod band, toh us node par kuch second bank ki request timeout (kind par 1 timeout dekha).';
    return '';
  };
  const etSeen = (s, out) => {
    const c = s.cluster;
    if (/External Traffic Policy:\s+Local|externalTrafficPolicy: Local/.test(out)) c.sawEtp = true;
    if (/pay-gw-\S+\s+1\/1\s+Running\s+\d+\s+\S+\s+\S+\s+gurukul-worker\s/.test(out) && etServing(c).length === 1) c.sawNode = true;
    if (c.sawEtp && c.sawNode) record(s, 'why', out);
    if (etOK(c) && /172\.18\.0\.4:30480 -> 200/.test(out) && /172\.18\.0\.3:30480 -> 200/.test(out) && !/TIMEOUT/.test(out.split('\n').slice(-4).join('\n'))) record(s, 'done', out);
  };
  const etSvcYaml = c => format({ apiVersion: 'v1', kind: 'Service', metadata: { name: 'pay-gw', namespace: 'payments' },
    spec: { clusterIP: '10.96.189.217', clusterIPs: ['10.96.189.217'], externalTrafficPolicy: c.etp, internalTrafficPolicy: 'Cluster', ipFamilies: ['IPv4'], ipFamilyPolicy: 'SingleStack',
      ports: [{ nodePort: 30480, port: 80, protocol: 'TCP', targetPort: 'http' }], selector: { app: 'pay-gw' }, sessionAffinity: 'None', type: 'NodePort' }, status: { loadBalancer: {} } });
  const etEps = c => etApi(c).filter(p => p.status === 'Running').map(p => p.ip);
  const etSched = c => c.deadlock?.msg === 'spread'
    ? "0/3 nodes are available: 1 node(s) had untolerated taint(s), 2 node(s) didn't match pod topology spread constraints. preemption: 0/3 nodes are available: 1 Preemption is not helpful for scheduling, 2 No preemption victims found for incoming pod."
    : "0/3 nodes are available: 1 node(s) had untolerated taint(s), 2 node(s) didn't match pod anti-affinity rules. preemption: 0/3 nodes are available: 1 Preemption is not helpful for scheduling, 2 No preemption victims found for incoming pod.";
  const etMission = controllerMission({
    file: etFile, source: etSource, nodeAge: '42d', fileDesc: 'pay-gw Deployment (bank ka raasta upar likha hai)',
    strict: true, names: c => [...c.pods.map(p => p.name), ...[ET_RS0, c.live].filter(Boolean), 'pay-gw', 'bank-lb', 'pay-gw-code'],
    strictTypes: 'pods?|po|deploy|deployments?|rs|replicasets?|svc|services?|endpoints|ep|endpointslices?|nodes?|no|all',
    cluster: (() => {
      const c = { n: 0, restarts: 0, rev: 1, etp: 'Local', clock: 1, hits: 0, history: [], lb: [], live: ET_RS0, deadlock: null, stuckOld: null, lucky: false };
      const spec = KG.yaml.parse(etSource).spec.template.spec; c.liveSpec = spec; c.liveKey = canon(spec) + '|0';
      c.pods = [ET_LB, etPod(c, ET_RS0, 'gurukul-worker', 'h2g7l', '9h'), etPod(c, ET_RS0, 'gurukul-worker', 'qwgnh', '9h')];
      c.pods[1].ip = '10.244.1.148'; c.pods[2].ip = '10.244.1.147'; etSort(c); etLbLogs(c, 2);
      return c;
    })(),
    sync: etSync,
    status: c => { const run = etApi(c).filter(p => p.status === 'Running').length, upd = etApi(c).filter(p => p.rs === c.live).length; return { readyReplicas: Math.min(run, 9), availableReplicas: run, updatedReplicas: upd }; },
    age: () => '210d',
    specFor: (c, p) => p.side ? p.spec : (p.rs === c.live ? podSpec(c.manifest) : (c.history.find(h => h.rs === p.rs) || {}).spec || podSpec(c.manifest)),
    podOptions: (c, p) => p.side ? { owner: null, events: [] } : p.status === 'Pending' ? { unscheduled: true, owner: 'ReplicaSet/' + p.rs, events: [['Warning', 'FailedScheduling', '29s', 'default-scheduler', etSched(c)]] }
      : { owner: 'ReplicaSet/' + p.rs, phase: 'Running', events: /h$/.test(p.age) ? [] : podEvents(p.name, p.node, podSpec(c.manifest), { age: p.age, started: p.age }) },
    podEvidence: etSeen,
    reads: [
      rule('logs (?:pod/)?bank-lb((?: --tail[ =]\\d+| --since[ =]\\w+)*)', (s, m) => {
        const c = s.cluster, out = tailOf(etLbLogs(c, 1).join('\n'), m) + etTip(c); etSeen(s, out); return out;
      }),
      rule('logs (?:(?:pod/)?(pay-gw-[a-z0-9]{9,10}-[a-z0-9]{5})|deploy(?:ment)?/pay-gw)((?: --tail[ =]\\d+)*)', (s, m) => {
        const c = s.cluster, run = etApi(c).filter(p => p.status === 'Running'), p = m[1] ? etApi(c).find(x => x.name === m[1]) : run[0];
        if (!p) return notFound('pods', m[1]);
        if (p.status === 'Pending') return bad(`Error from server (BadRequest): container "gw" in pod "${p.name}" is waiting to start: ContainerCreating`);
        const out = (m[1] ? '' : `Found ${run.length} pods, using pod/${p.name}\n`) + tailOf(['pay-gw start: port 8080, bank ka IP 172.18.0.2', ...(p.log || [])].join('\n'), m);
        etSeen(s, out); return out;
      }),
      rule('get (?:svc|services?)(?:[ /]pay-gw)?( -o wide)?', (s, m) => tbl([['NAME', 'TYPE', 'CLUSTER-IP', 'EXTERNAL-IP', 'PORT(S)', 'AGE', ...(m[1] ? ['SELECTOR'] : [])], ['pay-gw', 'NodePort', '10.96.189.217', '<none>', '80:30480/TCP', '210d', ...(m[1] ? ['app=pay-gw'] : [])]])),
      rule('get (?:svc|services?)[ /]pay-gw -o yaml', s => { const out = etSvcYaml(s.cluster); etSeen(s, out); return out; }),
      rule('describe (?:svc|services?)[ /]pay-gw', s => { const c = s.cluster, ep = etEps(c);
        const out = [['Name:', 'pay-gw'], ['Namespace:', 'payments'], ['Labels:', '<none>'], ['Annotations:', '<none>'], ['Selector:', 'app=pay-gw'], ['Type:', 'NodePort'],
          ['IP Family Policy:', 'SingleStack'], ['IP Families:', 'IPv4'], ['IP:', '10.96.189.217'], ['IPs:', '10.96.189.217'], ['Port:', '<unset>  80/TCP'], ['TargetPort:', 'http/TCP'],
          ['NodePort:', '<unset>  30480/TCP'], ['Endpoints:', ep.map(x => x + ':8080').join(',')], ['Session Affinity:', 'None'], ['External Traffic Policy:', c.etp], ['Internal Traffic Policy:', 'Cluster'], ['Events:', '<none>']]
          .map(([k, v]) => k.padEnd(26) + v).join('\n'); etSeen(s, out); return out; }),
      rule('get endpointslices?(?:\\.discovery\\.k8s\\.io)?', s => tbl([['NAME', 'ADDRESSTYPE', 'PORTS', 'ENDPOINTS', 'AGE'], ['pay-gw-mhwqz', 'IPv4', '8080', etEps(s.cluster).join(','), '210d']])),
      rule('get (?:endpoints|ep)(?:[ /]pay-gw)?', s => 'Warning: v1 Endpoints is deprecated in v1.33+; use discovery.k8s.io/v1 EndpointSlice\n' + tbl([['NAME', 'ENDPOINTS', 'AGE'], ['pay-gw', etEps(s.cluster).slice().sort().map(x => x + ':8080').join(','), '210d']])),
      rule('get (?:rs|replicasets?(?:\\.apps)?)', s => { const c = s.cluster, names = [...new Set([ET_RS0, ...c.history.map(h => h.rs), c.live])].sort();
        return tbl([['NAME', 'DESIRED', 'CURRENT', 'READY', 'AGE'], ...names.map(n => { const ps = etApi(c).filter(p => p.rs === n), r = ps.filter(p => p.status === 'Running').length; return [n, ps.length, ps.length, r, n === ET_RS0 ? '210d' : '1m']; })]); }),
      remote('(?:pod/)?bank-lb', 'curl((?: -[sSv]+| -m \\d+)*) (?:http://)?(172\\.18\\.0\\.[34]):30480(?:/pay)?', (s, m) => {
        const c = s.cluster, node = m[2] === '172.18.0.3' ? 'gurukul-worker' : 'gurukul-worker2';
        if (c.etp === 'Local' && !etServing(c).includes(node)) return bad(/v/.test(m[1] || '') ? `*   Trying ${m[2]}:30480...\n* Connection timed out after 2002 milliseconds\n* closing connection #0\ncommand terminated with exit code 28`
          : (/s/.test(m[1] || '') && !/S/.test(m[1] || '') ? '' : 'curl: (28) Connection timed out after 2001 milliseconds\n') + 'command terminated with exit code 28');
        const pods = etApi(c).filter(p => p.status === 'Running' && (c.etp === 'Cluster' || p.node === node));
        return pods[(c.hits++) % pods.length].name;
      }),
      rolloutView(dep, 'pay-gw', c => c.deadlock ? { blocked: true, lines: (c.deadlock.none ? 'Waiting for deployment "pay-gw" rollout to finish: 1 out of 2 new replicas have been updated...' : 'Waiting for deployment "pay-gw" rollout to finish: 1 old replicas are pending termination...') + etTip(c) }
        : etApi(c).some(p => p.status === 'Pending') ? { blocked: true, lines: `Waiting for deployment "pay-gw" rollout to finish: ${etApi(c).filter(p => p.status === 'Running').length} of ${c.manifest.spec.replicas} updated replicas are available...` }
        : { lines: 'deployment "pay-gw" successfully rolled out' + etTip(c) }),
    ],
    writes: install => [
      rule('patch (?:svc|services?)[ /]pay-gw (.+)', (s, m) => {
        const t = (m[1].match(/"externalTrafficPolicy"\s*:\s*"(\w+)"/) || [])[1];
        if (!t) return { unscripted: 'kubectl patch svc (externalTrafficPolicy ke alawa)' };
        if (!['Cluster', 'Local'].includes(t)) return bad(`The Service "pay-gw" is invalid: spec.externalTrafficPolicy: Unsupported value: "${t}": supported values: "Cluster", "Local"`);
        if (t === s.cluster.etp) return 'service/pay-gw patched (no change)';
        s.cluster.etp = t; s.cluster.lb = []; changed(s); return 'service/pay-gw patched';
      }),
      rule('rollout undo ' + dep + '[ /]pay-gw', s => {
        // undo = pichhli revision; dobara undo = wapas (kubectl dono ke beech jhoolta hai).
        const c = s.cluster, prev = c.history.pop(); if (!prev) return bad('error: no rollout history found for deployment "pay-gw"');
        c.history.push({ key: c.liveKey, spec: c.liveSpec, rs: c.live });
        const d = KG.cloneCluster(c.manifest); d.spec.template.spec = KG.cloneCluster(prev.spec); c.manifest = d;
        c.liveKey = prev.key; c.liveSpec = prev.spec; c.live = prev.rs; c.deadlock = null; c.rev++;
        etRoll(c, prev.rs);
        changed(s);
        return KG.incidentKit.undoWarn('deployments', 'pay-gw') + '\ndeployment.apps/pay-gw rolled back';
      }),
      rule('delete (?:pods?|po)[ /](pay-gw-[\\w-]+)', (s, m) => {
        const c = s.cluster, p = etApi(c).find(x => x.name === m[1]);
        if (!p) return notFound('pods', m[1]);
        if (c.deadlock) return { unscripted: 'atke rollout mein kubectl delete pod' };
        const others = etApi(c).filter(x => x !== p && x.status === 'Running'), r = etRules(podSpec(c.manifest));
        const node = r.soft && !r.hard ? 'gurukul-worker2' : ET_W.find(n => !others.some(x => x.node === n)) || 'gurukul-worker2';
        c.pods = [ET_LB, ...etApi(c).filter(x => x !== p), etPod(c, p.rs, node, p.name === 'pay-gw-7bbc8fd479-h2g7l' ? 'x8fck' : null, '6s')];
        c.lucky = !r.hard; c.lb = []; etSort(c); changed(s);
        return `pod "${m[1]}" deleted from payments namespace`;
      }),
    ],
    goal: 'NovaBank ki aadhi payments 2 second mein timeout ho rahi hain. Fraud check ke liye bank ka asli IP chahiye, isliye Service Local hi rahe. Pods ko aisa rule do ki har worker par ek Pod rahe, aaj bhi aur agle drain ke baad bhi. Saboot: bank-lb ke logs mein dono workers (172.18.0.3 aur 172.18.0.4) par 200. File pay-gw.yaml hai.',
    tasks: [seen('Aadhi requests kyun? Pods kis node par hain (get pods -o wide), aur Service ki traffic policy kya hai (describe svc)?', 'why'),
      after('Rule ke saath Pods dono workers par. Saboot: bank-lb ke logs mein dono IPs par 200, koi TIMEOUT nahi.', 'done', etOK)],
    solution: ['kubectl logs bank-lb --tail=4', 'kubectl get pods -o wide', 'kubectl describe svc pay-gw', 'kubectl logs deploy/pay-gw --tail=2', 'cat pay-gw.yaml',
      edit(etFile, '    spec:\n      containers:\n', '    spec:\n      affinity:\n        podAntiAffinity:\n          requiredDuringSchedulingIgnoredDuringExecution:\n          - labelSelector:\n              matchLabels:\n                app: pay-gw\n            matchLabelKeys:\n            - pod-template-hash\n            topologyKey: kubernetes.io/hostname\n      containers:\n'),
      'kubectl apply -f pay-gw.yaml', 'kubectl rollout status deploy/pay-gw', 'kubectl get pods -o wide', 'kubectl logs bank-lb --tail=4'],
    why: ['Har doosri request (172.18.0.4 = worker2) TIMEOUT. worker (172.18.0.3) par 200.',
      'Dono pay-gw Pods worker par. worker2 par ek bhi nahi: kal raat ke maintenance mein worker2 cordon tha (cordon = us node par naye Pods nahi aate). Usi waqt pay-gw deploy hua, toh dono naye Pods worker par hi bane, aur wahi reh gaye.',
      'External Traffic Policy: Local. Local = node sirf apne Pods ko bhejta hai. worker2 par Pod nahi, toh kube-proxy packet gira deta hai (DROP).',
      'Jo request pahunchi, usme client=172.18.0.2 (bank ka IP), ok. Local isi ke liye hai.',
      'File mein Pods ki jagah ka koi rule nahi. Scheduler jahan jagah dekhe, wahan rakhta hai.',
      'Required anti-affinity: ek node par ek hi pay-gw. matchLabelKeys pod-template-hash: rule sirf usi version ke Pods par lage. Iske bina naya Pod purane Pods se bhi door bhaagta, aur rollout atak jaata.',
      'Apply: naye Pods, rule ke saath.',
      'Rollout poora.',
      'Ek Pod worker par, ek worker2 par.',
      'Ab dono IPs par 200. Bank ka IP bhi wahi (Local), fraud check theek.'],
    hints: ['bank-lb ke logs mein kaunsa IP TIMEOUT de raha hai? get pods -o wide mein us node par pay-gw hai? Phir describe svc: External Traffic Policy kya hai?',
      'Local mein har node ko apna Pod chahiye. Template mein required podAntiAffinity (topologyKey kubernetes.io/hostname) lagao. matchLabelKeys: [pod-template-hash] mat bhoolna, warna rollout atak jaayega.'],
    cause: 'pay-gw Service externalTrafficPolicy Local hai: bank ka IP bachta hai, par har node sirf apne Pods ko traffic bhejta hai. Kal raat worker2 ka maintenance hua: worker2 cordon tha (naye Pods wahan nahi jaate), aur usi waqt pay-gw deploy hua: dono Pods worker par bane. Uncordon ke baad bhi Pods wahi rahe, kyunki koi rule nahi tha. Bank ka LB dono workers ko round-robin bhejta hai, aur worker2 par aayi har request kube-proxy ne gira di (no local endpoints). Isliye aadhi payments timeout.',
    successText: 'Ab har worker par ek pay-gw hai, aur rule ke saath: agla drain bhi dono Pods ek node par nahi rakhega. Bank ka IP bhi bacha.<br>Agli baar: externalTrafficPolicy Local ka matlab hai "har node ko apna Pod chahiye". Saath mein anti-affinity ya topology spread rakho, aur matchLabelKeys pod-template-hash, taaki rollout na atke. LB ho toh uska health check bhi (healthCheckNodePort).',
  });

  KG.registerLevels('incidents', [
    level({
      start: './setup.sh', id: 'inc-secret-fsgroup', dir: '60-secret-fsgroup', icon: '🔏', title: 'Audit paas, signer fail', badge: 'Secret + fsGroup', mission: fsMission,
      story: 'Kal raat 11 baje security audit (SEC-212) ka change gaya: signer ab root user se nahi chalega. 11:05 se har payment "signature service down" de raha hai. signer ke dono Pods crash. Change wapas lo toh audit fail, aur audit ki aakhri tareekh kal subah hai.',
      tools: '<b>Secret volume</b> ki files ka owner hamesha root (uid 0) hota hai. <b>defaultMode</b> = files ka mode (0400 = sirf owner padhe). <b>fsGroup</b> = Pod ka ek group; kubelet volume ki files ka group isse badal deta hai. <code>kubectl logs</code>, <code>cat signer.yaml</code>, aur theek hone par <code>kubectl exec deploy/signer -- id</code>.',
      objectives: ['Logs se pakdo ki dikkat file permission ki hai, code ki nahi.', 'Audit ki settings rakhte hue signer ko key padhne do, bina key ko sabke liye khole.'],
      success: ['Main bata sakta hoon ki root se non-root jaane par Secret padhna kyun toot-ta hai.', 'Main fsGroup se volume ki files ka group theek kar sakta hoon.'],
      first: [
        question('Logs mein <code>PermissionError: /etc/tls/tls.key</code>. Secret aur code kal se nahi badle. Sabse pehle kya shak?', ['Secret ki key kharab hai, isliye padhte hi error aata hai', 'Process ka user badla, file ka owner abhi bhi root', 'Volume mount ka path galat hai, file wahan hai hi nahi'], 1,
          ['Key galat hoti toh file khulti, phir parse mein error aata. Yahan file khul hi nahi rahi.', 'Haan. Pehle signer root tha. Ab uid 10001 hai, aur 0400 file sirf owner (root) padh sakta hai.', 'Path galat hota toh "No such file" aata, Permission denied nahi.']),
        question('<code>defaultMode: 0400</code> aur file ka owner root. uid 10001 wala process kya kar sakta hai?', ['Padh sakta hai, kyunki file usi ke Pod mein mount hai', 'Kuch nahi: na owner, na group, aur others ko 0', 'Sirf tab padh sakta hai jab volume readOnly mount ho'], 1,
          ['Pod ka hona kaafi nahi. Linux sirf user, group aur mode dekhta hai.', 'Haan. 0400 = owner read. Group aur others ke liye 0.', 'readOnly sirf likhne ko rokta hai. Padhne ka haq mode se aata hai.'])],
      transfer: [
        question('Kisi ne <code>defaultMode: 0444</code> kar diya. Signer chal gaya. Kya dikkat?', ['Koi dikkat nahi, kyunki key Pod ke andar hi hai', 'Private key ab container ka har user padh sakta hai', 'Restart par 0444 apne aap wapas 0400 ban jaayega'], 1,
          ['Kaam toh hua, par audit chahta tha ki key kam se kam log padhein.', 'Haan. 0444 = sab padhein. fsGroup se sirf group 10001 padhta hai.', 'defaultMode file mein likha hai, restart se nahi badalta.']),
        question('<code>defaultMode: 400</code> likha (aage 0 nahi). Kya hoga?', ['Wahi 0400, kyunki YAML aage ka 0 khud samajh leta hai', 'Decimal 400 = octal 0620; group ko read nahi, signer fail', 'API ise reject kar degi, kyunki mode hamesha 0 se shuru hota hai'], 1,
          ['YAML mein aage 0 ho toh octal. Bina 0 ke decimal.', 'Haan (kind par dekha: -rw--w----). Group ko read nahi mila.', 'API maan leti hai: 400 toh 0 se 511 ke beech hai.'])],
      interview: [
        question('runAsGroup 10001 aur <code>defaultMode: 0440</code>, bina fsGroup. Signer chalega?', ['Haan, 0440 mein group read hai, toh 10001 padh lega', 'Nahi: file ka group ab bhi root (0) hai, 10001 nahi', 'Haan, par sirf pehli baar; restart ke baad fail hoga'], 1,
          ['Group read toh hai, par kis group ko? File ka group 0 hai.', 'Haan (kind par dekha). File ka group sirf fsGroup se badalta hai.', 'Permission har baar ek jaisi hoti hai.']),
        question('fsGroup aur supplementalGroups mein kya fark?', ['Dono same hain: dono process ko group dete hain aur files ka group badalte hain', 'fsGroup files ka group badalta hai; supplementalGroups sirf process ka', 'supplementalGroups sirf init containers par lagta hai, baaki par nahi'], 1,
          ['supplementalGroups: [10001] se kind par signer fail hua.', 'Haan. Files ka group root hi raha, toh supplementalGroups se kuch nahi mila.', 'Dono saare containers par lagte hain.']),
        question('Badi volume (lakhs files) par fsGroup se Pod start slow. Kya karoge?', ['fsGroup hata do, start tez ho jaayega', 'fsGroupChangePolicy: OnRootMismatch lagao', 'Volume ko readOnly kar do, toh kubelet group nahi badlega'], 1,
          ['Hataya toh permission ki dikkat wapas.', 'Haan. Kubelet sirf tab badalta hai jab root folder ka group/mode match na kare.', 'readOnly se kubelet ka kaam nahi rukta. Speed ke liye policy chahiye.'])],
      cards: [['Root se non-root, Secret nahi khulta?', 'Secret ki files root ki hain. defaultMode 0400 = sirf owner.'],
        ['Fix kya?', 'Pod securityContext mein fsGroup. Files ka group wahi, aur group ko read.'],
        ['0444 kyun nahi?', 'Key sab padh lenge. fsGroup se sirf ek group.']],
      practice: 'Logs padho. File mein user aur defaultMode dekho. fsGroup: 10001 jodo, apply, rollout status. Phir exec se id aur ls -ln /etc/tls/..data/.',
    }),
    level({
      start: './setup.sh', id: 'inc-indexed-job', dir: '61-indexed-job', icon: '🏦', title: 'Ek bank ki galti, 9 banks ruke', badge: 'Indexed Job budget', mission: ixMission,
      story: 'Subah 6 baje banks ka call: "kal ki settlement file nahi aayi." Raat ki settle Job 10 banks ki file banati hai, har bank ka ek shard. Job Failed hai, aur sirf 2 banks ki file bani. Log mein sirf bank-1 ki galti dikhti hai. Baaki 8 banks ka kya hua?',
      tools: '<b>Indexed Job</b> = har Pod ko ek number (index) milta hai: yahan index = bank. <b>backoffLimit</b> = poori Job kitni galtiyaan sahe. <b>backoffLimitPerIndex</b> = har index ka apna budget. <b>podFailurePolicy</b> = exit code dekh kar faisla (FailIndex, FailJob, Ignore, Count). <code>kubectl describe job</code> ke Events sabse kaam ke hain.',
      objectives: ['Events se pakdo ki ek shard ki galti ne chalte shards ko kaise roka.', 'Har shard ko apna budget do, aur galat data par us shard ko turant roko.'],
      success: ['Main bata sakta hoon ki backoffLimit poori Job ka budget kyun hai.', 'Main backoffLimitPerIndex aur FailIndex se ek kharab shard ko baaki se alag kar sakta hoon.'],
      first: [
        question('describe job ke Events: <code>Deleted pod: settle-3-...</code> aur <code>settle-4-...</code>. Unhe kisne roka?', ['Node par memory khatam hui, kubelet ne Pods nikaale', 'Job ne: budget khatam hote hi chalte Pods bhi band', 'Kisi ne raat mein kubectl delete pod chalaya'], 1,
          ['Memory ki dikkat hoti toh Pod OOMKilled hota, Job ka event nahi.', 'Haan. backoffLimit poore Job ka hai. Shard 1 ki galtiyon ne budget khatam kiya, aur Job ne baaki ko bhi rok diya.', 'Event ka From: job-controller. Kisi insaan ne nahi.']),
        question('backoffLimit 2 se 10 kar dein?', ['Haan, 10 retries mein shard 1 bhi ban jaayega', 'Shard 1 phir bhi fail hoga, bas thodi der se', 'Nahi chalega: backoffLimit ki sabse badi had 6 hai'], 1,
          ['Kharab file retry se theek nahi hoti. Budget bas der se khatam hoga.', 'Haan (kind par dekha: 50 par Job retry karti rahi). Shard 1 ka galat data har baar wahi.', 'Had 6 nahi hai. 6 sirf default hai.'])],
      transfer: [
        question('<code>FailJob</code> on exit 42 lagaya. Kya hoga?', ['Sirf shard 1 rukega, baaki 9 banks chalte rahenge', 'Pehli galti par hi poori Job Failed, 0/10 banks', 'Shard 1 retry nahi hoga, par Job chalti rahegi'], 1,
          ['FailJob = poori Job. Ek shard ke liye FailIndex hai.', 'Haan (kind par dekha). Ek bank ki galti, 10 banks ruke: wahi purani dikkat, aur jaldi.', 'Woh FailIndex hai. FailJob poori Job rokta hai.']),
        question('<code>maxFailedIndexes: 0</code> kyun galat hai?', ['Yeh field Job mein hota hi nahi, API mana karegi', 'Ek bhi shard fail toh poori Job band: 0/10', 'Isse shards ki retries band ho jaati hain'], 1,
          ['Field sahi hai, value galat.', 'Haan (kind par dekha). 3 rakho: kuch banks fail ho sakte hain, zyada hon toh shayad hamari galti hai.', 'Retries backoffLimitPerIndex se. maxFailedIndexes kitne shards fail ho sakte hain.'])],
      interview: [
        question('Purani Job par <code>backoffLimitPerIndex</code> patch kiya. Kya hoga?', ['Job turant naye budget ke saath phir chalegi', 'API mana karegi: field is immutable', 'Patch ho jaayega, par agli baar se lagega'], 1,
          ['Failed Job dobara nahi chalti.', 'Haan. Nayi Job banao (delete, phir create). CronJob ho toh template mein likho.', 'Agli baar jaisa kuch nahi: Job ek hi baar chalti hai.']),
        question('Shard ko kaise pata ki woh kaunsa bank hai?', ['Pod ke naam se: script naam parse karke index nikaalti hai', 'Env variable JOB_COMPLETION_INDEX se, jo label se aata hai', 'Har shard ka alag ConfigMap, jisme bank ka naam likha hai'], 1,
          ['Naam mein index hai, par Kubernetes env deta hai.', 'Haan. Label batch.kubernetes.io/job-completion-index se. describe pod mein dikhta hai.', 'Ek hi ConfigMap, aur index se file chuni jaati hai.']),
        question('Nayi Job ka status <code>Failed 9/10</code>. Kya yeh success hai?', ['Nahi: Failed matlab saari files bekaar, dobara chalao', 'Haan: 9 banks gaye, alert sirf bank-1 ke liye', 'Nahi: Job ko Complete hona chahiye, tabhi success'], 1,
          ['9 banks ki file ban gayi. Job Failed isliye hai ki ek index fail hua.', 'Haan. status.failedIndexes = "1" batata hai kaunsa bank. Alert usi bank ki team ko.', 'bank-1 ki file kharab hai: woh Complete ho hi nahi sakti.'])],
      cards: [['Ek shard ki galti, sab ruke?', 'backoffLimit poori Job ka budget hai. Khatam hua toh chalte Pods bhi band.'],
        ['Fix kya?', 'Indexed Job + backoffLimitPerIndex. Galat data par FailIndex.'],
        ['Kab poori Job roko?', 'maxFailedIndexes: itne shards fail hon tab.']],
      practice: 'describe job ke Events padho. Shard 1 ke logs. File mein backoffLimitPerIndex, maxFailedIndexes aur FailIndex rule. Job delete, apply, get job.',
    }),
    level({
      start: './setup.sh', id: 'inc-inplace-resize', dir: '62-inplace-resize', icon: '🎚️', title: 'Sale ke beech CPU kam', badge: 'In-place resize', mission: rzMission,
      story: 'Diwali sale, raat 8:30. checkout ka p50 10ms se 150ms ho gaya, cart chhod rahe log badh rahe hain. Shak rate-cache par hai: FX rates ka cache, sirf ek Pod. Teammate bolta hai "limit badha ke apply kar do". Par us Pod ko naya banane mein 20 minute lagte hain.',
      tools: '<b>CPU limit</b> = Pod har 100ms mein kitna CPU le sakta hai. Had par pahunche toh Linux use rokta hai (<b>throttling</b>). <b>In-place resize</b> = <code>kubectl patch pod ... --subresource resize</code>: chalte Pod ke resources bina restart badlo (Kubernetes 1.33+). <code>kubectl top pods</code>, <code>describe pod</code>, aur cgroup ki file <code>/sys/fs/cgroup/cpu.stat</code>.',
      objectives: ['top, describe aur cpu.stat se pakdo ki Pod apni CPU limit par atka hai.', 'Pod ko restart kiye bina CPU badhao, aur samjho Deployment kyun nahi badla.'],
      success: ['Main CPU throttling ko top aur cpu.stat se pakad sakta hoon.', 'Main chalte Pod ka CPU resize subresource se badal sakta hoon, bina restart.'],
      first: [
        question('<code>kubectl top</code>: rate-cache 201m. describe: limit 200m. Iska matlab?', ['Pod ko itna hi chahiye, sab theek chal raha hai', 'Pod had par atka hai: Linux use rok raha hai', 'top galat dikha raha hai: had ke upar kaise gaya?'], 1,
          ['Use par had ke barabar aana hi shak ki baat hai. Kam chahiye hota toh had se neeche rehta.', 'Haan. cpu.stat mein nr_throttled 369/414: 10 mein 9 baar roka gaya.', 'top sahi hai. Had ke upar ja hi nahi sakta.']),
        question('File mein limit badha kar <code>kubectl apply</code> kyun nahi?', ['Apply se kuch nahi hoga, limit sirf patch se badalti hai', 'Naya Pod banega; Recreate mein 20 minute warm-up', 'Apply se purana aur naya Pod saath chalenge, licence takrayega'], 1,
          ['Template badla toh rollout hota hai.', 'Haan (kind par dekha: checkout "0 rate calls (errors=14)"). Sale ke beech 20 minute ka outage.', 'Recreate mein dono saath nahi. Aur licence bhi ek hi connection deta hai.'])],
      transfer: [
        question('Resize ke baad Deployment ka template kya kehta hai?', ['1 CPU: resize ne template bhi badal diya', 'Ab bhi 200m: resize sirf Pod badalta hai', 'Template se resources ki line hi hat jaati hai'], 1,
          ['Template wahi rehta hai (rollout history mein ek hi revision).', 'Haan. Agla rollout ya Pod ka dobara banna phir 200m laayega. File mein bhi likho, maintenance window mein apply.', 'Template ko koi nahi chhoota.']),
        question('Resize mein requests aur limits dono 1 CPU, aur memory bhi barabar kar di. Kya hoga?', ['Ho jaayega, Pod bina restart Guaranteed ban jaayega', 'API mana karegi: resize se QoS class nahi badal sakti', 'Pod restart hoga, phir naye resources ke saath chalega'], 1,
          ['kind par error aaya: "Pod QOS Class may not change as a result of resizing".', 'Haan. Resize QoS nahi badal sakta. Burstable hi rakho: request limit se kam.', 'Resize restart nahi karta. Yahan toh API hi mana karti hai.'])],
      interview: [
        question('<code>kubectl patch pod</code> bina <code>--subresource resize</code>. Kya hoga?', ['Wahi kaam hoga, resize subresource bas ek shortcut hai', 'Forbidden: Pod ke resources seedha nahi badal sakte', 'Pod restart hoke naye resources ke saath chalega'], 1,
          ['Pod spec mein sirf image, tolerations jaisi kuch cheezein badalti hain.', 'Haan. Resources ke liye alag subresource hai: pods/resize.', 'Pod restart nahi hota. API hi mana karti hai.']),
        question('Memory limit kam karni ho toh?', ['Hamesha bina restart, CPU jaisa hi aasaan', 'Ho sakta hai, par sambhal kar: resizePolicy dekho', 'Memory ka resize ho hi nahi sakta, sirf CPU ka hota hai'], 1,
          ['Memory kam karna CPU jaisa aasaan nahi.', 'Haan. Kuch apps ko memory badlne par restart chahiye (resizePolicy: RestartContainer).', 'Ho sakta hai: memory badhana aasaan, kam karna sambhal kar.']),
        question('Throttling ka ilaaj sirf limit badhana hai?', ['Haan, hamesha: limit badhao, throttling band', 'Nahi: limit hatana ya CPU ka kaam kam karna bhi', 'Requests badhao, limit apne aap saath badh jaayegi'], 1,
          ['Limit badhana ek raasta hai, akela nahi.', 'Haan. Bahut teams CPU limit lagati hi nahi, sirf request. Par woh faisla shaanti mein lo, sale ke beech nahi.', 'Request aur limit alag hain. Throttling limit se aati hai.'])],
      cards: [['Pod CPU limit par atka?', 'top ≈ limit, cpu.stat mein nr_throttled zyada: throttling.'],
        ['Restart mehenga ho toh?', 'kubectl patch pod --subresource resize: bina restart CPU badlo.'],
        ['Resize ke baad?', 'Deployment wahi purana. File bhi theek karo, maintenance window mein apply.']],
      practice: 'checkout ke logs, top pods, describe pod, cpu.stat. File ke upar Recreate aur warm-up padho. Phir patch pod --subresource resize, get pods (RESTARTS 0), checkout ke logs.',
    }),
    level({
      start: './setup.sh', id: 'inc-etp-local', dir: '63-etp-local', icon: '🏧', title: 'Bank ki aadhi payments gayab', badge: 'eTP Local + spread', mission: etMission,
      story: 'Subah 6 baje NovaBank ka call: "aapka gateway har doosri payment par 2 second mein timeout de raha hai." Kal raat worker2 ka maintenance hua tha, sab hara tha. pay-gw ke dono Pods Ready hain, Service bhi theek dikhti hai. Phir aadhi payments kahan ja rahi hain?',
      tools: '<b>NodePort</b> = har node par ek port (30480), bank ka LB dono workers ko bhejta hai. <b>externalTrafficPolicy: Local</b> = node sirf apne Pods ko bhejta hai, aur client ka IP nahi badalta. Apna Pod nahi toh packet gira deta hai. <b>podAntiAffinity</b> / <b>topologySpreadConstraints</b> = Pods ko nodes par baantne ka rule. <code>kubectl logs bank-lb</code> = bank ki taraf se nazar.',
      objectives: ['bank-lb ke logs, get pods -o wide aur describe svc se pakdo ki ek node par Pod hi nahi.', 'Local rakhte hue Pods ko har worker par baanto, bina rollout atkaye.'],
      success: ['Main bata sakta hoon ki externalTrafficPolicy Local mein khaali node par traffic kyun girta hai.', 'Main anti-affinity aur matchLabelKeys se Pods ko nodes par baant sakta hoon.'],
      first: [
        question('Timeout sirf 172.18.0.4 (worker2) par. Pods dono worker par. Pehli wajah?', ['Bank ka LB kharab hai, ek IP par bhej hi nahi raha', 'Local: worker2 par apna Pod nahi, packet drop', 'worker2 ka network toota hai, packet pahunchta hi nahi'], 1,
          ['LB toh dono IPs par bhej raha hai. Ek IP par jawab nahi aata.', 'Haan (kind par iptables mein: "has no local endpoints" → DROP).', 'Network toota hota toh kubectl bhi worker2 ke Pods tak na pahunchta. Pehle Pods ki jagah dekho.']),
        question('<code>externalTrafficPolicy: Cluster</code> kar dein?', ['Haan, timeout band aur baaki sab bhi theek', 'Timeout band, par bank ka IP nahi dikhega', 'Kuch nahi badlega, Local aur Cluster ek jaise hain'], 1,
          ['Ek dikkat ke badle doosri.', 'Haan (kind par dekha: client=10.244.1.1, "FRAUD-CHECK FAIL"). Cluster mein node packet aage bhejte waqt IP badal deta hai.', 'Badlega: har node kisi bhi Pod ko bhejega.'])],
      transfer: [
        question('Ek Pod delete kiya, naya worker2 par aa gaya. Kaam ho gaya?', ['Haan, ab dono workers par Pod hai, kaam khatam', 'Sirf aaj: koi rule nahi, agla drain phir wahi', 'Nahi, naya Pod bhi worker par hi jaayega'], 1,
          ['Kismat se chala.', 'Haan. Scheduler ne is baar baat diya. Rule ke bina agle maintenance mein wahi hoga.', 'kind par naya Pod worker2 par gaya (wahan jagah zyada thi).']),
        question('Required anti-affinity lagaya, matchLabelKeys nahi. Rollout?', ['Theek chalega, kyunki rule sirf naye Pods par lagta hai', 'Atak jaayega: naya Pod purane se bhi door bhaagta hai', 'API reject kar degi: matchLabelKeys zaroori hai'], 1,
          ['kind par: "2 node(s) didn\'t match pod anti-affinity rules", rollout timeout.', 'Haan. Purane Pods tab tak nahi hatte jab tak naye Ready na hon (maxUnavailable 0). matchLabelKeys pod-template-hash se rule sirf ek version par.', 'API maan leti hai. Dikkat scheduling mein aati hai.'])],
      interview: [
        question('Rollout atak gaya. matchLabelKeys jod kar phir apply kiya. Kya hoga?', ['Turant chal jaayega, naya rule purana rule hata deta hai', 'Phir bhi atka: purana Pod worker2 par baitha hai', 'Saare Pods ek saath restart honge'], 1,
          ['kind par dekha: naya Pod phir Pending.', 'Haan. Anti-affinity dono taraf lagti hai. Pehle rollout undo, phir sahi rule.', 'Sirf naya ReplicaSet banta hai.']),
        question('preferred anti-affinity kaafi hai?', ['Haan, scheduler hamesha apni koshish poori karta hai', 'Nahi: woh sirf koshish hai, rollout mein toot sakti hai', 'Haan, agar weight 100 ho toh woh required jaisa hai'], 1,
          ['Preferred toot sakta hai.', 'Haan. Local wale Service ke liye har node par Pod zaroori hai: required ya DoNotSchedule.', 'Weight 100 bhi sirf preference hai.']),
        question('Cloud LoadBalancer ke saath Local mein kya bachata hai?', ['Kuch nahi, Local ka koi fayda cloud mein nahi', 'healthCheckNodePort: LB khaali node hata deta hai', 'Cloud LB ke saath Local chalta hi nahi, Cluster zaroori hai'], 1,
          ['Cloud LB ke paas ek health check hota hai.', 'Haan. Yahan bank ka LB health check nahi karta, isliye har node par Pod rakhna aur zaroori.', 'Kaam karta hai. Bahut log isi liye Local lagate hain.'])],
      cards: [['Local + aadhe timeout?', 'Kisi node par Pod nahi. Woh node packet gira deta hai.'],
        ['Fix kya?', 'Required anti-affinity (ya DoNotSchedule spread) + matchLabelKeys pod-template-hash.'],
        ['matchLabelKeys kyun?', 'Iske bina naya Pod purane se bhi door bhaagta hai, aur rollout atak jaata hai.']],
      practice: 'bank-lb ke logs, get pods -o wide, describe svc. File mein required podAntiAffinity + matchLabelKeys. Apply, rollout status, get pods -o wide, bank-lb ke logs.',
    }),
  ]);
})();
