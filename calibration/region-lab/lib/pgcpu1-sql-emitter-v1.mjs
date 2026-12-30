import {PGCPU1_SQL,PGCPU1_SETTINGS,isPgCpu1QueryResult,pgCpu1QueryCommand} from './pgcpu1-spec-v1.mjs';
const check=(v,c)=>{if(!v)throw new Error(`PGCPU1_SQL_EMITTER_${c}`);};
const settingsSql="SELECT current_setting('jit') AS jit, current_setting('max_parallel_workers_per_gather') AS max_parallel_workers_per_gather, current_setting('work_mem') AS work_mem, current_setting('statement_timeout') AS statement_timeout";
const commands={jit:'SET jit = off',max_parallel_workers_per_gather:'SET max_parallel_workers_per_gather = 0',work_mem:"SET work_mem = '16MB'",statement_timeout:"SET statement_timeout = '2000ms'"};
const root=x=>typeof x==='string'&&/^[a-z0-9-]{1,96}$/.test(x);

/** Calls the real node-postgres Client API shape. A test supplies fake clients;
 * construction/import never loads pg or opens a socket. No method fabricates PID,
 * settings or checksum results. Physical factory/launch authorization is separate. */
export class PgCpu1SqlEmitter {
  #create;#clients=new Map();#pids=new Set();#roots;#seenRoots=new Set();#jobs=new Set();#traces=[];
  constructor({mode,createClient,rootIds}){check(mode==='source-engineering'&&typeof createClient==='function'&&Array.isArray(rootIds)&&rootIds.length<=50000&&rootIds.every(root)&&new Set(rootIds).size===rootIds.length,'CONFIG');this.#create=createClient;this.#roots=new Set(rootIds);}
  async dispatch(op,p,meta){
    check(p&&['c0','c1'].includes(p.clientId),'CLIENT');const id=p.clientId;
    if(op==='open'){
      check(!this.#clients.has(id),'DUPLICATE_CLIENT');const state={client:null,pid:null,busy:true,closed:false,sets:new Set(),settings:false,oracle:false,sequence:0};this.#clients.set(id,state);
      try{state.client=this.#create({id});check(state.client&&['connect','query','end'].every(k=>typeof state.client[k]==='function'),'DRIVER_INTERFACE');
      await state.client.connect();const pid=state.client.processID;check(Number.isSafeInteger(pid)&&pid>0&&!this.#pids.has(pid),'BACKEND_PID');state.pid=pid;this.#pids.add(pid);return {clientId:id,backendPid:pid};}finally{state.busy=false;}
    }
    const state=this.#clients.get(id);check(state&&p.backendPid===state.pid&&!state.closed&&!state.busy,'CLIENT_STATE');const reserveBeginMs=op==='query'?meta.now():null;state.busy=true;const reserveEndMs=op==='query'?meta.now():null;
    const identity={clientId:id,backendPid:state.pid};
    try{
      if(op==='end'){check(meta.cutoffParentMs!==null,'UNARMED_CLOSE');await state.client.end();state.closed=true;return {...identity,closed:true,remainingJobs:0};}
      if(op==='set'){
        check(!state.oracle&&Object.hasOwn(commands,p.name)&&p.value===PGCPU1_SETTINGS[p.name]&&!state.sets.has(p.name),'SETTING');
        const r=await state.client.query({text:commands[p.name],values:[]});check(r?.command==='SET','SET_ACK');state.sets.add(p.name);return {...identity,applied:true,name:p.name,value:p.value};
      }
      if(op==='settings'){
        check(state.sets.size===4&&!state.settings,'SETTINGS_ORDER');const r=await state.client.query({text:settingsSql,values:[]});const s=r?.rows?.[0];
        check(r?.rowCount===1&&r.rows.length===1&&s&&Object.keys(s).length===4&&Object.entries(PGCPU1_SETTINGS).every(([k,v])=>s[k]===v||k==='statement_timeout'&&s[k]==='2s'),'EFFECTIVE_SETTINGS');state.settings=true;return {...identity,settings:{...s}};
      }
      if(op==='oracle'){check(state.settings&&!state.oracle,'ORACLE_ORDER');const r=await state.client.query(pgCpu1QueryCommand());const result={rowCount:r?.rowCount,rows:r?.rows};check(isPgCpu1QueryResult(result),'CHECKSUM');state.oracle=true;return {...identity,result};}
      check(op==='query'&&state.oracle&&this.#roots.has(p.rootId)&&root(p.jobId)&&!this.#seenRoots.has(p.rootId)&&!this.#jobs.has(p.jobId),'JOB');this.#seenRoots.add(p.rootId);this.#jobs.add(p.jobId);
      const trace={...identity,rootId:p.rootId,jobId:p.jobId,clockDomain:meta.context.remoteDomain,sequence:++state.sequence,enqueuedMs:meta.remoteReceivedMs,reserveBeginMs,reserveEndMs,queryBeginMs:null,queryEndMs:null,releaseBeginMs:null,releaseEndMs:null,querySettled:false,clockCaptureComplete:false,outcome:'pending'};
      this.#traces.push(trace);trace.queryBeginMs=meta.now();let result,errorCode;
      try{const r=await state.client.query({text:PGCPU1_SQL,values:['200000']});result={rowCount:r?.rowCount,rows:r?.rows};if(!isPgCpu1QueryResult(result)){result=undefined;errorCode='QUERY_FAILED';}}catch{errorCode='QUERY_FAILED';}
      trace.querySettled=true;trace.outcome=errorCode?'error':'success';trace.queryEndMs=meta.now();trace.releaseBeginMs=meta.now();state.busy=false;trace.releaseEndMs=meta.now();trace.clockCaptureComplete=true;
      return {...identity,...(result?{result}:{errorCode}),trace};
    }finally{state.busy=false;}
  }
  snapshot(){return {clients:[...this.#clients].map(([id,s])=>({id,backendPid:s.pid,busy:s.busy,closed:s.closed,oracle:s.oracle})),traces:structuredClone(this.#traces),physicalExecutionAuthorized:false};}
}
