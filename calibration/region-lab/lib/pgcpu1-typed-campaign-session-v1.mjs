/** Typed campaign acquisition composition. No import-time I/O or legacy transport coercion. */
import {createNativeObserverRpcV2,assertPrivateObserverRpcV2,closeOwnedObserverRpcsV2} from './pgcpu1-private-observer-rpc-v2.mjs';
import {createNativeAcquisitionPipeV4,closeNativeAcquisitionHosts} from './pgcpu1-acquisition-private-pipe-v4.mjs';
import {createObserverProviderBridgeV1} from './pgcpu1-observer-provider-bridge-v1.mjs';
import {inspectAcquisitionPlan,sameContext,acquisitionHash} from './pgcpu1-acquisition-plan-v1.mjs';
import {inspectCoveragePolicyV2} from './pgcpu1-coverage-policy-v2.mjs';
import {assertPgCpu1CellPermit,verifyPgCpu1CellSource,pgCpu1CellInput} from './pgcpu1-execution-authority-v1.mjs';
import {verifyPgCpu1ObservationGrant} from './pgcpu1-observation-authority-v1.mjs';
import {assertPgCpu1ParentClock} from './pgcpu1-parent-clock-v1.mjs';
const check=(v,c)=>{if(!v)throw Error('PGCPU1_TYPED_CAMPAIGN_'+c);};
const sessions=new WeakMap();
function create({context,ownerPid,grant,plan,policy,journal,catalogBytes,catalogSha256,clock,assertActive,openObserver,openControl,closeOwned,testOnly}){
 const p=inspectAcquisitionPlan(plan),coverage=inspectCoveragePolicyV2(policy);
 check(sameContext(context,p.context)&&coverage.basePlan===plan&&coverage.catalogSha256===catalogSha256&&acquisitionHash(catalogBytes)===catalogSha256,'SCOPE_AND_CATALOG');
 check(Number.isSafeInteger(ownerPid)&&ownerPid>0&&['now','setTimer','clearTimer'].every(k=>typeof clock?.[k]==='function'),'CONFIG');
 let phase='new',starting=null,observer=null,control=null,bridge=null,parent=null,closing=null,cutoff=null,closeResult=null,startDeadline=null;
 const faults=[],threads=new Map(),nonces=new Set(),cleanupSources=[];
 const record=e=>{if(faults.length<64)faults.push(String(e?.message??e));};
 const active=()=>{assertActive(false);check(phase==='ready'&&!closing&&!faults.length,'NOT_READY');};
 function validDeadline(deadline){check(Number.isFinite(deadline)&&deadline>clock.now()&&deadline-clock.now()<=5000,'DEADLINE');}
 function cleanupBound(source,label){
  const state={label,state:'pending',late:false};cleanupSources.push(state);
  return new Promise((resolve,reject)=>{let done=false,timer,rearms=0;
   const end=(error,value)=>{if(done)return;done=true;if(timer!==undefined)clock.clearTimer(timer);error?reject(error):resolve(value);};
   const expire=()=>{const left=cutoff-clock.now();if(left>0&&++rearms<=32){timer=clock.setTimer(expire,left);return;}end(Error('PGCPU1_TYPED_CAMPAIGN_CLEANUP_TIMEOUT:'+label));};
   Promise.resolve(source).then(value=>{state.state='fulfilled';state.late=done||clock.now()>=cutoff;end(state.late?Error('PGCPU1_TYPED_CAMPAIGN_CLEANUP_LATE:'+label):null,value);},error=>{state.state='rejected';state.late=done;end(error);});
   if(clock.now()>=cutoff)expire();else timer=clock.setTimer(expire,cutoff-clock.now());
  });
 }
 function close({deadlineParentMs}){
  if(closing){check(cutoff===deadlineParentMs,'CUTOFF_RESET');return closing;}
  check(Number.isFinite(deadlineParentMs),'CUTOFF');cutoff=deadlineParentMs;phase='closing';
  // Fence synchronously. Join startup before release so late acquisitions cannot escape ownership.
  const pendingStart=starting;
  closing=Promise.resolve().then(async()=>{
   let joined=true;
   if(pendingStart){let timer;try{await new Promise((resolve,reject)=>{const left=cutoff-clock.now();if(left<=0)return reject(Error('PGCPU1_TYPED_CAMPAIGN_STARTUP_JOIN_TIMEOUT'));timer=clock.setTimer(()=>reject(Error('PGCPU1_TYPED_CAMPAIGN_STARTUP_JOIN_TIMEOUT')),left);pendingStart.then(resolve,reject);});}catch(e){joined=false;record(e);}finally{if(timer!==undefined)clock.clearTimer(timer);}}
   const releases=[];
   if(bridge){try{const result=await cleanupBound(bridge.finalize({cutoffMs:cutoff}),'bridge');releases.push({source:'bridge',ok:result.evidenceConsistent===true,result});}catch(e){record(e);releases.push({source:'bridge',ok:false,error:e.message});}}
   // Registries include partially constructed hosts even if their factories rejected.
   let residual=[];try{residual=await Promise.allSettled(closeOwned({observer,control,deadlineParentMs:cutoff,bridgeClosed:!!bridge}).map((source,i)=>cleanupBound(source,'owned-'+i)));}catch(e){record(e);}
   for(const r of residual){if(r.status==='rejected'){record(r.reason);releases.push({source:'owned',ok:false,error:String(r.reason.message)});}else{const list=Array.isArray(r.value)?r.value:[r.value];for(const value of list)releases.push({source:'owned',ok:value?.evidenceConsistent===true||value?.transportClosed===true,result:value});}}
   if(!joined||clock.now()>=cutoff||!releases.length||releases.some(r=>!r.ok))record('PGCPU1_TYPED_CAMPAIGN_CLEANUP_UNCONFIRMED');
   phase='closed';closeResult={closed:joined&&faults.length===0&&releases.length>0&&releases.every(r=>r.ok),releases,cutoffParentMs:cutoff,complete:false,physicalQualified:false,faults:[...faults]};return structuredClone(closeResult);
  });return closing;
 }
 const api=Object.freeze({
  start({deadlineParentMs,hardStopMs}){
   check(phase==='new'&&!starting,'START_ONCE');validDeadline(deadlineParentMs);check(Number.isFinite(hardStopMs)&&hardStopMs>=deadlineParentMs,'HARD_STOP');assertActive(false);startDeadline=deadlineParentMs;phase='starting';
   starting=Promise.resolve().then(async()=>{
    try{
     observer=await openObserver({deadlineParentMs,hardStopMs});assertPrivateObserverRpcV2(observer,grant);check(!closing&&clock.now()<startDeadline,'START_FENCED');
     parent=Object.freeze(observer.nodeIdentity({role:'parent',threadId:0,nonce:'typed-parent-'+context.scopeToken}));check(parent.pid===ownerPid&&parent.scopeToken===context.scopeToken,'PARENT_SCOPE');
     control=await openControl({observer,deadlineParentMs});check(!closing&&clock.now()<startDeadline,'START_FENCED');
     await control.pipe.bindPlan({value:plan,policy,profiles:control.profiles,deadlineMs:deadlineParentMs,hardStopMs});check(!closing&&clock.now()<startDeadline,'START_FENCED');
     bridge=await createObserverProviderBridgeV1({observer,grant,pipe:control.pipe,plan,policy,journal,catalogBytes,catalogSha256,clock,deadlineParentMs});check(!closing&&clock.now()<startDeadline,'START_FENCED');phase='ready';
     return {ready:true,identity:structuredClone(parent),complete:false,physicalQualified:false};
    }catch(e){record(e);if(!closing)phase='failed';else{
     // A timed-out startup may return a host after the cleanup join. Release it
     // at the original cutoff too; it can never turn failed cleanup into success.
     try{const r=await Promise.allSettled(closeOwned({observer,control,deadlineParentMs:cutoff,bridgeClosed:false}).map((source,i)=>cleanupBound(source,'late-owned-'+i)));for(const x of r)if(x.status==='rejected')record(x.reason);}catch(error){record(error);}
    }throw e;}
   });return starting;
  },
  parentIdentity(){active();return structuredClone(parent);},
  bindThread({role,threadId,nonce,ack}){
   active();check(['sql-worker','resource-worker'].includes(role)&&Number.isSafeInteger(threadId)&&threadId>0&&typeof nonce==='string'&&/^[a-z0-9-]{16,128}$/.test(nonce),'THREAD_INPUT');
   check(!threads.has(role)&&![...threads.values()].some(x=>x.threadId===threadId)&&!nonces.has(nonce),'THREAD_REPLAY');
   const expected={imageId:role,role,pid:parent.pid,threadId,nonce,creationToken:parent.creationToken,scopeToken:context.scopeToken};
   check(ack&&sameContext(ack.context,context)&&ack.entryObserved===true&&ack.complete===true&&Array.isArray(ack.issues)&&ack.issues.length===0&&Object.keys(expected).every(k=>ack.identity?.[k]===expected[k]),'THREAD_HANDSHAKE');
   const value=Object.freeze({...expected});threads.set(role,value);nonces.add(nonce);return {...value,jsHandshakeVerified:true,nativeThreadVerified:false};
  },
  beginCreate(request){active();return bridge.beginCreate(request);},
  pump(options){active();return bridge.pump(options);},
  beforeExposure(){active();check(threads.size===2,'WORKERS_MISSING');throw Error('PGCPU1_TYPED_CAMPAIGN_RUNTIME_BASELINE_UNAVAILABLE');},
  close,
  async sealEvidence(input){check(phase==='closed'&&closeResult?.closed===true,'CLOSE_FIRST');const result=await bridge.sealEvidence(input);return {...result,complete:false,physicalQualified:false};},
  capture(){check(phase==='closed','CAPTURE_BEFORE_CLOSE');const bytes=x=>Buffer.isBuffer(x)?{encoding:'base64',bytes:x.toString('base64')}:Array.isArray(x)?x.map(bytes):x&&typeof x==='object'?Object.fromEntries(Object.entries(x).map(([k,v])=>[k,bytes(v)])):x;
   const evidenceBytes=Buffer.from(JSON.stringify({format:'pgcpu1-typed-campaign-runtime-pending-v1',context,parent,threads:[...threads.values()],closeResult,observer:observer?.snapshot()??null,raw:observer?Object.fromEntries(Object.entries(observer.raw()).map(([k,rows])=>[k,rows.map(b=>b.toString('base64'))])):null,rawControl:control?bytes(control.pipe.transcript()):null,rawBridge:bridge?bytes(bridge.raw()):null,bridge:bridge?.snapshot()??null,faults:[...faults],blockers:['MODULE_BASELINE_AND_THREAD_RUNTIME_COVERAGE_UNQUALIFIED'],complete:false,physicalQualified:false})+'\n');check(evidenceBytes.length<=16777216,'CAPTURE_BUDGET');return {evidenceBytes,evidenceSha256:acquisitionHash(evidenceBytes),savedEvidenceConsistent:false,complete:false,physicalQualified:false};},
  snapshot(){return {phase,startDeadline,cutoffParentMs:cutoff,parent:structuredClone(parent),threads:structuredClone([...threads.values()]),faults:[...faults],cleanupSources:structuredClone(cleanupSources),closeResult:structuredClone(closeResult),complete:false,physicalQualified:false};}
 });sessions.set(api,{testOnly,context});return api;
}
/** Test-only composition cannot be passed to the native entry. All resources remain fake. */
export function createTypedCampaignSessionForTestV1(options){check(options.testOnly===true&&typeof options.openObserver==='function'&&typeof options.openControl==='function'&&typeof options.closeOwned==='function','TEST_FACTORIES');return create({...options,grant:null,assertActive:()=>{},testOnly:true});}
/** Genuine factories and authority are fixed; callers cannot substitute a success DTO. */
export function createNativeTypedCampaignSessionV1({executionPermit,observationGrant,plan,policy,journal,catalogBytes,catalogSha256,clock}){
 assertPgCpu1CellPermit(executionPermit,{action:'verify',native:true});verifyPgCpu1CellSource(executionPermit);
 const s=verifyPgCpu1ObservationGrant(observationGrant,{native:true,parentOnly:true});assertPgCpu1ParentClock(clock,{...clock,native:true});
 check(pgCpu1CellInput(executionPermit,'tdh-catalog').sha256===catalogSha256&&s.ownerPid===executionPermit.ownerPid,'NATIVE_BINDING');
 return create({context:{...s.context,sessionId:observationGrant.sessionId},ownerPid:executionPermit.ownerPid,grant:observationGrant,plan,policy,journal,catalogBytes,catalogSha256,clock,testOnly:false,
  assertActive:cleanup=>{assertPgCpu1CellPermit(executionPermit,{action:cleanup?'verify':'sample',native:true});if(!cleanup)verifyPgCpu1CellSource(executionPermit);},
  openObserver:options=>createNativeObserverRpcV2({executionPermit,observationGrant,clock,...options}),
  openControl:({observer,deadlineParentMs})=>createNativeAcquisitionPipeV4({executionPermit,observationGrant,observationTransport:observer,clock,deadlineMs:deadlineParentMs}),
  closeOwned:({deadlineParentMs})=>[closeNativeAcquisitionHosts({executionPermit,deadlineMs:deadlineParentMs}),closeOwnedObserverRpcsV2({executionPermit,deadlineParentMs})]
 });
}
export function assertTypedCampaignSessionV1(session,{native=false}={}){const s=sessions.get(session);check(s&&(!native||!s.testOnly),'PRIVATE_SESSION');return s;}
