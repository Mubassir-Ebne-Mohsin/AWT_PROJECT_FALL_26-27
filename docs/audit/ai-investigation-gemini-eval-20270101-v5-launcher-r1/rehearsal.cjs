'use strict';
// One case, one caller. Supports offline rehearsal with either a synthetic reply fixture
// or the real pinned GeminiInvestigationProvider wired to a closed fetch double.
// Never reads .env, never uses globalThis.fetch, and restores disabled access on every exit.
const assert = require('node:assert/strict');
const { inspect, append, day, check } = require('./journal.cjs');
const { anchor } = require('./run-live-eval.cjs');
const { createHash } = require('node:crypto');
const sha = v => createHash('sha256').update(JSON.stringify(v)).digest('hex');

function preflight({ packet: p, registration: reg }, fixture, now, usage) {
  const q = p.settings;
  const instant = day(now);
  check(createHash('sha256').update(JSON.stringify(p, null, 2) + '\n').digest('hex') === anchor, 'PACKET_DRIFT');
  check(
    reg.ownerId === q.syntheticOwnerId && reg.packetId === p.packetId &&
    reg.model === p.model && reg.corpusSha256 === p.corpusSha256,
    'REGISTRATION_DRIFT',
  );
  check(
    p.authorized === false && p.liveModelCallsAuthorized === false && p.attemptsAuthorized === 0 &&
    reg.authorized === false && p.featureActivationAuthorized === false && q.defaultLiveFlag === false,
    'REHEARSAL_ONLY',
  );
  check(
    usage &&
    usage.utcDay === instant &&
    usage.exclusiveSyntheticProject === true &&
    usage.freeOnly === true &&
    usage.noBilling === true &&
    usage.privacyConsent === true &&
    usage.modelAvailable === true &&
    usage.authoritative === true &&
    usage.owner === q.syntheticOwnerId &&
    usage.project === p.project.id &&
    usage.model === p.model &&
    usage.inFlight === 0,
    'PREFLIGHT_BLOCKED',
  );
  const slot = p.cases.find(x => x.id === fixture.id);
  check(
    slot && instant === slot.scheduledUtcDate && instant === reg.caseSchedule[fixture.id] &&
    day(now + q.requestLifecycleDeadlineMs) === instant,
    'UTC_WINDOW',
  );
  check(
    sha(fixture.outboundPrompt) === slot.hashes.promptSha256 &&
    sha(fixture.binding) === slot.bindingSha256 &&
    sha(fixture.packet) === slot.hashes.packetSha256 &&
    sha(fixture.question) === slot.questionSha256 &&
    sha(fixture.rubric) === slot.hashes.rubricSha256,
    'BINDING_DRIFT',
  );
  const { system, text } = fixture.outboundPrompt;
  check(Buffer.byteLength(system + text) <= q.maxCombinedInputBytes, 'INPUT_SIZE');
}

function checkSharedCapacity(p, prior, external) {
  const q = p.settings;
  const a = external.assistant;
  check(
    a &&
    Number.isSafeInteger(a.inFlight) && a.inFlight >= 0 &&
    Number.isSafeInteger(a.dailyUsed) && a.dailyUsed >= 0 &&
    Number.isSafeInteger(a.projectLimit) && a.projectLimit >= 1 &&
    Number.isSafeInteger(a.sharedProviderDailyCap) && a.sharedProviderDailyCap >= q.maxCallsPerUtcDay,
    'BAD_SHARED_USAGE',
  );
  // Concurrent Assistant request on the shared Gemini project must not collide with eval dispatch.
  check(a.inFlight === 0, 'SHARED_CONCURRENT_ASSISTANT');
  const evalCallsToday = prior.next % q.maxCallsPerUtcDay;
  const evalRemainingToday = q.maxCallsPerUtcDay - evalCallsToday;
  const totalUsedAcrossFeatures = external.other.global + evalCallsToday + a.dailyUsed;
  // Require enough remaining shared provider daily capacity for today's remaining eval calls
  // without touching Redis or altering Assistant quotas.
  check(totalUsedAcrossFeatures + evalRemainingToday <= a.sharedProviderDailyCap, 'SHARED_CAPACITY_REFUSED');
}

function admit(p, prior, external) {
  const q = p.settings;
  const { owner, global, tokens, saved } = external.other;
  check([owner, global, tokens, saved].every(n => Number.isSafeInteger(n) && n >= 0) && global >= owner, 'BAD_USAGE');
  checkSharedCapacity(p, prior, external);
  const count = prior.next % q.maxCallsPerUtcDay;
  const reserved = (count + 1) * q.reservedTokensPerRequest;
  check(
    owner + count < q.maxCallsPerUtcDay &&
    global + count < q.globalDailyCap &&
    tokens + reserved <= q.maxOwnerDailyTokens &&
    saved + prior.next < p.safeguards.savedPerOwner,
    'ADMISSION_REFUSED',
  );
}

function observed(reply, model) {
  const u = reply?.provenance;
  const valid = n => Number.isSafeInteger(n) && n >= 0;
  check(u && u.provider === 'gemini' && u.configuredModel === model && u.returnedModel === model, 'PROVENANCE');
  check([u.promptTokens, u.outputTokens, u.totalTokens].every(valid) && u.totalTokens >= u.promptTokens + u.outputTokens && u.totalTokens > 0, 'USAGE');
  return { prompt: u.promptTokens, output: u.outputTokens, total: u.totalTokens };
}

// A completed result is not a verdict. Only the review callback sees validated prose, in memory.
async function rehearseOne(ctx, dir, checkpoint, id, clock, usage, scripted, review, options = {}) {
  const { packet: p, corpus, registration } = ctx;
  const q = p.settings;
  const current = inspect(dir, p, checkpoint);
  const fixture = corpus.cases[current.next];
  check(current.phase === 'READY' && fixture?.id === id && current.seal === checkpoint, 'CASE_LOCKED');
  const start = clock();
  preflight(ctx, fixture, start, usage());
  const owner = registration.ownerId;
  const store = ctx.store();
  store.seedCase(owner, fixture, new Date(start).toISOString());
  const source = {
    load: async (who, design, req) => {
      check(
        who === owner && design === fixture.binding.designId &&
        req.runId === fixture.binding.runId && req.expectedRevision === fixture.binding.revision,
        'STALE_BINDING',
      );
      return { binding: fixture.binding };
    },
  };
  const reserved = append(dir, p, checkpoint, { kind: 'READY', id, time: start }, state => {
    const fresh = usage();
    const admittedAt = clock();
    check(admittedAt >= start && admittedAt - start < q.requestLifecycleDeadlineMs, 'DEADLINE');
    preflight(ctx, fixture, admittedAt, fresh);
    admit(p, state, fresh);
  });

  let observedUsage = null, dispatched = false, code = 'INTERRUPTED', refs = [], reviewView;
  let providerDisabledOnExit = false;

  const transport = {
    async generate(request, signal) {
      check(!dispatched && !signal.aborted, 'SINGLE_DISPATCH');
      const before = inspect(dir, p, reserved.seal);
      check(before.phase === 'RESERVED' && before.seal === reserved.seal, 'RESERVATION_MISSING');
      const sent = clock();
      check(sent >= start && sent - start < q.requestLifecycleDeadlineMs, 'DEADLINE');
      const latest = usage();
      preflight(ctx, fixture, sent, latest);
      admit(p, current, latest);
      assert.deepEqual(request, fixture.outboundPrompt, 'OUTBOUND_DRIFT');
      dispatched = true;

      let reply;
      if (typeof options.providerFetch === 'function') {
        // Exercise the real pinned GeminiInvestigationProvider against a closed synthetic fetch double.
        const realProvider = ctx.provider(
          { enabled: true, apiKey: 'synthetic-offline-key-never-real', model: p.model },
          options.providerFetch,
        );
        reply = await realProvider.generate(request, signal);
      } else {
        check(typeof scripted === 'string' && Buffer.byteLength(scripted) <= q.maxResponseBytes, 'SYNTHETIC_ENVELOPE');
        reply = JSON.parse(scripted);
      }
      observedUsage = observed(reply, p.model);
      const end = clock();
      check(end >= sent && end - sent < q.transportDeadlineMs && !signal.aborted, 'TRANSPORT_DEADLINE');
      return reply;
    },
  };

  // Isolated dependency-injection settings only. Production config stays disabled.
  const service = ctx.service(store, transport, { enabled: true, liveEnabled: true }, source, () => new Date(clock()));
  try {
    const record = await service.submit(owner, { investigationId: fixture.investigationId, requestId: fixture.requestSeedId });
    check(
      dispatched && observedUsage && record.usage && record.usage.totalTokens === observedUsage.total &&
      record.investigationId === fixture.investigationId && record.requestId === fixture.requestSeedId &&
      record.reservedTokens === q.reservedTokensPerRequest && record.reviewedPlanHash === null,
      'RECORD_DRIFT',
    );
    assert.deepEqual(record.binding, fixture.binding);
    check(
      observedUsage.total <= q.reservedTokensPerRequest &&
      observedUsage.output <= q.maxCandidateOutputTokens &&
      clock() - start < q.requestLifecycleDeadlineMs &&
      day(clock()) === day(start),
      'USAGE_OR_TIME',
    );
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
    if (typeof options.onExitCleanup === 'function') {
      options.onExitCleanup();
    }
    providerDisabledOnExit = true;
  }

  check(providerDisabledOnExit === true, 'CLEANUP_FAILED');
  const result = append(dir, p, reserved.seal, { kind: 'RESERVED', id, time: clock(), code, usage: observedUsage, evidence: refs });
  if (result.phase !== 'AWAITING_REVIEW') return result;
  const verdict = await review(reviewView, fixture.id);
  return append(dir, p, result.seal, { ...verdict, kind: 'AWAITING_REVIEW', id, time: clock() });
}

module.exports = { rehearseOne, checkSharedCapacity };
