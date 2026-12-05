(function () {
  const { level, question, edit, pod, rule, remote, after, seen, record, changed, bad, notFound, podSpec, main, describeDeploy } = KG.incidentKit;
  const daemonSource = `apiVersion: apps/v1
kind: DaemonSet
metadata:
  name: notify
  namespace: payments
spec:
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
        command:
        - sh
        - -c
        - exec sleep infinity
      nodeSelector:
        chaipay.io/pool: legacy
`;
  const pvcSource = `apiVersion: apps/v1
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
        - echo ready > /spool/marker; exec sleep infinity
        volumeMounts:
        - name: spool
          mountPath: /spool
      nodeName: gurukul-worker2
      volumes:
      - name: spool
        persistentVolumeClaim:
          claimName: spool
`;
  const hostSource = `apiVersion: apps/v1
kind: Deployment
metadata:
  name: notify
  namespace: payments
spec:
  replicas: 2
  strategy:
    type: RollingUpdate
    rollingUpdate:
      maxSurge: 1
      maxUnavailable: 0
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
        image: nginx:1.27-alpine
        env:
        - name: RELEASE
          value: v2
        ports:
        - containerPort: 80
          hostPort: 18081
      affinity:
        nodeAffinity:
          requiredDuringSchedulingIgnoredDuringExecution:
            nodeSelectorTerms:
            - matchExpressions:
              - key: gurukul/zone
                operator: Exists
`;
  const stsSource = `apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: ledger
  namespace: payments
spec:
  replicas: 2
  serviceName: ledger
  updateStrategy:
    type: RollingUpdate
    rollingUpdate:
      partition: 1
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
        env:
        - name: FORMAT
          value: v2
        command:
        - sh
        - -c
        - mkdir -p /www && echo $FORMAT > /www/format && exec httpd -f -p 8080 -h /www
        readinessProbe:
          httpGet:
            path: /format
            port: 8080
          periodSeconds: 2
      terminationGracePeriodSeconds: 3
`;
  const {controllerMission, resourceView, pvcView, replicaSetView, revisionView, eligibleNodes, eventView, rolloutView, describeController, describeClaim, kindRe} = KG.incidentKit;
  const w1='gurukul-worker',w2='gurukul-worker2',cp='gurukul-control-plane';
  const ds=kindRe.DaemonSet,dep=kindRe.Deployment,sts=kindRe.StatefulSet;
  const workerSet=[w1,w2];
  const zoneAffinity='      affinity:\n        nodeAffinity:\n          requiredDuringSchedulingIgnoredDuringExecution:\n            nodeSelectorTerms:\n            - matchExpressions:\n              - key: gurukul/zone\n                operator: In\n                values: [zone-a, zone-b]';
  const observed=(s,key,text,pattern)=>{if(pattern.test(text))record(s,key,text);};
  const agentIDs=['notify-fqs2l','notify-hzv5c'];
  function agentSync(c,verb) {
    const nodes=eligibleNodes(c),old=c.pods||[];
    c.pods=nodes.map(n=>{
      const node=n.metadata.name,i=workerSet.indexOf(node);
      const p=pod(i>=0?agentIDs[i]:null,'notify',i===0?'10.244.1.61':i===1?'10.244.2.107':undefined,node);
      return {...p,age:'1s'};
    });
    c.rolling=verb==='apply' && old.length===2 && c.pods.length===2 && !podSpec(c.manifest).affinity && !podSpec(c.manifest).nodeSelector;
    if(c.pods.length)c.hadAgents=true;
    c.transitionReads=0;
    if(c.rolling){
      c.pods[0].status='Terminating';
      c.pods.forEach(p=>{p.age='16s';});
    }
  }
  function finishAgents(c){
    c.rolling=false;
    c.pods.forEach(p=>{p.status='Running';});
  }
  function nextAgentRead(s){
    if(s.cluster.rolling && ++s.cluster.transitionReads>=2)finishAgents(s.cluster);
  }
  const dsStatus=c=>{const n=c.pods.length;return {desiredNumberScheduled:n,currentNumberScheduled:n,numberReady:n,updatedNumberScheduled:c.rolling?0:n,numberAvailable:n,numberMisscheduled:0};};
  const agentsOK=c=>!c.deleted && !c.rolling && main(c).image==='busybox:1.36' && c.pods.length===2 && workerSet.every(n=>c.pods.some(p=>p.node===n && p.ready==='1/1'));
  const dsGet='kubectl get ds notify',nodesZone='kubectl get nodes -L gurukul/zone',dsYaml='kubectl get ds notify -o yaml';
  const dsPods='kubectl get pods -l app=notify -o wide',dsRoll='kubectl rollout status ds/notify --timeout=120s';
  const daemon=controllerMission({
    file:'notify-ds.yaml',source:daemonSource,nodeAge:'28h',cluster:{pods:[]},sync:agentSync,status:dsStatus,age:c=>c.fixedAt==null?'10s':c.pods.length===3?'2s':c.rolling?'35s':c.pods.length===0?'19s':'20s',
    describe:(doc,c)=>describeController(doc,dsStatus(c),c.hadAgents?'Rollout ki ginti ke liye kubectl get ds notify chalao.':null),podOptions:()=>({owner:'DaemonSet/notify'}),
    podUnavailable:(c,verb,mode)=>c.pods.some(p=>!p.name) && !mode.includes('spec.nodeName')?'Teen nodes par placement dekhne ke liye kubectl get pods -o jsonpath={.items[*].spec.nodeName} chalao.':'',
    controllerEvidence:(s,out,opts)=>{if(/DESIRED|Desired Number of Nodes Scheduled|desiredNumberScheduled/.test(out) || (opts.mode.includes('desiredNumberScheduled') && /\d/.test(out)))record(s,'desired',out);observed(s,'pool',out,/chaipay\.io\/pool|gurukul\/zone/);nextAgentRead(s);},
    nodeEvidence:(s,out)=>observed(s,'workers',out,/zone-a[\s\S]*zone-b/),
    podEvidence:(s,out)=>{if((out.includes('1/1') || out.includes('Ready')) && workerSet.every(n=>new RegExp(n+'(?:\\s|$)').test(out)))record(s,'coverage',out);nextAgentRead(s);},
    reads:[eventView(()=>[],null,c=>c.hadAgents?'Agent placement ke liye kubectl get ds notify -o wide chalao.':''),rolloutView(ds,'notify',c=>{
      finishAgents(c);
      return {lines:'daemon set "notify" successfully rolled out',progress:c.pods.length===2?'Waiting for daemon set "notify" rollout to finish: 0 of 2 updated pods are available...\nWaiting for daemon set "notify" rollout to finish: 1 of 2 updated pods are available...':''};
    })],
    writes:(install,sync)=>[rule('label nodes?[ /](gurukul-(?:worker2?|control-plane)) ([\\w./-]+?)(?:=([^ ]+)|-)(?: --overwrite)?',(s,m)=>{
      const node=s.cluster.nodes.find(n=>n.metadata.name===m[1]);
      if(m[3])node.metadata.labels[m[2]]=m[3];else delete node.metadata.labels[m[2]];
      sync(s.cluster,'label');changed(s);return 'node/'+m[1]+' labeled';
    })],
    goal:'Dono workers par notify ka ek-ek Ready agent chahiye. Control-plane par agent nahi chahiye. File notify-ds.yaml hai.',
    tasks:[seen('DaemonSet mein desired agent count padho.','desired'),seen('Dono workers ki zone dekho.','workers'),seen('Notify kis label par node chunta hai, dekho.','pool'),after('Ready agent ke saamne dono workers ke naam dekho.','coverage',agentsOK)],
    solution:[dsGet,'kubectl get pods -l app=notify',nodesZone,dsYaml,'kubectl get nodes -l chaipay.io/pool=legacy',
      edit('notify-ds.yaml','      nodeSelector:\n        chaipay.io/pool: legacy',zoneAffinity),'kubectl apply -f notify-ds.yaml',dsRoll,dsPods],
    why:['DESIRED batata hai ki controller kitne agents chahta hai.','App label se sirf notify Pods milte hain.','ZONE column mein worker labels dikhenge.',
      'Template mein node chunne ki shart milti hai.','Purana pool label kisi node par nahi milta.','Required affinity mein dono worker zones aate hain.',
      'Apply controller ko naya template deta hai.','Rollout poora hone par naye Pods Ready hain.','NODE column se har worker par agent check hota hai.'],
    hints:['DaemonSet ka DESIRED aur workers ke labels milao.','Purane pool ka label kisi worker par nahi hai.'],
    cause:'Node pool badal gaya tha. Notify purane label par agent lagata tha. Zero desired aur zero ready ka farq bhi zero tha.',
    successText:'Dono workers par notify Ready hai.<br>Agli baar dhyaan rakho: expected workers ko bhi heartbeat ke saath gino.',
  });
  const waitPod='ledger-68d6c75c89-k8ljb',diskPod='ledger-758f9958f7-ww2lv',pv='pvc-188f01d2-de66-417e-a16f-df12e32e9e18';
  const mountMsg='Unable to attach or mount volumes: unmounted volumes=[spool], unattached volumes=[], failed to process volumes=[spool]: error processing PVC payments/spool: PVC is not bound';
  const waitMsg='waiting for first consumer to be created before binding';
  const pvcEvents=[['46s','Normal','SuccessfulCreate','replicaset/ledger-68d6c75c89','Created pod: '+waitPod],['46s','Normal','ScalingReplicaSet','deployment/ledger','Scaled up replica set ledger-68d6c75c89 from 0 to 1'],
    ['5s','Warning','FailedMount','pod/'+waitPod,mountMsg],['3s','Normal','WaitForFirstConsumer','persistentvolumeclaim/spool',waitMsg]];
  function diskSync(c) {
    const ps=podSpec(c.manifest),n=c.manifest.spec.replicas??1;
    if(!n || c.deleted){c.pods=[];if(c.claim==='Terminating')c.claim='Absent';return;}
    const uses=ps.volumes?.some(v=>v.persistentVolumeClaim?.claimName==='spool' && main(c).volumeMounts?.some(m=>m.name===v.name && m.mountPath==='/spool'));
    const candidates=eligibleNodes(c);
    const node=ps.nodeName || (c.boundNode?candidates.find(n=>n.metadata.name===c.boundNode):candidates[0])?.metadata.name;
    if(c.claim==='Pending' && uses && !ps.nodeName && node){c.claim='Bound';c.boundNode=node;}
    const ready=c.claim==='Bound' && uses && node===c.boundNode;
    c.pods=[{...pod(ready?diskPod:waitPod,'ledger',ready?'10.244.2.93':'',node || '<none>'),ready:ready?'1/1':'0/1',
      status:ready?'Running':node?'ContainerCreating':'Pending',age:ready?'4s':'45s',labels:{app:'ledger','pod-template-hash':ready?'758f9958f7':'68d6c75c89'}}];
  }
  const diskOK=c=>!c.deleted && c.claim==='Bound' && c.boundNode===w2 && c.pods[0]?.ready==='1/1' && (c.manifest.spec.replicas??1)===1 &&
    main(c).command?.join(' ').includes('echo ready > /spool/marker');
  const claimSource='apiVersion: v1\nkind: PersistentVolumeClaim\nmetadata: {name: spool, namespace: payments}\nspec:\n  storageClassName: standard\n  accessModes: [ReadWriteOnce]\n  resources:\n    requests: {storage: 32Mi}\n';
  function claimDoc(c) {
    const doc=KG.yaml.parse(claimSource);
    doc.metadata.finalizers=['kubernetes.io/pvc-protection'];
    if(c.claim==='Terminating')doc.metadata.deletionTimestamp='2026-12-04T21:54:24Z';
    if(c.claim==='Bound'){doc.metadata.annotations={'pv.kubernetes.io/bind-completed':'yes','pv.kubernetes.io/bound-by-controller':'yes',
      'volume.beta.kubernetes.io/storage-provisioner':'rancher.io/local-path','volume.kubernetes.io/storage-provisioner':'rancher.io/local-path','volume.kubernetes.io/selected-node':c.boundNode};doc.spec.volumeName=pv;}
    doc.status={phase:c.claim==='Terminating'?'Pending':c.claim,...(c.claim==='Bound'?{capacity:{storage:'32Mi'},accessModes:['ReadWriteOnce']}: {})};
    return doc;
  }
  const pvcAliases='(?:pvc|persistentvolumeclaims?)';
  const claimView=pvcView(c=>c.claim==='Absent'?[]:[claimDoc(c)],c=>c.claim,c=>c.claim==='Bound'?'25s':c.claim==='Terminating'?'49s':'45s',
    (d,c)=>describeClaim(c.claim,c.pods[0]?.name,c.boundNode),(s,out)=>observed(s,'wait',out,/WaitForFirstConsumer/));
  const storage=resourceView({aliases:'(?:sc|storageclass(?:es)?)',resource:'storageclasses',global:true,objects:()=>[{apiVersion:'storage.k8s.io/v1',kind:'StorageClass',metadata:{name:'standard'},provisioner:'rancher.io/local-path',volumeBindingMode:'WaitForFirstConsumer',reclaimPolicy:'Delete'}],
    columns:()=>['NAME','PROVISIONER','RECLAIMPOLICY','VOLUMEBINDINGMODE','ALLOWVOLUMEEXPANSION','AGE'],cells:()=>['standard (default)','rancher.io/local-path','Delete','WaitForFirstConsumer','false','27h'],
    observe:(s,out)=>observed(s,'wait',out,/WaitForFirstConsumer/)});
  const marker='kubectl exec deploy/ledger -- cat /spool/marker',diskGet='kubectl get pods -o wide';
  const pvcMission=controllerMission({
    file:'ledger.yaml',source:pvcSource,cluster:{claim:'Pending',pods:[]},sync:diskSync,age:()=> '45s',
    status:c=>({readyReplicas:c.pods.filter(p=>p.ready==='1/1').length,availableReplicas:c.pods.filter(p=>p.ready==='1/1').length,updatedReplicas:c.pods.length}),
    describe:(doc,c)=>describeDeploy(doc,{status:{updated:c.pods.length,total:c.pods.length,available:c.pods.filter(p=>p.ready==='1/1').length,unavailable:c.pods.filter(p=>p.ready==='0/1').length}}),
    podOptions:(c,p)=>p.ready==='1/1'?{}:{waiting:'ContainerCreating',unscheduled:p.node==='<none>',started:'Fri, 04 Dec 2026 16:53:38 +0000',kapi:'kube-api-access-dxsll',events:[['Warning','FailedMount','5s (x4 over 46s)','kubelet',mountMsg]]},
    podEvidence:(s,out)=>observed(s,'worker',out,/gurukul-worker2/),nodeEvidence:(s,out)=>observed(s,'ssd',out,/ssd/),
    files:{'spool.yaml':{content:claimSource,desc:'Ledger ka 32Mi claim',apply:s=>{
      if(s.cluster.claim==='Absent'){s.cluster.claim='Pending';diskSync(s.cluster);changed(s);return 'persistentvolumeclaim/spool created';}return 'persistentvolumeclaim/spool configured';}}},
    reads:[claimView,storage,eventView(c=>c.claim==='Bound'?[...pvcEvents,['2s','Normal','ProvisioningSucceeded','persistentvolumeclaim/spool','Successfully provisioned volume '+pv]]:pvcEvents,(s,out)=>observed(s,'wait',out,/WaitForFirstConsumer/)),
      rolloutView(dep,'ledger',c=>diskOK(c)?{lines:'deployment "ledger" successfully rolled out',progress:Array(3).fill('Waiting for deployment "ledger" rollout to finish: 0 out of 1 new replicas have been updated...').concat('Waiting for deployment "ledger" rollout to finish: 0 of 1 updated replicas are available...').join('\n')}:{lines:'Waiting for deployment "ledger" rollout to finish: 0 of 1 updated replicas are available...',blocked:true}),
      remote('(?:deploy(?:ment)?/ledger|(?:pod/)?ledger-[\\w-]+)','cat /spool/marker',(s,m)=>{
        const c=s.cluster,p=c.pods[0];if(!p || (!m[0].includes('/ledger --') && !m[0].includes(p.name)))return notFound('pods',m[0].split(' --')[0].split(' ').pop());
        if(p.ready!=='1/1')return bad('error: unable to upgrade connection: container not found ("ledger")');return record(s,'marker','ready');
      })],
    writes:(install,sync)=>[rule('delete '+pvcAliases+'[ /]spool(?: --wait=false)?',s=>{if(s.cluster.claim==='Absent')return notFound('persistentvolumeclaims','spool');
      s.cluster.claim=s.cluster.pods.length?'Terminating':'Absent';sync(s.cluster,'deleteClaim');changed(s);return 'persistentvolumeclaim "spool" deleted from payments namespace';}),
      rule('delete (?:po|pods?)[ /]('+waitPod+'|'+diskPod+')', (s,m)=>{if(!s.cluster.pods.some(p=>p.name===m[1]))return notFound('pods',m[1]);diskSync(s.cluster);return 'pod "'+m[1]+'" deleted from payments namespace';})],
    goal:'Ledger ko SSD worker par chalao. Spool claim Bound hona chahiye. Ledger ke Pod se /spool/marker padho. Deployment ki file ledger.yaml hai.',
    tasks:[seen('Ledger Pod ka worker dekho.','worker'),seen('Claim binding ka WaitForFirstConsumer signal padho.','wait'),seen('Node ka SSD label dekho.','ssd'),after('Bound claim par ledger ka marker padho.','marker',diskOK)],
    solution:[diskGet,'kubectl describe pvc spool','kubectl get sc standard','kubectl describe pod '+waitPod,'kubectl get deploy ledger -o yaml','kubectl get nodes -L disktype',
      edit('ledger.yaml','      nodeName: gurukul-worker2','      nodeSelector: {disktype: ssd}'),'kubectl apply -f ledger.yaml','kubectl get pvc spool',marker],
    why:['Pod ke paas worker ka naam hai. Ready column abhi 0/1 hai.','Claim ka event batata hai ki binding kis baat ka intezaar kar rahi hai.',
      'StorageClass ka binding mode dekho.','Pod ka FailedMount claim ka naam batata hai.','Template mein dekho ki worker kaise chuna gaya.','Worker2 ka disktype ssd hai.',
      'SSD ki shart rakhne se scheduler worker chun sakta hai.','Naya Pod scheduler ke paas jaata hai.','Claim ab Bound hona chahiye.','Pod mounted disk se ready padhta hai.'],
    hints:['Pod ki NODE column aur claim ke events milao.','Seedha nodeName dene se scheduler claim ke liye worker nahi chunta.'],
    cause:'nodeName ne scheduler ko beech se hata diya. Local-path ko selected-node annotation nahi mila.',
    successText:'Ledger SSD worker par chala. Spool se marker mila.<br>Agli baar dhyaan rakho: Pod ka node aur claim ki binding alag check karo.',
  });
  const oldRS='notify-6f7b9594db',newRS='notify-84f8b9ff57';
  const schedMsg="0/3 nodes are available: 1 node(s) had untolerated taint(s), 2 node(s) didn't have free ports for the requested pod ports. preemption: 0/3 nodes are available: 1 Preemption is not helpful for scheduling, 2 No preemption victims found for incoming pod.";
  const release=(doc,key)=>main({manifest:doc}).env?.find(e=>e.name===key)?.value;
  const hostPort=c=>main(c).ports?.find(p=>p.containerPort===80 && (p.protocol || 'TCP')==='TCP')?.hostPort;
  const hostWait='Waiting for deployment "notify" rollout to finish: 1 out of 2 new replicas have been updated...';
  function hostSync(c,verb) {
    const n=c.manifest.spec.replicas??1,strategy=c.manifest.spec.strategy||{},ru=strategy.rollingUpdate||{};
    const allowed=eligibleNodes(c).map(n=>n.metadata.name);
    const count=(v,round)=>String(v).endsWith('%')?round(n*parseFloat(v)/100):Number(v);
    const unavailable=count(ru.maxUnavailable??'25%',Math.floor),surge=count(ru.maxSurge??'25%',Math.ceil);
    const hold=hostPort(c)===18081;
    const oldRunning=Math.min(c.old??2,n);
    const canMove=!hold || strategy.type==='Recreate' || unavailable>0 || oldRunning<allowed.length || (n===1 && oldRunning<=1 && allowed.length===2);
    if(canMove || !n)c.old=0;else c.old=oldRunning;
    const running=Math.min(hold?allowed.length:n,n);
    const stuck=c.old>0 && !canMove;
    const oldDesired=stuck?Math.max(c.old,n):0;
    const newDesired=stuck?Math.min(Math.max(surge,1),n):n;
    const row=(rs,suffix,ready,node,ip,age,version)=>({...pod(rs+'-'+suffix,'notify',ip,node),ready:ready?'1/1':'0/1',status:ready?'Running':'Pending',
      labels:{app:'notify','pod-template-hash':rs.slice(7)},age,version});
    const ver=release(c.manifest,'RELEASE');
    const pods=[];
    if(stuck){
      if(oldDesired>2)pods.push(row(oldRS,'5vvqc',false,'<none>','<none>','8s','v1'));
      if(c.old>=1)pods.push(row(oldRS,'969lc',true,w1,'10.244.1.53',n===3?'40s':'21s','v1'));
      if(c.old>=2)pods.push(row(oldRS,'tdbfw',true,w2,'10.244.2.94',n===3?'40s':'21s','v1'));
      for(let i=0;i<newDesired;i++)pods.push(row(newRS,i?KG.incidentKit.podSuffix('surge'+i):'l2px5',false,'<none>','<none>',n===3?'39s':'20s',ver));
    } else {
      for(let i=0;i<n && i<50;i++)pods.push(row(newRS,i===0?'jcqhf':i===1?'l2px5':KG.incidentKit.podSuffix('new'+i),i<running,
        i<running?allowed[i%allowed.length]:'<none>',i<running?(i===0?'10.244.1.55':'10.244.2.96'):'<none>',i===0?'1s':'46s',ver));
    }
    c.pods=pods;c.rs=[{name:oldRS,desired:oldDesired,ready:stuck?c.old:0,age:'21s'},{name:newRS,desired:newDesired,ready:stuck?0:running,age:'20s'}];
    c.stuck=stuck || n>running;
  }
  const hostStatus=c=>({readyReplicas:c.pods.filter(p=>p.ready==='1/1').length,availableReplicas:c.pods.filter(p=>p.ready==='1/1').length,updatedReplicas:c.rs[1].desired});
  const hostOK=c=>!c.deleted && !c.stuck && c.pods.length===2 && hostPort(c)===18081 && workerSet.every(n=>c.pods.some(p=>p.ready==='1/1' && p.node===n && p.version==='v2')) && main(c).image.startsWith('nginx:');
  const waitingName=newRS+'-l2px5';
  const hostEvents=[['30s','Warning','FailedScheduling','pod/'+waitingName,schedMsg]];
  const rsView=replicaSetView(c=>c.deleted?[]:c.rs.map(r=>({apiVersion:'apps/v1',kind:'ReplicaSet',
    metadata:{name:r.name,namespace:'payments',labels:{app:'notify'}},spec:{replicas:r.desired},status:{replicas:r.desired,readyReplicas:r.ready},age:r.age})),
    (s,out)=>{if(out.includes(oldRS) && out.includes(newRS))record(s,'sets',out);});
  const hostCalls=['172.18.0.3','172.18.0.4'].map(ip=>'kubectl exec curl -- curl -s -o /dev/null -w "%{http_code}\\n" http://'+ip+':18081/');
  const hostMission=controllerMission({
    file:'notify.yaml',source:hostSource,cluster:{old:2,pods:[]},sync:hostSync,status:hostStatus,age:c=>c.stuck?'21s':'47s',
    specFor:(c,p)=>{const ps=KG.cloneCluster(podSpec(c.manifest));ps.containers[0].env=[{name:'RELEASE',value:p.version}];return ps;},
    podOptions:(c,p)=>p.status==='Pending'?{unscheduled:true,kapi:'kube-api-access-7h8nb',events:[['Warning','FailedScheduling','30s','default-scheduler',schedMsg]]}:{},
    podEvidence:(s,out)=>observed(s,'ports',out,/didn't have free ports/),
    describe:(d,c)=>describeDeploy(d,{status:{updated:c.rs[1].desired,available:hostStatus(c).readyReplicas,total:c.pods.length,unavailable:c.pods.filter(p=>p.status==='Pending').length},newRS,oldRS,revision:2}),
    reads:[rsView,eventView(()=>hostEvents,(s,out)=>observed(s,'ports',out,/didn't have free ports/),
        (c,filter)=>filter?.includes('FailedScheduling')?'':'Pending Pod ka event dekhne ke liye kubectl get events --field-selector reason=FailedScheduling chalao.'),
      rolloutView(dep,'notify',c=>c.stuck?{lines:hostWait,blocked:true}:{lines:'deployment "notify" successfully rolled out',progress:[...Array(4).fill(hostWait),...Array(2).fill('Waiting for deployment "notify" rollout to finish: 1 of 2 updated replicas are available...')].join('\n')}),
      ...KG.incidentKit.http({kind:'nginx',clientsOnly:true,clients:[{name:'curl'}],
        backends:[{ip:'172.18.0.3',node:w1},{ip:'172.18.0.4',node:w2}],
        serve:(c,path,port,client,worker)=>{
          const p=c.pods.find(p=>p.node===worker.node && p.ready==='1/1');
          if(!p || port!==18081 || (p.version!=='v1' && hostPort(c)!==18081))return {code:0};
          return path==='/' || path==='/index.html'?{code:200,body:KG.incidentKit.nginxWelcome}:{code:404,body:KG.incidentKit.nginxError(404,'Not Found')};
        },
        onSeen:(s,r,t,out)=>{if(r.code===200 && /(?:HTTP\/1\.1 200 OK|(?:^|\s)200(?:\s|$))/.test(out))record(s,t.via.node,out);}
      }),
      remote('(?:pod/)?(notify-[\\w-]+)','printenv RELEASE',(s,m)=>s.cluster.pods.find(p=>p.name===m[1] && p.status==='Running')?.version || notFound('pods',m[1]))],
    writes:()=>[rule('delete (?:pod|po)[ /](notify-[\\w-]+)',(s,m)=>{
      const p=s.cluster.pods.find(p=>p.name===m[1]);if(!p)return notFound('pods',m[1]);
      p.name=p.name.replace(/-[^-]+$/,'-'+KG.incidentKit.podSuffix(p.name));return 'pod "'+m[1]+'" deleted from payments namespace';
    })],
    goal:'Dono workers par notify ki v2 release chalao. Har worker par TCP hostPort 18081 chahiye. Client se dono addresses check karo. File notify.yaml hai.',
    tasks:[seen('Purani aur nayi ReplicaSet ke naam padho.','sets'),seen('Pending Pod ka free ports wala event padho.','ports'),
      after('V2 rollout ke baad pehle worker se HTTP 200 dekho.',w1,hostOK),after('Doosre worker se bhi HTTP 200 dekho.',w2,hostOK)],
    solution:['kubectl get deploy notify','kubectl get rs','kubectl describe pod '+waitingName,'kubectl rollout status deploy/notify --timeout=10s',
      edit('notify.yaml','maxSurge: 1\n      maxUnavailable: 0','maxSurge: 0\n      maxUnavailable: 1'),'kubectl apply -f notify.yaml','kubectl rollout status deploy/notify --timeout=120s',...hostCalls],
    why:['READY purani release ko bhi ginta hai.','ReplicaSet ki READY column nayi release ka haal dikhati hai.','Scheduler ka event batata hai ki naya Pod kahan atka.',
      'Timeout se command lautti hai. Rollout abhi atka hai.','Ek purana Pod rukne par us worker ka port khaali hota hai.','Deployment badli strategy lagata hai.',
      'Rollout poora hone par dono v2 replicas available hain.','Node client pehle worker ke hostPort ko call karta hai.','Doosre worker ka port alag check karo.'],
    hints:['Nayi ReplicaSet ke Pending Pod ka event padho.','Dono workers par port pehle se liya hua hai. Naye Pod ko jagah chahiye.'],
    cause:'Dono workers par purane Pods ka hostPort 18081 tha. Rollout purana Pod hataane se pehle naya Pod Ready dekhna chahta tha.',
    successText:'Dono workers par v2 ka hostPort chalta hai. Recreate bhi chalta hai, par dono purane Pods kuch der ke liye band hote hain.<br>Agli baar dhyaan rakho: Ready ke saath updated replicas bhi dekho.',
  });
  const rev1='ledger-79b8bcc696',rev2='ledger-557bf8f445',revRestart='ledger-77559cbd6b';
  const part=c=>c.manifest.spec.updateStrategy?.rollingUpdate?.partition??0;
  function stsSync(c,verb) {
    if(verb==='restart'){c.restarted=true;c.update=revRestart;}
    const n=c.manifest.spec.replicas??1,v=release(c.manifest,'FORMAT');
    if(v==='v1')c.update=rev1;else if(c.update===rev1)c.update=rev2;
    const existing=c.pods || [];
    c.pods=Array.from({length:Math.min(n,50)},(_,i)=>{
      const eligible=i>=part(c) && c.manifest.spec.updateStrategy?.type!=='OnDelete';
      const prev=existing.find(p=>p.name==='ledger-'+i);
      const revision=eligible?c.update:(prev?.revision || c.current),version=eligible?v:(prev?.version || (c.current===rev1?'v1':'v2'));
      const p=pod('ledger-'+i,'ledger',null,null);
      return {...p,age:c.restarted && part(c)===0?(i===0?'1s':'32s'):(i===0?'11s':'4s'),version,revision,labels:{app:'ledger','apps.kubernetes.io/pod-index':String(i),
        'controller-revision-hash':revision,'statefulset.kubernetes.io/pod-name':p.name}};
    });
    if(n && c.pods.every(p=>p.revision===c.update))c.current=c.update;
  }
  const stsStatus=c=>({replicas:c.pods.length,readyReplicas:c.pods.length,currentRevision:c.current,updateRevision:c.update,
    updatedReplicas:c.pods.filter(p=>p.revision===c.update).length,currentReplicas:c.pods.filter(p=>p.revision===c.current).length});
  const stsOK=c=>!c.deleted && c.manifest.spec.serviceName==='ledger' && main(c).command?.join(' ').includes('httpd') && c.pods.length===2 && c.pods.every(p=>p.version==='v2' && p.revision===c.update) && c.current===c.update;
  const stsEvents=[['36s','Normal','SuccessfulCreate','statefulset/ledger','Create Pod ledger-0 in StatefulSet ledger successful'],
    ['34s','Normal','SuccessfulDelete','statefulset/ledger','Delete Pod ledger-1 in StatefulSet ledger successful'],
    ['1s','Normal','SuccessfulCreate','statefulset/ledger','Create Pod ledger-1 in StatefulSet ledger successful']];
  const revisions=revisionView(c=>c.deleted?[]:[rev2,rev1,...(c.restarted?[revRestart]:[])].map(n=>({
    apiVersion:'apps/v1',kind:'ControllerRevision',metadata:{name:n,namespace:'payments',labels:{app:'ledger'},ownerReferences:[{kind:'StatefulSet',name:'ledger'}]},revision:n===rev1?1:n===rev2?2:3,age:n===rev1?'11s':'10s'})));
  const versionRead=(s,p)=>p ? record(s,p.name,p.version) : notFound('pods','ledger');
  const peer=i=>'kubectl exec ledger-'+(1-i)+' -- wget -qO- http://ledger-'+i+'.ledger:8080/format';
  const stsMission=controllerMission({
    file:'ledger-sts.yaml',source:stsSource,cluster:{current:rev1,update:rev2,pods:[]},sync:stsSync,status:stsStatus,age:()=> '11s',
    specFor:(c,p)=>{const ps=KG.cloneCluster(podSpec(c.manifest));ps.containers[0].env=[{name:'FORMAT',value:p.version}];return ps;},
    podUnavailable:(c,verb,mode)=>verb==='describe' || mode==='wide'?'Har ordinal ki revision dekhne ke liye kubectl get pods -L controller-revision-hash chalao.':'',
    podOptions:()=>({owner:'StatefulSet/ledger'}),podEvidence:(s,out)=>{if(out.includes('ledger-0') && out.includes('ledger-1') && out.includes('ledger-') && (out.includes(rev1)||out.includes(rev2)||out.includes(revRestart)))record(s,'hashes',out);},
    controllerEvidence:(s,out,opts)=>{if(/partition|Partition/.test(out) || (opts.mode.includes('rollingUpdate.partition') && /^\d/.test(out)))record(s,'partition',out);},
    describe:(d,c)=>describeController(d,stsStatus(c)),reads:[revisions,eventView(()=>stsEvents),
      rolloutView(sts,'ledger',c=>({lines:'partitioned roll out complete: '+stsStatus(c).updatedReplicas+' new pods have been updated...',
        progress:part(c)===0 && c.pods.length===2?['Waiting for partitioned roll out to finish: 0 out of 2 new pods have been updated...',...Array(3).fill('Waiting for 1 pods to be ready...'),'Waiting for partitioned roll out to finish: 1 out of 2 new pods have been updated...',...Array(3).fill('Waiting for 1 pods to be ready...')].join('\n'):''})),
      remote('(?:pod/)?(ledger-\\d+)','printenv FORMAT',(s,m)=>versionRead(s,s.cluster.pods.find(p=>p.name===m[1]))),
      remote('(?:pod/)?(ledger-\\d+)','wget (.+)',(s,m)=>{
        const args=KG.incidentKit.words(m[2]);
        const t=args.find(arg=>/^(?:https?:\/\/)?ledger-/.test(arg))?.match(/^(?:https?:\/\/)?(ledger-\d+)\.ledger(?:\.payments(?:\.svc(?:\.cluster\.local)?)?)?:8080\/format$/);
        if(!s.cluster.pods.some(p=>p.name===m[1]))return notFound('pods',m[1]);
        const target=t && s.cluster.pods.find(p=>p.name===t[1]);
        if(!target)return bad('wget: bad address');
        const stdout=args.some((a,i)=>/^-[qS]*O-$/.test(a) || ((a==='--output-document' || /^-[qS]*O$/.test(a)) && args[i+1]==='-') || a==='--output-document=-');
        return stdout?versionRead(s,target):'';
      })],
    writes:()=>[rule('delete (?:pod|po)[ /](ledger-\\d+)',(s,m)=>{
      const c=s.cluster,p=c.pods.find(p=>p.name===m[1]);if(!p)return notFound('pods',m[1]);
      const i=Number(m[1].split('-')[1]);p.revision=i>=part(c)?c.update:c.current;p.version=p.revision===rev1?'v1':release(c.manifest,'FORMAT');
      if(c.pods.every(row=>row.revision===c.update))c.current=c.update;
      return 'pod "'+m[1]+'" deleted from payments namespace';
    })],
    goal:'Ledger ke dono Pods rakho. ledger-0 aur ledger-1 dono ko v2 serve karna hai. Dono ki revision updateRevision honi chahiye. File ledger-sts.yaml hai.',
    tasks:[seen('Dono Pods ke revision labels padho.','hashes'),seen('StatefulSet ki partition value dekho.','partition'),
      after('Badlaav ke baad ledger-0 ka format padho.','ledger-0',stsOK),after('Ledger-1 ka format bhi padho.','ledger-1',stsOK)],
    solution:['kubectl get sts ledger','kubectl get pods -l app=ledger -L controller-revision-hash','kubectl exec ledger-0 -- printenv FORMAT','kubectl exec ledger-1 -- printenv FORMAT',
      'kubectl describe sts ledger','kubectl rollout status sts/ledger',edit('ledger-sts.yaml','partition: 1','partition: 0'),'kubectl apply -f ledger-sts.yaml',peer(0),peer(1)],
    why:['READY dono versions ko ginta hai.','Revision hash batata hai ki har Pod kaunse template se bana.','Pehle Pod ki setting padho.','Doosre Pod se setting milao.',
      'Update Strategy mein partition ka number milta hai.','Controller partition ke hisaab se rollout poora maanta hai.','Zero se ledger-0 bhi nayi revision le sakta hai.',
      'Apply ke baad controller Pods ko update karta hai.','Peer se ledger-0 ka HTTP jawab padho.','Doosra URL bhi v2 dena chahiye.'],
    hints:['Dono Pods ke revision labels aur FORMAT milao.','Partition 1 sirf ordinal 1 se update shuru karta hai.'],
    cause:'Partition 1 ne ledger-0 ko purani revision par rakha. Dono Pods Ready the, par dono ka format alag tha.',
    successText:'Ab dono ordinal URLs v2 dete hain.<br>Agli baar dhyaan rakho: rollout status ke saath har Pod ka version bhi padho.',
  });
  KG.registerLevels('incidents',[
    level({id:'inc-daemon-label',dir:'28-daemon-label',mission:daemon,icon:'💓',title:'Dono agents bina alert gayab',badge:'Coverage Jaasoos',
      story:'ChaiPay ne worker pool badla. Namespace <code>payments</code> mein ledger ko notify ki heartbeats milni band ho gayin. Alert chup hai. Agent dhoondne par <code>No resources found in payments namespace.</code> milta hai.',
      tools:'<code>get ds</code> mein DESIRED aur READY padho. DaemonSet har chune hue node par ek Pod chalata hai. <code>get nodes -L gurukul/zone</code> worker ki zone dikhata hai.',
      objectives:['Alert ki ginti ko workers ki ginti se milao.','Har worker par Ready agent check karo.'],
      success:['Main zero agents wala alert samjha sakta hoon.','Main dono workers ki coverage dikha sakta hoon.'],
      first:[
        question('Sabse pehle kya jaanchoge?',['Receiver ko restart karunga','Agent Pods aur workers ginunga','Alert ka timeout badhaunga'],1,
          ['Restart se pehle pata karo sender chal rahe hain ya nahi.','Worker list ko bhejne wale Pods se milao.','Lamba timeout missing sender ko nahi dikhayega.']),
        question('Dashboard hara hai. Heartbeat ki kami ka saboot kahan milega?',['Receiver ke recent messages','Alert ki refresh setting','Receiver ki CPU request'],0,
          ['Dekho ki kaunse workers se aakhri messages aaye.','Refresh interval se pata nahi chalta kaunsa worker bol raha hai.','CPU request receiver ki capacity batati hai. Sender ki pehchaan alag check karo.'])],
      transfer:[
        question('Naye pool mein log agent zero hai. Toleration lagane ke baad bhi DESIRED zero hai. Kya milao?',['CPU request aur node RAM','Agent image aur runtime','Placement aur node labels'],2,
          ['CPU ki kami aam taur par bana hua Pod Pending rakhegi.','Image pull tab hoga jab Pod banega.','Toleration taint ki rok hata sakti hai. Node ko placement ki shart bhi poori karni hai.']),
        question('Do worker zones hain. Agent sirf zone-a mein aaya. Dono zones kaise chunoge?',['Zone ke dono values In mein','Do zone values ek selector mein','Control-plane ko tolerate karo'],0,
          ['Required node affinity mein In dono values maan sakta hai.','Ek selector key ek waqt par ek hi value se milti hai.','Control-plane ki taint badalne se zone-b match nahi hoga.'])],
      interview:[
        question('Desired minus ready zero hai. Coverage ka doosra signal kya hona chahiye?',['Pod ki restart rate','Workers ki heartbeats','Controller ka CPU usage'],1,
          ['Missing Pod restart bhi nahi kar sakta.','Har expected worker se recent heartbeat dekho.','Healthy controller bhi zero Pods chala sakta hai.']),
        question('Selector hata diya. Agent control-plane se kyun door reh sakta hai?',['NoSchedule taint lagi hai','Pod ka app label alag hai','Worker ka subnet alag hai'],0,
          ['Sahi toleration ke bina control-plane par Pod nahi lagega.','App label akela node nahi chunta.','Subnet node placement ka filter nahi hai.']),
        question('DaemonSet DESIRED 3 hai. Sirf do workers chahiye. Pehle kya dekhoge?',['Image pull ka waqt','CPU request ka size','Pods ke node names'],2,
          ['Image pull placement count nahi batata.','CPU apne aap worker aur control-plane alag nahi karta.','NODE column teesre agent ki jagah batata hai.'])],
      cards:[['DESIRED zero aur READY zero ka farq?','Zero. Dono workers bina agent reh sakte hain.'],['Toleration kya badalti hai?','Taint ki rok hat sakti hai. Node label ki shart alag hai.'],['Heartbeat kis se milao?','Expected worker aur us par chal rahe agent ke Pod UID se.']],practice:'Dono workers se nayi heartbeat check karo.'}),
    level({id:'inc-pvc-nodename',dir:'29-pvc-nodename',mission:pvcMission,icon:'💽',title:'Node mila, phir bhi disk Pending',badge:'Binding Jaasoos',
      story:'ChaiPay ke ledger ki settlement file nahi khul rahi. Namespace <code>payments</code> mein ledger Pod ke saamne worker ka naam hai. Spool claim ka status <code>Pending</code> hai. Team ne ledger ko SSD worker par bhejne ke liye release badli.',
      tools:'PVC app ka disk claim hai. <code>get pods -o wide</code> mein Pod ka worker dekho. <code>describe pvc spool</code> claim ke events dikhata hai. StorageClass mein disk banne ka mode padho.',
      objectives:['Pod ki placement aur claim ke events milao.','SSD par bound claim se marker padho.'],success:['Main Pod aur volume ki alag haalat dikha sakta hoon.','Main mounted spool se file padh sakta hoon.'],
      first:[
        question('Sabse pehle kya jaanchoge?',['Ledger ki memory badhaunga','Spool claim dobara banaunga','Pod aur claim ke events'],2,
          ['Memory badalne se pehle Pod rukne ka reason dekho.','Claim hatane se pehle dekh lo kaun use kar raha hai.','Dono events se dikhta hai ki app shuru hone se pehle kaunsa step ruka.']),
        question('Pod ke saamne worker ka naam hai. Disk taiyaar hai ya nahi, kaise dekhoge?',['PVC ka status padhunga','Node ki Ready bit dekhunga','Pod ka image tag dekhunga'],0,
          ['Claim ki apni phase hoti hai.','Node Ready ho sakta hai jab claim Pending hai.','Image tag claim ki binding nahi batata.'])],
      transfer:[
        question('Ek local SSD par DB chahiye. Delayed binding ke saath worker kaise chunoge?',['Pod mein nodeName likho','SSD label ki affinity do','PVC ka naam badal do'],1,
          ['nodeName scheduler ka placement step chhodta hai.','Required affinity SSD ki shart deti hai. Scheduler matching worker chunta hai.','Claim ke naam se worker nahi chuna jaata.']),
        question('Consumer ke chalte claim delete kiya. PVC Terminating hai. Kya dekho?',['Finalizer aur consumer Pod','Namespace ka storage quota','Pod ka restart backoff'],0,
          ['Kubernetes use mein aaye claim ko Pod ke hatne tak bacha sakta hai.','Memory request finalizer nahi hatati.','Container backoff aur PVC deletion alag hain.'])],
      interview:[
        question('WaitForFirstConsumer kab kaam aata hai?',['Disk ka size ghataate waqt','Container logs padhte waqt','Pod ke liye disk chunte waqt'],2,
          ['Volume resize ka alag flow hai.','Log read binding shuru nahi karti.','Scheduler Pod ki jagah dekhkar local disk ke liye node chunta hai.']),
        question('Kaunsi annotation local-path ko node batati hai?',['volume.kubernetes.io/selected-node','deployment.kubernetes.io/revision','kubectl.kubernetes.io/restartedAt'],0,
          ['Selected-node provisioning ke liye worker batata hai.','Revision Deployment ka rollout batati hai.','Restart time claim ki placement nahi hai.']),
        question('Disk fix ka poora check kya hai?',['Ledger ka image pull dekho','Bound claim se marker padho','Worker par df dobara dekho'],1,
          ['Image aane ke baad bhi mount fail ho sakta hai.','Pod ka disk se read poora path check karta hai.','Worker ki khaali jagah se Pod ka mount saabit nahi hota.'])],
      cards:[['get pods mein ContainerCreating ka matlab?','Container abhi shuru nahi hua. Pod ki phase Pending ho sakti hai.'],['SSD ki shart kaise do?','nodeSelector ya required nodeAffinity mein disktype=ssd rakho.'],['PVC-protection kya dekhta hai?','Koi Pod claim use kar raha hai ya nahi.']],practice:'SSD worker ke mounted spool par nayi file likhkar padho.'}),
    level({id:'inc-hostport-surge',dir:'30-hostport-surge',mission:hostMission,icon:'🚧',title:'Naya Pod kis port par aaye?',badge:'Rollout Jaasoos',start:'./start.sh',
      story:'ChaiPay ke node clients ko purani notify release mil rahi hai. Namespace <code>payments</code> mein Deployment <code>2/2</code> Ready hai. Release v2 bhejne ke baad rollout ka jawab hai <code>error: timed out waiting for the condition</code>.',
      tools:'ReplicaSet ek template ke Pods ginta hai. <code>get rs</code> mein purani aur nayi ginti dekho. Pending Pod ki description mein scheduler ka event padho.',
      objectives:['Dono releases ki availability milao.','Har worker se v2 endpoint check karo.'],success:['Main purani Ready Pods aur nayi Ready Pods alag gin sakta hoon.','Main dono node clients ka raasta check kar sakta hoon.'],
      first:[
        question('Sabse pehle kya jaanchoge?',['Rollout ka timeout badhaunga','Dono ReplicaSets ka haal dekhunga','Notify ki CPU limit badhaunga'],1,
          ['Intezaar badhane se pehle dekho ki rollout aage badh bhi raha hai ya nahi.','Har release ki alag ginti se pata chalega ki naya Pod chala ya nahi.','Pehle Pod ka event padho.']),
        question('Naya Pod Pending hai. Badlaav chunne ke liye sabse seedha saboot kya hai?',['Purane Pod ka access log','Client ka retry count','Pending Pod ka event'],2,
          ['Purana Pod apni requests ka jawab de raha hai.','Retry count client ki dikkat dikhata hai.','Event mein scheduler us Pod ka reason likhta hai.'])],
      transfer:[
        question('Do nodes par ek-ek TCP port liya hua hai. Teesri copy ko wahi port chahiye. Kaunsa rollout chalega?',['Ek purani copy pehle hatao','Nayi copy ki CPU badhao','Surge ki ginti aur badhao'],0,
          ['Ek purani copy rukne par ek node ka port khaali hota hai.','CPU badhne se TCP port ki nayi copy nahi milti.','Zyada Pending Pods bhi usi jagah ka intezaar karenge.']),
        question('Recreate update chun rahe ho. Team ko kya batana chahiye?',['Har waqt ek Pod Ready rahega','Dono purane Pods ruk sakte hain','Client ka port badalna padega'],1,
          ['Recreate availability ki guarantee nahi deta.','Nayi release se pehle purani copies band ho jaati hain.','Host port ka number wahi reh sakta hai.'])],
      interview:[
        question('READY 2/2 hai. Nayi release ko kaun gin raha hai?',['Available ki ginti','Desired ki ginti','Up-to-date ki ginti'],2,
          ['Available mein purane Pods aa sakte hain.','Desired target hai.','Up-to-date nayi template ke replicas ginta hai. Unki readiness alag dekho.']),
        question('Recreate patch reject hua. Strategy mein kya saaf karoge?',['rollingUpdate block','readinessProbe block','nodeAffinity block'],0,
          ['Recreate ke saath rollingUpdate options nahi reh sakte.','Probe alag Pod setting hai.','Affinity nodes chunti hai. Strategy type se takraav nahi hai.']),
        question('HostPort update ke baad kaunsa client test chahiye?',['Service IP par ek call','Dono node IP par call','Pod mein localhost call'],1,
          ['Service chal sakti hai jab purana node client fail ho.','Dono node IP par 18081 se HTTP 200 chahiye.','Localhost doosre node ka raasta nahi leta.'])],
      cards:[['HostPort ka slot kahan milta hai?','Ek node par us address, port aur protocol ke liye.'],['maxUnavailable 1 kya deta hai?','Rollout ek replica ko unavailable rakh sakta hai.'],['Rollout timeout ke baad kya dekho?','Nayi ReplicaSet ka Pod aur uska FailedScheduling event.']],practice:'Dono workers par notify v2 ka hostPort test karo.'}),
    level({id:'inc-sts-partition',dir:'31-sts-partition',mission:stsMission,icon:'🧾',title:'Canary badli, ledger aadha purana',badge:'Revision Jaasoos',start:'./start.sh',
      story:'ChaiPay finance ko ek hi ledger ke do formats mil rahe hain. Namespace <code>payments</code> mein ledger <code>2/2</code> Ready hai. Release v2 ka command bhi poora hua. Finance chahti hai ki dono URLs ek format dein.',
      tools:'StatefulSet mein ledger-0 aur ledger-1 alag pehchaan wale Pods hain. Aakhri number ko ordinal kehte hain. <code>printenv FORMAT</code> se har Pod ki setting padho. Revision label uski template ki pehchaan hai.',
      objectives:['Har ordinal ka format aur revision dekho.','Dono Pod URLs par release check karo.'],success:['Main Ready aur version ka farq samjha sakta hoon.','Main dono ledger URLs se v2 padh sakta hoon.'],
      first:[
        question('Sabse pehle kya jaanchoge?',['Dono Pods se format padhunga','Client ka cache hataunga','Ledger ka timeout badhaunga'],0,
          ['Har Pod ke apne jawab se dono versions ka pata chalega.','Cache saaf karne se pehle origin ka jawab padho.','Request poori ho rahi hai. Pehle content dekho.']),
        question('Rollout command poori hui. Finance ko sahi report mil rahi hai, kaise dekhoge?',['Ready Pods ki ginti lo','Dono ledger URLs padho','Service ka ClusterIP dekho'],1,
          ['Ready hona report ka format nahi batata.','Har URL se mila format finance ke kaam ka saboot hai.','IP pata hone se content ka version nahi milta.'])],
      transfer:[
        question('Teen replicas par partition 2 hai. Nayi image kaun lega?',['Ordinal 0 aur 1','Sirf ordinal 0','Sirf ordinal 2'],2,
          ['Dono ordinals 2 se chhote hain.','Zero sabse chhota ordinal hai.','Default ordinals 0, 1, 2 hain. Update 2 se shuru hota hai.']),
        question('Partition 1 hai. Ordinal 0 ka Pod delete hua. Kaunsi copy lautegi?',['Purani revision ki copy','Nayi revision ki copy','Kisi bhi revision ki copy'],0,
          ['Controller partition se neeche purani revision rakhta hai.','Sirf Pod delete karne se promotion nahi hoti.','Controller revision chunne ka faisla ordinal se karta hai.'])],
      interview:[
        question('Pod ka revision kahan padho?',['Service ki selector list mein','controller-revision-hash mein','Pod ki restart ginti mein'],1,
          ['Service label milati hai.','Har Pod ka hash uska template pehchanata hai.','Restart count image ya format ki pehchaan nahi hai.']),
        question('Partitioned rollout command exit 0 de. Kya check hua?',['Har client v2 par hai','Har ordinal v2 par hai','Eligible Pods update hue'],2,
          ['Controller client ka HTTP content nahi padhta.','Neeche wale ordinals purane reh sakte hain.','Partition ke andar jitne updates chahiye the, utne poore hue.']),
        question('Canary sabhi ordinals par bhejni hai. Kaunsa badlaav karoge?',['Partition zero karo','Replica count badhao','Pod ka grace time ghatao'],0,
          ['Default ordinals zero se shuru hote hain.','Naya bada ordinal v2 le sakta hai par ledger-0 purana rahega.','Grace time shutdown ki der badalta hai.'])],
      cards:[['Partition 1 mein kaunsa ordinal peeche rehta hai?','Default ordinals mein ledger-0 purani revision rakhta hai.'],['updateRevision kya batata hai?','Naye template ki revision.'],['Promotion ka aakhri check?','Dono ordinal URLs se v2 padho aur Pods ke revision milao.']],practice:'Peer Pod se dono ledger URLs kholo. Dono ka v2 check karo.'}),
  ]);
})();
