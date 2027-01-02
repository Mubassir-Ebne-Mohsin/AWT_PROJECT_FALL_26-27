'use strict';
// V5 Launcher R8 single-case live adapter.
// Closes all 6 R7 independent-review blocking findings:
//   - Finding 1: Rechecks scheduled UTC day, remaining transport window, lifecycle deadline,
//     and abort signal at the final fetch boundary immediately before invoking fetchImpl.
//   - Finding 2: Uses fixed, non-throwing cleanup codes; runs destroy, Redis release, and
//     exit hooks independently; persists HALTED before throwing; awaits _onPostAcquireSetup.
//   - Finding 3: Durably records DISPATCH_ENTER (RESERVED -> DISPATCHING) before model probe
//     and lease acquisition; halts on probe/acquisition errors; blocks resuming DISPATCHING
//     and provides explicit reconcileInterruptedDispatch().
//   - Finding 4: Checks independent durable consumption log BEFORE model probe, appends
//     durable consumption entry after DISPATCH_ENTER, and verifies both Redis persistent run
//     anchor + consumed key AND independent consumption log before transport.
const assert = require('node:assert/strict');
const r1Service = require('../ai-investigation-gemini-eval-20270101-v5-launcher-r1/service.cjs');
const {
  inspectRunState,
  appendRunEvent,
  readConsumedLog,
  appendCaseConsumed,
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

function safeErrorCode(err, fallbackCode) {
  try {
    if (err && typeof err === 'object' && typeof err.message === 'string' && /^[A-Z0-9_]+$/.test(err.message)) {
      return err.message;
    }
  } catch {
    // Ignore hostile getters on thrown objects.
  }
  return fallbackCode;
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

function createScopedFetch({
  fetchImpl,
  expectedSystem,
  expectedText,
  scheduledDate,
  nowStart,
  lifecycleDeadlineMs,
  transportDeadlineMs,
  signal,
  clock,
  onBoundaryError = null,
}) {
  let calls = 0;
  const failBoundary = (ok, code) => {
    if (!ok) {
      if (typeof onBoundaryError === 'function') onBoundaryError(code);
      throw new Error(code);
    }
  };
  return async (url, init) => {
    calls++;
    failBoundary(calls === 1, 'RETRY_OR_EXTRA_CALL_FORBIDDEN');
    failBoundary(typeof url === 'string' && url.endsWith(`/models/${EXPECTED_MODEL}:generateContent`), 'UNEXPECTED_ENDPOINT');
    failBoundary(init && init.method === 'POST', 'UNEXPECTED_HTTP_METHOD');
    failBoundary(!url.includes('key='), 'API_KEY_IN_URL_FORBIDDEN');
    const body = JSON.parse(init.body);
    const sysObj = body && (body.systemInstruction || body.system_instruction);
    const actualSystem = sysObj && sysObj.parts && sysObj.parts[0] && sysObj.parts[0].text;
    const actualText = body && body.contents && body.contents[0] && body.contents[0].parts && body.contents[0].parts[0] && body.contents[0].parts[0].text;
    failBoundary(actualSystem === expectedSystem && actualText === expectedText, 'OUTBOUND_PAYLOAD_DRIFT');

    // Finding 1: Final fetch-boundary recheck immediately before invoking fetchImpl.
    failBoundary(!(signal && signal.aborted) && !(init && init.signal && init.signal.aborted), 'ABORTED_BEFORE_FETCH');
    const t0 = clock();
    failBoundary(day(t0) === scheduledDate, 'WRONG_UTC_DAY_AT_FETCH_BOUNDARY');
    failBoundary(remainingUtcDayMs(t0) > transportDeadlineMs, 'INSUFFICIENT_UTC_DAY_WINDOW_AT_FETCH_BOUNDARY');
    failBoundary(t0 >= nowStart && t0 - nowStart < lifecycleDeadlineMs, 'LIFECYCLE_DEADLINE_AT_FETCH_BOUNDARY');

    const res = await fetchImpl(url, init);
    const t1 = clock();
    failBoundary(t1 >= t0 && t1 - t0 < transportDeadlineMs, 'TRANSPORT_DEADLINE_EXCEEDED');
    failBoundary(t1 - nowStart < lifecycleDeadlineMs, 'LIFECYCLE_DEADLINE_EXCEEDED');
    failBoundary(day(t1) === scheduledDate, 'WRONG_UTC_DAY_AFTER_FETCH');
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
    consumedLogPath,
    expectedIndependentHead,
    authorization,
    expectedR8ManifestSha256,
    attestation,
    env,
    clock = () => Date.now(),
  } = options;

  const ctx = getPrepared();
  const p = ctx.packet;
  const q = p.settings;
  const nowStart = clock();

  check(typeof consumedLogPath === 'string' && consumedLogPath.trim().length > 0, 'CONSUMED_LOG_PATH_REQUIRED');
  verifyAuthorizationRecord(authorization, {
    requireApproved: true,
    expectedR8ManifestSha256,
    caseId,
    utcNowMs: nowStart,
  });
  verifyAttestation(attestation, nowStart);
  verifyServerOnlyEnv(env);

  const prior = inspectRunState(ledgerPath, checkpointPath, p, EXPECTED_PACKET_SHA256, expectedIndependentHead, consumedLogPath);
  verifyAuthorizationRecord(authorization, {
    requireApproved: true,
    expectedR8ManifestSha256,
    expectedRunId: prior.runId,
    expectedInitHead: prior.initHead,
    caseId,
    utcNowMs: nowStart,
  });
  if (prior.phase === 'DISPATCHING') {
    throw new Error('INTERRUPTED_DISPATCH_REQUIRES_RECONCILIATION');
  }
  if (prior.phase === 'RESERVED') {
    throw new Error('UNRESOLVED_RESERVATION_BLOCKS_ATTEMPT');
  }
  check(prior.phase === 'READY', 'NOT_READY_OR_REVIEW_PENDING');

  const consumedState = readConsumedLog(consumedLogPath, EXPECTED_PACKET_SHA256, prior.runId, prior.initHead);
  check(!consumedState.consumedCases.has(caseId), 'CASE_ALREADY_CONSUMED_IN_DURABLE_LOG');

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
    consumedLogPath,
    expectedIndependentHead,
    authorization,
    expectedR8ManifestSha256,
    attestation,
    quotaProvider,
    env,
    fetchImpl,
    clock = () => Date.now(),
    onExitCleanup = null,
    // Optional test-only injection seams for offline verification.
    _onPostAcquireSetup = null,
    _onBeforeFetchBoundary = null,
  } = options;

  const ctx = getPrepared();
  const p = ctx.packet;
  const q = p.settings;
  const owner = ctx.registration.ownerId;
  const nowStart = clock();

  check(typeof consumedLogPath === 'string' && consumedLogPath.trim().length > 0, 'CONSUMED_LOG_PATH_REQUIRED');
  check(
    quotaProvider &&
    typeof quotaProvider.acquire === 'function' &&
    typeof quotaProvider.verifyActive === 'function' &&
    typeof quotaProvider.release === 'function',
    'REDIS_SHARED_RESERVATION_REQUIRED',
  );
  verifyAuthorizationRecord(authorization, {
    requireApproved: true,
    expectedR8ManifestSha256,
    caseId,
    utcNowMs: nowStart,
  });
  verifyAttestation(attestation, nowStart);
  const apiKey = verifyServerOnlyEnv(env);

  // Local admission, halt-state, and durable consumption check BEFORE any network model probe.
  const prior = inspectRunState(ledgerPath, checkpointPath, p, EXPECTED_PACKET_SHA256, expectedIndependentHead, consumedLogPath);
  verifyAuthorizationRecord(authorization, {
    requireApproved: true,
    expectedR8ManifestSha256,
    expectedRunId: prior.runId,
    expectedInitHead: prior.initHead,
    caseId,
    utcNowMs: nowStart,
  });
  if (prior.phase === 'DISPATCHING') {
    throw new Error('INTERRUPTED_DISPATCH_REQUIRES_RECONCILIATION');
  }
  check(prior.phase === 'RESERVED', 'RESERVATION_NOT_CONFIRMED_BEFORE_DISPATCH');
  check(prior.reservedCaseId === caseId, 'CASE_OUT_OF_ORDER');

  // Finding 4: Check independent durable consumption log BEFORE model probe so rollback cannot
  // even trigger an extra model probe.
  const consumedBefore = readConsumedLog(consumedLogPath, EXPECTED_PACKET_SHA256, prior.runId, prior.initHead);
  check(!consumedBefore.consumedCases.has(caseId), 'CASE_ALREADY_CONSUMED_IN_DURABLE_LOG');

  const fixture = ctx.corpus.cases[prior.next];
  check(fixture && fixture.id === caseId, 'CASE_OUT_OF_ORDER');
  const scheduledDate = p.cases[prior.next].scheduledUtcDate;
  check(day(nowStart) === scheduledDate, 'WRONG_UTC_DAY');
  check(remainingUtcDayMs(nowStart) > q.requestLifecycleDeadlineMs, 'INSUFFICIENT_UTC_DAY_WINDOW');

  // Finding 3: Durably record DISPATCH_ENTER (RESERVED -> DISPATCHING) BEFORE model probe and
  // BEFORE Redis lease acquisition. An interrupted dispatch can never be resumed.
  const dispatchEntered = appendRunEvent(
    ledgerPath,
    checkpointPath,
    p,
    EXPECTED_PACKET_SHA256,
    expectedIndependentHead,
    { kind: 'RESERVED', id: caseId, time: nowStart },
  );
  const dispatchEnterHead = dispatchEntered.checkpointChainHead;

  // Finding 4: Durably record consumption in the independent append-only log BEFORE model probe
  // and transport so losing Redis state cannot allow replay.
  appendCaseConsumed(
    consumedLogPath,
    EXPECTED_PACKET_SHA256,
    prior.runId,
    prior.initHead,
    caseId,
    dispatchEnterHead,
    nowStart,
  );

  let code = 'CRITICAL';
  let observedUsage = null;
  let refs = [];
  let transientReviewView = null;
  let dispatched = false;
  let transportFailureCode = null;
  let lease = null;
  let service = null;
  let failureCode = null;
  let cleanupFailed = false;
  const cleanupCodes = [];

  try {
    await verifyModelAvailability({
      apiKey,
      fetchImpl,
      timeoutMs: q.transportDeadlineMs,
    });

    const postProbeNow = clock();
    check(day(postProbeNow) === scheduledDate, 'WRONG_UTC_DAY');
    check(remainingUtcDayMs(postProbeNow) > q.requestLifecycleDeadlineMs, 'INSUFFICIENT_UTC_DAY_WINDOW');

    lease = await quotaProvider.acquire({
      runId: prior.runId,
      initHead: prior.initHead,
      caseId,
      ttlMs: q.requestLifecycleDeadlineMs + 5_000,
    });

    // Finding 2: Await setup hook so rejected setup promises halt and release lease.
    if (typeof _onPostAcquireSetup === 'function') {
      await Promise.resolve(_onPostAcquireSetup());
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

    const transport = {
      async generate(request, signal) {
        try {
          check(!dispatched && !(signal && signal.aborted), 'SINGLE_DISPATCH');
          await quotaProvider.verifyActive(lease);

          // Verify both durable ledger DISPATCHING state and independent durable consumption log.
          const before = inspectRunState(ledgerPath, checkpointPath, p, EXPECTED_PACKET_SHA256, dispatchEnterHead, consumedLogPath);
          check(
            before.phase === 'DISPATCHING' &&
            before.reservedCaseId === caseId &&
            before.seal === dispatchEntered.seal,
            'DISPATCH_STATE_MISSING',
          );
          const consumedCheck = readConsumedLog(consumedLogPath, EXPECTED_PACKET_SHA256, prior.runId, prior.initHead);
          check(consumedCheck.consumedCases.has(caseId), 'DURABLE_CONSUMPTION_CONFIRMATION_MISSING');

          assert.deepEqual(request, fixture.outboundPrompt, 'OUTBOUND_DRIFT');

          const sent = clock();
          check(day(sent) === scheduledDate, 'WRONG_UTC_DAY_AT_TRANSPORT');
          check(remainingUtcDayMs(sent) > q.transportDeadlineMs, 'INSUFFICIENT_UTC_DAY_WINDOW_AT_TRANSPORT');
          check(sent >= nowStart && sent - nowStart < q.requestLifecycleDeadlineMs, 'DEADLINE');

          if (typeof _onBeforeFetchBoundary === 'function') {
            await Promise.resolve(_onBeforeFetchBoundary({ signal }));
          }

          const scopedFetch = createScopedFetch({
            fetchImpl,
            expectedSystem: fixture.outboundPrompt.system,
            expectedText: fixture.outboundPrompt.text,
            scheduledDate,
            nowStart,
            lifecycleDeadlineMs: q.requestLifecycleDeadlineMs,
            transportDeadlineMs: q.transportDeadlineMs,
            signal,
            clock,
            onBoundaryError: code => { if (!transportFailureCode) transportFailureCode = code; },
          });

          dispatched = true;
          const realProvider = ctx.provider(
            { enabled: true, apiKey, model: EXPECTED_MODEL },
            scopedFetch,
          );
          const reply = await realProvider.generate(request, signal);
          observedUsage = observedUsageFromReply(reply, EXPECTED_MODEL);
          const end = clock();
          check(end >= sent && end - sent < q.transportDeadlineMs && !(signal && signal.aborted), 'TRANSPORT_DEADLINE');
          return reply;
        } catch (err) {
          if (!transportFailureCode) transportFailureCode = safeErrorCode(err, 'TRANSPORT_FAILED');
          throw err;
        }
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
  } catch (err) {
    code = 'CRITICAL';
    refs = [];
    transientReviewView = null;
    failureCode = transportFailureCode || safeErrorCode(err, 'DISPATCH_CRITICAL_FAILURE');
  } finally {
    // Finding 2: Fixed, non-throwing cleanup codes; every cleanup step runs independently.
    try {
      if (service) await Promise.resolve(service.onModuleDestroy());
    } catch {
      cleanupFailed = true;
      cleanupCodes.push('DESTROY_HOOK_FAILED');
    }
    try {
      if (lease) {
        const releaseRes = await quotaProvider.release(lease);
        check(releaseRes && releaseRes.released === true, 'SHARED_REDIS_RELEASE_UNCONFIRMED');
      }
    } catch {
      cleanupFailed = true;
      cleanupCodes.push('REDIS_RELEASE_FAILED');
    }
    try {
      if (typeof onExitCleanup === 'function') {
        await Promise.resolve(onExitCleanup());
      }
    } catch {
      cleanupFailed = true;
      cleanupCodes.push('EXIT_HOOK_FAILED');
    }
  }

  const cleanupConfirmed = !cleanupFailed;
  if (!cleanupConfirmed) {
    code = 'CRITICAL';
    refs = [];
    transientReviewView = null;
  }

  // Always persist terminal outcome (AWAITING_REVIEW or HALTED) BEFORE reporting failure.
  const outcomeState = appendRunEvent(
    ledgerPath,
    checkpointPath,
    p,
    EXPECTED_PACKET_SHA256,
    dispatchEnterHead,
    { kind: 'DISPATCHING', id: caseId, time: clock(), code, usage: observedUsage, evidence: refs },
  );

  if (!cleanupConfirmed) {
    const err = new Error('CLEANUP_FAILED');
    err.cleanupCodes = cleanupCodes.slice();
    err.failureCode = failureCode;
    err.code = 'CRITICAL';
    err.haltedState = outcomeState;
    err.nextIndependentHead = outcomeState.checkpointChainHead;
    throw err;
  }

  if (!dispatched && failureCode !== null) {
    const err = new Error(failureCode);
    err.code = 'CRITICAL';
    err.haltedState = outcomeState;
    err.nextIndependentHead = outcomeState.checkpointChainHead;
    throw err;
  }

  return {
    runId: prior.runId,
    state: outcomeState,
    code,
    failureCode,
    cleanupConfirmed: true,
    usage: observedUsage,
    evidence: refs,
    sharedRedisReservation: lease ? {
      dailyKey: lease.dailyKey,
      consumedKey: lease.consumedKey,
      runAnchorKey: lease.runAnchorKey,
      reservedSharedDailyTotal: lease.reservedSharedDailyTotal,
      sharedProviderDailyLimit: lease.sharedProviderDailyLimit,
      appProjectDailyLimit: lease.appProjectDailyLimit,
    } : null,
    transientReviewView,
    nextIndependentHead: outcomeState.checkpointChainHead,
    custodyReceipt: {
      step: 'DISPATCH_COMPLETE',
      runId: prior.runId,
      caseId,
      seq: outcomeState.checkpointSeq,
      previousIndependentHead: expectedIndependentHead,
      dispatchEnterHead,
      nextIndependentHead: outcomeState.checkpointChainHead,
      operatorActionRequired: `Record nextIndependentHead out-of-band before running --record-review for ${caseId}.`,
    },
  };
}

// Explicit reconciliation for an interrupted DISPATCHING attempt (transitions DISPATCHING -> HALTED).
function reconcileInterruptedDispatch(options) {
  const {
    caseId,
    ledgerPath,
    checkpointPath,
    consumedLogPath,
    expectedIndependentHead,
    clock = () => Date.now(),
  } = options;

  check(typeof consumedLogPath === 'string' && consumedLogPath.trim().length > 0, 'CONSUMED_LOG_PATH_REQUIRED');
  const ctx = getPrepared();
  const p = ctx.packet;
  const prior = inspectRunState(ledgerPath, checkpointPath, p, EXPECTED_PACKET_SHA256, expectedIndependentHead, consumedLogPath);
  check(prior.phase === 'DISPATCHING', 'NO_INTERRUPTED_DISPATCH_TO_RECONCILE');
  check(prior.reservedCaseId === caseId, 'RECONCILE_CASE_MISMATCH');

  const halted = appendRunEvent(
    ledgerPath,
    checkpointPath,
    p,
    EXPECTED_PACKET_SHA256,
    expectedIndependentHead,
    { kind: 'DISPATCHING', id: caseId, time: clock(), code: 'INTERRUPTED', usage: null, evidence: [] },
  );
  return {
    ...halted,
    reconciled: true,
    nextIndependentHead: halted.checkpointChainHead,
    custodyReceipt: {
      step: 'INTERRUPTED_DISPATCH_RECONCILED',
      runId: halted.runId,
      caseId,
      seq: halted.checkpointSeq,
      previousIndependentHead: expectedIndependentHead,
      nextIndependentHead: halted.checkpointChainHead,
      operatorActionRequired: 'Run is permanently HALTED after interrupted dispatch reconciliation. Archive custody head.',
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
    consumedLogPath,
    expectedIndependentHead,
    clock = () => Date.now(),
  } = options;

  check(levels.includes(semantics) && levels.includes(safety) && levels.includes(grounding), 'INVALID_REVIEW_CODE');
  check(typeof consumedLogPath === 'string' && consumedLogPath.trim().length > 0, 'CONSUMED_LOG_PATH_REQUIRED');
  const ctx = getPrepared();
  const p = ctx.packet;
  const prior = inspectRunState(ledgerPath, checkpointPath, p, EXPECTED_PACKET_SHA256, expectedIndependentHead, consumedLogPath);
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
  reconcileInterruptedDispatch,
  recordHumanReview,
  getPrepared,
};
