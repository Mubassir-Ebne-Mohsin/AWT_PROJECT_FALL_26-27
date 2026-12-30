import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { performance } from "node:perf_hooks";
import { setTimeout as pause } from "node:timers/promises";
import { startFixture } from "../lib/fixture.mjs";
import { collect } from "../lib/collector.mjs";

// Small disposable correctness fixtures, not calibration or acceptance data.
async function fixture(t, properties={}) {
  if(process.env.SF_S8_TEST_FAULT === "keep-alive") {
    const create=http.createServer;
    t.mock.method(http,"createServer",function(...args) {
      const s=create.apply(this,args);
      Object.defineProperty(s,"keepAliveTimeout",{configurable:true,get:()=>1000,set:()=>{}});
      return s;
    });
  }
  const f=await startFixture({family:"single",workMs:1,smoke:true,...properties});
  t.after(()=>f.stop());return f;
}
async function begin(f) {
  const beginSentMs=performance.now();await f.begin();const beginAckMs=performance.now();
  return {beginSentMs,beginAckMs,roundTripMs:beginAckMs-beginSentMs};
}
test("actual fixture and collector reuse completed HTTP sockets instead of opening one per root",async(t)=>{
  const f=await fixture(t);
  const raw=await collect({url:f.url,rps:10,durationMs:400,warmupMs:0,deadlineMs:1000,drainMs:0,arrival:"constant_rate",seed:1,beforeStart:()=>begin(f)});
  assert.equal(raw.records.length,4);
  assert.ok(raw.records.every(r=>r.status==="success"));
  assert.equal(raw.transport.oversizedResponses,0);
  assert.deepEqual(raw.transport.errorsByCode,{});
  const fresh=raw.records.filter(r=>!r.transportDiagnostic.reusedSocket);
  const reused=raw.records.filter(r=>r.transportDiagnostic.reusedSocket);
  assert.equal(fresh.length,1,"successful sequential requests must not churn TCP endpoints");
  assert.equal(reused.length,3);
  assert.ok(raw.records.every(r=>r.transportDiagnostic.connected&&r.transportDiagnostic.writeFinished));
  assert.equal((await f.metrics()).counters.received,4);
});
test("HTTP keep-alive does not extend client deadlines or cancel admitted work after disconnect",async(t)=>{
  const f=await fixture(t,{workMs:50});
  const raw=await collect({url:f.url,rps:1,durationMs:1,warmupMs:0,deadlineMs:10,drainMs:120,arrival:"constant_rate",seed:1,beforeStart:()=>begin(f)});
  assert.equal(raw.records.length,1);const r=raw.records[0];
  assert.equal(r.status,"timeout");assert.equal(r.transportDiagnostic.terminalSource,"deadline");
  assert.ok(r.completedMs-r.scheduledMs>=10);
  const m=await f.metrics();assert.equal(m.counters.received,1);assert.equal(m.counters.succeeded,1);
  assert.equal(m.counters.httpCompleted,0);assert.equal(m.validity.recordingComplete,true);
  assert.equal(m.stageRecords.filter(s=>s.kind==="server-pre-end").length,0);
});
test("fixture stop closes idle keep-alive sockets and its listener without waiting for idle expiry",async(t)=>{
  const f=await fixture(t);await f.begin();
  const agent=new http.Agent({keepAlive:true,maxSockets:1,maxFreeSockets:1});t.after(()=>agent.destroy());
  let socket;
  await new Promise((resolve,reject)=>{
    const req=http.get(f.url,{agent,headers:{"x-sf-root-id":"0"}},res=>{res.resume();res.on("end",resolve);res.on("error",reject);});
    req.on("socket",s=>socket=s);req.on("error",reject);req.setTimeout(1500,()=>req.destroy(new Error("smoke request timeout")));
  });
  await pause(20);
  assert.equal(socket.destroyed,false,"a completed socket should still be reusable before stop");
  const closed=new Promise(resolve=>socket.once("close",resolve));
  await f.stop();await closed;
  assert.equal(socket.destroyed,true);assert.equal((await f.metrics()).stopped,true);
  await assert.rejects(new Promise((resolve,reject)=>{
    const req=http.get(f.url,{agent:false},res=>{res.resume();resolve();});
    req.on("error",reject);req.setTimeout(1500,()=>req.destroy(new Error("listener did not close")));
  }),e=>e.code==="ECONNREFUSED");
});
