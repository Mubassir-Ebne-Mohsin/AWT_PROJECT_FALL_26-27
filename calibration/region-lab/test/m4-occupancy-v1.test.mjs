import test from 'node:test';
import assert from 'node:assert/strict';
import { simulateOccupiedPool, accountOccupancySpan, verifyOccupancyTrace, SYNTHETIC_CLOCK } from '../lib/m4-occupancy-v1.mjs';

const job = (id, overrides = {}) => ({ id, scheduledMs: 0, enqueuedMs: 0, deadlineMs: 100,
  dispatchMs: 2, processingMs: 5, completionMessagingMs: 3, releaseBookkeepingMs: 1,
  downstreamMs: 0, returnMs: 0, workOutcome: 'success', downstreamMode: 'release-before-call', ...overrides });
const pool = (jobs, slots = 1) => simulateOccupiedPool({ slots, jobs });

test('one job partitions dispatch/processing/completion/release exactly once', () => {
  const { spans: [s], records: [r] } = pool([job('a')]);
  assert.deepEqual([s.reservedMs,s.processingStartMs,s.processingEndMs,s.completionReceivedMs,s.slotReleasedMs], [0,2,7,10,11]);
  assert.equal(s.occupiedMs,11); assert.equal(s.queueWaitMs,0); assert.equal(r.completedMs,11);
  assert.equal(s.processingMs+s.dispatchMs+s.completionMessagingMs+s.releaseTailMs,s.occupiedMs);
});
test('one-slot backlog includes dispatch/completion occupancy without counting queue as demand', () => {
  const { spans } = pool([job('a'),job('b',{scheduledMs:1,enqueuedMs:1}),job('c',{scheduledMs:2,enqueuedMs:2})]);
  assert.deepEqual(spans.map(s=>s.reservedMs),[0,11,22]);
  assert.deepEqual(spans.map(s=>s.queueWaitMs),[0,10,20]);
  assert.deepEqual(spans.map(s=>s.occupiedMs),[11,11,11]);
});
test('two slots use shared FIFO without serializing independent lifetimes', () => {
  const { spans } = pool([job('a'),job('b',{scheduledMs:1,enqueuedMs:1}),job('c',{scheduledMs:2,enqueuedMs:2})],2);
  assert.deepEqual(spans.map(s=>[s.slotId,s.reservedMs]),[['slot-0',0],['slot-1',1],['slot-0',11]]);
});
test('stable simultaneous FIFO, earliest release, and idle lowest-index selection', () => {
  const {spans} = pool([job('a',{processingMs:15}),job('b'),job('c'),job('d',{scheduledMs:50,enqueuedMs:50})],2);
  assert.deepEqual(spans.map(s=>[s.slotId,s.reservedMs]),[['slot-0',0],['slot-1',0],['slot-1',11],['slot-0',50]]);
});
test('response-only delay leaves slot available before response', () => {
  const {spans,records}=pool([job('a',{returnMs:20}),job('b',{enqueuedMs:1,scheduledMs:1})]);
  assert.equal(spans[1].reservedMs,11);assert.equal(records[0].responseReadyMs,31);
  assert.equal(records[1].completedMs,22);
});
test('release-before-call downstream does not hold slot', () => {
  const {spans,records}=pool([job('a',{downstreamMs:20}),job('b',{enqueuedMs:1,scheduledMs:1})]);
  assert.equal(spans[0].downstreamStartMs,11);assert.equal(spans[0].slotReleasedMs,11);
  assert.equal(spans[1].reservedMs,11);assert.equal(records[0].responseReadyMs,31);
});
test('hold-through-call downstream occupies slot exactly once', () => {
  const {spans,records}=pool([job('a',{downstreamMs:20,downstreamMode:'hold-through-call'}),job('b',{enqueuedMs:1,scheduledMs:1})]);
  assert.equal(spans[0].downstreamStartMs,10);assert.equal(spans[0].downstreamEndMs,30);
  assert.equal(spans[0].slotReleasedMs,31);assert.equal(spans[0].releaseTailMs,21);
  assert.equal(spans[1].reservedMs,31);assert.equal(records[0].responseReadyMs,31);
});
test('deadline in service retains late resource completion and blocks following job', () => {
  const {spans,records}=pool([job('a',{deadlineMs:4}),job('b',{enqueuedMs:1,scheduledMs:1})]);
  assert.equal(records[0].status,'timeout');assert.equal(records[0].completedMs,4);
  assert.equal(records[0].responseReadyMs,11);assert.equal(records[0].resourceCompletedMs,11);
  assert.equal(spans[1].reservedMs,11);
});
test('deadline during queue wait does not discard already-admitted work', () => {
  const {spans,records}=pool([job('a'),job('b',{scheduledMs:1,enqueuedMs:1,deadlineMs:3}),job('c',{scheduledMs:2,enqueuedMs:2})]);
  assert.equal(records[1].completedMs,4);assert.equal(records[1].status,'timeout');
  assert.equal(spans[1].reservedMs,11);assert.equal(spans[1].slotReleasedMs,22);assert.equal(spans[2].reservedMs,22);
});
test('return-only timeout cannot relabel later successful work as client success', () => {
  const {records}=pool([job('a',{returnMs:20,deadlineMs:12})]);
  assert.equal(records[0].status,'timeout');assert.equal(records[0].completedMs,12);assert.equal(records[0].responseReadyMs,31);
  assert.equal(records[0].workOutcome,'success');
});
test('deadline tie is timeout; strictly earlier response succeeds', () => {
  assert.equal(pool([job('a',{deadlineMs:11})]).records[0].status,'timeout');
  assert.equal(pool([job('a',{deadlineMs:11.01})]).records[0].status,'success');
});
test('failed jobs keep full occupancy and skip downstream work', () => {
  const {spans,records}=pool([job('a',{workOutcome:'error',downstreamMs:50,downstreamMode:'hold-through-call'}),job('b')]);
  assert.equal(records[0].status,'error');assert.equal(spans[0].slotReleasedMs,11);
  assert.equal(spans[0].downstreamExecuted,false);assert.equal(spans[1].reservedMs,11);
  assert.equal(pool([job('a',{workOutcome:'error',deadlineMs:4})]).records[0].status,'timeout');
});
test('non-comparable clocks, incomplete/inverted spans and nonfinite times refused', () => {
  const {spans:[s]}=pool([job('a')]);
  for(const bad of [{...s,clockDomain:'worker-local'},{...s,origin:'measured'},{...s,processingEndMs:NaN},{...s,reservedMs:-1},{...s,completionReceivedMs:6},{...s,slotReleasedMs:undefined}])
    assert.throws(()=>accountOccupancySpan(bad),/M4_OCCUPANCY_/);
});
test('same-slot overlaps and duplicate jobs rejected; independent slots allowed', () => {
  const {spans:[s]}=pool([job('a')]);
  assert.throws(()=>verifyOccupancyTrace([s,s]),/DUPLICATE_JOB/);
  assert.throws(()=>verifyOccupancyTrace([s,{...s,jobId:'b'}]),/SLOT_OVERLAP/);
  assert.equal(verifyOccupancyTrace([s,{...s,jobId:'b',slotId:'slot-1'}]).valid,true);
});
test('half-open equal release/reservation and zero-width work are legal', () => {
  const {spans}=pool([job('a'),job('b')]);assert.equal(spans[0].slotReleasedMs,spans[1].reservedMs);
  assert.equal(verifyOccupancyTrace(spans).valid,true);
  const zero={origin:'synthetic',clockDomain:SYNTHETIC_CLOCK,jobId:'z',resourceId:'synthetic-worker',slotId:'slot-0',enqueuedMs:5,reservedMs:5,processingStartMs:5,processingEndMs:5,completionReceivedMs:5,slotReleasedMs:5};
  assert.equal(verifyOccupancyTrace([spans[0],zero]).valid,true);
});
test('invalid budgets, identities, arrival ordering, policies and phases fail closed', () => {
  for(const bad of [job('a',{processingMs:-1}),job('a',{dispatchMs:Infinity}),job('a',{deadlineMs:0}),job('a',{downstreamMode:'implicit'}),job('a',{workOutcome:'unknown'}),job('',{}),job('a',{enqueuedMs:0,scheduledMs:1})])
    assert.throws(()=>pool([bad]),/M4_OCCUPANCY_/);
  assert.throws(()=>pool([job('a'),job('a')]),/JOB_ID/);
  assert.throws(()=>pool([job('a',{enqueuedMs:5}),job('b')]),/ARRIVAL_ORDER/);
  for(const slots of [0,65,1.5])assert.throws(()=>pool([],slots),/SLOTS/);
  assert.throws(()=>pool(Array(10001).fill(job('a'))),/JOBS_BUDGET/);
  assert.throws(()=>pool([job('a',{scheduledMs:1e9,enqueuedMs:1e9})]),/TIME_BUDGET/);
});
test('empty pool and zero-phase work; no input mutation or nondeterminism', () => {
  assert.equal(pool([]).drainedAtMs,0);
  const input=[job('a',{dispatchMs:0,processingMs:0,completionMessagingMs:0,releaseBookkeepingMs:0,returnMs:0})];
  const copy=structuredClone(input);Object.freeze(input[0]);Object.freeze(input);
  assert.deepEqual(pool(input),pool(input));assert.deepEqual(input,copy);
  assert.equal(pool(input).records[0].completedMs,0);
});
