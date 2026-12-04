(function () {
  const webRoot = '/usr/share/nginx/html';
  // Shared helpers: incidents-kit.js (KG.incidentKit) — API naksha wahin upar likha hai.
  const { bad, notFound, missingTool, words, edit, pod, deployment, service, target, podSuffix, record, seen, after, changed,
    rule, remote, getYAML, format, podSpec, main, binary, mission, patchRule, tailOf, withHits, http, question, level } = KG.incidentKit;
  const client = pod('client', 'client', '10.244.1.4');
  const loopPod = pod('pay-api-65bc9d76fb-pfcrg', 'pay-api', '10.244.2.3', 'gurukul-worker2');
  const webPod = pod('pay-api-74d59b6fb8-znk4q', 'pay-api', '10.244.2.4', 'gurukul-worker2');
  const notifyName = 'notify-78975fdb77-nw4km';
  const notify = target('notify', notifyName);
  const loopSource = `apiVersion: apps/v1
kind: Deployment
metadata: {name: pay-api, namespace: payments}
spec:
  replicas: 1
  selector:
    matchLabels: {app: pay-api}
  template:
    metadata:
      labels: {app: pay-api}
    spec:
      containers:
      - name: pay-api
        image: python:3.12-alpine
        command: [python]
        args: ["-m", "http.server", "8080", "--bind", "127.0.0.1"]
        readinessProbe:
          exec:
            command: [python, -c, "from urllib.request import urlopen; urlopen('http://127.0.0.1:8080/',timeout=2).close()"]
          timeoutSeconds: 3
        workingDir: /checkout
        volumeMounts: [{name: page, mountPath: /checkout, readOnly: true}]
      volumes:
      - name: page
        configMap: {name: checkout}
`;
  const mountSource = `apiVersion: apps/v1
kind: Deployment
metadata: {name: pay-api, namespace: payments}
spec:
  replicas: 1
  selector:
    matchLabels: {app: pay-api}
  template:
    metadata:
      labels: {app: pay-api}
    spec:
      containers:
      - name: pay-api
        image: nginx:1.27-alpine
        readinessProbe:
          tcpSocket: {port: 80}
        volumeMounts:
        - name: banner
          mountPath: /usr/share/nginx/html
          readOnly: true
      volumes:
      - name: banner
        configMap: {name: banner}
`;
  const secretSource = `apiVersion: v1
kind: Secret
metadata: {name: auth, namespace: payments}
type: Opaque
stringData:
  token: |
    test-key
`;
  const jobSource = `apiVersion: batch/v1
kind: CronJob
metadata: {name: ledger-close, namespace: payments}
spec:
  schedule: "* * * * *"
  suspend: true
  concurrencyPolicy: Forbid
  jobTemplate:
    spec:
      backoffLimit: 1
      template:
        spec:
          restartPolicy: Never
          containers:
          - name: settle
            image: busybox:1.36
            command: [sh, -c, 'echo "report saved" | tee /shared/report']
            volumeMounts: [{name: shared, mountPath: /shared}]
          - name: shipper
            image: busybox:1.36
            command: [sh, -c, 'touch /shared/report && exec tail -f /shared/report']
            volumeMounts: [{name: shared, mountPath: /shared}]
          volumes:
          - name: shared
            emptyDir: {}
`;
  const sidecarPatch = `[
  {
    "op": "add",
    "path": "/spec/jobTemplate/spec/template/spec/initContainers",
    "value": []
  },
  {
    "op": "move",
    "from": "/spec/jobTemplate/spec/template/spec/containers/1",
    "path": "/spec/jobTemplate/spec/template/spec/initContainers/0"
  },
  {
    "op": "add",
    "path": "/spec/jobTemplate/spec/template/spec/initContainers/0/restartPolicy",
    "value": "Always"
  }
]`;

  const hiddenFiles = `drwxrwxrwx    3 root     root          4096 Dec  3 18:06 .
drwxr-xr-x    3 root     root          4096 Apr 16  2025 ..
drwxr-xr-x    2 root     root          4096 Dec  3 18:06 ..2026_12_03_18_06_58.2657541126
lrwxrwxrwx    1 root     root            32 Dec  3 18:06 ..data -> ..2026_12_03_18_06_58.2657541126
lrwxrwxrwx    1 root     root            17 Dec  3 18:06 banner.txt -> ..data/banner.txt`;
  const maskedLog = `2026/12/03 18:07:05 [error] 35#35: *1 directory index of "/usr/share/nginx/html/" is forbidden, client: 10.244.1.4, server: localhost, request: "GET / HTTP/1.1", host: "10.244.2.4"
10.244.1.4 - - [03/Dec/2026:18:07:05 +0000] "GET / HTTP/1.1" 403 153 "-" "curl/8.11.1" "-"`;

  // pay-api Pod/Deployment ke reads (dono web levels mein same).
  const podReads = backend => [
    getYAML('deploy(?:ments?)?', 'pay-api', s => format(s.cluster.manifest)),
    rule(`describe (?:pods?|po)(?:[ /]${backend.name})?`, s => `Name:         ${backend.name}\nNamespace:    payments\nStatus:       Running\nIP:           ${backend.ip}\nContainers:\n  pay-api:\n    Image:      ${main(s.cluster).image}\n    State:      Running\n    Args:       ${(main(s.cluster).args || []).join(' ')}\n    Mounts:\n${(main(s.cluster).volumeMounts || []).map(v => '      '+v.mountPath+' from '+v.name+(v.subPath ? ' (ro,path="'+v.subPath+'")' : ' (ro)')).join('\n')}`),
  ];
  // Client ki curl/wget ne kya dekha → task evidence.
  const webSeen = (s, r, t, shown) => {
    if (r.code === 200 && (t.path === '/' || t.path === '/index.html')) record(s, 'checkout', shown);
    if (r.code === 200 && t.path === '/promo/banner.txt') record(s, 'banner', shown);
  };
  const payWeb = (backend, endpointPort, serve, kind) => [
    ...http({ host: 'pay-api', svcIP: '10.96.0.43', backends: [backend], endpointPort, serve, kind,
      clients: [{ name: 'client', ip: '10.244.1.4', node: 'gurukul-worker' }], onSeen: webSeen }),
    ...podReads(backend),
  ];
  // nginx:1.27-alpine ka asli default index (615 bytes, aakhri newline ke saath).
  const indexPage = '<!DOCTYPE html>\n<html>\n<head>\n<title>Welcome to nginx!</title>\n<style>\nhtml { color-scheme: light dark; }\nbody { width: 35em; margin: 0 auto;\nfont-family: Tahoma, Verdana, Arial, sans-serif; }\n</style>\n</head>\n<body>\n<h1>Welcome to nginx!</h1>\n<p>If you see this page, the nginx web server is successfully installed and\nworking. Further configuration is required.</p>\n\n<p>For online documentation and support please refer to\n<a href="http://nginx.org/">nginx.org</a>.<br/>\nCommercial support is available at\n<a href="http://nginx.com/">nginx.com</a>.</p>\n\n<p><em>Thank you for using nginx.</em></p>\n</body>\n</html>';
  const nginxError = (code, reason) => `<html>\n<head><title>${code} ${reason}</title></head>\n<body>\n<center><h1>${code} ${reason}</h1></center>\n<hr><center>nginx/1.27.5</center>\n</body>\n</html>`;
  function server(c) {
    const ctr = main(c);
    const args = [...(ctr.command || []), ...(ctr.args || [])];
    const module = args.indexOf('http.server');
    const bind = args.find(a => a.startsWith('--bind='))?.slice(7) ?? args[args.indexOf('--bind')+1];
    const address = args.includes('--bind') || args.some(a => a.startsWith('--bind=')) ? bind : '0.0.0.0';
    const port = Number(args[module+1] || 8000);
    const active = c.manifest.spec.replicas !== 0 && ctr.image.startsWith('python:') && args[0] === 'python' && module > 0;
    return { address, port, active };
  }
  const servesCheckout = c => {
    const ctr = main(c);
    const pageVolume = podSpec(c.manifest).volumes?.find(v => v.configMap?.name === 'checkout');
    return Boolean(pageVolume && ctr.volumeMounts?.some(m => m.name === pageVolume.name && m.mountPath === ctr.workingDir));
  };
  // Pod IP (doosre Pod/Service) se connection tabhi jab socket sab interfaces par khula ho.
  const openToPodIP = (c, port) => { const srv = server(c); return srv.active && srv.port === port && ['0.0.0.0','::'].includes(srv.address); };
  // Probe 127.0.0.1:8080 maangta hai — port badla toh Pod Ready nahi rahega.
  const reachable = c => openToPodIP(c, c.port) && server(c).port === 8080 && servesCheckout(c);
  const checkoutPage = (c, path, port) => !openToPodIP(c, port) ? {code:0} :
    servesCheckout(c) && (path === '/' || path === '/index.html') ? {code:200,body:'ChaiPay checkout'} : {code:404,body:''};
  const outside = 'kubectl exec client -- curl -sS http://pay-api';
  const local = 'kubectl exec deploy/pay-api -- wget -qO- http://127.0.0.1:8080/';
  const listener = 'kubectl exec deploy/pay-api -- netstat -tln';
  const listenTarget = target('pay-api',loopPod.name);
  // busybox netstat (python:3.12-alpine) — asli headers, kind par capture.
  function netstat(s, flagText) {
    const f = flagText.replace(/[\s-]/g, '');
    const srv = server(s.cluster);
    const pid = f.includes('p'), numeric = f.includes('n'), all = f.includes('a'), listening = f.includes('l') && !all;
    const inetOnly = f.includes('t') || f.includes('u');
    const title = all ? 'Active Internet connections (servers and established)' : listening ? 'Active Internet connections (only servers)' : 'Active Internet connections (w/o servers)';
    const header = 'Proto Recv-Q Send-Q Local Address           Foreign Address         State       ' + (pid ? 'PID/Program name' : '');
    const addr = numeric ? srv.address : srv.address === '127.0.0.1' ? 'localhost' : srv.address;
    const port = numeric ? srv.port : srv.port === 8080 ? 'http-alt' : srv.port;
    const row = (all || listening) && srv.active ? '\ntcp        0      0 ' + (addr + ':' + port).padEnd(24) + '0.0.0.0:*               LISTEN      ' + (pid ? '1/python' : '') : '';
    const unix = all && !inetOnly ? '\nActive UNIX domain sockets (servers and established)\nProto RefCnt Flags       Type       State         I-Node Path' : '';
    const out = (title + '\n' + header.trimEnd() + row.trimEnd() + unix);
    return row ? record(s, 'listener', out) : out;
  }
  const probeLog = ['18:06:41','18:06:51','18:07:01'].map(t => `127.0.0.1 - - [03/Dec/2026 ${t}] "GET / HTTP/1.1" 200 -`).join('\n');
  const loopback = mission({
    resource: 'deployment.apps', file: 'pay-api.yaml', source: loopSource,
    goal: 'Client Pod ko pay-api Service ke port 80 par checkout chahiye. Deployment ki file pay-api.yaml hai. Terminal mein seedha curl client Pod se chalta hai. Apply ke baad simulator naye Pod ka haal dikhata hai.',
    cluster: { port:8080, pods:[client,loopPod], services:[service('pay-api',80)], deployments:[deployment('pay-api')] },
    reads: [
      ...payWeb(loopPod, c => c.port, checkoutPage, 'python'),
      remote(listenTarget,'netstat((?: -[a-zA-Z]+)*)',(s,m) => netstat(s, m[1] || '')),
      remote(listenTarget,'ss(?: .*)?',() => missingTool('ss')),
      remote(listenTarget,'(wget .+|python3? -c .+)',(s,m) => {
        const cmd = m[1];
        const match = cmd.match(/http:\/\/(127\.0\.0\.1|localhost)(?::(\d+))?\/?/);
        const isWget = cmd.startsWith('wget ');
        if (!match || !(isWget || cmd.includes('urlopen'))) return bad('(simulator) Pod ke andar ka test: wget -qO- http://127.0.0.1:8080/ ya Python urlopen chalao.');
        const srv = server(s.cluster);
        const ok = srv.active && ['0.0.0.0','::','127.0.0.1'].includes(srv.address) && srv.port === Number(match[2] || 80);
        if (!ok) return bad(isWget ? `wget: can't connect to remote host (127.0.0.1): Connection refused\ncommand terminated with exit code 1`
          : 'Traceback (most recent call last):\n  ...\nConnectionRefusedError: [Errno 111] Connection refused\n\nDuring handling of the above exception, another exception occurred:\n\nTraceback (most recent call last):\n  ...\n    raise URLError(err)\nurllib.error.URLError: <urlopen error [Errno 111] Connection refused>\ncommand terminated with exit code 1');
        const quiet = /\s-[a-zA-Z]*q/.test(cmd);
        const body = 'ChaiPay checkout';
        const out = isWget ? (quiet ? body : `Connecting to ${match[1]}:${match[2] || 80} (127.0.0.1:${match[2] || 80})\nwriting to stdout\n${body}\n-                    100% |********************************|    17  0:00:00 ETA\nwritten to stdout`)
          : cmd.includes('print') ? (cmd.includes('.read') ? "b'ChaiPay checkout\\n'" : '200') : '';
        return record(s,'local',out);
      }),
      rule(`logs ${listenTarget}(?: --tail[ =]\\d+)?`, (s,m) => tailOf(withHits(probeLog, s.cluster), m)),
    ],
    writes: install => [patchRule('deploy(?:ment)?','pay-api',install),
      rule("patch (?:svc|service)[ /]pay-api (.+)",(s,m) => {
        const port = m[1].match(/"targetPort"\s*:\s*(\d+)/);
        if (!port) return bad('(simulator) Service patch mein targetPort dekho.');
        s.cluster.port = Number(port[1]); changed(s); return 'service/pay-api patched';
      })],
    tasks:[seen('Dekho ki Service kis Pod IP aur port par bhejti hai.','endpoint'),seen('pay-api Pod ke andar localhost se checkout maango.','local'),seen('Listener ka address padho.','listener'),
      {text:'pay-api server apne Pod IP par connection le.',check:s=>reachable(s.cluster)},after('Client Pod se Service par checkout dobara kholo.','checkout',reachable)],
    solution:['kubectl describe svc pay-api',local,listener,edit('pay-api.yaml','"127.0.0.1"','"0.0.0.0"'),'kubectl apply -f pay-api.yaml',outside],
    why:['Service ki description mein backend Pod ka IP aur target port milta hai.','Localhost par checkout milne se pata chalta hai ki server chal raha hai.','Local Address se pata chalta hai ki server kahan sun raha hai.',
      'Bind address batata hai ki server kahan sunta hai. 0.0.0.0 par server Pod IP se bhi connection leta hai.','Apply ke baad Deployment badli settings se Pod banata hai.','Client Pod ka jawab batata hai ki Service se checkout khulta hai.'],
    hints:['Service ka endpoint dekho. pay-api Pod mein netstat ka Local Address padho.','pay-api ka server sirf localhost par sun raha hai.'],
    cause:'Service ne Pod IP par connection bheja. pay-api server sirf localhost par sun raha tha.',
    successText:'pay-api ab Pod IP par bhi sunta hai. Client ko checkout mila.<br>Agli baar dhyaan rakho: server Pod mein localhost aur client Pod se Service dono check karo.',
  });

  // Banner ConfigMap kahan dikhta hai. subPath = sirf ek file (directory nahi dhakti).
  function bannerMount(c) {
    const ps = podSpec(c.manifest);
    const volume = ps.volumes?.find(v => v.configMap?.name === 'banner');
    const m = main(c).volumeMounts?.find(x => volume && x.name === volume.name);
    if (!m?.mountPath) return null;
    const path = m.mountPath.replace(/\/$/, '') || '/';
    const items = volume.configMap.items;
    const key = items ? items.find(i => i.key === 'banner.txt')?.path : 'banner.txt';
    if (m.subPath) return { path, dir: null, file: m.subPath === key ? path : null };
    return { path, dir: path, file: key ? path + '/' + key : null };
  }
  const bannerPath = c => bannerMount(c)?.dir;
  function page(c, path, port = 80) {
    if (port !== 80 || c.manifest.spec.replicas === 0 || !main(c).image.startsWith('nginx:')) return {code:0};
    const mt = bannerMount(c);
    const full = webRoot + path;
    if (mt?.file && full === mt.file) return {code:200,body:'Diwali offer'};
    const masks = mt?.dir && (mt.dir === webRoot || webRoot.startsWith(mt.dir + '/'));
    if (masks) return path === '/' && mt.dir === webRoot ? {code:403,body:nginxError(403,'Forbidden')} : {code:404,body:nginxError(404,'Not Found')};
    if (mt?.dir && full === mt.dir + '/') return {code:403,body:nginxError(403,'Forbidden')};
    if (path === '/' || path === '/index.html') return {code:200,body:indexPage};
    return {code:404,body:nginxError(404,'Not Found')};
  }
  const mountOK = c => page(c,'/').code === 200 && page(c,'/promo/banner.txt').code === 200;
  const webTarget = target('pay-api',webPod.name);
  const listing = 'kubectl exec deploy/pay-api -- ls -la '+webRoot;
  const control = 'kubectl exec image-check -- ls '+webRoot+'/index.html';
  const imageRows = ['-rw-r--r--    1 root     root           497 Apr 16  2025 50x.html','-rw-r--r--    1 root     root           615 Apr 16  2025 index.html'];
  function htmlListing(c, flags) {
    const long = flags.includes('l'), all = /[aA]/.test(flags);
    const mt = bannerMount(c);
    if (mt?.dir === webRoot) return !long ? (all ? '..2026_12_03_18_06_58.2657541126\n..data\nbanner.txt' : 'banner.txt')
      : all ? hiddenFiles : hiddenFiles.split('\n').pop();
    const extra = mt && mt.path.startsWith(webRoot + '/') ? mt.path.slice(webRoot.length + 1).split('/')[0] : null;
    const extraRow = !extra ? null : mt.dir === mt.path && mt.path === webRoot + '/' + extra
      ? `drwxrwxrwx    3 root     root          4096 Dec  3 18:20 ${extra}`
      : mt.path.slice(webRoot.length + 1).includes('/') ? `drwxr-xr-x    2 root     root          4096 Dec  3 18:20 ${extra}`
      : `-rw-r--r--    1 root     root            13 Dec  3 18:20 ${extra}`;
    if (!long) return ['50x.html','index.html', extra].filter(Boolean).sort().join('\n');
    return [...(all ? ['drwxr-xr-x    1 root     root          4096 Dec  3 18:20 .','drwxr-xr-x    1 root     root          4096 Apr 16  2025 ..'] : []), ...imageRows, extraRow]
      .filter(Boolean).join('\n');
  }
  const mountMask = mission({
    resource:'deployment.apps', file:'pay-api.yaml', source:mountSource,
    goal:'Client Pod ko / par checkout aur /promo/banner.txt par offer chahiye. Deployment ki file pay-api.yaml hai. Terminal mein seedha curl client Pod se chalta hai.',
    cluster:{pods:[client,webPod,pod('image-check','control','10.244.1.5')],services:[service('pay-api',80)],deployments:[deployment('pay-api')]},
    reads:[
      ...payWeb(webPod,()=>80,page,'nginx'),
      remote(webTarget, 'ls(?: (-[alhA]+))? /usr/share/nginx/html/?',(s,m)=>record(s,'mounted',htmlListing(s.cluster, m[1] || ''))),
      remote('(?:pod/)?image-check','ls(?: -[al]+)? /usr/share/nginx/html(/index\\.html)?/?',(s,m)=>record(s,'control',m[1] ? webRoot+'/index.html' : '50x.html\nindex.html')),
      rule(`logs ${webTarget}(?: --tail[ =]\\d+)?`,(s,m)=>tailOf(withHits(maskedLog, s.cluster), m)),
      remote('client',`sh -c 'curl -s http://pay-api/ \\| head -n 2'`,s=>page(s.cluster,'/').body.split('\n').slice(0,2).join('\n')),
    ],
    writes:install=>[patchRule('deploy(?:ment)?','pay-api',install),
      rule('rollout restart deploy(?:ment)?/pay-api',()=> 'deployment.apps/pay-api restarted'),
      rule('set image deploy(?:ment)?/pay-api pay-api=(nginx:[\\w.-]+)',(s,m)=>{
        main(s.cluster).image=m[1]; changed(s); return 'deployment.apps/pay-api image updated';
      })],
    tasks:[seen('pay-api ki HTML directory dekho.','mounted'),seen('image-check Pod mein index.html dhoondo.','control'),
      {text:'Nginx ko index aur promo/banner.txt dono files milni chahiye.',check:s=>mountOK(s.cluster)},after('Checkout dobara kholo.','checkout',mountOK),after('Promo URL se banner maango.','banner',mountOK)],
    solution:[listing,control,edit('pay-api.yaml','mountPath: '+webRoot,'mountPath: '+webRoot+'/promo'),'kubectl apply -f pay-api.yaml',
      'kubectl exec client -- curl -s pay-api/','kubectl exec client -- curl -fsS pay-api/promo/banner.txt'],
    why:['Directory listing batati hai ki mounted files kahan hain.','image-check mein nginx ki apni index.html dikhti hai.',
      'Banner ko promo directory mein lagane se index.html nginx ko dikhti hai.','Apply ke baad naya Pod banner ko promo mein mount karta hai.','Checkout ka jawab batata hai ki nginx index.html padh sakta hai.','Promo URL kholne par Diwali offer milna chahiye.'],
    hints:['pay-api aur image-check ki HTML directory dekho.','Banner ka mount poori HTML directory dhak raha hai.'],
    cause:'ConfigMap poori HTML directory par lagi thi. Nginx ko banner dikha. Image ki index.html chhup gayi.',
    successText:'Poora HTML folder banner ke neeche chhup gaya tha. Ab checkout aur promo dono khulte hain.<br>Agli baar dhyaan rakho: client se dono URL ka content padho.',
  });

  const rawToken = c => c.manifest?.data?.token != null ? atob(c.manifest.data.token) : binary(c.manifest?.stringData?.token ?? '');
  const tokenOK = c => !!c.manifest && rawToken(c) === 'test-key';
  const encoded = c => c.manifest?.data?.token || '';
  const logAuth = 'kubectl logs deploy/notify --tail=1';
  const sendReceipt = 'kubectl exec deploy/notify -- python /app/receipt.py --once';
  const byteError = tool => bad(`${tool}: /auth/token: No such file or directory\ncommand terminated with exit code 1`);
  // Pod mein mounted file: Secret delete hone par kubelet purani file rehne deta hai.
  const mountedToken = c => c.manifest ? (c.manifest.data?.token != null || c.manifest.stringData?.token != null ? rawToken(c) : null) : c.lastToken;
  const authLog = c => 'ledger auth: HTTP '+(mountedToken(c) === 'test-key'?'200':'401');
  const secretLF = mission({
    resource:'secret',file:'auth-secret.yaml',source:secretSource,
    goal:'notify se ledger ko nayi receipt bhejo. Ledger ke dummy token test-key mein 8 bytes hain. Secret ki file auth-secret.yaml hai.',
    files:{'token.txt':{desc:'Public dummy token ki source file',content:'test-key\n',apply:()=>bad('error: expected a Kubernetes object')}},
    cluster:{pods:[pod(notifyName,'notify','10.244.1.6'),pod('ledger-589f8bc4cf-f7lqb','ledger','10.244.2.6')],services:[service('ledger',8080)],deployments:['notify','ledger'].map(deployment)},
    reads:[
      rule(`logs ${notify}(?: --tail[ =]\\d+)?`,s=>record(s,'authlog',authLog(s.cluster))),
      getYAML('secrets?','auth',s=>s.cluster.manifest ? format(s.cluster.manifest) : notFound('secrets','auth')),
      rule(`get secrets?[ /]auth -o[ =]jsonpath=['"]?\\{\\.data\\.token\\}['"]?`,s=>s.cluster.manifest ? record(s,'bytes',encoded(s.cluster)) : notFound('secrets','auth')),
      remote(notify,'(wc -c|od -c) /auth/token',(s,m)=>{
        const value = mountedToken(s.cluster);
        if (value == null) return byteError(m[1].split(' ')[0]);
        const chars = [...value].map(ch => (ch === '\n' ? '\\n' : ch).padStart(4)).join('');
        const out = m[1] === 'wc -c' ? value.length+' /auth/token' : '0000000'+chars+'\n'+value.length.toString(8).padStart(7,'0');
        return record(s,'bytes',out);
      }),
      remote(notify,'python3? /app/receipt\\.py --once',s=>mountedToken(s.cluster) === 'test-key' ? record(s,'receipt',authLog(s.cluster)) : bad(authLog(s.cluster)+'\ncommand terminated with exit code 1')),
      rule(`describe (?:po|pods?)(?:[ /]${notifyName})?`,()=>`Name:         ${notifyName}\nNamespace:    payments\nContainers:\n  notify:\n    State:          Running\n    Mounts:\n      /auth from auth (ro)\nVolumes:\n  auth:\n    Type:        Secret\n    SecretName:  auth`),
    ],
    writes: install=>[patchRule('secrets?','auth',(s,d,v)=>s.cluster.manifest ? install(s,d,v) : notFound('secrets','auth')),
      rule('delete secrets?[ /]auth',s=>{
        if (!s.cluster.manifest) return notFound('secrets','auth');
        s.cluster.lastToken=mountedToken(s.cluster); s.cluster.manifest=null; changed(s); return 'secret "auth" deleted from payments namespace';
      }),
      rule('create secret generic auth --from-(literal|file)(?:=| )token=(.+)',(s,m)=>{
        if (s.cluster.manifest) return bad('error: failed to create secret secrets "auth" already exists');
        const arg=words(m[2])[0];
        if (m[1]==='file' && arg!=='token.txt') return bad(`error: error reading ${arg}: no such file or directory`);
        const doc=KG.yaml.parse(secretSource);
        doc.stringData.token=m[1]==='file' ? s.files[arg].content : arg;
        return install(s,doc,'created');
      }),
      rule('rollout restart deploy(?:ment)?/notify',()=> 'deployment.apps/notify restarted')],
    tasks:[seen('notify ki request ka status dekho.','authlog'),seen('File ke bytes gino, od ka output padho ya Secret mein encoded token dekho.','bytes'),
      {text:'auth Secret mein ledger ka 8-byte token rakho.',check:s=>tokenOK(s.cluster)},after('Nayi receipt ledger ko bhejo.','receipt',tokenOK)],
    solution:[logAuth,'kubectl exec deploy/notify -- wc -c /auth/token',edit('auth-secret.yaml','token: |','token: |-'),'kubectl apply -f auth-secret.yaml',sendReceipt],
    why:['HTTP 401 batata hai ki ledger ne token reject kiya.','8 ki jagah 9 bytes milna extra byte ka saboot hai.',
      'YAML mein |- token ke aakhir ki newline hata deta hai.','Apply auth Secret badalta hai. Simulator mein notify ko badli hui file turant dikhti hai.','notify nayi file padhkar ledger se jawab leta hai.'],
    hints:['notify ke logs aur /auth/token ka byte count dekho.','Token ke aakhir mein ek extra newline hai.'],
    cause:'notify ki token file ke aakhir mein newline thi. Ledger ko 8 ki jagah 9 bytes mile.',
    successText:'Token se newline hat gayi. Ledger ne nayi receipt le li.<br>Agli baar dhyaan rakho: Pod ke andar token ki file ka size dekho.',
  });

  const shipperLine = '          - name: shipper';
  const nativeLine = '          initContainers:\n' + shipperLine + '\n            restartPolicy: Always';
  const oldName = 'rep-old-kqr9h';
  const table = rows => KG.oncall.tbl(rows);
  const sourcePod = podSpec(KG.yaml.parse(jobSource));
  function jobSnapshot(name, ps) {
    const init = ps.initContainers || [];
    const regular = ps.containers;
    const tail = ctr => (ctr.command || []).concat(ctr.args || []).join(' ').includes('tail -f');
    const blocked = init.some(c => c.restartPolicy !== 'Always' && tail(c));
    const writer = regular.find(c => c.name === 'settle');
    const report = !blocked && !!writer && (writer.command || []).join(' ').includes('report saved');
    const helper = init.some(c => c.name === 'shipper' && c.restartPolicy === 'Always' && tail(c));
    const complete = !blocked && !regular.some(c => tail(c) || c.restartPolicy === 'Always');
    const total = regular.length + init.filter(c => c.restartPolicy === 'Always').length;
    // Pod ka suffix naam se banta hai (asli jaisa random dikhe, par har baar same).
    const suffix = name === 'rep-old' ? 'kqr9h' : podSuffix(name);
    const row = pod(name+'-'+suffix,'ledger','10.244.1.7');
    Object.assign(row,{labels:{'job-name':name},age:name==='rep-old'?'47m':'20s', ready:(blocked || complete ? 0 : regular.filter(tail).length)+'/'+total,
      status:blocked?'Init:0/1':complete?'Completed':'NotReady'});
    return { name, row, report, helper, blocked, complete, ps:KG.cloneCluster(ps) };
  }
  function describeJobPod(job) {
    const state = (ctr, group) => {
      if (group === 'regular' && job.blocked) return '    State:          Waiting\n      Reason:       PodInitializing\n    Ready:          False';
      if (job.complete || (ctr.name === 'settle' && job.report))
        return '    State:          Terminated\n      Reason:       Completed\n      Exit Code:    0\n    Ready:          False';
      return '    State:          Running\n    Ready:          True';
    };
    const section = (ctrs,group) => ctrs.map(c=>'  '+c.name+':\n'+state(c,group)).join('\n');
    const init = job.ps.initContainers || [];
    return `Name:         ${job.row.name}\nNamespace:    payments\n` +
      (init.length ? 'Init Containers:\n'+section(init,'init')+'\n' : '') +
      'Containers:\n'+section(job.ps.containers,'regular');
  }
  const oldJob = jobSnapshot('rep-old',sourcePod);
  const jobOK = c => {
    const template = jobSnapshot('preview',podSpec(c.manifest));
    return template.helper && template.report && template.complete && c.manifest.spec.concurrencyPolicy === 'Forbid' &&
      c.jobs['rep-new']?.helper && c.jobs['rep-new'].report && c.jobs['rep-new'].complete;
  };
  const jobSidecar = mission({
    resource:'cronjob.batch',file:'ledger-close.yaml',source:jobSource,
    goal:'Finance ko report chahiye. Job ka status bhi Complete hona chahiye. ledger-close.yaml mein shipper aur Forbid dono rakho. Nayi template se rep-new chalao. Lab mein CronJob ka schedule band hai.',
    cluster:{jobs:{'rep-old':oldJob},pods:[oldJob.row]},
    files:{'sidecar.json': {desc:'Native sidecar ka JSON patch',content:sidecarPatch,apply:()=>bad('error: expected a Kubernetes object, got an array')}},
    reads:[
      getYAML('(?:cj|cronjobs?)','ledger-close',s=>format(s.cluster.manifest)),
      rule('get jobs?(?:[ /](rep-[\\w-]+))?',(s,m)=>{
        const jobs=Object.values(s.cluster.jobs).filter(j=>!m[1] || j.name===m[1]).sort((a,b)=>a.name.localeCompare(b.name));
        if (!jobs.length) return notFound('jobs.batch',m[1]);
        const out=table([['NAME','STATUS','COMPLETIONS','DURATION','AGE'],...jobs.map(j=>[j.name,j.complete?'Complete':'Running',j.complete?'1/1':'0/1',j.complete?'9s':j.row.age,j.row.age])]);
        if (jobs.some(j=>j.name==='rep-old')) record(s,'jobs',out);
        if (jobs.some(j=>j.name==='rep-new' && j.complete)) record(s,'complete',out);
        return out;
      }),
      rule('get (?:pods?|po)(?: -l (?:batch.kubernetes.io/)?job-name=([\\w-]+))?',(s,m)=>{
        const pods=s.cluster.pods.filter(p=>!m[1] || p.labels['job-name']===m[1]).sort((a,b)=>a.name.localeCompare(b.name));
        return table([['NAME','READY','STATUS','RESTARTS','AGE'],...pods.map(p=>[p.name,p.ready,p.status,0,p.age])]);
      }),
      rule('describe (?:pods?|po)(?:[ /]([\\w-]+))?',(s,m)=>{
        const jobs=Object.values(s.cluster.jobs).filter(j=>!m[1] || j.row.name===m[1]);
        if (!jobs.length) return notFound('pods',m[1]);
        const description=jobs.map(describeJobPod).join('\n\n');
        return jobs.some(j=>j.name==='rep-old') ? record(s,'states',description) : description;
      }),
      rule('logs (?:jobs?/|pod/)?([\\w-]+)(?: (?:-c|--container)[ =](settle|shipper))?(?: --tail[ =]\\d+)?',(s,m)=>{
        const j=Object.values(s.cluster.jobs).find(j=>[j.name,j.row.name].includes(m[1]));
        if (!j) return notFound('pods',m[1]);
        if (j.blocked && m[2]!=='shipper') return bad(`Error from server (BadRequest): container "settle" in pod "${j.row.name}" is waiting to start: PodInitializing`);
        const out=j.report?'report saved':'';
        return j.name==='rep-old' && m[2]!=='shipper' ? record(s,'report',out) : out;
      }),
      rule('wait --for=condition=[Cc]omplete jobs?/(rep-[\\w-]+)(?: --timeout[ =][\\w.]+)?',(s,m)=>{
        const j=s.cluster.jobs[m[1]];
        if (!j) return notFound('jobs.batch',m[1]);
        if (!j.complete) return bad('error: timed out waiting for the condition on jobs/'+j.name);
        const out='job.batch/'+j.name+' condition met';
        return j.name==='rep-new'?record(s,'complete',out):out;
      }),
    ],
    writes:install=>[
      patchRule('(?:cronjobs?|cj)','ledger-close',install,sidecarPatch),
      rule('patch jobs?[ /]rep-old .*ttlSecondsAfterFinished.*',()=> 'job.batch/rep-old patched'),
      rule('create job (rep-[\\w-]+) --from[ =]cronjob/ledger-close',(s,m)=>{
        if (s.cluster.jobs[m[1]]) return bad(`error: failed to create job: jobs.batch "${m[1]}" already exists`);
        const j=jobSnapshot(m[1],podSpec(s.cluster.manifest));
        s.cluster.jobs[j.name]=j; s.cluster.pods.push(j.row); changed(s);
        return 'job.batch/'+j.name+' created';
      }),
      rule('delete jobs?[ /](rep-[\\w-]+)',(s,m)=>{
        if (!s.cluster.jobs[m[1]]) return notFound('jobs.batch',m[1]);
        delete s.cluster.jobs[m[1]]; s.cluster.pods=s.cluster.pods.filter(p=>p.labels['job-name']!==m[1]); changed(s);
        return `job.batch "${m[1]}" deleted from payments namespace`;
      })],
    tasks:[seen('rep-old ki COMPLETIONS ginti dekho.','jobs'),seen('settle ke log mein report ka message padho.','report'),seen('rep-old ke dono containers ka state padho.','states'),
      {text:'Nayi template se rep-new banao. Report aur shipper dono chalne chahiye.',check:s=>jobOK(s.cluster)},after('rep-new ki Complete condition check karo.','complete',jobOK)],
    solution:['kubectl get jobs','kubectl logs job/rep-old -c settle','kubectl describe pod '+oldName,
      edit('ledger-close.yaml',shipperLine,nativeLine),'kubectl apply -f ledger-close.yaml','kubectl create job rep-new --from=cronjob/ledger-close','kubectl wait --for=condition=complete job/rep-new --timeout=120s'],
    why:['0/1 ka matlab hai ki ek run chahiye aur abhi ek bhi poora nahi hua.','report saved batata hai ki settle ne report likh di.',
      'Pod ki description mein settle ka exit code 0 hai. shipper abhi Running hai.',
      'shipper ko initContainers mein rakho. shipper par restartPolicy: Always lagane se helper settle ke saath chalta hai.',
      'Apply CronJob ki template badalta hai. Agli Job ko nayi settings milengi.','rep-new nayi template leti hai. rep-old purani template rakhti hai.','Job Complete hone par finance agla step chala sakti hai.'],
    hints:['rep-old ke Pod ki description mein Containers dekho.','settle band ho gaya. Regular shipper abhi chal raha hai.'],
    cause:'Report ban gayi thi. Regular container shipper chalta raha. Job ko shipper ke rukne ka intezaar tha.',
    successText:'shipper ab native sidecar hai. settle ke baad shipper bhi band hua. Nayi Job Complete hui.<br>Agli baar dhyaan rakho: report ke saath Job ki Complete condition bhi dekho.',
  });

  KG.registerLevels('incidents', [
    level({
      id: 'inc-loopback', icon: '🌐', title: 'Pod ke andar hi chala', badge: 'Listener Jaasoos', dir: '20-loopback', mission: loopback,
      objectives: ['Checkout ko server Pod aur client Pod se kholo.', 'Service ka target port aur server ka address milao.'],
      success: ['Main bata sakta hoon ki connection kahan fail hua.', 'Main client Pod se checkout ka page padh sakta hoon.'],
      story: 'ChaiPay ke dukandaar checkout nahi khol paa rahe. Namespace <code>payments</code> mein client Pod ko error milta hai. <code>curl: (7) Failed to connect to pay-api port 80 after 2 ms: Could not connect to server</code>. Nayi release mein pay-api ko shuru karne ka command badla tha.',
      tools: 'EndpointSlice mein dekho ki Service kis Pod IP aur port par request bhejti hai. Pod mein <code>netstat -tln</code> ka Local Address padho. Local Address batata hai ki server kis address par connection leta hai. Client Pod se <code>curl -sS</code> chalao.',
      first: [
        question('Sabse pehle kya jaanchoge?', ['Service ka targetPort 80 karunga', 'Dono Pods se checkout maangunga', 'CoreDNS ko restart karunga'], 1,
          ['Service ka port 80 ho sakta hai aur server ka port 8080. Pehle server ka port dekho.', 'pay-api Pod mein localhost se page maango. Phir client Pod se Service par request bhejo.', 'Client ko naam ka IP mil chuka hai. DNS restart se connection refuse hone ki wajah nahi dikhegi.']),
        question('Service ka port 80 hai. targetPort badalne se pehle kya check karoge?', ['Ingress ke backend ka port', 'Client ki retry settings', 'Server ka IP aur listen port'], 2,
          ['Client seedha Service ko call kar raha hai. Request Ingress se nahi guzarti.', 'Retry wahi request dobara bhejti hai. Pehle dekho ki server Pod IP par connection leta hai ya nahi.', 'targetPort ko server ke port se milao. Server ko Pod IP par bhi connection lena chahiye.']),
      ],
      transfer: [
        question('Photo API ka naam resolve hota hai. Client mein curl -s se sirf “command terminated with exit code 7” mila. Error ka message kaise dekhoge?',
          ['curl -sL se redirect follow karunga', 'curl -sS se wahi URL fir kholunga', 'curl -sf se HTTP error check karunga'], 1,
          'kubectl exec exit code dikhata hai. curl -s apna error message chhupa leta hai. -sS lagane par connection fail hone ki wajah bhi dikhti hai.'),
        question('Search Pod ke sidecar se localhost:9000 chala. Service ka raasta kaise test karoge?',
          ['Doosre Pod se Service ko call karunga', 'Search Pod mein probe dobara chalaunga', 'Search Pod par port-forward se page kholunga'], 0,
          'Sidecar aur search server ek Pod ka network share karte hain. Doosre Pod se Service par request bhejne se client ka raasta test hota hai.'),
      ],
      interview: [
        question('Client ki request fail hui. Usi waqt Python server ke log mein sirf 127.0.0.1 se GET 200 hain. Kya pata chala?',
          ['Server ne client ko 200 bheja', 'Server ne client ko redirect kiya', 'Pod ki local probe server tak aayi'], 2,
          '127.0.0.1 isi Pod ka localhost hai. GET 200 readiness probe ka hai. Client ki request Python server tak nahi pahunchi.'),
        question('Server 127.0.0.1:8080 par sunta hai. Service sahi Pod IP aur 8080 par bhejti hai. Kaunsa badlaav client ka connection kholega?',
          ['Server ko 0.0.0.0:8080 par sunao', 'Service ka targetPort 80 karo', 'NetworkPolicy mein port 8080 kholo'], 0,
          '0.0.0.0 par server Pod ke sabhi IPv4 addresses par sunta hai. Tab Pod IP par aaya connection bhi server le sakta hai.'),
        question('Rollout poora hai. Kaunsa check batata hai ki dukandaar ko sahi page mil raha hai?',
          ['EndpointSlice mein Ready dekho', 'Client se Service par checkout padho', 'Pod mein localhost ka status dekho'], 1,
          'Client se Service ko call karo. Jawab mein ChaiPay checkout milna chahiye.'),
      ],
      cards: [['EndpointSlice mein kya milta hai?', 'Service ke backend Pod ka IP aur port.'], ['Doosre Pod se 127.0.0.1 kholne par request kahan jaati hai?', 'Request usi Pod mein jaati hai jahan client chal raha hai.'], ['Server ka listener kaise dekho?', '<code>netstat -tln</code> mein Local Address padho. Listener wahi address aur port hai jahan server connection leta hai.']],
      practice: 'Client Pod se ChaiPay checkout kholo.',
    }),
    level({
      id: 'inc-mount-mask', icon: '📂', title: 'Banner aaya, checkout gayab', badge: 'Mount Jaasoos', dir: '21-mount-mask', mission: mountMask,
      objectives: ['Checkout ke HTTP status ko nginx ke log se milao.', 'pay-api aur image-check ki HTML files dekho.'],
      success: ['Main bata sakta hoon ki nginx ko index kahan dikhta hai.', 'Main checkout aur banner dono ka content check kar sakta hoon.'],
      story: 'ChaiPay ke dukandaar checkout par <code>403 Forbidden</code> dekh rahe hain. Diwali banner abhi bhi khulta hai. Team ne namespace <code>payments</code> mein banner ki ConfigMap jodi thi.',
      tools: '<code>curl</code> se checkout aur banner alag kholo. <code>kubectl logs</code> mein nginx ka error padho. Mount par Pod ko volume ki files dikhti hain. <code>ls -la</code> se pay-api aur bina mount wale image-check ki files milao.',
      first: [
        question('Sabse pehle kya jaanchoge?', ['Purani nginx image wapas lagaunga', 'Index ke file permissions badlunga', 'Checkout aur banner ka jawab dekhunga'], 2,
          ['Pehle dekho ki kaunsa URL fail hai. Banner bhi isi image se milta hai.', '403 ke kai kaaran hain. Pehle nginx ka jawab dekho.', 'Banner milne par pata chalta hai ki nginx request le raha hai. Ab checkout ka error nginx ke log se milao.']),
        question('Team index dobara image mein daalna chahti hai. image-check mein index pehle se hai. Ab kya jaanchoge?',
          ['HTML volume ka mountPath', 'Nginx ki image pull policy', 'Service ka backend port'], 0,
          ['mountPath batata hai ki volume ki files kahan dikhti hain. pay-api mein dekho ki us jagah index bacha hai ya nahi.', 'Wahi index nayi image mein bhi hoga. Pehle dekho ki chal rahe Pod mein nginx ko kaunsi files dikhti hain.', 'Banner isi Service se mil raha hai. Port badalne se index file nahi dikhegi.']),
      ],
      transfer: [
        question('Docs Pod mein theme ki ConfigMap lagayi. Ab HTML directory mein sirf theme.css dikhti hai. Pehle kya dekhoge?',
          ['Browser ka asset cache', 'Theme volume ka mountPath', 'Ingress ka URL rewrite'], 1,
          'ls mein bhi files gayab hain. Pod mein mountPath dekho. Directory par volume lagne se image ki files us path par chhup sakti hain.'),
        question('Plugin update ke baad app ko koi plugin nahi milta. Kaise dekhoge ki nayi image mein plugins hain?',
          ['App Pod ko usi volume ke saath banao', 'Purani image par rollback karo', 'Nayi image bina plugin volume ke kholo'], 2,
          'Bina volume wale Pod mein image ki apni files dikhti hain. Nayi image ki plugins directory dekho.'),
      ],
      interview: [
        question('Index dikhna chahiye aur banner ki sirf ek file jodni hai. ConfigMap kaise lagaoge?',
          ['HTML root par readOnly volume lagao', 'Banner file ko subPath se lagao', 'HTML root par sirf banner key ka volume lagao'], 1,
          'subPath se banner.txt ko ek file ke path par mount karo. Baaki HTML directory dikhti rahegi. readOnly aur keys ki list directory mount ko file mount nahi banate.'),
        question('Banner subPath se laga hai. ConfigMap mein offer badla, par nginx purana banner deta hai. Naya offer kaise dikhega?',
          ['Nginx ko config reload bhejo', 'Volume refresh ka intezaar karo', 'Deployment ka naya rollout karo'], 2,
          'Chalte Pod ki subPath file ko ConfigMap ke updates nahi milte. Naye rollout ke Pods naya banner mount karte hain.'),
        question('Fix ke baad kaunsa check batata hai ki checkout bhi chalta hai aur offer bhi sahi hai?',
          ['Dono URL se page aur banner padho', 'Checkout ka HTTP status dekho', 'Pod mein banner ki file padho'], 0,
          'Client ko / par nginx ka index milna chahiye. /promo/banner.txt par Diwali offer milna chahiye.'),
      ],
      cards: [['Mount ke baad index image mein kahan hai?', 'Index ab bhi image mein hai. Mount wali directory mein Pod ko volume ki files dikhti hain.'], ['ls -la mein ..data kya hai?', 'ConfigMap volume ka link hai. Link files ke current version tak jaata hai.'], ['Nginx ke kaunse do URL check karoge?', 'Checkout ke liye / aur offer ke liye /promo/banner.txt.']],
      practice: 'Nginx ka index aur Diwali banner dono kholo.',
    }),
    level({
      id: 'inc-secret-lf', icon: '🔑', title: 'Token mein ek byte extra', badge: 'Byte Jaasoos', dir: '22-secret-lf', mission: secretLF,
      objectives: ['Ledger ka HTTP status padho.', 'Token dikhaye bina file ke bytes gino.'],
      success: ['Main token ki galat length pakad sakta hoon.', 'Main nayi receipt bhejkar token check kar sakta hoon.'],
      story: 'ChaiPay ke cashiers payment le paa rahe hain. Receipt atki hai. Namespace <code>payments</code> mein notify ke log mein <code>ledger auth: HTTP 401</code> hai. Team ne ledger ka token ek file se dobara banaya tha.',
      tools: '<code>kubectl logs</code> mein ledger ka jawab dekho. Ledger ko 8-byte token chahiye. <code>wc -c</code> file ke bytes ginta hai. <code>od -c</code> har byte dikhata hai. Sirf lab ke public dummy token par byte dump dekho.',
      first: [
        question('Sabse pehle kya jaanchoge?', ['notify ka Pod dobara bana kar dekhunga', 'Ledger ka status aur token ka size', 'Ledger aur notify ki key badalunga'], 1,
          ['Naya Pod bhi usi Secret se file lega.', '401 mein ledger ne token reject kiya. notify ki file ka size ledger ke 8 bytes se milao.', 'Pehle chal rahi key ka size check karo. Dono taraf key badalne se ek aur badlaav karna padega.']),
        question('Ledger 401 de raha hai. Team usi token file se Secret dobara banana chahti hai. Usse pehle kya dekhoge?',
          ['notify ki token file ke bytes ginunga', 'notify ka Deployment restart karunga', 'Token ko dobara Base64 karke lagaunga'], 0,
          ['Usi file se dobara banane par wahi bytes Secret mein jaayengi. Pehle gino ki ledger ke 8 bytes aur file ke bytes milte hain ya nahi.', 'Naya Pod bhi usi Secret ki wahi file padhega.', 'Base64 har byte ko encode karta hai. Galat byte bhi saath chali jaayegi.']),
      ],
      transfer: [
        question('Webhook ki test key se signature match nahi hua. Key file ek byte lambi hai. Extra byte kaise pehchanoge?',
          ['Key ko fir Base64 mein encode karunga', 'Nayi signing key banaunga', 'wc -c aur phir od -c chalaunga'], 2,
          'wc -c se length milti hai. Public test key par od -c se dekho ki aakhri byte newline hai ya koi aur character. Asli key par sirf wc -c chalao. wc -c key ka content nahi dikhata.'),
        question('Signing key ki file theek kar di. Purani request ke log mein 401 hai. Ab kya karoge?',
          ['Key ka purana version wapas lagaunga', 'Nayi signed request bhejunga', 'Worker ka timeout badhaunga'], 1,
          'Purana 401 pehli request ka jawab hai. Nayi request batati hai ki receiver ab signature maan raha hai ya nahi.'),
      ],
      interview: [
        question('Worker ko ledger se 401 mila. Pehle kis baat ki jaanch karoge?',
          ['Worker ne kaunsa token bheja', 'NetworkPolicy mein allow rule hai ya nahi', 'Service DNS ka timeout kitna hai'], 0,
          'HTTP 401 ledger ka jawab hai. Connection ban chuka tha. Ab ledger aur worker ke token milao.'),
        question('Asli token ki file ka size chahiye. Token ko terminal par dikhaye bina kaunsa command chalaoge?',
          ['od -c /auth/token', 'wc -c /auth/token', 'base64 /auth/token'], 1,
          'wc -c sirf byte count dikhata hai. od -c token ki bytes dikhata hai. Base64 ka output bhi decode kiya ja sakta hai.'),
        question('Secret update ho gaya. Kaise check karoge ki notify naya token use kar raha hai?',
          ['API mein badle Secret ki value dekho', 'notify ka rollout status dekho', 'File ka size lo aur nayi receipt bhejo'], 2,
          'Secret ki file ko Pod tak pahunchne mein waqt lag sakta hai. File ka size aur ledger ka naya jawab dono dekho.'),
      ],
      cards: [['HTTP 401 par pehle kya check karoge?', 'Dekho ki notify ne ledger ko kaunsa credential bheja.'], ['Base64 newline hatata hai?', 'Nahi. Base64 newline ko bhi encode karta hai.'], ['Token dikhaye bina bytes kaise ginoge?', '<code>wc -c /auth/token</code> sirf size dikhata hai.']],
      practice: 'notify se nayi receipt bhejo. Ledger ka HTTP status dekho.',
    }),
    level({
      id: 'inc-job-sidecar', icon: '🧾', title: 'Report bani, Job abhi zinda', badge: 'Batch Jaasoos', dir: '23-job-sidecar', mission: jobSidecar,
      objectives: ['Job aur dono containers ka status alag padho.', 'Nayi report aur Job ki Complete condition check karo.'],
      success: ['Main bata sakta hoon ki kaunsa container abhi chal raha hai.', 'Main finance ko nayi Job ka nateeja dikha sakta hoon.'],
      story: 'ChaiPay ki finance team ko report mil gayi. Agla step abhi bhi ruka hai. Namespace <code>payments</code> mein rep-old ka status <code>Running    0/1</code> hai. Team ne report ke logs padhne ke liye shipper joda tha.',
      tools: '<code>kubectl get jobs</code> mein COMPLETIONS batata hai ki kitne runs poore hue. <code>kubectl logs job/rep-old -c settle</code> se report banane wale container ka log padho. <code>kubectl describe pod</code> mein har container ka status dekho.',
      first: [
        question('Sabse pehle kya jaanchoge?', ['CronJob par Replace lagaunga', 'Atki Job hata kar fir chalaunga', 'Dono containers ka status dekhunga'], 2,
          ['Replace agle scheduled run par active Job hata sakta hai. Pehle dekho ki aaj ka run kahan atka hai.', 'Nayi Job bhi usi template se banegi.', 'Dono containers ka status batata hai ki report ke baad kaunsa process chal raha hai.']),
        question('Report likh gayi. Team safai ke liye TTL ghatana chahti hai. Pehle kya dekhoge?',
          ['Report Job finish hui ya nahi', 'Kitni purani Jobs rakhi hain', 'Agla run kitni der se shuru ho sakta hai'], 0,
          ['TTL purani Job hatane ka timer hai. Timer Job finish hone par shuru hota hai.', 'History limit finished Jobs ki ginti par lagti hai. Active Job par asar nahi padega.', 'startingDeadlineSeconds chhoote hue schedule ke liye hai. Aaj ki Job pehle hi shuru ho gayi hai.']),
      ],
      transfer: [
        question('Backup likh gaya. Metrics helper ab bhi chal raha hai. Agla step sirf successful Job par chalega. Kaunsa check karoge?',
          ['Backup worker ka exit code', 'Job ki Complete condition', 'Backup verify command ka exit code'], 1,
          'Backup aur uska verify command kaamyaab ho sakte hain. Regular helper chalta raha toh controller Job ko Complete nahi karega.'),
        question('Thumbnail worker ko logs bhejne wala helper saath chahiye. Worker khatam hote hi helper bhi rukna chahiye. Kaunsa setup chunoge?',
          ['Regular helper par restartPolicy: Always', 'Normal init mein lagataar chalta helper', 'initContainers mein restartPolicy: Always'], 2,
          'initContainers mein restartPolicy: Always wala helper native sidecar hai. Normal init chalta rahe toh worker shuru nahi hota. Regular helper chalta rahe toh Job poori nahi hoti.'),
      ],
      interview: [
        question('CronJob par Forbid laga hai. Pichhli Job abhi active hai. Agle scheduled waqt par controller kya karega?',
          ['Nayi Job saath chalayega', 'Naya run us waqt chhod dega', 'Purani Job hata kar nayi chalayega'], 1,
          'Forbid ek CronJob ke do scheduled runs ko saath chalne se rokta hai. Allow dono ko chalne deta hai. Replace purani Job hata sakta hai.'),
        question('CronJob mein shipper ki template theek kar di. Purani Job abhi chal rahi hai. Sahi template kaise test karoge?',
          ['CronJob se alag naam ki Job banao', 'Purani Job ka Pod dobara banao', 'Purani Job ka timeout badhao'], 0,
          'Nayi Job badli hui CronJob template leti hai. Purani Job apni template rakhti hai.'),
        question('Finance ko report aur successful run dono chahiye. Kya check karoge?',
          ['settle ka exit code aur log padho', 'Job mein active Pods ki ginti dekho', 'Report aur Job ki Complete condition'], 2,
          'Report se file banne ka pata chalta hai. Complete condition se pata chalta hai ki controller ne Job ko successful maana.'),
      ],
      cards: [['Regular helper mein tail -f chalta rahe toh Job ka kya hoga?', 'Worker exit kar sakta hai. Helper chalne tak Job active rahegi.'], ['Native sidecar kaise likhoge?', '<code>initContainers</code> ke helper par <code>restartPolicy: Always</code> lagao.'], ['Job ki safai ka TTL timer kab chalta hai?', 'Job Complete ya Failed hone ke baad.']],
      practice: 'Nayi report Job chalao. Report aur Job ki Complete condition dekho.',
    }),
  ]);
})();
