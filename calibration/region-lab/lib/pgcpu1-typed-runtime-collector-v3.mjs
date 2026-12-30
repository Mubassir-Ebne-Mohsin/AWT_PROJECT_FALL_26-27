import {inspectHeldDescendantLedgerV1} from './pgcpu1-held-descendant-ledger-v1.mjs';
import {inspectCoverageGraphV2} from './pgcpu1-descendants-v2.mjs';
/** Typed runtime collector v2: adds truthful held-executable + prearmed-lifetime-trace
 * preparation mode for ephemeral suspended roots without demanding a live suspended DLL list.
 * Saved-data consistency never grants physical acceptance. */
import {assertPrivateObserverRpcV3} from './pgcpu1-private-observer-rpc-v3.mjs';
import {inspectRuntimeThreadEvidenceV1} from './pgcpu1-runtime-thread-channel-v1.mjs';
import {readPgCpu1PinnedRuntimeFile} from './pgcpu1-runtime-capture-v1.mjs';
import {acquisitionHash as hash,encodeAcquisitionDto as enc,sameContext,qpc,isPath,fields} from './pgcpu1-acquisition-plan-v1.mjs';

const check=(v,c)=>{if(!v)throw Error('PGCPU1_TYPED_RUNTIME_'+c);};
const nodeRoles=['parent','sql-worker','resource-worker'],ephemeral=['power-helper','emergency-control','native-control','postgres-descendant'];
const roles=[...nodeRoles,'postgres','broker','native-observer',...ephemeral],key=x=>x.replaceAll('\\','/').toLowerCase();
const same=(a,b)=>['imageId','role','pid','threadId','creationToken','nonce','scopeToken'].every(k=>a?.[k]===b?.[k]);
const HELD_EXEC_BASELINE='held-executable-plus-prearmed-lifetime-trace';

export function createTypedRuntimeCollectorV3({observer,grant=null,context,clock,trust,readPinned=readPgCpu1PinnedRuntimeFile}){
 context=structuredClone(context);trust=structuredClone(trust);
 const brand=assertPrivateObserverRpcV3(observer,grant),descriptor=observer.runtimeDescriptor();
 check(clock===brand.clock&&sameContext(descriptor.context,context)&&trust?.sourceSha256===descriptor.sourceSha256&&Array.isArray(trust.modules)&&trust.modules.length>0&&trust.modules.length<=2048&&Array.isArray(trust.nativePathAliases)&&trust.nativePathAliases.length<=4096,'CONFIG');
 check(brand.testOnly||readPinned===readPgCpu1PinnedRuntimeFile,'READER_OVERRIDE');
 const pins=new Map(),aliases=new Map(),images=new Map(),faults=[],sources=[],reads=[];
 let readBytes=0,bytes=0,closing=null,cutoff=null,final=null;
 for(const p of trust.modules){
  check(isPath(p.path)&&/^[a-f0-9]{64}$/.test(p.sha256)&&Number.isSafeInteger(p.bytes)&&p.bytes>0&&p.bytes<=134217728&&['native','js','package'].includes(p.kind)&&Array.isArray(p.roles)&&p.roles.length>0&&p.roles.every(r=>roles.includes(r))&&!pins.has(key(p.path)),'MODULE_PIN');
  pins.set(key(p.path),structuredClone(p));
 }
 for(const a of trust.nativePathAliases){
  check(typeof a.nativePath==='string'&&/^(?:\\Device\\|[a-z]:[\\/])/i.test(a.nativePath)&&a.nativePath.length<=2048&&!/[\0\r\n]/.test(a.nativePath)&&pins.get(key(a.path))?.kind==='native'&&!aliases.has(key(a.nativePath)),'ALIAS');
  aliases.set(key(a.nativePath),a.path);
 }
 const fail=e=>{if(faults.length<1024)faults.push(String(e.message??e));};
 const active=()=>check(!closing&&!faults.length,'FENCED');
 function time(t){
  const m=descriptor.mapping,d=qpc(t)-qpc(m.qpcOrigin);
  check(d>=BigInt(Number.MIN_SAFE_INTEGER)&&d<=BigInt(Number.MAX_SAFE_INTEGER),'QPC_RANGE');
  const center=m.parentOriginMs+Number(d)*1000/m.frequency;
  check(Number.isFinite(center),'CLOCK');
  return {low:center-m.uncertaintyMs,high:center+m.uncertaintyMs};
 }
 function path(value,role,kind){
  check(typeof value==='string','PATH');
  const resolved=aliases.get(key(value))??value,p=pins.get(key(resolved));
  check(isPath(resolved)&&p?.kind===kind&&p.roles.includes(role==='postgres-descendant'?'postgres':role),'UNPINNED_PATH');
  return p;
 }
 function read(p){
  check(readBytes+p.bytes<=1073741824&&reads.length<8192,'READ_BUDGET');
  const b=readPinned(p);
  check(Buffer.isBuffer(b)&&b.length===p.bytes&&hash(b)===p.sha256,'MODULE_BYTES');
  readBytes+=b.length;reads.push({path:p.path,sha256:p.sha256,bytes:p.bytes});
 }
 function charge(x){bytes+=enc(x).length;check(bytes<=16777216,'EVIDENCE_BUDGET');}
 function bounded(source,deadline,label){
  const state={label,state:'pending',late:false};sources.push(state);
  return new Promise((resolve,reject)=>{
   let done=false,timer,rearms=0;
   const end=(e,v)=>{if(done)return;done=true;if(timer!==undefined)clock.clearTimer(timer);e?reject(e):resolve(v);};
   const expire=()=>{const left=deadline-clock.now();if(left>0&&++rearms<=32){timer=clock.setTimer(expire,left);return;}end(Error('PGCPU1_TYPED_RUNTIME_TIMEOUT:'+label));};
   Promise.resolve(source).then(v=>{state.state='fulfilled';state.late=done||clock.now()>=deadline;end(state.late?Error('PGCPU1_TYPED_RUNTIME_LATE:'+label):null,v);},e=>{state.state='rejected';state.late=done;end(e);});
   if(!(deadline>clock.now()))expire();else timer=clock.setTimer(expire,deadline-clock.now());
  });
 }
 const api=Object.freeze({
  async registerImage(identity,{deadlineParentMs,executablePath=null,executableSha256=null,baselineKind=null}){
   active();
   check(identity&&roles.includes(identity.role)&&typeof identity.imageId==='string'&&/^[a-z0-9-]{1,128}$/.test(identity.imageId)&&!images.has(identity.imageId)&&images.size<1024&&identity.scopeToken===context.scopeToken&&Number.isSafeInteger(identity.pid)&&identity.pid>0&&Number.isSafeInteger(identity.threadId)&&identity.threadId>=0&&/^[1-9][0-9]{0,19}$/.test(identity.creationToken)&&typeof identity.nonce==='string'&&identity.nonce.length>0,'IDENTITY');
   if(nodeRoles.includes(identity.role))check(identity.pid===descriptor.ownerPid&&identity.creationToken===descriptor.hello.ownerBirth&&(identity.role==='parent'?identity.threadId===0:identity.threadId>0),'NODE_EPOCH');
   if(identity.role==='native-observer')check(identity.pid===descriptor.hello.pid&&identity.creationToken===descriptor.hello.birth,'OBSERVER_EPOCH');
   for(const old of images.values()){check(old.identity.pid!==identity.pid||old.identity.creationToken===identity.creationToken&&nodeRoles.includes(old.identity.role)&&nodeRoles.includes(identity.role)&&old.identity.threadId!==identity.threadId,'PROCESS_ALIAS');}
   const row={identity:structuredClone(identity),baseline:null,baselineKind:null,observations:[],thread:null};
   images.set(identity.imageId,row);
   try{
    if(ephemeral.includes(identity.role)){
     // Suspended ephemeral roots have not loaded runtime DLLs yet; record pinned executable + prearmed trace mode.
     check(baselineKind===null||baselineKind===HELD_EXEC_BASELINE,'EPHEMERAL_BASELINE_KIND');
     const execPath=executablePath??identity.executablePath;
     const execSha=executableSha256??identity.executableSha256;
     check(typeof execPath==='string'&&/^[a-f0-9]{64}$/.test(execSha??''),'EPHEMERAL_EXECUTABLE_PIN');
     const pin=path(execPath,identity.role,'native');
     check(pin.sha256===execSha,'EPHEMERAL_EXECUTABLE_HASH');
     read(pin);
     const nowMs=clock.now();check(nowMs<deadlineParentMs,'BASELINE_DEADLINE');
     const armedQpc=descriptor.armedQpc;qpc(armedQpc);check(time(armedQpc).high<=nowMs,'PREARMED_TRACE_TIME');
     const b={baselineKind:HELD_EXEC_BASELINE,pid:identity.pid,creationToken:identity.creationToken,beforeQpc:armedQpc,throughQpc:armedQpc,pathCount:1,pathsSha256:hash(enc({path:pin.path})),historyComplete:false,paths:[pin.path]};
     row.baseline=structuredClone(b);row.baselineKind=HELD_EXEC_BASELINE;charge(b);
     return {ready:true,baselineKind:HELD_EXEC_BASELINE,nativePending:true,complete:false};
    }
    check(baselineKind===null||baselineKind==='live-process-baseline','PERSISTENT_BASELINE_KIND');
    const b=await bounded(observer.runtimeBaseline({pid:identity.pid,creationToken:identity.creationToken,deadlineParentMs}),deadlineParentMs,'baseline');
    active();
    fields(b,['pid','creationToken','beforeQpc','throughQpc','pathCount','pathsSha256','historyComplete','paths']);
    check(b.pid===identity.pid&&b.creationToken===identity.creationToken&&b.historyComplete===false&&Array.isArray(b.paths)&&b.paths.length>0&&b.paths.length<=2048&&b.pathCount===b.paths.length&&new Set(b.paths.map(key)).size===b.paths.length&&b.pathsSha256===hash(Buffer.concat(b.paths.map(p=>enc({path:p})))),'BASELINE');
    check(qpc(b.beforeQpc)>=qpc(descriptor.armedQpc)&&qpc(b.beforeQpc)<=qpc(b.throughQpc)&&time(b.beforeQpc).low>=0&&time(b.throughQpc).high<=clock.now(),'BASELINE_TIME');
    const modules=b.paths.map(p=>path(p,identity.role,'native'));
    for(const p of modules)read(p);
    for(const p of pins.values())if(p.kind==='native'&&p.required===true&&p.roles.includes(identity.role))check(modules.some(x=>key(x.path)===key(p.path)),'MISSING_NATIVE_MODULE');
    row.baseline=structuredClone(b);row.baselineKind='live-process-baseline';charge(b);
    return {ready:true,baselineKind:'live-process-baseline',nativePending:true,complete:false};
   }catch(e){fail(e);throw e;}
  },
  async checkpoint(imageId,stage,{deadlineParentMs,threadProbe=null,loader=null}){
   active();
   const row=images.get(imageId),identity=row?.identity;
   check(row?.baseline,'BASELINE_REQUIRED');
   const stages=ephemeral.includes(identity.role)?['image-start','image-end']:['before-exposure','after-drain'];
   check(stages[row.observations.length]===stage,'STAGE_ORDER');
   const requestParentMs=clock.now();
   check(time(row.baseline.throughQpc).high<=requestParentMs,'BASELINE_BEFORE_CHECKPOINT');
   const observation={stage,requestParentMs,completedParentMs:null,modules:[],nativeThread:null};
   try{
    if(nodeRoles.includes(identity.role)){
     check(typeof threadProbe?.request==='function'&&typeof loader?.request==='function','NODE_SOURCES');
     const evidence=await bounded(threadProbe.request({deadlineParentMs}),deadlineParentMs,'thread-channel');active();
     const thread=inspectRuntimeThreadEvidenceV1(evidence,{identity,context,native:!brand.testOnly}),p=thread.proof;
     check(p.frequency===String(descriptor.mapping.frequency)&&time(p.beforeQpc).low>=thread.requestParentMs&&time(p.throughQpc).high<=thread.receivedParentMs&&thread.requestParentMs>=requestParentMs,'THREAD_CLOCK');
     const held=await bounded(observer.runtimeThread({proof:p,deadlineParentMs}),deadlineParentMs,'held-thread');active();
     fields(held,['pid','creationToken','osThreadId','threadCreationToken','challenge','beforeQpc','throughQpc','heldAlive']);
     check(held.pid===p.pid&&held.creationToken===p.creationToken&&held.osThreadId===p.osThreadId&&held.threadCreationToken===p.threadCreationToken&&held.challenge===p.challenge&&held.heldAlive===true&&qpc(held.beforeQpc)>=qpc(p.throughQpc)&&qpc(held.beforeQpc)<=qpc(held.throughQpc)&&time(held.throughQpc).high<=clock.now(),'HELD_THREAD');
     if(row.thread)check(row.thread.osThreadId===p.osThreadId&&row.thread.threadCreationToken===p.threadCreationToken,'THREAD_CHANGED');
     for(const other of images.values())if(other!==row&&other.thread)check(other.thread.osThreadId!==p.osThreadId,'THREAD_ALIAS');
     row.thread=structuredClone(p);observation.nativeThread={channel:thread,held};
     const js=await bounded(loader.request('snapshot',{},{deadlineParentMs}),deadlineParentMs,'loader');active();
     check(js.complete===true&&js.entryObserved===true&&Array.isArray(js.issues)&&js.issues.length===0&&same(js.identity,identity)&&Array.isArray(js.loadedPaths)&&Array.isArray(js.packagePaths)&&js.loadedPaths.length>0&&js.loadedPaths.length<=2048&&js.packagePaths.length<=2048,'LOADER');
     for(const [kind,paths]of [['js',js.loadedPaths],['package',js.packagePaths]])for(const name of paths){const pin=path(name,identity.role,kind);read(pin);observation.modules.push(pin.path);}
     for(const pin of pins.values())if(pin.kind!=='native'&&pin.required===true&&pin.roles.includes(identity.role))check(observation.modules.some(x=>key(x)===key(pin.path)),'MISSING_JS_MODULE');
    }
    observation.completedParentMs=clock.now();check(observation.completedParentMs<deadlineParentMs,'CHECKPOINT_DEADLINE');
    charge(observation);row.observations.push(observation);
    return {ready:true,nativePending:true,complete:false};
   }catch(e){fail(e);throw e;}
  },
  registerHeldDescendants({ledger,plan,policy,graph,cutoffParentMs}){
   active();const held=inspectHeldDescendantLedgerV1(ledger,{plan,policy,cutoffParentMs}),g=inspectCoverageGraphV2(graph,policy);
   check(sameContext(held.context,context)&&clock.now()<cutoffParentMs,'HELD_SCOPE');
   for(const proof of held.rows){
    const n=g.lifetimes.find(x=>x.identity.pid===proof.identity.pid&&x.identity.creationFileTime===proof.identity.creationFileTime);check(n,'HELD_GRAPH');
    const existing=[...images.values()].find(x=>x.identity.pid===proof.identity.pid&&x.identity.creationToken===proof.identity.creationFileTime);
    if(existing){check(existing.identity.role==='postgres'&&n.role==='postgres','HELD_ALIAS');continue;}
    const role=n.role==='postgres-descendant'?'postgres-descendant':'native-control',identity={imageId:'desc-'+proof.identity.nonce,role,pid:proof.identity.pid,threadId:0,creationToken:proof.identity.creationFileTime,nonce:proof.identity.nonce,scopeToken:context.scopeToken};
    check(!images.has(identity.imageId)&&images.size<1024&&proof.heldProcess===true&&proof.heldImage===true&&proof.exited===true,'HELD_REGISTRATION');
    const pin=path(proof.imagePath,role,'native');check(pin.sha256===proof.identity.imageSha256&&pin.bytes===proof.imageBytes,'HELD_IMAGE_PIN');read(pin);
    const makePoint=(stage,tick)=>({stage,origin:'retained-native-held-proof',requestParentMs:time(tick).low,completedParentMs:time(tick).high,modules:[],nativeThread:null});
    const row={identity,baselineKind:HELD_EXEC_BASELINE,baseline:{baselineKind:HELD_EXEC_BASELINE,pid:identity.pid,creationToken:identity.creationToken,beforeQpc:descriptor.armedQpc,throughQpc:descriptor.armedQpc,pathCount:1,pathsSha256:hash(enc({path:pin.path})),historyComplete:false,paths:[pin.path]},observations:[makePoint('retained-open',proof.openedQpc),makePoint('retained-exit-check',proof.checkedQpc)],thread:null,heldProof:structuredClone(proof)};
    charge(row);images.set(identity.imageId,row);
   }
   return {metadataConsistent:true,complete:false,physicalQualified:false};
  },
  finalize({deadlineParentMs,exposureStartParentMs,exposureEndParentMs}){
   if(closing){check(cutoff===deadlineParentMs,'CUTOFF_RESET');return closing;}
   cutoff=deadlineParentMs;
   closing=Promise.resolve().then(async()=>{
    let close=null;
    try{
     close=await bounded(observer.close({deadlineParentMs}),deadlineParentMs,'source-close');
     check(close.evidenceConsistent===true,'SOURCE_INCOMPLETE');
     const state=observer.snapshot(),proof=state.proof,records=observer.records();
     check(time(proof.completedQpc).high<=clock.now()&&qpc(proof.completedQpc)<qpc(observer.toQpc(deadlineParentMs)),'SEAL_TIME');
     check(Number.isFinite(exposureStartParentMs)&&exposureStartParentMs>=0&&Number.isFinite(exposureEndParentMs)&&exposureEndParentMs>=exposureStartParentMs&&time(proof.completedQpc).low>=exposureEndParentMs,'EXPOSURE_WINDOW');
     const required=brand.testOnly?(trust.testRequiredRoles??['parent']):['parent','sql-worker','resource-worker','postgres','broker','native-observer'];
     for(const role of required)check([...images.values()].filter(x=>x.identity.role===role).length===1,'REQUIRED_IMAGE');
     for(const r of records)check([...images.values()].some(x=>x.identity.pid===r.pid&&x.identity.creationToken===r.creationFileTime)&&qpc(r.qpc)+qpc(r.uncertaintyQpc)<=qpc(proof.completedQpc),'UNBOUND_RECORD');
     for(const row of images.values()){
      check(row.baseline&&row.observations.length===2,'MISSING_CHECKPOINT');
      const identity=row.identity,isHeldExec=row.baselineKind===HELD_EXEC_BASELINE;
      const events=records.filter(r=>r.pid===identity.pid&&r.creationFileTime===identity.creationToken);
      const native=new Map(row.baseline.paths.map(p=>{const pin=path(p,identity.role,'native');return [key(pin.path),pin];}));
      const ordered=[...events].sort((a,b)=>qpc(a.qpc)<qpc(b.qpc)?-1:qpc(a.qpc)>qpc(b.qpc)?1:0);
      let alive=nodeRoles.includes(identity.role)||identity.role==='native-observer',born=false,exited=false;
      for(const event of ordered){
       const low=qpc(event.qpc)-qpc(event.uncertaintyQpc),high=qpc(event.qpc)+qpc(event.uncertaintyQpc);
       check(low>=0n&&!exited,'EVENT_TIME');
       if(event.kind==='start'){
        check(!born,'DUPLICATE_BIRTH');born=true;alive=true;
        if(isHeldExec)check(low>=qpc(descriptor.armedQpc),'PREARMED_BEFORE_BIRTH');
        else check(high<=qpc(row.baseline.beforeQpc),'BASELINE_BEFORE_BIRTH');
       }else{
        check(alive,'MISSING_BIRTH');
        if(event.kind==='exit'){exited=true;alive=false;}
       }
       if(['module','unload'].includes(event.kind)){
        if(isHeldExec)check(low>=qpc(descriptor.armedQpc),'PREARMED_MODULE_TIME');
        else check(high<qpc(row.baseline.beforeQpc)||low>qpc(row.baseline.throughQpc),'BASELINE_RACE');
        const pin=path(event.imagePath,identity.role,'native');
        native.set(key(pin.path),pin);
       }
      }
      if(!nodeRoles.includes(identity.role)&&identity.role!=='native-observer')check(born,'MISSING_BIRTH');
      if(ephemeral.includes(identity.role))check(exited,'MISSING_EXIT');
      for(const pin of native.values())read(pin);
      if(isHeldExec){
       for(const pin of pins.values())if(pin.kind==='native'&&pin.required===true&&pin.roles.includes(identity.role==='postgres-descendant'?'postgres':identity.role))check(native.has(key(pin.path)),'MISSING_NATIVE_MODULE');
      }
      for(const point of row.observations){
       check(point.stage!=='before-exposure'||point.completedParentMs<=exposureStartParentMs,'PRE_EXPOSURE');
       check(point.stage!=='after-drain'||point.requestParentMs>=exposureEndParentMs,'POST_EXPOSURE');
       const pointPaths=new Set(row.baseline.paths.map(p=>path(p,identity.role,'native').path));
       for(const event of events){
        const t=time(event.qpc),u=Number(qpc(event.uncertaintyQpc))*1000/descriptor.mapping.frequency;
        if(!isHeldExec)check(!(t.low-u<=point.requestParentMs&&t.high+u>point.requestParentMs),'BOUNDARY_UNCERTAINTY');
        if(['module','unload'].includes(event.kind)&&t.high+u<=point.requestParentMs)pointPaths.add(path(event.imagePath,identity.role,'native').path);
       }
       point.nativePaths=[...pointPaths];
      }
     }
    }catch(e){fail(e);}
    const metadataConsistent=faults.length===0&&sources.every(x=>x.state==='fulfilled'&&!x.late);
    const payload={format:'pgcpu1-typed-runtime-evidence-v2',context,sourceSha256:descriptor.sourceSha256,images:[...images.values()],reads,sources,faults,sourceClose:close,rawObserver:observer.raw(),metadataConsistent,complete:false,physicalQualified:false};
    let evidenceBytes=Buffer.from(JSON.stringify(payload)+'\n');
    if(evidenceBytes.length>16777216){
     fail('PGCPU1_TYPED_RUNTIME_FINAL_BUDGET');
     evidenceBytes=enc({format:'pgcpu1-typed-runtime-over-budget-v1',context,fullEvidenceSha256:hash(evidenceBytes),rawRetainedInObserver:true,faults,metadataConsistent:false,complete:false,physicalQualified:false});
    }
    final={metadataConsistent:metadataConsistent&&faults.length===0,savedEvidenceConsistent:metadataConsistent&&faults.length===0,evidenceBytes,evidenceSha256:hash(evidenceBytes),complete:false,physicalQualified:false,faults:[...faults]};
    return {...structuredClone(final),evidenceBytes:Buffer.from(evidenceBytes)};
   });
   return closing;
  },
  raw(){return observer.raw();},
  snapshot(){return {images:structuredClone([...images.values()]),faults:[...faults],sources:structuredClone(sources),bytes,readBytes,cutoffParentMs:cutoff,finalized:!!final,physicalQualified:false};}
 });
 return api;
}
