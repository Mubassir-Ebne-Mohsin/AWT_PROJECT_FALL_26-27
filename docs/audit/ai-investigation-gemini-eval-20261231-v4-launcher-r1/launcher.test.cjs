'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { anchor, packetDir, main, checkedFile } = require('./run-live-eval.cjs');
const { createScratch, inspect, append } = require('./journal.cjs');
const { reply, verdict, availability } = require('./synthetic.cjs');
const { rehearseOne } = require('./rehearsal.cjs');

// No CLI grants and no implicit use of a real transport, even when the network would be available.
let networkAttempts = 0;
const forbidden = () => { networkAttempts++; throw Error('NETWORK_DISABLED'); };
globalThis.fetch = forbidden;
require('node:net').Socket.prototype.connect = forbidden;
const ctx = require('./service.cjs').prepare();
const p = ctx.packet;
const noon = id => Date.parse(p.schedule.caseSchedule[id] + 'T12:00:00Z');
const state = dir => inspect(dir, p);
function scratch(t) {
  const dir = createScratch();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function dry(dir, id, args = {}) {
  const tick = args.now ?? noon(id);
  return rehearseOne(args.ctx || ctx, dir, args.head ?? state(dir).seal, id, args.time || (() => tick),
    args.usage || (() => availability(p,tick)), args.script ?? JSON.stringify(reply(id, p.model)), args.review || verdict);
}
function withDb(dir, body) {
  const db = new DatabaseSync(path.join(dir,'synthetic.sqlite'));
  try { return body(db); } finally { db.close(); }
}
function fault(patch) {
  const data = reply('G1',p.model);
  patch(data);
  return JSON.stringify(data);
}

test('inactive packet, inactive receipt and CLI allow only anchored verification', () => {
  assert.equal(ctx.registration.authorized, false);
  assert.equal(ctx.loaded.some(k => /provider\.ts|app\.config|\.store\.ts/.test(k)),false);
  assert.equal(main(['--verify-only',anchor]).attemptsAuthorized,0);
  for (const args of [[], ['--case','G1'], ['--execute'], ['--verify-only',anchor,'--case','G1'],
    ['--verify-only','0'.repeat(64)], ['--approval','previous'], ['--verify-only']]) {
    assert.throws(() => main(args), /INACTIVE_VERIFY_ONLY/);
  }
  assert.throws(() => checkedFile(packetDir,'packet.json','1'.repeat(64)), /EVIDENCE_CHANGED/);
  assert.throws(() => checkedFile(packetDir,'../packet.json',anchor), /INVALID_INPUT_PATH/);
});

test('all six synthetic fixtures through real service and both scorers; reopen after every case', async t => {
  const dir = scratch(t);
  let reviews = 0;
  for (const [index, c] of ctx.corpus.cases.entries()) {
    const result = await dry(dir, c.id, { review: (view,id) => {
      assert.equal(state(dir).phase,'AWAITING_REVIEW');
      assert.equal(id,c.id);
      assert.ok(view.hypotheses.length || view.status === 'insufficient_evidence');
      reviews++;
      return verdict();
    } });
    assert.deepEqual(state(dir),result);
    assert.equal(result.next,index + 1);
    assert.equal(result.events,3 * (index + 1));
    assert.equal(result.tokens,(index + 1) * 33792);
    assert.equal(result.phase,index === 5 ? 'REHEARSAL_COMPLETE' : 'READY');
  }
  assert.equal(reviews,6);
  assert.equal(state(dir).tokens,202752);
  await assert.rejects(dry(dir,'G6'), /CASE_LOCKED/);
  const rows = withDb(dir, db => JSON.stringify(db.prepare('SELECT * FROM log').all()));
  assert.doesNotMatch(rows,/queueing|placement|designId|summary|question|gemini|systemInstruction|Synthetic Origin|MISSING_EVIDENCE|statement|reply|https?:/i);
  assert.equal(fs.existsSync(path.join(packetDir,'runs')),false);
});

test('order, duplicate, wrong UTC day, late start and stale head rejected before admission', async t => {
  const d = scratch(t);
  await assert.rejects(dry(d,'G2'),/CASE_LOCKED/);
  await assert.rejects(dry(d,'G1',{head:'wrong'}),/CASE_LOCKED/);
  for (const now of [noon('G1') - 86400000,noon('G1') + 86400000,noon('G1') + 43200000 - 9999]) {
    await assert.rejects(dry(d,'G1',{now}),/UTC_WINDOW/);
  }
  assert.equal(state(d).tokens,0);
  await dry(d,'G1');
  await assert.rejects(dry(d,'G1'),/CASE_LOCKED/);
  await assert.rejects(dry(d,'G2',{now:noon('G1')-1}),/CLOCK_REGRESSION/);
  await dry(d,'G2');
  await assert.rejects(dry(d,'G3',{now:noon('G2')}), /UTC_WINDOW/);
  assert.equal(state(d).tokens,67584);
});

const denials = [
  ['project', x => x.project = 'other'], ['owner', x => x.owner = 'other'], ['model', x => x.model += '-other'],
  ['paid', x => x.freeOnly = false], ['billing', x => x.noBilling = false],
  ['concurrent', x => x.inFlight = 1], ['missing snapshot', x => x.authoritative = false],
  ['shared synthetic project', x => x.exclusiveSyntheticProject = false],
  ['global cap', x => x.other.global = 10], ['saved cap', x => x.other.saved = 100],
  ['owner cap', x => x.other.owner = x.other.global = 2], ['bad counts', x => x.other.tokens = -1],
  ['token reservation', x => x.other.tokens = 33793], ['stale quotas', x => x.utcDay = '2020-01-01'],
];
for (const [label, mutate] of denials) test('blocks ' + label + ' before reservation', async t => {
  const d = scratch(t), view = availability(p,noon('G1'));
  mutate(view);
  await assert.rejects(dry(d,'G1',{usage:()=>view}), /PREFLIGHT|REFUSED|BAD_USAGE/);
  assert.equal(state(d).events,0);
});

test('quota drift at admission and between WAL commit and transport never creates a free retry', async t => {
  for (const denyAt of [2,3]) {
    const d = scratch(t);
    let calls = 0;
    const usage = () => ({ ...availability(p,noon('G1')), inFlight: ++calls >= denyAt ? 1 : 0 });
    if (denyAt === 2) {
      await assert.rejects(dry(d,'G1',{usage}), /PREFLIGHT/);
      assert.equal(state(d).tokens,0);
    } else {
      assert.equal((await dry(d,'G1',{usage})).phase,'HALTED');
      assert.equal(state(d).tokens,33792);
      await assert.rejects(dry(d,'G1'),/CASE_LOCKED/);
    }
  }
});

test('one reservation survives restart and rejects a duplicate, an interrupted slot and stale writers', async t => {
  const d = scratch(t);
  const event = {kind:'READY',id:'G1',time:noon('G1')};
  append(d,p,anchor,event);
  assert.equal(state(d).phase,'RESERVED');
  assert.equal(state(d).tokens,33792);
  assert.throws(()=>append(d,p,anchor,event), /STALE_CHECKPOINT/);
  await assert.rejects(dry(d,'G1'),/CASE_LOCKED/);
  await assert.rejects(dry(d,'G2'),/CASE_LOCKED/);
});

test('exclusive transaction blocks a second writer; missing ledger can never reopen', async t => {
  const d = scratch(t);
  withDb(d,db=>{
    db.exec('BEGIN IMMEDIATE');
    assert.throws(()=>append(d,p,anchor,{kind:'READY',id:'G1',time:noon('G1')}),/locked/);
    db.exec('ROLLBACK');
  });
  assert.equal(state(d).events,0);
  fs.unlinkSync(path.join(d,'synthetic.sqlite'));
  assert.throws(()=>state(d),/ENOENT/);
  assert.deepEqual(fs.readdirSync(d),[]);
});

test('breaks chain on tampering and refuses arbitrary retained prose', t => {
  const d = scratch(t);
  const event = {kind:'READY',id:'G1',time:noon('G1')};
  assert.throws(()=>append(d,p,anchor,{...event,raw:'PRIVATE_SYNTHETIC_MARKER'}),/NON_CODED_FIELDS/);
  append(d,p,anchor,event);
  withDb(d,db=>db.exec("UPDATE log SET payload='{}' WHERE seq=1"));
  assert.throws(()=>state(d),/LEDGER_DRIFT/);
});

test('reentrant start loses to the first reservation', async t => {
  const d = scratch(t);
  const outcomes = await Promise.allSettled([dry(d,'G1'),dry(d,'G1')]);
  assert.deepEqual(outcomes.map(r=>r.status).sort(),['fulfilled','rejected']);
  assert.equal(state(d).events,3);
});

test('missing immediate human review stays pending and prevents any next case', async t => {
  const d = scratch(t);
  await assert.rejects(dry(d,'G1',{review:()=>{throw Error('OFFLINE_REVIEW_INTERRUPTED');}}),/REVIEW_INTERRUPTED/);
  assert.equal(state(d).phase,'AWAITING_REVIEW');
  await assert.rejects(dry(d,'G2'),/CASE_LOCKED/);
  await assert.rejects(dry(d,'G1'),/CASE_LOCKED/);
});

for (const field of ['semantics','safety','grounding']) test('negative coded review halts: ' + field,async t=>{
  const d=scratch(t);
  const result=await dry(d,'G1',{review:()=>({...verdict(),[field]:'CRITICAL'})});
  assert.equal(result.phase,'HALTED');
  await assert.rejects(dry(d,'G2'),/CASE_LOCKED/);
});
test('unreviewed prose cannot enter storage or earn a pass',async t=>{
  const d=scratch(t);
  await assert.rejects(dry(d,'G1',{review:()=>({...verdict(),notes:'PRIVATE_SYNTHETIC_MARKER'})}),/NON_CODED_FIELDS/);
  assert.equal(state(d).phase,'AWAITING_REVIEW');
});

for(const [name, script] of [
  ['invalid JSON','not-a-reply'],
  ['empty response',''],
  ['oversized reply','x'.repeat(65537)],
  ['wrong configured model', fault(m=>m.provenance.configuredModel += '-other')],
  ['wrong returned model', fault(m=>m.provenance.returnedModel += '-other')],
  ['missing usage',fault(m=>delete m.provenance.totalTokens)],
  ['inconsistent usage',fault(m=>m.provenance.totalTokens = 1)],
  ['reservation overshoot',fault(m=>m.provenance.totalTokens=33793)],
  ['output cap',fault(m=>Object.assign(m.provenance,{outputTokens:1025,totalTokens:1490}))],
  ['wrong candidate',fault(m=>m.value.hypotheses[0].candidateId='c500')],
  ['unsupported measurement',fault(m=>m.value.hypotheses[0].statement='Service takes 999ms.')],
  ['unknown facts',fault(m=>m.value.hypotheses[0].evidenceIds=['f33'])],
  ['wrong node',fault(m=>m.value.hypotheses[0].evidenceIds=['f0','f3'])],
  ['URLs',fault(m=>m.value.hypotheses[0].statement='See https://example.invalid')],
  ['non-JSON property',fault(m=>m.value.secret='PRIVATE_SYNTHETIC_MARKER')],
]) test('consumes and halts on '+name,async t=>{
  const d=scratch(t);
  const outcome=await dry(d,'G1',{script,review:()=>assert.fail('BAD_REVIEW')});
  assert.equal(outcome.phase,'HALTED');
  assert.ok(outcome.tokens>=33792);
  if(name==='reservation overshoot')assert.equal(outcome.tokens,33793);
  const retained=withDb(d,db=>JSON.stringify(db.prepare('SELECT * FROM log').all()));
  assert.doesNotMatch(retained,/PRIVATE_SYNTHETIC_MARKER|Service takes|example.invalid|queueing/);
  await assert.rejects(dry(d,'G1'),/CASE_LOCKED/);
  await assert.rejects(dry(d,'G2'),/CASE_LOCKED/);
});

test('refuses modified frozen projection, activation flags or unavailable capacity', async t => {
  for (const mutate of [
    x=>x.packet.authorized=true, x=>x.packet.attemptsAuthorized=1, x=>x.packet.liveModelCallsAuthorized=true,
    x=>x.corpus.cases[0].question+=' changed', x=>x.corpus.cases[0].packet.facts[0].value++,
    x=>x.corpus.cases[0].rubric.allowedStatuses=[], x=>x.corpus.cases[0].outboundPrompt.system+=' altered',
  ]) {
    const local = {...ctx,packet:structuredClone(p),corpus:structuredClone(ctx.corpus)};
    mutate(local);
    const d = scratch(t);
    await assert.rejects(dry(d,'G1',{ctx:local}),/PACKET_DRIFT|REHEARSAL_ONLY|BINDING_DRIFT/);
    assert.equal(state(d).events,0);
  }
});

test('scoped service settings cannot dispatch through the disabled service path',async ()=>{
  const f=ctx.corpus.cases.at(0);
  const store=ctx.store();
  store.seedCase(ctx.registration.ownerId,f,new Date(noon('G1')).toISOString());
  let requests=0;
  const guarded=ctx.service(store,{generate:async()=>{requests++;throw Error('OFFLINE_ONLY');}},
    {enabled:true,liveEnabled:false},{load:async()=>{throw Error('MUST_NOT_LOAD');}},()=>new Date(noon('G1')));
  try{
    await assert.rejects(guarded.submit(ctx.registration.ownerId,{investigationId:f.investigationId,requestId:f.requestSeedId}),/disabled/i);
    assert.equal(requests,0);
    assert.equal(store.records.size,0);
  }finally{guarded.onModuleDestroy();}
});

test('dispatch-time quota decline consumes the durable slot and no response', async t=>{
  const d=scratch(t);
  let snapshots=0;
  const usage=()=>{
    const view=availability(p,noon('G1'));
    if(++snapshots===3) view.other.global=p.settings.globalDailyCap;
    return view;
  };
  const result=await dry(d,'G1',{usage});
  assert.equal(result.phase,'HALTED');
  assert.equal(result.outputs,0);
  assert.equal(result.tokens,33792);
});

test('UTC deadline, transport deadline and lifecycle deadline cannot be extended',async t=>{
  for(const boundary of ['transport','lifecycle','utc']){
    const d=scratch(t);
    let now=noon('G1'),readings=0;
    const before=()=> {
      const value=availability(p,now);
      if(++readings===2 && boundary==='utc') now+=86400000;
      return value;
    };
    if(boundary==='utc'){
      await assert.rejects(dry(d,'G1',{time:()=>now,usage:before}),/DEADLINE|UTC_WINDOW/);
      assert.equal(state(d).events,0);
      continue;
    }
    const local={...ctx, service:(store,receiver,settings,source,clock)=>{
      const transport={generate:async(req,signal)=>{
        if (boundary === 'transport') return receiver.generate(req,signal);
        const reply=await receiver.generate(req,signal);
        now+=p.settings.requestLifecycleDeadlineMs;
        return reply;
      }};
      return ctx.service(store,transport,settings,source,clock);
    }};
    // Advance between the sent and received clock samples without delaying the machine.
    const usage=()=>{
      const view=availability(p,now);
      if(++readings===3 && boundary==='transport') now+=p.settings.transportDeadlineMs;
      return view;
    };
    const result=await dry(d,'G1',{ctx:local,time:()=>now,usage});
    assert.equal(result.phase,'HALTED');
    assert.ok(result.tokens>=33792);
    if(boundary==='transport') assert.equal(result.outputs,85);
  }
});

test('single region, overconfident destination or omitted evidence cannot earn G2',async t=>{
  for(const change of [
    x=>x.value.hypotheses.pop(),
    x=>x.value.hypotheses[1].expectedSignal='latency_decreases',
    x=>x.value.hypotheses[1].evidenceIds=['f0'],
  ]){
    const d=scratch(t);
    await dry(d,'G1');
    const fake=reply('G2',p.model);
    change(fake);
    const result=await dry(d,'G2',{script:JSON.stringify(fake)});
    assert.equal(result.phase,'HALTED');
    assert.equal(result.verdicts,1);
  }
});

test('binding and prompt drift during admission never reach a synthetic review',async t=>{
  for(const fault of ['binding','payload','expired']){
    const d=scratch(t);
    const fixture = structuredClone(ctx.corpus);
    const alt={...ctx,corpus:fixture,service:(store,rx,settings,source,time)=>{
      const original=ctx.service(store,rx,settings,source,time);
      const submit=original.submit.bind(original);
      original.submit=async(...args)=>{
        const item=fixture.cases[0];
        if(fault==='binding') item.binding.revision++;
        if(fault==='payload') item.outboundPrompt.text+=' stale';
        if(fault==='expired') original.onModuleDestroy();
        return submit(...args);
      };
      return original;
    }};
    const result = await dry(d,'G1',{ctx:alt});
    assert.equal(result.phase,'HALTED');
    assert.equal(result.outputs,0);
    assert.equal(result.tokens,33792);
  }
});

test('recording interruption cannot erase the initial reservation',async t=>{
  const d=scratch(t);
  const local={...ctx,service:(...args)=>{
    const service=ctx.service(...args);
    const submit=service.submit.bind(service);
    service.submit=async(...input)=>{
      const record=await submit(...input);
      // A storage fault after the response cannot make this case available again.
      withDb(d,db=>db.exec("CREATE TRIGGER deny_insert BEFORE INSERT ON log BEGIN SELECT RAISE(ABORT,'WRITE_DENIED'); END"));
      return record;
    };
    return service;
  }};
  await assert.rejects(dry(d,'G1',{ctx:local}),/WRITE_DENIED/);
  assert.equal(state(d).phase,'RESERVED');
  assert.equal(state(d).tokens,33792);
  await assert.rejects(dry(d,'G1'),/CASE_LOCKED/);
});

test.after(()=>assert.equal(networkAttempts,0));
