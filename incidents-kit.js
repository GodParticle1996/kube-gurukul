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
     controllerMission(opts) → mission with a live controller, nodes, Pod reads and rollout writes
     resourceView / nodeView / pvcView / replicaSetView / revisionView → kubectl get and label selectors
     describeController / describeClaim / eventView / rolloutView → batch 3 kind v1.37 output
     patchRule(kindRe, name, install, patchFileText)
     http(opts)               → curl + busybox wget + endpoints/describe svc rules (dekho neeche; onDescribe(s) = describe svc ka hook)
     tailOf(text, m), withHits(base, c)       → `kubectl logs --tail=N` + request log
     dfOut(rows, human) / busyboxDf(rows, args, exists) → busybox df (errors bhi asli)
     describePod(row, spec, {events}) / describeDeploy(doc, {status, conditions, events}) → asli v1.37 describe; tabwrite(lines) / describeTable(rows) = describe ka format
     podEvents(name, node, spec) / getEvents(rows, pod) / eventsRule(rows) → Pod ke events (describe aur get events dono)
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
  // bash jaisa todna: '...' jaisa ka taisa; "..." ke andar \" \\ \$ \` escape; quotes ke bahar \x → x (review b10/b11: -p "{\"spec\":...}")
  const words = text => {
    const out = []; let cur = null, i = 0;
    while (i < text.length) {
      const ch = text[i];
      if (/\s/.test(ch)) { if (cur !== null) out.push(cur); cur = null; i++; continue; }
      cur = cur ?? '';
      if (ch === "'") { const j = text.indexOf("'", i + 1); cur += j < 0 ? text.slice(i + 1) : text.slice(i + 1, j); i = j < 0 ? text.length : j + 1; continue; }
      if (ch === '"') {
        i++;
        while (i < text.length && text[i] !== '"') {
          if (text[i] === '\\' && /["\\$`]/.test(text[i + 1] || '')) { cur += text[i + 1]; i += 2; } else cur += text[i++];
        }
        i++; continue;
      }
      if (ch === '\\' && i + 1 < text.length) { cur += text[i + 1]; i += 2; continue; }
      cur += ch; i++;
    }
    if (cur !== null) out.push(cur);
    return out;
  };
  const edit = (file, from, to) => ({ edit: file, change: [[from, to]] });
  const pod = (name, app, ip, node = 'gurukul-worker') => ({
    name, labels: { app }, ready: '1/1', status: 'Running', restarts: 0, age: '44s', ip, node,
  });
  const deployment = name => ({ name, ready: '1/1', upToDate: 1, available: 1, age: '44s' });
  const service = (name, port, ip = '10.96.0.43') => ({ name, type: 'ClusterIP', clusterIP: ip, ports: port + '/TCP', age: '44s' });
  // pod-template-hash jaisa: 32-bit hash ka decimal, har ank asli SafeEncodeString se 4-9/b/c/d/f ban jaata hai (688ccb5f9b jaisa).
  const rsHash = text => { let h = 2166136261; for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
    return String(h >>> 0).split('').map(d => '456789bcdf'[d]).join(''); };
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
  // Go ka json.Marshal (map): har level par keys sorted, koi space nahi — jaise last-applied-configuration mein.
  const goJSON = v => Array.isArray(v) ? '[' + v.map(goJSON).join(',') + ']'
    : v && typeof v === 'object' ? '{' + Object.keys(v).filter(k => v[k] !== undefined).sort().map(k => JSON.stringify(k) + ':' + goJSON(v[k])).join(',') + '}'
    : JSON.stringify(v);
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

  /* securityContext ki jaanch (kind v1.37, cap-b9 out-p2/out-p3). Galat key → strict decoding; galat type → patch decode error.
     '\u0001patch-wala-reason\u0002create-wala-reason' (create wala: object na ho tab, "json: cannot unmarshal ..."). */
  const POD_SC_KEYS = ['runAsUser','runAsGroup','runAsNonRoot','fsGroup','fsGroupChangePolicy','supplementalGroups','supplementalGroupsPolicy',
    'seccompProfile','seLinuxOptions','seLinuxChangePolicy','sysctls','windowsOptions','appArmorProfile'];
  const CTR_SC_KEYS = ['allowPrivilegeEscalation','capabilities','privileged','procMount','readOnlyRootFilesystem','runAsGroup','runAsNonRoot',
    'runAsUser','seLinuxOptions','seccompProfile','windowsOptions','appArmorProfile'];
  const goType = v => typeof v === 'boolean' ? 'bool' : typeof v;
  function securityContextError(sc, path, podLevel, doc, invalid, strict) {
    if (sc == null) return '';
    const kind = doc.kind, json = path.replace(/\[\d+\]/g, ''), struct = podLevel ? 'PodSecurityContext' : 'SecurityContext';
    const typeErr = (field, want, goWant) => `\u0001unrecognized type: ${want}\u0002json: cannot unmarshal ${goType(sc[field])} into Go struct field ${struct}.${json}.${field} of type ${goWant || want}`;
    const k = Object.keys(sc).find(x => !(podLevel ? POD_SC_KEYS : CTR_SC_KEYS).includes(x));
    if (k) return strict(`${path}.${k}`);
    for (const f of ['runAsUser', 'runAsGroup', 'fsGroup']) if (sc[f] != null && !Number.isInteger(sc[f])) return typeErr(f, 'int64');
    for (const f of ['runAsNonRoot', 'allowPrivilegeEscalation', 'privileged', 'readOnlyRootFilesystem']) if (sc[f] != null && typeof sc[f] !== 'boolean') return typeErr(f, 'bool');
    const cap = sc.capabilities;
    if (cap != null) {
      const ck = Object.keys(cap).find(x => !['add', 'drop'].includes(x));
      if (ck) return strict(`${path}.capabilities.${ck}`);
      for (const f of ['add', 'drop']) if (cap[f] != null && !Array.isArray(cap[f]))
        return `\u0001cannot restore slice from ${goType(cap[f])}\u0002json: cannot unmarshal ${goType(cap[f])} into Go struct field Capabilities.${json}.capabilities.${f} of type []v1.Capability`;
    }
    const sp = sc.seccompProfile;
    if (sp != null) {
      const sk = Object.keys(sp).find(x => !['type', 'localhostProfile'].includes(x));
      if (sk) return strict(`${path}.seccompProfile.${sk}`);
      if (!['RuntimeDefault', 'Localhost', 'Unconfined'].includes(sp.type))
        return invalid(`${path}.seccompProfile.type: Unsupported value: "${sp.type ?? ''}": supported values: "Localhost", "RuntimeDefault", "Unconfined"`);
    }
    return '';
  }
  /* kind v1.37 (cap-b9 out-p3): pehle se bane object par `kubectl apply` ek patch bhejta hai. Decode error mein patch Go-map ki
     tarah, quotes ke saath dikhta hai: nayi last-applied copy, phir badle hue map fields. Lists (containers, ports…) nahi chhapti,
     sirf unke upar ke khaali map[] (containers badle → spec:map[template:map[spec:map[]]]). */
  const goMap = v => v === null ? '<nil>' : Array.isArray(v) ? '[' + v.map(goMap).join(' ') + ']'
    : typeof v === 'object' ? 'map[' + Object.keys(v).sort().map(k => k + ':' + goMap(v[k])).join(' ') + ']' : String(v);
  function patchTouches(a, b) {   // kya a→b mein kuch bhi badla (lists bhi)?
    return JSON.stringify(a) !== JSON.stringify(b);
  }
  function patchMap(a, b) {
    const walk = (x, y) => {
      const out = {};
      for (const k of new Set([...Object.keys(x || {}), ...Object.keys(y || {})])) {
        const p = x?.[k], q = y?.[k];
        if (!patchTouches(p, q)) continue;
        if (Array.isArray(p) || Array.isArray(q)) continue;
        out[k] = q === undefined ? null : q && typeof q === 'object' && p && typeof p === 'object' ? walk(p, q) : q;
      }
      return out;
    };
    return walk(a, b);
  }
  function decodeError(err, s, doc, viaApply, file, last) {
    const [patchWhy, createWhy] = err.slice(1).split('\u0002');
    if (s.cluster.deleted && viaApply) return `Error from server (BadRequest): error when creating "${file}": ${doc.kind} in version "${doc.apiVersion.split('/').pop()}" cannot be handled as a ${doc.kind}: ${createWhy || patchWhy}`;
    if (!viaApply && /^strict/.test(patchWhy)) return 'Error from server (BadRequest): ' + patchWhy;
    const applied = goJSON({ ...doc, metadata: { annotations: {}, ...doc.metadata } }) + '\n';
    const diff = patchMap(last, doc), patch = viaApply ? { ...diff, metadata: { ...(diff.metadata || {}), annotations: { ...(diff.metadata?.annotations || {}), 'kubectl.kubernetes.io/last-applied-configuration': applied } } } : diff;
    return 'The request is invalid: patch: Invalid value: ' + JSON.stringify(goMap(patch)) + ': ' + patchWhy;
  }

  // Asli API server jaisa check. '' = sab theek; warna asli error ka text.
  function validateDoc(doc, original) {
    if (!doc || doc.apiVersion !== original.apiVersion || doc.kind !== original.kind ||
        doc.metadata?.name !== original.metadata.name || (doc.metadata.namespace || 'payments') !== 'payments')
      return '(simulator) Kind, version, naam aur namespace is mission ke object se milao.';
    // '\u0001' = decode error; install() asli roop banata hai (apply → patch wala lamba message, kind cap-b9 out-p3).
    const strict = field => `\u0001strict decoding error: unknown field "${field}"`;
    const extra = (obj, allowed) => Object.keys(obj || {}).find(k => !allowed.includes(k));
    const invalid = msg => `The ${doc.kind} "${doc.metadata.name}" is invalid: ${msg}`;
    const topKeys = doc.kind === 'Secret' ? ['type','data','stringData','immutable'] : doc.kind === 'ConfigMap' ? ['data','binaryData','immutable'] :
      doc.kind === 'RoleBinding' ? ['subjects','roleRef'] : doc.kind === 'ValidatingWebhookConfiguration' ? ['webhooks'] : ['spec'];
    const field = extra(doc, ['apiVersion','kind','metadata', ...topKeys]);
    if (field) return strict(field);
    // CRD: mission ka precheck jaanchta hai (versions, storage, storedVersions) — Pod wale spec checks yahan nahi lagte.
    if (doc.kind === 'CustomResourceDefinition') return '';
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
    // kind v1.37 (batch 8): webhook ke asli errors — failurePolicy, selector operator, In/NotIn bina values.
    if (doc.kind === 'ValidatingWebhookConfiguration') {
      if (!Array.isArray(doc.webhooks)) return invalid('webhooks: Required value');
      for (const [i, w] of doc.webhooks.entries()) {
        const at = `webhooks[${i}]`;
        const key = extra(w, ['name','clientConfig','rules','failurePolicy','matchPolicy','namespaceSelector','objectSelector','sideEffects','timeoutSeconds','admissionReviewVersions','matchConditions']);
        if (key) return strict(at + '.' + key);
        if (w.failurePolicy != null && !['Fail','Ignore'].includes(w.failurePolicy))
          return invalid(`${at}.failurePolicy: Unsupported value: "${w.failurePolicy}": supported values: "Fail", "Ignore"`);
        for (const sel of ['namespaceSelector','objectSelector']) {
          const sk = extra(w[sel], ['matchLabels','matchExpressions']);
          if (sk) return strict(`${at}.${sel}.${sk}`);
          for (const [j, e] of (w[sel]?.matchExpressions || []).entries()) {
            const ex = `${at}.${sel}.matchExpressions[${j}]`;
            if (!['In','NotIn','Exists','DoesNotExist'].includes(e?.operator)) return invalid(`${ex}.operator: Invalid value: "${e?.operator ?? ''}": not a valid selector operator`);
            if (['In','NotIn'].includes(e.operator) && !(e.values || []).length) return invalid(`${ex}.values: Required value: must be specified when \`operator\` is 'In' or 'NotIn'`);
          }
        }
      }
      return '';
    }
    // RoleBinding ka roleRef ban jaane ke baad nahi badalta (kind v1.37 ka asli error).
    if (doc.kind === 'RoleBinding') {
      const ref = doc.roleRef || {}, old = original.roleRef || {};
      if (['apiGroup','kind','name'].some(k => ref[k] !== old[k]))
        return invalid('roleRef: Invalid value: ' + JSON.stringify({ APIGroup: ref.apiGroup ?? '', Kind: ref.kind ?? '', Name: ref.name ?? '' }) + ': field is immutable');
      return '';
    }
    if (doc.kind === 'NetworkPolicy' || doc.kind === 'PodDisruptionBudget') {
      const unknown = extra(doc.spec, doc.kind === 'NetworkPolicy' ? ['podSelector','policyTypes','ingress','egress'] :
        ['minAvailable','maxUnavailable','selector','unhealthyPodEvictionPolicy']);
      return unknown ? strict('spec.' + unknown) : '';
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
        return invalid(`spec.clusterIPs[0]: Invalid value: ["${sp.clusterIP}"]: may not change once set`);   // kind v1.37 (batch 8, out-y)
      if (!Array.isArray(sp.ports) || !sp.ports.length) return invalid('spec.ports: Required value');
      for (const [i, p] of sp.ports.entries())
        if (!Number.isInteger(p?.port) || p.port < 1 || p.port > 65535) return invalid(`spec.ports[${i}].port: Invalid value: ${JSON.stringify(p?.port)}: must be between 1 and 65535, inclusive`);
      return '';
    }
    // kind v1.37 (batch 6): maxSurge aur maxUnavailable dono 0 → rollout aage badh hi nahi sakta.
    const ru = doc.spec?.strategy?.rollingUpdate;
    // String value quotes ke saath aati hai: Invalid value: "0%" (kind capture).
    if (doc.kind==='Deployment' && ru && [ru.maxSurge, ru.maxUnavailable].every(v => v === 0 || v === '0%' || v === '0'))
      return invalid(`spec.strategy.rollingUpdate.maxUnavailable: Invalid value: ${typeof ru.maxUnavailable === 'string' ? '"' + ru.maxUnavailable + '"' : 0}: may not be 0 when \`maxSurge\` is 0`);
    if (doc.kind==='Deployment' && doc.spec?.strategy?.type==='Recreate' && doc.spec.strategy.rollingUpdate!=null)
      return invalid("spec.strategy.rollingUpdate: Forbidden: may not be specified when strategy `type` is 'Recreate'");
    // kind v1.37 (batch 7): StatefulSet ke volumeClaimTemplates bante hi pakke. Asli error mein naya value Go-struct JSON jaisa aata hai.
    const sorted = v => JSON.stringify(v ?? null, (k, x) => x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort()) : x);
    if (doc.kind === 'StatefulSet' && sorted(doc.spec?.volumeClaimTemplates) !== sorted(original.spec?.volumeClaimTemplates)) {
      const vct = (doc.spec?.volumeClaimTemplates || []).map(t => { const sp = t.spec || {}, r = sp.resources || {};
        return { name: t.metadata?.name ?? '', Spec: { AccessModes: sp.accessModes ?? null, Selector: null, Resources: { Limits: r.limits ?? null, Requests: r.requests ?? null },
          VolumeName: sp.volumeName ?? '', StorageClassName: sp.storageClassName ?? null, VolumeMode: sp.volumeMode ?? 'Filesystem', DataSource: null, DataSourceRef: null, VolumeAttributesClassName: null },
          Status: { Phase: 'Pending', AccessModes: null, Capacity: null, Conditions: null, AllocatedResources: null, AllocatedResourceStatuses: null,
            CurrentVolumeAttributesClassName: null, ModifyVolumeStatus: null, HealthStatus: null } }; });
      return invalid('spec.volumeClaimTemplates: Invalid value: ' + JSON.stringify(vct) + ': field is immutable');
    }
    const job = doc.kind === 'CronJob' || doc.kind === 'Job';
    const specKeys = doc.kind === 'CronJob' ? ['schedule','timeZone','suspend','concurrencyPolicy','jobTemplate','startingDeadlineSeconds','successfulJobsHistoryLimit','failedJobsHistoryLimit'] :
      doc.kind === 'Job' ? ['parallelism','completions','activeDeadlineSeconds','podFailurePolicy','successPolicy','backoffLimit','backoffLimitPerIndex','maxFailedIndexes',
        'selector','manualSelector','template','ttlSecondsAfterFinished','completionMode','suspend','podReplacementPolicy','managedBy'] :
      doc.kind === 'StatefulSet' ? ['replicas','selector','template','serviceName','updateStrategy','podManagementPolicy','volumeClaimTemplates','minReadySeconds','revisionHistoryLimit','persistentVolumeClaimRetentionPolicy','ordinals'] :
      doc.kind === 'DaemonSet' ? ['selector','template','updateStrategy','minReadySeconds','revisionHistoryLimit'] :
      ['replicas','selector','template','strategy','minReadySeconds','revisionHistoryLimit','paused','progressDeadlineSeconds'];
    const unknownSpec = extra(doc.spec, specKeys);
    if (unknownSpec) return strict('spec.' + unknownSpec);
    const prefix = doc.kind === 'CronJob' ? 'spec.jobTemplate.spec.template.spec' : 'spec.template.spec';
    const ps = podSpec(doc);
    if (!Array.isArray(ps?.containers) || !ps.containers.length) return invalid(`${prefix}.containers: Required value`);
    if (ps.initContainers != null && !Array.isArray(ps.initContainers)) return invalid(`${prefix}.initContainers: expected an array`);
    const unknown = extra(ps, PODSPEC_KEYS);
    if (unknown) return strict(`${prefix}.${unknown}`);
    const scErr = securityContextError(ps.securityContext, `${prefix}.securityContext`, true, doc, invalid, strict);
    if (scErr) return scErr;
    for (const [i, t] of (ps.topologySpreadConstraints || []).entries())
      if (t?.nodeTaintsPolicy != null && !['Honor','Ignore'].includes(t.nodeTaintsPolicy))
        return invalid(`${prefix}.topologySpreadConstraints[${i}].nodeTaintsPolicy: Unsupported value: "${t.nodeTaintsPolicy}": supported values: "Honor", "Ignore"`);
    if(ps.nodeSelector!=null && (typeof ps.nodeSelector!=='object' || Array.isArray(ps.nodeSelector) || Object.values(ps.nodeSelector).some(x=>typeof x!=='string')))
      return invalid(prefix+'.nodeSelector: expected a map of labels');
    if(ps.tolerations!=null && (!Array.isArray(ps.tolerations) || ps.tolerations.some(t=>!t || typeof t!=='object')))
      return invalid(prefix+'.tolerations: expected a list of tolerations');
    const required=ps.affinity?.nodeAffinity?.requiredDuringSchedulingIgnoredDuringExecution;
    if(required!=null){
      const field=prefix+'.affinity.nodeAffinity.requiredDuringSchedulingIgnoredDuringExecution.nodeSelectorTerms';
      if(!Array.isArray(required.nodeSelectorTerms) || !required.nodeSelectorTerms.length)return invalid(field+': Required value');
      for(const t of required.nodeSelectorTerms){
        if(!t || typeof t!=='object')return invalid(field+': expected a node selector term');
        for(const key of ['matchFields','matchExpressions']){
          if(t[key]==null)continue;
          if(!Array.isArray(t[key]) || t[key].some(e=>!e?.key || !['In','NotIn','Exists','DoesNotExist','Gt','Lt'].includes(e.operator) || (e.values!=null && !Array.isArray(e.values))))
            return invalid(field+'.'+key+': invalid node selector requirement');
        }
      }
    }
    const strategyKey=doc.kind==='Deployment'?'strategy':'updateStrategy', strategy=doc.spec?.[strategyKey];
    if(strategy!=null){
      const field='spec.'+strategyKey;
      const k=extra(strategy,['type','rollingUpdate']);
      if(k)return strict(field+'.'+k);
      const other=doc.kind==='Deployment'?'Recreate':'OnDelete';
      if(strategy.type!=null && !['RollingUpdate',other].includes(strategy.type))return invalid(field+'.type: Unsupported value: "'+strategy.type+'": supported values: "'+other+'", "RollingUpdate"');
      const ru=strategy.rollingUpdate;
      const sub=extra(ru,doc.kind==='StatefulSet'?['partition','maxUnavailable']:['maxSurge','maxUnavailable']);
      if(sub)return strict(field+'.rollingUpdate.'+sub);
      if(ru?.partition!=null && (!Number.isInteger(ru.partition) || ru.partition<0))return invalid(field+'.rollingUpdate.partition: must be greater than or equal to 0');
      // maxSurge+maxUnavailable dono 0 wala check upar hai (string value quotes ke saath).
    }
    if (!job) {
      const want = JSON.stringify(original.spec.selector), got = JSON.stringify(doc.spec.selector);
      if (want !== got) return invalid('spec.selector: Invalid value: ' + got + ': field is immutable');
      const labels = doc.spec.template?.metadata?.labels || {};
      if (Object.entries(doc.spec.selector?.matchLabels || {}).some(([k, v]) => labels[k] !== v))
        return invalid('spec.template.metadata.labels: Invalid value: ' + JSON.stringify(labels) + ': `selector` does not match template `labels`');
      if (doc.spec.replicas != null && (!Number.isInteger(doc.spec.replicas) || doc.spec.replicas < 0)) return invalid('spec.replicas: Invalid value: ' + JSON.stringify(doc.spec.replicas) + ': must be greater than or equal to 0');
    } else if (doc.kind === 'Job') {
      // kind v1.37 (batch 8): Job mein restartPolicy Always (ya khaali) → yahi error.
      if (!['Never','OnFailure'].includes(ps.restartPolicy)) return invalid(`${prefix}.restartPolicy: Required value: valid values: "OnFailure", "Never"`);
      if (doc.spec.backoffLimit != null && (!Number.isInteger(doc.spec.backoffLimit) || doc.spec.backoffLimit < 0)) return invalid('spec.backoffLimit: Invalid value: ' + JSON.stringify(doc.spec.backoffLimit) + ': must be greater than or equal to 0');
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
      // kind v1.37 (cap-b10 out-ro4): ek naam ke do volumes.
      if (ps.volumes.slice(0, i).some(x => x?.name === v.name)) return invalid(`${prefix}.volumes[${i}].name: Duplicate value: "${v.name}"`);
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
        const cscErr = securityContextError(ctr.securityContext, `${path}.securityContext`, false, doc, invalid, strict);
        if (cscErr) return cscErr;
        if (ctr.restartPolicy != null && !(group === 'initContainers' ? ['Always'] : ['Always','Never','OnFailure']).includes(ctr.restartPolicy))
          return invalid(`${path}.restartPolicy: Unsupported value: "${ctr.restartPolicy}"`);
        for (const k of ['args','command']) if (ctr[k] != null && !(Array.isArray(ctr[k]) && ctr[k].every(x => typeof x === 'string'))) return invalid(`${path}.${k}: expected a list of strings`);
        for (const r of ['limits','requests']) for (const v of Object.values(ctr.resources?.[r] || {})) if (Number.isNaN(qty(v))) return qtyError(doc.kind);
        // request > limit → asli error (kind v1.37, 2026-12-04: "... must be less than or equal to memory limit of 64Mi")
        for (const [res, lim] of Object.entries(ctr.resources?.limits || {})) {
          const req = ctr.resources?.requests?.[res];
          if (req != null && qty(req) > qty(lim)) return invalid(`${path}.resources.requests: Invalid value: "${req}": must be less than or equal to ${res} limit of ${lim}`);
        }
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
          // StatefulSet: volumeClaimTemplates ke naam bhi volume hain.
          if (![...(ps.volumes || []), ...(doc.kind === 'StatefulSet' ? (doc.spec.volumeClaimTemplates || []).map(t => t.metadata || {}) : [])].some(v => v?.name === mount.name)) return invalid(`${path}.volumeMounts[${j}].name: Not found: "${mount.name}"`);
          // kind v1.37 (cap-b10 out-ro4): ek hi jagah do mounts.
          if (ctr.volumeMounts.slice(0, j).some(x => x?.mountPath === mount.mountPath)) return invalid(`${path}.volumeMounts[${j}].mountPath: Invalid value: "${mount.mountPath}": must be unique`);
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

  /* kubectl apply 3-way merge (sirf env ke liye, review b10/b11): live container ka jo env var na nayi file mein hai,
     na pichhli apply wali file (last-applied) mein — woh `kubectl set env` se aaya tha. Asli apply use nahi chhedta. */
  function keepLiveEnv(doc, live, last) {
    const ctrs = d => podSpec(d || {})?.containers || [];
    for (const c of ctrs(doc)) {
      const lc = ctrs(live).find(x => x.name === c.name), pc = ctrs(last).find(x => x.name === c.name);
      const extra = (lc?.env || []).filter(e => !(c.env || []).some(x => x.name === e.name) && !(pc?.env || []).some(x => x.name === e.name));
      if (extra.length) c.env = [...(c.env || []), ...KG.cloneCluster(extra)];
    }
  }
  // kubectl v1.37 (kind capture 2026-12-11): rollout undo ki warning — sab missions mein yahi ek text.
  const undoWarn = (plural, name) => `Warning: resource ${plural}/${name} was previously managed with 'kubectl apply'. Rolling back will not update the kubectl.kubernetes.io/last-applied-configuration annotation, which may cause unexpected behavior on future 'kubectl apply' operations. Consider using 'kubectl apply' with your previous configuration file instead.`;
  const CLUSTER_SCOPED = /^(?:nodes?|no|pv|persistentvolumes?|crds?|customresourcedefinitions?(?:\.apiextensions\.k8s\.io)?|sc|storageclass(?:es)?|ns|namespaces?|clusterroles?|clusterrolebindings?|priorityclass(?:es)?|ingressclass(?:es)?|storageversionmigrations?)$/;
  const TYPE_KEY = { cm: 'configmaps', configmap: 'configmaps', configmaps: 'configmaps', secret: 'secrets', secrets: 'secrets', sa: 'serviceaccounts', serviceaccount: 'serviceaccounts',
    serviceaccounts: 'serviceaccounts', cj: 'cronjobs', cronjob: 'cronjobs', cronjobs: 'cronjobs', job: 'jobs', jobs: 'jobs', ing: 'ingresses', ingress: 'ingresses', ingresses: 'ingresses',
    netpol: 'networkpolicies', networkpolicy: 'networkpolicies', networkpolicies: 'networkpolicies', pvc: 'pvcs', pvcs: 'pvcs', persistentvolumeclaim: 'pvcs', persistentvolumeclaims: 'pvcs',
    pv: 'pvs', pvs: 'pvs', persistentvolumes: 'pvs', role: 'roles', roles: 'roles', rolebinding: 'rolebindings', rolebindings: 'rolebindings', hpa: 'hpas', horizontalpodautoscalers: 'hpas',
    pdb: 'pdbs', poddisruptionbudgets: 'pdbs', ep: 'endpoints', endpoints: 'endpoints', endpointslices: 'endpointslices', sts: 'statefulsets', statefulset: 'statefulsets', statefulsets: 'statefulsets',
    ds: 'daemonsets', daemonset: 'daemonsets', daemonsets: 'daemonsets', rs: 'replicasets', replicaset: 'replicasets', replicasets: 'replicasets', deploy: 'deployments', deployment: 'deployments',
    deployments: 'deployments', svc: 'services', service: 'services', services: 'services', sc: 'storageclasses', storageclass: 'storageclasses', storageclasses: 'storageclasses',
    limitrange: 'limitranges', limitranges: 'limitranges', quota: 'resourcequotas', resourcequota: 'resourcequotas', resourcequotas: 'resourcequotas', ns: 'namespaces', namespace: 'namespaces',
    namespaces: 'namespaces', all: 'all', crd: 'crds', crds: 'crds', customresourcedefinitions: 'crds', ingressclass: 'ingressclasses', ingressclasses: 'ingressclasses', leases: 'leases' };
  /* Har mission ke aakhri rules (mission ke apne rules pehle chalte hain). Review b10/b11 ke baad:
     - -n <doosra namespace> → saaf note (pehle payments ka data dikhta tha)
     - logs -l <selector> → har milte Pod ka mission wala logs rule (kubectl: selector ke saath default --tail=10)
     - version → kind v1.37 ka asli output
     - jo object type mission mein bana hi nahi → saaf (simulator) note, jhootha "No resources found" nahi */
  function fallbacks(responses) {
    const nsOf = a => { for (let i = 0; i < a.length; i++) { const g = a[i].match(/^(?:-n|--namespace)(?:=(.+))?$/) || a[i].match(/^-n(\w[\w-]*)$/);
      if (g) return g[1] ?? a[i + 1]; } return null; };
    return [
      { re: /^kubectl (.+)$/, out: (s, m) => {
        if (!m.length) return '';
        const a = words(m[1]), ns = nsOf(a);
        if (!ns || ns === 'payments' || a.includes('-A') || a.includes('--all-namespaces')) return { pass: true };
        if (['get', 'describe'].includes(a[0]) && CLUSTER_SCOPED.test((a[1] || '').split('/')[0])) return { pass: true };
        return `(simulator) Is incident ka saara saamaan namespace payments mein hai. Namespace "${ns}" ko yeh simulator nahi dikhata. -n hata do (ya -n payments likho).`;
      } },
      rule('logs (.*(?:-l|--selector)[ =].*)', (s, m) => {
        const a = words(m[1]); let sel = '', tail = 10, prev = false, prefix = false;
        for (let i = 0; i < a.length; i++) {
          const x = a[i];
          if (x === '-l' || x === '--selector') sel = a[++i] || '';
          else if (/^(?:-l|--selector)=/.test(x)) sel = x.split('=').slice(1).join('=');
          else if (x === '--tail') tail = Number(a[++i]);
          else if (/^--tail=/.test(x)) tail = Number(x.slice(7));
          else if (x === '-p' || x === '--previous' || x === '--previous=true') prev = true;
          else if (x === '--prefix' || x === '--prefix=true') prefix = true;
          else if (x === '-f' || x === '--follow') return '(simulator) logs -f (follow) yahan nahi chalta. Bina -f chalao.';
          else if (!/^-/.test(x) && !/^(?:-c|--container|--since|--max-log-requests)$/.test(a[i - 1] || '')) return bad('error: only one of a pod name or a selector (-l) can be given');
        }
        const want = sel.split(',').filter(Boolean).map(t => t.match(/^([^=!]+)(!=|==|=)(.*)$/));
        if (!sel || want.some(t => !t)) return bad('error: selector chahiye, jaise -l app=web');
        const pods = (s.cluster.pods || []).filter(p => want.every(([, k, op, v]) => (p.labels?.[k] === v) === (op !== '!=')));
        if (!pods.length) return 'No resources found in payments namespace.';
        const self = responses.length, out = [];
        for (const p of pods) {
          const cmd = `kubectl logs ${p.name}${prev ? ' --previous' : ''}`; let text = null;
          for (const r of responses.slice(0, self)) {
            const mm = cmd.match(r.re); if (!mm) continue;
            const t = typeof r.out === 'function' ? r.out(s, mm) : r.out;
            if (t && typeof t === 'object' && t.pass) continue;
            text = t; break;
          }
          if (text == null || (typeof text === 'object' && text.unscripted)) return { unscripted: 'kubectl logs -l' };
          if (typeof text === 'object' && text.err) return text;
          let lines = String(text).split('\n').filter((l, i, arr) => !/^Found \d+ pods, using pod\//.test(l) && !(l === '' && i === arr.length - 1));
          if (tail >= 0) lines = lines.slice(Math.max(0, lines.length - tail));
          const ctr = podSpec(s.cluster.manifest || {})?.containers?.[0]?.name || 'main';
          out.push(...lines.map(l => prefix ? `[pod/${p.name}/${ctr}] ${l}` : l));
        }
        return out.join('\n');
      }),
      rule('version((?: --client(?:=true)?| -o[ =]?(?:yaml|json))*)', (s, m) => /--client/.test(m[1]) ? 'Client Version: v1.37.2\nKustomize Version: v5.8.1'
        : 'Client Version: v1.37.2\nKustomize Version: v5.8.1\nServer Version: v1.37.0'),
      rule('(get|describe) ([\\w.-]+)(?:/\\S+)?(.*)', (s, m) => {
        const type = m[2].split(',')[0].replace(/\.(?:apps|batch|networking\.k8s\.io|policy|v1|autoscaling)$/, ''), key = TYPE_KEY[type];
        if (!key || ['pods', 'events', 'nodes'].includes(key)) return { pass: true };
        if ((Array.isArray(s.cluster[key]) && s.cluster[key].length) || s.cluster.custom?.[type]) return { pass: true };
        return `(simulator) Is mission mein "${type}" ka data nahi banaya gaya (asli cluster mein ho sakta hai). Is incident ke saboot pods, ${s.cluster.manifest?.kind ? s.cluster.manifest.kind.toLowerCase() + ', ' : ''}events, logs aur describe mein hain.`;
      }),
    ];
  }
  function mission(spec) {
    const original = KG.yaml.parse(spec.source);
    const cluster = { ...spec.cluster, manifest: storedManifest(original), evidence: {}, fixedAt: null };
    function install(s, doc, verb = 'configured', viaApply = false) {
      const fileDoc = viaApply ? KG.cloneCluster(doc) : null;
      if (viaApply && !s.cluster.deleted) keepLiveEnv(doc, s.cluster.manifest, s.cluster.lastApplied || original);
      // manageDeletion: object delete hua toh naya selector chalega; dobara bana toh live selector se milao (kind batch 13).
      let ref = original;
      if (spec.manageDeletion && doc?.spec?.selector !== undefined && original?.spec?.selector !== undefined)
        ref = { ...original, spec: { ...original.spec, selector: s.cluster.deleted ? doc.spec.selector : (s.cluster.manifest?.spec?.selector ?? original.spec.selector) } };
      // preValidate (batch 13, Ingress): string = asli error; true = mission ne khud jaanch liya (validateDoc workload ke liye bana hai).
      const pre = spec.preValidate?.(s, doc, viaApply);
      let error = (typeof pre === 'string' && pre) || (pre === true ? '' : validateDoc(doc, ref)) || spec.precheck?.(s, doc) || '';
      if (error.startsWith('\u0001')) error = decodeError(error, s, doc, viaApply, spec.file, s.cluster.manifest);
      if (error) return bad(error);
      // detectUnchanged (opt-in): wahi file dobara apply → asli kubectl "unchanged" bolta hai, cluster kuch nahi badalta.
      if (spec.detectUnchanged && viaApply && !s.cluster.deleted && goJSON(storedManifest(doc)) === goJSON(s.cluster.manifest)) {
        s.cluster.lastApplied = fileDoc; return `${spec.resource}/${original.metadata.name} unchanged`;
      }
      // Namespace ki policy ki Warning (jaise Pod Security "would violate") — scale mein template nahi jaata, toh warning nahi.
      const warning = verb === 'scaled' ? '' : spec.applyWarning?.(s, doc) || '';
      if (spec.manageDeletion && s.cluster.deleted) { s.cluster.deleted=false; verb='created'; }
      s.cluster.manifest = storedManifest(doc);
      if (fileDoc) s.cluster.lastApplied = fileDoc;
      if (spec.onInstall) spec.onInstall(s, doc);
      changed(s);
      // afterInstall: output ke baad ek (simulator) line, jaise "Job ko chalne diya" (review b10/b11: time-skip bina bataaye)
      return warning + `${spec.resource}/${original.metadata.name} ${verb}` + (spec.afterInstall?.(s, doc) || '');
    }
    const files = { ...spec.files, [spec.file]: { editable: true, content: spec.source, desc: spec.fileDesc || 'ChaiPay ki release file',
      apply: (s, text, docs) => docs?.length === 1 ? install(s, docs[0], undefined, true) : bad('error: ek manifest chahiye') } };
    // Mission ke jaane-pehchaane objects ke naam (generic engine inhe nahi jaanta, isliye uske paas bhejna = jhootha NotFound).
    const known = c => [...(c.pods || []), ...(c.deployments || []), ...(c.services || [])].flatMap(x => [x?.name, x?.labels?.['job-name']])
      .concat(c.manifest?.metadata?.name, spec.names ? spec.names(c) : []).filter(Boolean);
    const responses = [...spec.reads, ...spec.writes(install), remote('(\\S+)', '(.+)', (s, m) => {
      const name = m[1].replace(/^(pod|deploy(?:ment)?|job|sts|statefulset|ds|daemonset)\//, '');
      if (!known(s.cluster).includes(name)) return notFound('pods', name);
      // strict mission: image mein shell/tools hain (python, busybox) — "tool nahi mila" bolna galat hoga.
      return spec.strict ? { unscripted: 'kubectl exec ' + words(m[2])[0] } : missingTool(words(m[2])[0]);
    })];
    responses.push(...fallbacks(responses));
    // strict: payments ke get/describe/logs/top jo kisi maujood object ka naam lete hain, par script mein nahi → saaf note.
    if (spec.strict) responses.push({ re: /^kubectl (.+)$/, out: (s, m) => {
      const a = words(m?.[1] || ''); let ns = 'payments';
      for (let i = 0; i < a.length; i++) {
        const g = a[i].match(/^(?:-n|--namespace)(?:=(.*))?$/);
        if (g) { ns = g[1] ?? a[i + 1]; a.splice(i, g[1] != null ? 1 : 2); i--; }
      }
      if (ns !== 'payments' || !['get', 'describe', 'logs', 'top'].includes(a[0])) return { pass: true };
      const names = new Set(known(s.cluster));
      // strictTypes: in resource types ke baaki roop (-A, --show-labels, -o jsonpath…) bhi "scripted nahi" — jhootha khaali jawab nahi.
      const types = spec.strictTypes ? new RegExp('^(?:' + spec.strictTypes + ')(?:\\.[\\w.]+)?(?:/.*)?$') : null;
      return a.slice(1).some(x => names.has(x.replace(/^[\w.-]+\//, '')) || (types && types.test(x))) ? { unscripted: 'kubectl ' + a[0] } : { pass: true };
    } });
    return { type: 'terminal', title: '🖥️ Terminal mein jaanch', goal: spec.goal, namespace: 'payments', cluster, responses, files,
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
              svcPorts: { 80: c => 8080|null, 9090: c => 9090 } (kai ports; clientsOnly ke saath),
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
  const nginxError = (code, reason) => `<html>\n<head><title>${code} ${reason}</title></head>\n<body>\n<center><h1>${code} ${reason}</h1></center>\n<hr><center>nginx/1.27.5</center>\n</body>\n</html>`;
  const nginxWelcome = '<!DOCTYPE html>\n<html>\n<head>\n<title>Welcome to nginx!</title>\n<style>\nhtml { color-scheme: light dark; }\nbody { width: 35em; margin: 0 auto;\nfont-family: Tahoma, Verdana, Arial, sans-serif; }\n</style>\n</head>\n<body>\n<h1>Welcome to nginx!</h1>\n<p>If you see this page, the nginx web server is successfully installed and\nworking. Further configuration is required.</p>\n\n<p>For online documentation and support please refer to\n<a href="http://nginx.org/">nginx.org</a>.<br/>\nCommercial support is available at\n<a href="http://nginx.com/">nginx.com</a>.</p>\n\n<p><em>Thank you for using nginx.</em></p>\n</body>\n</html>';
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
      const toSvc = o.host && (svcNames.includes(name) || name === o.svcIP);
      // svcGone: Service delete hui → uska DNS naam nahi milta (curl exit 6), batch 9
      if (toSvc && name !== o.svcIP && o.svcGone?.(s.cluster)) return { unknown: name };
      const be = backends.find(b => b.ip === name);
      if (!toSvc && !be) return { unknown: name };
      const port = dest.port ? Number(dest.port) : dest.protocol === 'https:' ? 443 : 80;
      return { name, ip: toSvc ? o.svcIP : be.ip, port, path: (dest.pathname || '/') + (dest.search || ''), https: dest.protocol === 'https:',
        // svcPorts: { 80: c => 8080 | null, 9090: c => 9090 } — kai ports wali Service (batch 9); null = us port ke Endpoints khaali
        via: toSvc ? 'svc' : be, backendPort: toSvc ? (o.svcPorts ? o.svcPorts[port]?.(s.cluster) ?? null : port === svcPort ? o.endpointPort(s.cluster) : null) : port };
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
      const r = o.serve(s.cluster, t.path, t.backendPort, client, t.via, method);
      if (o.onRequest) o.onRequest(s,r,t,client);
      if (r.code) logHit(s, t, r, method, ua, client);
      if (r.code >= 400 && kind === 'python' && !r.raw) return { ...r, body: pyErrorPage(r.code) };
      return r;
    }
    function headerBlock(r, path) {
      const len = bodyBytes(r);
      const date = 'Date: ' + (r.date || 'Thu, 03 Dec 2026 18:07:05 GMT') + '\n';
      if (kind === 'python') {
        const srv = `Server: ${r.server || 'SimpleHTTP/0.6'} Python/3.12.16\n`;
        if (r.headers) return `HTTP/1.0 ${r.code} ${r.reason || reasons.python[r.code]}\n${srv}${date}${r.headers}`;
        return r.code < 400
          ? `HTTP/1.0 ${r.code} OK\n${srv}${date}Content-type: text/html\nContent-Length: ${len}\nLast-Modified: Thu, 03 Dec 2026 18:06:40 GMT\n`
          : `HTTP/1.0 ${r.code} File not found\n${srv}${date}Connection: close\nContent-Type: text/html;charset=utf-8\nContent-Length: ${len}\n`;
      }
      // r.headers (nginx): Content-Type ke baad ki asli lines, jaise Last-Modified / ETag / Accept-Ranges (kind capture)
      if (r.headers) return `HTTP/1.1 ${r.code} ${reasons.nginx[r.code]}\nServer: nginx/1.27.5\n${date}${r.headers}`;
      return `HTTP/1.1 ${r.code} ${reasons.nginx[r.code]}\nServer: nginx/1.27.5\n${date}Content-Type: ${path.endsWith('.txt') ? 'text/plain' : 'text/html'}\nContent-Length: ${len}\nConnection: keep-alive\n`;
    }
    function evidence(s, r, t, shown, client) {
      if (shown && o.onSeen) o.onSeen(s, r, t, shown, client);
      return shown;
    }
    const clientOf = (s, m) => o.clients.find(c => c.name === m[1]) || o.clients[0];
    function curl(s, m, client) {
      if (o.clientPresent && !o.clientPresent(s.cluster,client)) return notFound('pods',client.name);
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
      const write = (opt('--write-out', 'w') || '').replace(/%\{(?:http_code|response_code)\}/g, String(r.code || '000'))
        .replace(/%\{size_download\}/g, String(r.code && !head ? bodyBytes(r) : 0)).replace(/%\{time_total\}/g, r.time || '0.004211').replace(/\\n/g, '\n');
      if (r.timeout) {
        const limit = Number(opt('--max-time', 'm') ?? opt('--connect-timeout'));
        const msg = Number.isFinite(limit) && limit > 0 ? `curl: (28) Connection timed out after ${Math.round(limit * 1000) + (limit === 3 && opt('--connect-timeout') ? 8 : 7)} milliseconds`
          : `curl: (28) Failed to connect to ${t.name} port ${t.port} after 134707 ms: Could not connect to server`;
        return fail(28, (Number.isFinite(limit) && limit > 0 ? '' : '(simulator: ~2 min 15 s intezaar ke baad)\n') + msg, write);
      }
      if (!r.code) return fail(7, `curl: (7) Failed to connect to ${t.name} port ${t.port} after ${r.ms ?? 2} ms: Could not connect to server`, write);
      if (r.code === 302 && (flags.includes('L') || args.includes('--location')) && r.headers?.startsWith('Location:')) {
        const host = new URL(r.headers.slice(9).trim()).hostname;
        return fail(6, `curl: (6) Could not resolve host: ${host}`,write);
      }
      if (r.code >= 400 && (flags.includes('f') || args.includes('--fail')))
        return fail(22, `curl: (22) The requested URL returned error: ${r.code}`, write);
      const headers = head || flags.includes('i') || args.includes('--include');
      const output = opt('--output', 'o');
      const body = !head && output == null && r.body ? r.body + '\n' : '';
      const shown = (output != null ? '' : (headers ? headerBlock(r, t.path) + '\n' : '') + (head ? '' : body)) + write;
      evidence(s, r, t, shown.trimEnd(), client);
      return (meter(bodyBytes(r)) + shown).trimEnd();
    }
    function wget(s, m, client) {
      if (o.clientPresent && !o.clientPresent(s.cluster,client)) return notFound('pods',client.name);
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
      rule(`describe ${svc}(?:[ /]${o.host})?`, s => { const out = record(s, 'endpoint',
        `Name:                     ${o.host}\nNamespace:                payments\nLabels:                   <none>\nAnnotations:              <none>\n` +
        `Selector:                 app=${o.selectorApp || o.host}\nType:                     ClusterIP\nIP Family Policy:         SingleStack\nIP Families:              IPv4\n` +
        `IP:                       ${o.svcIP}\nIPs:                      ${o.svcIP}\nPort:                     <unset>  ${svcPort}/TCP\nTargetPort:               ${epPort(s)}/TCP\n` +
        `Endpoints:                ${ready(s).map(b => b.ip + ':' + epPort(s)).join(',') || ''}\nSession Affinity:         None\n` +
        (extraLines(s) || `Internal Traffic Policy:  Cluster\n`) + `Events:                   <none>`);
        if (o.onDescribe) o.onDescribe(s, out);
        return out; }),
      remote(clientRe, 'wget(?: (.*))?', (s, m) => wget(s, m, clientOf(s, m))),
      remote(clientRe, 'curl(?: (.*))?', (s, m) => curl(s, m, clientOf(s, m))),
    ];
    if (o.clientsOnly) return rules.slice(-2);
    if (o.bare !== false) {
      rules.push({ re: /^curl(?: (.*))?$/, out: (s, m) => m.length ? curl(s, [m[0], null, m[1]], o.clients[0]) : '' });
      rules.push({ re: /^wget(?: (.*))?$/, out: (s, m) => m.length ? wget(s, [m[0], null, m[1]], o.clients[0]) : '' });
    }
    return rules;
  }

  function objectOutput(doc,mode) {
    let out;
    if (mode === 'yaml') out = format(doc);
    else if (mode === 'json') out = JSON.stringify(doc,null,2);
    else {
      const template = mode.slice(9).replace(/^(['"])(.*)\1$/, '$2');
      const path = (obj,key) => {
        const tokens = key.match(/\[\?\([^\]]+\)\]|\[\d+\]|\[\*\]|\.(?:\\.|[\w/-])+/g) || [];
        let values = [obj];
        for (const token of tokens) {
          if (token === '[*]') values = values.flat();
          else if (token.startsWith('[?')) {
            const test = token.match(/@\.(\w+)==["']([^"']+)["']/);
            values = test ? values.flat().filter(v => v?.[test[1]] === test[2]) : [];
          } else {
            const k = token.startsWith('[') ? Number(token.slice(1,-1)) : token.slice(1).replace(/\\\./g,'.');
            values = values.map(v => v?.[k]).filter(v => v != null);
          }
        }
        return values;
      };
      const render = (obj,expr) => expr.replace(/\{([^{}]+)\}/g, (_,key) =>
        key.startsWith('"') ? JSON.parse(key) : path(obj,key).map(v => typeof v === 'object' ? JSON.stringify(v) : String(v)).join(' '));
      try {
        out = template.includes('{range ') ? template.replace(/\{range ([^}]+)\}([\s\S]*?)\{end\}/g,
          (_,key,body) => path(doc,key).map(v => render(v,body)).join('')) : render(doc,template);
      } catch { return bad('error: error parsing jsonpath'); }
    }
    return out;
  }
  // Read live objects through the same formatter for YAML, JSON and kubectl field lookups.
  function objectRead(kind, name, read, onRead) {
    return rule('get '+kind+(name ? '[ /]'+name : '')+NS+' (?:-o[ =]?|--output[ =])(yaml|json|jsonpath=.+)', (s,m) => {
      const doc = read(s.cluster);
      if (doc == null) return notFound(kind.includes('pod')?'pods':kind,name);
      const mode = m[1];
      const out=objectOutput(doc,mode);
      if (onRead && out) onRead(s,out,mode);
      return out;
    });
  }

  // An EndpointSlice keeps unready Pods and records their readiness and worker separately.
  function sliceReads(host, addressPort, rows, isReady) {
    const name = host+'-whwqw';
    const slice = c => ({apiVersion:'discovery.k8s.io/v1',kind:'EndpointSlice',metadata:{name,namespace:'payments',labels:{'kubernetes.io/service-name':host}},
      addressType:'IPv4',ports:[{port:addressPort(c),protocol:'TCP'}],endpoints:rows(c).map(p=>({addresses:[p.ip],nodeName:p.node,
        conditions:{ready:isReady(c,p)},targetRef:{kind:'Pod',name:p.name,namespace:'payments'}}))});
    const kind = 'endpointslices?(?:\\.discovery\\.k8s\\.io)?';
    const note = (s,out) => { if (rows(s.cluster).some(p => out.includes(p.node))) record(s,'placement',out); };
    return [objectRead(kind,name,slice,note),objectRead(kind+'(?: (?:-l|--selector)[ =]kubernetes.io/service-name='+host+')?',null,
      c=>({apiVersion:'v1',kind:'List',items:[slice(c)]}),note)];
  }
  // Pod reads share the simulated rows used by get -o wide and the current workload template.
  function podReads(rows, specFor) {
    const kind='(?:pods?|po)';
    const doc=(c,p)=>({apiVersion:'v1',kind:'Pod',metadata:{name:p.name,namespace:'payments',labels:p.labels},
      spec:{...specFor(c,p),nodeName:p.node},status:{phase:p.status,podIP:p.ip,
        conditions:[{type:'Ready',status:p.ready==='1/1'?'True':'False'}]}});
    const list=(c,filter)=>({apiVersion:'v1',kind:'List',items:c.pods.filter(filter).map(p=>doc(c,p))});
    const rules=[objectRead(kind,null,c=>list(c,()=>true))];
    const labels=new Set();
    for(const p of rows){
      rules.push(objectRead(kind,p.name,c=>{
        const current=c.pods.find(v=>v.name===p.name);
        return current?doc(c,current):null;
      }));
      for(const [k,v] of Object.entries(p.labels))labels.add(k+'='+v);
    }
    for(const kv of labels){
      const [k,v]=kv.split('=');
      rules.push(objectRead(kind+' (?:-l|--selector)[ =]'+kv,null,c=>list(c,p=>p.labels[k]===v)));
    }
    return rules;
  }

  function resourceChanges(kind,name,install) {
    return [patchRule(kind,name,install),rule('edit '+kind+'[ /]'+name,(s)=>{
      s.editLive(name,format(s.cluster.manifest),(sim,text,docs,error)=>error || docs?.length !== 1 ?
        bad('error: invalid YAML') : install(sim,docs[0],'edited'));
      return '';
    })];
  }

  // kubectl describe Go ke tabwriter se chhapta hai: lagataar "label\tvalue" lines ek block hain, aur har label
  // block ki sabse lambi label + 2 tak pad hoti hai. Bina tab wali line block tod deti hai. (kind v1.37 capture se milaya)
  function tabwrite(lines) {
    const out = []; let block = [];
    const flush = () => {
      const w = Math.max(...block.map(l => l.split('\t')[0].length)) + 2;
      // khaali value par bhi padding rehti hai (asli: "IP:               " — trailing spaces)
      block.forEach(l => { const [a, ...b] = l.split('\t'); out.push(a.padEnd(w) + b.join(' ')); });
      block = [];
    };
    for (const l of lines) { if (l.includes('\t')) block.push(l); else { if (block.length) flush(); out.push(l); } }
    if (block.length) flush();
    return out.join('\n');
  }
  // Table jaise describe ke Events: har column (aakhri chhod ke) apni sabse lambi cell + 2 tak.
  // firstPad: Deployment ke Conditions mein pehle column ke baad 4 spaces aate hain (kind capture), baaki tables mein 2.
  const describeTable = (rows, firstPad = 2) => rows.map(r => '  ' + r.map((c, i) => i < r.length - 1
    ? String(c).padEnd(Math.max(...rows.map(x => String(x[i]).length)) + (i ? 2 : firstPad)) : c).join('')).join('\n');
  const STARTED = 'Fri, 04 Dec 2026 09:14:22 +0000';
  /* Samay: mission ka "abhi" (cluster.now, warna NOW). Pod Start Time = abhi − AGE, container Started = +1s; node ka
     CreationTimestamp = abhi − node AGE (review b10/b11: fixed 04 Dec wala time AGE se ulta padta tha). */
  const NOW = Date.UTC(2026, 11, 9, 16, 22, 44);
  const ageSec = a => { let t = 0; String(a || '').replace(/(\d+)([dhms])/g, (_, n, u) => { t += Number(n) * { d: 86400, h: 3600, m: 60, s: 1 }[u]; return ''; }); return t; };
  const rfcTime = ms => new Date(ms).toUTCString().replace(/ GMT$/, ' +0000');
  const timeAgo = (age, now, plus = 0) => rfcTime((typeof now === 'number' ? now : now ? Date.parse(now) : NOW) - ageSec(age) * 1000 + plus * 1000);
  const nodeIPs = { 'gurukul-control-plane': '172.18.0.2', 'gurukul-worker': '172.18.0.3', 'gurukul-worker2': '172.18.0.4' };
  function probeText(p) {
    const how = p.httpGet ? `http-get ${(p.httpGet.scheme || 'HTTP').toLowerCase()}://:${p.httpGet.port}${p.httpGet.path || '/'}`
      : p.tcpSocket ? `tcp-socket :${p.tcpSocket.port}` : p.exec ? `exec [${(p.exec.command || []).join(' ')}]` : p.grpc ? `grpc <pod>:${p.grpc.port}` : '';
    // v1.37 format (describe sts capture): successThreshold=/failureThreshold= — purana #success/#failure nahi
    return `${how} delay=${p.initialDelaySeconds ?? 0}s timeout=${p.timeoutSeconds ?? 1}s period=${p.periodSeconds ?? 10}s successThreshold=${p.successThreshold ?? 1} failureThreshold=${p.failureThreshold ?? 3}`;
  }
  /* describePod(row, spec, opts) → kind v1.37 jaisa `kubectl describe pod` (format 2026-12-04 capture se).
     row = pod() wali row (name, labels, ip, node, ready, status, restarts); spec = Pod spec (containers, volumes …).
     opts: { events: [[type, reason, age, from, message]], owner: 'ReplicaSet/x' | 'StatefulSet/x' | null, annotations: ['k: v'], state: [State lines] (jaise CrashLoopBackOff), phase,
             waiting: 'ContainerCreating' (Pod Pending: khaali IP, khaali Container/Image ID, State Waiting),
             unscheduled: true (kisi node par nahi: Node <none>, na ID na State lines, sirf PodScheduled False) }
     spec.initContainers → "Init Containers:" hissa (chalne ke baad State Terminated / Completed / Exit Code 0).
     StatefulSet Pod: owner 'StatefulSet/ledger' + row.labels mein controller-revision-hash, pod-index, pod-name khud do. */
  /* kubectl describeContainerPorts / HostPorts: "8080/TCP (http)" — naam ho toh brackets mein; comma ho toh label "Ports:" / "Host Ports:"
     (kind v1.37, batch 9 out-n: "Ports: 8080/TCP (web), 9090/TCP (metrics)", "Host Port: 0/TCP (http)"). */
  function portLines(c, hostNetwork) {
    const fmt = (n, x) => n + '/' + (x.protocol || 'TCP') + (x.name ? ` (${x.name})` : '');
    const ports = (c.ports || []).map(x => fmt(x.containerPort, x)).join(', ');
    const host = (c.ports || []).map(x => fmt(x.hostPort ?? (hostNetwork ? x.containerPort : 0), x)).join(', ');
    return [`    ${ports.includes(',') ? 'Ports' : 'Port'}:\t${ports || '<none>'}`, `    ${host.includes(',') ? 'Host Ports' : 'Host Port'}:\t${host || '<none>'}`];
  }
  function describePod(p, spec, o = {}) {
    const owner = o.owner !== undefined ? o.owner : /-[a-z0-9]{8,10}-[a-z0-9]{5}$/.test(p.name) ? 'ReplicaSet/' + p.name.replace(/-[^-]+$/, '') : null;
    const labels = { ...(p.labels || {}) };
    if (owner && owner.startsWith('ReplicaSet/')) labels['pod-template-hash'] = owner.split('-').pop();
    const unscheduled=o.unscheduled===true;
    const waiting = o.waiting;
    const ready = !waiting && (p.ready || '1/1').split('/')[0] === (p.ready || '1/1').split('/')[1] && (p.status || 'Running') === 'Running';
    const ip = waiting || unscheduled ? '' : spec.hostNetwork ? nodeIPs[p.node] : p.ip;
    const kapi = o.kapi || 'kube-api-access-' + podSuffix(p.name + '/kapi');
    const L = [`Name:\t${p.name}`, 'Namespace:\tpayments', 'Priority:\t0', 'Service Account:\tdefault', `Node:\t${unscheduled?'<none>':p.node+'/'+nodeIPs[p.node]}`,
      ...(unscheduled?[]:[`Start Time:\t${o.started || (p.age ? timeAgo(p.age, o.now) : STARTED)}`])];
    L.push(...labelLines('Labels:', labels));
    L.push(...(o.annotations?.length ? o.annotations.map((a, i) => (i ? '\t' : 'Annotations:\t') + a) : ['Annotations:\t<none>']), `Status:\t${waiting || unscheduled ? 'Pending' : o.phase || p.status || 'Running'}`,
      // Evicted Pod (kind v1.37, batch 9): Status Failed ke baad Reason aur Message
      ...(o.reason ? [`Reason:\t${o.reason}`] : []), ...(o.message ? [`Message:\t${o.message}`] : []), `IP:\t${ip}`, ...(ip ? ['IPs:', `  IP:\t${ip}`] : ['IPs:\t<none>']));
    if (owner) L.push(`Controlled By:\t${owner}`);
    const ctrBlock = (c, init) => {
      const image = c.image || '';
      const repo = image.includes('/') ? 'docker.io/' + image.split(':')[0] : 'docker.io/library/' + image.split(':')[0];
      // Pending (ContainerCreating): Container ID / Image ID lines hoti hain par khaali (kind capture, cat -A se dekha). Unscheduled: lines hi nahi.
      L.push(`  ${c.name}:`, ...(unscheduled?[]:[`    Container ID:\t${waiting||o.blankIds?'':'containerd://'+execId(p.name+c.name)}`]), `    Image:\t${image}`,
        ...(unscheduled?[]:[`    Image ID:\t${waiting||o.blankIds?'':repo+'@sha256:'+execId(image)}`]),
        ...portLines(c, spec.hostNetwork));
      if (c.command) L.push('    Command:', ...c.command.flatMap(a => String(a).split('\n').map(l => '      ' + l)));
      if (c.args) L.push('    Args:', ...c.args.flatMap(a => String(a).split('\n').map(l => '      ' + l)));
      // init container chal ke khatam: Terminated/Completed (kind capture 2026-12-04)
      if (!unscheduled) L.push(...(init && !waiting ? ['    State:\tTerminated', '      Reason:\tCompleted', '      Exit Code:\t0',
          '      Started:\t' + (p.age ? timeAgo(p.age, o.now, 1) : 'Fri, 04 Dec 2026 09:14:23 +0000'), '      Finished:\t' + (p.age ? timeAgo(p.age, o.now, 1) : 'Fri, 04 Dec 2026 09:14:23 +0000')]
        : o.state && !init ? o.state : waiting ? ['    State:\tWaiting', `      Reason:\t${waiting}`] : ['    State:\tRunning', '      Started:\t' + (o.stateStarted || (o.started ? o.started.replace(/:(\d\d) \+0000$/, (_, x) => ':' + String((Number(x) + 1) % 60).padStart(2, '0') + ' +0000') : p.age ? timeAgo(p.age, o.now, 1) : 'Fri, 04 Dec 2026 09:14:23 +0000')),
          // restart ke baad pichhla container (kind v1.37: Last State / Reason / Exit Code / Started / Finished)
          ...(o.lastState && !init ? o.lastState : [])]),
        `    Ready:\t${init && !waiting ? 'True' : ready ? 'True' : 'False'}`, `    Restart Count:\t${init ? 0 : String(p.restarts ?? 0).split(' ')[0]}`);
      const lim = c.resources?.limits || {}, req = { ...lim, ...(c.resources?.requests || {}) };
      if (Object.keys(lim).length) L.push('    Limits:', ...Object.keys(lim).sort().map(k => `      ${k}:\t${lim[k]}`));
      if (Object.keys(req).length) L.push('    Requests:', ...Object.keys(req).sort().map(k => `      ${k}:\t${req[k]}`));
      for (const [k, name] of [['livenessProbe', 'Liveness'], ['readinessProbe', 'Readiness'], ['startupProbe', 'Startup']])
        if (c[k]) L.push(`    ${name}:\t${probeText(c[k])}`);
      L.push(...envLines(c));
      // kubectl Mounts ko path ke hisaab se sort karke dikhata hai
      const mounts = [...(c.volumeMounts || []), { mountPath: '/var/run/secrets/kubernetes.io/serviceaccount', name: kapi, readOnly: true }]
        .sort((x, y) => x.mountPath < y.mountPath ? -1 : 1);
      L.push('    Mounts:', ...mounts.map(m => `      ${m.mountPath} from ${m.name} (${m.readOnly ? 'ro' : 'rw'}${m.subPath ? ',path="' + m.subPath + '"' : ''})`));
    };
    if (spec.initContainers?.length) { L.push('Init Containers:'); spec.initContainers.forEach(c => ctrBlock(c, true)); }
    L.push('Containers:');
    (spec.containers || []).forEach(c => ctrBlock(c, false));
    const cond = ready ? 'True' : 'False';
    if (unscheduled) L.push('Conditions:', '  Type           Status', '  PodScheduled   False ', 'Volumes:');
    else L.push('Conditions:', '  Type                        Status', `  PodReadyToStartContainers   ${waiting || o.readyToStart === false ? 'False' : 'True'} `, '  Initialized                 True ',
      `  Ready                       ${cond} `, `  ContainersReady             ${cond} `, '  PodScheduled                True ', 'Volumes:');
    for (const v of spec.volumes || []) {
      L.push(`  ${v.name}:`, ...volumeLines(v));
    }
    L.push(`  ${kapi}:`, '    Type:\tProjected (a volume that contains injected data from multiple sources)', '    TokenExpirationSeconds:\t3607',
      '    ConfigMapName:\tkube-root-ca.crt', '    Optional:\tfalse', '    DownwardAPI:\ttrue');
    const all = (spec.containers || []).map(c => [c.resources?.limits || {}, { ...(c.resources?.limits || {}), ...(c.resources?.requests || {}) }]);
    const qos = all.every(([l, r]) => !Object.keys(r).length) ? 'BestEffort'
      : all.every(([l, r]) => l.cpu && l.memory && r.cpu === l.cpu && r.memory === l.memory) ? 'Guaranteed' : 'Burstable';
    const sel = Object.entries(spec.nodeSelector || {}).map(([k, v]) => k + '=' + v).join(',');
    // App ki apni tolerations pehle, phir Kubernetes ki default do (kind v1.37 format).
    const own = (spec.tolerations || []).map(t => (t.key || '') + (t.operator === 'Exists' ? '' : '=' + (t.value || '')) + (t.effect ? ':' + t.effect : '') + (t.operator === 'Exists' ? ' op=Exists' : ''));
    L.push(`QoS Class:\t${qos}`, `Node-Selectors:\t${sel || '<none>'}`, ...[...own, 'node.kubernetes.io/not-ready:NoExecute op=Exists for 300s',
      'node.kubernetes.io/unreachable:NoExecute op=Exists for 300s'].map((t, i) => (i ? '\t' : 'Tolerations:\t') + t), ...spreadLines(spec, ''));
    const ev = o.events || [];
    if (!ev.length) return tabwrite([...L, 'Events:\t<none>']);
    return tabwrite(L) + '\nEvents:\n' + describeTable([['Type', 'Reason', 'Age', 'From', 'Message'], ['----', '------', '----', '----', '-------'], ...ev]);
  }

  // "Topology Spread Constraints:" (kind v1.37, batch 6): KEY:WHEN when max skew N is exceeded for selector a=b.
  // nodeTaintsPolicy / nodeAffinityPolicy describe mein nahi dikhte.
  function spreadLines(spec, pad) {
    return (spec.topologySpreadConstraints || []).map((t, i) => (i ? '\t' : pad + 'Topology Spread Constraints:\t') +
      `${t.topologyKey}:${t.whenUnsatisfiable} when max skew ${t.maxSkew} is exceeded for selector ` +
      (Object.entries(t.labelSelector?.matchLabels || {}).map(([k, v]) => k + '=' + v).join(',') || '<none>'));
  }
  // Volume ki describe lines (Pod aur Deployment template dono mein same).
  function volumeLines(v) {
    if (v.emptyDir) return ["    Type:\tEmptyDir (a temporary directory that shares a pod's lifetime)", `    Medium:\t${v.emptyDir.medium || ''}`, `    SizeLimit:\t${v.emptyDir.sizeLimit || '<unset>'}`];
    if (v.configMap) return ['    Type:\tConfigMap (a volume populated by a ConfigMap)', `    Name:\t${v.configMap.name}`, '    Optional:\tfalse'];
    if (v.secret) return ['    Type:\tSecret (a volume populated by a Secret)', `    SecretName:\t${v.secret.secretName}`, '    Optional:\tfalse'];
    if (v.persistentVolumeClaim) return ['    Type:\tPersistentVolumeClaim (a reference to a PersistentVolumeClaim in the same namespace)',
      `    ClaimName:\t${v.persistentVolumeClaim.claimName}`, `    ReadOnly:\t${v.persistentVolumeClaim.readOnly ? 'true' : 'false'}`];
    return [];
  }
  const envOnly = (c, ns = 'payments') => c.env?.length ? ['    Environment:', ...c.env.map(e => `      ${e.name}:\t${e.valueFrom?.fieldRef
    ? (ns != null && e.valueFrom.fieldRef.fieldPath === 'metadata.namespace' ? ns : '') + ' (v1:' + e.valueFrom.fieldRef.fieldPath + ')' : e.value ?? ''}`)] : ['    Environment:\t<none>'];
  /* envFrom (kind v1.37, batch 13 out-o): "Environment Variables from:" ke neeche "NAME\tConfigMap  Optional: true".
     Yeh lines aur "Environment:\t<none>" ek hi tab-block mein align hoti hain (asli: "fee-config-v2  ConfigMap ..." / "Environment:     <none>"). */
  const envLines = (c, ns = 'payments') => {
    const from = (c.envFrom || []).map(f => { const r = f.configMapRef || f.secretRef || {};
      return `      ${r.name}\t${f.configMapRef ? 'ConfigMap' : 'Secret'}${f.prefix ? ` with prefix '${f.prefix}'` : ''}  Optional: ${r.optional === true}`; });
    return from.length ? ['    Environment Variables from:', ...from, ...envOnly(c, ns)] : envOnly(c, ns);
  };
  const labelLines = (title, labels) => { const k = Object.keys(labels || {}).sort(); return k.length ? k.map((x, i) => `${i ? '' : title}\t${x}=${labels[x]}`) : [`${title}\t<none>`]; };
  /* describeDeploy(doc, opts) → asli v1.37 `kubectl describe deployment` (format 2026-12-04 kind capture se).
     opts: { status: {updated,total,available,unavailable}, revision, newRS, oldRS, conditions: [[type,status,reason]], events } */
  function describeDeploy(doc, o = {}) {
    const sp = doc.spec, ps = sp.template.spec, n = sp.replicas ?? 1;
    const st = { updated: n, total: n, available: n, unavailable: 0, ...(o.status || {}) };
    const type = sp.strategy?.type || 'RollingUpdate', ru = sp.strategy?.rollingUpdate || {};
    const L = [`Name:\t${doc.metadata.name}`, 'Namespace:\tpayments', `CreationTimestamp:\t${o.created || STARTED}`, ...labelLines('Labels:', doc.metadata.labels),
      `Annotations:\tdeployment.kubernetes.io/revision: ${o.revision || 1}`,
      `Selector:\t${Object.entries(sp.selector?.matchLabels || {}).map(([k, v]) => k + '=' + v).join(',')}`,
      `Replicas:\t${n} desired | ${st.updated} updated | ${st.total} total | ${st.available} available | ${st.unavailable} unavailable`,
      `StrategyType:\t${type}`, `MinReadySeconds:\t${sp.minReadySeconds || 0}`];
    if (type === 'RollingUpdate') L.push(`RollingUpdateStrategy:\t${ru.maxUnavailable ?? '25%'} max unavailable, ${ru.maxSurge ?? '25%'} max surge`);
    L.push('Pod Template:', ...labelLines('  Labels:', sp.template.metadata?.labels));
    if (ps.serviceAccountName) L.push(`  Service Account:\t${ps.serviceAccountName}`);   // kind v1.37 (batch 6)
    const groups = [...(ps.initContainers?.length ? [['  Init Containers:', ps.initContainers]] : []), ['  Containers:', ps.containers || []]];
    for (const [title, list] of groups) { L.push(title); for (const c of list) {
      L.push(`   ${c.name}:`, `    Image:\t${c.image}`, ...portLines(c, ps.hostNetwork));
      if (c.command) L.push('    Command:', ...c.command.flatMap(a => String(a).split('\n').map(l => '      ' + l)));
      if (c.args) L.push('    Args:', ...c.args.flatMap(a => String(a).split('\n').map(l => '      ' + l)));
      const lim = c.resources?.limits || {}, req = c.resources?.requests || {};
      if (Object.keys(lim).length) L.push('    Limits:', ...Object.keys(lim).sort().map(k => `      ${k}:\t${lim[k]}`));
      if (Object.keys(req).length) L.push('    Requests:', ...Object.keys(req).sort().map(k => `      ${k}:\t${req[k]}`));
      for (const [k, name] of [['livenessProbe', 'Liveness'], ['readinessProbe', 'Readiness'], ['startupProbe', 'Startup']])
        if (c[k]) L.push(`    ${name}:\t${probeText(c[k])}`);
      L.push(...envLines(c, null));
      const mounts = [...(c.volumeMounts || [])].sort((x, y) => x.mountPath < y.mountPath ? -1 : 1);
      L.push(...(mounts.length ? ['    Mounts:', ...mounts.map(m => `      ${m.mountPath} from ${m.name} (${m.readOnly ? 'ro' : 'rw'}${m.subPath ? ',path="' + m.subPath + '"' : ''})`)] : ['    Mounts:\t<none>']));
    } }
    const vols = ps.volumes || [];
    L.push(...(vols.length ? ['  Volumes:', ...vols.flatMap(v => [`   ${v.name}:`, ...volumeLines(v)])] : ['  Volumes:\t<none>']));
    L.push(...spreadLines(ps, '  '));
    const sel = Object.entries(ps.nodeSelector || {}).map(([k, v]) => k + '=' + v).join(',');
    L.push(`  Node-Selectors:\t${sel || '<none>'}`, `  Tolerations:\t${(ps.tolerations || []).map(t => (t.key || '') + (t.operator === 'Exists' ? ' op=Exists' : '=' + (t.value || ''))).join(', ') || '<none>'}`);
    const cond = o.conditions || [['Available', 'True', 'MinimumReplicasAvailable'], ['Progressing', 'True', 'NewReplicaSetAvailable']];
    const rs = o.newRS || doc.metadata.name + '-' + podSuffix(doc.metadata.name).padEnd(10, 'b').slice(0, 10);
    // Conditions ki pehli column aur OldReplicaSets/NewReplicaSet ek hi tabwriter block hain: width = max(type + 5, 17).
    // (kind v1.37: "  ReplicaFailure   True" aur "OldReplicaSets:    ledger-…" dono 19 par — batch 6 capture)
    const rows = [['Type', 'Status', 'Reason'], ['----', '------', '------'], ...cond];
    const typeW = Math.max(17, ...cond.map(r => r[0].length + 5)), statusW = Math.max(...rows.map(r => r[1].length)) + 2;
    const head = tabwrite(L) + '\nConditions:\n' + rows.map(r => ('  ' + r[0]).padEnd(typeW) + r[1].padEnd(statusW) + r[2]).join('\n') + '\n';
    const tail = [['OldReplicaSets:', o.oldRS || '<none>'], ['NewReplicaSet:', `${rs} (${o.newCount || st.updated + '/' + st.updated} replicas created)`]];
    const ev = o.events || [];
    if (!ev.length) tail.push(['Events:', '<none>']);
    const tailText = tail.map(([a, b]) => a.padEnd(typeW) + b).join('\n');
    if (!ev.length) return head + tailText;
    return head + tailText + '\nEvents:\n' + describeTable([['Type', 'Reason', 'Age', 'From', 'Message'], ['----', '------', '----', '----', '-------'], ...ev]);
  }

  /* dfOut(rows, human) → busybox df (python:3.12-alpine, curlimages/curl). Format kind v1.37 capture se:
     "%-20s %9s %9s %9s %3s%% %s"; -h par 1024 ki units (8.0M, 1006.9G), warna 1K-blocks. Use% busybox jaisa round hota hai.
     rows: [{ fs, size, used, avail, mount }] bytes mein. */
  function dfOut(rows, human) {
    const h = n => { if (!n) return '0'; const u = ['K', 'M', 'G', 'T']; let v = n / 1024, i = 0; while (v >= 1024 && i < 3) { v /= 1024; i++; } return v.toFixed(1) + u[i]; };
    const kb = n => String(Math.round(n / 1024));
    const size = human ? h : kb;
    const head = 'Filesystem'.padEnd(20) + ' ' + (human ? 'Size' : '1K-blocks').padStart(9) + ' ' + 'Used'.padStart(9) + ' Available Use% Mounted on';
    return [head, ...rows.map(r => {
      const avail = r.avail ?? r.size - r.used, total = r.used + avail;
      const pct = total ? Math.floor((r.used * 100 + total / 2) / total) : 0;
      return r.fs.padEnd(20) + ' ' + size(r.size).padStart(9) + ' ' + size(r.used).padStart(9) + ' ' + size(avail).padStart(9) + ' ' + String(pct).padStart(3) + '% ' + r.mount;
    })].join('\n');
  }
  /* busybox df poora command (args = words): flags -h/-k/-P/-T…, path arguments. exists(path) batata hai ki path container
     mein hai ya nahi; mount points hamesha hain. Na mile toh asli busybox jaisa "can't find mount point" + exit 1. */
  const DF_USAGE = 'BusyBox v1.37.0 (2026-01-10 15:38:28 UTC) multi-call binary.\n\nUsage: df [-PkmhTai] [-B SIZE] [-t TYPE] [FILESYSTEM]...\n\n' +
    'Print filesystem usage statistics\n\n\t-P\tPOSIX output format\n\t-k\t1024-byte blocks (default)\n\t-m\t1M-byte blocks\n\t-h\tHuman readable (e.g. 1K 243M 2G)\n' +
    '\t-T\tPrint filesystem type\n\t-t TYPE\tPrint only mounts of this type\n\t-a\tShow all filesystems\n\t-i\tInodes\n\t-B SIZE\tBlocksize';
  function busyboxDf(rows, args, exists = () => false) {
    const badFlag = args.find(a => /^-/.test(a) && !/^-[PkhTa]+$/.test(a));
    if (badFlag) return bad(`df: unrecognized option: ${badFlag.replace(/^-+/, '').replace(/[PkhTa]/g, '').slice(0, 1) || badFlag}\n${DF_USAGE}\ncommand terminated with exit code 1`);
    const human = args.some(a => /^-\w*h/.test(a)), paths = args.filter(a => !a.startsWith('-'));
    if (!paths.length) return dfOut(rows, human);
    const errors = [], picked = [];
    for (const raw of paths) {
      const p = raw.replace(/\/+$/, '') || '/';
      const isMount = rows.some(r => r.mount === p);
      if (!isMount && !exists(p)) { errors.push(`df: ${raw}: can't find mount point`); continue; }
      picked.push(rows.filter(r => p === r.mount || p.startsWith(r.mount === '/' ? '/' : r.mount + '/')).sort((a, b) => b.mount.length - a.mount.length)[0]);
    }
    const table = dfOut(picked.filter(Boolean), human);
    return errors.length ? bad(errors.join('\n') + '\n' + table + '\ncommand terminated with exit code 1') : table;
  }

  // Batch 3, kind v1.37: one object model feeds get/list, describe and field reads.
  function resourceView(o) {
    const select = (labels,expr) => !expr || expr.split(',').every(term=>{
      const m=term.match(/^([^!=]+)(!=|==|=)(.*)$/);
      if (!m) return term.startsWith('!') ? !(term.slice(1) in labels) : term in labels;
      return m[2]==='!=' ? labels[m[1]]!==m[3] : labels[m[1]]===m[3];
    });
    return rule('(get|describe) '+o.aliases+'(?=[ /]|$)(.*)',(s,m)=>{
      const raw=m[2].trim().replace(/ (?:-n|--namespace)[ =]payments$/,'');
      const fmt=raw.match(/(?:^|\s)(?:-o\s*=?\s*|--output[ =])(jsonpath=(?:'[^']*'|"[^"]*"|.+)|custom-columns=(?:'[^']*'|"[^"]*"|\S+)|json|yaml|wide|name)(?=\s|$)/);
      const rest=fmt ? raw.slice(0,fmt.index)+' '+raw.slice(fmt.index+fmt[0].length) : raw;
      const args=words(rest), names=[], labels=[], selectors=[];
      for(let i=0;i<args.length;i++){
        const a=args[i];
        // -n <doosra namespace>: is mission mein sirf payments bana hai (review b10/b11: pehle payments ka data dikhta tha)
        const nsv=['-n','--namespace'].includes(a)?args[i+1]:(a.match(/^(?:--namespace=|-n=?)(\w[\w-]*)$/)||[])[1];
        if(nsv!=null && nsv!=='payments' && !o.global)return `(simulator) Is incident ka saara saamaan namespace payments mein hai. Namespace "${nsv}" ko yeh simulator nahi dikhata. -n hata do (ya -n payments likho).`;
        if(['-n','--namespace','--sort-by'].includes(a)){i++;continue;}
        if(nsv!=null)continue;
        if(a==='-l'||a==='--selector'){selectors.push(args[++i]);continue;}
        if(a==='-L'||a==='--label-columns'){labels.push(...(args[++i]||'').split(','));continue;}
        if(/^(?:-l|--selector)=/.test(a)){selectors.push(a.split('=').slice(1).join('='));continue;}
        if(a.startsWith('-L=')){labels.push(...a.slice(3).split(','));continue;}
        // In flags ka output alag hota hai (LABELS column, watch, saare namespaces). Chupchaap chhodna = jhootha table (batch 9 review)
        if(['--show-labels','-w','--watch','-A','--all-namespaces'].includes(a))return {unscripted:'kubectl '+m[1]+' '+a};
        if(a==='--show-all' || a==='-a')return bad("error: unknown flag: "+a+"\nSee 'kubectl "+m[1]+" --help' for usage.");
        if(a==='--show-managed-fields' || a==='--show-managed-fields=true')return '(simulator) managedFields yahan nahi dikhaye jaate. Kaun si field kisne likhi, iska saboot: -o yaml mein kubectl.kubernetes.io/last-applied-configuration annotation.';
        if(!a.startsWith('-'))names.push(a.replace(/^\//,''));
      }
      const mode=fmt?.[1] || '';
      const redirect=o.unavailable?.(s.cluster,m[1],mode);
      if(redirect)return typeof redirect==='string' && !/^\(simulator\)/.test(redirect) ? '(simulator) '+redirect : redirect;
      const docs=o.objects(s.cluster).filter(d=>(!names.length || names.includes(d.metadata.name)) && select(d.metadata.labels || {},selectors.join(',')));
      if(!docs.length && names.length)return notFound(o.resource,names[0]);
      const apiDocs=docs.map(({age,...doc})=>doc);
      const item=names.length===1?apiDocs[0]:{apiVersion:'v1',kind:'List',items:apiDocs};
      let out;
      if(['yaml','json'].includes(mode)||mode.startsWith('jsonpath='))out=objectOutput(item,mode);
      else if(mode.startsWith('custom-columns=')){
        // kubectl -o custom-columns=HEADER:.path,... (khaali value → <none>)
        const cols=mode.slice(15).replace(/^(['"])(.*)\1$/,'$2').split(',').map(x=>{const i=x.indexOf(':');return i<1?null:[x.slice(0,i),x.slice(i+1)];});
        if(cols.some(x=>!x))return bad('error: custom-columns format specified but no custom columns given');
        if(!docs.length)out=o.global?'No resources found':'No resources found in payments namespace.';
        else out=KG.oncall.tbl([cols.map(x=>x[0]),...apiDocs.map(d=>cols.map(([,p])=>{const v=objectOutput(d,'jsonpath={'+(p.startsWith('.')?p:'.'+p)+'}');return typeof v==='string'&&v!==''?v.replace(/ /g,','):'<none>';}))]);
      }
      else if(!docs.length)out=o.global?'No resources found':'No resources found in payments namespace.';
      else if(m[1]==='describe'){
        if(!o.describe)return '(simulator) Is mission mein iska describe nahi bana. Object ke fields dekhne ke liye kubectl get '+o.resource+' '+docs[0].metadata.name+' -o yaml chalao.';
        out=docs.map(d=>o.describe(d,s.cluster)).join('\n\n');
      }
      else if(mode==='name')out=docs.map(d=>o.resource+'/'+d.metadata.name).join('\n');
      else {
        const wide=mode==='wide';
        if(wide && o.columns(true).length===o.columns(false).length && !o.global)return '(simulator) Is view mein -o wide ke extra columns nahi bane. Bina -o wide chalao, ya -o yaml dekho.';
        const header=[...o.columns(wide),...labels.map(k=>k.split('/').pop().toUpperCase())];
        const rows=docs.map(d=>[...o.cells(d,wide,s.cluster),...labels.map(k=>d.metadata.labels?.[k] ?? '')]);
        out=KG.oncall.tbl([header,...rows]);
      }
      if(o.observe && typeof out==='string')o.observe(s,out,{verb:m[1],mode,names,selectors});
      return out;
    });
  }
  const kindRe={DaemonSet:'(?:ds|daemonsets?(?:\\.apps)?)',Deployment:'(?:deploy|deployments?(?:\\.apps)?)',StatefulSet:'(?:sts|statefulsets?(?:\\.apps)?)'};
  // LabelSelector (matchLabels + matchExpressions) kisi labels se milta hai? Khaali selector = sab (asli API jaisa).
  function selectorMatches(sel, labels) {
    if (!sel || typeof sel !== 'object') return false;
    const ml = sel.matchLabels || {}, me = sel.matchExpressions || [];
    if (!Object.entries(ml).every(([k, v]) => labels[k] === String(v))) return false;
    return me.every(e => {
      const has = Object.prototype.hasOwnProperty.call(labels, e.key), vals = (e.values || []).map(String);
      if (e.operator === 'In') return has && vals.includes(labels[e.key]);
      if (e.operator === 'NotIn') return !has || !vals.includes(labels[e.key]);
      if (e.operator === 'Exists') return has;
      if (e.operator === 'DoesNotExist') return !has;
      return false;
    });
  }
  // kubectl apply wali yaad: metadata.annotations mein last-applied-configuration (keys A→Z, "annotations":{} ke saath, aakhir mein \n).
  function withLastApplied(doc, la) {
    if (!la) return doc;
    const copy = KG.cloneCluster(la); copy.metadata = { ...(copy.metadata || {}), annotations: copy.metadata?.annotations || {} };
    return { ...doc, metadata: { ...doc.metadata, annotations: { ...(doc.metadata.annotations || {}), 'kubectl.kubernetes.io/last-applied-configuration': goJSON(copy) + '\n' } } };
  }
  function controllerView(c) {
    const name=c.kind, isDS=name==='DaemonSet', isSTS=name==='StatefulSet';
    const columns=wide=>isDS?['NAME','DESIRED','CURRENT','READY','UP-TO-DATE','AVAILABLE','NODE SELECTOR','AGE',...(wide?['CONTAINERS','IMAGES','SELECTOR']:[])]:
      ['NAME','READY',...(isSTS?[]:['UP-TO-DATE','AVAILABLE']),'AGE',...(wide?['CONTAINERS','IMAGES',...(isSTS?[]:['SELECTOR'])]:[])];
    return resourceView({aliases:kindRe[name],resource:name.toLowerCase()+'s.apps',columns,
      objects:k=>k.deleted?[]:[withLastApplied({...k.manifest,status:c.status(k)},k.lastApplied)],observe:c.observe,describe:c.describe,
      cells:(d,wide,k)=>{
        const st=d.status,ps=podSpec(d),ct=ps.containers;
        const selector=Object.entries(ps.nodeSelector||{}).map(([k,v])=>k+'='+v).join(',')||'<none>';
        return [d.metadata.name,...(isDS?[st.desiredNumberScheduled,st.currentNumberScheduled,st.numberReady,st.updatedNumberScheduled,st.numberAvailable,selector]:
          [(st.readyReplicas||0)+'/'+(d.spec.replicas??1),...(isSTS?[]:[st.updatedReplicas||0,st.availableReplicas||0])]),c.age(k),
          ...(wide?[ct.map(x=>x.name).join(','),ct.map(x=>x.image).join(','),...(isSTS?[]:['app='+d.metadata.name])]:[])];
      }});
  }
  function nodeInventory(age) {
    return ['gurukul-control-plane','gurukul-worker','gurukul-worker2'].map((name,i)=>({apiVersion:'v1',kind:'Node',
      metadata:{name,labels:{'kubernetes.io/hostname':name,...(i?{'gurukul/zone':i===1?'zone-a':'zone-b'}:{'node-role.kubernetes.io/control-plane':''}),...(i===2?{disktype:'ssd'}:{})}},
      spec:i?{}:{taints:[{key:'node-role.kubernetes.io/control-plane',effect:'NoSchedule'}]},age}));
  }
  // kind v1.37 (batch 6): describe node ka upar wala hissa, Unschedulable tak. Neeche ka hissa (Lease, Conditions,
  // Capacity, System Info, Pods) chhota kiya — usme kernel/ID jaisi machine ki baatein hain.
  function describeNode(d) {
    const l={'beta.kubernetes.io/arch':'amd64','beta.kubernetes.io/os':'linux','kubernetes.io/arch':'amd64','kubernetes.io/os':'linux',...d.metadata.labels};
    if(l['node-role.kubernetes.io/control-plane']!=null)l['node.kubernetes.io/exclude-from-external-load-balancers']='';
    const labels=Object.keys(l).sort().map(k=>k+'='+l[k]), pad='                    ';
    const taints=(d.spec.taints||[]).map(t=>t.key+(t.value?'='+t.value:'')+':'+t.effect);
    return ['Name:               '+d.metadata.name,'Roles:              '+(d.spec.taints?.some(t=>t.key==='node-role.kubernetes.io/control-plane')||l['node-role.kubernetes.io/control-plane']!=null?'control-plane':'<none>'),
      'Labels:             '+labels.join('\n'+pad),
      'Annotations:        node.alpha.kubernetes.io/ttl: 0\n'+pad+'volumes.kubernetes.io/controller-managed-attach-detach: true',
      'CreationTimestamp:  '+(d.age?timeAgo(d.age,d.now):'Thu, 03 Dec 2026 17:56:03 +0000'),'Taints:             '+(taints.join('\n'+pad)||'<none>'),'Unschedulable:      '+(d.spec.unschedulable?'true':'false'),
      '(baaki hissa — Conditions, Capacity, Pods — yahan chhota kiya)'].join('\n');
  }
  function nodeView(observe) {
    return resourceView({aliases:'(?:nodes?|no)',resource:'nodes',global:true,describe:d=>describeNode(d),unavailable:(c,verb,mode)=>mode==='wide'?'Worker ki zone aur role ke liye kubectl get nodes -L gurukul/zone chalao.':'',objects:c=>c.nodes,columns:w=>['NAME','STATUS','ROLES','AGE','VERSION',...(w?['INTERNAL-IP']:[])],
      cells:(d,w)=>[d.metadata.name,d.spec.unschedulable?'Ready,SchedulingDisabled':'Ready',d.metadata.labels['node-role.kubernetes.io/control-plane']!=null?'control-plane':'<none>',d.age,'v1.37.0',...(w?[nodeIPs[d.metadata.name]]:[])],observe});
  }
  function eligibleNodes(c) {
    const p=podSpec(c.manifest);
    return c.nodes.filter(n=>{
      const l=n.metadata.labels;
      if(Object.entries(p.nodeSelector||{}).some(([k,v])=>l[k]!==v))return false;
      if(p.nodeName && p.nodeName!==n.metadata.name)return false;
      if((n.spec.taints||[]).some(t=>!(p.tolerations||[]).some(v=>(!v.effect||v.effect===t.effect) &&
        (v.operator==='Exists'?(!v.key||v.key===t.key):v.key===t.key && (v.value||'')===(t.value||'')))))return false;
      const req=p.affinity?.nodeAffinity?.requiredDuringSchedulingIgnoredDuringExecution;
      const match=(e,fields)=>{const v=fields[e.key];switch(e.operator){
        case 'Exists':return v!=null;case 'DoesNotExist':return v==null;
        case 'In':return e.values?.includes(v);case 'NotIn':return !e.values?.includes(v);
        case 'Gt':return v!=null && +v>+e.values?.[0];case 'Lt':return v!=null && +v<+e.values?.[0];default:return false;}};
      return !req || req.nodeSelectorTerms?.some(t=>((t.matchExpressions?.length||0)+(t.matchFields?.length||0)>0) &&
        (t.matchExpressions||[]).every(e=>match(e,l)) && (t.matchFields||[]).every(e=>match(e,{'metadata.name':n.metadata.name})));
    });
  }
  // STATUS column ke shabd → asli status.phase (CrashLoopBackOff/OOMKilled wala Pod "Running" phase mein hota hai).
  const POD_PHASE={ContainerCreating:'Pending',Pending:'Pending',ImagePullBackOff:'Pending',ErrImagePull:'Pending',CreateContainerConfigError:'Pending',
    CrashLoopBackOff:'Running',OOMKilled:'Running',Error:'Running',Terminating:'Running',Completed:'Running',Running:'Running'};
  const annMap=list=>Object.fromEntries((list||[]).map(a=>[a.slice(0,a.indexOf(':')),a.slice(a.indexOf(':')+1).trim()]));
  function workloadPods(specFor,optionsFor,observe,unavailable,podStatus) {
    const row=(c,d)=>c.pods.find(p=>p.name===d.metadata.name);
    return resourceView({aliases:'(?:pods?|po)',resource:'pods',unavailable,
      objects:c=>c.pods.map(p=>{const ann=annMap(optionsFor(c,p)?.annotations);return {apiVersion:'v1',kind:'Pod',metadata:{...(Object.keys(ann).length?{annotations:ann}:{}),name:p.name,namespace:'payments',labels:p.labels},
        spec:{...specFor(c,p),...(p.node && p.node!=='<none>'?{nodeName:p.node}:{})},status:{phase:p.phase||POD_PHASE[p.status]||p.status,...(podStatus?podStatus(c,p):{}),
          ...(p.ip && p.ip!=='<none>'?{podIP:p.ip}:{}),conditions:[{type:'Ready',status:p.ready==='1/1'?'True':'False'}]}};}),
      columns:w=>['NAME','READY','STATUS','RESTARTS','AGE',...(w?['IP','NODE','NOMINATED NODE','READINESS GATES']:[])],
      cells:(d,w,c)=>{const p=row(c,d);return [p.name,p.ready,p.status,p.restarts,p.age,...(w?[p.ip||'<none>',p.node||'<none>','<none>','<none>']:[])];},
      describe:(d,c)=>describePod(row(c,d),d.spec,{now:c.now,...optionsFor(c,row(c,d))}),observe});
  }
  function eventView(events,observe,unavailable) {
    return rule('(?:get (?:events?|ev)|events)(?: (.*))?',(s,m)=>{
      const opts=m[1]||'', filter=opts.match(/--field-selector[ =](\S+)/)?.[1];
      const redirect=unavailable?.(s.cluster,filter);
      if(redirect)return redirect;
      const rows=events(s.cluster).filter(r=>(filter||'').split(',').every(term=>{
        if(!term)return true;
        const [k,v]=term.split('=');return ({reason:r[2],type:r[1],'involvedObject.name':r[3].split('/')[1],'involvedObject.kind':r[3].split('/')[0]})[k]?.toLowerCase()===v?.toLowerCase();
      }));
      const mode=opts.match(/(?:^| )-o[ =](jsonpath=.+|json|yaml)(?:$| )/)?.[1];
      const kinds={pod:'Pod',replicaset:'ReplicaSet',deployment:'Deployment',statefulset:'StatefulSet',persistentvolumeclaim:'PersistentVolumeClaim',daemonset:'DaemonSet'};
      const items=rows.map(([,type,reason,object,message])=>{
        const [kind,name]=object.split('/');
        return {apiVersion:'v1',kind:'Event',metadata:{namespace:'payments'},involvedObject:{kind:kinds[kind],name,namespace:'payments'},type,reason,message};
      });
      const out=mode?objectOutput({apiVersion:'v1',kind:'List',items},mode):
        rows.length?KG.oncall.tbl([['LAST SEEN','TYPE','REASON','OBJECT','MESSAGE'],...rows]):'No resources found in payments namespace.';
      if(observe)observe(s,out);return out;
    });
  }
  // Kind v1.37 batch 3. A partitioned rollout may succeed with old Ready replicas.
  function rolloutView(kind,name,result) {
    return rule('rollout status '+kind+'[ /]'+name+'(?: (?:--watch(?:=false|=true)?|--timeout[ =][\\w.]+))*',(s,m)=>{
      const c=s.cluster;
      if(c.deleted)return notFound(c.manifest.kind.toLowerCase()+'s.apps',name);
      const {lines,blocked,progress}=result(c);
      if(!blocked){
        const first=progress && c.fixedAt!=null && c.lastRollout!==c.fixedAt;
        c.lastRollout=c.fixedAt;
        return first?progress+'\n'+lines:lines;
      }
      if(m[0].includes('--timeout'))return bad(lines+'\nerror: timed out waiting for the condition');
      return lines;
    });
  }


  // Controller headers and claim events follow the full kind v1.37 batch-3 descriptions.
  function describeController(doc,status,events) {
    const ps=podSpec(doc), name=doc.metadata.name;
    const sel=Object.entries(ps.nodeSelector||{}).map(([k,v])=>k+'='+v).join(',') || '<none>';
    const template=describeDeploy(doc).split('Pod Template:\n')[1].split('\nConditions:')[0];
    if (doc.kind==='DaemonSet') {
      const n=status.desiredNumberScheduled;
      const head=`Name:           ${name}
Namespace:      payments
Selector:       app=${name}
Node-Selector:  ${sel}
Labels:         <none>
Annotations:    deprecated.daemonset.template.generation: 1
Desired Number of Nodes Scheduled: 0
Current Number of Nodes Scheduled: 0
Number of Nodes Scheduled with Up-to-date Pods: 0
Number of Nodes Scheduled with Available Pods: 0
Number of Nodes Misscheduled: 0
Pods Status:  0 Running / 0 Waiting / 0 Succeeded / 0 Failed`
        .replace(/(Number of Nodes Scheduled: |Nodes Scheduled with Available Pods: )0/g,'$1'+n)
        .replace('Up-to-date Pods: 0','Up-to-date Pods: '+status.updatedNumberScheduled)
        .replace('0 Running',status.numberReady+' Running');
      return head+'\nPod Template:\n'+template+'\n'+(events || 'Events:            <none>');
    }
    const n=doc.spec.replicas??1;
    const head=`Name:                   ${name}
Namespace:              payments
CreationTimestamp:      Fri, 04 Dec 2026 16:55:43 +0000
Selector:               app=${name}
Labels:                 <none>
Annotations:            <none>
Service Name:           ${doc.spec.serviceName}
Pod Management Policy:  OrderedReady
Replicas:               2 desired | 2 total
Update Strategy:        RollingUpdate
  Partition:            1
  MaxUnavailable:       1
Persistent Volume Claim Retention Policy:
  WhenDeleted:  Retain
  WhenScaled:   Retain
Pods Status:    2 Running / 0 Waiting / 0 Succeeded / 0 Failed`.replace('2 desired | 2 total',n+' desired | '+n+' total').replace('2 Running',n+' Running')
      .replace('Partition:            1','Partition:            '+(doc.spec.updateStrategy?.rollingUpdate?.partition??0));
    return head+'\nPod Template:\n'+template+'\n'+`Volume Claims:     <none>
Events:
  Type    Reason            Age               From                    Message
  ----    ------            ----              ----                    -------
  Normal  SuccessfulCreate  36s               statefulset-controller  Create Pod ledger-0 in StatefulSet ledger successful
  Normal  SuccessfulDelete  34s               statefulset-controller  Delete Pod ledger-1 in StatefulSet ledger successful
  Normal  SuccessfulCreate  1s (x2 over 36s)  statefulset-controller  Create Pod ledger-1 in StatefulSet ledger successful`;
  }
  function describeClaim(phase,user,node) {
    const bound=phase==='Bound';
    const text=bound?`Name:          spool
Namespace:     payments
StorageClass:  standard
Status:        Bound
Volume:        pvc-188f01d2-de66-417e-a16f-df12e32e9e18
Labels:        <none>
Annotations:   pv.kubernetes.io/bind-completed: yes
               pv.kubernetes.io/bound-by-controller: yes
               volume.beta.kubernetes.io/storage-provisioner: rancher.io/local-path
               volume.kubernetes.io/selected-node: gurukul-worker2
               volume.kubernetes.io/storage-provisioner: rancher.io/local-path
Finalizers:    [kubernetes.io/pvc-protection]
Capacity:      32Mi
Access Modes:  RWO
VolumeMode:    Filesystem
Used By:       ledger-758f9958f7-ww2lv
Conditions:
  Type     Status  LastProbeTime                     LastTransitionTime                Reason        Message
  ----     ------  -----------------                 ------------------                ------        -------
  Unused   False   Mon, 01 Jan 0001 00:00:00 +0000   Fri, 04 Dec 2026 16:54:52 +0000   PodUsingPVC   A pod is currently referencing this PVC
Events:
  Type    Reason                 Age                From                                                                                                Message
  ----    ------                 ----               ----                                                                                                -------
  Normal  WaitForFirstConsumer   18s (x2 over 26s)  persistentvolume-controller                                                                         waiting for first consumer to be created before binding
  Normal  Provisioning           5s                 rancher.io/local-path_local-path-provisioner-75f7fc7dc5-g94xl_910d2bb5-cb1e-4d05-a14d-1a86a6162ba5  External provisioner is provisioning volume for claim "payments/spool"
  Normal  ExternalProvisioning   3s (x3 over 5s)    persistentvolume-controller                                                                         Waiting for a volume to be created either by the external provisioner 'rancher.io/local-path' or manually by the system administrator. If volume creation is delayed, please verify that the provisioner is running and correctly registered.
  Normal  ProvisioningSucceeded  2s                 rancher.io/local-path_local-path-provisioner-75f7fc7dc5-g94xl_910d2bb5-cb1e-4d05-a14d-1a86a6162ba5  Successfully provisioned volume pvc-188f01d2-de66-417e-a16f-df12e32e9e18`:`Name:          spool
Namespace:     payments
StorageClass:  standard
Status:        Pending
Volume:\x20\x20\x20\x20\x20\x20\x20\x20
Labels:        <none>
Annotations:   <none>
Finalizers:    [kubernetes.io/pvc-protection]
Capacity:\x20\x20\x20\x20\x20\x20
Access Modes:\x20\x20
VolumeMode:    Filesystem
Used By:       ledger-68d6c75c89-k8ljb
Events:
  Type    Reason                Age               From                         Message
  ----    ------                ----              ----                         -------
  Normal  WaitForFirstConsumer  2s (x4 over 45s)  persistentvolume-controller  waiting for first consumer to be created before binding`;
    return text.replace('selected-node: gurukul-worker2','selected-node: '+node).replace(/Used By:       [^\n]+/,'Used By:       '+(user||'<none>')).replace('Status:        Pending','Status:        '+phase);
  }

  // Captured column order for the 32Mi local-path claim, ReplicaSets and ControllerRevisions.
  function pvcView(objects,phase,age,describe,observe) {
    return resourceView({aliases:'(?:pvc|persistentvolumeclaims?)',resource:'persistentvolumeclaims',objects,describe,observe,
      columns:()=>['NAME','STATUS','VOLUME','CAPACITY','ACCESS MODES','STORAGECLASS','VOLUMEATTRIBUTESCLASS','AGE'],
      cells:(d,w,c)=>[d.metadata.name,phase(c),d.spec.volumeName||'',d.status.capacity?.storage||'',d.spec.volumeName?'RWO':'',d.spec.storageClassName,'<unset>',age(c)]});
  }
  function replicaSetView(objects,observe) {
    return resourceView({aliases:'(?:rs|replicasets?(?:\\.apps)?)',resource:'replicasets.apps',objects,observe,
      columns:()=>['NAME','DESIRED','CURRENT','READY','AGE'],cells:d=>[d.metadata.name,d.spec.replicas,d.status.replicas,d.status.readyReplicas,d.age]});
  }
  function revisionView(objects) {
    return resourceView({aliases:'controllerrevisions?(?:\\.apps)?',resource:'controllerrevisions.apps',objects,
      columns:()=>['NAME','CONTROLLER','REVISION','AGE'],cells:d=>[d.metadata.name,'statefulset.apps/'+d.metadata.ownerReferences[0].name,d.revision,d.age]});
  }

  // Patch, edit, set and scale reconcile the same live controller template.
  function controllerMission(o) {
    const doc=KG.yaml.parse(o.source), name=doc.metadata.name, kind=kindRe[doc.kind], resource=doc.kind.toLowerCase()+'.apps';
    const cluster={nodes:nodeInventory(o.nodeAge || '27h'),...o.cluster,manifest:doc};
    // Controller delete: sirf uske apne Pods jaate hain (client jaise baaki Pods rehte hain — review b10/b11).
    const sync=(c,verb)=>{o.sync(c,verb);if(c.deleted)c.pods=(c.pods||[]).filter(p=>!String(p.name).startsWith(name+'-'));};
    sync(cluster,'initial');
    function read(s){return s.cluster.deleted?notFound(doc.kind.toLowerCase()+'s.apps',name):null;}
    return mission({...o,resource,cluster,manageDeletion:true,onInstall:(s)=>sync(s.cluster,'apply'),
      reads:[...(o.preReads||[]),controllerView({kind:doc.kind,status:o.status,age:o.age,describe:o.describe,observe:o.controllerEvidence}),
        nodeView(o.nodeEvidence),workloadPods(o.specFor || ((c)=>podSpec(c.manifest)),o.podOptions || (()=>({})),o.podEvidence,o.podUnavailable,o.podStatus),
        ...o.reads,
        // get events: mission ne apna events rule nahi diya → Pods ke wahi events jo describe pod dikhata hai (review b10/b11:
        // pehle "No events found." aata tha, jabki describe mein BackOff tha).
        eventsRule(s=>(s.cluster.pods||[]).flatMap(p=>getEvents(((o.podOptions||(()=>({})))(s.cluster,p)||{}).events||[],p.name)),o.podEvidence)],
      writes:install=>{
        const update=(s,mutate,verb)=>{if(read(s))return read(s);const d=KG.cloneCluster(s.cluster.manifest);mutate(d);return install(s,d,verb);};
        const writes=resourceChanges(kind,name,install).map(r=>({...r,out:(s,m)=>read(s)||r.out(s,m)}));
        return [...writes,
          ...(doc.kind==='DaemonSet'?[]:[rule('scale '+kind+'[ /]'+name+' --replicas[ =](\\d+)',(s,m)=>update(s,d=>{d.spec.replicas=Number(m[1]);},'scaled'))]),
          rule('set resources '+kind+'[ /]'+name+' (.+)',(s,m)=>{
            const flags=words(m[1]), groups={};
            for(let i=0;i<flags.length;i++){
              // -c / --containers: is kit mein har workload ka ek hi main container hai (kind: `-c NAME` normal flag hai).
              if(/^(-c|--containers)$/.test(flags[i])){i++;continue;}
              if(/^(-c|--containers=).+/.test(flags[i]))continue;
              const opt=flags[i].match(/^--(requests|limits)(?:=(.*))?$/);
              if(!opt)return bad('error: unknown flag: '+flags[i]);
              const pairs=(opt[2]??flags[++i]??'').split(',');
              for(const pair of pairs){
                const [key,value]=pair.split('=');
                if(!key || value==null || Number.isNaN(qty(value)))return bad(qtyError(doc.kind));
                (groups[opt[1]] ||= {})[key]=value;
              }
            }
            return update(s,d=>{for(const ctr of podSpec(d).containers){
              ctr.resources ||= {};
              for(const [k,v] of Object.entries(groups))ctr.resources[k]={...ctr.resources[k],...v};
            }},'resource requirements updated');
          }),
          rule('set env '+kind+'[ /]'+name+' ([A-Za-z_][A-Za-z_0-9]*)=(\\S+)',(s,m)=>update(s,d=>{
            const ctr=podSpec(d).containers[0],value=words(m[2])[0]??'';ctr.env=(ctr.env||[]).filter(e=>e.name!==m[1]);ctr.env.push({name:m[1],value});
          },'env updated')),
          rule('rollout restart '+kind+'[ /]'+name,s=>{
            if(read(s))return read(s);changed(s);sync(s.cluster,'restart');return resource+'/'+name+' restarted';
          }),
          rule('delete '+kind+'[ /]'+name,s=>{if(read(s))return read(s);s.cluster.deleted=true;sync(s.cluster,'delete');changed(s);
            return resource+' "'+name+'" deleted from payments namespace';}),
          ...(o.writes?o.writes(install,sync):[])];
      }});
  }

  /* podEvents(name, node, spec, {age, started}) → naye Pod ke Normal events, describe pod ke format mein
     (init containers pehle, "spec.initContainers{x}: " prefix ke saath — kind v1.37 capture 2026-12-04).
     getEvents(rows, podName) → wahi events `kubectl get events` ke format mein (prefix nahi hota, OBJECT pod/x). */
  function podEvents(name, node, spec, o = {}) {
    const age = o.age || '44s', started = o.started || '43s';
    const ev = [['Normal', 'Scheduled', age, 'default-scheduler', `Successfully assigned payments/${name} to ${node}`]];
    for (const [group, list] of [['initContainers', spec.initContainers || []], ['containers', spec.containers || []]])
      for (const c of list) {
        const p = `spec.${group}{${c.name}}: `;
        ev.push(['Normal', 'Pulled', started, 'kubelet', `${p}Container image "${c.image}" already present on machine and can be accessed by the pod`],
          ['Normal', 'Created', started, 'kubelet', p + 'Container created'], ['Normal', 'Started', started, 'kubelet', p + 'Container started']);
      }
    return ev;
  }
  const getEvents = (rows, podName) => rows.map(([type, reason, age, , msg]) => [age.replace(/ \(x.*/, ''), type, reason, 'pod/' + podName, msg.replace(/^spec\.\w+\{[^}]+\}: /, '')]);
  /* eventsRule(rows) → `kubectl get events` (+ --sort-by, -A nahi). rows(s) = [[lastSeen, type, reason, object, message]].
     --field-selector: reason= / type= / involvedObject.name= / involvedObject.kind= (comma se kai), != bhi.
     Khaali → asli "No resources found in payments namespace." */
  function eventsRule(rows, onRead) {
    return rule('get (?:ev|events?)((?: (?:--sort-by[ =]\\S+|--field-selector[ =]\\S+|-o wide))*)', (s, m) => {
      const sel = ((m[1] || '').match(/--field-selector[ =](\S+)/) || [])[1];
      const keys = { reason: 2, type: 1, 'involvedObject.name': 3, 'involvedObject.kind': 3 };
      let list = rows(s);
      for (const part of sel ? sel.replace(/^['"]|['"]$/g, '').split(',') : []) {
        const t = part.match(/^([\w.]+)(!=|==|=)(.*)$/);
        // asli text (kind v1.37, 2026-12-04): "... field selector "foo=bar": field label not supported: foo"
        if (!t || !(t[1] in keys)) return bad(`Error from server (BadRequest): Unable to find "/v1, Resource=events" that match label selector "", field selector "${sel}": field label not supported: ${t ? t[1] : part}`);
        const val = r => t[1] === 'involvedObject.name' ? r[3].split('/')[1] : t[1] === 'involvedObject.kind' ? { pod: 'Pod', replicaset: 'ReplicaSet', deployment: 'Deployment', persistentvolumeclaim: 'PersistentVolumeClaim' }[r[3].split('/')[0]] : r[keys[t[1]]];
        list = list.filter(r => (val(r) === t[3]) === (t[2] !== '!='));
      }
      if (!list.length) return 'No resources found in payments namespace.';
      const out = KG.oncall.tbl([['LAST SEEN', 'TYPE', 'REASON', 'OBJECT', 'MESSAGE'], ...list]);
      if (onRead) onRead(s, out, list);
      return out;
    });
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
      homework: '<pre>cd real-labs/' + info.dir + '\n' + (info.start || 'kubectl apply -f setup.yaml') + '</pre><p>' + info.practice + '</p>',
    };
  }

  KG.incidentKit = {
    bad, notFound, execId, missingTool, NS, words, edit, pod, deployment, service, target, podSuffix,
    record, seen, after, changed, rule, remote, getYAML, format, goJSON, podSpec, main, binary, size, qty,
    controllerMission, selectorMatches, undoWarn, timeAgo, describeNode, pvcView, replicaSetView, revisionView, resourceView, controllerView, nodeInventory, nodeView, eligibleNodes, workloadPods, eventView, rolloutView, kindRe, describeController, describeClaim, objectRead, sliceReads, podReads, resourceChanges, tabwrite, describeTable, describePod, describeDeploy, probeText, dfOut, busyboxDf, validateDoc, storedManifest, mission, patchRule, tailOf, withHits, http, nginxError, nginxWelcome, pyErrorPage, question, level, rsHash, podEvents, getEvents, eventsRule,
  };
})();
