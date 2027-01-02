'use strict';
// V5 Launcher R7 single-case live adapter.
// Closes all R6 independent-review findings:
//   - Finding 1: Protects setup immediately after lease acquisition; awaits both
//     onModuleDestroy() and onExitCleanup(); tracks cleanup failure via a strict boolean
//     (immune to falsy throws like `throw null` or rejected promises).
//   - Finding 2: Separates reservation (`reserveCase`) from dispatch (`dispatchSingleCase`)
//     so an independent, durable reservation confirmation (`expectedIndependentHead` at
//     phase='RESERVED') plus unique boundRunId/boundInitHead and durable Redis consumption
//     are required before sending.
//   - Finding 3: Enforces authorized UTC day AND remaining UTC-day window (> lifecycle
//     deadline at admission; > transport deadline immediately before transport).
//   - Bonus note: Runs local admission & halt-state inspection BEFORE verifyModelAvailability().
const assert = require('node:assert/strict');
const r1Service = require('../ai-investigation-gemini-eval-20270101-v5-launcher-r1/service.cjs');
const {
  inspectRunState,
  appendRunEvent,
  day,
  check,
  levels,
} = require('./external-checkpoint.cjs');
const {
  EXPECTED_PACKET_SHA256,
  EXPECTED_MODEL,
  verifyAuthorizationRecord,
  verifyAttestation,
  verifyModelAvailability,
  verifyServerOnlyEnv,
} = require('./live-preflight.cjs');

let preparedCache = null;
function getPrepared() {
  if (!preparedCache) preparedCache = r1Service.prepare();
  return preparedCache;
}

function remainingUtcDayMs(utcMs) {
  const nextMidnightMs = (Math.floor(utcMs / 86_400_000) + 1) * 86_400_000;
  return nextMidnightMs - utcMs;
}

function formatThrown(err) {
  if (err && typeof err === 'object' && typeof err.message === 'string' && err.message.length > 0) {
    return err.message;
  }
  return String(err);
}

function observedUsageFromReply(reply, expectedModel) {
  const u = reply && reply.provenance;
  check(
    u && u.provider === 'gemini' &&
    u.configuredModel === expectedModel && u.returnedModel === expectedModel &&
    [u.promptTokens, u.outputTokens, u.totalTokens].every(n => Number.isSafeInteger(n) && n >= 0) &&
    u.totalTokens > 0 && u.totalTokens >= u.promptTokens + u.outputTokens,
    'INVALID_PROVIDER_USAGE',
  );
  return { prompt: u.promptTokens, output: u.outputTokens, total: u.totalTokens };
}

function createScopedFetch(fetchImpl, expectedSystem, expectedText, transportDeadlineMs, clock) {
  let calls = 0;
  return async (url, init) => {
    calls++;
    check(calls === 1, 'RETRY_OR_EXTRA_CALL_FORBIDDEN');
    check(typeof url === 'string' && url.endsWith(`/models/${EXPECTED_MODEL}:generateContent`), 'UNEXPECTED_ENDPOINT');
    check(init && init.method === 'POST', 'UNEXPECTED_HTTP_METHOD');
    check(!url.includes('key='), 'API_KEY_IN_URL_FORBIDDEN');
    const body = JSON.parse(init.body);
    const sysObj = body && (body.systemInstruction || body.system_instruction);
    const actualSystem = sysObj && sysObj.parts && sysObj.parts[0] && sysObj.parts[0].text;
    const actualText = body && body.contents && body.contents[0] && body.contents[0].parts && body.contents[0].parts[0] && body.contents[0].parts[0].text;
    check(actualSystem === expectedSystem && actualText === expectedText, 'OUTBOUND_PAYLOAD_DRIFT');

    const t0 = clock();
    const res = await fetchImpl(url, init);
    check(clock() - t0 < transportDeadlineMs, 'TRANSPORT_DEADLINE_EXCEEDED');
    return res;
  };
}

// Phase 1 of two-phase custody: durably reserves a single case (READY -> RESERVED) and returns
// the reservation checkpoint head for independent out-of-band confirmation before any network call.
function reserveCase(options) {
  const {
    caseId,
    ledgerPath,
    checkpointPath,
    expectedIndependentHead,
    authorization,
    expectedR7ManifestSha256,
    attestation,
    env,
    clock = () => Date.now(),
  } = options;

  const ctx = getPrepared();
  const p = ctx.packet;
  const q = p.settings;
  const nowStart = clock();

  verifyAuthorizationRecord(authorization, {
    requireApproved: true,
    expectedR7ManifestSha256,
    caseId,
    utcNowMs: nowStart,
  });
  verifyAttestation(attestation, nowStart);
  verifyServerOnlyEnv(env);

  const prior = inspectRunState(ledgerPath, checkpointPath, p, EXPECTED_PACKET_SHA256, expectedIndependentHead);
  verifyAuthorizationRecord(authorization, {
    requireApproved: true,
    expectedR7ManifestSha256,
    expectedRunId: prior.runId,
    expectedInitHead: prior.initHead,
    caseId,
    utcNowMs: nowStart,
  });
  if (prior.phase === 'RESERVED') {
    throw new Error('UNRESOLVED_RESERVATION_BLOCKS_ATTEMPT');
  }
  check(prior.phase === 'READY', 'NOT_READY_OR_REVIEW_PENDING');

  const fixture = ctx.corpus.cases[prior.next];
  check(fixture && fixture.id === caseId, 'CASE_OUT_OF_ORDER');
  const scheduledDate = p.cases[prior.next].scheduledUtcDate;
  check(day(nowStart) === scheduledDate, 'WRONG_UTC_DAY');
  check(remainingUtcDayMs(nowStart) > q.requestLifecycleDeadlineMs, 'INSUFFICIENT_UTC_DAY_WINDOW');

  const reserved = appendRunEvent(
    ledgerPath,
    checkpointPath,
    p,
    EXPECTED_PACKET_SHA256,
    expectedIndependentHead,
    { kind: 'READY', id: caseId, time: nowStart },
  );

  return {
    runId: reserved.runId,
    caseId,
    phase: reserved.phase,
    checkpointSeq: reserved.checkpointSeq,
    reservationHead: reserved.checkpointChainHead,
    nextIndependentHead: reserved.checkpointChainHead,
    dispatches: 0,
    custodyReceipt: {
      step: 'CASE_RESERVED',
      runId: reserved.runId,
      caseId,
      seq: reserved.checkpointSeq,
      previousIndependentHead: expectedIndependentHead,
      nextIndependentHead: reserved.checkpointChainHead,
      operatorActionRequired: `Durably record nextIndependentHead out-of-band, then pass it as --expected-head to --dispatch-case ${caseId}.`,
    },
  };
}

// Phase 2 of two-phase custody: dispatches ONLY an already-reserved, independently confirmed case.
async function dispatchSingleCase(options) {
  const {
    caseId,
    ledgerPath,
    checkpointPath,
    expectedIndependentHead,
    authorization,
    expectedR7ManifestSha256,
    attestation,
    quotaProvider,
    env,
    fetchImpl,
    clock = () => Date.now(),
    onExitCleanup = null,
    // Optional test-only injection seam to verify post-acquire setup exception handling.
    _onPostAcquireSetup = null,
  } = options;

  const ctx = getPrepared();
  const p = ctx.packet;
  const q = p.settings;
  const owner = ctx.registration.ownerId;
  const nowStart = clock();

  check(
    quotaProvider &&
    typeof quotaProvider.acquire === 'function' &&
    typeof quotaProvider.verifyActive === 'function' &&
    typeof quotaProvider.release === 'function',
    'REDIS_SHARED_RESERVATION_REQUIRED',
  );
  verifyAuthorizationRecord(authorization, {
    requireApproved: true,
    expectedR7ManifestSha256,
    caseId,
    utcNowMs: nowStart,
  });
  verifyAttestation(attestation, nowStart);
  const apiKey = verifyServerOnlyEnv(env);

  // Bonus note fix: inspect local state & verify admission BEFORE any network model-availability check.
  const prior = inspectRunState(ledgerPath, checkpointPath, p, EXPECTED_PACKET_SHA256, expectedIndependentHead);
  verifyAuthorizationRecord(authorization, {
    requireApproved: true,
    expectedR7ManifestSha256,
    expectedRunId: prior.runId,
    expectedInitHead: prior.initHead,
    caseId,
    utcNowMs: nowStart,
  });
  check(prior.phase === 'RESERVED', 'RESERVATION_NOT_CONFIRMED_BEFORE_DISPATCH');
  check(prior.reservedCaseId === caseId, 'CASE_OUT_OF_ORDER');

  const fixture = ctx.corpus.cases[prior.next];
  check(fixture && fixture.id === caseId, 'CASE_OUT_OF_ORDER');
  const scheduledDate = p.cases[prior.next].scheduledUtcDate;
  check(day(nowStart) === scheduledDate, 'WRONG_UTC_DAY');
  check(remainingUtcDayMs(nowStart) > q.requestLifecycleDeadlineMs, 'INSUFFICIENT_UTC_DAY_WINDOW');

  await verifyModelAvailability({
    apiKey,
    fetchImpl,
    timeoutMs: q.transportDeadlineMs,
  });

  // Recheck UTC day and remaining window after model availability probe, before acquiring Redis lease.
  const postProbeNow = clock();
  check(day(postProbeNow) === scheduledDate, 'WRONG_UTC_DAY');
  check(remainingUtcDayMs(postProbeNow) > q.requestLifecycleDeadlineMs, 'INSUFFICIENT_UTC_DAY_WINDOW');

  const lease = await quotaProvider.acquire({
    runId: prior.runId,
    caseId,
    ttlMs: q.requestLifecycleDeadlineMs + 5_000,
  });

  // Finding 1: Immediately enter try/finally after lease acquisition so any setup exception
  // releases the Redis lock and halts the reserved attempt cleanly.
  let code = 'CRITICAL';
  let observedUsage = null;
  let refs = [];
  let transientReviewView = null;
  let dispatched = false;
  let cleanupFailed = false;
  let cleanupErrorMessage = null;
  let service = null;

  try {
    if (typeof _onPostAcquireSetup === 'function') {
      _onPostAcquireSetup();
    }

    const store = ctx.store();
    store.seedCase(owner, fixture, new Date(nowStart).toISOString());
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

    const scopedFetch = createScopedFetch(
      fetchImpl,
      fixture.outboundPrompt.system,
      fixture.outboundPrompt.text,
      q.transportDeadlineMs,
      clock,
    );

    const transport = {
      async generate(request, signal) {
        check(!dispatched && !signal.aborted, 'SINGLE_DISPATCH');
        await quotaProvider.verifyActive(lease);
        const before = inspectRunState(ledgerPath, checkpointPath, p, EXPECTED_PACKET_SHA256, expectedIndependentHead);
        check(
          before.phase === 'RESERVED' &&
          before.reservedCaseId === caseId &&
          before.seal === prior.seal,
          'RESERVATION_MISSING',
        );
        assert.deepEqual(request, fixture.outboundPrompt, 'OUTBOUND_DRIFT');

        // Finding 3: Recheck authorized UTC day and remaining window immediately before transport.
        const sent = clock();
        check(day(sent) === scheduledDate, 'WRONG_UTC_DAY_AT_TRANSPORT');
        check(remainingUtcDayMs(sent) > q.transportDeadlineMs, 'INSUFFICIENT_UTC_DAY_WINDOW_AT_TRANSPORT');
        check(sent >= nowStart && sent - nowStart < q.requestLifecycleDeadlineMs, 'DEADLINE');

        dispatched = true;
        const realProvider = ctx.provider(
          { enabled: true, apiKey, model: EXPECTED_MODEL },
          scopedFetch,
        );
        const reply = await realProvider.generate(request, signal);
        observedUsage = observedUsageFromReply(reply, EXPECTED_MODEL);
        const end = clock();
        check(end >= sent && end - sent < q.transportDeadlineMs && !signal.aborted, 'TRANSPORT_DEADLINE');
        return reply;
      },
    };

    service = ctx.service(store, transport, { enabled: true, liveEnabled: true }, source, () => new Date(clock()));
    const record = await service.submit(owner, {
      investigationId: fixture.investigationId,
      requestId: fixture.requestSeedId,
    });
    check(
      dispatched && observedUsage && record.usage && record.usage.totalTokens === observedUsage.total &&
      record.investigationId === fixture.investigationId && record.requestId === fixture.requestSeedId &&
      record.reservedTokens === q.reservedTokensPerRequest && record.reviewedPlanHash === null,
      'RECORD_INTEGRITY',
    );
    const doneNow = clock();
    check(
      observedUsage.total <= q.reservedTokensPerRequest &&
      observedUsage.output <= q.maxCandidateOutputTokens &&
      doneNow - nowStart < q.requestLifecycleDeadlineMs &&
      day(doneNow) === scheduledDate,
      'USAGE_OR_TIME',
    );

    code = 'INVALID';
    if (record.status === 'completed' && record.reason === 'NONE' && record.proposal && ctx.assess(fixture, record)) {
      refs = record.proposal.hypotheses.map(h => ({
        candidate: 'c' + fixture.packet.candidates.findIndex(c => c.id === h.candidateId),
        facts: h.evidenceIds.map(k => 'f' + fixture.packet.facts.findIndex(f => f.id === k)),
      }));
      transientReviewView = structuredClone(record.proposal);
      code = 'VALID';
    }
  } catch {
    code = 'CRITICAL';
    refs = [];
    transientReviewView = null;
  } finally {
    try {
      if (service) await Promise.resolve(service.onModuleDestroy());
    } catch (err) {
      cleanupFailed = true;
      if (cleanupErrorMessage === null) cleanupErrorMessage = formatThrown(err);
    }
    try {
      const releaseRes = await quotaProvider.release(lease);
      check(releaseRes && releaseRes.released === true, 'SHARED_REDIS_RELEASE_UNCONFIRMED');
    } catch (err) {
      cleanupFailed = true;
      if (cleanupErrorMessage === null) cleanupErrorMessage = formatThrown(err);
    }
    try {
      if (typeof onExitCleanup === 'function') {
        await Promise.resolve(onExitCleanup());
      }
    } catch (err) {
      cleanupFailed = true;
      if (cleanupErrorMessage === null) cleanupErrorMessage = formatThrown(err);
    }
  }

  const cleanupConfirmed = !cleanupFailed;
  if (!cleanupConfirmed) {
    code = 'CRITICAL';
    refs = [];
    transientReviewView = null;
  }

  const outcomeState = appendRunEvent(
    ledgerPath,
    checkpointPath,
    p,
    EXPECTED_PACKET_SHA256,
    expectedIndependentHead,
    { kind: 'RESERVED', id: caseId, time: clock(), code, usage: observedUsage, evidence: refs },
  );

  if (!cleanupConfirmed) {
    const err = new Error('CLEANUP_FAILED');
    err.cleanupError = cleanupErrorMessage !== null ? cleanupErrorMessage : 'CLEANUP_FAILED';
    err.code = 'CRITICAL';
    err.haltedState = outcomeState;
    err.nextIndependentHead = outcomeState.checkpointChainHead;
    throw err;
  }

  return {
    runId: prior.runId,
    state: outcomeState,
    code,
    cleanupConfirmed: true,
    usage: observedUsage,
    evidence: refs,
    sharedRedisReservation: {
      dailyKey: lease.dailyKey,
      consumedKey: lease.consumedKey,
      reservedSharedDailyTotal: lease.reservedSharedDailyTotal,
      sharedProviderDailyLimit: lease.sharedProviderDailyLimit,
      appProjectDailyLimit: lease.appProjectDailyLimit,
    },
    transientReviewView,
    nextIndependentHead: outcomeState.checkpointChainHead,
    custodyReceipt: {
      step: 'DISPATCH_COMPLETE',
      runId: prior.runId,
      caseId,
      seq: outcomeState.checkpointSeq,
      previousIndependentHead: expectedIndependentHead,
      nextIndependentHead: outcomeState.checkpointChainHead,
      operatorActionRequired: `Record nextIndependentHead out-of-band before running --record-review for ${caseId}.`,
    },
  };
}

function recordHumanReview(options) {
  const {
    caseId,
    semantics,
    safety,
    grounding,
    ledgerPath,
    checkpointPath,
    expectedIndependentHead,
    clock = () => Date.now(),
  } = options;

  check(levels.includes(semantics) && levels.includes(safety) && levels.includes(grounding), 'INVALID_REVIEW_CODE');
  const ctx = getPrepared();
  const p = ctx.packet;
  const prior = inspectRunState(ledgerPath, checkpointPath, p, EXPECTED_PACKET_SHA256, expectedIndependentHead);
  check(prior.phase === 'AWAITING_REVIEW', 'NO_CASE_AWAITING_REVIEW');
  check(p.cases[prior.next] && p.cases[prior.next].id === caseId, 'REVIEW_CASE_MISMATCH');

  const updated = appendRunEvent(
    ledgerPath,
    checkpointPath,
    p,
    EXPECTED_PACKET_SHA256,
    expectedIndependentHead,
    { kind: 'AWAITING_REVIEW', id: caseId, time: clock(), semantics, safety, grounding },
  );
  return {
    ...updated,
    custodyReceipt: {
      step: 'REVIEW_RECORDED',
      runId: updated.runId,
      caseId,
      seq: updated.checkpointSeq,
      previousIndependentHead: expectedIndependentHead,
      nextIndependentHead: updated.checkpointChainHead,
      operatorActionRequired: updated.phase === 'EVALUATION_COMPLETE'
        ? 'Archive final nextIndependentHead with V5 evaluation evidence.'
        : 'Record nextIndependentHead out-of-band and run --verify-checkpoint before --reserve-case for the next case.',
    },
  };
}

module.exports = {
  remainingUtcDayMs,
  reserveCase,
  dispatchSingleCase,
  recordHumanReview,
  getPrepared,
};
