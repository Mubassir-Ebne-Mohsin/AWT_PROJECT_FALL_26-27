import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import {setTimeout as pause} from "node:timers/promises";
import {collectV4,validateTransportLifecycle} from "../lib/collector-v4.mjs";
import {startFixture} from "../lib/fixture.mjs";
import {performance} from "node:perf_hooks";
import {createArrivalPlan} from "../lib/v3-method.mjs";
const protocol=JSON.parse(fs.readFileSync(new URL("../protocol.v4.proposed.json",import.meta.url),"utf8"));
function cell(patch={}){return {cellId:"v4-collector-smoke",phase:"pilot",family:"single",rps:50,seed:41,timing:{warmupMs:0,durationMs:180,deadlineMs:10,drainMs:180},...patch};}
const options=(url,c)=>({url,rps:c.rps,seed:c.seed,...c.timing,arrivalPlan:createArrivalPlan(c),plannedCell:c});
async function server(t,handler){const s=http.createServer(handler);s.keepAliveTimeout=5000;await new Promise(r=>s.listen(0,"127.0.0.1",r));t.after(async()=>{s.closeAllConnections();await new Promise(r=>s.close(r));});return {s,url:"http://127.0.0.1:"+s.address().port+"/"};}
function valid(raw,c){const v=validateTransportLifecycle(raw,c,protocol);assert.deepEqual(v,{valid:true,reasons:[]});}

test("v4 retains client timeouts while consuming late200 and reusing bounded HTTP transport",async(t)=>{
 const {url}=await server(t,(_q,res)=>setTimeout(()=>{if(!res.destroyed)res.end("late");},100));
 if(process.env.SF_S8_TEST_FAULT==="v4-abort") {const get=http.get;t.mock.method(http,"get",function(...args){const req=get.apply(this,args);req.once("finish",()=>setTimeout(()=>req.destroy(),40));return req;});}
 const c=cell({rps:100,timing:{warmupMs:0,durationMs:300,deadlineMs:40,drainMs:300}}),raw=await collectV4(options(url,c));assert.ok(raw.records.length>=5);
 assert.ok(raw.records.every(r=>r.status==="timeout"&&r.statusCode===null&&r.transportDiagnostic.terminalSource==="deadline"));
 assert.ok(raw.records.every(r=>r.transportLifecycle.terminalSource==="response_end"&&r.transportLifecycle.httpStatusCode===200&&r.transportLifecycle.endedMs>=r.completedMs));
 assert.ok(raw.records.some(r=>r.transportDiagnostic.reusedSocket));
 assert.ok(raw.transport.maxTransportPending>raw.transport.maxPending);
 assert.equal(raw.transport.remainingTransportRequests,0);assert.equal(raw.transport.hiddenAgentQueueObserved,0);valid(raw,c);
 const saved=JSON.stringify(raw);await pause(25);assert.equal(JSON.stringify(raw),saved,"late callbacks must not mutate returned evidence");
});
test("v4 successful responses complete once before deadline and retain root/plan identity",async(t)=>{
 const {url}=await server(t,(_q,res)=>res.end("ok")),c=cell({timing:{warmupMs:0,durationMs:100,deadlineMs:500,drainMs:500}});
 const raw=await collectV4(options(url,c));assert.ok(raw.records.length>1);assert.ok(raw.records.every(r=>r.status==="success"&&r.statusCode===200));
 assert.equal(raw.arrivalPlanSha256,createArrivalPlan(c).sha256);valid(raw,c);
});
test("v4 transport cap still applies after client expiry and omissions are never hidden",async(t)=>{
 const {url}=await server(t,(_q,res)=>setTimeout(()=>{if(!res.destroyed)res.end("slow");},80)),c=cell({rps:200,timing:{warmupMs:0,durationMs:100,deadlineMs:5,drainMs:120}});
 const raw=await collectV4({...options(url,c),maxOutstandingRequests:1,maxOutstandingTransportRequests:1});
 assert.equal(raw.transport.maxTransportPending,1);assert.ok(raw.records.some(r=>r.status==="not_sent"&&r.notSentReason==="transport_cap"));
 assert.ok(raw.records.filter(r=>r.status==="not_sent"&&!r.transportLifecycle.admitted).every(r=>r.sentMs===null&&r.transportLifecycle.endedMs===null));
 assert.equal(validateTransportLifecycle(raw,c,protocol).valid,false,"registered cap/config binding must refuse reduced test caps");
});
test("v4 hanging transport terminates at fixed per-root/global cutoffs without changing client outcomes",async(t)=>{
 const {url}=await server(t,()=>{}),c=cell({timing:{warmupMs:0,durationMs:100,deadlineMs:10,drainMs:80}});
 const raw=await collectV4(options(url,c));assert.ok(raw.records.every(r=>r.status==="timeout"));
 assert.ok(raw.records.every(r=>["transport_cutoff","global_cutoff"].includes(r.transportLifecycle.terminalSource)));
 assert.ok(raw.records.some(r=>r.transportLifecycle.cutoffAtMs<180));
 assert.equal(raw.transport.remainingTransportRequests,0);valid(raw,c);
});
test("v4 late connection errors remain transport evidence and never replace the deadline outcome",async(t)=>{
 const {url}=await server(t,(q,_res)=>setTimeout(()=>q.socket.destroy(),40)),c=cell();
 const raw=await collectV4(options(url,c));assert.ok(raw.records.every(r=>r.status==="timeout"&&r.transportDiagnostic.terminalSource==="deadline"));
 assert.ok(raw.records.every(r=>["request_error","response_error"].includes(r.transportLifecycle.terminalSource)&&r.transportLifecycle.errorCode));
 assert.ok(Object.keys(raw.transport.lateErrorsByCode).length>0);valid(raw,c);
});
test("v4 oversized late response still violates byte cap after the client timed out",async(t)=>{
 const {url}=await server(t,(_q,res)=>setTimeout(()=>{if(!res.destroyed)res.end(Buffer.alloc(70000));},35)),c=cell();
 const raw=await collectV4(options(url,c));assert.ok(raw.records.every(r=>r.status==="timeout"));assert.ok(raw.transport.oversizedResponses>0);
 assert.equal(validateTransportLifecycle(raw,c,protocol).valid,false);
});
test("v4 synchronous creation error retains not_sent priority and complete bounded lifecycle",async(t)=>{
 t.mock.method(http,"get",()=>{throw Object.assign(new Error("synthetic connect failure"),{code:"EADDRINUSE",syscall:"connect"});});
 const c=cell(),raw=await collectV4(options("http://127.0.0.1:43219/",c));
 assert.ok(raw.records.every(r=>r.status==="not_sent"&&r.sentMs===null&&r.transportLifecycle.terminalSource==="request_create_error"&&r.transportLifecycle.errorCode==="EADDRINUSE"));valid(raw,c);
});
test("v4 invalid config/plan refuses before socket creation or begin",async(t)=>{
 let requests=0,begins=0;t.mock.method(http,"get",()=>{requests++;throw Error("must not send");});
 const c=cell(),o={...options("http://127.0.0.1:43219/",c),beforeStart:()=>{begins++;}};
 for(const patch of [{drainMs:1},{url:"http://127.0.0.1:3000/"},{maxOutstandingTransportRequests:1001},{arrivalPlan:{...o.arrivalPlan,sha256:"0".repeat(64)}},{plannedCell:{...c,seed:43}}])await assert.rejects(collectV4({...o,...patch}));
 assert.equal(requests,0);assert.equal(begins,0);
});
test("v4 monitor failure accounts cleanup and closes active requests rather than extending collection",async(t)=>{
 const {url}=await server(t,()=>{}),c=cell();
 const raw=await collectV4({...options(url,c),onProgress:()=>{throw Error("synthetic monitor failure");}});
 assert.equal(raw.collectorFailure,"collector-failure");assert.ok(raw.records.every(r=>r.status==="not_sent"));assert.equal(raw.transport.remainingTransportRequests,0);
 assert.equal(validateTransportLifecycle(raw,c,protocol).valid,false);
});
test("v4 saved lifecycle verifier refuses late-success forgery, hidden work, bad cutoffs and terminal accounting",async(t)=>{
 const {url}=await server(t,(_q,res)=>setTimeout(()=>{if(!res.destroyed)res.end("late");},35)),c=cell(),raw=await collectV4(options(url,c));valid(raw,c);
 for(const mutate of [r=>delete r.records[0].transportLifecycle,r=>{r.records[0].status="success";r.records[0].statusCode=200;},r=>r.records[0].transportLifecycle.cutoffAtMs++,r=>r.transport.remainingTransportRequests=1,r=>r.transport.maxTransportPending=1001,r=>r.transport.hiddenAgentQueueObserved=1,r=>r.transport.postTerminalWrites=1,r=>r.transport.terminals.response_end++,r=>r.records[0].transportLifecycle.startedMs=-1,r=>r.records[0].transportLifecycle.endedMs=0,r=>r.records[0].transportLifecycle.startedMs=r.records[0].scheduledMs+c.timing.deadlineMs+1,r=>r.records[0].sentMs=r.records[0].transportLifecycle.startedMs-1,r=>r.records[0].transportLifecycle.endedMs=r.records[0].transportLifecycle.cutoffAtMs+1]){const bad=structuredClone(raw);mutate(bad);assert.equal(validateTransportLifecycle(bad,c,protocol).valid,false);}
});

test("real v4 fixture can finish its HTTP body after client timeout without fabricating client success",async(t)=>{
 const f=await startFixture({family:"single",workMs:40,smoke:true});t.after(()=>f.stop());
 const c=cell({rps:50,timing:{warmupMs:0,durationMs:180,deadlineMs:10,drainMs:300}});
 const raw=await collectV4({...options(f.url,c),beforeStart:async()=>{const beginSentMs=performance.now();await f.begin();const beginAckMs=performance.now();return{beginSentMs,beginAckMs,roundTripMs:beginAckMs-beginSentMs};}});
 assert.ok(raw.records.length>0);assert.ok(raw.records.every(r=>r.status==="timeout"&&r.transportLifecycle.terminalSource==="response_end"));
 const metrics=await f.metrics();assert.equal(metrics.counters.httpCompleted,raw.records.length);
 assert.equal(metrics.stageRecords.filter(s=>s.kind==="server-pre-end").length,raw.records.length);valid(raw,c);
});

test("v4 response callback enforces cutoff even when the timer is delayed behind response processing",async(t)=>{
 const {url}=await server(t,(_q,res)=>res.end("ok")),get=http.get,stalled=[];
 t.mock.method(http,"get",function(target,opts,callback){return get.call(this,target,opts,res=>{
  res.prependOnceListener("end",()=>{stalled.push(Number(opts.headers["x-sf-root-id"]));const until=performance.now()+200;while(performance.now()<until){/* deliberate bounded event-loop stall */}});
  callback(res);
 });});
 const c=cell({rps:100,timing:{warmupMs:0,durationMs:100,deadlineMs:10,drainMs:80}}),raw=await collectV4(options(url,c));
 const observed=stalled.map(id=>raw.records[id]);assert.ok(observed.length>0);
 assert.ok(observed.every(r=>r.status==="timeout"&&r.transportLifecycle.terminalSource==="transport_cutoff"));
 assert.ok(observed.every(r=>r.transportLifecycle.endedMs>=r.transportLifecycle.cutoffAtMs));
 assert.equal(raw.transport.remainingTransportRequests,0);
});
