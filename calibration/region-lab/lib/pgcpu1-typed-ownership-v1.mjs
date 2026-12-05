import {PgCpu1ParentLedger} from './pgcpu1-parent-ledger-v1.mjs';
const check=(v,c)=>{if(!v)throw new Error(`PGCPU1_TYPED_OWNER_${c}`);};
const id=v=>typeof v==='string'&&/^[a-z0-9-]{1,96}$/.test(v);
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const positive=v=>Number.isSafeInteger(v)&&v>0;
export class PgCpu1TypedOwnership {
  #context;#pid;#persistent=new Map();#helpers;#cutoff=null;#faults=[];
  constructor({context,now,ownerPid}){check(positive(ownerPid),'PARENT_PID');this.#context={...context};this.#pid=ownerPid;this.#helpers=new PgCpu1ParentLedger({context,now});}
  registerPersistent(role,b){try{
    check(!this.#cutoff&&!this.#persistent.has(role)&&b&&b.generation===this.#context.generation&&b.scopeToken===this.#context.scopeToken,'CONTEXT');
    if(['sql-worker','resource-worker'].includes(role)){check(b.kind==='node-thread'&&b.ownerPid===this.#pid&&positive(b.threadId)&&id(b.launchToken)&&hash(b.entrySha256)&&![...this.#persistent.values()].some(x=>x.kind==='node-thread'&&x.threadId===b.threadId),'THREAD');}
    else if(role==='broker'){check(b.kind==='win32-broker-custodian'&&positive(b.pid)&&b.pid!==this.#pid&&id(b.launchToken)&&id(b.sessionId)&&hash(b.binarySha256)&&b.protocolVersion===6&&b.brokerVersion===5,'BROKER');}
    else if(role==='postgres'){check(b.kind==='managed-postgres'&&positive(b.postmasterPid)&&b.runId===this.#context.runId&&id(b.launchToken)&&hash(b.ownerSha256)&&typeof b.dataDir==='string'&&b.dataDir.length>0&&b.database?.host==='127.0.0.1'&&b.database.port===55470&&b.database.user==='sf_pgcpu1'&&b.database.database==='sf_pgcpu1','POSTGRES');}
    else throw Error('PGCPU1_TYPED_OWNER_ROLE');
    this.#persistent.set(role,structuredClone({...b,role}));
  }catch(e){this.#faults.push('REGISTRATION');throw e;}}
  registerHelper(requestId,b){this.#helpers.registerHelper(requestId,b);}
  finishHelper(requestId,scopeId,p){this.#helpers.finishHelper(requestId,scopeId,p);}
  freeze(cutoff){check(this.#cutoff===null||this.#cutoff===cutoff,'CUTOFF');this.#helpers.freeze(cutoff);this.#cutoff=cutoff;}
  members(){check(this.#persistent.size===4&&['broker','postgres','sql-worker','resource-worker'].every(r=>this.#persistent.has(r)),'MISSING_ROLE');return [...this.#persistent.values()].map(x=>structuredClone(x));}
  verifyScope(proof){
    check(proof&&['runId','generation','scopeToken','parentDomain'].every(k=>proof[k]===this.#context[k])&&proof.cutoffParentMs===this.#cutoff&&Number.isFinite(proof.observedParentMs)&&proof.observedParentMs>=0&&proof.observedParentMs<this.#cutoff&&proof.unresolvedContainers===0,'PROOF_CONTEXT');
    const members=this.members(),threads=members.filter(x=>x.kind==='node-thread');check(Array.isArray(proof.threads)&&proof.threads.length===2,'THREAD_COUNT');const seen=new Set();
    for(const p of proof.threads){const t=threads.find(t=>t.role===p.role);check(t&&!seen.has(p.role)&&p.kind==='node-thread-exit'&&p.threadId===t.threadId&&p.ownerPid===t.ownerPid&&p.launchToken===t.launchToken&&p.exitObserved===true&&[0,1].includes(p.exitCode)&&p.unresolvedRpc===0,'THREAD_EXIT');seen.add(p.role);}
    const broker=this.#persistent.get('broker'),bp=proof.broker,s=bp?.shutdown;
    check(bp?.pid===broker.pid&&bp.launchToken===broker.launchToken&&bp.sessionId===broker.sessionId&&bp.childExitObserved===true&&bp.exitCode===0&&s?.cleanupComplete===true&&s.inBudgetVerified===true&&s.exited===true&&s.exitCode===0&&Object.hasOwn(s,'protocolFault')&&[null,false].includes(s.protocolFault)&&Array.isArray(s.unresolvedJobIds)&&s.unresolvedJobIds.length===0&&s.reply?.ok===true&&s.reply.shutdown===true&&s.reply.expiredBeforeOrDuringShutdown===false&&s.reply.inBudgetVerified===true&&s.reply.allVerifiedEmpty===true&&s.reply.unresolvedCount===0,'BROKER_EXIT');
    const pg=this.#persistent.get('postgres'),p=proof.postgres;check(p?.kind==='pg-control-stop'&&p.runId===pg.runId&&p.launchToken===pg.launchToken&&p.ownerSha256===pg.ownerSha256&&p.dataDir===pg.dataDir&&p.postmasterPid===pg.postmasterPid&&p.ownerMarkerVerified===true&&p.startupConfirmed===true&&p.stopped===true&&p.pidFileAbsent===true&&p.listenerAbsent===true,'PG_STOP');
    const helpers=this.#helpers.snapshot();check(helpers.activeHelpers===0&&helpers.faults.length===0&&!this.#faults.length,'UNRESOLVED');
    return {scopeToken:this.#context.scopeToken,cutoffParentMs:this.#cutoff,brokerExited:true,exitCode:0,listenerAbsent:true,unresolvedContainers:0,containmentKind:'threads-managed-pg-win32-helper-jobs',physicalCleanupVerified:false};
  }
  snapshot(){const h=this.#helpers.snapshot();return {...h,persistent:this.membersIfPresent(),ownerPid:this.#pid,cutoffParentMs:this.#cutoff,faults:[...h.faults,...this.#faults],topology:'two-node-threads-parent-broker-managed-pg'};}
  membersIfPresent(){return [...this.#persistent.values()].map(x=>structuredClone(x));}
}

export function createPgCpu1TypedTransport({worker,samplerWire,ledger,control,runId,now}){
  let cutoff=null,stopping=null,verifying=null;
  return {kind:'synthetic-fake',createClient:o=>worker.createClient(o),bindJob:(c,j)=>worker.bindJob(c,j),
    armCleanup(t){check(cutoff===null||cutoff===t,'CUTOFF');ledger.freeze(t);worker.freezeCleanupCutoff(t);samplerWire.freezeCleanupCutoff(t);cutoff=t;},
    stopOwned(o){check(o.runId===runId&&cutoff!==null,'STOP_CONTEXT');if(!stopping)stopping=Promise.resolve().then(()=>control.stopOwned({runId,cutoffParentMs:cutoff})).then(p=>{check(p?.stopped===true&&p.runId===runId&&p.cutoffParentMs===cutoff&&now()<cutoff,'STOP_ACK');return {runId,stopped:true};});return stopping;},
    verifyOwned(o){check(o.runId===runId&&stopping&&cutoff!==null,'VERIFY_CONTEXT');if(!verifying)verifying=stopping.then(()=>control.verifyOwned({runId,cutoffParentMs:cutoff})).then(p=>{ledger.verifyScope(p);const w=worker.snapshot(),s=samplerWire.snapshot();check(now()<cutoff&&w.pendingJobs===0&&w.wire.pending===0&&w.wire.faults.length===0&&w.clients.every(c=>c.closed)&&s.pending===0&&s.faults.length===0,'PENDING_RPC');return {runId,workerStopped:true,clusterStopped:true,listenerAbsent:true,unresolvedContainers:0,physicalCleanupVerified:false};});return verifying;}
  };
}
