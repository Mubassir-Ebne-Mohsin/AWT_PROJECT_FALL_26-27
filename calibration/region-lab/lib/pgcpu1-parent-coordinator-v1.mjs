import {PgCpu1WireBridge} from './pgcpu1-wire-bridge-v1.mjs';
import {PgCpu1WorkerBridge,PgCpu1OwnedBridgeLifecycle,createPgCpu1OwnedTransport,samplePgCpu1Owned,validatePgCpu1ContainmentReply} from './pgcpu1-resource-bridges-v1.mjs';
import {PgCpu1ParentLedger} from './pgcpu1-parent-ledger-v1.mjs';
import {isPgCpu1SourceClosure} from './pgcpu1-source-closure-v1.mjs';
import {validatePgCpu1CausalMonitoring} from './pgcpu1-physical-clock-contract-v1.mjs';
const check=(v,c)=>{if(!v)throw new Error(`PGCPU1_COORDINATOR_${c}`);};
const id=x=>typeof x==='string'&&/^[a-z0-9-]{1,96}$/.test(x);
const defer=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};

/** Source-only composition. No default launcher, native import, driver, timer,
 * network configuration or physical authorization exists in this module. */
export class PgCpu1ParentCoordinator {
  #context;#binding;#deps;#now;#set;#clear;#last=0;#ledger;#roots;#responses;#queue=[];#slots=new Map();#next=0;#issues=new Set();#state='NEW';#run=null;#stop=null;#cutoff=null;#lock=null;#life=null;#transport=null;#worker=null;#sampler=null;#channels=null;#sources=new Map();#serial=0;#timers=new Set();#exposureTimers=new Set();#samples=[];#sampleBusy=false;#samplePromise=null;#tick=0;#raw=[];#bytes=0;#cleanup=null;#startExposure=null;#endExposure=null;#periodic=null;#lastContainment=null;#cutoffAck=null;
  constructor({mode,context,plan,binding,dependencies,now,setTimer,clearTimer}){
    check(mode==='source-engineering'&&context&&['runId','generation','scopeToken','parentDomain'].every(k=>id(context[k]))&&isPgCpu1SourceClosure(binding)&&binding.runtime.nodeSha256===context.binarySha256&&binding.files.some(f=>f.sha256===context.binarySha256)&&binding.files.some(f=>f.sha256===binding.runtime.helperSha256),'CONFIG_BINDING');
    check(dependencies&&['launch','lockCutoff','stopScope','verifyScope','verifyBinding'].every(k=>typeof dependencies[k]==='function')&&typeof now==='function'&&typeof setTimer==='function'&&typeof clearTimer==='function','DEPENDENCIES');
    check(Array.isArray(plan)&&plan.length>0&&plan.length<=50000&&new Set(plan.map(r=>r.id)).size===plan.length&&plan.every((r,i)=>id(r.id)&&Number.isFinite(r.scheduledMs)&&r.scheduledMs>=0&&r.scheduledMs<=120000&&(!i||r.scheduledMs>=plan[i-1].scheduledMs)),'PLAN');
    this.#context=Object.freeze({...context});this.#binding=binding;this.#deps=dependencies;this.#now=now;this.#set=setTimer;this.#clear=clearTimer;this.#ledger=new PgCpu1ParentLedger({context,now:()=>this.#time()});
    this.#roots=plan.map(r=>({...r,offeredParentMs:null,deadlineParentMs:null,admitted:false,clientOutcome:'scheduled',clientTerminalParentMs:null,clientId:null,jobId:`job-${r.id}`,rawOutcome:'not_started',rawSettledParentMs:null}));this.#responses=this.#roots.map(()=>defer());
  }
  #time(){const t=this.#now();check(Number.isFinite(t)&&t>=this.#last&&t>=0&&t<=1e9,'CLOCK');this.#last=t;return t;}
  #fail(code){this.#issues.add(code);for(let i=0;i<this.#roots.length;i++){const r=this.#roots[i];if(['scheduled','pending'].includes(r.clientOutcome)){r.clientOutcome=r.admitted?'error':'not_sent';r.clientTerminalParentMs=this.#last;this.#responses[i].resolve();}}}
  #cancel(timer){if(timer!==null&&timer!==undefined){this.#timers.delete(timer);this.#exposureTimers.delete(timer);try{this.#clear(timer);}catch{this.#fail('TIMER_CLEAR');}}}
  #at(target,callback,onFailure=()=>{},kind='exposure'){let timer=null,rearms=0;const tick=()=>{this.#timers.delete(timer);this.#exposureTimers.delete(timer);try{const t=this.#time();if(t<target){check(++rearms<=32,'EARLY_TIMER');timer=this.#set(tick,target-t);this.#timers.add(timer);if(kind==='exposure')this.#exposureTimers.add(timer);return;}callback();}catch{this.#fail('TIMER_OR_CLOCK');onFailure();}};timer=this.#set(tick,Math.max(0,target-this.#time()));this.#timers.add(timer);if(kind==='exposure')this.#exposureTimers.add(timer);return timer;}
  #bound(label,fn,deadline,onValue=()=>{}){
    const n=++this.#serial,entry={n,label,source:'pending',wrapper:'pending'};this.#sources.set(n,entry);let done=false,timer=null,resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});
    const finish=(good,value)=>{if(done)return;done=true;this.#cancel(timer);entry.wrapper=good?'success':'error';good?resolve(value):reject(new Error(`PGCPU1_COORDINATOR_${label}`));};
    try{check(this.#time()<deadline,'DEADLINE');timer=this.#at(deadline,()=>{this.#fail(`TIMEOUT:${label}`);finish(false);},()=>finish(false),'operation');}catch{entry.source='not_started';finish(false);return promise;}
    Promise.resolve().then(()=>{check(this.#time()<deadline,'DEADLINE');return fn();}).then(value=>{entry.source='fulfilled';try{onValue(value);check(this.#time()<deadline,'LATE');finish(true,value);}catch{this.#fail(`INVALID:${label}`);finish(false);}},()=>{entry.source='rejected';this.#fail(`FAILED:${label}`);finish(false);});return promise;
  }
  #arm(cutoff){check(this.#cutoff===null||this.#cutoff===cutoff,'CUTOFF_RESET');if(this.#cutoff!==null)return;this.#cutoff=cutoff;this.#ledger.freeze(cutoff);
    this.#lock=this.#bound('lock-cutoff',()=>this.#deps.lockCutoff({...this.#context,cutoffParentMs:cutoff}),cutoff,ack=>{check(ack?.parentDomain===this.#context.parentDomain&&ack.cutoffParentMs===cutoff&&Number.isFinite(ack.nativeCutoffParentMs)&&ack.nativeCutoffParentMs<=cutoff&&ack.nativeCutoffParentMs>this.#time(),'CUTOFF_ACK');this.#cutoffAck=structuredClone(ack);});void this.#lock.catch(()=>{});
  }
  #record(request,reply){const item={request:structuredClone(request),reply:structuredClone(reply)};const bytes=Buffer.byteLength(JSON.stringify(item));check(bytes<=131072&&this.#bytes+bytes<=64*1024*1024,'RECORD_BYTES');this.#bytes+=bytes;this.#raw.push(item);}
  #makeChannels(channels){
    check(channels&&['workerSend','samplerSend','containmentSend'].every(k=>typeof channels[k]==='function')&&channels.parentOwnedBrokerCount===1&&channels.resourceWorkerBrokerCount===0&&channels.manifestSha256===this.#binding.manifestSha256,'LAUNCH_CHANNELS');this.#ledger.members();
    const wire=role=>new PgCpu1WireBridge({mode:'injected-fakes',context:{...this.#context,role,remoteDomain:`${role}-clock`},now:()=>this.#time(),send:async request=>{const reply=await channels[`${role}Send`](request);this.#record(request,reply);if(role==='containment'&&request.op==='verify')this.#lastContainment=structuredClone(reply);return reply;}});
    this.#worker=new PgCpu1WorkerBridge({wire:wire('worker'),now:()=>this.#time(),rootIds:this.#roots.map(r=>r.id)});this.#sampler=wire('sampler');
    const owned=createPgCpu1OwnedTransport({worker:this.#worker,samplerWire:this.#sampler,containmentWire:wire('containment'),scopeToken:this.#context.scopeToken,members:this.#ledger.members()});
    this.#transport={...owned,armCleanup:cutoff=>{this.#arm(cutoff);owned.armCleanup(cutoff);},stopOwned:async options=>{await this.#lock;return owned.stopOwned(options);}};
    this.#life=new PgCpu1OwnedBridgeLifecycle({mode:'synthetic-injected-fakes',runId:this.#context.runId,transport:this.#transport,now:()=>this.#time(),setTimer:this.#set,clearTimer:this.#clear});
  }
  #sample(preflight=false){check(!this.#sampleBusy&&this.#cutoff===null,'SAMPLE_STATE');this.#sampleBusy=true;const tick=this.#tick++;
    this.#samplePromise=this.#bound('sample',()=>samplePgCpu1Owned(this.#sampler,{tick,preflight,deadlineParentMs:this.#time()+1500,expectedHelperSha256:this.#binding.runtime.helperSha256}),this.#time()+1500).then(sample=>{this.#samples.push(sample);return sample;}).finally(()=>{this.#sampleBusy=false;});return this.#samplePromise;
  }
  #monitor(target=this.#startExposure+1000){if(this.#state!=='RUNNING')return;this.#periodic=this.#at(target,()=>{if(this.#state!=='RUNNING')return;void this.#sample().then(()=>this.#monitor(target+1000)).catch(()=>this.#fail('MONITOR'));});}
  #terminal(i,outcome,at){const r=this.#roots[i];if(r.clientOutcome!=='pending')return;r.clientOutcome=outcome;r.clientTerminalParentMs=at;this.#responses[i].resolve();}
  #offer(i){if(this.#state!=='RUNNING'||this.#issues.size)return;const r=this.#roots[i],t=this.#time();r.offeredParentMs=t;r.deadlineParentMs=this.#startExposure+r.scheduledMs+1000;
    if(t>=r.deadlineParentMs){r.clientOutcome='not_sent';r.clientTerminalParentMs=r.deadlineParentMs;this.#responses[i].resolve();this.#fail('EXPIRED_SCHEDULE');return;}
    if(this.#queue.length>=128){r.clientOutcome='rejected';r.clientTerminalParentMs=t;this.#responses[i].resolve();return;}
    r.admitted=true;r.clientOutcome='pending';this.#queue.push(i);this.#at(r.deadlineParentMs,()=>this.#terminal(i,'timeout',r.deadlineParentMs));this.#pump();
  }
  #pump(){while(this.#queue.length&&this.#slots.size<2&&!this.#issues.size&&this.#state==='RUNNING'){let clientId;for(let k=0;k<2;k++){const c=`c${(this.#next+k)%2}`;if(!this.#slots.has(c)){clientId=c;this.#next=(this.#next+k+1)%2;break;}}const i=this.#queue.shift(),r=this.#roots[i];r.clientId=clientId;r.rawOutcome='pending';this.#slots.set(clientId,r.jobId);
      try{this.#transport.bindJob(clientId,{rootId:r.id,jobId:r.jobId});void this.#life.execute({clientId,jobId:r.jobId}).then(()=>{const t=this.#time();r.rawOutcome='success';r.rawSettledParentMs=t;this.#slots.delete(clientId);this.#terminal(i,t<r.deadlineParentMs?'success':'timeout',t<r.deadlineParentMs?t:r.deadlineParentMs);this.#pump();}).catch(()=>{r.rawOutcome='unresolved';this.#fail('QUERY');});}catch{r.rawOutcome='unresolved';this.#fail('DISPATCH');}
    }}
  run(){if(this.#run)return this.#run;check(this.#state==='NEW','RUN_STATE');this.#state='STARTING';this.#run=this.#execute();return this.#run;}
  async #execute(){try{
      await this.#bound('binding-before',()=>this.#deps.verifyBinding(this.#binding),this.#time()+5000,proof=>check(proof?.stable===true&&proof.manifestSha256===this.#binding.manifestSha256,'SOURCE_BINDING'));
      check(this.#state==='STARTING','STOPPED_STARTUP');await this.#bound('launch',()=>{check(this.#state==='STARTING','STOPPED_STARTUP');return this.#deps.launch({context:this.#context,binding:this.#binding,registerPersistent:(role,b)=>this.#ledger.registerPersistent(role,b),registerHelper:(requestId,b)=>this.#ledger.registerHelper(requestId,b),finishHelper:(requestId,scopeId,p)=>this.#ledger.finishHelper(requestId,scopeId,p)});},this.#time()+5000,channels=>{this.#channels=channels;if(this.#state==='STARTING')this.#makeChannels(channels);});
      check(this.#state==='STARTING','STOPPED_STARTUP');await this.#life.start();await this.#sample(true);check(!this.#issues.size,'PREFLIGHT');this.#state='RUNNING';this.#startExposure=this.#time();this.#monitor();
      this.#roots.forEach((r,i)=>this.#at(this.#startExposure+r.scheduledMs,()=>this.#offer(i)));await Promise.all(this.#responses.map(d=>d.promise));this.#endExposure=this.#time();this.#cancel(this.#periodic);
      if(!this.#issues.size){if(this.#sampleBusy)await this.#samplePromise;await this.#sample();validatePgCpu1CausalMonitoring(this.#samples,this.#startExposure,this.#endExposure);}
    }catch{this.#fail('RUN_FAILED');}finally{await this.stop();}return this.snapshot();}
  stop(){if(this.#stop)return this.#stop;const previous=this.#state;this.#state='STOPPING';for(const timer of [...this.#exposureTimers])this.#cancel(timer);if(this.#roots.some(r=>['scheduled','pending'].includes(r.clientOutcome)))this.#fail('EARLY_STOP');
    if(this.#queue.length)this.#issues.add('UNEXECUTED_ADMISSION');this.#stop=this.#finish(previous);return this.#stop;}
  async #finish(){let lifeProof=null,scopeProof=null,verified=false,primaryOkay=true;
    try{
      if(this.#life){const pending=this.#life.stop();check(this.#cutoff!==null,'NO_CUTOFF');lifeProof=await this.#bound('lifecycle-stop',()=>pending,this.#cutoff);check(lifeProof?.cleanupComplete===true,'LIFECYCLE_CLEANUP');}
      else{this.#arm(this.#time()+5000);await this.#lock;}
    }catch{primaryOkay=false;this.#fail('CLEANUP_PRIMARY');}
    if(!this.#life||lifeProof?.cleanupComplete!==true){try{check(this.#cutoff!==null,'NO_CUTOFF');await this.#bound('stop-scope',()=>this.#deps.stopScope({...this.#context,cutoffParentMs:this.#cutoff}),this.#cutoff,proof=>check(proof?.stopped===true&&proof.scopeToken===this.#context.scopeToken&&proof.cutoffParentMs===this.#cutoff,'STOP_SCOPE_ACK'));}catch{primaryOkay=false;this.#fail('CLEANUP_FALLBACK');}}
    try{
      scopeProof=await this.#bound('verify-scope',()=>this.#deps.verifyScope({...this.#context,cutoffParentMs:this.#cutoff}),this.#cutoff,proof=>{check(proof?.scopeToken===this.#context.scopeToken&&proof.cutoffParentMs===this.#cutoff&&proof.brokerExited===true&&proof.exitCode===0&&proof.listenerAbsent===true&&proof.unresolvedContainers===0,'SCOPE_PROOF');});
      await this.#bound('binding-after',()=>this.#deps.verifyBinding(this.#binding),this.#cutoff,proof=>check(proof?.stable===true&&proof.manifestSha256===this.#binding.manifestSha256,'SOURCE_BINDING'));
      check(!this.#life||this.#lastContainment!==null,'MISSING_CONTAINMENT');if(this.#lastContainment)validatePgCpu1ContainmentReply({payload:this.#lastContainment.payload,requestId:this.#lastContainment.requestId,bracket:{parentReceivedMs:this.#time()}},{scopeToken:this.#context.scopeToken,cutoffParentMs:this.#cutoff,members:this.#ledger.members()});verified=primaryOkay;
    }catch{this.#fail('CLEANUP');}
    const life=this.#life?.snapshot();for(const r of this.#roots){const job=life?.jobs.find(j=>j.jobId===r.jobId);if(job&&job.sourceOutcome!=='pending'){r.rawOutcome=job.sourceOutcome;r.rawSettledParentMs=job.sourceSettledMs;}}
    const ledger=this.#ledger.snapshot(),pending=[...this.#sources.values()].filter(s=>s.source==='pending').length;
    this.#cleanup={cleanupComplete:verified&&(!this.#life||lifeProof?.cleanupComplete===true)&&scopeProof?.unresolvedContainers===0&&ledger.activeHelpers===0&&ledger.faults.length===0&&pending===0&&this.#last<this.#cutoff,cutoffParentMs:this.#cutoff,pendingSources:pending,activeHelpers:ledger.activeHelpers,physicalCleanupVerified:false};
    this.#state=this.#cleanup.cleanupComplete?'DONE':'UNCERTAIN';return this.#cleanup;
  }
  snapshot(){return {format:'pgcpu1-parent-collector-v1',origin:'source-engineering',context:{...this.#context},manifestSha256:this.#binding.manifestSha256,sourceBinding:structuredClone(this.#binding),cutoffAck:this.#cutoffAck?structuredClone(this.#cutoffAck):null,state:this.#state,issues:[...this.#issues],exposureStartParentMs:this.#startExposure,exposureEndParentMs:this.#endExposure,roots:structuredClone(this.#roots),queuedRootIds:this.#queue.map(i=>this.#roots[i].id),samples:structuredClone(this.#samples),ownership:this.#ledger.snapshot(),sources:structuredClone([...this.#sources.values()]),raw:structuredClone(this.#raw),worker:this.#worker?.snapshot()??null,lifecycle:this.#life?.snapshot()??null,cleanup:this.#cleanup?{...this.#cleanup}:null,physicalExecutionAuthorized:false,qualificationAccepted:false};}
}
