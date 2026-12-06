import {readFileSync} from 'node:fs';
import {EventEmitter} from 'node:events';
import {encodeAcquisitionDto as enc,acquisitionHash as sha,inspectAcquisitionPlan} from '../../lib/pgcpu1-acquisition-plan-v1.mjs';
const {bindTypedPgCpu1AcquisitionForTestV1,createTypedPgCpu1WorkloadForTestV1}=await import(process.env.TYPED_PARENT_SOURCE_URL??'../../lib/pgcpu1-typed-parent-entry-v1.mjs');
export const H='a'.repeat(64),context={runId:'parent-test',cellId:'cell-1',generation:'g-1',scopeToken:'b'.repeat(32),sessionId:'12345678-1234-1234-1234-123456789abc'};
export const ident=(n,profile)=>({pid:100+n,creationFileTime:String(130000000000000000n+BigInt(n)),nonce:'nonce-'+n,imageSha256:H,imageFileId:'file-'+profile,containerId:'job-'+n,handleLeaseId:'handle-'+n});
export function inputs(){
 const profiles=['initdb','pgctl-start','createdb','power-helper','emergency-stop','safety-control'].map(id=>{const image='C:/'+(id==='emergency-stop'?'owned/':'tools/')+id+'.exe',commandLine='"'+image+'" --fixed-test-only',environmentBlock='SystemRoot=C:\\Windows\0\0';return {id,image,commandLine,commandSha256:sha(Buffer.from(commandLine)),environmentBlock,environmentSha256:sha(Buffer.from(environmentBlock,'utf16le')),directory:'C:/owned',imageSha256:H,imageFileId:'file-'+id,imageBytes:'100',dependenciesSha256:H};});
 const data={format:'pgcpu1-typed-parent-configuration-v1',packageSha256:H,schemaSha256:H,ownedRoot:'C:/owned',postgresImage:{path:'C:/tools/postgres.exe',sha256:H,bytes:100,imageFileId:'file-postgres'},cluster:{key:'parent-pg',dataDir:'C:/owned/data',markerSha256:H},coverage:{trafficStartQpc:'1000000',buildSha256:H,catalogSha256:H,preparationRules:[]}};
 return {kind:'offline-test',startup:{broker:ident(99,'broker'),complete:false,nativePending:true},profiles,context:structuredClone(context),configurationBytes:enc(data),proposalBytes:readFileSync(new URL('../../pgcpu1-acquisition.v1.proposed.json',import.meta.url)),revisionBytes:readFileSync(new URL('../../pgcpu1-preparation-coverage.v2.proposed.json',import.meta.url)),data};
}
export function fixture(options={}){
 const input=inputs(),binding=bindTypedPgCpu1AcquisitionForTestV1(input),p=inspectAcquisitionPlan(binding.plan),calls=[],nativeImages=[],madeWorkers=new Map();let time=1,serial=0,tick=10000,seq=0;const timers=new Map();
 const clock={now:()=>time,setTimer:(fn,ms)=>{const id=++serial;timers.set(id,{fn,at:time+ms});return id;},clearTimer:id=>timers.delete(id)};
 const pending={},workerConfigurations=[],powerMessages=[];let powerPort;const defer=name=>new Promise((resolve,reject)=>pending[name]={resolve,reject});
 const sample=()=>({qpc:String(++tick),observedMs:time});
 const ack=(r,identity)=>({context,planSha256:binding.plan.planSha256,launchKey:r.launchKey,...(identity?{identity}:{}),complete:false,nativePending:true});
 const runtime={
  typedWorkloadDescriptor:()=>({format:'pgcpu1-typed-parent-host-v1',...binding,clock,context,broker:p.broker,parentOwnedBrokerCount:1,resourceWorkerBrokerCount:0,coordinatorOwnership:'typed-acquisition-v1'}),
  acquisitionClockSample:sample,
  acquisitionArm:async r=>{calls.push('arm:'+r.profile);if(options.pendingArm&&r.profile==='initdb')await defer('arm');return ack(r);},
  acquisitionBind:async r=>{calls.push('bind:'+r.profile);return ack(r,r.identity);},
  beginCreate(r){calls.push('create:'+r.profile);const identity=ident(++seq,r.profile);const lease={
   created:async()=>{calls.push('created:'+r.profile);if(options.pendingCreate&&r.profile==='initdb')await defer('create');return {identity,parent:p.broker,creationTimeJobList:!options.badContainment,suspended:true,restrictedInheritance:true,breakaway:false};},
   readHeldIdentity:async()=>options.badHeld?{...identity,nonce:'foreign'}:identity,
   resume:async()=>{calls.push('resume:'+r.profile);return {previousSuspendCount:options.resumeCount??1,commitQpc:String(++tick)};},
   exit:async()=>{calls.push('exit:'+r.profile);return {identity,heldHandleSignaled:true,exitCode:options.rootExit??0,exitQpc:String(++tick)};}
  };return lease;},
  registerNative:async image=>{calls.push('baseline:'+image.imageId);nativeImages.push(image);},
  checkpointNative:async(image,stage)=>{calls.push(stage+':'+image);},
  prepareOwnedDirectory:async()=>{calls.push('directory');return {ownerMarkerVerified:!options.badMarker,ownerSha256:H,dataDir:p.cluster.dataDir,portFree:!options.portBusy};},
  inspectOwnedPostgres:async r=>{calls.push('postgres');return {identity:ident(88,'postgres'),ownerSha256:H,dataDir:p.cluster.dataDir,database:{host:'127.0.0.1',port:55470,user:'sf_pgcpu1',database:'sf_pgcpu1'},heldDescendantVerified:!options.badPostgres,ancestor:r.ancestor};},
  startWorker:async request=>{const {role}=request;workerConfigurations.push(structuredClone(request.configuration));calls.push('worker:'+role);if(options.pendingWorker&&role==='worker')await defer('worker');const worker={identity:{threadId:role==='worker'||options.reusedThread?11:12,pid:1000,role:role==='worker'?'sql-worker':'resource-worker'},transport:{send:async r=>({echo:r})},close:async()=>{calls.push('close:'+role);if(options.closeReject&&role==='worker')throw Error('test close failure');return {cleanupComplete:!options.closeFalse,threadExited:true};}};madeWorkers.set(role,worker);
   if(role==='sampler'){powerPort=new EventEmitter();powerPort.start=()=>{};powerPort.close=()=>calls.push('power-port-close');powerPort.postMessage=m=>powerMessages.push(m);request.configurePower({port:powerPort,nonce:'test-nonce',context});}return worker;},
  readHeldPowerOutput:async r=>{calls.push('power-output');return {identity:r.identity,stdout:options.powerOutput??'Online\r\n',stderr:options.stderr??''};},
  verifyHelperJob:async r=>({identity:r.identity,rootExited:true,verified:!options.badPowerJob,activeProcesses:0,limitViolations:0,remainingPids:[]}),
  lockWorkloadCutoff:async r=>{calls.push('cutoff');return {...r,parentDomain:'parent-test',nativeCutoffParentMs:r.cutoffParentMs};},
  stopOwnedPostgres:async()=>{calls.push('pg-stop');return {stopped:true,pidFileAbsent:true,listenerAbsent:!options.listenerRemains};},
  verifyWorkloadScope:async r=>{calls.push('scope');return {context,cutoffParentMs:r.cutoffParentMs,coordinatorOwnership:options.legacyProof?'win32-broker-v5':'typed-acquisition-v1',hostIdentity:options.foreignScope?ident(98,'broker'):p.broker,heldWorkloadEvidenceConsistent:!options.unsealed,unresolvedContainers:0,threads:[...madeWorkers].map(([role,w])=>({role,ownerPid:1000,threadId:w.identity.threadId,exitObserved:true,exitCode:0,unresolvedRpc:0}))};},
  verifyWorkloadBinding:async b=>({stable:true,manifestSha256:b.manifestSha256})
 };
 const inventoryBytes=Buffer.from('offline inventory'),configuration={ownerPid:1000,launchToken:'parent-launch-token-0001',parentDomain:'parent-test',inventoryBytes,inventorySha256:sha(inventoryBytes),binding:{manifestSha256:H},manifestSha256:H,helperSha256:H,rootIds:['r1','r2']},runtimeHooks={beforeExposure:async()=>{},afterDrain:async()=>{},close:async()=>{}};
 let work;const create=()=>work=createTypedPgCpu1WorkloadForTestV1({kind:'offline-test',binding,runtime,clock,runtimeHooks,configuration});
 const prepare=()=>work.cluster.prepare({deadlineParentMs:5000});
 const launch=()=>work.createLaunch().launch({context,ownershipProtocol:'typed-acquisition-v1'});
 const advance=async ms=>{time+=ms;for(const [id,row]of [...timers])if(row.at<=time){timers.delete(id);row.fn();}for(let i=0;i<30;i++)await Promise.resolve();};
 return {input,binding,p,runtime,clock,configuration,runtimeHooks,calls,nativeImages,madeWorkers,pending,timers,workerConfigurations,powerMessages,create,prepare,launch,advance,get powerPort(){return powerPort;},get work(){return work;}};
}
export async function until(fn){for(let i=0;i<400;i++){if(fn())return;await Promise.resolve();}throw Error('fixture did not reach expected state');}
