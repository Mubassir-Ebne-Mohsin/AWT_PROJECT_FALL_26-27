/** In-memory offline fixture for the R1/R2 corrected stack (V6 native / V7 pipe-provider-lifecycle /
 * V4 bridge-session-capture / V3 parent-entry / V2 observed real transport + worker).
 * Uses the ACTUAL frozen PgCpu1MessageTransport V1 over real in-memory EventEmitter ports,
 * and exercises the FULL ordered pgctl-stop acquisition, TDH, Job, and bootstrap-evidence lifecycle.
 * Zero native compilation, zero native execution, zero real Workers, zero PostgreSQL. */
import {readFileSync} from 'node:fs';
import {EventEmitter} from 'node:events';
import {encodeAcquisitionDto as enc,acquisitionHash as sha,inspectAcquisitionPlan} from '../../lib/pgcpu1-acquisition-plan-v1.mjs';
import {createObserverRpcForTestV3} from '../../lib/pgcpu1-private-observer-rpc-v3.mjs';
import {createOwnedParentBootstrapForTestV3} from '../../lib/pgcpu1-owned-parent-bootstrap-v3.mjs';
import {createRuntimeThreadClientForTestV1} from '../../lib/pgcpu1-runtime-thread-channel-v1.mjs';
import {metadata,catalogData} from '../pgcpu1-observer-rpc-v2/base-fixture.mjs';
import {PGCPU1_SETTINGS,PGCPU1_CHECKSUM,pgCpu1Hash} from '../../lib/pgcpu1-spec-v1.mjs';
import {bindPgCpu1SourceClosure} from '../../lib/pgcpu1-source-closure-v1.mjs';
import {PgCpu1MessageTransport} from '../../lib/pgcpu1-message-transport-v1.mjs';

const normalStopMod=await import(process.env.TYPED_HOST_V3_NORMAL_STOP_URL??'../../lib/pgcpu1-normal-stop-profile-v1.mjs');
const pipeMod=await import(process.env.TYPED_HOST_V3_PIPE_URL??'../../lib/pgcpu1-acquisition-private-pipe-v7.mjs');
const providerMod=await import(process.env.TYPED_HOST_V3_PROVIDER_URL??'../../lib/pgcpu1-acquisition-host-provider-v7.mjs');
const captureMod=await import(process.env.TYPED_HOST_V3_CAPTURE_URL??'../../lib/pgcpu1-coverage-capture-v4.mjs');
const lifecycleMod=await import(process.env.TYPED_HOST_V3_LIFECYCLE_URL??'../../lib/pgcpu1-coverage-provider-lifecycle-v7.mjs');
const bridgeMod=await import(process.env.TYPED_HOST_V3_BRIDGE_URL??'../../lib/pgcpu1-observer-provider-bridge-v4.mjs');
const transportMod=await import(process.env.TYPED_HOST_V3_TRANSPORT_URL??'../../lib/pgcpu1-message-transport-v2.mjs');
const workerMod=await import(process.env.TYPED_HOST_V3_WORKER_URL??'../../lib/pgcpu1-typed-runtime-worker-v2.mjs');
const sessionMod=await import(process.env.TYPED_HOST_V3_SESSION_URL??'../../lib/pgcpu1-typed-campaign-session-v4.mjs');
const entryMod=await import(process.env.TYPED_HOST_V3_ENTRY_URL??'../../lib/pgcpu1-typed-parent-entry-v3.mjs');
const resultMod=await import(process.env.TYPED_HOST_V3_RESULT_URL??'../../lib/pgcpu1-typed-campaign-result-v3.mjs');
const cellMod=await import(process.env.TYPED_HOST_V3_CELL_URL??'../../lib/pgcpu1-typed-campaign-cell-v4.mjs');
const campaignMod=await import(process.env.TYPED_HOST_V3_CAMPAIGN_URL??'../../lib/pgcpu1-observed-campaign-v5.mjs');
const ownerMod=await import('../../lib/pgcpu1-typed-ownership-v2.mjs');
const coordMod=await import('../../lib/pgcpu1-observed-coordinator-v3.mjs');
const savedMod=await import('../../lib/pgcpu1-saved-cell-verifier-v2.mjs');

export {
 normalStopMod,pipeMod,providerMod,captureMod,lifecycleMod,bridgeMod,
 transportMod,workerMod,sessionMod,entryMod,resultMod,cellMod,campaignMod,
 ownerMod,coordMod,savedMod,PgCpu1MessageTransport
};

export const PROPOSAL_BYTES=readFileSync(new URL('../../pgcpu1-acquisition.v1.proposed.json',import.meta.url));
export const REVISION_BYTES=readFileSync(new URL('../../pgcpu1-preparation-coverage.v2.proposed.json',import.meta.url));
export const CHRONOLOGY_BYTES=readFileSync(new URL('../../pgcpu1-bootstrap-chronology.v3.proposed.json',import.meta.url));
export const CHRONOLOGY_SHA256=sha(CHRONOLOGY_BYTES);
export const MODULE_BYTES=Buffer.from('offline-pinned-native-image-bytes-v3');
export const JS_BYTES=Buffer.from('offline-pinned-js-entry-bytes-v3');
export const CORE_DLL_BYTES=Buffer.from('offline-pinned-core-dll-bytes-v3');
export const H_MODULE=sha(MODULE_BYTES);
export const H_CORE=sha(CORE_DLL_BYTES);
export const H_JS=sha(JS_BYTES);
export const H_PKG='c'.repeat(64);
export const H_BUILD='e'.repeat(64);

const u32=n=>{const b=Buffer.alloc(4);b.writeUInt32LE(n);return [b.toString('hex')];};
const u64=n=>{const b=Buffer.alloc(8);b.writeBigUInt64LE(BigInt(n));return [b.toString('hex')];};
const utf=s=>[Buffer.from(s+'\0','utf16le').toString('hex')];

export function makeFakeClock(){
 let now=0,serial=0;
 const timers=new Map();
 const clock={
  now:()=>now,
  setTimer(fn,ms){const id=++serial;timers.set(id,{fn,at:now+Math.max(0,ms)});return id;},
  clearTimer(id){timers.delete(id);},
  advance(ms){
   now+=ms;
   for(const [id,t] of [...timers].sort((a,b)=>a[1].at-b[1].at)){
    if(t.at<=now&&timers.has(id)){timers.delete(id);t.fn();}
   }
  },
  async runUntil(limitMs,stepMs=250,isDone=()=>false){
   for(let i=0;i<120;i++)await Promise.resolve();
   let steps=0;
   while(now<limitMs&&!isDone()&&++steps<5000){
    let next=null;
    for(const t of timers.values())if(next===null||t.at<next)next=t.at;
    if(next===null){for(let i=0;i<120;i++)await Promise.resolve();if(isDone()||timers.size===0)break;continue;}
    const delta=next<=now?0:Math.min(Math.min(limitMs,next)-now,stepMs);
    clock.advance(delta);
    for(let i=0;i<120;i++)await Promise.resolve();
    if(delta===0&&!isDone()){clock.advance(1);for(let i=0;i<120;i++)await Promise.resolve();}
   }
  },
  get pendingTimers(){return timers.size;}
 };
 return clock;
}

export function makeSourceClosure(){
 const nodeBytes=Buffer.from('offline-node-binary-placeholder-v3');
 const helperBytes=MODULE_BYTES;
 const realNodeSha=pgCpu1Hash(nodeBytes);
 const runtime={version:'v24.14.1',platform:'win32',arch:'x64',nodeSha256:realNodeSha,helperSha256:H_MODULE};
 const files=[
  {path:'node.exe',sha256:realNodeSha,kind:'binary',dependencies:[]},
  {path:'C:/tools/power-helper.exe',sha256:H_MODULE,kind:'binary',dependencies:[]},
  ...Array.from({length:6},(_,i)=>({path:`lib/mod-${i}.mjs`,sha256:pgCpu1Hash(Buffer.from(`// mod ${i}`)),kind:'source',dependencies:[]}))
 ];
 const manifestObj={format:'pgcpu1-source-closure-v1',runtime,roots:files.map(f=>f.path),files};
 const manifestBytes=Buffer.from(JSON.stringify(manifestObj)+'\n');
 const expectedSha256=pgCpu1Hash(manifestBytes);
 const bytesMap=new Map([['node.exe',nodeBytes],['C:/tools/power-helper.exe',helperBytes],...Array.from({length:6},(_,i)=>[`lib/mod-${i}.mjs`,Buffer.from(`// mod ${i}`)])]);
 return bindPgCpu1SourceClosure({manifestBytes,expectedSha256,readBytes:p=>bytesMap.get(p),extractDependencies:()=>[],runtime});
}

/** Creates an in-memory MessagePort pair using EventEmitter supporting sync, async, or never close modes. */
export function createInMemoryPortPair({clock,closeMode='sync',asyncCloseDelayMs=5}={}){
 const p1=new EventEmitter(),p2=new EventEmitter();
 let c1=false,c2=false;
 const emitClose=(target,isClosedSetter)=>{
  if(closeMode==='never')return;
  if(closeMode==='async'&&clock){
   clock.setTimer(()=>{if(!isClosedSetter()){isClosedSetter(true);target.emit('close');}},asyncCloseDelayMs);
  }else{
   if(!isClosedSetter()){isClosedSetter(true);target.emit('close');}
  }
 };
 p1.start=()=>{};p2.start=()=>{};
 p1.postMessage=msg=>{if(!c1&&!c2)queueMicrotask(()=>{if(!c2)p2.emit('message',structuredClone(msg));});};
 p2.postMessage=msg=>{if(!c1&&!c2)queueMicrotask(()=>{if(!c1)p1.emit('message',structuredClone(msg));});};
 p1.close=()=>{emitClose(p1,v=>{if(v!==undefined)c1=v;return c1;});};
 p2.close=()=>{emitClose(p2,v=>{if(v!==undefined)c2=v;return c2;});};
 return {port1:p1,port2:p2,forcePeerClose(){if(!c1){c1=true;p1.emit('close');}}};
}

export function createTypedHostV3Fixture(options={}){
 const clock=makeFakeClock();
 const sourceBinding=makeSourceClosure();
 const context={
  runId:'typed-host-v3-run-1',
  cellId:'cell-1',
  generation:'gen-1',
  scopeToken:'a'.repeat(32),
  sessionId:'12345678-1234-1234-1234-123456789abc',
  parentDomain:'parent-clock-1',
  binarySha256:sourceBinding.runtime.nodeSha256
 };
 const acqContext={runId:context.runId,cellId:context.cellId,generation:context.generation,scopeToken:context.scopeToken,sessionId:context.sessionId};
 const hostNonce='0123456789abcdef0123456789abcdef';
 const observerNonce='e'.repeat(64);
 const broker={
  pid:5000,creationFileTime:'130000000000005000',nonce:hostNonce,
  imageSha256:H_MODULE,imageFileId:'vol1:0000000000005000',
  containerId:'acquisition-host-'+hostNonce,handleLeaseId:'host-'+hostNonce
 };
 const postmasterIdentity={
  pid:5200,creationFileTime:'130000000000005200',nonce:'11111111111111111111111111111111',
  imageSha256:options.badPostgresSha?'9'.repeat(64):H_MODULE,
  imageFileId:options.badPostgresFileId?'vol1:wrong':'vol1:0000000000005200',
  containerId:null,handleLeaseId:'pg-held-5200'
 };
 const profiles=['initdb','pgctl-start','createdb','power-helper','emergency-stop','safety-control'].map((id,idx)=>{
  const image='C:/'+(id==='emergency-stop'?'owned/':'tools/')+id+'.exe';
  const commandLine='"'+image+'" --fixed-offline-test';
  const environmentBlock='SystemRoot=C:\\Windows\0\0';
  return {
   id,image,commandLine,
   commandSha256:sha(Buffer.from(commandLine,'utf8')),
   environmentBlock,
   environmentSha256:sha(Buffer.from(environmentBlock,'utf16le')),
   directory:'C:/owned',
   imageSha256:H_MODULE,
   imageFileId:'vol1:000000000000100'+idx,
   imageBytes:String(MODULE_BYTES.length),
   dependenciesSha256:H_MODULE
  };
 });
 const normalStop=normalStopMod.buildNormalStopProfileV1({
  pgctlStartProfile:profiles.find(x=>x.id==='pgctl-start'),
  dataDir:'C:/owned/data',
  timeoutSeconds:2
 });
 const catalogObj=catalogData();
 catalogObj.buildSha256=H_BUILD;
 for(const [eventId,kind,keep] of [[2,'exit',['pid','creationFileTime']],[3,'module',['pid','creationFileTime','imagePath']],[4,'unload',['pid','creationFileTime','imagePath']]]){
  catalogObj.entries.push({...structuredClone(catalogObj.entries[0]),eventId,kind,parentBinding:'not-applicable',properties:catalogObj.entries[0].properties.filter(x=>keep.includes(x.field))});
 }
 const catalogBytes=enc(catalogObj),catalogSha256=sha(catalogBytes);
 const expectedMarker=providerMod.computePgCpu1OwnershipMarkerV1({context:acqContext,clusterKey:'pg-typed-1',dataDir:'C:/owned/data',port:55470});
 const markerSha=options.planBadMarkerSha?'0'.repeat(64):expectedMarker.sha256;
 const configData={
  format:'pgcpu1-typed-parent-configuration-v1',
  packageSha256:H_PKG,schemaSha256:catalogSha256,ownedRoot:'C:/owned',
  postgresImage:{path:'C:/tools/postgres.exe',sha256:H_MODULE,bytes:MODULE_BYTES.length,imageFileId:'vol1:0000000000005200'},
  cluster:{key:'pg-typed-1',dataDir:'C:/owned/data',markerSha256:markerSha},
  coverage:{trafficStartQpc:'100000000',buildSha256:H_BUILD,catalogSha256,preparationRules:[]}
 };
 const binding=entryMod.bindTypedPgCpu1AcquisitionForTestV3({
  kind:'offline-test',
  startup:{broker,complete:false,nativePending:true},
  profiles,
  normalStop,
  context:acqContext,
  configurationBytes:enc(configData),
  proposalBytes:PROPOSAL_BYTES,
  revisionBytes:REVISION_BYTES
 });
 const p=inspectAcquisitionPlan(binding.plan);
 const nsContract=normalStopMod.inspectNormalStopContractV1(binding.normalStop,binding.plan);

 // Shared state between fake observer and fake AcquisitionV6 host (with real Registry handle-disposal tracking!)
 const frames=[],baselineCalls=[],pipeRequests=[],observerRequests=[],leases=new Map(),registry=[];
 let pidSeq=5300,leaseSeq=0,observer,pipe,normalFenced=false,cutoffLockedQpc=null,pgctlLaunchKey=null,pgAdopted=false,pgStopped=false,postmasterExitQpc=null,commandsFencedQpc=null;
 const markerDisk={bytes:null,fileId:'vol1:0000000000009001'};
 const qpcNow=()=>String(Math.max(1,Math.floor(clock.now())));

 function pushFrame(kind,pid,birth,extra={}){
  const entry=catalogObj.entries.find(x=>x.kind===kind);
  const props={TestPid:u32(pid),TestBirth:u64(birth)};
  if(kind==='start'){
   props.TestParent=u32(extra.parentPid??broker.pid);
   props.TestParentBirth=u64(extra.parentBirth??broker.creationFileTime);
   props.TestImage=utf(extra.imagePath);
   props.TestCommand=utf(extra.commandLine??extra.imagePath);
  }else if(kind==='module'){
   props.TestImage=utf(extra.imagePath);
  }
  const f={
   format:'pgcpu1-tdh-unbound-frame-v3',
   catalogSha256,
   sequence:frames.length+1,
   header:{provider:entry.provider,eventId:entry.eventId,version:entry.version,opcode:entry.opcode,pointerBytes:8,clockType:'QPC',qpc:extra.qpc??qpcNow(),uncertaintyQpc:'0',osThreadId:777},
   metadataHex:[metadata.toString('hex')],
   propertiesHex:props
  };
  frames.push(enc(f));
 }

 function sendObs(id,op,type,data){observer.receive(enc({format:'pgcpu1-observer-rpc-v3',context:acqContext,nonce:observerNonce,id,op,type,data}));}
 function sendFrameParts(m,items,after){
  for(let i=0;i<items.length;i++){
   const b64=items[i].toString('base64'),chunks=b64.match(/.{1,2048}/g);
   for(let part=0;part<chunks.length;part++)sendObs(m.id,m.op,'frame-part',{sequence:after+i+1,part,parts:chunks.length,chunk:chunks[part]});
  }
 }
 const obsIo={
  kind:'offline-test',pid:77,
  send(b){
   const m=JSON.parse(b);observerRequests.push(m);
   if(m.format==='pgcpu1-observer-bootstrap-v3'){
    sendObs(0,'hello','hello',{pid:77,ownerPid:42,ownerBirth:'500',birth:'700',qpc:'0',frequency:'1000',job:{name:'sf-pgcpu1-observer-'+context.sessionId.replaceAll('-',''),pid:77,assignedCount:1,activeProcessLimit:1,killOnClose:true}});
    return;
   }
   const v=m.payload;let data;
   if(m.op==='clock')data={qpc:String(clock.now()),frequency:'1000'};
   else if(m.op==='configure')data={armedQpc:'0',catalogSha256,sessionId:context.sessionId};
   else if(m.op==='arm'){pushFrame('start',broker.pid,broker.creationFileTime,{parentPid:42,parentBirth:'500',imagePath:'C:/tools/broker.exe',commandLine:'broker',qpc:'1'});data={registered:true};}
   else if(m.op==='bind')data={bound:true,policySha256:binding.policy.policySha256};
   else if(m.op==='baseline'){
    baselineCalls.push({pid:Number(v.pid),creationToken:v.creationToken});
    const paths=['C:/runtime/core.dll'];
    for(const path of paths)sendObs(m.id,m.op,'module-path',{path});
    const t=String(clock.now());
    data={pid:Number(v.pid),creationToken:v.creationToken,beforeQpc:t,throughQpc:t,pathCount:paths.length,pathsSha256:sha(Buffer.concat(paths.map(path=>enc({path})))),historyComplete:false};
   }else if(m.op==='thread-check'){
    const t=String(clock.now());
    data={pid:Number(v.pid),creationToken:v.creationToken,osThreadId:Number(v.osThreadId),threadCreationToken:v.threadCreationToken,challenge:v.challenge,beforeQpc:t,throughQpc:t,heldAlive:true};
   }else if(m.op==='drain'){
    const items=frames.slice(v.after,v.after+v.max);sendFrameParts(m,items,v.after);
    data={delivered:items.length,latestSequence:frames.length,sourceInvalid:false,sourceFault:null};
   }else if(m.op==='seal'){
    if(!frames.some(raw=>{const x=JSON.parse(raw);return x.header.eventId===2&&x.propertiesHex.TestPid[0]===u32(broker.pid)[0];})){
     pushFrame('exit',broker.pid,broker.creationFileTime,{qpc:String(Math.max(10,Math.floor(clock.now())-1))});
    }
    sendFrameParts(m,frames.slice(v.after),v.after);
    const completedQpc=String(Math.max(10,Math.floor(clock.now())));
    data={frameCount:frames.length,rawFramesSha256:sha(Buffer.concat(frames)),sourceComplete:true,sourceInvalid:false,sourceFaults:[],controllerStopped:true,consumerEof:true,consumerClosed:true,eventsLost:0,logBuffersLost:0,realtimeBuffersLost:0,bufferEventsLost:0,consumerStatus:0,pendingStartup:false,pendingStop:false,pendingConsumer:false,completedQpc};
   }else if(m.op==='shutdown')data={closed:true};
   else throw Error('Unexpected obs op: '+m.op);
   sendObs(m.id,m.op,'response',data);
  },
  closeWrite(){observer.processExited(0,null);observer.streamsClosed(0,null);}
 };
 observer=createObserverRpcForTestV3({context:acqContext,nonce:observerNonce,ownerPid:42,hostSha256:H_MODULE,catalogBytes,catalogSha256,io:obsIo,clock});

 function sendPipe(id,op,data){pipe.receive(enc({format:'pgcpu1-acquisition-rpc-v1',context:acqContext,nonce:hostNonce,id,op,ok:true,data}));}
 const pipeIo={
  kind:'offline-test',pid:broker.pid,
  send(b){
   const m=JSON.parse(b);pipeRequests.push(m);
   if(m.format==='pgcpu1-acquisition-bootstrap-v1'){
    sendPipe(0,'hello',{broker,ownerPid:42,ownerBirth:'500',qpc:String(clock.now()),frequency:'1000',complete:false,nativePending:true});
    return;
   }
   const v=m.payload;let data;
   if(m.op==='clock')data={qpc:String(clock.now()),frequency:'1000'};
   else if(m.op==='bind')data={planSha256:p.planSha256,normalStopSha256:options.badNormalStopAckHash?'0'.repeat(64):nsContract.normalStopSha256,complete:false,nativePending:true};
   else if(m.op==='prepare-dir'){
    markerDisk.bytes=options.tamperMarkerAt==='prepare'?Buffer.from('tampered-marker-bytes\n'):Buffer.from(expectedMarker.bytes);
    const actualSha=options.badMarkerSha?'0'.repeat(64):sha(markerDisk.bytes);
    data={dataDir:options.badDataDir?'C:/wrong/dir':v.dataDir,ownerSha256:actualSha,markerFileId:markerDisk.fileId,markerBytesSha256:actualSha,ownerMarkerVerified:!options.badMarker&&actualSha===expectedMarker.sha256,portFree:!options.portBusy,observedQpc:qpcNow()};
   }else if(m.op==='create'){
    const pid=++pidSeq,n=++leaseSeq;
    const profileObj=v.profile==='pgctl-stop'?normalStop:profiles.find(x=>x.id===v.profile);
    if(!profileObj)throw Error('UNKNOWN_PROFILE:'+v.profile);
    const id={pid,creationFileTime:String(130000000000000000n+BigInt(pid)),nonce:(n.toString(16).padStart(32,'0')),imageSha256:profileObj.imageSha256,imageFileId:profileObj.imageFileId,containerId:'job-'+n,handleLeaseId:'lease-'+n};
    const slot={launchKey:v.launchKey,profile:v.profile,identity:id,profileObj,createdQpc:String(Math.floor(clock.now())),resumed:false,exited:false,exitCode:0,exitQpc:null,activeProcesses:1,disposed:false};
    leases.set(v.launchKey,slot);
    registry.push(slot);
    if(v.profile==='pgctl-start'){pgctlLaunchKey=v.launchKey;postmasterIdentity.containerId=options.wrongPgContainer?'job-foreign':id.containerId;}
    data={identity:id,parent:broker,creationTimeJobList:true,suspended:true,restrictedInheritance:true,breakaway:false};
   }else if(m.op==='identity'){
    data=leases.get(v.launchKey).identity;
   }else if(m.op==='resume'){
    const slot=leases.get(v.launchKey);slot.resumed=true;
    const baseQpc=Math.floor(clock.now());
    const commitQpc=String(baseQpc);
    slot.birthQpc=commitQpc;
    pushFrame('start',slot.identity.pid,slot.identity.creationFileTime,{parentPid:broker.pid,parentBirth:broker.creationFileTime,imagePath:slot.profileObj.image,commandLine:slot.profileObj.commandLine,qpc:commitQpc});
    if(options.injectUnpinnedDll&&slot.profile===options.injectUnpinnedDll){
     pushFrame('module',slot.identity.pid,slot.identity.creationFileTime,{imagePath:'C:/rogue/unpinned.dll',qpc:String(baseQpc+1)});
    }else{
     pushFrame('module',slot.identity.pid,slot.identity.creationFileTime,{imagePath:'C:/runtime/core.dll',qpc:String(baseQpc+1)});
    }
    if(slot.profile==='pgctl-start'){
     clock.advance(2);
     pushFrame('start',postmasterIdentity.pid,postmasterIdentity.creationFileTime,{parentPid:slot.identity.pid,parentBirth:slot.identity.creationFileTime,imagePath:'C:/tools/postgres.exe',commandLine:'postgres',qpc:String(baseQpc+2)});
     pushFrame('module',postmasterIdentity.pid,postmasterIdentity.creationFileTime,{imagePath:'C:/runtime/core.dll',qpc:String(baseQpc+2)});
     slot.activeProcesses=2;
    }
    if(slot.profile==='pgctl-stop'){
     if(options.hangNormalStopHelper){
      // Helper stays alive until grace cutoff timeout -> fallback TerminateJobObject runs!
      slot.exited=false;slot.activeProcesses=1;
     }else{
      clock.advance(3);
      postmasterExitQpc=String(baseQpc+3);
      if(!options.postmasterAlive){
       pushFrame('exit',postmasterIdentity.pid,postmasterIdentity.creationFileTime,{qpc:postmasterExitQpc});
       const pgStartSlot=leases.get(pgctlLaunchKey);
       if(pgStartSlot)pgStartSlot.activeProcesses=0;
      }
      clock.advance(2);
      slot.exited=true;slot.activeProcesses=0;
      slot.exitCode=options.normalStopExitCode??0;
      slot.exitQpc=String(baseQpc+5);
      pushFrame('exit',slot.identity.pid,slot.identity.creationFileTime,{qpc:slot.exitQpc});
     }
    }else if(slot.profile==='emergency-stop'){
     clock.advance(3);
     postmasterExitQpc=String(baseQpc+3);
     pushFrame('exit',postmasterIdentity.pid,postmasterIdentity.creationFileTime,{qpc:postmasterExitQpc});
     const pgStartSlot=leases.get(pgctlLaunchKey);
     if(pgStartSlot)pgStartSlot.activeProcesses=0;
     clock.advance(2);
     slot.exited=true;slot.activeProcesses=0;
     slot.exitQpc=String(baseQpc+5);
     pushFrame('exit',slot.identity.pid,slot.identity.creationFileTime,{qpc:slot.exitQpc});
    }else{
     clock.advance(3);
     slot.exited=true;
     if(slot.profile!=='pgctl-start')slot.activeProcesses=0;
     slot.exitQpc=String(baseQpc+3);
     pushFrame('exit',slot.identity.pid,slot.identity.creationFileTime,{qpc:slot.exitQpc});
    }
    data={previousSuspendCount:1,commitQpc};
   }else if(m.op==='poll'){
    const slot=leases.get(v.launchKey);
    data={identity:slot.identity,heldHandleSignaled:slot.exited,exitCode:slot.exitCode??0,exitObservedQpc:slot.exitQpc??qpcNow()};
   }else if(m.op==='adopt-postgres'){
    pgAdopted=true;
    const ancestor=leases.get(pgctlLaunchKey).identity;
    const adoptBytes=options.tamperMarkerAt==='adopt'?Buffer.from('tampered-at-adopt\n'):markerDisk.bytes;
    const adoptFileId=options.swapMarkerFileIdAt==='adopt'?'vol1:0000000000009999':markerDisk.fileId;
    data={identity:postmasterIdentity,ancestor,dataDir:'C:/owned/data',ownerSha256:sha(adoptBytes),markerFileId:adoptFileId,database:{host:'127.0.0.1',port:55470,user:'sf_pgcpu1',database:'sf_pgcpu1'},heldDescendantVerified:!options.badPostgres,observedQpc:qpcNow()};
   }else if(m.op==='power-output'){
    const slot=leases.get(v.launchKey);
    const stdout=options.powerStdout??'Online\r\n';
    const stderr=options.powerStderr??'';
    data={identity:slot.identity,stdout,stderr,bytes:Buffer.byteLength(stdout)+Buffer.byteLength(stderr),truncated:Boolean(options.powerTruncated),observedQpc:qpcNow()};
   }else if(m.op==='verify-helper-job'){
    const slot=leases.get(v.launchKey);
    data={identity:slot.identity,rootExited:true,exitCode:0,verified:!options.dirtyHelperJob,activeProcesses:options.dirtyHelperJob?1:0,totalProcesses:1,totalTerminatedProcesses:0,limitViolations:0,remainingPids:options.dirtyHelperJob?[9999]:[],observedQpc:qpcNow()};
   }else if(m.op==='lock-cutoff'){
    cutoffLockedQpc=v.cutoffQpc;
    data={cutoffQpc:v.cutoffQpc,observedQpc:qpcNow(),locked:true};
   }else if(m.op==='fence-normal'){
    normalFenced=true;
    const normal=profiles.find(x=>x.id==='pgctl-start');
    data={normalCapabilityRevoked:true,originalFileUnavailable:Boolean(options.fakeOriginalUnavailable),original:{path:normal.image,sha256:normal.imageSha256,present:true,unchanged:true},fencedQpc:qpcNow(),deniedNormalStopCount:0};
   }else if(m.op==='stop-postgres'){
    pgStopped=true;
    const stopBytes=options.tamperMarkerAt==='stop'?Buffer.from('tampered-at-stop\n'):markerDisk.bytes;
    const stopFileId=options.swapMarkerFileIdAt==='stop'?'vol1:0000000000008888':markerDisk.fileId;
    const markerShaNow=sha(stopBytes);
    const isNormal=v.mode==='normal';
    const stopSlot=isNormal?leases.get(v.normalStopLaunchKey):null;
    if(isNormal&&(!stopSlot||stopSlot.profile!=='pgctl-stop'))throw Error('PGCPU1_HOST_NORMAL_STOP_LEASE_MISSING');
    let fallbackUsed=Boolean(options.fallbackJobTerminated);
    if(isNormal&&stopSlot&&!stopSlot.exited){
     fallbackUsed=true;
     stopSlot.exited=true;stopSlot.activeProcesses=0;
     stopSlot.exitQpc=qpcNow();
     pushFrame('exit',stopSlot.identity.pid,stopSlot.identity.creationFileTime,{qpc:stopSlot.exitQpc});
    }
    const pgStartSlot=leases.get(pgctlLaunchKey);
    if(pgStartSlot&&pgStartSlot.activeProcesses>0&&!options.postmasterAlive){
     fallbackUsed=true;
     pgStartSlot.activeProcesses=0;
     postmasterExitQpc=qpcNow();
     pushFrame('exit',postmasterIdentity.pid,postmasterIdentity.creationFileTime,{qpc:postmasterExitQpc});
    }
    if(options.simulateBugDisposeNormalStopEarly&&stopSlot){
     // Deliberately simulates the R1 bug where stopLease is disposed while still in Registry!
     stopSlot.disposed=true;
    }
    const normalInvoked=isNormal&&!options.skipNormalShutdown;
    const normalCode=isNormal?(stopSlot.exitCode??0):null;
    const normalClean=isNormal?(normalInvoked&&normalCode===0):!normalInvoked;
    const computedStopped=normalClean&&!fallbackUsed&&!options.pidFileRemains&&!options.listenerRemains&&!options.postmasterAlive&&markerShaNow===expectedMarker.sha256&&stopFileId===markerDisk.fileId;
    data={
     mode:v.mode,
     normalShutdownInvoked:normalInvoked,
     normalShutdownExitCode:normalCode,
     normalStopLaunchKey:isNormal?v.normalStopLaunchKey:null,
     normalStopIdentity:isNormal?stopSlot.identity:null,
     fallbackJobTerminated:fallbackUsed,
     markerVerified:markerShaNow===expectedMarker.sha256&&stopFileId===markerDisk.fileId,
     markerFileId:stopFileId,
     ownerSha256:markerShaNow,
     stopped:options.forceStoppedTrue?true:computedStopped,
     pidFileAbsent:!options.pidFileRemains,
     listenerAbsent:!options.listenerRemains,
     postmasterExited:!options.postmasterAlive,
     observedQpc:qpcNow()
    };
   }else if(m.op==='fence'){
    clock.advance(1);
    commandsFencedQpc=qpcNow();
    data={commandsFencedQpc};
   }else if(m.op==='terminate'){
    const slot=leases.get(v.launchKey);
    if(slot.disposed)throw Error('PGCPU1_LAUNCH_CLEANUP_HANDLE_CLOSED');
    slot.activeProcesses=0;
    data={empty:true};
   }else if(m.op==='job-evidence'){
    const slot=leases.get(v.launchKey);
    if(slot.disposed)throw Error('PGCPU1_LAUNCH_LIMIT_EVIDENCE_HANDLE_CLOSED');
    clock.advance(1);
    const beforeQpc=slot.createdQpc;
    const afterQpc=String(Math.max(Number(slot.exitQpc??0)+1,Math.floor(clock.now())));
    data={
     format:'pgcpu1-job-evidence-native-v2',
     policySha256:binding.policy.policySha256,
     containerId:slot.identity.containerId,
     history:{
      format:'pgcpu1-job-limit-history-v2',policySha256:binding.policy.policySha256,containerId:slot.identity.containerId,
      setCalls:[{qpc:beforeQpc,flags:8200,activeProcessLimit:1024}],
      before:{qpc:beforeQpc,flags:8200,activeProcessLimit:1024},
      after:{qpc:afterQpc,flags:8200,activeProcessLimit:1024}
     },
     accounting:{containerId:slot.identity.containerId,totalProcesses:slot.profile==='pgctl-start'?2:1,activeProcesses:slot.activeProcesses,totalTerminatedProcesses:0},
     beforeCreationQpc:beforeQpc,accountingQpc:afterQpc,limitEvidencePending:true,complete:false,nativePending:true
    };
   }else if(m.op==='bootstrap-evidence'){
    // Mirrors native private-host-v6.cs: iterates EVERY Registry entry and calls Accounting() requiring !closed!
    for(const entry of registry){
     if(entry.disposed)throw Error('PGCPU1_LAUNCH_JOB_HANDLE');
     if(entry.activeProcesses!==0)throw Error('PGCPU1_HOST_CHILD_NOT_EMPTY');
    }
    clock.advance(1);
    const at=String(Math.max(10,Math.floor(clock.now())));
    data={
     admission:{
      format:'pgcpu1-bootstrap-admission-v3',chronologySha256:CHRONOLOGY_SHA256,
      policySha256:binding.policy.policySha256,context:acqContext,planSha256:p.planSha256,
      identity:broker,containerId:broker.containerId,clockType:'QPC',
      assignmentStartQpc:'1',assignmentEndQpc:'2',
      firstSnapshot:{startedQpc:'2',completedQpc:'3',totalProcesses:1,activeProcesses:1,totalTerminatedProcesses:0}
     },
     job:{
      format:'pgcpu1-job-evidence-native-v2',policySha256:binding.policy.policySha256,containerId:broker.containerId,
      history:{
       format:'pgcpu1-job-limit-history-v2',policySha256:binding.policy.policySha256,containerId:broker.containerId,
       setCalls:[{qpc:'1',flags:8200,activeProcessLimit:1025}],
       before:{qpc:'1',flags:8200,activeProcessLimit:1025},
       after:{qpc:at,flags:8200,activeProcessLimit:1025}
      },
      accounting:{containerId:broker.containerId,totalProcesses:registry.length+2,activeProcesses:1,totalTerminatedProcesses:0},
      beforeCreationQpc:'1',accountingQpc:at,limitEvidencePending:true,complete:false,nativePending:true
     },
     commandsFencedQpc:commandsFencedQpc??at,outerInspectionComplete:true,unknownOuterJobs:0
    };
   }else if(m.op==='release'){
    const slot=leases.get(v.launchKey);
    slot.disposed=true;
    data={handlesClosed:true,faults:[]};
   }else if(m.op==='shutdown'){
    for(const entry of registry)entry.disposed=true;
    clock.advance(2);
    data={handlesClosed:true};
   }else throw Error('Unexpected pipe op: '+m.op);
   sendPipe(m.id,m.op,data);
  },
  closeWrite(){pipe.processExited(0,null);pipe.streamsClosed(0,null);}
 };
 pipe=pipeMod.createAcquisitionPipeForTestV7({context:acqContext,nonce:hostNonce,ownerPid:42,ownerBirth:'500',hostSha256:H_MODULE,hostFileId:broker.imageFileId,clock,io:pipeIo});

 const trust={
  sourceSha256:H_MODULE,
  testRequiredRoles:['parent','sql-worker','resource-worker','postgres','broker','native-observer'],
  modules:[
   {path:'C:/runtime/core.dll',sha256:H_CORE,bytes:CORE_DLL_BYTES.length,kind:'native',roles:['parent','sql-worker','resource-worker','postgres','broker','native-observer','native-control','emergency-control','power-helper'],required:true},
   {path:'C:/app/entry.mjs',sha256:H_JS,bytes:JS_BYTES.length,kind:'js',roles:['parent','sql-worker','resource-worker'],required:true},
   ...profiles.map(pr=>({path:pr.image,sha256:pr.imageSha256,bytes:MODULE_BYTES.length,kind:'native',roles:[pr.id==='power-helper'?'power-helper':(pr.id==='emergency-stop'?'emergency-control':'native-control')],required:false})),
   {path:'C:/tools/postgres.exe',sha256:H_MODULE,bytes:MODULE_BYTES.length,kind:'native',roles:['postgres'],required:false}
  ],
  nativePathAliases:[]
 };
 const readPinned=pin=>{
  if(pin.path==='C:/runtime/core.dll')return CORE_DLL_BYTES;
  if(pin.path==='C:/app/entry.mjs')return JS_BYTES;
  return MODULE_BYTES;
 };

 function makeProbe(i,osThreadId){
  const port=new EventEmitter();port.kind='offline-test';port.start=()=>{};port.close=()=>port.emit('close');
  port.postMessage=m=>{
   queueMicrotask(()=>port.emit('message',{format:'pgcpu1-runtime-thread-reply-v1',context:acqContext,identity:i,id:m.id,challenge:m.challenge,proof:{format:'pgcpu1-worker-native-thread-v1',challenge:m.challenge,pid:i.pid,creationToken:i.creationToken,osThreadId:osThreadId??(i.threadId+700),threadCreationToken:String(9000+(osThreadId??i.threadId)),beforeQpc:String(clock.now()),throughQpc:String(clock.now()),frequency:'1000'}}));
  };
  return createRuntimeThreadClientForTestV1({testOnly:true,port,identity:i,context:acqContext,clock});
 }

 const createdWorkers=new Map();
 const workerState={seq:{worker:0,sampler:0},clients:new Map()};
 let nextTid=100;
 function makeWorker({role,parentIdentity,configuration,configurePower}){
  const tid=++nextTid;
  const closeMode=options.portCloseMode??'sync';
  const driverPair=createInMemoryPortPair({clock,closeMode,asyncCloseDelayMs:options.asyncCloseDelayMs??5});
  const powerPair=role==='sampler'?createInMemoryPortPair({clock,closeMode:'sync'}):null;
  let powerService=null;
  let workerEmitter=null;
  let observedTransport=null;

  const lease=workerMod.createTypedRuntimeWorkerForTestV2({
   kind:'offline-test',role,parentIdentity,context:acqContext,clock,launchToken:configuration.launchToken,
   allocate:()=>({
    driver:{port1:driverPair.port1,port2:driverPair.port2},
    observation:{port1:{close(){}},port2:{close(){}}},
    runtime:{port1:{close(){}},port2:{close(){}}},
    ...(powerPair?{power:{port1:powerPair.port1,port2:powerPair.port2}}:{})
   }),
   spawn:()=>{
    workerEmitter=new EventEmitter();
    workerEmitter.threadId=tid;
    workerEmitter.postMessage=(msg)=>{
     queueMicrotask(()=>{
      workerEmitter.emit('message',{type:'pgcpu1-thread-ready',nonce:msg.nonce,threadId:tid,ownerPid:parentIdentity.pid,role,generation:acqContext.generation,scopeToken:acqContext.scopeToken});
     });
    };
    workerEmitter.terminate=async()=>{
     if(options.closePortDuringTerminate){
      driverPair.forcePeerClose();
     }
     if(!options.missingWorkerExitRecord){
      const code=role==='worker'?(options.workerExitCode??0):(options.samplerExitCode??0);
      workerEmitter.emit('exit',code);
     }
    };
    return workerEmitter;
   },
   makeClients:({ports,identity})=>{
    const wire={runId:context.runId,generation:context.generation,scopeToken:context.scopeToken,role};
    // Uses ACTUAL frozen PgCpu1MessageTransport V1 wrapped by PgCpu1ObservedMessageTransportV2!
    observedTransport=new transportMod.PgCpu1ObservedMessageTransportV2({
     port:ports.driver.port1,
     nonce:identity.nonce,
     context:wire,
     expectedIdentity:identity
    });
    if(role==='sampler'&&configurePower){
     powerService=configurePower({port:ports.power.port1,nonce:identity.nonce,context});
    }
    // Real in-memory pgcpu1-bridge-v1 endpoint on port2 so EVERY coordinator SQL & sampler RPC flows through PgCpu1MessageTransport V1!
    ports.driver.port2.on('message',async msg=>{
     if(options.dropWorkerReplies&&role==='worker')return;
     const req=msg.request;
     const received=clock.now();
     let reply;
     if(role==='worker'){
      const seq=++workerState.seq.worker;
      const op=req.op,pl=req.payload;let out;
      if(op==='open'){const pid=pl.clientId==='c0'?9101:9102;workerState.clients.set(pl.clientId,{pid,seq:0,settings:{}});out={clientId:pl.clientId,backendPid:pid};}
      else if(op==='set'){workerState.clients.get(pl.clientId).settings[pl.name]=pl.value;out={clientId:pl.clientId,backendPid:pl.backendPid,applied:true,name:pl.name,value:pl.value};}
      else if(op==='settings'){out={clientId:pl.clientId,backendPid:pl.backendPid,settings:{...PGCPU1_SETTINGS}};}
      else if(op==='oracle'){out={clientId:pl.clientId,backendPid:pl.backendPid,result:{rowCount:1,rows:[{checksum:PGCPU1_CHECKSUM}]}};}
      else if(op==='query'){const st=workerState.clients.get(pl.clientId);st.seq++;out={clientId:pl.clientId,backendPid:pl.backendPid,result:{rowCount:1,rows:[{checksum:PGCPU1_CHECKSUM}]},trace:{rootId:pl.rootId,jobId:pl.jobId,clientId:pl.clientId,backendPid:pl.backendPid,clockDomain:req.remoteDomain,sequence:st.seq,enqueuedMs:received,reserveBeginMs:received,reserveEndMs:received,queryBeginMs:received,queryEndMs:received,releaseBeginMs:received,releaseEndMs:received,outcome:'success'}};}
      else if(op==='end'){out={clientId:pl.clientId,backendPid:pl.backendPid,closed:true,remainingJobs:0};}
      else out={ok:true};
      reply={...req,remoteSequence:seq,remoteReceivedMs:received,remoteSentMs:clock.now(),payload:out};
     }else{
      const seq=++workerState.seq.sampler;
      const power=await new Promise((resolve,reject)=>{
       const onMsg=m=>{if(m.requestId===req.requestId){ports.power.port2.off('message',onMsg);m.ok?resolve(m.value):reject(Error('POWER_FAILED'));}};
       ports.power.port2.on('message',onMsg);
       ports.power.port2.postMessage({kind:'pgcpu1-power-request',runId:context.runId,generation:context.generation,scopeToken:context.scopeToken,nonce:identity.nonce,requestId:req.requestId,deadlineParentMs:req.deadlineParentMs});
      });
      const payload={sample:{tick:req.payload.tick,availableMiB:4096,logicalCpus:8,capturedRemoteMs:received},power:{helperSha256:power.helperSha256,queryId:req.requestId,acPower:power.acPower,rootExited:true,verifiedEmpty:true,remainingPids:[],capturedRemoteMs:clock.now()},nativeEvidence:power.nativeEvidence};
      reply={...req,remoteSequence:seq,remoteReceivedMs:received,remoteSentMs:clock.now(),payload};
     }
     ports.driver.port2.postMessage({kind:'pgcpu1-response',nonce:msg.nonce,reply});
    });
    const loader={
     async request(){return {complete:true,entryObserved:true,issues:[],identity,loadedPaths:['C:/app/entry.mjs'],packagePaths:[]};},
     close(){}
    };
    const threadProbe=makeProbe(identity,tid);
    return {loader,threadProbe,transport:observedTransport};
   },
   activation:({identity})=>({message:{type:'pgcpu1-activate',nonce:identity.nonce},transfer:[]})
  });

  createdWorkers.set(role,{lease,driverPair,powerPair,get transport(){return observedTransport;},get emitter(){return workerEmitter;}});
  return Object.freeze({
   get identity(){return lease.identity;},
   get loader(){return lease.loader;},
   get threadProbe(){return lease.threadProbe;},
   get transport(){return lease.transport;},
   start:o=>lease.start(o),
   close:async o=>{
    const res=await lease.close(o);
    if(powerService)try{powerService.close();}catch{}
    return res;
   },
   snapshot:()=>lease.snapshot()
  });
 }

 const parentIdentity={imageId:'parent',role:'parent',pid:42,threadId:0,creationToken:'500',nonce:'parent-nonce',scopeToken:context.scopeToken};
 const makeLoader=id=>({
  async request(){return {complete:true,entryObserved:true,issues:[],identity:id,loadedPaths:['C:/app/entry.mjs'],packagePaths:[]};},
  close(){}
 });
 const parentBootstrap=createOwnedParentBootstrapForTestV3({
  kind:'offline-test',
  identity:parentIdentity,
  allocate:()=>({client:makeLoader(parentIdentity),port1:{close(){}},port2:{close(){}}}),
  install:()=>({snapshot:()=>({entryObserved:true,complete:true,issues:[]}),close(){}}),
  serve:()=>({close(){}}),
  importEntry:async()=>({
   bindTypedPgCpu1AcquisitionV3:entryMod.bindTypedPgCpu1AcquisitionForTestV3,
   createTypedPgCpu1WorkloadV3:entryMod.createTypedPgCpu1WorkloadForTestV3
  })
 });

 const session=sessionMod.createTypedCampaignSessionForTestV4({
  kind:'offline-test',
  context,ownerPid:42,
  plan:binding.plan,policy:binding.policy,normalStop:binding.normalStop,journal:binding.journal,
  sourceBinding,
  catalogBytes,catalogSha256,trust,clock,readPinned,
  async openObserver({deadlineParentMs,hardStopMs}){await observer.open({deadlineParentMs,hardStopMs});return observer;},
  async openControl({observer:obs,deadlineParentMs}){clock.advance(2);await obs.armBroker({nativeImagePath:'C:/tools/broker.exe',deadlineParentMs});const startup=await pipe.start({deadlineMs:deadlineParentMs});return {pipe,profiles,normalStop,startup};},
  makeParent:()=>parentBootstrap,
  makeParentProbe:({identity})=>makeProbe(identity,420),
  makeWorker,
  closeOwned:({deadlineParentMs})=>[pipe.close({deadlineMs:deadlineParentMs}),observer.close({deadlineParentMs})]
 });

 const runtimeHooks=Object.freeze({
  beforeExposure:o=>session.beforeExposure(o),
  afterDrain:o=>session.afterDrain(o),
  close:o=>session.close(o),
  snapshot:()=>session.snapshot()
 });

 const inventoryBytes=Buffer.from(JSON.stringify({format:'pgcpu1-test-inventory-v3',manifest:sourceBinding.manifestSha256})+'\n');
 const workloadConfig={
  ownerPid:42,launchToken:'pgcpu1-launch-token-0001',parentDomain:context.parentDomain,
  inventoryBytes,inventorySha256:sha(inventoryBytes),
  manifestSha256:sourceBinding.manifestSha256,helperSha256:H_MODULE,
  binding:sourceBinding,rootIds:buildFakeQualificationPlan(20).map(r=>r.id)
 };

 return {
  clock,context,acqContext,broker,postmasterIdentity,profiles,normalStop,binding,p,nsContract,
  sourceBinding,catalogBytes,catalogSha256,trust,readPinned,
  observer,pipe,session,runtimeHooks,workloadConfig,
  frames,baselineCalls,pipeRequests,observerRequests,leases,registry,createdWorkers,
  get postmasterExitQpc(){return postmasterExitQpc;},
  get pgStopped(){return pgStopped;},
  get normalFenced(){return normalFenced;},
  async startSession(){await session.start({deadlineParentMs:clock.now()+5000,hardStopMs:clock.now()+120000});clock.advance(5);return session;},
  createWorkload(extraConfig={}){
   return entryMod.createTypedPgCpu1WorkloadForTestV3({
    kind:'offline-test',binding,runtime:session,runtimeHooks,clock,
    configuration:{...workloadConfig,...extraConfig}
   });
  }
 };
}

export function buildFakeQualificationPlan(count=20){
 return Array.from({length:count},(_,i)=>({
  id:`r-${i+1}`,
  scheduledMs:i<4?2000+i*1500:15000+(i-4)*3000,
  cohort:i<4?'warmup':'measured'
 }));
}

export {PGCPU1_SETTINGS,PGCPU1_CHECKSUM};
