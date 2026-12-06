/** Typed coordinator ownership v2: replaces incompatible legacy V5 broker assumptions
 * with typed-acquisition-v1 host, held PostgreSQL descendant, and Worker thread ownership.
 * Explicitly refuses legacy win32-broker-custodian / protocolVersion:6 / brokerVersion:5 labels. */
import {PgCpu1ParentLedger} from './pgcpu1-parent-ledger-v1.mjs';

const check=(v,c)=>{if(!v)throw new Error(`PGCPU1_TYPED_OWNER_V2_${c}`);};
const id=v=>typeof v==='string'&&/^[a-z0-9-]{1,96}$/.test(v);
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const positive=v=>Number.isSafeInteger(v)&&v>0;
const nonEmpty=v=>typeof v==='string'&&v.length>0&&v.length<=2048;

export const TYPED_OWNERSHIP_PROTOCOL='typed-acquisition-v1';

export class PgCpu1TypedOwnershipV2 {
 #context;#pid;#persistent=new Map();#helpers;#cutoff=null;#faults=[];
 constructor({context,now,ownerPid}){
  check(positive(ownerPid),'PARENT_PID');
  this.#context={...context};
  this.#pid=ownerPid;
  this.#helpers=new PgCpu1ParentLedger({context,now});
 }
 registerPersistent(role,b){
  try{
   check(!this.#cutoff&&!this.#persistent.has(role)&&b&&b.generation===this.#context.generation&&b.scopeToken===this.#context.scopeToken,'CONTEXT');
   // Explicitly refuse legacy V5 broker relabeling or protocol coercion.
   if(role==='broker'||b.kind==='win32-broker-custodian'||Object.hasOwn(b,'brokerVersion')||Object.hasOwn(b,'protocolVersion')){
    throw new Error('PGCPU1_TYPED_OWNER_V2_LEGACY_BROKER_REFUSED');
   }
   if(['sql-worker','resource-worker'].includes(role)){
    check(b.kind==='node-thread'&&b.ownerPid===this.#pid&&positive(b.threadId)&&id(b.launchToken)&&hash(b.entrySha256)&&![...this.#persistent.values()].some(x=>x.kind==='node-thread'&&x.threadId===b.threadId),'THREAD');
   }else if(role==='typed-host'){
    check(b.kind==='typed-acquisition-host-v1'&&b.ownershipProtocol===TYPED_OWNERSHIP_PROTOCOL&&positive(b.pid)&&b.pid!==this.#pid&&/^[1-9][0-9]{0,19}$/.test(b.creationFileTime??'')&&typeof b.nonce==='string'&&/^[a-f0-9]{32}$/.test(b.nonce)&&hash(b.imageSha256)&&nonEmpty(b.imageFileId)&&id(b.containerId)&&id(b.handleLeaseId)&&hash(b.planSha256)&&id(b.launchToken),'TYPED_HOST');
   }else if(role==='postgres'){
    check(b.kind==='typed-managed-postgres-v1'&&positive(b.postmasterPid)&&/^[1-9][0-9]{0,19}$/.test(b.creationFileTime??'')&&hash(b.imageSha256)&&nonEmpty(b.imageFileId)&&id(b.containerId)&&b.heldDescendantVerified===true&&b.runId===this.#context.runId&&id(b.launchToken)&&hash(b.ownerSha256)&&nonEmpty(b.dataDir)&&b.database?.host==='127.0.0.1'&&b.database.port===55470&&b.database.user==='sf_pgcpu1'&&b.database.database==='sf_pgcpu1','POSTGRES');
   }else{
    throw new Error('PGCPU1_TYPED_OWNER_V2_ROLE');
   }
   this.#persistent.set(role,structuredClone({...b,role}));
  }catch(e){this.#faults.push(e.message==='PGCPU1_TYPED_OWNER_V2_LEGACY_BROKER_REFUSED'?'LEGACY_BROKER_REFUSED':'REGISTRATION');throw e;}
 }
 registerHelper(requestId,b){this.#helpers.registerHelper(requestId,b);}
 finishHelper(requestId,scopeId,p){this.#helpers.finishHelper(requestId,scopeId,p);}
 freeze(cutoff){check(this.#cutoff===null||this.#cutoff===cutoff,'CUTOFF');this.#helpers.freeze(cutoff);this.#cutoff=cutoff;}
 members(){
  check(this.#persistent.size===4&&['typed-host','postgres','sql-worker','resource-worker'].every(r=>this.#persistent.has(r)),'MISSING_ROLE');
  return [...this.#persistent.values()].map(x=>structuredClone(x));
 }
 verifyScope(proof){
  check(proof&&proof.coordinatorOwnership===TYPED_OWNERSHIP_PROTOCOL&&proof.heldWorkloadEvidenceConsistent===true&&['runId','generation','scopeToken','parentDomain'].every(k=>proof[k]===this.#context[k])&&proof.cutoffParentMs===this.#cutoff&&Number.isFinite(proof.observedParentMs)&&proof.observedParentMs>=0&&proof.observedParentMs<this.#cutoff&&proof.unresolvedContainers===0,'PROOF_CONTEXT');
  check(!Object.hasOwn(proof,'broker')&&proof.host?.kind==='typed-acquisition-host-v1'&&proof.host.ownershipProtocol===TYPED_OWNERSHIP_PROTOCOL&&!Object.hasOwn(proof.host,'brokerVersion')&&!Object.hasOwn(proof.host,'protocolVersion'),'LEGACY_BROKER_PROOF_REFUSED');
  const members=this.members(),threads=members.filter(x=>x.kind==='node-thread');
  check(Array.isArray(proof.threads)&&proof.threads.length===2,'THREAD_COUNT');
  const seen=new Set();
  for(const p of proof.threads){
   const t=threads.find(t=>t.role===p.role);
   check(t&&!seen.has(p.role)&&p.kind==='node-thread-exit'&&p.threadId===t.threadId&&p.ownerPid===t.ownerPid&&p.launchToken===t.launchToken&&p.exitObserved===true&&[0,1].includes(p.exitCode)&&p.unresolvedRpc===0,'THREAD_EXIT');
   seen.add(p.role);
  }
  const host=this.#persistent.get('typed-host'),hp=proof.host;
  check(hp.pid===host.pid&&hp.creationFileTime===host.creationFileTime&&hp.nonce===host.nonce&&hp.imageSha256===host.imageSha256&&hp.imageFileId===host.imageFileId&&hp.containerId===host.containerId&&hp.handleLeaseId===host.handleLeaseId&&hp.planSha256===host.planSha256,'TYPED_HOST_PROOF');
  const pg=this.#persistent.get('postgres'),pp=proof.postgres;
  const pgStopMethodOk=pp?.mode==='normal'?(pp.normalShutdownInvoked===true&&pp.fallbackJobTerminated===false):(pp?.mode==='emergency'&&pp.normalShutdownInvoked===false&&pp.fallbackJobTerminated===false);
  check(pp?.kind==='typed-pg-stop-v1'&&pp.runId===pg.runId&&pp.launchToken===pg.launchToken&&pp.ownerSha256===pg.ownerSha256&&pp.dataDir===pg.dataDir&&pp.postmasterPid===pg.postmasterPid&&pp.ownerMarkerVerified===true&&pp.startupConfirmed===true&&pp.stopped===true&&pp.pidFileAbsent===true&&pp.listenerAbsent===true&&pp.postmasterExited===true&&pgStopMethodOk,'PG_STOP');
  if(pp.mode==='emergency'){
   const em=proof.emergency;
   check(em&&em.verified===true&&em.originalFileUnavailable===false&&em.normalCapabilityRevoked===true&&hash(em.proofSha256),'EMERGENCY_PROOF');
  }
  const helpers=this.#helpers.snapshot();
  check(helpers.activeHelpers===0&&helpers.faults.length===0&&!this.#faults.length,'UNRESOLVED');
  return {scopeToken:this.#context.scopeToken,cutoffParentMs:this.#cutoff,coordinatorOwnership:TYPED_OWNERSHIP_PROTOCOL,typedHostVerified:true,listenerAbsent:true,unresolvedContainers:0,containmentKind:'threads-typed-acquisition-host-held-pg-jobs',physicalCleanupVerified:false};
 }
 snapshot(){
  const h=this.#helpers.snapshot();
  return {...h,ownershipProtocol:TYPED_OWNERSHIP_PROTOCOL,persistent:this.membersIfPresent(),ownerPid:this.#pid,cutoffParentMs:this.#cutoff,faults:[...h.faults,...this.#faults],topology:'two-node-threads-parent-typed-host-held-pg'};
 }
 membersIfPresent(){return [...this.#persistent.values()].map(x=>structuredClone(x));}
}

export function createPgCpu1TypedTransportV2({worker,samplerWire,ledger,control,runId,now}){
 let cutoff=null,stopping=null,verifying=null;
 return {
  kind:'synthetic-fake',
  ownershipProtocol:TYPED_OWNERSHIP_PROTOCOL,
  createClient:o=>worker.createClient(o),
  bindJob:(c,j)=>worker.bindJob(c,j),
  armCleanup(t){check(cutoff===null||cutoff===t,'CUTOFF');ledger.freeze(t);worker.freezeCleanupCutoff(t);samplerWire.freezeCleanupCutoff(t);cutoff=t;},
  stopOwned(o){
   check(o.runId===runId&&cutoff!==null,'STOP_CONTEXT');
   if(!stopping)stopping=Promise.resolve().then(()=>control.stopOwned({runId,cutoffParentMs:cutoff})).then(p=>{check(p?.stopped===true&&p.runId===runId&&p.cutoffParentMs===cutoff&&now()<cutoff,'STOP_ACK');return {runId,stopped:true};});
   return stopping;
  },
  verifyOwned(o){
   check(o.runId===runId&&stopping&&cutoff!==null,'VERIFY_CONTEXT');
   if(!verifying)verifying=stopping.then(()=>control.verifyOwned({runId,cutoffParentMs:cutoff})).then(p=>{
    ledger.verifyScope(p);
    const w=worker.snapshot(),s=samplerWire.snapshot();
    check(now()<cutoff&&w.pendingJobs===0&&w.wire.pending===0&&w.wire.faults.length===0&&w.clients.every(c=>c.closed)&&s.pending===0&&s.faults.length===0,'PENDING_RPC');
    return {runId,workerStopped:true,clusterStopped:true,listenerAbsent:true,unresolvedContainers:0,physicalCleanupVerified:false};
   });
   return verifying;
  }
 };
}
