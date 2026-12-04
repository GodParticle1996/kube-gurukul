/* incidents-kit.js — 🚨 Prod Incidents track ke shared simulator helpers → KG.incidentKit
   data-incidents*.js (har batch ki file) inhe use karti hai. Har output kind v1.37 par capture kiya hua hai
   (real outputs ka record: kube-codex-xp/jobs/incidents/out/kind-outputs-b*.md).

   Chhota API naksha:
     bad(text)                → error output (laal)      notFound(kind, name)     missingTool(bin)
     NS                       → regex: " -n payments" optional      words(cmdline) → args (quotes hata ke)
     edit(file, from, to)     → solution ka ✏️ step
     pod(name, app, ip, node) / deployment(name) / service(name, port, ip)
     target(app, podName)     → regex: deploy/<app> ya <podName>
     record(s, key, out) + seen(text, key) + after(text, key, healthy) + changed(s)  → task evidence
     rule(pattern, answer)    → "kubectl <pattern>" (-n payments aage/peeche dono chalega)
     remote(podRe, cmdRe, answer) → "kubectl exec … <pod> -- <cmd>"
     getYAML(kindRe, name, out), format(doc), podSpec(doc), main(c)
     validateDoc(doc, original) → asli API jaisa error ya ''        qty('32Mi') → bytes (ya NaN)
     mission(spec)            → terminal mission (✏️ editable file + apply + patch + fallback exec)
     patchRule(kindRe, name, install, patchFileText)
     http(opts)               → curl + busybox wget + endpoints/describe svc rules (dekho neeche)
     tailOf(text, m), withHits(base, c)       → `kubectl logs --tail=N` + request log
     question(q, choices, answer, explain[]), level(info) → level ka same skeleton
*/
(function () {
  const bad = err => ({ err });
  const notFound = (kind, name) => bad(`Error from server (NotFound): ${kind} "${name}" not found`);
  // Asli containerd exec ID jaisa 64-hex: naam se bana, taaki har baar same dikhe.
  const execId = name => Array.from({ length: 8 }, (_, i) => {
    let h = 2166136261 ^ i;
    for (const ch of name + i) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
    return (h >>> 0).toString(16).padStart(8, '0');
  }).join('');
  // kind v1.37 + containerd ka asli error (2026-12-03 capture).
  const missingTool = name => bad('error: Internal error occurred: Internal error occurred: error executing command in container: ' +
    `failed to exec in container: failed to start exec "${execId(name)}": OCI runtime exec failed: exec failed: ` +
    `unable to start container process: exec: "${name}": executable file not found in $PATH`);
  const NS = '(?: (?:-n|--namespace)[ =]payments)?';
  const words = text => (text.match(/(?:[^\s'"]+|'[^']*'|"[^"]*")+/g) || []).map(t => t.replace(/'([^']*)'|"([^"]*)"/g, (_, a, b) => a ?? b));
  const edit = (file, from, to) => ({ edit: file, change: [[from, to]] });
  const pod = (name, app, ip, node = 'gurukul-worker') => ({
    name, labels: { app }, ready: '1/1', status: 'Running', restarts: 0, age: '44s', ip, node,
  });
  const deployment = name => ({ name, ready: '1/1', upToDate: 1, available: 1, age: '44s' });
  const service = (name, port, ip = '10.96.0.43') => ({ name, type: 'ClusterIP', clusterIP: ip, ports: port + '/TCP', age: '44s' });
  const target = (app, name) => `(?:deploy(?:ment)?/${app}|(?:pod/)?${name})`;
  const podSuffix = name => Array.from(execId(name).slice(0, 5), ch => 'bcdfghjklmnpqrstvwxz2456789'[parseInt(ch, 16)]).join('');

  function record(s, key, output) {
    s.cluster.evidence[key] = s.history.length;
    return output;
  }
  const seen = (text, key) => ({ text, check: s => Boolean(s.cluster.evidence[key]) });
  const after = (text, key, healthy) => ({ text, check: s => healthy(s.cluster) &&
    s.cluster.fixedAt != null && s.cluster.evidence[key] > s.cluster.fixedAt });
  const changed = s => { s.cluster.fixedAt = s.history.length; };
  function rule(pattern, answer) {
    return { re: new RegExp('^kubectl' + NS + ' ' + pattern + NS + '$'), out: (s, m) => m.length ? answer(s, m) : '' };
  }
  function remote(name, command, answer) {
    return rule('exec(?: -[it]+| (?:-n|--namespace)[ =]payments)* ' + name + NS + ' -- ' + command, answer);
  }
  const getYAML = (kind, name, output) => rule(`get ${kind}[ /]${name} (?:-o[ =]?|--output[ =])yaml`, output);
  const format = doc => KG.gotpl.toYaml(doc);
  const podSpec = doc => (doc.kind === 'CronJob' ? doc.spec?.jobTemplate?.spec : doc.spec)?.template?.spec;
  const main = c => podSpec(c.manifest).containers[0];
  const binary = text => Array.from(new TextEncoder().encode(text), byte => String.fromCharCode(byte)).join('');
  const size = text => new TextEncoder().encode(text).length;

  // Kubernetes quantity → bytes/units. Galat format → NaN (asli API "quantities must match…" deta hai).
  const QTY_RE = /^([+-]?[0-9.]+)([eEinumkKMGTP]*[-+]?[0-9]*)$/;
  function qty(v) {
    if (typeof v === 'number') return v;
    const m = String(v ?? '').match(QTY_RE);
    if (!m) return NaN;
    const mult = { '': 1, Ki: 1024, Mi: 1024 ** 2, Gi: 1024 ** 3, Ti: 1024 ** 4, k: 1e3, M: 1e6, G: 1e9, T: 1e12, m: 1e-3 }[m[2]];
    return mult == null ? NaN : Number(m[1]) * mult;
  }
  const qtyError = kind => `Error from server (BadRequest): ${kind} in version "v1" cannot be handled as a ${kind}: ` +
    "quantities must match the regular expression '^([+-]?[0-9.]+)([eEinumkKMGTP]*[-+]?[0-9]*)$'";

  const PODSPEC_KEYS = ['containers','initContainers','volumes','restartPolicy','terminationGracePeriodSeconds','nodeSelector','nodeName',
    'securityContext','serviceAccountName','hostNetwork','hostPID','hostIPC','dnsPolicy','dnsConfig','hostAliases','affinity','tolerations',
    'priorityClassName','enableServiceLinks','automountServiceAccountToken','shareProcessNamespace','topologySpreadConstraints',
    'schedulerName','activeDeadlineSeconds','imagePullSecrets'];
  const CONTAINER_KEYS = ['name','image','command','args','workingDir','restartPolicy','volumeMounts','readinessProbe','livenessProbe',
    'startupProbe','env','envFrom','resources','ports','imagePullPolicy','securityContext','lifecycle','stdin','tty',
    'terminationMessagePath','terminationMessagePolicy'];
  const PROBE_KEYS = ['httpGet','exec','tcpSocket','grpc','initialDelaySeconds','periodSeconds','timeoutSeconds','failureThreshold',
    'successThreshold','terminationGracePeriodSeconds'];
  const VOLUME_KEYS = ['name','emptyDir','configMap','secret','persistentVolumeClaim','hostPath','projected','downwardAPI'];
  const SERVICE_KEYS = ['selector','ports','type','clusterIP','clusterIPs','internalTrafficPolicy','externalTrafficPolicy','sessionAffinity',
    'ipFamilies','ipFamilyPolicy','publishNotReadyAddresses','trafficDistribution','healthCheckNodePort','loadBalancerClass','allocateLoadBalancerNodePorts'];

  // Asli API server jaisa check. '' = sab theek; warna asli error ka text.
  function validateDoc(doc, original) {
    if (!doc || doc.apiVersion !== original.apiVersion || doc.kind !== original.kind ||
        doc.metadata?.name !== original.metadata.name || (doc.metadata.namespace || 'payments') !== 'payments')
      return '(simulator) Kind, version, naam aur namespace is mission ke object se milao.';
    const strict = field => `Error from server (BadRequest): strict decoding error: unknown field "${field}"`;
    const extra = (obj, allowed) => Object.keys(obj || {}).find(k => !allowed.includes(k));
    const invalid = msg => `The ${doc.kind} "${doc.metadata.name}" is invalid: ${msg}`;
    const topKeys = doc.kind === 'Secret' ? ['type','data','stringData','immutable'] : doc.kind === 'ConfigMap' ? ['data','binaryData','immutable'] : ['spec'];
    const field = extra(doc, ['apiVersion','kind','metadata', ...topKeys]);
    if (field) return strict(field);
    if (doc.kind === 'Secret' || doc.kind === 'ConfigMap') {
      for (const group of ['data','stringData']) {
        if (doc[group] != null && (typeof doc[group] !== 'object' || Array.isArray(doc[group]))) return `Error from server (BadRequest): ${group} must be a map of strings`;
        for (const value of Object.values(doc[group] || {})) {
          if (typeof value !== 'string') return `Error from server (BadRequest): ${group} values must be strings`;
          if (doc.kind === 'Secret' && group === 'data' && !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value))
            return 'Error from server (BadRequest): illegal base64 data at input byte 0';
        }
      }
      return '';
    }
    if (doc.kind === 'Service') {
      const sp = doc.spec || {};
      const unknown = extra(sp, SERVICE_KEYS);
      if (unknown) return strict('spec.' + unknown);
      const type = sp.type || 'ClusterIP';
      if (!['ClusterIP','NodePort','LoadBalancer','ExternalName'].includes(type))
        return invalid(`spec.type: Unsupported value: "${type}": supported values: "ClusterIP", "ExternalName", "LoadBalancer", "NodePort"`);
      if (sp.externalTrafficPolicy != null && type === 'ClusterIP')
        return invalid(`spec.externalTrafficPolicy: Invalid value: "${sp.externalTrafficPolicy}": may only be set for externally-accessible services`);
      if (sp.internalTrafficPolicy != null && !['Cluster','Local'].includes(sp.internalTrafficPolicy))
        return invalid(`spec.internalTrafficPolicy: Unsupported value: "${sp.internalTrafficPolicy}": supported values: "Cluster", "Local"`);
      if (original.spec?.clusterIP && sp.clusterIP != null && sp.clusterIP !== original.spec.clusterIP)
        return invalid(`spec.clusterIPs[0]: Invalid value: []string{"${sp.clusterIP}"}: may not change once set`);
      if (!Array.isArray(sp.ports) || !sp.ports.length) return invalid('spec.ports: Required value');
      for (const [i, p] of sp.ports.entries())
        if (!Number.isInteger(p?.port) || p.port < 1 || p.port > 65535) return invalid(`spec.ports[${i}].port: Invalid value: ${JSON.stringify(p?.port)}: must be between 1 and 65535, inclusive`);
      return '';
    }
    const job = doc.kind === 'CronJob';
    const specKeys = job ? ['schedule','timeZone','suspend','concurrencyPolicy','jobTemplate','startingDeadlineSeconds','successfulJobsHistoryLimit','failedJobsHistoryLimit'] :
      doc.kind === 'StatefulSet' ? ['replicas','selector','template','serviceName','updateStrategy','podManagementPolicy','volumeClaimTemplates','minReadySeconds','revisionHistoryLimit','persistentVolumeClaimRetentionPolicy','ordinals'] :
      doc.kind === 'DaemonSet' ? ['selector','template','updateStrategy','minReadySeconds','revisionHistoryLimit'] :
      ['replicas','selector','template','strategy','minReadySeconds','revisionHistoryLimit','paused','progressDeadlineSeconds'];
    const unknownSpec = extra(doc.spec, specKeys);
    if (unknownSpec) return strict('spec.' + unknownSpec);
    const prefix = job ? 'spec.jobTemplate.spec.template.spec' : 'spec.template.spec';
    const ps = podSpec(doc);
    if (!Array.isArray(ps?.containers) || !ps.containers.length) return invalid(`${prefix}.containers: Required value`);
    if (ps.initContainers != null && !Array.isArray(ps.initContainers)) return invalid(`${prefix}.initContainers: expected an array`);
    const unknown = extra(ps, PODSPEC_KEYS);
    if (unknown) return strict(`${prefix}.${unknown}`);
    if (!job) {
      const want = JSON.stringify(original.spec.selector), got = JSON.stringify(doc.spec.selector);
      if (want !== got) return invalid('spec.selector: Invalid value: ' + got + ': field is immutable');
      const labels = doc.spec.template?.metadata?.labels || {};
      if (Object.entries(doc.spec.selector?.matchLabels || {}).some(([k, v]) => labels[k] !== v))
        return invalid('spec.template.metadata.labels: Invalid value: ' + JSON.stringify(labels) + ': `selector` does not match template `labels`');
      if (doc.spec.replicas != null && (!Number.isInteger(doc.spec.replicas) || doc.spec.replicas < 0)) return invalid('spec.replicas: Invalid value: ' + JSON.stringify(doc.spec.replicas) + ': must be greater than or equal to 0');
    } else {
      if (!['Never','OnFailure'].includes(ps.restartPolicy)) return invalid(`${prefix}.restartPolicy: Unsupported value: "${ps.restartPolicy || 'Always'}": supported values: "OnFailure", "Never"`);
      if (!['Allow','Forbid','Replace'].includes(doc.spec.concurrencyPolicy || 'Allow')) return invalid(`spec.concurrencyPolicy: Unsupported value: "${doc.spec.concurrencyPolicy}": supported values: "Allow", "Forbid", "Replace"`);
    }
    if (ps.hostNetwork != null && typeof ps.hostNetwork !== 'boolean') return `Error from server (BadRequest): ${doc.kind} in version "${doc.apiVersion.split('/').pop()}" cannot be handled as a ${doc.kind}: json: cannot unmarshal string into Go struct field PodSpec.spec.template.spec.hostNetwork of type bool`;
    if (ps.dnsPolicy != null && !['ClusterFirst','ClusterFirstWithHostNet','Default','None'].includes(ps.dnsPolicy))
      return invalid(`${prefix}.dnsPolicy: Unsupported value: "${ps.dnsPolicy}": supported values: "ClusterFirst", "ClusterFirstWithHostNet", "Default", "None"`);
    if (ps.dnsPolicy === 'None' && !(ps.dnsConfig?.nameservers || []).length)
      return invalid(`${prefix}.dnsConfig: Required value: must provide \`dnsConfig\` when \`dnsPolicy\` is None`);
    for (const [i, v] of (Array.isArray(ps.volumes) ? ps.volumes : []).entries()) {
      const key = extra(v, VOLUME_KEYS);
      if (key) return strict(`${prefix}.volumes[${i}].${key}`);
      if (!v?.name) return invalid(`${prefix}.volumes[${i}].name: Required value`);
      if (v.emptyDir?.sizeLimit != null && Number.isNaN(qty(v.emptyDir.sizeLimit))) return qtyError(doc.kind);
      if (v.emptyDir?.medium != null && !['', 'Memory'].includes(v.emptyDir.medium)) return invalid(`${prefix}.volumes[${i}].emptyDir.medium: Unsupported value: "${v.emptyDir.medium}"`);
    }
    const names = new Set();
    for (const group of ['containers','initContainers']) {
      for (const [i, ctr] of (ps[group] || []).entries()) {
        const path = `${prefix}.${group}[${i}]`;
        if (!ctr?.name || !ctr.image) return invalid(`${path}.${ctr?.name ? 'image' : 'name'}: Required value`);
        if (names.has(ctr.name)) return invalid(`${path}.name: Duplicate value: "${ctr.name}"`);
        names.add(ctr.name);
        const key = extra(ctr, CONTAINER_KEYS);
        if (key) return strict(`${path}.${key}`);
        if (ctr.restartPolicy != null && !(group === 'initContainers' ? ['Always'] : ['Always','Never','OnFailure']).includes(ctr.restartPolicy))
          return invalid(`${path}.restartPolicy: Unsupported value: "${ctr.restartPolicy}"`);
        for (const k of ['args','command']) if (ctr[k] != null && !(Array.isArray(ctr[k]) && ctr[k].every(x => typeof x === 'string'))) return invalid(`${path}.${k}: expected a list of strings`);
        for (const r of ['limits','requests']) for (const v of Object.values(ctr.resources?.[r] || {})) if (Number.isNaN(qty(v))) return qtyError(doc.kind);
        for (const probe of ['readinessProbe','livenessProbe','startupProbe']) {
          const p = ctr[probe];
          if (p == null) continue;
          const pk = extra(p, PROBE_KEYS);
          if (pk) return strict(`${path}.${probe}.${pk}`);
          const handlers = ['httpGet','exec','tcpSocket','grpc'].filter(h => p[h] != null);
          if (!handlers.length) return invalid(`${path}.${probe}: Required value: must specify a handler type`);
          if (handlers.length > 1) return invalid(`${path}.${probe}.${handlers[1]}: Forbidden: may not specify more than 1 handler type`);
        }
        if (!Array.isArray(ctr.volumeMounts || []) || !Array.isArray(ps.volumes || [])) return invalid(`${path}.volumeMounts: expected an array`);
        for (const [j, mount] of (ctr.volumeMounts || []).entries()) {
          const mk = extra(mount, ['name','mountPath','readOnly','subPath','subPathExpr','mountPropagation','recursiveReadOnly']);
          if (mk) return strict(`${path}.volumeMounts[${j}].${mk}`);
          if (!mount?.mountPath) return invalid(`${path}.volumeMounts[${j}].mountPath: Required value`);
          if (!(ps.volumes || []).some(v => v?.name === mount.name)) return invalid(`${path}.volumeMounts[${j}].name: Not found: "${mount.name}"`);
        }
      }
    }
    return '';
  }

  function storedManifest(doc) {
    if (doc.kind !== 'Secret') return doc;
    const { stringData, ...stored } = doc;
    stored.data = { ...doc.data };
    for (const [key, value] of Object.entries(stringData || {})) stored.data[key] = btoa(binary(value));
    return stored;
  }

  /* mission(spec): spec = { resource ('deployment.apps'…), file, source (YAML), goal, cluster, files?,
       reads: [rules], writes: install => [rules], tasks, hints, solution, why, cause, successText }
     install(s, doc, verb) validate karke s.cluster.manifest badalta hai aur fixedAt set karta hai. */
  function mission(spec) {
    const original = KG.yaml.parse(spec.source);
    const cluster = { ...spec.cluster, manifest: storedManifest(original), evidence: {}, fixedAt: null };
    function install(s, doc, verb = 'configured') {
      const error = validateDoc(doc, original);
      if (error) return bad(error);
      s.cluster.manifest = storedManifest(doc);
      if (spec.onInstall) spec.onInstall(s, doc);
      changed(s);
      return `${spec.resource}/${original.metadata.name} ${verb}`;
    }
    const files = { ...spec.files, [spec.file]: { editable: true, content: spec.source, desc: spec.fileDesc || 'ChaiPay ki release file',
      apply: (s, text, docs) => docs?.length === 1 ? install(s, docs[0]) : bad('error: ek manifest chahiye') } };
    const responses = [...spec.reads, ...spec.writes(install), remote('(\\S+)', '(.+)', (s, m) => {
      const name = m[1].replace(/^(pod|deploy(?:ment)?|job|sts|statefulset|ds|daemonset)\//, '');
      if (![...s.cluster.pods, ...(s.cluster.deployments || [])].some(p => p.name === name || p.labels?.['job-name'] === name))
        return notFound('pods', name);
      return missingTool(words(m[2])[0]);
    })];
    return { type: 'terminal', title: '🖥️ Terminal mein jaanch', goal: spec.goal, cluster, responses, files,
      tasks: spec.tasks, success: KG.allOf(spec.tasks), hints: spec.hints, solution: spec.solution, why: spec.why, cause: spec.cause, successText: spec.successText };
  }

  // kubectl patch (json / merge / strategic) — wahi live manifest badalta hai jo ✏️ editor badalta hai.
  function patchRule(kind, name, install, patchFile) {
    return rule(`patch ${kind}[ /]${name} (.+)`, (s, m) => {
      const args = words(m[1]);
      const flag = (key, short) => {
        const i = args.findIndex(x => x === key || x === short);
        return i >= 0 ? args[i + 1] : args.find(x => x.startsWith(key + '=') || (short && x.startsWith(short + '=')))?.split('=').slice(1).join('=');
      };
      const doc = KG.cloneCluster(s.cluster.manifest);
      try {
        const file = flag('--patch-file');
        if (file && (!patchFile || file !== 'sidecar.json')) return bad(`error: unable to read patch file: open ${file}: no such file or directory`);
        const patch = JSON.parse(file ? patchFile : flag('--patch', '-p'));
        const type = flag('--type') || 'strategic';
        if (type === 'json') {
          const field = path => {
            const keys = path.split('/').slice(1);
            if (!keys.length || keys.some(k => ['__proto__','prototype','constructor'].includes(k))) throw Error();
            const key = keys.pop();
            const parent = keys.reduce((obj, k) => Object.hasOwn(obj, k) ? obj[k] : undefined, doc);
            if (!parent || typeof parent !== 'object') throw Error();
            return [parent, key];
          };
          for (const op of patch) {
            let value = op.value;
            if (op.op === 'move') {
              const [from, key] = field(op.from);
              if (!Array.isArray(from) || !Object.hasOwn(from, key)) throw Error();
              value = from.splice(Number(key), 1)[0];
            }
            const [parent, key] = field(op.path);
            if (['replace','remove'].includes(op.op) && !Object.hasOwn(parent, key)) throw Error();
            if (op.op === 'remove') {
              if (Array.isArray(parent)) parent.splice(Number(key), 1); else delete parent[key];
            } else if (['add','replace','move'].includes(op.op)) {
              if (Array.isArray(parent) && op.op !== 'replace') parent.splice(key === '-' ? parent.length : Number(key), 0, value);
              else parent[key] = value;
            } else throw Error();
          }
        } else {
          const merge = (dest, src) => {
            if (!src || typeof src !== 'object') return src;
            if (Array.isArray(src)) {
              if (type !== 'strategic' || !Array.isArray(dest) || !src.every(v => v?.name)) return src;
              const items = dest.slice();
              for (const item of src) {
                const i = items.findIndex(v => v.name === item.name);
                if (i < 0) items.push(item); else items[i] = merge(items[i], item);
              }
              return items;
            }
            const out = { ...dest };
            for (const [k, v] of Object.entries(src)) {
              if (['__proto__','constructor','prototype'].includes(k)) throw Error();
              if (v === null) delete out[k]; else out[k] = merge(out[k], v);
            }
            return out;
          };
          return install(s, merge(doc, patch), 'patched');
        }
      } catch {
        return bad('The request is invalid: the server rejected our request due to an error in our request');
      }
      return install(s, doc, 'patched');
    });
  }

  // `kubectl logs … --tail=N` → aakhri N lines.  withHits: base log + server tak pahunchi requests.
  const tailOf = (text, m) => { const n = (m[0].match(/--tail[ =](\d+)/) || [])[1]; return n == null ? text : text.split('\n').slice(-Number(n)).join('\n'); };
  const withHits = (base, c) => [base, ...(c.accessLog || [])].filter(Boolean).join('\n');

  /* http(opts): client Pod(s) se curl + busybox wget, aur Service ke endpoint/describe rules.
     opts = { host: 'pay-api', svcIP, port: 80, backends: [pod…], endpointPort: c => 8080, kind: 'python'|'nginx'|'plain',
              clients: [{ name: 'client', ip, node }],                 // kubectl exec <name> -- curl …
              serve: (c, path, port, client, via) => { code, body } | { code: 0 } (refused) | { timeout: true },
              bare: true → seedha `curl …` / `wget …` pehle client mein chalta hai,
              svcExtra: { 'Internal Traffic Policy': c => … } → describe svc mein extra lines }
     Har output kind v1.37 / curl 8.11.1 / busybox wget par capture kiya hua. */
  const reasons = {
    python: { 200: 'OK', 302: 'Found', 403: 'Forbidden', 404: 'File not found', 503: 'Service Unavailable' },
    nginx: { 200: 'OK', 302: 'Moved Temporarily', 403: 'Forbidden', 404: 'Not Found', 503: 'Service Temporarily Unavailable' },
  };
  const pyErrorPage = code => `<!DOCTYPE HTML>\n<html lang="en">\n    <head>\n        <meta charset="utf-8">\n        <title>Error response</title>\n    </head>\n    <body>\n        <h1>Error response</h1>\n        <p>Error code: ${code}</p>\n        <p>Message: File not found.</p>\n        <p>Error code explanation: ${code} - Nothing matches the given URI.</p>\n    </body>\n</html>`;
  function http(o) {
    const kind = o.kind || 'python';
    const svcPort = o.port || 80;
    const svcNames = [o.host, `${o.host}.payments`, `${o.host}.payments.svc`, `${o.host}.payments.svc.cluster.local`];
    const backends = o.backends;
    const clientRe = '(?:pod/)?(' + o.clients.map(c => c.name).join('|') + ')';
    const bodyBytes = r => r.bytes ?? (r.code >= 400 && kind === 'python' && !r.raw ? 335 : r.code >= 400 && kind === 'nginx' ? 153 : size(r.body + '\n'));
    function resolve(s, raw) {
      let dest;
      try { dest = new URL(/^[a-z]+:\/\//i.test(raw) ? raw : 'http://' + raw); } catch { return { malformed: true }; }
      const name = dest.hostname;
      const toSvc = svcNames.includes(name) || name === o.svcIP;
      const be = backends.find(b => b.ip === name);
      if (!toSvc && !be) return { unknown: name };
      const port = dest.port ? Number(dest.port) : dest.protocol === 'https:' ? 443 : 80;
      return { name, ip: toSvc ? o.svcIP : be.ip, port, path: (dest.pathname || '/') + (dest.search || ''), https: dest.protocol === 'https:',
        via: toSvc ? 'svc' : be, backendPort: toSvc ? (port === svcPort ? o.endpointPort(s.cluster) : null) : port };
    }
    function logHit(s, t, r, method, ua, client) {
      const log = s.cluster.accessLog || (s.cluster.accessLog = []);
      const req = `${method} ${t.path} HTTP/1.1`;
      if (kind === 'python') {
        if (r.code >= 400 && !r.raw) log.push(`${client.ip} - - [03/Dec/2026 18:09:12] code ${r.code}, message File not found`);
        log.push(`${client.ip} - - [03/Dec/2026 18:09:12] "${req}" ${r.code} -`);
        return;
      }
      if (kind !== 'nginx') return;
      const root = o.webRoot || '/usr/share/nginx/html';
      if (r.code === 403) log.push(`2026/12/03 18:09:12 [error] 35#35: *2 directory index of "${root}${t.path}" is forbidden, client: ${client.ip}, server: localhost, request: "${req}", host: "${t.name}"`);
      if (r.code === 404) log.push(`2026/12/03 18:09:12 [error] 35#35: *2 open() "${root}${t.path}" failed (2: No such file or directory), client: ${client.ip}, server: localhost, request: "${req}", host: "${t.name}"`);
      log.push(`${client.ip} - - [03/Dec/2026:18:09:12 +0000] "${req}" ${r.code} ${method === 'HEAD' ? 0 : bodyBytes(r)} "-" "${ua}" "-"`);
    }
    function fetch(s, t, client, method = 'GET', ua = 'curl/8.11.1') {
      if (t.backendPort == null || t.https) return { code: 0 };
      const r = o.serve(s.cluster, t.path, t.backendPort, client, t.via);
      if (r.code) logHit(s, t, r, method, ua, client);
      if (r.code >= 400 && kind === 'python' && !r.raw) return { ...r, body: pyErrorPage(r.code) };
      return r;
    }
    function headerBlock(r, path) {
      const len = bodyBytes(r);
      const date = 'Date: Thu, 03 Dec 2026 18:07:05 GMT\n';
      if (kind === 'python') {
        const srv = `Server: ${r.server || 'SimpleHTTP/0.6'} Python/3.12.16\n`;
        if (r.headers) return `HTTP/1.0 ${r.code} ${reasons.python[r.code]}\n${srv}${date}${r.headers}`;
        return r.code < 400
          ? `HTTP/1.0 ${r.code} OK\n${srv}${date}Content-type: text/html\nContent-Length: ${len}\nLast-Modified: Thu, 03 Dec 2026 18:06:40 GMT\n`
          : `HTTP/1.0 ${r.code} File not found\n${srv}${date}Connection: close\nContent-Type: text/html;charset=utf-8\nContent-Length: ${len}\n`;
      }
      return `HTTP/1.1 ${r.code} ${reasons.nginx[r.code]}\nServer: nginx/1.27.5\n${date}Content-Type: ${path.endsWith('.txt') ? 'text/plain' : 'text/html'}\nContent-Length: ${len}\nConnection: keep-alive\n`;
    }
    function evidence(s, r, t, shown, client) {
      if (shown && o.onSeen) o.onSeen(s, r, t, shown, client);
      return shown;
    }
    const clientOf = (s, m) => o.clients.find(c => c.name === m[1]) || o.clients[0];
    function curl(s, m, client) {
      const args = words(m[2] || '');
      const takesValue = new Set(['-o','--output','-w','--write-out','-H','--header','-X','--request','-d','--data','-m','--max-time','--connect-timeout','-A','--user-agent','-u','--user']);
      const opt = (long, letter) => {
        for (let i = 0; i < args.length; i++) {
          const a = args[i];
          if (a === long || (letter && new RegExp('^-[a-zA-Z]*' + letter + '$').test(a))) return args[i + 1] ?? '';
          if (a.startsWith(long + '=')) return a.slice(long.length + 1);
          const glued = letter && a.match(new RegExp('^-' + letter + '(.+)$'));
          if (glued) return glued[1];
        }
      };
      const plain = [];
      for (let i = 0; i < args.length; i++) {
        const a = args[i];
        if (takesValue.has(a) || /^-[a-zA-Z]*[owHXdmAu]$/.test(a)) { i++; continue; }
        if (!a.startsWith('-')) plain.push(a);
      }
      const flags = args.filter(a => /^-[a-zA-Z]+$/.test(a)).join('');
      const silent = flags.includes('s') || args.includes('--silent');
      const showErr = flags.includes('S') || args.includes('--show-error');
      const meterHead = '  % Total    % Received % Xferd  Average Speed   Time    Time     Time  Current\n                                 Dload  Upload   Total   Spent    Left  Speed\n';
      const meter = len => silent ? '' : meterHead + (len == null ? '  0     0    0     0    0     0      0      0 --:--:-- --:--:-- --:--:--     0'
        : `100 ${String(len).padStart(5)}  100 ${String(len).padStart(5)}    0     0  31301      0 --:--:-- --:--:-- --:--:-- 76500`) + '\n';
      const fail = (code, msg, write = '') => bad(meter(null) + (silent && !showErr ? '' : msg + '\n') + write + `command terminated with exit code ${code}`);
      if (!plain.length) return bad("curl: (2) no URL specified\ncurl: try 'curl --help' or 'curl --manual' for more information\ncommand terminated with exit code 2");
      const t = resolve(s, plain[0]);
      if (t.malformed) return fail(3, 'curl: (3) URL rejected: Malformed input to a URL function');
      if (t.unknown) return fail(6, `curl: (6) Could not resolve host: ${t.unknown}`);
      const head = flags.includes('I') || args.includes('--head');
      const r = fetch(s, t, client, head ? 'HEAD' : 'GET');
      const write = (opt('--write-out', 'w') || '').replace(/%\{(?:http_code|response_code)\}/g, String(r.code || '000')).replace(/\\n/g, '\n');
      if (r.timeout) {
        const limit = Number(opt('--max-time', 'm') ?? opt('--connect-timeout'));
        const msg = Number.isFinite(limit) && limit > 0 ? `curl: (28) Connection timed out after ${Math.round(limit * 1000) + 7} milliseconds`
          : `curl: (28) Failed to connect to ${t.name} port ${t.port} after 134707 ms: Could not connect to server`;
        return fail(28, (Number.isFinite(limit) && limit > 0 ? '' : '(simulator: ~2 min 15 s intezaar ke baad)\n') + msg, write);
      }
      if (!r.code) return fail(7, `curl: (7) Failed to connect to ${t.name} port ${t.port} after 2 ms: Could not connect to server`, write);
      if (r.code >= 400 && (flags.includes('f') || args.includes('--fail')))
        return fail(22, `curl: (22) The requested URL returned error: ${r.code}`, write);
      const headers = head || flags.includes('i') || args.includes('--include');
      const output = opt('--output', 'o');
      const body = r.body ? r.body + '\n' : '';
      const shown = (output != null ? '' : (headers ? headerBlock(r, t.path) + '\n' : '') + (head ? '' : body)) + write;
      evidence(s, r, t, shown.trimEnd(), client);
      return (meter(bodyBytes(r)) + shown).trimEnd();
    }
    function wget(s, m, client) {
      const args = words(m[2] || '');
      // -qO- jaise jude flags: O ke baad wala hissa file ka naam hai, flag nahi.
      const flags = args.filter(a => /^-[a-zA-Z]/.test(a)).map(a => a.replace(/O.*$/, '')).join('');
      const quiet = flags.includes('q') || args.includes('--quiet');
      let out = null; let timeoutGiven = false; const plain = [];
      for (let i = 0; i < args.length; i++) {
        const a = args[i]; let g;
        if ((g = a.match(/^-[a-zA-Z]*O(.*)$/))) { out = g[1] || args[++i] || ''; continue; }
        if (a.startsWith('--output-document=')) { out = a.slice(18); continue; }
        if (a === '-T' || a === '--timeout' || /^-T\d/.test(a) || a.startsWith('--timeout=')) { timeoutGiven = true; if (a === '-T' || a === '--timeout') i++; continue; }
        if (['--output-document','-U','--header'].includes(a)) { if (a === '--output-document') out = args[i + 1] || ''; i++; continue; }
        if (!a.startsWith('-')) plain.push(a);
      }
      if (!plain.length) return bad(`(simulator) wget ko URL do, jaise: wget -qO- http://${o.host}/`);
      const t = resolve(s, plain[0]);
      if (t.malformed || t.unknown) return bad(`wget: bad address '${t.unknown || plain[0]}'\ncommand terminated with exit code 1`);
      const conn = quiet ? '' : `Connecting to ${t.name} (${t.ip}:${t.port})\n`;
      const r = fetch(s, t, client, 'GET', 'Wget');
      if (r.timeout) return bad(conn + (timeoutGiven ? '' : '(simulator: busybox wget ka default timeout lamba hai — -T 5 do)\n') + 'wget: download timed out\ncommand terminated with exit code 1');
      if (!r.code) return bad(conn + `wget: can't connect to remote host (${t.ip}): Connection refused\ncommand terminated with exit code 1`);
      const proto = kind === 'python' ? 'HTTP/1.0' : 'HTTP/1.1';
      if (r.code >= 400) return bad(conn + `wget: server returned error: ${proto} ${r.code} ${(reasons[kind] || reasons.nginx)[r.code]}\ncommand terminated with exit code 1`);
      const bytes = bodyBytes(r);
      const bar = name => `${name.padEnd(21)}100% |********************************| ${String(bytes).padStart(5)}  0:00:00 ETA`;
      if (out === '-') {
        evidence(s, r, t, r.body, client);
        return quiet ? r.body : conn + 'writing to stdout\n' + r.body + '\n' + bar('-') + '\nwritten to stdout';
      }
      const file = out || t.path.split('?')[0].split('/').pop() || 'index.html';
      return quiet ? '' : conn + `saving to '${file}'\n${bar(file)}\n'${file}' saved`;
    }
    const ready = s => backends.filter(b => !o.isReady || o.isReady(s.cluster, b));
    const epPort = s => o.endpointPort(s.cluster);
    const svc = '(?:svc|services?)';
    const extraLines = s => Object.entries(o.svcExtra || {}).map(([k, f]) => (k + ':').padEnd(26) + f(s.cluster) + '\n').join('');
    const rules = [
      rule(`get (?:endpointslices?(?:\\.discovery\\.k8s\\.io)?)(?: (?:-l|--selector)[ =]kubernetes.io/service-name=${o.host})?(?: -o wide)?`,
        s => record(s, 'endpoint', KG.oncall.tbl([['NAME','ADDRESSTYPE','PORTS','ENDPOINTS','AGE'],
          [o.host + '-whwqw', 'IPv4', String(epPort(s)), ready(s).map(b => b.ip).join(',') || '<unset>', '44s']]))),
      rule(`get (?:ep|endpoints?)(?:[ /]${o.host})?(?: -o wide)?`, s => record(s, 'endpoint',
        'Warning: v1 Endpoints is deprecated in v1.33+; use discovery.k8s.io/v1 EndpointSlice\n' +
        KG.oncall.tbl([['NAME','ENDPOINTS','AGE'], [o.host, ready(s).map(b => b.ip + ':' + epPort(s)).join(',') || '<none>', '44s']]))),
      rule(`describe ${svc}(?:[ /]${o.host})?`, s => record(s, 'endpoint',
        `Name:                     ${o.host}\nNamespace:                payments\nLabels:                   <none>\nAnnotations:              <none>\n` +
        `Selector:                 app=${o.selectorApp || o.host}\nType:                     ClusterIP\nIP Family Policy:         SingleStack\nIP Families:              IPv4\n` +
        `IP:                       ${o.svcIP}\nIPs:                      ${o.svcIP}\nPort:                     <unset>  ${svcPort}/TCP\nTargetPort:               ${epPort(s)}/TCP\n` +
        `Endpoints:                ${ready(s).map(b => b.ip + ':' + epPort(s)).join(',') || ''}\nSession Affinity:         None\n` +
        (extraLines(s) || `Internal Traffic Policy:  Cluster\n`) + `Events:                   <none>`)),
      remote(clientRe, 'wget(?: (.*))?', (s, m) => wget(s, m, clientOf(s, m))),
      remote(clientRe, 'curl(?: (.*))?', (s, m) => curl(s, m, clientOf(s, m))),
    ];
    if (o.bare !== false) {
      rules.push({ re: /^curl(?: (.*))?$/, out: (s, m) => m.length ? curl(s, [m[0], null, m[1]], o.clients[0]) : '' });
      rules.push({ re: /^wget(?: (.*))?$/, out: (s, m) => m.length ? wget(s, [m[0], null, m[1]], o.clients[0]) : '' });
    }
    return rules;
  }

  function question(q, choices, answer, explain) {
    if (Array.isArray(explain)) {
      // Quiz ke feedback mein har choice aur uski wajah saath dikhao.
      explain = choices.map((choice, i) => '<b>' + choice + '</b> — ' + explain[i]).join('<br>');
    }
    return { q, choices, answer, explain };
  }
  function level(info) {
    return {
      id: info.id, icon: info.icon, title: info.title, badge: info.badge,
      objectives: info.objectives, success: info.success,
      lesson: ['<h3>🚨 Kya hua</h3><p>' + info.story + '</p>', '<h3>🧰 Kaam ke auzaar</h3><p>' + info.tools + '</p>'],
      stages: [{ type: 'quiz', title: '🤔 Pehle socho', questions: info.first }, info.mission,
        { type: 'quiz', title: '🧠 Naya case', questions: info.transfer }],
      interview: { questions: info.interview },
      cards: info.cards.map(([front, back]) => ({ front, back })),
      homework: '<pre>cd real-labs/' + info.dir + '\nkubectl apply -f setup.yaml</pre><p>' + info.practice + '</p>',
    };
  }

  KG.incidentKit = {
    bad, notFound, execId, missingTool, NS, words, edit, pod, deployment, service, target, podSuffix,
    record, seen, after, changed, rule, remote, getYAML, format, podSpec, main, binary, size, qty,
    validateDoc, storedManifest, mission, patchRule, tailOf, withHits, http, pyErrorPage, question, level,
  };
})();
