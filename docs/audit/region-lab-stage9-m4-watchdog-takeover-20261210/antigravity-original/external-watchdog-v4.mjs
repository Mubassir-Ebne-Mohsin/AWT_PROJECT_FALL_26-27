/**
 * S9-M4 V4 external watchdog core. SOURCE ONLY: every boundary (clock, process table, kill, persistence,
 * transport) is injected. It owns the workload as a separate process; it never shares an event loop with it.
 * It never grants acceptance and never trusts the workload's own cleanup claim.
 */
import {validatePlan} from './analysis.mjs';
export const watchdogLimits=Object.freeze({setupMs:5000,cleanupMs:5000,normalStopMs:1000,persistMs:1000,heartbeatIntervalMs:250,heartbeatStaleMs:2000,snapshotIntervalMs:1000,killAttempts:3,killRetryMs:200,maxMessages:20000,maxTracked:64,maxSnapshotEntries:4096});
const KINDS=new Set(['hello','heartbeat','phase','done','fatal']);
const KEYS=new Set(['v','runId','nonce','pid','seq','kind','phase','claimsCleanup','digest']);
const PHASES=new Set(['acquiring','acquired','capturing']);
const key=e=>e.pid+':'+e.createdAt;
export function validateWatchdogMessage(m){
  if(!m||typeof m!=='object'||Array.isArray(m)||Object.keys(m).some(k=>!KEYS.has(k)))return false;
  if(m.v!==1||typeof m.runId!=='string'||typeof m.nonce!=='string'||!Number.isSafeInteger(m.pid)||m.pid<1||!Number.isSafeInteger(m.seq)||m.seq<0||!KINDS.has(m.kind))return false;
  if(m.kind==='phase'&&!PHASES.has(m.phase))return false;if(m.kind!=='phase'&&m.phase!==undefined)return false;
  if(m.kind==='done'&&(typeof m.claimsCleanup!=='boolean'||!/^[a-f0-9]{64}$/.test(m.digest??'')))return false;
  if(m.kind!=='done'&&(m.claimsCleanup!==undefined||m.digest!==undefined))return false;return true;
}
export function createExternalWatchdog({plan,clock,proc,persist,runId,nonce,selfPid,limits=watchdogLimits}){
  if(typeof clock?.now!=='function'||typeof clock?.at!=='function'||!['spawn','snapshot','killTree','killPid'].every(k=>typeof proc?.[k]==='function')||typeof persist?.record!=='function'||typeof runId!=='string'||typeof nonce!=='string'||nonce.length<16||!Number.isSafeInteger(selfPid)||limits!==watchdogLimits)throw Error('INVALID_WATCHDOG_BINDING');
  const planSha256=validatePlan(plan),timers=new Set(),problems=[],contradictions=[],counters={messages:0,stale:0,foreign:0,duplicate:0,malformed:0,late:0};
  let prev=-1,clockValid=true,handle=null,rootPid=null,seq=-1,helloSeen=false,acquired=false,accepting=true,endReason=null,endResolve,exited=false,exitInfo=null,exitResolve,forced=false,killAttempts=0,cancelRequested=null,snapshotBusy=false,lastSnapshotMs=null,endObservedMs=null,childDone=null,spawned=false,started=false,finalState=null,spawnedAtMs=null,lastBeatMs=null;
  const tracked=new Map(),endPromise=new Promise(r=>{endResolve=r;}),exitPromise=new Promise(r=>{exitResolve=r;});
  const now=()=>{try{const t=clock.now();if(!Number.isFinite(t)||t<prev)throw Error('WATCHDOG_CLOCK_INVALID');prev=t;return t;}catch(e){if(clockValid){clockValid=false;problems.push('CLOCK:'+e.message);}return Math.max(prev,0);}};
  const end=r=>{if(endReason!==null)return;endReason=r;endResolve(r);};
  const arm=(at,fn)=>{let cancel;cancel=clock.at(at,()=>{timers.delete(cancel);fn();});timers.add(cancel);return()=>{if(timers.delete(cancel))cancel();};};
  const bounded=(fn,cutoff,what)=>new Promise((resolve,reject)=>{let done=false,cancel;const fin=(e,v)=>{if(done)return;done=true;if(cancel)cancel();e?reject(e):resolve(v);};try{if(now()>=cutoff)throw Error(what+':CUTOFF');cancel=arm(cutoff,()=>fin(Error(what+':CUTOFF')));Promise.resolve().then(fn).then(v=>fin(null,v),e=>fin(e));}catch(e){fin(e);}});
  const sleepUntil=t=>new Promise(r=>{if(t<=now())return r();arm(t,r);});
  let cutoffs=null,runPromise=null;
  function receive(m){
    if(!validateWatchdogMessage(m)){counters.malformed++;return;}
    if(++counters.messages>limits.maxMessages){contradictions.push('MESSAGE_BUDGET');end('MESSAGE_BUDGET');return;}
    if(m.runId!==runId||m.nonce!==nonce){counters.foreign++;return;}
    if(!accepting||endReason!==null){counters.late++;if(m.kind==='done'&&forced)contradictions.push('DONE_AFTER_FORCE');return;}
    if(rootPid===null||m.pid!==rootPid){contradictions.push('MESSAGE_PID_MISMATCH');end('OWNERSHIP_CONTRADICTION');return;}
    if(m.seq<=seq){counters[m.seq===seq?'duplicate':'stale']++;return;}
    seq=m.seq;const t=now();
    if(m.kind==='hello'){if(helloSeen){counters.duplicate++;return;}helloSeen=true;lastBeatMs=t;return;}
    if(!helloSeen){contradictions.push('MESSAGE_BEFORE_HELLO');end('OWNERSHIP_CONTRADICTION');return;}
    lastBeatMs=t;
    if(m.kind==='phase'){if(m.phase==='acquired')acquired=true;return;}
    if(m.kind==='done'){childDone={claimsCleanup:m.claimsCleanup,digest:m.digest};end('DONE');return;}
    if(m.kind==='fatal')end('CHILD_FATAL');
  }
  function mergeSnapshot(snap){
    if(!snap||snap.verified!==true||!Array.isArray(snap.entries)||snap.entries.length>limits.maxSnapshotEntries)throw Error('SNAPSHOT_UNVERIFIED');
    const entries=snap.entries;for(const e of entries)if(!Number.isSafeInteger(e?.pid)||!Number.isFinite(e.createdAt)||!Number.isSafeInteger(e.parentPid))throw Error('SNAPSHOT_MALFORMED');
    for(const e of entries)if(e.marker===nonce&&!tracked.has(key(e))){if(rootPid!==null&&e.pid!==rootPid)contradictions.push('EXTRA_MARKER_PROCESS:'+e.pid);tracked.set(key(e),{pid:e.pid,createdAt:e.createdAt,parentPid:e.parentPid,image:e.image??null,root:e.pid===rootPid});}
    const root=entries.find(e=>e.pid===rootPid);if(root&&root.marker!==nonce&&![...tracked.values()].some(x=>x.root)){contradictions.push('ROOT_IDENTITY_MISMATCH');}
    if(rootPid!==null&&![...tracked.values()].some(x=>x.root))for(const e of entries)if(e.parentPid===rootPid&&e.pid!==rootPid&&!tracked.has(key(e)))tracked.set(key(e),{pid:e.pid,createdAt:e.createdAt,parentPid:e.parentPid,image:e.image??null,root:false});
    let grew=true;while(grew){grew=false;for(const e of entries){if(tracked.has(key(e)))continue;for(const p of tracked.values())if(e.parentPid===p.pid&&e.createdAt>=p.createdAt){tracked.set(key(e),{pid:e.pid,createdAt:e.createdAt,parentPid:e.parentPid,image:e.image??null,root:false});grew=true;break;}}}
    if(tracked.size>limits.maxTracked){contradictions.push('DESCENDANT_BUDGET');}
    const alive=new Set(entries.map(key));return[...tracked.entries()].filter(([k])=>alive.has(k)).map(([,v])=>v);
  }
  async function takeSnapshot(cutoff){return mergeSnapshot(await bounded(()=>proc.snapshot(),cutoff,'SNAPSHOT'));}
  function pollSnapshot(){if(snapshotBusy)return;snapshotBusy=true;lastSnapshotMs=now();takeSnapshot(cutoffs.runCutoffMs).then(()=>{},e=>{problems.push('MONITOR_SNAPSHOT:'+e.message);}).finally(()=>{snapshotBusy=false;});}
  function monitor(next){
    arm(next,()=>{if(!accepting||endReason!==null)return;const t=now();
      if(helloSeen&&t-lastBeatMs>limits.heartbeatStaleMs){end('EVENT_LOOP_STALL');return;}
      if(lastSnapshotMs===null||t-lastSnapshotMs>=limits.snapshotIntervalMs)pollSnapshot();
      monitor(Math.max(next+limits.heartbeatIntervalMs,t));});
  }
  async function settleProcesses(cutoff,forceFirst){
    let mustKill=forceFirst,verified=false;
    for(let attempt=0;attempt<limits.killAttempts+1;attempt++){
      if(mustKill){forced=true;killAttempts++;const targets=[...tracked.values()].filter(x=>x.root);
        try{if(handle)await bounded(()=>proc.killTree({pid:rootPid,createdAt:targets[0]?.createdAt??null}),cutoff,'KILL_TREE');}catch(e){problems.push('KILL_TREE:'+e.message);}
        let survivors=[];try{survivors=await takeSnapshot(cutoff);}catch(e){problems.push('SNAPSHOT:'+e.message);survivors=null;}
        if(survivors)for(const s of survivors)if(s.pid!==rootPid)try{await bounded(()=>proc.killPid({pid:s.pid,createdAt:s.createdAt}),cutoff,'KILL_PID');}catch(e){problems.push('KILL_PID:'+e.message);}
        try{await sleepUntil(Math.min(cutoff,now()+limits.killRetryMs));}catch{}
      }
      let alive;try{alive=await takeSnapshot(cutoff);}catch(e){problems.push('SNAPSHOT:'+e.message);return false;}
      if(alive.length===0){verified=true;break;}
      mustKill=true;if(now()>=cutoff)break;
    }
    return verified;
  }
  async function main(){
    let t0;try{t0=now();
      const runCutoffMs=t0+limits.setupMs+plan.warmupMs+plan.measurementMs+plan.drainMs;cutoffs={start:t0,setupCutoffMs:t0+limits.setupMs,runCutoffMs,absoluteCutoffMs:runCutoffMs+limits.cleanupMs};
      if(cancelRequested!==null)throw Error('CANCELLED_BEFORE_INTENT');
      await bounded(()=>persist.record('intent',{runId,nonce,planSha256,cutoffs,selfPid}),Math.min(cutoffs.setupCutoffMs,t0+limits.persistMs),'INTENT_PERSIST');
      if(cancelRequested!==null)throw Error('CANCELLED_BEFORE_SPAWN');
      started=true;
      try{handle=proc.spawn({runId,nonce});}catch(e){problems.push('SPAWN:'+e.message);throw e;}
      if(!handle||!Number.isSafeInteger(handle.pid)||handle.pid<1||handle.pid===selfPid||!['onMessage','onExit','onError','send'].every(k=>typeof handle[k]==='function'))throw Error('INVALID_WORKLOAD_HANDLE');
      rootPid=handle.pid;spawned=true;spawnedAtMs=now();handle.onMessage(receive);handle.onExit(info=>{if(exited){counters.late++;return;}exited=true;exitInfo=info??null;exitResolve();if(endReason===null)end('CHILD_EXIT_EARLY');});handle.onError(e=>{problems.push('CHILD_ERROR:'+(e?.message??e));end('CHILD_ERROR');});
      arm(cutoffs.setupCutoffMs,()=>{if(!acquired&&endReason===null)end('ACQUISITION_CUTOFF');});
      arm(cutoffs.runCutoffMs,()=>{if(endReason===null)end('EXECUTION_CUTOFF');});
      pollSnapshot();monitor(spawnedAtMs+limits.heartbeatIntervalMs);
      if(cancelRequested!==null)end('CANCELLED');
      try{await bounded(()=>persist.record('spawned',{runId,pid:rootPid}),cutoffs.setupCutoffMs,'SPAWN_PERSIST');}catch(e){problems.push('SPAWN_PERSIST:'+e.message);end('SPAWN_RECORD_FAILED');}
      await endPromise;
    }catch(e){problems.push('EXECUTION:'+String(e?.message??e));end('EXECUTION_ERROR');}
    return closeOut();
  }
  async function closeOut(){
    accepting=false;const observed=cutoffs?now():0;endObservedMs=cutoffs?observed:null;
    if(!cutoffs){return finish(null,false);}
    const cleanupCutoffMs=Math.min(cutoffs.absoluteCutoffMs,observed+limits.cleanupMs),normalCutoffMs=Math.min(cleanupCutoffMs,observed+limits.normalStopMs);cutoffs.cleanupCutoffMs=cleanupCutoffMs;cutoffs.normalCutoffMs=normalCutoffMs;
    let verified=false;
    if(started){
      const normal=endReason==='DONE'&&contradictions.length===0&&!exited;
      if(normal){try{handle.send({v:1,kind:'stop',runId,nonce});await bounded(()=>exitPromise,normalCutoffMs,'NORMAL_EXIT');}catch(e){problems.push('NORMAL_STOP:'+e.message);}}
      verified=await settleProcesses(cleanupCutoffMs,!exited);
      if(handle)try{handle.closeChannel?.();}catch(e){problems.push('CHANNEL_CLOSE:'+e.message);}
    }else verified=await settleProcesses(cleanupCutoffMs,false).catch(()=>false);
    if(spawned&&![...tracked.values()].some(x=>x.root))contradictions.push('ROOT_IDENTITY_NEVER_ESTABLISHED');
    if(childDone&&childDone.claimsCleanup!==true){contradictions.push('CHILD_REPORTED_UNCLEAN');}
    const t=now();if(t>cleanupCutoffMs){verified=false;problems.push('CLEANUP_CUTOFF_EXCEEDED');}
    if(!clockValid)verified=false;
    return finish(cleanupCutoffMs,verified);
  }
  async function finish(cleanupCutoffMs,processesClosed){
    for(const c of [...timers])try{c();}catch(e){problems.push('TIMER_CANCEL:'+e.message);}timers.clear();
    const result={scope:'EXTERNAL_WATCHDOG_V4_NOT_ACCEPTANCE',acceptance:false,physicalProvenanceVerified:false,productionCalibrated:false,runId,nonce,planSha256,selfPid,rootPid,spawned,spawnedAtMs,lastBeatMs,endObservedMs,endReason,forced,killAttempts,exitInfo,childDone,counters:{...counters},descendantsSeen:[...tracked.values()].map(({pid,createdAt,image,root})=>({pid,createdAt,image,root})),cutoffs:cutoffs&&{...cutoffs},problems:[...problems],contradictions:[...contradictions]};
    const closureVerified=processesClosed&&contradictions.length===0&&timers.size===0;result.closureVerified=closureVerified;
    let persisted=false;const absolute=cutoffs?.absoluteCutoffMs;
    if(absolute!==undefined)try{const r=await bounded(()=>persist.record('terminal',structuredClone(result)),absolute,'TERMINAL_PERSIST');persisted=r?.durable===true;if(!persisted)problems.push('PERSIST_NOT_DURABLE');}catch(e){problems.push('PERSIST:'+e.message);}
    else problems.push('NO_CUTOFFS');
    for(const c of [...timers])try{c();}catch{}timers.clear();
    result.persisted=persisted;result.problems=[...problems];result.capacityMayBeReleased=closureVerified&&persisted;
    result.status=result.capacityMayBeReleased&&endReason==='DONE'&&problems.length===0?'collected-not-qualified':(closureVerified?'invalid-closed':'closure-unverified');
    finalState=result;return result;
  }
  return Object.freeze({
    run(){if(runPromise)throw Error('WATCHDOG_ALREADY_STARTED');runPromise=main();return runPromise;},receive,cancel(reason='CANCELLED'){if(cancelRequested===null)cancelRequested=reason;if(spawned)end('CANCELLED');},
    diagnostics:()=>({counters:{...counters},contradictions:[...contradictions],finished:finalState!==null,pendingTimers:timers.size})});
}
