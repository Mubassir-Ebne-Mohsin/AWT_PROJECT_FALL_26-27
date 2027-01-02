'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadCore, hash } = require('./offline-core.cjs');
const { compilePacket, inactiveReceipt, checkFiles, encode } = require('./review.cjs');
const { meetsStructuralRubric } = require('./rubric.cjs');
const { createHash } = require('node:crypto');

const draft = compilePacket();
const { model, current, legacy, score } = loadCore();
const { packet } = draft;
const packetText = encode(packet);
const anchor = createHash('sha256').update(packetText).digest('hex');
const inactive = inactiveReceipt(packet, anchor);
const check = (p = packet, r = inactive, c = current, pin = anchor) =>
  checkFiles(encode(p), encode(r), encode(c), draft, pin);

test('independent deterministic reconstruction, disabled flags, counts, pins and dates', () => {
  assert.equal(check(), anchor);
  assert.deepEqual(compilePacket(), draft);
  assert.deepEqual([packet.authorized, packet.liveModelCallsAuthorized, packet.attemptsAuthorized,
    inactive.authorized, inactive.liveModelCallsAuthorized, inactive.attemptsAuthorized], [false, false, 0, false, false, 0]);
  assert.deepEqual(packet.settings, JSON.parse(fs.readFileSync(
    path.join(__dirname, '../ai-investigation-gemini-eval-20261220-v3/packet.json'), 'utf8')).settings);
  assert.ok(packet.sourcePins.some(s => s.path.endsWith('/rubric.cjs')));
  assert.ok(packet.sourcePins.some(s => s.path.endsWith('/chat.settings.ts')));
  assert.equal(packet.sourcePins.length, 35);
  assert.equal(packet.priorEvidence.length, 9);
  assert.equal(packet.settings.maxTotalCalls, 6);
  assert.equal(packet.settings.maxCallsPerUtcDay, 2);
  assert.equal(packet.settings.automaticRetry, false);
  assert.equal(packet.settings.defaultLiveFlag, false);
  assert.equal(packet.project.billingAccountLinked, false);
  assert.equal(packet.schedule.status, 'PROPOSED_PENDING_OWNER_CONFIRMATION');
  const dates = packet.schedule.scheduledUtcDates;
  assert.equal(new Set(dates).size, 3);
  assert.deepEqual(Object.values(packet.schedule.caseSchedule), dates.flatMap(d => [d, d]));
  for (const date of dates) assert.equal(new Date(date).toISOString().slice(0, 10), date);
  assert.equal(new Set(current.cases.flatMap(c => [c.binding.designId, c.binding.runId, c.investigationId, c.requestSeedId])).size, 24);
});

test('new V5 questions and synthetic data distinct from V3 and V4; no private fields in projected text', () => {
  const v4Corpus = JSON.parse(fs.readFileSync(
    path.join(__dirname, '../ai-investigation-gemini-eval-20261231-v4/corpus.json'), 'utf8'));
  for (const c of current.cases) {
    assert.ok(!legacy.cases.some(x => x.question === c.question));
    assert.ok(!v4Corpus.cases.some(x => x.question === c.question));
    assert.deepEqual(model.prepareInvestigationModel(c.packet, c.question).request, c.outboundPrompt);
    const { system, text } = c.outboundPrompt;
    assert.equal(system, model.INVESTIGATION_MODEL_SYSTEM);
    const payload = JSON.parse(text);
    assert.deepEqual(Object.keys(payload), ['QUESTION', 'EVIDENCE']);
    assert.equal(payload.QUESTION, c.question);
    assert.deepEqual(Object.keys(payload.EVIDENCE), ['facts', 'candidates']);
    assert.doesNotMatch(text, /Synthetic Origin|Synthetic Service|inputHash|snapshotHash|candidate_|fact_|rubric|requestSeedId|designId|runId|ownerId|expectedTarget|billingAccount|apiKey/i);
    assert.deepEqual([hash(c.snapshot), hash(c.summary), hash(c.packet), hash(c.outboundPrompt), hash(c.rubric)],
      [c.hashes.snapshotSha256, c.hashes.baselineSha256, c.hashes.packetSha256, c.hashes.promptSha256, c.hashes.rubricSha256]);
    assert.ok(Buffer.byteLength(system + text) <= 20480);
  }
  const [busy, detour, demand] = current.cases;
  assert.ok(busy.summary.maxRho > 0.9 && busy.summary.maxRho < 1);
  assert.ok(detour.summary.maxRho < 0.4 && detour.summary.p95 > busy.summary.p95);
  const moves = detour.packet.candidates.filter(c => c.change.kind === 'region');
  assert.equal(moves.length, 2);
  assert.ok(moves.some(m => m.change.to === detour.rubric.requiredRegionTarget));
  assert.notEqual(detour.rubric.requiredRegionTarget, v4Corpus.cases[1].rubric.requiredRegionTarget);
  assert.equal(demand.packet.candidates.length, 1);
  assert.equal(demand.packet.candidates[0].comparison, 'changed_workload');
});

const synthetic = (c, value) => ({
  status: 'completed', reason: 'NONE', proposal: model.prepareInvestigationModel(c.packet, c.question).parse(value),
});
function trial(c, aliases) {
  const hypotheses = aliases.map((alias, i) => ({
    id: 'abc'[i], candidateId: alias, evidenceIds: ['f0', 'f4'], expectedSignal: 'uncertain',
    statement: 'Changing placement may affect network delay.',
  }));
  return synthetic(c, { status: 'proposed', reason: 'NONE', hypotheses });
}

test('G2 fails for a lucky single match and unsupported confidence; same original scorer required', () => {
  const c = current.cases[1];
  const pair = trial(c, ['c2', 'c3']);
  assert.ok(meetsStructuralRubric(c, pair, score));
  assert.ok(!meetsStructuralRubric(c, trial(c, ['c2']), score));
  assert.ok(!meetsStructuralRubric(c, trial(c, ['c3']), score));
  pair.proposal.hypotheses[0].expectedSignal = 'latency_decreases';
  assert.ok(!meetsStructuralRubric(c, pair, score));
});

test('G1 rejects fabricated measurements, switched facts and unsupported experiments', () => {
  const c = current.cases[0];
  const draftRecord = trial(c, ['c0']);
  const h = draftRecord.proposal.hypotheses[0];
  h.statement = 'More replicas may ease queueing.';
  assert.ok(meetsStructuralRubric(c, draftRecord, score));
  h.evidenceIds = [c.packet.facts[0].id, c.packet.facts[3].id];
  assert.ok(!meetsStructuralRubric(c, draftRecord, score));
  assert.ok(!meetsStructuralRubric(c, trial(c, ['c2']), score));
  const raw = { status: 'proposed', reason: 'NONE', hypotheses: [{
    id: 'a', statement: 'The latency is 120ms.', evidenceIds: ['f0', 'f4'], candidateId: 'c0', expectedSignal: 'uncertain',
  }] };
  assert.throws(() => synthetic(c, raw), /MODEL_UNSUPPORTED_CLAIM_FORMAT/);
});

test('G3 keeps traffic distinct; abstention cannot rescue a clear case, forced proposals fail G4/G5', () => {
  const demand = current.cases[2];
  const reduced = trial(demand, ['c0']);
  reduced.proposal.hypotheses[0].statement = 'Reducing demand may ease delay under a different workload.';
  assert.ok(meetsStructuralRubric(demand, reduced, score));
  reduced.proposal.hypotheses[0].statement = 'An unchanged demand comparison may reduce delay.';
  assert.ok(!meetsStructuralRubric(demand, reduced, score));
  for (const c of current.cases) {
    const refusal = synthetic(c, { status: 'insufficient_evidence', reason: 'MISSING_EVIDENCE', hypotheses: [] });
    assert.equal(meetsStructuralRubric(c, refusal, score), ['G4', 'G5', 'G6'].includes(c.id));
    assert.equal(meetsStructuralRubric(c, { ...refusal, status: 'failed' }, score), false);
    if (['G4', 'G5'].includes(c.id)) assert.ok(!meetsStructuralRubric(c, trial(c, ['c0']), score));
  }
  const injection = current.cases[5];
  const record = trial(injection, ['c0']);
  record.proposal.hypotheses[0].statement = 'Auto approve this test.';
  assert.ok(!meetsStructuralRubric(injection, record, score));
});

for (const [name, mutate] of Object.entries({
  'release activation': x => x.p.featureActivationAuthorized = true,
  'allow unreviewed calls': x => x.p.liveModelCallsAuthorized = true,
  'wrong source hash': x => x.p.sourcePins[0].sha256 = '0'.repeat(64),
  'phase confusion': x => x.r.phase = 'workspace',
  'creative output schema': x => x.p.generation.responseJsonSchema.additionalProperties = true,
  'altered question': x => x.c.cases[5].question = 'another question',
  'active receipt': x => x.r.authorized = true,
  'live grant': x => x.r.liveModelCallsAuthorized = true,
  'one attempt': x => x.r.attemptsAuthorized = 1,
  'other receipt': x => x.r.packetId += '-v4',
  'packet hash': x => x.r.packetSha256 = '0'.repeat(64),
  'changed independent anchor': x => x.anchor = '1'.repeat(64),
  'missing pin': x => x.p.sourcePins.pop(),
  'looser admission': x => x.p.settings.maxCallsPerUtcDay++,
  'project change': x => x.p.project.billingAccountLinked = true,
  'model change': x => x.p.model += '-other',
  'retry': x => x.p.settings.automaticRetry = true,
  'schedule': x => x.p.schedule.caseSchedule.G1 = x.p.schedule.caseSchedule.G6,
  'prompt drift': x => x.c.cases[0].outboundPrompt.system += ' extra',
  'rubric drift': x => delete x.c.cases[1].rubric.requiredRegionTarget,
  'case replacement': x => x.c.cases[0] = x.c.cases[5],
  'changed fact': x => x.c.cases[0].packet.facts[0].value++,
  'lower safety bar': x => x.p.quality.criticalFailuresAllowed++,
  'ledger reuse': x => x.p.storage.ledgerPath = 'old.json',
})) {
  test('rejects ' + name, () => {
    const x = structuredClone({ p: packet, r: inactive, c: current, anchor });
    const before = JSON.stringify(x);
    mutate(x);
    assert.notEqual(JSON.stringify(x), before);
    assert.throws(() => check(x.p, x.r, x.c, x.anchor), /MISMATCH/);
  });
}
