import http from "node:http";
import os from "node:os";
import {performance} from "node:perf_hooks";
import {terminalOutcome} from "./collector.mjs";
import {validateArrivalPlan} from "./v3-method.mjs";
export const TRANSPORT_METHOD_V4="bounded-late-response-drain-v1";
const code=e=>typeof e?.code==="string"&&/^[A-Z][A-Z0-9_]{0,47}$/.test(e.code)?e.code:"UNKNOWN";
const syscall=e=>typeof e?.syscall==="string"&&/^[A-Za-z][A-Za-z0-9_]{0,31}$/.test(e.syscall)?e.syscall:null;
function tally(map,key){const k=Object.hasOwn(map,key)||Object.keys(map).length<32?key:"OTHER";map[k]=(map[k]??0)+1;}
/** Strict paired collector: observation expiry never silently becomes transport cancellation. */
export async function collectV4({url,rps,durationMs,warmupMs=0,deadlineMs=1000,drainMs=3000,arrival="poisson",seed=1,
 maxOutstandingRequests=1000,maxOutstandingTransportRequests=1000,memoryEveryMs=1000,onProgress=()=>{},beforeStart=null,arrivalPlan,plannedCell}){
 const target=new URL(url);
 if(target.protocol!=="http:"||target.hostname!=="127.0.0.1"||target.username||target.password||target.pathname!=="/"||target.search||target.hash||
 !Number.isInteger(Number(target.port))||Number(target.port)<1||[3000,5001,5433,6379,55468,55469].includes(Number(target.port))||
 ![durationMs,warmupMs,deadlineMs,drainMs,memoryEveryMs].every(Number.isFinite)||durationMs<=0||warmupMs<0||warmupMs>120000||
 deadlineMs<=0||deadlineMs>60000||drainMs<deadlineMs||drainMs>60000||memoryEveryMs<1||memoryEveryMs>60000||arrival!=="poisson"||
 ![maxOutstandingRequests,maxOutstandingTransportRequests].every(x=>Number.isInteger(x)&&x>=1&&x<=1000)||typeof onProgress!=="function"||
 (beforeStart!==null&&typeof beforeStart!=="function"))throw new Error("INVALID_BOUNDED_V4_COLLECTION");
 if(!plannedCell||plannedCell.rps!==rps||plannedCell.seed!==seed||["durationMs","warmupMs","deadlineMs","drainMs"].some(k=>plannedCell.timing?.[k]!==({durationMs,warmupMs,deadlineMs,drainMs})[k]))throw new Error("V4_PLAN_CELL_CONFIG");
 const plan=validateArrivalPlan(arrivalPlan,plannedCell);
 const end=warmupMs+durationMs,stop=end+drainMs;
 const records=plan.roots.map(({id,scheduledMs})=>({id,scheduledMs,sentMs:null,completedMs:null,status:"unresolved",statusCode:null,
  transportDiagnostic:{socketAssigned:false,connected:false,reusedSocket:false,writeFinished:false,terminalSource:null,errorCode:null,errorSyscall:null},
  transportLifecycle:{admitted:false,startedMs:null,endedMs:null,terminalSource:"not_admitted",httpStatusCode:null,errorCode:null,errorSyscall:null,
   cutoffAtMs:Math.min(scheduledMs+deadlineMs+drainMs,stop)}}));
 const agent=new http.Agent({keepAlive:true,agentKeepAliveTimeoutBuffer:1000,maxSockets:maxOutstandingTransportRequests,maxFreeSockets:maxOutstandingTransportRequests});
 const live=new Map(),transport=new Map(),memory=[];
 const preparedAt=performance.now();let anchor;
 try{anchor=beforeStart?await beforeStart():null;}catch(e){agent.destroy();throw e;}
 const started=anchor?.beginAckMs??performance.now(),actualStart=performance.now();
 if(!Number.isFinite(started)||started>actualStart||(anchor&&(!Number.isFinite(anchor.beginSentMs)||anchor.beginSentMs>started))){agent.destroy();throw new Error("INVALID_COLLECTION_SESSION_ANCHOR");}
 const clock={sessionAnchor:anchor?"fixture-begin-ack":"collector-local",schedulePreparedBeforeBegin:!!anchor,preparedAtMs:preparedAt,beginSentMs:anchor?.beginSentMs??null,beginAckMs:anchor?.beginAckMs??null,actualStartLagMs:actualStart-started,uncertaintyBoundMs:anchor?actualStart-anchor.beginSentMs:null};
 const elapsed=()=>performance.now()-started;
 const errorsByCode=Object.create(null),lateErrorsByCode=Object.create(null),transportTerminals=Object.create(null);
 let next=0,maxPending=0,maxTransportPending=0,bytes=0,oversized=0,collectorFailure=null,lastMemory=-Infinity,lastProgress=-Infinity,
  hiddenAgentQueueObserved=0,postTerminalWrites=0,collectorClosed=false;
 function finishClient(r,status,source,error=null){
  if(collectorClosed)return;
  if(r.status!=="unresolved"){if(error)tally(lateErrorsByCode,code(error));return;}
  const at=elapsed(),d=r.transportDiagnostic;d.terminalSource=source;
  if(error){d.errorCode=code(error);d.errorSyscall=syscall(error);tally(errorsByCode,d.errorCode);}
  if(typeof status==="number")r.statusCode=status;
  if(status==="not_sent"||r.sentMs===null){r.status="not_sent";r.notSentReason??="transport_before_write";r.terminalAtMs=at;}
  else{r.completedMs=at;r.status=terminalOutcome({nowMs:at,scheduledMs:r.scheduledMs,deadlineMs,statusCode:status,error:typeof status!=="number"});}
  const state=live.get(r.id);if(state)clearTimeout(state.clientTimer);live.delete(r.id);
 }
 function finishTransport(r,source,error=null){
  if(collectorClosed||!transport.has(r.id))return;
  const state=transport.get(r.id),l=r.transportLifecycle;l.endedMs=elapsed();l.terminalSource=source;
  if(error){l.errorCode=code(error);l.errorSyscall=syscall(error);}
  clearTimeout(state.cutoffTimer);transport.delete(r.id);tally(transportTerminals,source);
 }
 function cut(r,source){
  const state=transport.get(r.id);if(!state)return;
  if(r.status==="unresolved")finishClient(r,r.sentMs===null?"not_sent":"timeout",source);
  finishTransport(r,source);state.req?.destroy();
 }
 function expired(r){if(transport.has(r.id)&&elapsed()>=r.transportLifecycle.cutoffAtMs){cut(r,"transport_cutoff");return true;}return false;}
 function failed(r,source,e){finishClient(r,"error",source,e);if(!expired(r))finishTransport(r,source,e);}
 function monitor(at){
  memory.push({elapsedMs:at,availableMiB:os.freemem()/1048576,collectorRssMiB:process.memoryUsage().rss/1048576});lastMemory=at;
 }
 function send(r){
  const at=elapsed();
  if(at-r.scheduledMs>=deadlineMs||live.size>=maxOutstandingRequests||transport.size>=maxOutstandingTransportRequests){
   r.notSentReason=at-r.scheduledMs>=deadlineMs?"expired_schedule":live.size>=maxOutstandingRequests?"outstanding_cap":"transport_cap";
   finishClient(r,"not_sent",r.notSentReason);return;
  }
  const state={req:null,clientTimer:null,cutoffTimer:null,responseBytes:0};
  r.transportLifecycle.admitted=true;r.transportLifecycle.startedMs=at;r.transportLifecycle.terminalSource=null;
  transport.set(r.id,state);live.set(r.id,state);maxPending=Math.max(maxPending,live.size);maxTransportPending=Math.max(maxTransportPending,transport.size);
  try{
   state.req=http.get(target,{agent,headers:{"x-sf-root-id":String(r.id)}},res=>{
    if(collectorClosed||!transport.has(r.id)||expired(r)){res.destroy();return;}
    r.transportLifecycle.httpStatusCode=res.statusCode??null;
    res.on("data",chunk=>{
     if(collectorClosed||!transport.has(r.id)||expired(r))return;
     state.responseBytes+=chunk.length;bytes+=chunk.length;
     if(state.responseBytes>65536){oversized++;const e=Object.assign(new Error("response byte cap"),{code:"RESPONSE_LIMIT"});finishClient(r,"error","response_limit",e);finishTransport(r,"response_limit",e);state.req.destroy(e);}
    });
    res.on("end",()=>{if(expired(r))return;finishClient(r,res.statusCode??0,"response_end");finishTransport(r,"response_end");});
    res.on("error",e=>failed(r,"response_error",e));res.resume();
   });
  }catch(e){finishClient(r,"error","request_create_error",e);finishTransport(r,"request_create_error",e);return;}
  hiddenAgentQueueObserved=Math.max(hiddenAgentQueueObserved,Object.values(agent.requests).reduce((n,q)=>n+q.length,0));
  const req=state.req;
  req.on("socket",socket=>{
   if(collectorClosed)return;
   const d=r.transportDiagnostic;d.socketAssigned=true;d.reusedSocket=!!req.reusedSocket;
   const connected=()=>{if(!collectorClosed)d.connected=true;};if(socket.connecting)socket.once("connect",connected);else connected();
  });
  req.on("finish",()=>{if(collectorClosed)return;if(r.status==="unresolved"&&r.sentMs===null){r.sentMs=elapsed();r.transportDiagnostic.writeFinished=true;}else if(r.sentMs===null)postTerminalWrites++;});
  req.on("error",e=>failed(r,"request_error",e));
  req.on("close",()=>{if(transport.has(r.id)){const e=Object.assign(new Error("request closed before terminal response"),{code:"TRANSPORT_CLOSED"});failed(r,"request_error",e);}});
  const expire=()=>{if(!live.has(r.id))return;const left=r.scheduledMs+deadlineMs-elapsed();if(left>0){state.clientTimer=setTimeout(expire,Math.max(1,left));return;}
   finishClient(r,"timeout","deadline");
   if(r.sentMs===null)cut(r,"unsent_deadline");
  };
  state.clientTimer=setTimeout(expire,Math.max(1,r.scheduledMs+deadlineMs-elapsed()));
  const cutoff=()=>{if(!transport.has(r.id))return;const left=r.transportLifecycle.cutoffAtMs-elapsed();if(left>0){state.cutoffTimer=setTimeout(cutoff,Math.max(1,left));return;}cut(r,"transport_cutoff");};
  state.cutoffTimer=setTimeout(cutoff,Math.max(1,r.transportLifecycle.cutoffAtMs-elapsed()));
 }
 try{
  await new Promise(resolve=>{
   const tick=()=>{
    try{
     const at=elapsed();if(at-lastMemory>=memoryEveryMs)monitor(at);
     if(at-lastProgress>=10000){onProgress({elapsedMs:at,scheduled:next,total:records.length,outstanding:live.size,transportOutstanding:transport.size});lastProgress=at;}
     while(next<records.length&&records[next].scheduledMs<=at)send(records[next++]);
     if(at>=stop){
      for(const r of records)if(r.status==="unresolved")finishClient(r,r.sentMs===null?"not_sent":"timeout","global_cutoff");
      for(const id of [...transport.keys()])cut(records[id],"global_cutoff");
      return resolve();
     }
     setImmediate(tick);
    }catch{collectorFailure="collector-failure";for(const r of records)if(r.status==="unresolved")finishClient(r,r.sentMs===null?"not_sent":"error","collector_cleanup");for(const id of [...transport.keys()])cut(records[id],"collector_cleanup");resolve();}
   };tick();
  });
  monitor(elapsed());
  // Finish abort/close callbacks before returning an immutable snapshot; no late mutation of evidence.
  await new Promise(resolve=>setImmediate(resolve));
  const output={kind:"physical-http-measurement-v1",calibrationTransportVersion:4,arrivalPlanSha256:plan.sha256,clock,
   clockDescription:"performance.now; immutable client observation and separately bounded transport",
   config:{rps,durationMs,warmupMs,deadlineMs,drainMs,arrival,seed,maxOutstandingRequests,maxOutstandingTransportRequests},records,memory,
   startedAt:new Date(performance.timeOrigin+started).toISOString(),elapsedMs:elapsed(),
   transport:{method:TRANSPORT_METHOD_V4,maxPending,maxTransportPending,responseBytes:bytes,oversizedResponses:oversized,diagnosticsVersion:1,
    errorsByCode:{...errorsByCode},lateErrorsByCode:{...lateErrorsByCode},terminals:{...transportTerminals},remainingTransportRequests:transport.size,
    remainingClientObservations:live.size,hiddenAgentQueueObserved,postTerminalWrites},collectorFailure,
   limitations:["Bounded client-observation timeout with separately drained HTTP lifetime; not immediate TCP cancellation","Late HTTP status is transport evidence only, never a second client success","Controlled loopback fixture, not production or geographic calibration"]};
  return structuredClone(output);
 }finally{
  for(const id of [...transport.keys()])cut(records[id],"collector_cleanup");
  for(const state of live.values())clearTimeout(state.clientTimer);live.clear();collectorClosed=true;agent.destroy();
 }
}

function peakIntervalBounds(intervals){
 const groups=new Map();
 for(const [start,end] of intervals){const a=groups.get(start)??{starts:0,ends:0,zero:0};a.starts++;if(start===end)a.zero++;groups.set(start,a);const b=groups.get(end)??{starts:0,ends:0,zero:0};b.ends++;groups.set(end,b);}
 let active=0,lower=0,upper=0;
 for(const [,g] of [...groups].sort((a,b)=>a[0]-b[0])){upper=Math.max(upper,active+g.starts);active-=g.ends-g.zero;lower=Math.max(lower,active+g.starts-g.zero);active+=g.starts-g.zero;}
 return {lower,upper};
}
/** Pure saved-evidence check; no traffic, fitting, or assumption that stored validity is trustworthy. */
export function validateTransportLifecycle(raw,cell,protocol){
 const reasons=[];const require=(ok,message)=>{if(!ok)throw new Error("V4_TRANSPORT_"+message);};
 const finite=x=>typeof x==="number"&&Number.isFinite(x)&&x>=0;
 const errorCode=x=>typeof x==="string"&&/^[A-Z][A-Z0-9_]{0,47}$/.test(x);
 try{
  require(protocol?.format==="stressforge-region-calibration-protocol-v4"&&protocol.id==="region-lab-controlled-fixtures-v4-bounded-transport","PROTOCOL");
  const policy=protocol.physicalTransport;
  require(policy?.method===TRANSPORT_METHOD_V4&&policy.maxOutstandingTransportRequests===1000&&policy.maxOutstandingClientObservations===1000&&policy.maxSockets===1000&&policy.maxResponseBytes===65536,"POLICY");
  require(raw?.calibrationTransportVersion===4&&raw.kind==="physical-http-measurement-v1"&&raw.transport?.method===TRANSPORT_METHOD_V4,"VERSION");
  require(raw.config?.maxOutstandingTransportRequests===policy.maxOutstandingTransportRequests&&raw.config.maxOutstandingRequests===policy.maxOutstandingClientObservations,"CONFIG_CAP");
  const {deadlineMs,drainMs,warmupMs,durationMs}=cell.timing,stop=warmupMs+durationMs+drainMs;
  require(drainMs>=deadlineMs&&raw.config.deadlineMs===deadlineMs&&raw.config.drainMs===drainMs,"TIMING");
  require(finite(raw.elapsedMs)&&raw.elapsedMs>=stop,"RETURN_WINDOW");
  require(Array.isArray(raw.records)&&raw.records.length<=50000&&Object.keys(raw.records).length===raw.records.length,"ROOT_BUDGET");
  const terminals=Object.create(null),clientIntervals=[],transportIntervals=[];
  const allowed=new Set(["response_end","request_error","response_error","request_create_error","response_limit","transport_cutoff","global_cutoff","unsent_deadline","collector_cleanup"]);
  let admitted=0;
  for(const [i,r] of raw.records.entries()){
   require(r&&r.id===i&&finite(r.scheduledMs)&&r.scheduledMs<warmupMs+durationMs,"ROOT_ID");
   const d=r.transportDiagnostic,l=r.transportLifecycle;
   require(d&&["socketAssigned","connected","reusedSocket","writeFinished"].every(k=>typeof d[k]==="boolean")&&typeof d.terminalSource==="string"&&d.terminalSource.length>0,"CLIENT_DIAGNOSTIC");
   require(l&&typeof l.admitted==="boolean"&&l.cutoffAtMs===Math.min(r.scheduledMs+deadlineMs+drainMs,stop),"CUTOFF_BINDING");
   const terminal=r.status==="not_sent"?r.terminalAtMs:r.completedMs;
   require(["not_sent","success","rejected","error","timeout"].includes(r.status)&&finite(terminal)&&terminal>=r.scheduledMs&&terminal<=raw.elapsedMs,"CLIENT_TERMINAL");
   if(r.status==="not_sent")require(r.sentMs===null&&r.completedMs===null&&typeof r.notSentReason==="string","UNSENT_PRIORITY");
   else require(finite(r.sentMs)&&r.sentMs>=r.scheduledMs&&r.sentMs<=terminal&&d.writeFinished,"WRITE_BOUNDARY");
   if(r.status!=="not_sent")require(r.status===terminalOutcome({nowMs:terminal,scheduledMs:r.scheduledMs,deadlineMs,statusCode:r.statusCode,error:d.terminalSource!=="response_end"}),"CLIENT_OUTCOME_BINDING");
   if(r.status==="timeout")require(terminal-r.scheduledMs>=deadlineMs,"DEADLINE");
   if(r.status==="success")require(terminal-r.scheduledMs<deadlineMs&&Number.isInteger(r.statusCode)&&r.statusCode>=200&&r.statusCode<300,"LATE_SUCCESS");
   if(!l.admitted){require(r.status==="not_sent"&&l.startedMs===null&&l.endedMs===null&&l.terminalSource==="not_admitted"&&l.httpStatusCode===null&&l.errorCode===null&&l.errorSyscall===null&&!d.socketAssigned&&!d.connected&&!d.reusedSocket&&!d.writeFinished,"UNADMITTED_LIFECYCLE");continue;}
   admitted++;
   require(l.startedMs<r.scheduledMs+deadlineMs&&(r.sentMs===null||r.sentMs>=l.startedMs),"ADMISSION_WRITE_ORDER");
   require(finite(l.startedMs)&&l.startedMs>=r.scheduledMs&&finite(l.endedMs)&&l.endedMs>=l.startedMs&&l.endedMs>=terminal&&l.endedMs<=raw.elapsedMs&&allowed.has(l.terminalSource),"TRANSPORT_TERMINAL");
   require(l.httpStatusCode===null||(Number.isInteger(l.httpStatusCode)&&l.httpStatusCode>=100&&l.httpStatusCode<=599),"HTTP_STATUS");
   if(["response_end","request_error","response_error","request_create_error","response_limit"].includes(l.terminalSource)){
    require(l.endedMs<=l.cutoffAtMs,"LATE_TRANSPORT_COMPLETION");
    if(l.terminalSource==="response_end")require(l.httpStatusCode!==null&&l.errorCode===null&&l.errorSyscall===null,"EOF");
    else require(errorCode(l.errorCode)&&(l.errorSyscall===null||/^[A-Za-z][A-Za-z0-9_]{0,31}$/.test(l.errorSyscall)),"TRANSPORT_ERROR");
   }
   if(["success","rejected"].includes(r.status))require(l.httpStatusCode===r.statusCode&&d.terminalSource==="response_end","CLIENT_STATUS_BINDING");
   if(["transport_cutoff","global_cutoff"].includes(l.terminalSource))require(l.endedMs>=l.cutoffAtMs,"EARLY_CUTOFF");
   if(l.terminalSource==="unsent_deadline")require(r.status==="not_sent"&&terminal-r.scheduledMs>=deadlineMs,"UNSENT_CUTOFF");
   if(l.terminalSource==="collector_cleanup")require(!!raw.collectorFailure,"UNREPORTED_CLEANUP");
   transportIntervals.push([l.startedMs,l.endedMs]);clientIntervals.push([l.startedMs,terminal]);tally(terminals,l.terminalSource);
  }
  const t=raw.transport;
  require(t.remainingTransportRequests===0&&t.remainingClientObservations===0&&t.hiddenAgentQueueObserved===0&&t.postTerminalWrites===0,"UNACCOUNTED_OR_HIDDEN_WORK");
  for(const [reported,intervals,cap] of [[t.maxPending,clientIntervals,policy.maxOutstandingClientObservations],[t.maxTransportPending,transportIntervals,policy.maxOutstandingTransportRequests]]){
   const bounds=peakIntervalBounds(intervals);require(Number.isInteger(reported)&&reported>=bounds.lower&&reported<=bounds.upper&&reported<=cap,"PEAK_OCCUPANCY");
  }
  require(t.terminals&&Object.keys(t.terminals).length===Object.keys(terminals).length&&Object.entries(terminals).every(([key,value])=>t.terminals[key]===value)&&Object.values(t.terminals).reduce((a,b)=>a+b,0)===admitted,"TERMINAL_ACCOUNTING");
  require(Number.isInteger(t.oversizedResponses)&&t.oversizedResponses===0&&finite(t.responseBytes)&&t.diagnosticsVersion===1,"BYTE_CAP");
 }catch(e){reasons.push(e.message??"V4_TRANSPORT_INVALID");}
 return {valid:reasons.length===0,reasons};
}
