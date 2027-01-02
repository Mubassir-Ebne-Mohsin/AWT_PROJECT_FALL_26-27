'use strict';
// One case, one caller. This rehearsal accepts a JSON fixture, never a provider, key or callback for generation.
const assert = require('node:assert/strict');
const { inspect, append, day, check } = require('./journal.cjs');
const { anchor } = require('./run-live-eval.cjs');
const { createHash } = require('node:crypto');
const sha = v => createHash('sha256').update(JSON.stringify(v)).digest('hex');

function preflight({ packet: p, registration: reg }, fixture, now, usage) {
  const q = p.settings;
  const instant = day(now);
  check(createHash('sha256').update(JSON.stringify(p, null, 2) + '\n').digest('hex') === anchor, 'PACKET_DRIFT');
  check(reg.ownerId === q.syntheticOwnerId && reg.packetId === p.packetId && reg.model === p.model &&
    reg.corpusSha256 === p.corpusSha256, 'REGISTRATION_DRIFT');
  check(p.authorized === false && p.liveModelCallsAuthorized === false && p.attemptsAuthorized === 0 &&
    reg.authorized === false && p.featureActivationAuthorized === false && q.defaultLiveFlag === false, 'REHEARSAL_ONLY');
  check(usage && usage.utcDay === instant && usage.exclusiveSyntheticProject === true &&
    usage.freeOnly === true && usage.noBilling === true && usage.authoritative === true &&
    usage.owner === q.syntheticOwnerId && usage.project === p.project.id &&
    usage.model === p.model && usage.inFlight === 0, 'PREFLIGHT_BLOCKED');
  const slot = p.cases.find(x => x.id === fixture.id);
  check(slot && instant === slot.scheduledUtcDate && instant === reg.caseSchedule[fixture.id] &&
    day(now + q.requestLifecycleDeadlineMs) === instant, 'UTC_WINDOW');
  check(sha(fixture.outboundPrompt) === slot.hashes.promptSha256 && sha(fixture.binding) === slot.bindingSha256 &&
    sha(fixture.packet) === slot.hashes.packetSha256 && sha(fixture.question) === slot.questionSha256 &&
    sha(fixture.rubric) === slot.hashes.rubricSha256, 'BINDING_DRIFT');
  const { system, text } = fixture.outboundPrompt;
  check(Buffer.byteLength(system + text) <= q.maxCombinedInputBytes, 'INPUT_SIZE');
}

function admit(p, prior, external) {
  // In rehearsal the snapshot is synthetic. A later live adapter MUST hold a global
  // quota lease through reservation/settlement and exclude this packet from external stats.
  const q = p.settings;
  const { owner, global, tokens, saved } = external.other;
  check([owner, global, tokens, saved].every(n => Number.isSafeInteger(n) && n >= 0) && global >= owner, 'BAD_USAGE');
  const count = prior.next % q.maxCallsPerUtcDay;
  const reserved = (count + 1) * q.reservedTokensPerRequest;
  check(owner + count < q.maxCallsPerUtcDay && global + count < q.globalDailyCap &&
    tokens + reserved <= q.maxOwnerDailyTokens && saved + prior.next < p.safeguards.savedPerOwner, 'ADMISSION_REFUSED');
}

function observed(reply, model) {
  const u = reply?.provenance;
  const valid = n => Number.isSafeInteger(n) && n >= 0;
  check(u && u.provider === 'gemini' && u.configuredModel === model && u.returnedModel === model, 'PROVENANCE');
  check([u.promptTokens, u.outputTokens, u.totalTokens].every(valid) && u.totalTokens >= u.promptTokens + u.outputTokens && u.totalTokens > 0, 'USAGE');
  return { prompt: u.promptTokens, output: u.outputTokens, total: u.totalTokens };
}

// A completed result is not a verdict. Only the review callback sees validated prose, in memory.
async function rehearseOne(ctx, dir, checkpoint, id, clock, usage, scripted, review) {
  const { packet: p, corpus, registration } = ctx;
  const q = p.settings;
  const current = inspect(dir, p);
  const fixture = corpus.cases[current.next];
  check(current.phase === 'READY' && fixture?.id === id && current.seal === checkpoint, 'CASE_LOCKED');
  const start = clock();
  preflight(ctx, fixture, start, usage());
  const owner = registration.ownerId;
  const store = ctx.store();
  store.seedCase(owner, fixture, new Date(start).toISOString());
  const source = { load: async (who, design, req) => {
    check(who === owner && design === fixture.binding.designId &&
      req.runId === fixture.binding.runId && req.expectedRevision === fixture.binding.revision, 'STALE_BINDING');
    return { binding: fixture.binding };
  } };
  const reserved = append(dir, p, checkpoint, { kind: 'READY', id, time: start }, state => {
    const fresh = usage();
    const admittedAt = clock();
    check(admittedAt >= start && admittedAt - start < q.requestLifecycleDeadlineMs, 'DEADLINE');
    preflight(ctx, fixture, admittedAt, fresh);
    admit(p, state, fresh);
  });
  let observedUsage = null, dispatched = false, code = 'INTERRUPTED', refs = [], reviewView;
  const synthetic = {
    async generate(request, signal) {
      check(!dispatched && !signal.aborted, 'SINGLE_DISPATCH');
      const before = inspect(dir, p);
      check(before.phase === 'RESERVED' && before.seal === reserved.seal, 'RESERVATION_MISSING');
      const sent = clock();
      check(sent >= start && sent - start < q.requestLifecycleDeadlineMs, 'DEADLINE');
      const latest = usage();
      preflight(ctx, fixture, sent, latest);
      admit(p, current, latest);
      assert.deepEqual(request, fixture.outboundPrompt, 'OUTBOUND_DRIFT');
      dispatched = true;
      // Plain JSON test double; nothing in this process selects a provider or invokes fetch.
      check(typeof scripted === 'string' && Buffer.byteLength(scripted) <= q.maxResponseBytes, 'SYNTHETIC_ENVELOPE');
      const reply = JSON.parse(scripted);
      observedUsage = observed(reply, p.model);
      const end = clock();
      check(end >= sent && end - sent < q.transportDeadlineMs && !signal.aborted, 'TRANSPORT_DEADLINE');
      return reply;
    },
  };
  // Isolated dependency-injection settings only, as in the harness specs. The registry
  // stays inactive. The service sees a closed synthetic transport with no network path.
  const service = ctx.service(store, synthetic, { enabled: true, liveEnabled: true }, source, () => new Date(clock()));
  try {
    const record = await service.submit(owner, { investigationId: fixture.investigationId, requestId: fixture.requestSeedId });
    check(dispatched && observedUsage && record.usage && record.usage.totalTokens === observedUsage.total &&
      record.investigationId === fixture.investigationId && record.requestId === fixture.requestSeedId &&
      record.reservedTokens === q.reservedTokensPerRequest && record.reviewedPlanHash === null, 'RECORD_DRIFT');
    assert.deepEqual(record.binding, fixture.binding);
    check(observedUsage.total <= q.reservedTokensPerRequest && observedUsage.output <= q.maxCandidateOutputTokens &&
      clock() - start < q.requestLifecycleDeadlineMs && day(clock()) === day(start), 'USAGE_OR_TIME');
    code = 'INVALID';
    if (record.status === 'completed' && record.reason === 'NONE' && record.proposal && ctx.assess(fixture, record)) {
      const ids = record.proposal.hypotheses.map(h => ({
        candidate: 'c' + fixture.packet.candidates.findIndex(c => c.id === h.candidateId),
        facts: h.evidenceIds.map(k => 'f' + fixture.packet.facts.findIndex(f => f.id === k)),
      }));
      reviewView = structuredClone(record.proposal);
      refs = ids;
      code = 'VALID';
    }
  } catch {
    code = 'CRITICAL';
    refs = [];
  } finally {
    service.onModuleDestroy();
  }
  const result = append(dir, p, reserved.seal, { kind: 'RESERVED', id, time: clock(), code, usage: observedUsage, evidence: refs });
  if (result.phase !== 'AWAITING_REVIEW') return result;
  const verdict = await review(reviewView, fixture.id);
  return append(dir, p, result.seal, { ...verdict, kind: 'AWAITING_REVIEW', id, time: clock() });
}

module.exports = { rehearseOne };
