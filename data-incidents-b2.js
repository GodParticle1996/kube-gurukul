(function () {
  const { mission, level, question, edit, pod, deployment, service, target, rule, remote, record, seen,
    after, changed, main, podSpec, qty, format, patchRule, http, tailOf, bad, notFound, busyboxDf, describePod, describeDeploy } = KG.incidentKit;
  const shmSource = `apiVersion: apps/v1
kind: Deployment
metadata:
  name: ledger
  namespace: payments
spec:
  replicas: 1
  strategy:
    type: Recreate
  selector:
    matchLabels:
      app: ledger
      release: ledger
  template:
    metadata:
      labels:
        app: ledger
        release: ledger
    spec:
      containers:
      - name: ledger
        image: python:3.12-alpine
        command:
        - sh
        - -c
        - python /app/report.py; exec sleep infinity
        resources:
          limits:
            memory: 96Mi
        volumeMounts:
        - name: app
          mountPath: /app
          readOnly: true
        - name: shm
          mountPath: /dev/shm
        - name: data
          mountPath: /data
      volumes:
      - name: app
        configMap:
          name: report
      - name: shm
        emptyDir:
          medium: Memory
          sizeLimit: 8Mi
      - name: data
        persistentVolumeClaim:
          claimName: ledger-data
`;
  const dnsSource = `apiVersion: apps/v1
kind: Deployment
metadata:
  name: notify
  namespace: payments
spec:
  replicas: 1
  strategy:
    type: Recreate
  selector:
    matchLabels:
      app: notify
      release: notify
  template:
    metadata:
      labels:
        app: notify
        release: notify
    spec:
      containers:
      - name: notify
        image: python:3.12-alpine
        command:
        - sh
        - -c
        - while true; do python /app/lookup.py; sleep 5; done
        env:
        - name: POD_NAMESPACE
          valueFrom:
            fieldRef:
              fieldPath: metadata.namespace
        volumeMounts:
        - name: app
          mountPath: /app
          readOnly: true
      hostNetwork: true
      dnsPolicy: ClusterFirst
      nodeSelector:
        kubernetes.io/hostname: gurukul-worker
      volumes:
      - name: app
        configMap:
          name: lookup
`;
  const localSource = `apiVersion: v1
kind: Service
metadata:
  name: ledger
  namespace: payments
spec:
  selector:
    app: ledger
  ports:
  - port: 80
    targetPort: 8080
  internalTrafficPolicy: Local
`;
  const probeSource = `apiVersion: apps/v1
kind: Deployment
metadata:
  name: pay-api-canary
  namespace: payments
spec:
  replicas: 1
  strategy:
    type: Recreate
  selector:
    matchLabels:
      app: pay-api
      release: pay-api-canary
  template:
    metadata:
      labels:
        app: pay-api
        release: pay-api-canary
    spec:
      containers:
      - name: pay-api
        image: python:3.12-alpine
        env:
        - name: CANARY
          value: '1'
        command:
        - python
        - /app/checkout.py
        volumeMounts:
        - name: app
          mountPath: /app
          readOnly: true
        readinessProbe:
          httpGet:
            path: /healthz
            port: 8080
          periodSeconds: 5
          failureThreshold: 1
      volumes:
      - name: app
        configMap:
          name: checkout
`;
  const { objectRead, sliceReads, podReads, resourceChanges } = KG.incidentKit;
  const dep = '(?:deploy|deployments?)';
  const svc = '(?:svc|services?)';
  const worker = 'gurukul-worker', worker2 = 'gurukul-worker2';
  const table = rows => KG.oncall.tbl(rows);
  const ledgerPod = pod('ledger-7dfb5866cd-bklhf','ledger','10.244.2.17',worker2);
  const client = pod('client','client','10.244.1.4',worker);
  ledgerPod.respawn={...ledgerPod};
  const ledgerTarget = target('ledger',ledgerPod.name);
  const simpleClient={containers:[{name:'client',image:'curlimages/curl:8.11.1',command:['sleep','infinity']}]};
  const reportCmd = 'kubectl exec deploy/ledger -- python /app/report.py';
  const noSpace = 'report failed: [Errno 28] No space left on device';
  const written = 'report ok: 12582912 bytes';
  const mib = 1048576;
  function shm(c) {
    const ctr = main(c);
    const mount = ctr.volumeMounts?.find(v=>v.mountPath==='/dev/shm');
    const v = podSpec(c.manifest).volumes?.find(v=>v.name===mount?.name);
    const ram = qty(ctr.resources?.limits?.memory ?? Infinity);
    if (!mount) return {fs:'shm',cap:64*mib,ram};
    if (v?.emptyDir?.medium === 'Memory') return {fs:'tmpfs',cap:Math.min(qty(v.emptyDir.sizeLimit ?? Infinity),ram),ram};
    return {fs:'/dev/sdX',cap:856.4*1024*mib,ram};
  }
  function reportWorks(c) {
    const {cap,ram}=shm(c);
    return cap>=12*mib && ram>12*mib && (c.manifest.spec.replicas??1)>0 &&
      main(c).volumeMounts?.some(m=>m.mountPath==='/app' && podSpec(c.manifest).volumes?.some(v=>v.name===m.name && v.configMap?.name==='report'));
  }
  const reportOK=c=>reportWorks(c) && main(c).volumeMounts?.some(m=>m.mountPath==='/data' &&
    podSpec(c.manifest).volumes?.some(v=>v.name===m.name && v.persistentVolumeClaim?.claimName==='ledger-data'));
  const resizeError='Error from server (Forbidden): persistentvolumeclaims "ledger-data" is forbidden: only dynamically provisioned pvc can be resized and the storageclass that provisions the pvc must support resize';
  const pvcDoc={apiVersion:'v1',kind:'PersistentVolumeClaim',metadata:{name:'ledger-data',namespace:'payments'},spec:{accessModes:['ReadWriteOnce'],storageClassName:'standard',resources:{requests:{storage:'1Gi'}}},status:{phase:'Bound',capacity:{storage:'1Gi'}}};
  // python:3.12-alpine mein jo folders hote hain (df ke path arguments ke liye)
  const ALPINE_PATHS=new Set(['/bin','/etc','/home','/lib','/media','/mnt','/opt','/root','/run','/sbin','/srv','/tmp','/usr','/usr/local','/usr/local/bin','/var','/proc','/sys']);
  // Ledger Pod ke mounts, kind v1.37 ke python:3.12-alpine Pod jaise (host disk ka naam generic /dev/sdX).
  const GiB=1073741824, disk={fs:'/dev/sdX',size:1006.9*GiB,used:100.8*GiB,avail:854.9*GiB};
  function mountsOf(c) {
    const {fs,cap,ram}=shm(c), vm=main(c).volumeMounts||[], has=p=>vm.some(v=>v.mountPath===p);
    const memory=Number.isFinite(ram)?ram:7.6*GiB;
    const t=(size,mount,used=0)=>({fs:'tmpfs',size,used,avail:size-used,mount});
    return [{...disk,fs:'overlay',mount:'/'},t(64*mib,'/dev'),...(has('/app')?[{...disk,mount:'/app'}]:[]),...(has('/data')?[{...disk,mount:'/data'}]:[]),
      fs==='/dev/sdX'?{...disk,mount:'/dev/shm'}:{fs,size:cap,used:0,avail:cap,mount:'/dev/shm'},
      ...['/etc/hosts','/dev/termination-log','/etc/hostname','/etc/resolv.conf'].map(mount=>({...disk,mount})),
      t(memory,'/run/secrets/kubernetes.io/serviceaccount',12288),t(4096,'/proc/acpi'),
      ...['interrupts','kcore','keys','latency_stats','timer_list'].map(f=>t(64*mib,'/proc/'+f)),t(4096,'/proc/scsi'),t(4096,'/sys/firmware')];
  }
  // Naye Pod ke Normal events (kind v1.37 describe capture jaise). get events mein 'spec.containers{x}: ' prefix nahi hota.
  const lifeEvents=(ctr,node,name,age='44s',started='43s',pre=true,image='python:3.12-alpine')=>{const p=pre?'spec.containers{'+ctr+'}: ':'';return [
    ['Normal','Scheduled',age,'default-scheduler','Successfully assigned payments/'+name+' to '+node],
    ['Normal','Pulled',started,'kubelet',p+'Container image "'+image+'" already present on machine and can be accessed by the pod'],
    ['Normal','Created',started,'kubelet',p+'Container created'],['Normal','Started',started,'kubelet',p+'Container started']];};
  // describe deploy: RS ka naam Pod ke naam se (taaki dono mel khaayein).
  const deployDescribe=(doc,podName,extra={})=>{const rs=podName.replace(/-[^-]+$/,'');return describeDeploy(doc,{newRS:rs,
    events:[['Normal','ScalingReplicaSet','44s','deployment-controller','Scaled up replica set '+rs+' from 0 to 1']],...extra});};
  const describeDep=name=>'describe (?:deploy|deployments?|deployments?\\.apps)(?:[ /]'+name+')?';
  const shmFile='ledger.yaml';
  const reportMission = mission({
    file:shmFile,source:shmSource,resource:'deployment.apps',
    goal:'Ledger ki 12 MiB report /dev/shm mein likho. /data par ledger-data PVC rakho. Release file ledger.yaml hai.',
    cluster:{pods:[ledgerPod],deployments:[deployment('ledger')]},
    reads:[...podReads([ledgerPod],c=>podSpec(c.manifest)),
      objectRead(dep,'ledger',c=>c.manifest,(s,out)=>{if (/sizeLimit|8Mi|\/dev\/shm/.test(out)) record(s,'mount',out);}),
      rule(describeDep('ledger'),s=>record(s,'mount',deployDescribe(s.cluster.manifest,ledgerPod.name))),
      rule('describe (?:po|pods?)(?:[ /]'+ledgerPod.name+'| (?:-l|--selector)[ =]app=ledger)?',s=>record(s,'mount',describePod(
        {...ledgerPod,labels:s.cluster.manifest.spec.template.metadata.labels},podSpec(s.cluster.manifest),{events:lifeEvents('ledger',worker2,ledgerPod.name)}))),
      rule('logs '+ledgerTarget+'(?: --tail[ =]\\d+)?',s=>record(s,'log',tailOf(reportWorks(s.cluster)?written:noSpace,s.history.slice(-1)))),
      remote(ledgerTarget,'python3? /app/report\\.py',(s)=>reportWorks(s.cluster)?record(s,'report',written):bad(record(s,'log',noSpace)+'\ncommand terminated with exit code 1')),
      remote(ledgerTarget,'df((?: +\\S+)*)',(s,m)=>{
        const out=busyboxDf(mountsOf(s.cluster),KG.incidentKit.words(m[1] || ''),p=>ALPINE_PATHS.has(p) || p==='/app/report.py');
        if (/ \/dev\/shm$/m.test(out.err || out)) record(s,'df',out.err || out);
        return out;
      }),
      rule('get (?:pvc|persistentvolumeclaims?)(?:[ /]ledger-data)?(?: -o wide)?',()=> 'NAME          STATUS   VOLUME            CAPACITY   ACCESS MODES   STORAGECLASS   VOLUMEATTRIBUTESCLASS   AGE\nledger-data   Bound    pvc-0f21437d-…   1Gi        RWO            standard       <unset>                 6s'),
      objectRead('(?:pvc|persistentvolumeclaims?)','ledger-data',()=>pvcDoc),
      rule('get (?:sc|storageclass(?:es)?)(?: standard)?',()=> 'NAME                 PROVISIONER             RECLAIMPOLICY   VOLUMEBINDINGMODE      ALLOWVOLUMEEXPANSION\nstandard (default)   rancher.io/local-path   Delete          WaitForFirstConsumer   false'),
    ],
    writes:install=>[...resourceChanges(dep,'ledger',install),
      rule('patch (?:pvc|persistentvolumeclaims?)[ /]ledger-data .+',()=>bad(resizeError)),
      rule('set resources '+dep+'[ /]ledger --limits[ =]memory=([^ ]+)',(s,m)=>{
        const doc=KG.cloneCluster(s.cluster.manifest);podSpec(doc).containers[0].resources.limits.memory=m[1];return install(s,doc,'resource requirements updated');
      }),
      rule('rollout restart '+dep+'[ /]ledger',()=> 'deployment.apps/ledger restarted')],
    tasks:[seen('Report ka error padho.','log'),seen('/dev/shm ki jagah dekho.','df'),seen('Pod ki volume settings padho.','mount'),
      after('Badlaav ke baad ledger ki report dobara likho.','report',reportOK)],
    solution:['kubectl logs deploy/ledger','kubectl exec deploy/ledger -- df -h /data /dev/shm','kubectl get deploy ledger -o yaml',
      edit(shmFile,'sizeLimit: 8Mi','sizeLimit: 32Mi'),'kubectl apply -f ledger.yaml',reportCmd],
    why:['Ledger ki report ne space ka error diya.','df har mount ki jagah alag dikhata hai.','Deployment mein /dev/shm ka volume aur limit milte hain.','32Mi mein 12 MiB ki report aa sakti hai.','Deployment nayi settings se Pod banata hai.','Script poori report likhkar bytes batati hai.'],
    hints:['Ledger ke log padho. df mein /data aur /dev/shm milao.','Report ki file /dev/shm par hai. Us mount ki limit report se chhoti hai.'],
    cause:'Ledger /dev/shm par 12 MiB likhta tha. Memory volume ki limit 8Mi thi.',
    successText:'Ledger ne poori report likh di.<br>Agli baar dhyaan rakho: file ke apne mount ki jagah check karo.',
  });
  const agent = pod('notify-7bd88cf45c-dbhkx','notify','172.18.0.3',worker);
  const agentTarget=target('notify',agent.name);
  const ledgerDNS='10.96.204.16', kubeDNS='10.96.0.10';
  const fqdn='ledger.payments.svc.cluster.local';
  const searches=['payments.svc.cluster.local','svc.cluster.local','cluster.local'];
  const lookupCmd='kubectl exec deploy/notify -- nslookup '+fqdn+'.';
  function resolver(c,control=false) {
    const ps=podSpec(c.manifest), cfg=ps.dnsConfig || {};
    const policy=control?'ClusterFirst':ps.dnsPolicy || 'ClusterFirst';
    const clusterDNS=policy==='ClusterFirstWithHostNet' || (policy==='ClusterFirst' && (control || !ps.hostNetwork));
    if (clusterDNS) return {ns:kubeDNS,search:searches,ndots:'5'};
    if (policy==='None') return {ns:cfg.nameservers?.[0],search:cfg.searches || [],ndots:cfg.options?.find(o=>o.name==='ndots')?.value ?? '1'};
    return {ns:'172.18.0.1',search:[],ndots:'0'};
  }
  const dnsWorks = c => (c.manifest.spec.replicas??1)>0 && podSpec(c.manifest).hostNetwork === true &&
    !(podSpec(c.manifest).hostAliases || []).length && resolver(c).ns === kubeDNS;
  const lookupLog = c => resolver(c).ns===kubeDNS?'ledger lookup ok: '+ledgerDNS:'ledger lookup failed: [Errno -2] Name does not resolve';
  function dnsReads(name,control) {
    return [remote(name,'cat /etc/resolv\\.conf',s=>{
      const r=resolver(s.cluster,control);
      return record(s,control?'clientConf':'agentConf',(r.search.length?'search '+r.search.join(' ')+'\n':'')+'nameserver '+r.ns+'\noptions ndots:'+r.ndots);
    }),remote(name,'nslookup (ledger(?:\\.payments(?:\\.svc(?:\\.cluster\\.local)?)?)?\\.?)',(s,m)=>{
      const r=resolver(s.cluster,control);
      const q=m[1].replace(/\.$/,'');
      const ok=r.ns===kubeDNS && (q===fqdn || r.search.some(domain=>q+'.'+domain===fqdn));
      const header='Server:\t\t'+r.ns+'\nAddress:\t'+r.ns+':53\n\n';
      const out=header+(ok?'Name:\t'+fqdn+'\nAddress: '+ledgerDNS:"** server can't find "+q+': NXDOMAIN');
      if(q===fqdn) record(s,control?'clientDNS':'agentDNS',out);
      return ok?out:bad(out+'\ncommand terminated with exit code 1');
    })];
  }
  const dnsMission=mission({
    file:'notify.yaml',source:dnsSource,resource:'deployment.apps',
    goal:'notify ko node ka network chahiye. hostNetwork true rakho. Agent ko DNS se ledger ka poora naam milna chahiye. IP ko hostAliases mein mat likho. Release file notify.yaml hai.',
    cluster:{pods:[agent,client,ledgerPod],deployments:[deployment('notify'),deployment('ledger')],services:[service('ledger',80,ledgerDNS)]},
    reads:[...podReads([agent,client,ledgerPod],(c,p)=>p.name===agent.name?podSpec(c.manifest):p.name==='client'?simpleClient:{containers:[{name:'ledger',image:'nginx:1.27-alpine'}]}),...dnsReads(agentTarget,false),...dnsReads('(?:pod/)?client',true),
      objectRead(dep,'notify',c=>c.manifest),
      rule(describeDep('notify'),s=>deployDescribe(s.cluster.manifest,agent.name)),
      rule('logs '+agentTarget+'(?: --tail[ =]\\d+)?',s=>record(s,'log',lookupLog(s.cluster))),
      remote(agentTarget,'python3? /app/lookup\\.py',s=>resolver(s.cluster).ns===kubeDNS ? record(s,'agentDNS',lookupLog(s.cluster)):bad(lookupLog(s.cluster)+'\ncommand terminated with exit code 1')),
      rule('describe (?:po|pods?)(?:[ /]'+agent.name+'| (?:-l|--selector)[ =]app=notify)',s=>{
        const ps=podSpec(s.cluster.manifest);
        return describePod({...agent,ip:ps.hostNetwork?agent.ip:'10.244.1.31',labels:s.cluster.manifest.spec.template.metadata.labels},ps,{events:lifeEvents('notify',worker,agent.name)});
      }),
      rule('describe (?:po|pods?)[ /]client',()=>describePod(client,{...simpleClient,nodeSelector:{'kubernetes.io/hostname':worker}},
        {owner:null,events:lifeEvents('client',worker,'client','44s','43s',true,'curlimages/curl:8.11.1')}))],
    writes:install=>[...resourceChanges(dep,'notify',install),rule('rollout restart '+dep+'[ /]notify',()=> 'deployment.apps/notify restarted'),
      rule('(?:(?:-n|--namespace)[ =]kube-system rollout restart '+dep+'[ /]coredns|rollout restart '+dep+'[ /]coredns (?:-n|--namespace)[ =]kube-system)',()=> 'deployment.apps/coredns restarted'),
      rule('rollout restart '+dep+'[ /]coredns',()=>notFound('deployments.apps','coredns'))],
    tasks:[seen('notify ka DNS error padho.','log'),seen('Client Pod ka resolver dekho.','clientConf'),seen('Agent ka resolver dekho.','agentConf'),
      seen('Client se ledger ka poora naam dhoondo.','clientDNS'),after('Node network par notify se ledger ka poora naam dhoondo.','agentDNS',dnsWorks)],
    solution:['kubectl logs deploy/notify','kubectl exec client -- cat /etc/resolv.conf','kubectl exec deploy/notify -- cat /etc/resolv.conf',
      'kubectl exec client -- nslookup '+fqdn+'.',lookupCmd,'kubectl get deployment notify -o yaml',edit('notify.yaml','dnsPolicy: ClusterFirst','dnsPolicy: ClusterFirstWithHostNet'),'kubectl apply -f notify.yaml',lookupCmd],
    why:['notify lookup ka nateeja log mein likhta hai.','Client ka nameserver dekho.','Agent ka nameserver client se milao.','Client se ledger ka Service IP milta hai.',
      'Poore naam ke aakhir mein dot search list ko hata deta hai.','Deployment mein network aur DNS policy saath dekho.','Host network wale agent ko cluster DNS chahiye.',
      'Naya notify Pod badli policy lega.','Agent khud cluster DNS se Service IP poochta hai.'],
    hints:['Client aur notify mein /etc/resolv.conf padho.','Host network par ClusterFirst node ka resolver leta hai.'],
    cause:'notify node ka network use kar raha tha. Node ka resolver ledger ka cluster naam nahi jaanta tha.',
    successText:'notify ne node network se ledger ka Service IP dhoond liya.<br>Agli baar dhyaan rakho: resolver usi Pod mein dekho jahan lookup fail hai.',
  });
  const callerA=pod('pay-api-a','caller','10.244.2.18',worker2),callerB=pod('pay-api-b','caller','10.244.1.4',worker);
  const localIP='10.96.104.142';
  const replicas=c=>c.replicas??1;
  const policy=c=>c.manifest.spec.internalTrafficPolicy || 'Cluster';
  const selectsLedger=c=>Object.entries(c.manifest.spec.selector || {}).length>0 &&
    Object.entries(c.manifest.spec.selector).every(([k,v])=>({app:'ledger',release:'ledger'})[k]===v);
  const ledgerPort=c=>c.manifest.spec.ports?.find(p=>p.port===80)?.targetPort ?? c.manifest.spec.ports?.[0]?.port;
  const localHealthy=c=>policy(c)==='Cluster' && replicas(c)===1 && selectsLedger(c) &&
    c.manifest.spec.ports?.some(p=>p.port===80 && (p.targetPort??80)===8080);
  const callers=[callerA,callerB];
  const fromCaller=name=>'kubectl exec '+name+' -- curl -sS --max-time 5 http://ledger/';
  const localHTTP=http({host:'ledger',svcIP:localIP,port:80,backends:[ledgerPod],clients:callers,endpointPort:ledgerPort,kind:'python',
    clientPresent:(c,p)=>c.pods.some(row=>row.name===p.name),
    isReady:c=>replicas(c)>0 && selectsLedger(c),svcExtra:{'Internal Traffic Policy':policy},onDescribe:s=>record(s,'policy',''),
    serve:(c,path,port,client,via)=>{
      if(via==='svc' && (!selectsLedger(c) || !replicas(c) || !c.manifest.spec.ports.some(p=>p.port===80) || (policy(c)==='Local' && client.node!==worker2))) return {timeout:true};
      return port===8080 && replicas(c)>0?{code:200,body:'ledger ok',raw:true,server:'BaseHTTP/0.6',headers:'\n'}:{code:0};
    },
    onSeen:(s,r,t,shown,client)=>{if(t.via==='svc' && r.code===200) record(s,client.name,shown);},
    onRequest:(s,r,t,client)=>{if(t.via==='svc' && t.port===80 && (r.timeout || r.code)) record(s,'call-'+client.name,'request');},
  });
  const endpointDocs=sliceReads('ledger',ledgerPort,c=>replicas(c)>0 && selectsLedger(c)?[ledgerPod]:[],()=>true);
  const ledgerDeploy = c => {
    const template=KG.yaml.parse(shmSource);
    template.spec.replicas=replicas(c);
    template.spec.template.spec={nodeSelector:{'kubernetes.io/hostname':worker2},volumes:[{name:'data',persistentVolumeClaim:{claimName:'ledger-data'}},{name:'app',configMap:{name:'server'}}],
      containers:[{name:'ledger',image:'python:3.12-alpine',command:['python','/app/ledger.py'],volumeMounts:[{name:'app',mountPath:'/app'},{name:'data',mountPath:'/data'}],readinessProbe:{httpGet:{path:'/',port:8080},periodSeconds:2}}]};
    return template;
  };
  const localMission=mission({
    file:'ledger-svc.yaml',source:localSource,resource:'service',
    goal:'pay-api-a aur pay-api-b dono ko ledger ka jawab chahiye. Ledger file par lock rakhta hai. Ek hi replica rakho. Service ki file ledger-svc.yaml hai.',
    cluster:{pods:[...callers,ledgerPod],deployments:[deployment('ledger')],services:[service('ledger',80,localIP)],replicas:1},
    files:Object.fromEntries(callers.map(p=>[p.name+'.yaml',{desc:'Caller Pod '+p.name,
      content:format({apiVersion:'v1',kind:'Pod',metadata:{name:p.name,namespace:'payments'},spec:{...simpleClient,nodeSelector:{'kubernetes.io/hostname':p.node}}}),
      apply:s=>{if(s.cluster.pods.some(row=>row.name===p.name))return 'pod/'+p.name+' configured';s.cluster.pods.push({...p});return 'pod/'+p.name+' created';}}])),
    reads:[...podReads([...callers,ledgerPod],(c,p)=>p.labels.app==='ledger'?podSpec(ledgerDeploy(c)):simpleClient),...localHTTP,...endpointDocs,objectRead(svc,'ledger',c=>({...c.manifest,spec:{clusterIP:localIP,...c.manifest.spec}}),(s,out)=>{if(out.includes(policy(s.cluster)))record(s,'policy',out);}),
      objectRead(dep,'ledger',ledgerDeploy),
      rule(describeDep('ledger'),s=>{const n=replicas(s.cluster),a=n?1:0;return deployDescribe(ledgerDeploy(s.cluster),ledgerPod.name,
        {status:{updated:n,total:n,available:a,unavailable:n-a},conditions:[['Available','True','MinimumReplicasAvailable'],['Progressing','True',n>1?'ReplicaSetUpdated':'NewReplicaSetAvailable']]});}),
      rule('logs '+ledgerTarget+'(?: --tail[ =]\\d+)?',(s,m)=>tailOf((s.cluster.accessLog || []).join('\n'),m))],
    writes:install=>[...resourceChanges(svc,'ledger',install),rule('scale '+dep+'[ /]ledger --replicas[ =](\\d+)',(s,m)=>{
      const c=s.cluster;c.replicas=Number(m[1]);const n=Math.min(c.replicas,1);
      c.deployments[0].ready=n+'/'+c.replicas;c.deployments[0].available=n;c.deployments[0].upToDate=c.replicas;
      c.pods=[...callers,...Array.from({length:Math.min(c.replicas,20)},(_,i)=>i?{...ledgerPod,name:'ledger-7dfb5866cd-'+KG.incidentKit.podSuffix(String(i)),ready:'0/1'}:ledgerPod)];
      changed(s);return 'deployment.apps/ledger scaled';
    }), rule('(?:(?:-n|--namespace)[ =]kube-system rollout restart (?:ds|daemonset)[ /]kube-proxy|rollout restart (?:ds|daemonset)[ /]kube-proxy (?:-n|--namespace)[ =]kube-system)',()=> 'daemonset.apps/kube-proxy restarted'),
      rule('rollout restart (?:ds|daemonset)[ /]kube-proxy',()=>notFound('daemonsets.apps','kube-proxy'))],
    tasks:[seen('Caller A se ledger ka jawab dekho.','pay-api-a'),seen('Caller B ki pehli request ka nateeja dekho.','call-pay-api-b'),
      seen('Service ki traffic policy padho.','policy'),seen('EndpointSlice mein ledger ka worker dekho.','placement'),
      after('Fix ke baad caller A se ledger kholo.','pay-api-a',localHealthy),after('Fix ke baad caller B se ledger kholo.','pay-api-b',localHealthy)],
    solution:['kubectl get pods -o wide',fromCaller('pay-api-a'),fromCaller('pay-api-b'),'kubectl describe svc ledger','kubectl get endpointslices -o yaml',
      edit('ledger-svc.yaml','internalTrafficPolicy: Local','internalTrafficPolicy: Cluster'),'kubectl apply -f ledger-svc.yaml',fromCaller('pay-api-a'),fromCaller('pay-api-b')],
    why:['NODE column mein dono callers ki jagah dekho.','Ledger wale worker se request chalti hai.','Doosre worker par connection timeout hota hai.',
      'Service ki policy cluster ke andar ka raasta chunti hai.','nodeName batata hai ki ready backend kis worker par hai.','Cluster policy doosre worker ke endpoint tak bhej sakti hai.',
      'Apply Service ka raasta badalta hai.','Pehle worker ka raasta dobara check karo.','Doosre worker se bhi ledger ka jawab chahiye.'],
    hints:['Pods ka NODE column aur EndpointSlice ka nodeName milao.','Local policy caller ke apne worker par ready endpoint dhoondti hai.'],
    cause:'Caller B ke worker par ledger ka koi endpoint nahi tha. Local policy doosre worker par request nahi bhejti thi.',
    successText:'Ek ledger replica ab dono callers ko jawab deta hai.<br>Agli baar dhyaan rakho: har caller ke worker se Service test karo.',
  });
  const stable=pod('pay-api-66c9c9f747-bcdhf','pay-api','10.244.2.17',worker2);
  const canary=pod('pay-api-canary-6bcdf74bf9-flkhx','pay-api','10.244.1.27',worker);
  stable.labels.release='pay-api';canary.labels.release='pay-api-canary';
  const canaryTarget=target('pay-api-canary',canary.name);
  const redirect='http://login.chaipay.example/sign-in?next=/healthz';
  const hasCanary=c=>(c.manifest.spec.replicas??1)>0;
  function probePass(c,warm) {
    const p=main(c).readinessProbe;
    if(!p)return true;
    if(p.httpGet) {
      const h=p.httpGet;
      if(h.port!==8080 || (h.scheme && h.scheme!=='HTTP'))return false;
      return h.path==='/healthz' || (warm && ['/checkout','/internal/ready'].includes(h.path));
    }
    if(p.tcpSocket)return p.tcpSocket.port===8080;
    const args=p.exec?.command || [];
    function commandPass(argv) {
      const name=(argv[0] || '').split('/').pop();
      if (name==='sh' && /^-[a-z]*c[a-z]*$/.test(argv[1] || '')) {
        // Evaluate only the fixture's commands. Never pass learner input to a real shell.
        return (argv[2] || '').split('||').some(branch=>branch.split('&&').every(part=>{
          const args=KG.incidentKit.words(part.trim().replace(/\s+(?:[12]?>\s*\/dev\/null|2>&1).*$/,''));
          if(args[0]==='!')return !commandPass(args.slice(1));
          return commandPass(args);
        }));
      }
      if(name==='true' || name===':')return true;
      if(name==='exit')return argv[1]==='0';
      if(name==='test' || name==='[')return ['-e','-f','-r'].includes(argv[1]) && argv[2]==='/tmp/warm' && warm;
      if(name==='cat' || name==='stat' || name==='ls')return argv.at(-1)==='/tmp/warm' && warm;
      const code=argv.slice(1).join(' ');
      if(name==='wget' || (/^python3?$/.test(name) && /urlopen|getresponse/.test(code))) {
        const url=code.match(/(?:https?:\/\/)?(?:localhost|127\.0\.0\.1):8080(\/[\w/-]*)/);
        const path=url?.[1] || (code.includes('HTTPConnection') && code.includes('8080') ? code.match(/['"](\/(?:checkout|internal\/ready))['"]/)?.[1] : '');
        if(!['/checkout','/internal/ready'].includes(path))return false;
        if(name==='wget')return warm;
        if(code.includes('urlopen') && !/except[\s\S]*pass/.test(code))return warm;
        if(/sys\.exit|assert/.test(code) && /status|200/.test(code))return warm;
        return true; // Reading an HTTP status alone does not make Python exit nonzero.
      }
      if(/^python3?$/.test(name) && /\/tmp\/warm/.test(code) && /exists|is_file/.test(code) && /assert|exit/.test(code))return warm;
      return false;
    }
    return commandPass(args);
  }
  const probeOK=c=>hasCanary(c) && (c.manifest.spec.replicas??1)===1 && !probePass(c,false) && probePass(c,true);
  function syncCanary(c) {
    const n=c.manifest.spec.replicas??1;
    const ready=probePass(c,c.warm);
    c.pods=[stable,client,...(n>0?[{...canary,ready:ready?'1/1':'0/1'}]:[])];
    const d=c.deployments.find(d=>d.name==='pay-api-canary');
    d.available=ready?n:0;d.ready=d.available+'/'+n;d.upToDate=n;
    c.lastEv=probeEvent(c);
  }
  const serviceCheckout='kubectl exec client -- curl -s -o /dev/null -w "%{http_code}" http://pay-api/checkout';
  const direct=path=>'kubectl exec client -- curl -si http://'+canary.ip+':8080'+path;
  const eventWarning='Readiness probe warning: Probe terminated redirects, Response body:';
  const coldError='Readiness probe failed: HTTP probe failed with statuscode: 503';
  const probeHTTP=http({host:'pay-api',svcIP:'10.96.0.43',kind:'python',backends:[stable,canary],clients:[client],endpointPort:()=>8080,
    onRequest:(s,r,t,client)=>{
      if(r.servedBy && r.code){
        const logs=s.cluster.backendLogs || (s.cluster.backendLogs={});
        const lines=logs[r.servedBy] || (logs[r.servedBy]=[]);
        lines.push(client.ip+' - - [03/Dec/2026 18:09:12] "GET '+t.path+' HTTP/1.1" '+r.code+' -');
      }
    },
    isReady:(c,b)=>b===stable || (hasCanary(c) && probePass(c,c.warm)),
    serve:(c,path,port,client,via)=>{
      if(port!==8080 || (via===canary && !hasCanary(c)))return {code:0};
      const isCanary=via===canary || (via==='svc' && hasCanary(c) && probePass(c,c.warm) && c.requests++%2===1);
      const base={raw:true,server:'BaseHTTP/0.6',servedBy:isCanary?'pay-api-canary':'pay-api'};
      if(path==='/healthz' && isCanary)return {...base,code:302,body:'',bytes:0,headers:'Location: '+redirect+'\n'};
      const code=!['/healthz','/checkout','/internal/ready'].includes(path)?404:isCanary&&!c.warm?503:200;
      const body=code===503?'warming up':code===200?'checkout ok':'not found';
      return {...base,code,body,headers:'Content-Type: text/plain\nContent-Length: '+(body.length+1)+'\n'};
    },
    onSeen:(s,r,t,shown)=>{
      if(t.via===canary && t.path==='/healthz' && r.code===302 && shown.includes('Location:'))record(s,'redirect',shown);
      if(t.via===canary && t.path==='/internal/ready' && r.code===503)record(s,'cold',shown);
      if(t.via==='svc' && t.path==='/checkout'){
        if(probeOK(s.cluster) && r.code===200)s.cluster.successes++;
        else s.cluster.successes=0;
        record(s,'checkout',shown);
      }
    }});
  const refused='Readiness probe failed: Get "http://'+canary.ip+':8080/healthz": dial tcp '+canary.ip+':8080: connect: connection refused';
  // Naya canary Pod (apply / rollout restart): purane Pod ke events 'get events' mein kuch der dikhte rehte hain.
  function newCanaryPod(c) {
    const old=[...(c.gen?[]:[['2m','Warning','Unhealthy','pod/'+canary.name,refused]]),...(c.lastEv?[['2m','Warning',c.lastEv[0],'pod/'+canary.name,c.lastEv[1]]]:[]),
      ['25s','Normal','Killing','pod/'+canary.name,'Stopping container pay-api']];
    c.oldEvents=[...(c.oldEvents||[]).filter(o=>!old.some(n=>n[4]===o[4])),...old];
    c.gen=(c.gen||0)+1;
  }
  // Canary Pod ke events: describe mein 'spec.containers{pay-api}: ' prefix aur "3s (x8 over 38s)" jaisi Age.
  function canaryEvents(c,forDescribe) {
    const young=c.gen>0, pre=forDescribe?'spec.containers{pay-api}: ':'', e=probeEvent(c);
    const rows=lifeEvents('pay-api',worker,canary.name,young?'20s':'44s',young?'19s':'43s',forDescribe);
    if (!young) rows.push(['Warning','Unhealthy','42s','kubelet',pre+refused]);
    if (e) rows.push(['Warning',e[0],forDescribe?'3s (x'+(young?4:8)+' over '+(young?'17s':'38s')+')':'3s','kubelet',pre+e[1]]);
    return rows;
  }
  function probeEvent(c) {
    const probe=main(c).readinessProbe;
    if(!hasCanary(c))return '';
    if(probe?.httpGet?.path==='/healthz')return ['ProbeWarning',eventWarning];
    if(!probePass(c,c.warm))return ['Unhealthy',probe?.httpGet && ['/internal/ready','/checkout'].includes(probe.httpGet.path)?coldError:'Readiness probe failed'];
    return '';
  }
  const probeMission=mission({
    file:'pay-api-canary.yaml',source:probeSource,resource:'deployment.apps',
    goal:'Ek canary replica rakho. Cold canary abhi checkout nahi le sakti. Probe ko warm hone par pass hona chahiye. Service se lagataar teen checkout check karo. File pay-api-canary.yaml hai.',
    cluster:{pods:[stable,canary,client],deployments:[deployment('pay-api'),deployment('pay-api-canary')],services:[service('pay-api',80)],warm:false,requests:0,successes:0,gen:0,lastEv:['ProbeWarning','Readiness probe warning: Probe terminated redirects, Response body:']},
    onInstall:s=>{newCanaryPod(s.cluster);s.cluster.warm=false;s.cluster.successes=0;syncCanary(s.cluster);},
    reads:[...podReads([stable,canary,client],(c,p)=>p.name===canary.name?podSpec(c.manifest):p.name==='client'?simpleClient:podSpec(KG.yaml.parse(probeSource.replace("value: '1'","value: '0'")))),...probeHTTP,...sliceReads('pay-api',()=>8080,c=>hasCanary(c)?[stable,canary]:[stable],(c,p)=>p===stable || probePass(c,c.warm)),
      objectRead(dep,'pay-api-canary',c=>c.manifest),
      rule(describeDep('pay-api-canary'),s=>{const c=s.cluster,n=c.manifest.spec.replicas??1,a=hasCanary(c)&&probePass(c,c.warm)?n:0;
        return deployDescribe(c.manifest,canary.name,{revision:1+(c.gen||0),status:{updated:n,total:n,available:a,unavailable:n-a},
          conditions:[['Available',a>=n?'True':'False',a>=n?'MinimumReplicasAvailable':'MinimumReplicasUnavailable'],['Progressing','True',a>=n?'NewReplicaSetAvailable':'ReplicaSetUpdated']]});}),
      rule('get (?:events?|ev)((?: +\\S+)*)',(s,m)=>{
        const c=s.cluster, rs=canary.name.replace(/-[^-]+$/,'');
        // asli get events: object ke naam ke hisaab se (client, stable Pod, canary Pod, ReplicaSets, Deployments)
        const life=(name,node,image)=>lifeEvents('x',node,name,'44s','43s',false,image).map(r=>[r[2],r[0],r[1],'pod/'+name,r[4]]);
        const srs=stable.name.replace(/-[^-]+$/,'');
        let rows=[...life('client',worker,'curlimages/curl:8.11.1'),...life(stable.name,worker2),
          ...(c.oldEvents||[]).filter(r=>r[2]!=='Killing'),...canaryEvents(c,false).map(r=>[r[2],r[0],r[1],'pod/'+canary.name,r[4]]),
          ...(c.oldEvents||[]).filter(r=>r[2]==='Killing').slice(-1),
          ['44s','Normal','SuccessfulCreate','replicaset/'+srs,'Created pod: '+stable.name],
          ['44s','Normal','SuccessfulCreate','replicaset/'+rs,'Created pod: '+canary.name],
          ['44s','Normal','ScalingReplicaSet','deployment/pay-api','Scaled up replica set '+srs+' from 0 to 1'],
          ['44s','Normal','ScalingReplicaSet','deployment/pay-api-canary','Scaled up replica set '+rs+' from 0 to 1']];
        // --field-selector reason=X / involvedObject.name=X / involvedObject.kind=X (comma se kai)
        const fs=(m[1]||'').match(/--field-selector[ =](\S+)/)?.[1];
        if (fs) for (const term of fs.split(',')) {
          const [k,v]=term.split('=');
          rows=rows.filter(r=>k==='reason'?r[2]===v:k==='involvedObject.name'?r[3].split('/')[1]===v:k==='involvedObject.kind'?r[3].split('/')[0]===v.toLowerCase():k==='type'?r[1]===v:true);
        }
        if (!rows.length) return 'No resources found in payments namespace.';
        const out=KG.oncall.tbl([['LAST SEEN','TYPE','REASON','OBJECT','MESSAGE'],...rows]);
        if (rows.some(r=>r[3]==='pod/'+canary.name && r[1]==='Warning')) record(s,'events',out);
        return out;
      }),
      rule('describe (?:pods?|po)(?:[ /]'+canary.name+'| (?:-l|--selector)[ =]release=pay-api-canary)',s=>{
        const c=s.cluster;
        if(!hasCanary(c)) return 'No resources found in payments namespace.';
        const row=c.pods.find(p=>p.name===canary.name);
        return record(s,'events',describePod({...row,labels:c.manifest.spec.template.metadata.labels},podSpec(c.manifest),{events:canaryEvents(c,true)}));
      }),
      rule('logs '+canaryTarget+'(?: --tail[ =]\\d+)?',(s,m)=>tailOf((s.cluster.backendLogs?.['pay-api-canary'] || []).join('\n'),m))],
    writes:install=>[...resourceChanges(dep,'pay-api-canary',install),rule('scale '+dep+'[ /]pay-api-canary --replicas[ =](\\d+)',(s,m)=>{
      const doc=KG.cloneCluster(s.cluster.manifest);doc.spec.replicas=Number(m[1]);return install(s,doc,'scaled');
    }),rule('rollout restart '+dep+'[ /]pay-api-canary',s=>{newCanaryPod(s.cluster);s.cluster.warm=false;s.cluster.successes=0;syncCanary(s.cluster);changed(s);return 'deployment.apps/pay-api-canary restarted';}),
    remote(canaryTarget,'(touch|rm(?: -f)?) /tmp/warm',(s,m)=>{s.cluster.warm=m[1]==='touch';s.cluster.successes=0;syncCanary(s.cluster);changed(s);return '';})],
    tasks:[seen('Canary ke probe events dekho.','events'),seen('Canary ke /healthz ka Location header padho.','redirect'),seen('Cold canary ka /internal/ready check karo.','cold'),
      {text:'Cold canary Service se bahar rahe aur warm canary probe pass kare.',check:s=>probeOK(s.cluster)},
      {text:'Service se teen baar checkout ka 200 dekho.',check:s=>probeOK(s.cluster) && s.cluster.successes>=3}],
    solution:['kubectl get pods -l app=pay-api -o wide',serviceCheckout,serviceCheckout,'kubectl get events',direct('/healthz'),direct('/internal/ready'),
      edit('pay-api-canary.yaml','path: /healthz','path: /internal/ready'),'kubectl apply -f pay-api-canary.yaml',serviceCheckout,serviceCheckout,serviceCheckout],
    why:['Ready aur IP saath dekho.','Pehli request stable Pod tak ja sakti hai.','Agli request cold canary ka 503 dikha sakti hai.','ProbeWarning mein redirect ka zikr hai.',
      'Location se doosra host dikhta hai.','503 batata hai ki canary ka kaam abhi taiyaar nahi hai.','Readiness ko kaam ki taiyaari check karni chahiye.','Nayi canary ko badli probe milti hai.',
      'Service ko stable Pod se jawab milna chahiye.','Doosri request ka status bhi dekho.','Teesri request se checkout fir check karo.'],
    hints:['Events aur canary IP ke HTTP headers dekho.','Kubelet doosre host ka redirect dekhkar probe ko successful maanta hai.'],
    cause:'Login redirect se readiness probe pass ho gayi. Service cold canary ko bhi checkout bhej rahi thi.',
    successText:'Cold canary abhi 0/1 hai. Checkout stable Pod se chal raha hai.<br>Agli baar dhyaan rakho: probe ko app ki taiyaari se milao.',
  });
  KG.registerLevels('incidents', [
    level({
      id:'inc-shm-full',dir:'24-shm-full',icon:'💾',title:'Disk khaali, shared memory bhari',badge:'Mount Jaasoos',mission:reportMission,
      story:'ChaiPay ki finance team ko ledger report nahi mili. Namespace <code>payments</code> mein ledger ka log hai <code>report failed: [Errno 28] No space left on device</code>. Nayi release badi report banati hai.',
      tools:'<code>df -h /data /dev/shm</code> dono paths ki jagah dikhata hai. <code>kubectl describe pod</code> mein Volumes padho. PVC disk ka claim hai. Memory wala emptyDir RAM mein files rakhta hai.',
      objectives:['Report ke path ka filesystem dhoondo.','Volume aur container ki memory limit alag padho.'],
      success:['Main bata sakta hoon ki kaunsa mount bhara.','Main 12 MiB ki report dobara likh sakta hoon.'],
      first:[
        question('Sabse pehle kya jaanchoge?',['Dono mounts ka df dekhunga','Claim ka size badhaunga','Ledger Pod restart karunga'],0,
          ['df har path ki capacity batata hai.','Pehle dekho ki file claim par likhi bhi ja rahi hai ya nahi.','Naya Pod wahi volume settings lega.']),
        question('/data mein jagah hai. Team PVC badhana chahti hai. Kaunsa check faisla karega?',['PVC ka access mode','Report file ka mount','Ledger ki memory limit'],1,
          ['Access mode batata hai ki kaun volume ko mount kar sakta hai.','PVC badhane se pehle dekho ki report file kis mount par likhi ja rahi hai.','Ledger ki memory limit se file ka path nahi milta.'])],
      transfer:[
        question('Image worker mein 128Mi memory limit hai. Memory volume par 200Mi likhne ke baad worker band hua. Kya dekhoge?',['CPU throttling ke counters','PVC par khaali blocks','OOMKilled aur exit 137'],2,
          ['CPU limit aam taur par process ko dheema karti hai.','Memory volume ke pages RAM mein hain.','Memory volume ke pages writer ke memory budget mein gine jaate hain. Limit paar ho toh kernel process band kar sakta hai.']),
        question('Cache ko 20Mi chahiye. Memory volume 8Mi aur container limit 256Mi hai. Pehle kya badloge?',['Volume ki sizeLimit','Worker ka memory request','Cache PVC ka quota'],0,
          ['Volume ki apni limit 8Mi hai.','Memory request scheduling mein kaam aati hai.','Cache RAM wale volume par likhti hai.'])],
      interview:[
        question('Memory emptyDir se sizeLimit hata di. Is lab mein df kitni jagah dikhata hai?',['PVC jitni jagah','96Mi memory limit','Runtime ka 64Mi mount'],1,
          ['PVC alag mount hai.','sizeLimit na ho toh memory volume container ki memory limit tak badh sakta hai. df tmpfs 96.0M dikhata hai.','64M ka runtime mount tab milta hai jab shm volume hi hata do.']),
        question('Local-path claim ka resize reject hua. Sabse pehle kya padho?',['StorageClass ka expansion flag','Pod ka ephemeral-storage request','Deployment ka rollout status'],0,
          ['StorageClass mein allowVolumeExpansion dekho.','Request badalne se PVC expansion chalu nahi hota.','Rollout PVC ki capability nahi batata.']),
        question('Report ka fix kaise check karoge?',['PVC ka Bound status dekho','Pod ki Ready condition dekho','Report likhkar bytes gino'],2,
          ['Bound claim pehle bhi tha.','Pod Ready ho sakta hai jab report fail ho.','Poore 12582912 bytes likhne se report ka kaam check hota hai.'])],
      cards:[['df mein kaunsa path doge?','Jis path par app ki write fail hui.'],['Memory emptyDir ke pages kahan ginte hain?','File likhne wale container ke memory budget mein.'],['8Mi mount par PVC badhane ka kya asar hai?','Alag PVC badhega. Memory mount ki limit wahi rahegi.']],
      practice:'Ledger ki report chalao. Bytes ka count padho.',
    }),
    level({
      id:'inc-hostnet-dns',dir:'25-hostnet-dns',icon:'🔎',title:'Node agent ko DNS kyun bhoola?',badge:'Resolver Jaasoos',mission:dnsMission,
      story:'ChaiPay ki receipts ruk gayi hain. Namespace <code>payments</code> mein notify ka log hai <code>ledger lookup failed: [Errno -2] Name does not resolve</code>. Team ne notify ko node agent banaya tha.',
      tools:'Resolver naam ka IP dhoondta hai. <code>/etc/resolv.conf</code> mein nameserver dekho. Client aur notify se <code>nslookup</code> chalao. Poore DNS naam ke aakhir mein dot lagane se koi search naam nahi judta.',
      objectives:['Agent aur client ke resolvers milao.','Node network par Service ka naam resolve karo.'],
      success:['Main sahi Pod mein DNS check kar sakta hoon.','Main agent se ledger ka Service IP dhoond sakta hoon.'],
      first:[
        question('Sabse pehle kya jaanchoge?',['CoreDNS ka rollout karunga','Dono Pods ka resolver dekhunga','Ledger ka Service fir banaunga'],1,
          ['Ek normal client se bhi naam test karo.','Alag resolvers ek hi naam ke alag jawab de sakte hain.','Pehle dekho ki Service ka naam normal Pod se milta hai ya nahi.']),
        question('Agent ka hostNetwork hata diya. Lookup chalti hai. Release ke liye kya karoge?',['Naya Pod alag network par rakhunga','Ledger ka IP file mein likhunga','Node network ka DNS theek karunga'],2,
          ['Agent ko node network chahiye.','Service dobara bani toh IP badal sakta hai.','Agent ka network kaam bhi bachega aur Service ko naam se dhoond sakega.'])],
      transfer:[
        question('Host-network metrics agent ko cluster DNS chahiye. Kaunsi policy chunoge?',['ClusterFirstWithHostNet','Default aur zyada retries','ClusterFirst aur hostAliases'],0,
          ['Host network par bhi agent cluster DNS leta hai.','Default node wala resolver leta hai.','Ek hard-coded entry baaki Services ka DNS theek nahi karti.']),
        question('Custom resolver se poora naam chalta hai. Chhota Service naam fail hai. Pehle kya dekho?',['CoreDNS ka CPU limit','Resolver ki search list','Service ka target port'],1,
          ['CPU se short aur full name ka farq nahi samjhega.','Search list chhote naam ke saath namespace ka suffix jodti hai.','Target port tab lagta hai jab IP mil chuka ho.'])],
      interview:[
        question('Lookup mein aakhri dot kyun lagate ho?',['Service cache bypass hota hai','Lookup sirf IPv4 par hoti hai','Naam par search suffix nahi judta'],2,
          ['Aakhri dot DNS cache band nahi karta.','Record type alag cheez hai.','Dot batata hai ki poora naam diya hai.']),
        question('dnsPolicy None lagana hai. Resolver ka address kahan doge?',['dnsConfig.nameservers','spec.hostAliases','Service externalIPs'],0,
          ['None ke saath nameservers dene padte hain.','hostAliases sirf naam aur IP ki local entry hai.','externalIPs Service traffic ke liye hai.']),
        question('Client ko ledger ka IP mila. Agent ki recovery ka saboot kya hai?',['CoreDNS Pods Ready hain','Agent se FQDN ka sahi IP mila','Ledger mein ek endpoint hai'],1,
          ['Ready CoreDNS tak agent ki query pahunchni bhi chahiye.','FQDN poora DNS naam hai. Agent se Service IP milna uska apna raasta check karta hai.','Endpoint DNS resolver ka address nahi batata.'])],
      cards:[['Host-network Pod mein ClusterFirst kya kar sakta hai?','Pod node ke resolver par laut sakta hai.'],['Nameserver kya karta hai?','Pod us server se DNS naam ka IP poochta hai.'],['hostAliases production fix kyun kamzor hai?','Entry mein ek IP bandha rehta hai. Service IP badalne par entry purani ho jaati hai.']],
      practice:'Node network wale notify se ledger ka poora DNS naam poochho.',
    }),
    level({
      id:'inc-svc-local',dir:'26-svc-local',icon:'🔀',title:'Doosre worker se payment band',badge:'Worker Jaasoos',mission:localMission,
      story:'ChaiPay mein kuch payments atke hain. Namespace <code>payments</code> mein pay-api-b ko <code>curl: (28) Connection timed out after 5007 milliseconds</code> milta hai. Team ne ledger Service ki latency kam karne ke liye settings badli thi.',
      tools:'<code>get pods -o wide</code> mein NODE dekho. EndpointSlice ka nodeName backend ka worker batata hai. <code>describe svc</code> mein andar ke traffic ki policy padho. Dono callers se alag request bhejo.',
      objectives:['Caller aur ledger ke worker milao.','Ek replica se dono workers ki request chalao.'],
      success:['Main worker ke hisaab se timeout dikha sakta hoon.','Main dono callers se ledger check kar sakta hoon.'],
      first:[
        question('Sabse pehle kya jaanchoge?',['Kube-proxy restart karunga','Ledger ka timeout badhaunga','Dono workers se call karunga'],2,
          ['Pehle dekho fail kis worker par hai.','Lamba timeout backend ka raasta nahi badalta.','Caller ka worker badalne par jawab badalta hai ya nahi, pata chalega.']),
        question('Team ledger ka doosra replica banana chahti hai. Ledger file par lock rakhta hai. Usse pehle kya dekhoge?',['Ledger Pod ka CPU limit aur abhi ka CPU use','Kaunsa caller fail hai, ledger kis worker par','Ledger ki readiness probe ka timeout aur period'],1,
          ['CPU kam ho toh request dheemi hoti hai. Pehle dekho ki fail kaun se caller se hai.','Ek worker se fail aur doosre se theek ho, toh raasta worker par nirbhar hai. Doosra replica lock ki wajah se Ready nahi hoga.','Ledger Pod Ready hai. Probe ka timeout badalne se caller ka raasta nahi badalta.'])],
      transfer:[
        question('Har node par local cache chahiye. Ek node par cache Pod Ready nahi hai. Local Service kya karegi?',['Doosre node ko call bhejegi','Us node se call fail hogi','Kisi purane Pod ko chunegi'],1,
          ['Local policy doosre node par fallback nahi karti.','Ready local endpoint na ho toh us node ka caller phans sakta hai.','Service purane Pod ko ready endpoint nahi banati.']),
        question('Ek signer hi key lock le sakta hai. Sab workers se signer chahiye. Kya badloge?',['Har node par signer chalao','External traffic Local karo','Internal traffic Cluster karo'],2,
          ['Doosra signer lock ka intezaar karega.','External policy andar ke caller ka raasta nahi badalti.','Cluster policy ek ready signer tak kisi bhi worker se bhej sakti hai.'])],
      interview:[
        question('Endpoint IP mil gaya. Worker ka saboot kis field mein hai?',['EndpointSlice ka nodeName','Service ka clusterIP','Deployment ka selector'],0,
          ['nodeName endpoint ka worker batata hai.','clusterIP Service ka address hai.','Selector labels milata hai. Worker ka naam alag field hai.']),
        question('Caller B se bina timeout flag ke curl latka hai. Jaldi saboot kaise loge?',['curl -L se fir maango','curl --max-time 5 chalao','curl --retry 5 chalao'],1,
          ['Redirect HTTP jawab ke baad aata hai.','Paanch second mein test ka nateeja milega.','Retries mein aur waqt lag sakta hai.']),
        question('Service fix ki acceptance kaise karoge?',['Ledger ki local probe dekho','Endpoint ka Ready bit dekho','Dono callers se body padho'],2,
          ['Local probe doosre worker ka raasta nahi leti.','Ready endpoint pehle bhi tha.','Dono nodes se ledger ka expected jawab milna chahiye.'])],
      cards:[['Local ka local kiske liye hai?','Request bhejne wale Pod ke worker ke liye.'],['internalTrafficPolicy hataane par default kya hai?','Cluster.'],['curl ka exit 28 aur exit 7 alag kaise hain?','Exit 28 = timeout, koi jawab nahi aaya. Exit 7 = connection turant refuse hua.']],
      practice:'Ek ledger replica rakho. Dono worker Pods se ledger kholo.',
    }),
    level({
      id:'inc-probe-redirect',dir:'27-probe-redirect',icon:'🚦',title:'Login redirect ne probe ko behkaya',badge:'Probe Jaasoos',mission:probeMission,
      story:'ChaiPay ne namespace <code>payments</code> mein checkout ka naya canary Pod lagaya. Canary nayi release ka chhota test hai. Dono Pods Ready hain. Kuch dukandaaron ko <code>HTTP/1.0 503 Service Unavailable</code> milta hai. Release mein login ka naya check aaya tha.',
      tools:'<code>get events</code> mein kubelet ki probe ka nateeja dekho. Probe Pod ki taiyaari ki jaanch hai. <code>curl -si</code> se status aur Location header padho. Pod IP aur Service ko alag call karo.',
      objectives:['Canary ke probe aur checkout ke jawab milao.','Cold aur warm canary ko alag check karo.'],
      success:['Main bata sakta hoon ki Ready Pod ne 503 kyun diya.','Main cold canary ko traffic se bahar rakh sakta hoon.'],
      first:[
        question('Sabse pehle kya jaanchoge?',['Dono Pod IP par checkout kholo','Service ka timeout badha kar dekho','Stable Pod ka rollout fir chalao'],0,
          ['Har Pod ka jawab batata hai ki 503 kahan se aa raha hai.','503 mein server jawab de chuka hai.','Stable Pod badalne se pehle canary check karo.']),
        question('Canary Ready hai. Team failureThreshold badhana chahti hai. Pehle kya padho?',['Probe ka initialDelaySeconds aur timeoutSeconds','Client ka retry interval aur retry count','Canary ke /healthz ka asli HTTP jawab'],2,
          ['Delay aur timeout sirf probe ka waqt badalte hain. Canary abhi bhi Ready hai, toh inse 503 nahi samjhega.','Retry wahi request dobara bhejta hai. Canary ka Ready signal nahi badalta.','Kubelet isi jawab se canary ko Ready maanta hai. Pehle dekho ki /healthz kya bhejta hai.'])],
      transfer:[
        question('Billing probe login host par redirect hui. Pod Ready hai. Sabse achchi jaanch kya hai?',['Client ko redirect follow karao','Probe ka interval chhota karo','Pod IP par HTTP headers dekho'],2,
          ['Client ka browser kubelet ki probe se alag chalta hai.','Galat signal zyada baar mil sakta hai.','Location aur ProbeWarning milakar redirect ka pata chalega.']),
        question('Search worker ka port khul gaya. Index abhi load ho raha hai. Kaunsi readiness check lagao?',['Index taiyaar hone ka check','TCP port khulne ka check','Process PID milne ka check'],0,
          ['Index taiyaar hone par hi search chalti hai.','Port load ke dauraan bhi khula hai.','PID se process ka pata chalta hai. Search ki taiyaari alag hai.'])],
      interview:[
        question('Doosre host par HTTP redirect mila. Kubelet ki readiness probe kya kar sakti hai?',['Login poora hone tak rukegi','Warning dekar pass karegi','503 maan kar fail karegi'],1,
          ['Kubelet doosre host par login complete nahi karta.','Doosre host ke redirect ko successful maan kar ProbeWarning likhta hai.','302 aur 503 alag HTTP status hain.']),
        question('Cold canary hataane par checkout 200 ho gaya. Rollout ka agla check kya hai?',['Canary zero par hi rakho','Service ko stable par pin karo','Warm canary ko Ready dekho'],2,
          ['Zero replicas par nayi release test nahi hoti.','Sirf stable chunne se warm canary bhi traffic nahi legi.','Sahi probe cold mein fail aur warm mein pass hoti hai.']),
        question('Readiness fail hone par chalti canary ka kya hota hai?',['Pod traffic se bahar hoti hai','Container turant restart hota hai','Deployment Pod hata deta hai'],0,
          ['Normal Service ready endpoints ko traffic bhejti hai.','Restart ka faisla liveness probe kar sakti hai.','Readiness fail hone se Pod chalti reh sakti hai.'])],
      cards:[['curl -si mein Location kya batata hai?','Server client ko kis URL par bhej raha hai.'],['Cold canary ka sahi status kya hai?','Pod Running rahe. READY 0/1 ho.'],['Warm check bhi kyun chahiye?','Hamesha fail hone wali probe cold test pass kar sakti hai.']],
      practice:'Cold canary par das checkout check karo. Phir canary warm karke Ready dekho.',
    }),
  ]);
})();
