import {PGCPU1_SQL,PGCPU1_SETTINGS,PGCPU1_CHECKSUM,pgCpu1QueryCommand,isPgCpu1QueryResult} from './pgcpu1-spec-v1.mjs';
import {pgCpu1CausalCapture,pgCpu1LocalDuration} from './pgcpu1-physical-clock-contract-v1.mjs';
import {PgCpu1FakeLifecycle} from './pgcpu1-lifecycle-v1.mjs';
const check=(ok,code)=>{if(!ok)throw new Error(`PGCPU1_RESOURCE_${code}`);};
const id=x=>typeof x==='string'&&/^[a-z0-9-]{1,96}$/.test(x);
const setCommands=new Map([["SET jit = off",['jit','off']],["SET max_parallel_workers_per_gather = 0",['max_parallel_workers_per_gather','0']],["SET work_mem = '16MB'",['work_mem','16MB']],["SET statement_timeout = '2000ms'",['statement_timeout','2000ms']]]);
const show="SELECT current_setting('jit') AS jit, current_setting('max_parallel_workers_per_gather') AS max_parallel_workers_per_gather, current_setting('work_mem') AS work_mem, current_setting('statement_timeout') AS statement_timeout";
export class PgCpu1WorkerBridge {
  #wire;#now;#clients=new Map();#jobs=new Map();#seen=new Set();#seenRoots=new Set();#registered;#traces=[];#clientCalls=new Set();
  constructor({wire,now,rootIds}){check(wire&&typeof wire.call==='function'&&wire.snapshot().context.role==='worker'&&typeof now==='function'&&Array.isArray(rootIds)&&rootIds.length<=50000&&rootIds.every(id)&&new Set(rootIds).size===rootIds.length,'WORKER_CONFIG');this.#wire=wire;this.#now=now;this.#registered=new Set(rootIds);}
  #backend(c,p){check(p&&p.clientId===c.id&&p.backendPid===c.backendPid,'SETUP_BACKEND');}
  #deadline(){return this.#wire.snapshot().cutoffParentMs??this.#now()+2500;}
  createClient({id:clientId}){check(['c0','c1'].includes(clientId)&&!this.#clients.has(clientId),'CLIENT');const state={id:clientId,backendPid:null,closed:false,oracle:false,sequence:0,lastReleaseEnd:0,applied:new Set(),settingsObserved:false};this.#clients.set(clientId,state);
    return {connect:()=>this.#wire.call('open',{clientId},{deadlineParentMs:this.#deadline(),capture:p=>{check(p.clientId===clientId&&Number.isSafeInteger(p.backendPid)&&p.backendPid>0&&![...this.#clients.values()].some(c=>c.backendPid===p.backendPid),'BACKEND_PID');state.backendPid=p.backendPid;}}),
      query:async command=>{check(!this.#clientCalls.has(clientId),'CLIENT_BUSY');this.#clientCalls.add(clientId);try{return await this.#query(state,command);}finally{this.#clientCalls.delete(clientId);}},end:async()=>{check(this.#wire.snapshot().cutoffParentMs!==null,'UNARMED_CLOSE');const r=await this.#wire.call('end',{clientId,backendPid:state.backendPid},{deadlineParentMs:this.#deadline(),capture:p=>{check(p.clientId===clientId&&p.backendPid===state.backendPid&&p.closed===true&&p.remainingJobs===0&&!this.#jobs.has(clientId),'CLIENT_CLOSE');state.closed=true;}});return r.payload;}};
  }
  bindJob(clientId,{rootId,jobId}){check(this.#wire.snapshot().cutoffParentMs===null&&this.#clients.get(clientId)?.oracle&&!this.#clients.get(clientId).closed&&this.#registered.has(rootId)&&id(jobId)&&!this.#jobs.has(clientId)&&!this.#seen.has(jobId)&&!this.#seenRoots.has(rootId),'JOB');this.#seen.add(jobId);this.#seenRoots.add(rootId);this.#jobs.set(clientId,{rootId,jobId});}
  async #query(c,command){check(c.backendPid!==null&&!c.closed&&command&&Array.isArray(command.values),'QUERY');
    if(setCommands.has(command.text)){const [name,value]=setCommands.get(command.text);check(command.values.length===0&&!c.oracle&&!c.applied.has(name),'SET');const r=await this.#wire.call('set',{clientId:c.id,backendPid:c.backendPid,name,value},{deadlineParentMs:this.#deadline(),capture:p=>{this.#backend(c,p);check(p.applied===true&&p.name===name&&p.value===value,'SET_ACK');}});c.applied.add(name);return {command:'SET',rowCount:null,rows:[]};}
    if(command.text===show){check(command.values.length===0&&!c.oracle&&c.applied.size===4&&!c.settingsObserved,'SETTINGS');const r=await this.#wire.call('settings',{clientId:c.id,backendPid:c.backendPid},{deadlineParentMs:this.#deadline(),capture:p=>{this.#backend(c,p);const s=p.settings;check(s&&Object.keys(s).length===4&&Object.entries(PGCPU1_SETTINGS).every(([k,v])=>s[k]===v||k==='statement_timeout'&&s[k]==='2s'),'EFFECTIVE_SETTINGS');}});const s=r.payload.settings;c.settingsObserved=true;return {rowCount:1,rows:[structuredClone(s)]};}
    check(command.text===PGCPU1_SQL&&JSON.stringify(command.values)===JSON.stringify(pgCpu1QueryCommand().values),'SQL_ALLOWLIST');
    if(!c.oracle){check(c.settingsObserved,'ORACLE_ORDER');const r=await this.#wire.call('oracle',{clientId:c.id,backendPid:c.backendPid},{deadlineParentMs:this.#deadline(),capture:p=>{this.#backend(c,p);check(isPgCpu1QueryResult(p.result),'ORACLE');}});c.oracle=true;return r.payload.result;}
    const job=this.#jobs.get(c.id);check(job,'MISSING_JOB');
    const r=await this.#wire.call('query',{clientId:c.id,backendPid:c.backendPid,...job},{deadlineParentMs:this.#deadline(),capture:(p,frame)=>{
      const t=p.trace;check(t&&t.rootId===job.rootId&&t.jobId===job.jobId&&t.clientId===c.id&&t.backendPid===c.backendPid&&t.clockDomain===frame.remoteDomain&&t.sequence===c.sequence+1,'TRACE_IDENTITY');
      const keys=['enqueuedMs','reserveBeginMs','reserveEndMs','queryBeginMs','queryEndMs','releaseBeginMs','releaseEndMs'];check(keys.every(k=>Number.isFinite(t[k])&&t[k]>=0)&&keys.every((k,i)=>i===0||t[k]>=t[keys[i-1]])&&t.releaseEndMs<=frame.remoteSentMs,'TRACE_ORDER');
      check(t.reserveBeginMs>=c.lastReleaseEnd&&pgCpu1LocalDuration(t.reserveBeginMs,t.reserveEndMs,t.clockDomain,t.clockDomain)<=.25&&pgCpu1LocalDuration(t.releaseBeginMs,t.releaseEndMs,t.clockDomain,t.clockDomain)<=.25,'TRACE_BRACKET');
      check(isPgCpu1QueryResult(p.result)||p.errorCode==='QUERY_FAILED','QUERY_RESULT');c.sequence++;c.lastReleaseEnd=t.releaseEndMs;this.#traces.push(structuredClone(t));this.#jobs.delete(c.id);
    }});return r.payload.result??{rowCount:0,rows:[]};
  }
  freezeCleanupCutoff(cutoff){this.#wire.freezeCleanupCutoff(cutoff);}
  snapshot(){return {clients:[...this.#clients.values()].map(c=>({...c,applied:[...c.applied]})),pendingJobs:this.#jobs.size,traces:structuredClone(this.#traces),wire:this.#wire.snapshot(),physicalExecutionAuthorized:false};}
}
/** Additive wrapper: auto-failure cleanup freezes the transport cutoff before
 * base lifecycle cleanup starts. No accepted lifecycle source is modified. */
export class PgCpu1OwnedBridgeLifecycle extends PgCpu1FakeLifecycle {
  #transport;#now;#attempted=false;#cutoff=null;#armFailure=false;
  constructor(config){super(config);check(typeof config.transport?.armCleanup==='function','OWNED_LIFECYCLE');this.#transport=config.transport;this.#now=config.now;}
  stop(){if(!this.#attempted){this.#attempted=true;try{const t=this.#now();check(Number.isFinite(t)&&t>=0&&t<=1e9,'PARENT_CLOCK');this.#cutoff=t+5000;this.#transport.armCleanup(this.#cutoff);}catch{this.#armFailure=true;}}return super.stop();}
  snapshot(){return {...super.snapshot(),bridgeCutoffParentMs:this.#cutoff,bridgeArmFailure:this.#armFailure};}
}
function validateSamplerPayload(p,{preflight=false,expectedTick,expectedHelperSha256},requestId,remote){
  check(Number.isSafeInteger(expectedTick)&&expectedTick>=0&&(!preflight||expectedTick===0)&&typeof expectedHelperSha256==='string'&&/^[a-f0-9]{64}$/.test(expectedHelperSha256),'SAMPLER_CONFIG');
  const s=p.sample;check(s&&s.tick===expectedTick&&Number.isFinite(s.availableMiB)&&s.availableMiB>=(preflight?2048:1536)&&Number.isSafeInteger(s.logicalCpus)&&s.logicalCpus>=4,'MEMORY_CPU');
  const power=p.power;check(power&&power.helperSha256===expectedHelperSha256&&power.queryId===requestId&&power.acPower==='Online'&&power.rootExited===true&&power.verifiedEmpty===true&&Array.isArray(power.remainingPids)&&power.remainingPids.length===0,'POWER_OWNERSHIP');
  for(const capture of [s.capturedRemoteMs,power.capturedRemoteMs]){pgCpu1LocalDuration(remote.remoteReceivedMs,capture,remote.remoteDomain,remote.remoteDomain);check(capture<=remote.remoteSentMs,'CAPTURE_ORDER');}
}
export function validatePgCpu1SamplerReply(reply,options){
  validateSamplerPayload(reply.payload,options,reply.requestId,reply.bracket);check(reply.bracket.parentReceivedMs-reply.bracket.parentSentMs<=2000,'SAMPLE_RTT');
  const p=reply.payload;pgCpu1CausalCapture(reply.bracket,p.power.capturedRemoteMs);
  return {...pgCpu1CausalCapture(reply.bracket,p.sample.capturedRemoteMs),availableMiB:p.sample.availableMiB,logicalCpus:p.sample.logicalCpus,acPower:p.power.acPower,physicalSampleVerified:false};
}
export function validatePgCpu1ContainmentReply(reply,expected){
  check(expected&&Array.isArray(expected.members)&&expected.members.length>0&&expected.members.length<=8&&new Set(expected.members.map(m=>m.role)).size===expected.members.length&&new Set(expected.members.map(m=>m.pid)).size===expected.members.length&&
    expected.members.every(m=>id(m.role)&&Number.isSafeInteger(m.pid)&&m.pid>0&&id(m.creationToken)),'EXPECTED_MEMBERS');
  const p=reply.payload;check(p&&p.scopeToken===expected.scopeToken&&p.cutoffParentMs===expected.cutoffParentMs&&reply.bracket.parentReceivedMs<expected.cutoffParentMs&&
    p.brokerExited===true&&p.brokerExitCode===0&&p.listenerAbsent===true&&p.unresolvedContainers===0&&Array.isArray(p.members)&&p.members.length===expected.members.length,'CONTAINMENT');
  const seen=new Set();for(const member of p.members){const e=expected.members.find(x=>x.role===member.role);check(e&&!seen.has(member.role)&&member.pid===e.pid&&member.creationToken===e.creationToken&&
    member.proofRequestId===reply.requestId&&member.exited===true&&member.verifiedEmpty===true&&Array.isArray(member.remainingPids)&&member.remainingPids.length===0,'MEMBERSHIP');seen.add(member.role);}
  return Object.freeze({cleanupComplete:true,physicalCleanupVerified:false,physicalExecutionAuthorized:false});
}
export function samplePgCpu1Owned(wire,{tick,preflight=false,deadlineParentMs,expectedHelperSha256}){
  return wire.call('sample',{tick,preflight},{deadlineParentMs,capture:(payload,frame)=>{validateSamplerPayload(payload,{preflight,expectedTick:tick,expectedHelperSha256},frame.requestId,frame);}}).then(reply=>validatePgCpu1SamplerReply(reply,{preflight,expectedTick:tick,expectedHelperSha256}));
}
export function createPgCpu1OwnedTransport({worker,samplerWire,containmentWire,scopeToken,members}){
  check(worker&&samplerWire&&containmentWire&&id(scopeToken)&&Array.isArray(members)&&members.length>0,'OWNED_CONFIG');
  const context=containmentWire.snapshot().context,w=worker.snapshot().wire.context,resource=samplerWire.snapshot().context;check(context.role==='containment'&&resource.role==='sampler'&&context.scopeToken===scopeToken&&['runId','generation','scopeToken','parentDomain'].every(k=>context[k]===w[k]&&context[k]===resource[k]),'OWNED_CONTEXT');
  const registered=structuredClone(members);let cutoff=null,stopPromise=null,verifyPromise=null;
  return {kind:'synthetic-fake',
    createClient:options=>worker.createClient(options),bindJob:(clientId,job)=>worker.bindJob(clientId,job),
    armCleanup(cutoffParentMs){check(cutoff===null||cutoff===cutoffParentMs,'CUTOFF_RESET');worker.freezeCleanupCutoff(cutoffParentMs);samplerWire.freezeCleanupCutoff(cutoffParentMs);containmentWire.freezeCleanupCutoff(cutoffParentMs);cutoff=cutoffParentMs;},
    stopOwned({runId}){check(runId===context.runId&&cutoff!==null,'STOP_ORDER');if(!stopPromise)stopPromise=containmentWire.call('stop',{scopeToken,cutoffParentMs:cutoff},{deadlineParentMs:cutoff}).then(r=>{check(r.payload.stopped===true&&r.payload.scopeToken===scopeToken&&r.payload.cutoffParentMs===cutoff,'STOP_ACK');return Object.freeze({runId,stopped:true});});return stopPromise;},
    verifyOwned({runId}){check(runId===context.runId&&stopPromise&&cutoff!==null,'VERIFY_ORDER');if(!verifyPromise)verifyPromise=stopPromise.then(()=>containmentWire.call('verify',{scopeToken,cutoffParentMs:cutoff},{deadlineParentMs:cutoff})).then(r=>{
        validatePgCpu1ContainmentReply(r,{scopeToken,cutoffParentMs:cutoff,members:registered});const state=worker.snapshot();
        check(state.pendingJobs===0&&state.wire.pending===0&&state.wire.faults.length===0&&state.clients.every(c=>c.closed),'WORKER_UNRESOLVED');const sampler=samplerWire.snapshot();check(sampler.pending===0&&sampler.faults.length===0,'SAMPLER_UNRESOLVED');
        return Object.freeze({runId,workerStopped:true,clusterStopped:true,listenerAbsent:true,unresolvedContainers:0,physicalCleanupVerified:false});});return verifyPromise;}
  };
}
