/** In-memory offline fixture exercising the real v6/v3/v2/v4 typed-host stack end-to-end.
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
import {bindTypedPgCpu1AcquisitionForTestV1} from '../../lib/pgcpu1-typed-parent-entry-v1.mjs';

const pipeMod=await import(process.env.TYPED_HOST_PIPE_URL??'../../lib/pgcpu1-acquisition-private-pipe-v6.mjs');
const providerMod=await import(process.env.TYPED_HOST_PROVIDER_URL??'../../lib/pgcpu1-acquisition-host-provider-v6.mjs');
const sessionMod=await import(process.env.TYPED_HOST_SESSION_URL??'../../lib/pgcpu1-typed-campaign-session-v3.mjs');
const entryMod=await import(process.env.TYPED_HOST_ENTRY_URL??'../../lib/pgcpu1-typed-parent-entry-v2.mjs');
const ownerMod=await import(process.env.TYPED_HOST_OWNERSHIP_URL??'../../lib/pgcpu1-typed-ownership-v2.mjs');
const coordMod=await import(process.env.TYPED_HOST_COORDINATOR_URL??'../../lib/pgcpu1-observed-coordinator-v3.mjs');
const savedMod=await import(process.env.TYPED_HOST_SAVED_URL??'../../lib/pgcpu1-saved-cell-verifier-v2.mjs');
const resultMod=await import(process.env.TYPED_HOST_RESULT_URL??'../../lib/pgcpu1-typed-campaign-result-v2.mjs');
const cellMod=await import(process.env.TYPED_HOST_CELL_URL??'../../lib/pgcpu1-typed-campaign-cell-v3.mjs');
const campaignMod=await import(process.env.TYPED_HOST_CAMPAIGN_URL??'../../lib/pgcpu1-observed-campaign-v4.mjs');

export {pipeMod,providerMod,sessionMod,entryMod,ownerMod,coordMod,savedMod,resultMod,cellMod,campaignMod};

export const PROPOSAL_BYTES=readFileSync(new URL('../../pgcpu1-acquisition.v1.proposed.json',import.meta.url));
export const REVISION_BYTES=readFileSync(new URL('../../pgcpu1-preparation-coverage.v2.proposed.json',import.meta.url));
export const CHRONOLOGY_BYTES=readFileSync(new URL('../../pgcpu1-bootstrap-chronology.v3.proposed.json',import.meta.url));
export const CHRONOLOGY_SHA256=sha(CHRONOLOGY_BYTES);
export const MODULE_BYTES=Buffer.from('offline-pinned-native-image-bytes-v2');
export const JS_BYTES=Buffer.from('offline-pinned-js-entry-bytes-v2');
export const CORE_DLL_BYTES=Buffer.from('offline-pinned-core-dll-bytes-v2');
export const UNPINNED_DLL_BYTES=Buffer.from('unpinned-rogue-dll-bytes');
export const H_MODULE=sha(MODULE_BYTES);
export const H_CORE=sha(CORE_DLL_BYTES);
export const H_JS=sha(JS_BYTES);
export const H_NODE='b'.repeat(64);
export const H_PKG='c'.repeat(64);
export const H_SCHEMA='d'.repeat(64);
export const H_BUILD='e'.repeat(64);
export const H_MARKER='f'.repeat(64);
export const H_MANIFEST='1'.repeat(64);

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
 const runtime={version:'v24.14.1',platform:'win32',arch:'x64',nodeSha256:H_NODE,helperSha256:H_MODULE};
 const nodeBytes=Buffer.from('offline-node-binary-placeholder');
 const helperBytes=MODULE_BYTES;
 const realNodeSha=pgCpu1Hash(nodeBytes);
 runtime.nodeSha256=realNodeSha;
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

export function createTypedHostFixture(options={}){
 const clock=makeFakeClock();
 const sourceBinding=makeSourceClosure();
 const context={
  runId:'typed-host-run-1',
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
 const bindInput={
  kind:'offline-test',
  startup:{broker,complete:false,nativePending:true},
  profiles,
  context:acqContext,
  configurationBytes:enc(configData),
  proposalBytes:PROPOSAL_BYTES,
  revisionBytes:REVISION_BYTES
 };
 const binding=options.useV1Binding?bindTypedPgCpu1AcquisitionForTestV1(bindInput):entryMod.bindTypedPgCpu1AcquisitionForTestV2(bindInput);
 const p=inspectAcquisitionPlan(binding.plan);

 // Shared state between fake observer and fake acquisition host
 const frames=[],baselineCalls=[],pipeRequests=[],observerRequests=[],leases=new Map();
 let pidSeq=5300,leaseSeq=0,observer,pipe,normalFenced=false,cutoffLockedQpc=null,pgctlLaunchKey=null,pgAdopted=false,pgStopped=false,postmasterExitQpc=null;
 const markerDisk={bytes:null,fileId:'vol1:0000000000009001'};
 const qpcNow=()=>String(Math.max(1,Math.floor(clock.now())+10));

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

 // Fake Observer RPC V3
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
     pushFrame('exit',broker.pid,broker.creationFileTime,{qpc:String(Math.max(10,clock.now()-1))});
    }
    sendFrameParts(m,frames.slice(v.after),v.after);
    const completedQpc=String(Math.max(10,clock.now()));
    data={frameCount:frames.length,rawFramesSha256:sha(Buffer.concat(frames)),sourceComplete:true,sourceInvalid:false,sourceFaults:[],controllerStopped:true,consumerEof:true,consumerClosed:true,eventsLost:0,logBuffersLost:0,realtimeBuffersLost:0,bufferEventsLost:0,consumerStatus:0,pendingStartup:false,pendingStop:false,pendingConsumer:false,completedQpc};
   }else if(m.op==='shutdown')data={closed:true};
   else throw Error('Unexpected obs op: '+m.op);
   sendObs(m.id,m.op,'response',data);
  },
  closeWrite(){observer.processExited(0,null);observer.streamsClosed(0,null);}
 };
 observer=createObserverRpcForTestV3({context:acqContext,nonce:observerNonce,ownerPid:42,hostSha256:H_MODULE,catalogBytes,catalogSha256,io:obsIo,clock});

 // Fake Private Acquisition Host V5 (speaking pipe-v6)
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
   else if(m.op==='bind')data={planSha256:p.planSha256,complete:false,nativePending:true};
   else if(m.op==='prepare-dir'){
    markerDisk.bytes=options.tamperMarkerAt==='prepare'?Buffer.from('tampered-marker-bytes\n'):Buffer.from(expectedMarker.bytes);
    const actualSha=options.badMarkerSha?'0'.repeat(64):sha(markerDisk.bytes);
    data={dataDir:options.badDataDir?'C:/wrong/dir':v.dataDir,ownerSha256:actualSha,markerFileId:markerDisk.fileId,markerBytesSha256:actualSha,ownerMarkerVerified:!options.badMarker&&actualSha===expectedMarker.sha256,portFree:!options.portBusy,observedQpc:qpcNow()};
   }else if(m.op==='create'){
    const pid=++pidSeq,n=++leaseSeq,profileObj=profiles.find(x=>x.id===v.profile);
    const id={pid,creationFileTime:String(130000000000000000n+BigInt(pid)),nonce:(n.toString(16).padStart(32,'0')),imageSha256:profileObj.imageSha256,imageFileId:profileObj.imageFileId,containerId:'job-'+n,handleLeaseId:'lease-'+n};
    leases.set(v.launchKey,{profile:v.profile,identity:id,profileObj,resumed:false,exited:false,exitQpc:null});
    if(v.profile==='pgctl-start'){pgctlLaunchKey=v.launchKey;postmasterIdentity.containerId=options.wrongPgContainer?'job-foreign':id.containerId;}
    data={identity:id,parent:broker,creationTimeJobList:true,suspended:true,restrictedInheritance:true,breakaway:false};
   }else if(m.op==='identity'){
    data=leases.get(v.launchKey).identity;
   }else if(m.op==='resume'){
    const slot=leases.get(v.launchKey);slot.resumed=true;
    const baseQpc=Math.floor(clock.now());
    const commitQpc=String(baseQpc);
    pushFrame('start',slot.identity.pid,slot.identity.creationFileTime,{parentPid:broker.pid,parentBirth:broker.creationFileTime,imagePath:slot.profileObj.image,commandLine:slot.profileObj.commandLine,qpc:commitQpc});
    if(options.injectUnpinnedDll&&slot.profile===options.injectUnpinnedDll){
     pushFrame('module',slot.identity.pid,slot.identity.creationFileTime,{imagePath:'C:/rogue/unpinned.dll',qpc:commitQpc});
    }else{
     pushFrame('module',slot.identity.pid,slot.identity.creationFileTime,{imagePath:'C:/runtime/core.dll',qpc:commitQpc});
    }
    if(slot.profile==='pgctl-start'){
     clock.advance(1);
     pushFrame('start',postmasterIdentity.pid,postmasterIdentity.creationFileTime,{parentPid:slot.identity.pid,parentBirth:slot.identity.creationFileTime,imagePath:'C:/tools/postgres.exe',commandLine:'postgres',qpc:String(baseQpc+1)});
     clock.advance(1);
    }
    if(slot.profile==='emergency-stop'&&pgAdopted){
     // Physically faithful sequence: emergency-stop resumes at baseQpc, stops postmaster at baseQpc+1, exits at baseQpc+2.
     clock.advance(1);
     postmasterExitQpc=String(baseQpc+1);
     pushFrame('exit',postmasterIdentity.pid,postmasterIdentity.creationFileTime,{qpc:postmasterExitQpc});
     clock.advance(1);
    }
    const exitQpc=String(Math.max(baseQpc,Math.floor(clock.now())));
    slot.exited=true;slot.exitQpc=exitQpc;
    pushFrame('exit',slot.identity.pid,slot.identity.creationFileTime,{qpc:exitQpc});
    data={previousSuspendCount:1,commitQpc};
   }else if(m.op==='poll'){
    const slot=leases.get(v.launchKey);
    data={identity:slot.identity,heldHandleSignaled:true,exitCode:options.rootExit??0,exitObservedQpc:slot.exitQpc??String(clock.now())};
   }else if(m.op==='adopt-postgres'){
    pgAdopted=true;
    if(options.tamperMarkerAt==='adopt')markerDisk.bytes=Buffer.from('tampered-at-adopt\n');
    const adoptFileId=options.swapMarkerFileIdAt==='adopt'?'vol1:swapped-adopt':markerDisk.fileId;
    const adoptSha=sha(markerDisk.bytes);
    data={identity:postmasterIdentity,ancestor:v.ancestor,dataDir:p.cluster.dataDir,ownerSha256:adoptSha,markerFileId:adoptFileId,database:{host:'127.0.0.1',port:55470,user:'sf_pgcpu1',database:'sf_pgcpu1'},heldDescendantVerified:!options.badPostgres,observedQpc:qpcNow()};
   }else if(m.op==='power-output'){
    const slot=leases.get(v.launchKey);
    const out=options.powerStdout??'Online\r\n';
    const err=options.powerStderr??'';
    data={identity:slot.identity,stdout:out,stderr:err,bytes:Buffer.byteLength(out)+Buffer.byteLength(err),truncated:Boolean(options.powerTruncated),observedQpc:qpcNow()};
   }else if(m.op==='verify-helper-job'){
    const slot=leases.get(v.launchKey);
    data={identity:slot.identity,rootExited:true,exitCode:0,verified:!options.badHelperJob,activeProcesses:options.helperActiveProcesses??0,totalProcesses:1,totalTerminatedProcesses:1,limitViolations:options.helperLimitViolations??0,remainingPids:options.helperRemainingPids??[],observedQpc:qpcNow()};
   }else if(m.op==='lock-cutoff'){
    cutoffLockedQpc=v.cutoffQpc;
    data={cutoffQpc:v.cutoffQpc,observedQpc:qpcNow(),locked:true};
   }else if(m.op==='fence-normal'){
    normalFenced=true;
    const normal=p.profiles.find(x=>x.id==='pgctl-start');
    data={normalCapabilityRevoked:true,originalFileUnavailable:Boolean(options.fakeOriginalUnavailable),original:{path:normal.path,sha256:normal.sha256,present:true,unchanged:true},fencedQpc:qpcNow(),deniedNormalStopCount:0};
   }else if(m.op==='stop-postgres'){
    pgStopped=true;
    if(pgAdopted&&!frames.some(raw=>{const x=JSON.parse(raw);return x.header.eventId===2&&x.propertiesHex.TestPid[0]===u32(postmasterIdentity.pid)[0];})){
     pushFrame('exit',postmasterIdentity.pid,postmasterIdentity.creationFileTime,{qpc:String(clock.now())});
    }
    const isNormal=v.mode==='normal';
    const normalInvoked=isNormal?!options.skipNormalShutdown:Boolean(options.normalInvokedInEmergency);
    const normalExitCode=isNormal?(options.normalStopExitCode??0):(normalInvoked?0:null);
    const fallbackUsed=Boolean(options.fallbackJobTerminated);
    const pidAbsent=!options.pidFileRemains;
    const listenerAbsent=!options.listenerRemains;
    const postmasterExited=!options.postmasterAlive;
    if(options.tamperMarkerAt==='stop')markerDisk.bytes=Buffer.from('tampered-at-stop\n');
    const stopFileId=options.swapMarkerFileIdAt==='stop'?'vol1:swapped-stop':markerDisk.fileId;
    const stopSha=sha(markerDisk.bytes);
    const markerVerified=!options.badStopMarker&&stopSha===expectedMarker.sha256&&stopFileId===markerDisk.fileId;
    const stopped=options.forceStoppedTrue?true:(!options.pgStopFailed&&markerVerified&&!fallbackUsed&&pidAbsent&&listenerAbsent&&postmasterExited&&(isNormal?normalInvoked&&normalExitCode===0:!normalInvoked));
    data={mode:v.mode,normalShutdownInvoked:normalInvoked,normalShutdownExitCode:normalExitCode,fallbackJobTerminated:fallbackUsed,markerVerified,markerFileId:stopFileId,ownerSha256:stopSha,stopped,pidFileAbsent:pidAbsent,listenerAbsent,postmasterExited,observedQpc:qpcNow()};
   }else if(m.op==='fence'){
    data={commandsFencedQpc:String(clock.now())};
   }else if(m.op==='terminate'){
    data={empty:true};
   }else if(m.op==='job-evidence'){
    const slot=leases.get(v.launchKey);
    const h={format:'pgcpu1-job-limit-history-v2',policySha256:binding.policy.policySha256,containerId:slot.identity.containerId,setCalls:[{qpc:'1',flags:8200,activeProcessLimit:1024}],before:{qpc:'1',flags:8200,activeProcessLimit:1024},after:{qpc:String(clock.now()),flags:8200,activeProcessLimit:1024}};
    data={format:'pgcpu1-job-evidence-native-v2',policySha256:binding.policy.policySha256,containerId:slot.identity.containerId,history:h,accounting:{containerId:slot.identity.containerId,totalProcesses:1,activeProcesses:0,totalTerminatedProcesses:1},beforeCreationQpc:'1',accountingQpc:String(clock.now()),limitEvidencePending:true,complete:false,nativePending:true};
   }else if(m.op==='bootstrap-evidence'){
    const t=String(clock.now());
    const h={format:'pgcpu1-job-limit-history-v2',policySha256:binding.policy.policySha256,containerId:broker.containerId,setCalls:[{qpc:'1',flags:8200,activeProcessLimit:1025}],before:{qpc:'1',flags:8200,activeProcessLimit:1025},after:{qpc:t,flags:8200,activeProcessLimit:1025}};
    const admission={format:'pgcpu1-bootstrap-admission-v3',chronologySha256:CHRONOLOGY_SHA256,policySha256:binding.policy.policySha256,context:acqContext,planSha256:p.planSha256,identity:broker,containerId:broker.containerId,clockType:'QPC',assignmentStartQpc:'1',assignmentEndQpc:'2',firstSnapshot:{startedQpc:'2',completedQpc:'3',totalProcesses:1,activeProcesses:1,totalTerminatedProcesses:0}};
    data={admission,job:{format:'pgcpu1-job-evidence-native-v2',policySha256:binding.policy.policySha256,containerId:broker.containerId,history:h,accounting:{containerId:broker.containerId,totalProcesses:1,activeProcesses:0,totalTerminatedProcesses:1},beforeCreationQpc:'1',accountingQpc:t,limitEvidencePending:true,complete:false,nativePending:true},commandsFencedQpc:t,outerInspectionComplete:true,unknownOuterJobs:0};
   }else if(m.op==='release'||m.op==='shutdown'){
    data={handlesClosed:true};
   }else throw Error('Unexpected pipe op: '+m.op);
   sendPipe(m.id,m.op,data);
  },
  closeWrite(){pipe.processExited(0,null);pipe.streamsClosed(0,null);}
 };
 pipe=pipeMod.createAcquisitionPipeForTestV6({context:acqContext,nonce:hostNonce,ownerPid:42,ownerBirth:'500',hostSha256:H_MODULE,hostFileId:broker.imageFileId,clock,io:pipeIo});

 // Trust manifest for collector-v2
 const allRoles=['parent','sql-worker','resource-worker','postgres','broker','native-observer','native-control','power-helper','emergency-control'];
 const trustModules=[
  {path:'C:/runtime/core.dll',kind:'native',sha256:H_CORE,bytes:CORE_DLL_BYTES.length,roles:allRoles,required:true},
  {path:'C:/runtime/main.mjs',kind:'js',sha256:H_JS,bytes:JS_BYTES.length,roles:['parent','sql-worker','resource-worker'],required:true},
  {path:'C:/tools/postgres.exe',kind:'native',sha256:H_MODULE,bytes:MODULE_BYTES.length,roles:['postgres'],required:false},
  ...profiles.map(pr=>({path:pr.image,kind:'native',sha256:H_MODULE,bytes:MODULE_BYTES.length,roles:[p.profiles.find(x=>x.id===pr.id).role],required:false}))
 ];
 const trust={sourceSha256:H_MODULE,modules:trustModules,nativePathAliases:[],testRequiredRoles:['parent','sql-worker','resource-worker','postgres','broker','native-observer']};
 const readPinned=pin=>pin.kind==='js'?JS_BYTES:(pin.path==='C:/runtime/core.dll'?CORE_DLL_BYTES:MODULE_BYTES);

 const parentIdentity={imageId:'parent',role:'parent',pid:42,threadId:0,creationToken:'500',nonce:'parent-nonce',scopeToken:context.scopeToken};
 const loader=i=>({async request(){return {identity:i,entryObserved:true,complete:true,issues:[],loadedPaths:['C:/runtime/main.mjs'],packagePaths:[]};},close(){}});
 function makeProbe(i){
  const port=new EventEmitter();port.kind='offline-test';port.start=()=>{};port.close=()=>port.emit('close');
  port.postMessage=m=>{
   queueMicrotask(()=>port.emit('message',{format:'pgcpu1-runtime-thread-reply-v1',context:acqContext,identity:i,id:m.id,challenge:m.challenge,proof:{format:'pgcpu1-worker-native-thread-v1',challenge:m.challenge,pid:i.pid,creationToken:i.creationToken,osThreadId:i.threadId+700,threadCreationToken:String(i.threadId+900),beforeQpc:String(clock.now()),throughQpc:String(clock.now()),frequency:'1000'}}));
  };
  return createRuntimeThreadClientForTestV1({testOnly:true,port,identity:i,context:acqContext,clock});
 }

 // Fake SQL worker & Sampler worker speaking pgcpu1-bridge-v1
 const workerState={seq:{worker:0,sampler:0},clients:new Map(),powerPort:null};
 function makeFakeWorker({role,configurePower}){
  const identity={...parentIdentity,imageId:role==='worker'?'sql-worker':'resource-worker',role:role==='worker'?'sql-worker':'resource-worker',threadId:role==='worker'?1:2,nonce:role+'-nonce',entrySha256:H_MANIFEST};
  let powerClientPort=null;
  if(role==='sampler'&&configurePower){
   const a=new EventEmitter(),b=new EventEmitter();
   a.start=()=>{};b.start=()=>{};a.close=()=>{a.emit('close');};b.close=()=>{b.emit('close');};
   a.postMessage=msg=>queueMicrotask(()=>b.emit('message',structuredClone(msg)));
   b.postMessage=msg=>queueMicrotask(()=>a.emit('message',structuredClone(msg)));
   configurePower({port:a,nonce:'power-nonce-1',context});
   powerClientPort=b;workerState.powerPort=a;
  }
  async function sendSql(req){
   const received=clock.now();const seq=++workerState.seq.worker;
   const op=req.op,pl=req.payload;let out;
   if(op==='open'){const pid=pl.clientId==='c0'?9101:9102;workerState.clients.set(pl.clientId,{pid,seq:0,settings:{}});out={clientId:pl.clientId,backendPid:pid};}
   else if(op==='set'){workerState.clients.get(pl.clientId).settings[pl.name]=pl.value;out={clientId:pl.clientId,backendPid:pl.backendPid,applied:true,name:pl.name,value:pl.value};}
   else if(op==='settings'){out={clientId:pl.clientId,backendPid:pl.backendPid,settings:{...PGCPU1_SETTINGS}};}
   else if(op==='oracle'){out={clientId:pl.clientId,backendPid:pl.backendPid,result:{rowCount:1,rows:[{checksum:PGCPU1_CHECKSUM}]}};}
   else if(op==='query'){const st=workerState.clients.get(pl.clientId);st.seq++;out={clientId:pl.clientId,backendPid:pl.backendPid,result:{rowCount:1,rows:[{checksum:PGCPU1_CHECKSUM}]},trace:{rootId:pl.rootId,jobId:pl.jobId,clientId:pl.clientId,backendPid:pl.backendPid,clockDomain:req.remoteDomain,sequence:st.seq,enqueuedMs:received,reserveBeginMs:received,reserveEndMs:received,queryBeginMs:received,queryEndMs:received,releaseBeginMs:received,releaseEndMs:received,outcome:'success'}};}
   else if(op==='end'){out={clientId:pl.clientId,backendPid:pl.backendPid,closed:true,remainingJobs:0};}
   else throw Error('Unknown SQL op: '+op);
   return {...req,remoteSequence:seq,remoteReceivedMs:received,remoteSentMs:clock.now(),payload:out};
  }
  async function sendSampler(req){
   const received=clock.now();const seq=++workerState.seq.sampler;
   const power=await new Promise((resolve,reject)=>{
    const onMsg=m=>{if(m.requestId===req.requestId){powerClientPort.off('message',onMsg);m.ok?resolve(m.value):reject(Error('POWER_FAILED'));}};
    powerClientPort.on('message',onMsg);
    powerClientPort.postMessage({kind:'pgcpu1-power-request',runId:context.runId,generation:context.generation,scopeToken:context.scopeToken,nonce:'power-nonce-1',requestId:req.requestId,deadlineParentMs:req.deadlineParentMs});
   });
   const payload={sample:{tick:req.payload.tick,availableMiB:4096,logicalCpus:8,capturedRemoteMs:received},power:{helperSha256:power.helperSha256,queryId:req.requestId,acPower:power.acPower,rootExited:true,verifiedEmpty:true,remainingPids:[],capturedRemoteMs:clock.now()},nativeEvidence:power.nativeEvidence};
   return {...req,remoteSequence:seq,remoteReceivedMs:received,remoteSentMs:clock.now(),payload};
  }
  const probe=makeProbe(identity);
  let closed=false,exitRecord=null;
  const transportRecords=[];
  const transport={
   send:async req=>{
    const fn=role==='worker'?sendSql:sendSampler;
    const reply=await fn(req);
    transportRecords.push({requestId:req.requestId,status:'received'});
    return reply;
   },
   ...(options.missingTransportSnapshot?{}:{
    snapshot:()=>({
     pendingIds:options.workerPendingRpcs&&role==='worker'?[...options.workerPendingRpcs]:[],
     failed:Boolean(options.workerTransportFailed&&role==='worker'),
     closed,
     records:options.workerUnconfirmedRpc&&role==='worker'?[...transportRecords,{requestId:999,status:'unconfirmed'}]:structuredClone(transportRecords),
     physicalExecutionAuthorized:false
    })
   })
  };
  return {
   identity,loader:loader(identity),threadProbe:probe,
   transport,
   async start(){return {ready:true};},
   async close(){
    closed=true;probe.close();
    if(!options.missingWorkerExitRecord){
     const code=role==='worker'&&Number.isSafeInteger(options.workerExitCode)?options.workerExitCode:(role==='sampler'&&Number.isSafeInteger(options.samplerExitCode)?options.samplerExitCode:0);
     const tid=options.wrongExitThreadId&&role==='worker'?identity.threadId+999:identity.threadId;
     exitRecord={threadId:tid,code,observedParentMs:clock.now()};
    }
    return {cleanupComplete:true,threadExited:Boolean(exitRecord),exit:structuredClone(exitRecord),issues:[],complete:false,physicalQualified:false};
   },
   snapshot:()=>({role,closed,exit:structuredClone(exitRecord)})
  };
 }

 const session=sessionMod.createTypedCampaignSessionForTestV3({
  kind:'offline-test',context,ownerPid:42,plan:binding.plan,policy:binding.policy,journal:binding.journal,
  sourceBinding,catalogBytes,catalogSha256,trust,clock,readPinned,
  async openObserver({deadlineParentMs,hardStopMs}){await observer.open({deadlineParentMs,hardStopMs});return observer;},
  async openControl({observer:obs,deadlineParentMs}){clock.advance(2);await obs.armBroker({nativeImagePath:'C:/tools/broker.exe',deadlineParentMs});const startup=await pipe.start({deadlineMs:deadlineParentMs});return {pipe,profiles,startup};},
  makeParent(){return createOwnedParentBootstrapForTestV3({kind:'offline-test',identity:parentIdentity,allocate:()=>({client:loader(parentIdentity),port1:{close(){}},port2:{close(){}}}),install:()=>({snapshot:()=>({entryObserved:true,complete:true,issues:[]}),close(){}}),serve:()=>({close(){}}),importEntry:async()=>({ready:true})});},
  makeParentProbe:({identity:i})=>makeProbe(i),
  makeWorker:makeFakeWorker,
  closeOwned:({deadlineParentMs})=>[pipe.close({deadlineMs:deadlineParentMs}),observer.close({deadlineParentMs})]
 });

 const runtimeHooks=Object.freeze({
  beforeExposure:o=>session.beforeExposure(o),
  afterDrain:o=>session.afterDrain(o),
  close:o=>session.close(o),
  snapshot:()=>session.snapshot()
 });
 const inventoryBytes=Buffer.from('offline-native-inventory-v2');
 const rootPlan=[
  {id:'r-warm-1',scheduledMs:2000,cohort:'warmup'},
  {id:'r-meas-1',scheduledMs:15000,cohort:'measured'},
  {id:'r-meas-2',scheduledMs:30000,cohort:'measured'},
  {id:'r-meas-3',scheduledMs:50000,cohort:'measured'}
 ];
 const workloadConfig={
  ownerPid:42,launchToken:'typed-host-launch-token-0001',parentDomain:context.parentDomain,
  inventoryBytes,inventorySha256:sha(inventoryBytes),
  binding:sourceBinding,manifestSha256:sourceBinding.manifestSha256,
  helperSha256:H_MODULE,rootIds:rootPlan.map(r=>r.id)
 };

 return {
  clock,context,acqContext,broker,postmasterIdentity,profiles,binding,p,sourceBinding,
  observer,pipe,session,runtimeHooks,workloadConfig,rootPlan,
  frames,baselineCalls,pipeRequests,observerRequests,leases,
  get postmasterExitQpc(){return postmasterExitQpc;},
  async startSession(){await session.start({deadlineParentMs:4000,hardStopMs:200000});clock.advance(5);return session;},
  createWorkload(){return entryMod.createTypedPgCpu1WorkloadForTestV2({kind:'offline-test',binding,runtime:session,runtimeHooks,clock,configuration:workloadConfig});}
 };
}
