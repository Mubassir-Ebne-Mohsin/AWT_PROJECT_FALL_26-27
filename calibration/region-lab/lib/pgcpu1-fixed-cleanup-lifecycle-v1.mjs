import { PGCPU1_SETTINGS,pgCpu1QueryCommand,isPgCpu1QueryResult,verifyPgCpu1SyntheticSetup } from './pgcpu1-spec-v1.mjs';
const check=(ok,code)=>{if(!ok)throw new Error(`PGCPU1_LIFECYCLE_${code}`);};
const id=x=>typeof x==='string'&&/^[a-z0-9-]{1,96}$/.test(x);
const deepFreeze=x=>{for(const v of Object.values(x))if(v&&typeof v==='object')deepFreeze(v);return Object.freeze(x);};
const settingsQuery={text:"SELECT current_setting('jit') AS jit, current_setting('max_parallel_workers_per_gather') AS max_parallel_workers_per_gather, current_setting('work_mem') AS work_mem, current_setting('statement_timeout') AS statement_timeout",values:[]};
const setupCommands=["SET jit = off","SET max_parallel_workers_per_gather = 0","SET work_mem = '16MB'","SET statement_timeout = '2000ms'"];

/** Trusted injected fakes only: no default clock/timer, pg import, connection
 * config, process, filesystem, network target or physical execution binding.
 * Operation budgets are engineering constants, not a physical packet approval. */
export class PgCpu1FixedCleanupLifecycle {
  #fixedCleanup=null;#transport;#clock;#set;#clear;#run;#last=0;#state='NEW';#accepting=false;#startPromise=null;#stopPromise=null;#stopResult=null;
  #startupAbort=new AbortController();#queryAbort=new AbortController();#clients=new Map();#pending=new Map();#history=[];#jobs=new Map();#busy=new Set();#issues=new Set();#serial=0;#unknownHandle=false;
  constructor({mode,runId,now,setTimer,clearTimer,transport}){
    check(mode==='synthetic-injected-fakes'&&id(runId)&&typeof now==='function'&&typeof setTimer==='function'&&typeof clearTimer==='function'&&
      transport?.kind==='synthetic-fake'&&['createClient','stopOwned','verifyOwned'].every(k=>typeof transport[k]==='function'),'CONFIG');
    this.#run=runId;this.#clock=now;this.#set=setTimer;this.#clear=clearTimer;this.#transport=transport;
  }
  #issue(code){this.#issues.add(code);this.#accepting=false;}
  #time(){let t;try{t=this.#clock();}catch{this.#issue('CLOCK');throw new Error('PGCPU1_LIFECYCLE_CLOCK');}if(!Number.isFinite(t)||t<this.#last||t<0||t>1e9){this.#issue('CLOCK');throw new Error('PGCPU1_LIFECYCLE_CLOCK');}this.#last=t;return t;}
  #closing(){return ['STOPPING','STOPPED','UNCERTAIN'].includes(this.#state);}
  #operation(kind,label,fn,deadline,{onValue,onError,allowStopping=false}={}){
    let begin;try{begin=this.#time();}catch{return Promise.reject(new Error('PGCPU1_LIFECYCLE_CLOCK'));}
    if(begin>=deadline){this.#issue(`TIMEOUT:${label}`);return Promise.reject(new Error('PGCPU1_LIFECYCLE_TIMEOUT'));}
    const entry={n:++this.#serial,kind,label,beginMs:begin,wrapper:'pending',source:'pending',timedOut:false,late:false,endMs:null};this.#history.push(entry);
    let done=false,timer=null,rearms=0,resolve,reject;const wrapped=new Promise((yes,no)=>{resolve=yes;reject=no;});
    const finish=(ok,value)=>{if(done)return;done=true;if(timer!==null){try{this.#clear(timer);}catch{this.#issue('TIMER_INFRA');}}entry.wrapper=ok?'fulfilled':'rejected';ok?resolve(value):reject(new Error(`PGCPU1_LIFECYCLE_${value}`));};
    const expire=()=>{if(done)return;let t;try{t=this.#time();}catch{finish(false,'CLOCK');return;}
      if(t<deadline){if(++rearms>32){this.#issue('EARLY_TIMER_EXHAUSTED');finish(false,'EARLY_TIMER_EXHAUSTED');return;}try{timer=this.#set(expire,deadline-t);}catch{this.#issue('TIMER_INFRA');finish(false,'TIMER_INFRA');}return;}
      entry.timedOut=true;this.#issue(`TIMEOUT:${label}`);finish(false,'TIMEOUT');};
    try{timer=this.#set(expire,deadline-begin);}catch{this.#issue('TIMER_INFRA');finish(false,'TIMER_INFRA');return wrapped;}
    const source=Promise.resolve().then(()=>{check(this.#time()<deadline,'TIMEOUT');check(allowStopping||(!this.#closing()&&!done),'STOPPING');return fn();});
    this.#pending.set(entry.n,{entry,source});
    const settled=(value,failed)=>{
      this.#pending.delete(entry.n);entry.source=failed?'rejected':'fulfilled';entry.late=done;let at,clockFailed=false;
      try{at=this.#time();}catch{at=this.#last;clockFailed=true;}entry.endMs=at;
      if(!failed&&onValue){try{onValue(value,at);}catch{failed=true;this.#issue('SOURCE_CALLBACK');}}
      else if(failed&&onError){try{onError(at);}catch{this.#issue('SOURCE_CALLBACK');}}
      if(done)return;
      if(clockFailed){finish(false,'CLOCK');return;}
      if(at>=deadline){entry.timedOut=true;entry.late=true;this.#issue(`TIMEOUT:${label}`);finish(false,'TIMEOUT');}
      else if(failed){this.#issue(`FAILED:${label}`);finish(false,'OPERATION_FAILED');}
      else finish(true,value);
    };
    source.then(v=>settled(v,false),()=>settled(null,true));
    return wrapped;
  }
  start(){
    if(this.#state==='STARTING')return this.#startPromise;
    if(this.#state==='READY'&&this.#accepting)return Promise.resolve(this.snapshot());
    if(this.#state!=='NEW')return Promise.reject(new Error('PGCPU1_LIFECYCLE_START_STATE'));
    this.#state='STARTING';
    this.#startPromise=this.#start();return this.#startPromise;
  }
  async #start(){
    try{
      const deadline=this.#time()+5000;
      const setup=await Promise.all([0,1].map(async index=>{
        const clientId=`c${index}`;
        const client=await this.#operation('factory',`create-${clientId}`,()=>this.#transport.createClient({id:clientId,runId:this.#run,signal:this.#startupAbort.signal}),deadline,
          {onValue:handle=>{if(!handle||!['connect','query','end'].every(k=>typeof handle[k]==='function')){this.#unknownHandle=true;throw new Error('PGCPU1_LIFECYCLE_CLIENT_INTERFACE');}
            check(![...this.#clients.values()].some(c=>c.handle===handle),'DUPLICATE_CLIENT');
            this.#clients.set(clientId,{id:clientId,handle,closed:false,endAttempted:false});if(this.#closing())this.#issue('LATE_CLIENT');}});
        check(!this.#closing(),'STOPPING');
        await this.#operation('connect',`connect-${clientId}`,()=>client.connect({signal:this.#startupAbort.signal}),deadline);
        for(let i=0;i<setupCommands.length;i++){
          const r=await this.#operation('setup',`set-${clientId}-${i}`,()=>client.query({text:setupCommands[i],values:[]},{signal:this.#startupAbort.signal}),deadline);
          check(r?.command==='SET'&&r.rowCount===null&&Array.isArray(r.rows)&&r.rows.length===0,'SET_RESULT');
        }
        const shown=await this.#operation('setup',`settings-${clientId}`,()=>client.query(structuredClone(settingsQuery),{signal:this.#startupAbort.signal}),deadline);
        check(shown?.rowCount===1&&Array.isArray(shown.rows)&&shown.rows.length===1,'SETTINGS_RESULT');
        return {id:clientId,client,settings:structuredClone(shown.rows[0])};
      }));
      for(const c of setup){const s=c.settings;check(s&&Object.keys(s).length===4&&s.jit==='off'&&s.max_parallel_workers_per_gather==='0'&&s.work_mem==='16MB'&&['2s','2000ms'].includes(s.statement_timeout),'EFFECTIVE_SETTINGS');}
      const configured=await Promise.all(setup.map(async c=>({id:c.id,settings:c.settings,oracleResult:await this.#operation('setup',`oracle-${c.id}`,()=>c.client.query(pgCpu1QueryCommand(),{signal:this.#startupAbort.signal}),deadline)})));
      verifyPgCpu1SyntheticSetup(configured);check(!this.#closing(),'STOPPING');this.#state='READY';this.#accepting=true;
      return this.snapshot();
    }catch{
      this.#issue('START_FAILED');await this.stop();throw new Error('PGCPU1_LIFECYCLE_START_FAILED');
    }
  }
  execute({clientId,jobId}){
    if(this.#state!=='READY'||!this.#accepting||!this.#clients.has(clientId)||this.#busy.has(clientId)||!id(jobId)||this.#jobs.has(jobId)||this.#jobs.size>=50000)
      return Promise.reject(new Error('PGCPU1_LIFECYCLE_QUERY_STATE'));
    let deadline;try{deadline=this.#time()+2500;}catch{return Promise.reject(new Error('PGCPU1_LIFECYCLE_CLOCK'));}
    const client=this.#clients.get(clientId),job={clientId,jobId,sourceOutcome:'pending',sourceSettledMs:null,wrapperOutcome:'pending'};
    this.#jobs.set(jobId,job);this.#busy.add(clientId);
    return this.#operation('query',`query-${jobId}`,()=>client.handle.query(pgCpu1QueryCommand(),{signal:this.#queryAbort.signal}),deadline,
      {allowStopping:true,onValue:(r,at)=>{job.sourceOutcome=isPgCpu1QueryResult(r)?'success':'error';job.sourceSettledMs=at;this.#busy.delete(clientId);if(job.sourceOutcome==='error')this.#issue('QUERY_RESULT');},
        onError:at=>{job.sourceOutcome='error';job.sourceSettledMs=at;this.#busy.delete(clientId);}})
      .then(()=>{check(job.sourceOutcome==='success','QUERY_RESULT');job.wrapperOutcome='success';return {jobId,clientId,outcome:'success',origin:'synthetic-injected-fakes'};}).catch(error=>{
        job.wrapperOutcome='error';this.#issue('QUERY_FAILED');throw error;
      });
  }
  freezeCleanupDeadline(deadline){check(Number.isFinite(deadline)&&deadline>=0&&(this.#fixedCleanup===null||this.#fixedCleanup===deadline),'FIXED_CUTOFF');if(this.#fixedCleanup===null){const now=this.#time();check(deadline>=now&&deadline<=now+5000,'FIXED_CUTOFF_RANGE');this.#fixedCleanup=deadline;}}
  stop(){if(this.#stopPromise)return this.#stopPromise;this.#state='STOPPING';this.#accepting=false;this.#startupAbort.abort();this.#stopPromise=this.#stop();return this.#stopPromise;}
  async #stop(){
    let start;try{start=this.#time();}catch{start=this.#last;}const deadline=this.#fixedCleanup??start+5000;
    const current=[...this.#pending.values()].filter(x=>['factory','connect','setup','query'].includes(x.entry.kind)).map(x=>x.source);
    try{await this.#operation('drain','drain',()=>Promise.allSettled(current),Math.min(start+3000,deadline),{allowStopping:true});}catch{this.#issue('INCOMPLETE_DRAIN');}
    this.#queryAbort.abort();
    let stopped=null,proof=null;
    const ending=[...this.#clients.values()].filter(c=>!c.endAttempted).map(c=>{c.endAttempted=true;
      return this.#operation('close',`end-${c.id}`,()=>c.handle.end(),deadline,{allowStopping:true,onValue:()=>{c.closed=true;}});});
    ending.push(this.#operation('containment','stop-owned',()=>this.#transport.stopOwned({runId:this.#run}),deadline,{allowStopping:true,onValue:value=>{stopped=structuredClone(value);}}));
    await Promise.allSettled(ending);
    try{proof=await this.#operation('verify','verify-owned',()=>this.#transport.verifyOwned({runId:this.#run}),deadline,{allowStopping:true});}catch{this.#issue('CLEANUP_PROOF');}
    const complete=stopped?.runId===this.#run&&stopped.stopped===true&&proof?.runId===this.#run&&proof.workerStopped===true&&proof.clusterStopped===true&&
      proof.listenerAbsent===true&&proof.unresolvedContainers===0&&[...this.#clients.values()].every(c=>c.closed)&&this.#pending.size===0&&this.#busy.size===0&&
      !this.#unknownHandle&&!this.#issues.has('CLOCK')&&!this.#issues.has('TIMER_INFRA')&&this.#last<=deadline;
    if(!complete)this.#issue('CLEANUP_UNCERTAIN');this.#state=complete?'STOPPED':'UNCERTAIN';
    this.#stopResult=deepFreeze({origin:'synthetic-injected-fakes',state:this.#state,cleanupComplete:complete,elapsedMs:Math.max(0,this.#last-start),
      unresolvedSources:this.#pending.size,unresolvedJobs:this.#busy.size,unclosedClients:[...this.#clients.values()].filter(c=>!c.closed).map(c=>c.id),
      physicalCleanupVerified:false,physicalExecutionAuthorized:false,fittingAuthorized:false});
    return this.#stopResult;
  }
  snapshot(){const body={cleanupCutoffParentMs:this.#fixedCleanup,origin:'synthetic-injected-fakes',runId:this.#run,state:this.#state,accepting:this.#accepting,issues:[...this.#issues],
      pendingSources:this.#pending.size,busyClients:[...this.#busy],clients:[...this.#clients.values()].map(({id,closed,endAttempted})=>({id,closed,endAttempted})),
      jobs:[...this.#jobs.values()].map(j=>({...j})),history:structuredClone(this.#history),cleanup:this.#stopResult?structuredClone(this.#stopResult):null,
      settingsSpecification:{...PGCPU1_SETTINGS},physicalExecutionAuthorized:false,fittingAuthorized:false};
    check(Buffer.byteLength(JSON.stringify(body))<=64*1024*1024,'SNAPSHOT_BUDGET');return body;
  }
}
