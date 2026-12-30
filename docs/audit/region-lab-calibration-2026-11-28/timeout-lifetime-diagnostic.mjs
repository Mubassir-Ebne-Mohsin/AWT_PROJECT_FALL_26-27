import http from "node:http";
import assert from "node:assert/strict";
import {performance} from "node:perf_hooks";
// Tiny isolated transport experiment. Fixed arrivals, no fitted profiles/acceptance gates.
async function variant(abortAtDeadline) {
 const offsets=[0,40,80,120,160],deadlineMs=10,serviceMs=120,transportCap=4;
 let connections=0,completedServerWork=0,peakTransport=0;
 const server=http.createServer((_q,res)=>{setTimeout(()=>{completedServerWork++;if(!res.destroyed)res.end("ok");},serviceMs);});
 server.keepAliveTimeout=5000;server.on("connection",()=>connections++);
 await new Promise(r=>server.listen(0,"127.0.0.1",r));
 const agent=new http.Agent({keepAlive:true,maxSockets:transportCap,maxFreeSockets:transportCap});
 const records=[],pending=new Map(),timers=new Set();const started=performance.now();
 const now=()=>performance.now()-started;
 const later=(at,fn)=>{const timer=setTimeout(()=>{timers.delete(timer);fn();},Math.max(0,at-now()));timers.add(timer);return timer;};
 function client(r,status){if(r.outcome===null){r.outcome=status;r.clientEndedMs=now();}}
 try {
  for(const [id,scheduledMs] of offsets.entries())later(scheduledMs,()=>{
   const r={id,scheduledMs,sentMs:now(),outcome:null,clientEndedMs:null,transportEndedMs:null,reused:null};records.push(r);
   assert.ok(pending.size<transportCap,"diagnostic transport debt must stay bounded without hidden agent queue");
   const req=http.get({host:"127.0.0.1",port:server.address().port,agent},res=>{res.resume();res.on("end",()=>{client(r,"success");end();});res.on("error",end);});
   pending.set(id,{req,r});peakTransport=Math.max(peakTransport,pending.size);
   const end=()=>{if(r.transportEndedMs===null){r.transportEndedMs=now();pending.delete(id);}};
   req.on("socket",()=>r.reused=!!req.reusedSocket);
   req.on("error",()=>{client(r,"error");end();});
   later(scheduledMs+deadlineMs,()=>{client(r,"timeout");if(abortAtDeadline)req.destroy();});
   later(scheduledMs+deadlineMs+200,()=>{if(pending.has(id))req.destroy();});
  });
  await new Promise(r=>later(500,r));
  assert.equal(records.length,5);assert.ok(records.every(r=>r.outcome==="timeout"));
  assert.equal(pending.size,0);assert.equal(completedServerWork,5);assert.ok(peakTransport<=transportCap);
  assert.ok(records.every(r=>r.transportEndedMs!==null));
  return {diagnosticOnly:true,abortAtDeadline,offsets,deadlineMs,serviceMs,transportCap,peakTransport,connections,
   reused:records.filter(r=>r.reused).length,clientTimeouts:records.filter(r=>r.outcome==="timeout").length,
   clientSuccesses:records.filter(r=>r.outcome==="success").length,completedServerWork,remainingTransport:pending.size,records};
 } finally {for(const timer of timers)clearTimeout(timer);for(const {req} of pending.values())req.destroy();agent.destroy();server.closeAllConnections();await new Promise(r=>server.close(r));}
}
const results=[await variant(true),await variant(false)];
assert.equal(results[0].connections,5);
assert.ok(results[1].connections<5&&results[1].reused>0);
assert.equal(results[0].clientTimeouts,results[1].clientTimeouts);
console.log(JSON.stringify({kind:"bounded-transport-diagnostic-not-calibration",results},null,2));
