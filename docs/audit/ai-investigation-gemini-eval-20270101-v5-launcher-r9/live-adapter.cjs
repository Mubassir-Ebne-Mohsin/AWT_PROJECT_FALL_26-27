'use strict';
// V5 Launcher R9 single-case live adapter.
// Closes all 5 R8 independent-review blocking findings:
//   - Finding 1: One-time `bindRedisRun` requiring `INIT_UNBOUND` (seq 0) + one-way pre-probe
//     shared dispatch receipt (`quotaProvider.markDispatched`) BEFORE `verifyModelAvailability()`.
//   - Finding 2: Composite independent custody head binding BOTH checkpointChainHead AND
//     consumedLogHead, with full ledger-checkpoint-consumed-log history cross-checking.
//   - Finding 3: Exclusive OS-level `wx` dispatch lock blocking active reconciliation, plus
//     post-hook final fetch-boundary revalidation of Redis lease TTL (`> transportDeadlineMs`),
//     lock ownership, custody state, consumed log, abort signal, and UTC window right before fetchImpl.
//   - Finding 4: Monotonic halt-timestamp clamping (`safeHaltTime`) so a clock regression during
//     cleanup/exit never leaves DISPATCHING, plus durable recovery journal & halt-only
//     `recoverHaltedRun()` for verified post-commit checkpoint write failures.
const assert = require('node:assert/strict');
const r1Service = require('../ai-investigation-gemini-eval-20270101-v5-launcher-r1/service.cjs');
const {
  computeCustodyHead,
  acquireDispatchLock,
  verifyDispatchLock,
  isDispatchLockActive,
  releaseDispatchLock,
  inspectRunState,
  appendRunEvent,
  recoverPartialWriteToHalted,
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

// Monotonic clock helper for terminal HALTED writes: never allows a clock regression or
// throwing clock to abort persisting HALTED and leave a dispatch stuck in DISPATCHING.
function safeHaltTime(clock, minTimeMs) {
  let raw;
  try {
    raw = clock();
  } catch {
    return { timeMs: minTimeMs, clockFault: true };
  }
  if (!Number.isSafeInteger(raw) || raw < minTimeMs) {
    return { timeMs: minTimeMs, clockFault: true };
  }
  return { timeMs: raw, clockFault: false };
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
  verifyLeaseAsync,
  revalidateSyncBeforeFetch,
  onBoundaryError = null,
  onBeforeNetworkSend = null,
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

    // Finding 3: LAST async step before fetchImpl revalidates Redis lease ownership,
    // exclusivity, run anchor, pre-probe dispatch receipt, and remaining TTL > transportDeadlineMs.
    try {
      await verifyLeaseAsync();
    } catch (err) {
      const code = safeErrorCode(err, 'SHARED_REDIS_LEASE_LOST');
      if (typeof onBoundaryError === 'function') onBoundaryError(code);
      throw new Error(code);
    }

    // Synchronous post-async revalidation (zero awaits between here and fetchImpl):
    // verifies exclusive local dispatch lock, durable DISPATCHING custody & consumed log,
    // abort signal, UTC day, remaining UTC-day window, and lifecycle deadline.
    try {
      revalidateSyncBeforeFetch();
    } catch (err) {
      const code = safeErrorCode(err, 'RUN_HALTED_OR_MODIFIED_AT_FETCH_BOUNDARY');
      if (typeof onBoundaryError === 'function') onBoundaryError(code);
      throw new Error(code);
    }

    failBoundary(!(signal && signal.aborted) && !(init && init.signal && init.signal.aborted), 'ABORTED_BEFORE_FETCH');
    const t0 = clock();
    failBoundary(day(t0) === scheduledDate, 'WRONG_UTC_DAY_AT_FETCH_BOUNDARY');
    failBoundary(remainingUtcDayMs(t0) > transportDeadlineMs, 'INSUFFICIENT_UTC_DAY_WINDOW_AT_FETCH_BOUNDARY');
    failBoundary(t0 >= nowStart && t0 - nowStart < lifecycleDeadlineMs, 'LIFECYCLE_DEADLINE_AT_FETCH_BOUNDARY');

    if (typeof onBeforeNetworkSend === 'function') onBeforeNetworkSend();
    const res = await fetchImpl(url, init);
    const t1 = clock();
    failBoundary(t1 >= t0 && t1 - t0 < transportDeadlineMs, 'TRANSPORT_DEADLINE_EXCEEDED');
    failBoundary(t1 - nowStart < lifecycleDeadlineMs, 'LIFECYCLE_DEADLINE_EXCEEDED');
    failBoundary(day(t1) === scheduledDate, 'WRONG_UTC_DAY_AFTER_FETCH');
    return res;
  };
}

// One-time Redis run-anchor binding (INIT_UNBOUND -> READY).
// Refuses to run on any run that already has history (checkpointSeq !== 0 or phase !== INIT_UNBOUND)
// or if Redis already has an anchor for this runId.
async function bindRedisRun(options) {
  const {
    ledgerPath,
    checkpointPath,
    consumedLogPath,
    expectedIndependentHead,
    authorization,
    expectedR9ManifestSha256,
    quotaProvider,
    clock = () => Date.now(),
  } = options;

  check(quotaProvider && typeof quotaProvider.bindRunAnchor === 'function', 'REDIS_SHARED_RESERVATION_REQUIRED');
  const ctx = getPrepared();
  const p = ctx.packet;
  const state = inspectRunState(ledgerPath, checkpointPath, p, EXPECTED_PACKET_SHA256, expectedIndependentHead, consumedLogPath);
  check(
    state.phase === 'INIT_UNBOUND' && state.checkpointSeq === 0 && state.events === 0,
    'REDIS_BIND_REQUIRES_INITIAL_RUN_STATE',
  );
  verifyAuthorizationRecord(authorization, {
    requireApproved: true,
    expectedR9ManifestSha256,
    expectedRunId: state.runId,
    expectedInitHead: state.initHead,
  });

  const bound = await quotaProvider.bindRunAnchor({ runId: state.runId, initHead: state.initHead });
  const now = clock();
  const readyState = appendRunEvent(
    ledgerPath,
    checkpointPath,
    consumedLogPath,
    p,
    EXPECTED_PACKET_SHA256,
    expectedIndependentHead,
    { kind: 'INIT_UNBOUND', id: state.runId, time: now },
  );

  return {
    ...bound,
    phase: readyState.phase,
    checkpointSeq: readyState.checkpointSeq,
    checkpointChainHead: readyState.checkpointChainHead,
    consumedLogHead: readyState.consumedLogHead,
    nextIndependentHead: readyState.custodyHead,
    dispatches: 0,
    custodyReceipt: {
      step: 'REDIS_RUN_BOUND',
      runId: state.runId,
      caseId: null,
      seq: readyState.checkpointSeq,
      previousIndependentHead: expectedIndependentHead,
      checkpointChainHead: readyState.checkpointChainHead,
      consumedLogHead: readyState.consumedLogHead,
      nextIndependentHead: readyState.custodyHead,
      operatorActionRequired: 'Record nextIndependentHead out-of-band and run --verify-checkpoint before --reserve-case G1.',
    },
  };
}

// Phase 1 of two-phase custody: durably reserves a single case (READY -> RESERVED) and returns
// the composite custody head for independent out-of-band confirmation before any network call.
function reserveCase(options) {
  const {
    caseId,
    ledgerPath,
    checkpointPath,
    consumedLogPath,
    expectedIndependentHead,
    authorization,
    expectedR9ManifestSha256,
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
    expectedR9ManifestSha256,
    caseId,
    utcNowMs: nowStart,
  });
  verifyAttestation(attestation, nowStart);
  verifyServerOnlyEnv(env);

  const prior = inspectRunState(ledgerPath, checkpointPath, p, EXPECTED_PACKET_SHA256, expectedIndependentHead, consumedLogPath);
  verifyAuthorizationRecord(authorization, {
    requireApproved: true,
    expectedR9ManifestSha256,
    expectedRunId: prior.runId,
    expectedInitHead: prior.initHead,
    caseId,
    utcNowMs: nowStart,
  });
  if (prior.phase === 'INIT_UNBOUND') {
    throw new Error('REDIS_RUN_ANCHOR_NOT_BOUND_YET');
  }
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
    consumedLogPath,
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
    consumedLogHead: reserved.consumedLogHead,
    nextIndependentHead: reserved.custodyHead,
    dispatches: 0,
    custodyReceipt: {
      step: 'CASE_RESERVED',
      runId: reserved.runId,
      caseId,
      seq: reserved.checkpointSeq,
      previousIndependentHead: expectedIndependentHead,
      checkpointChainHead: reserved.checkpointChainHead,
      consumedLogHead: reserved.consumedLogHead,
      nextIndependentHead: reserved.custodyHead,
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
    expectedR9ManifestSha256,
    attestation,
    quotaProvider,
    env,
    fetchImpl,
    clock = () => Date.now(),
    onExitCleanup = null,
    // Optional test-only injection seams for offline verification.
    _onPostAcquireSetup = null,
    _onBeforeFetchBoundary = null,
    _writeOutcomeCheckpointLine = null,
  } = options;

  const ctx = getPrepared();
  const p = ctx.packet;
  const q = p.settings;
  const owner = ctx.registration.ownerId;
  const nowStart = clock();

  check(typeof consumedLogPath === 'string' && consumedLogPath.trim().length > 0, 'CONSUMED_LOG_PATH_REQUIRED');
  check(
    quotaProvider &&
    typeof quotaProvider.markDispatched === 'function' &&
    typeof quotaProvider.acquire === 'function' &&
    typeof quotaProvider.verifyActive === 'function' &&
    typeof quotaProvider.release === 'function',
    'REDIS_SHARED_RESERVATION_REQUIRED',
  );
  verifyAuthorizationRecord(authorization, {
    requireApproved: true,
    expectedR9ManifestSha256,
    caseId,
    utcNowMs: nowStart,
  });
  verifyAttestation(attestation, nowStart);
  const apiKey = verifyServerOnlyEnv(env);

  // Local admission, halt-state, and durable consumption check BEFORE acquiring exclusive lock or probing.
  const prior = inspectRunState(ledgerPath, checkpointPath, p, EXPECTED_PACKET_SHA256, expectedIndependentHead, consumedLogPath);
  verifyAuthorizationRecord(authorization, {
    requireApproved: true,
    expectedR9ManifestSha256,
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

  const consumedBefore = readConsumedLog(consumedLogPath, EXPECTED_PACKET_SHA256, prior.runId, prior.initHead);
  check(!consumedBefore.consumedCases.has(caseId), 'CASE_ALREADY_CONSUMED_IN_DURABLE_LOG');

  const fixture = ctx.corpus.cases[prior.next];
  check(fixture && fixture.id === caseId, 'CASE_OUT_OF_ORDER');
  const scheduledDate = p.cases[prior.next].scheduledUtcDate;
  check(day(nowStart) === scheduledDate, 'WRONG_UTC_DAY');
  check(remainingUtcDayMs(nowStart) > q.requestLifecycleDeadlineMs, 'INSUFFICIENT_UTC_DAY_WINDOW');

  // Finding 3: Acquire exclusive local OS-level `wx` dispatch ownership lock BEFORE entering DISPATCHING.
  // Blocks concurrent reconciliation or duplicate dispatch while this invocation is active.
  const dispatchLock = acquireDispatchLock(ledgerPath, {
    runId: prior.runId,
    caseId,
    timeMs: nowStart,
  });

  try {
    // Durably record DISPATCH_ENTER (RESERVED -> DISPATCHING) BEFORE model probe and Redis.
    const dispatchEntered = appendRunEvent(
      ledgerPath,
      checkpointPath,
      consumedLogPath,
      p,
      EXPECTED_PACKET_SHA256,
      expectedIndependentHead,
      { kind: 'RESERVED', id: caseId, time: nowStart },
    );
    const dispatchEnterHead = dispatchEntered.checkpointChainHead;

    // Durably record one-way consumption in the independent append-only log BEFORE model probe.
    const consumedEntry = appendCaseConsumed(
      consumedLogPath,
      EXPECTED_PACKET_SHA256,
      prior.runId,
      prior.initHead,
      caseId,
      dispatchEnterHead,
      nowStart,
    );
    const dispatchEnterConsumedHead = consumedEntry.chainSha256;
    const dispatchEnterCustodyHead = computeCustodyHead(dispatchEnterHead, dispatchEnterConsumedHead);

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
      // Finding 1: One-way pre-probe shared dispatch receipt in Redis BEFORE model availability probe.
      // Even if the probe fails (e.g. HTTP 503) and all 3 local files are restored, Redis permanently
      // blocks replaying this case with CASE_ALREADY_CONSUMED_IN_SHARED_STORE.
      await quotaProvider.markDispatched({
        runId: prior.runId,
        initHead: prior.initHead,
        caseId,
        dispatchHead: dispatchEnterHead,
      });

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
        dispatchHead: dispatchEnterHead,
        ttlMs: q.requestLifecycleDeadlineMs + q.transportDeadlineMs + 5_000,
      });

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
            assert.deepEqual(request, fixture.outboundPrompt, 'OUTBOUND_DRIFT');

            const sent = clock();
            check(day(sent) === scheduledDate, 'WRONG_UTC_DAY_AT_TRANSPORT');
            check(remainingUtcDayMs(sent) > q.transportDeadlineMs, 'INSUFFICIENT_UTC_DAY_WINDOW_AT_TRANSPORT');
            check(sent >= nowStart && sent - nowStart < q.requestLifecycleDeadlineMs, 'DEADLINE');

            if (typeof _onBeforeFetchBoundary === 'function') {
              await Promise.resolve(_onBeforeFetchBoundary({
                signal,
                dispatchEnterHead,
                dispatchEnterConsumedHead,
                dispatchEnterCustodyHead,
                lease,
              }));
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
              verifyLeaseAsync: () => quotaProvider.verifyActive(lease, { minRemainingMs: q.transportDeadlineMs }),
              revalidateSyncBeforeFetch: () => {
                verifyDispatchLock(dispatchLock);
                const before = inspectRunState(
                  ledgerPath,
                  checkpointPath,
                  p,
                  EXPECTED_PACKET_SHA256,
                  dispatchEnterCustodyHead,
                  consumedLogPath,
                );
                check(
                  before.phase === 'DISPATCHING' &&
                  before.reservedCaseId === caseId &&
                  before.seal === dispatchEntered.seal,
                  'RUN_HALTED_OR_MODIFIED_AT_FETCH_BOUNDARY',
                );
              },
              onBoundaryError: errCode => { if (!transportFailureCode) transportFailureCode = errCode; },
              onBeforeNetworkSend: () => { dispatched = true; },
            });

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

    // Finding 4: Monotonic halt-timestamp handling. If clock regressed or threw during
    // failure/cleanup recording, clamp to dispatchEntered.last and force HALTED so we NEVER
    // crash with CLOCK_REGRESSION leaving DISPATCHING behind.
    let outcomeTime;
    let clockFault = false;
    if (code === 'VALID') {
      const checked = safeHaltTime(clock, dispatchEntered.last);
      if (checked.clockFault || day(checked.timeMs) !== scheduledDate) {
        code = 'CRITICAL';
        refs = [];
        transientReviewView = null;
        clockFault = true;
        failureCode = failureCode || 'CLOCK_REGRESSION_DURING_OUTCOME';
        outcomeTime = checked.timeMs;
      } else {
        outcomeTime = checked.timeMs;
      }
    } else {
      const checked = safeHaltTime(clock, dispatchEntered.last);
      outcomeTime = checked.timeMs;
      clockFault = checked.clockFault;
    }

    const outcomeState = appendRunEvent(
      ledgerPath,
      checkpointPath,
      consumedLogPath,
      p,
      EXPECTED_PACKET_SHA256,
      dispatchEnterCustodyHead,
      { kind: 'DISPATCHING', id: caseId, time: outcomeTime, code, usage: observedUsage, evidence: refs },
      _writeOutcomeCheckpointLine ? { _writeCheckpointLine: _writeOutcomeCheckpointLine } : {},
    );

    if (!cleanupConfirmed) {
      const err = new Error('CLEANUP_FAILED');
      err.cleanupCodes = cleanupCodes.slice();
      err.failureCode = failureCode;
      err.clockFault = clockFault;
      err.code = 'CRITICAL';
      err.haltedState = outcomeState;
      err.nextIndependentHead = outcomeState.custodyHead;
      throw err;
    }

    if (!dispatched && failureCode !== null) {
      const err = new Error(failureCode);
      err.clockFault = clockFault;
      err.code = 'CRITICAL';
      err.haltedState = outcomeState;
      err.nextIndependentHead = outcomeState.custodyHead;
      throw err;
    }

    return {
      runId: prior.runId,
      state: outcomeState,
      code,
      failureCode,
      clockFault,
      cleanupConfirmed: true,
      usage: observedUsage,
      evidence: refs,
      sharedRedisReservation: lease ? {
        dailyKey: lease.dailyKey,
        consumedKey: lease.consumedKey,
        acquiredKey: lease.acquiredKey,
        runAnchorKey: lease.runAnchorKey,
        reservedSharedDailyTotal: lease.reservedSharedDailyTotal,
        sharedProviderDailyLimit: lease.sharedProviderDailyLimit,
        appProjectDailyLimit: lease.appProjectDailyLimit,
      } : null,
      transientReviewView,
      nextIndependentHead: outcomeState.custodyHead,
      custodyReceipt: {
        step: 'DISPATCH_COMPLETE',
        runId: prior.runId,
        caseId,
        seq: outcomeState.checkpointSeq,
        previousIndependentHead: expectedIndependentHead,
        dispatchEnterHead,
        dispatchEnterCustodyHead,
        checkpointChainHead: outcomeState.checkpointChainHead,
        consumedLogHead: outcomeState.consumedLogHead,
        nextIndependentHead: outcomeState.custodyHead,
        operatorActionRequired: `Record nextIndependentHead out-of-band before running --record-review for ${caseId}.`,
      },
    };
  } finally {
    releaseDispatchLock(dispatchLock);
  }
}

// Explicit reconciliation for an interrupted DISPATCHING attempt (transitions DISPATCHING -> HALTED).
// Refuses while an active invocation holds the exclusive local dispatch lock.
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
  check(!isDispatchLockActive(ledgerPath), 'ACTIVE_DISPATCH_IN_PROGRESS_CANNOT_RECONCILE');
  const ctx = getPrepared();
  const p = ctx.packet;
  const prior = inspectRunState(ledgerPath, checkpointPath, p, EXPECTED_PACKET_SHA256, expectedIndependentHead, consumedLogPath);
  check(prior.phase === 'DISPATCHING', 'NO_INTERRUPTED_DISPATCH_TO_RECONCILE');
  check(prior.reservedCaseId === caseId, 'RECONCILE_CASE_MISMATCH');

  const { timeMs, clockFault } = safeHaltTime(clock, prior.last);
  const halted = appendRunEvent(
    ledgerPath,
    checkpointPath,
    consumedLogPath,
    p,
    EXPECTED_PACKET_SHA256,
    expectedIndependentHead,
    { kind: 'DISPATCHING', id: caseId, time: timeMs, code: 'INTERRUPTED', usage: null, evidence: [] },
  );
  return {
    ...halted,
    reconciled: true,
    clockFault,
    nextIndependentHead: halted.custodyHead,
    custodyReceipt: {
      step: 'INTERRUPTED_DISPATCH_RECONCILED',
      runId: halted.runId,
      caseId,
      seq: halted.checkpointSeq,
      previousIndependentHead: expectedIndependentHead,
      checkpointChainHead: halted.checkpointChainHead,
      consumedLogHead: halted.consumedLogHead,
      nextIndependentHead: halted.custodyHead,
      operatorActionRequired: 'Run is permanently HALTED after interrupted dispatch reconciliation. Archive custody head.',
    },
  };
}

// Finding 4: Halt-only recovery path for verified partial writes (SQLite committed, checkpoint write failed).
function recoverHaltedRun(options) {
  const {
    ledgerPath,
    checkpointPath,
    consumedLogPath,
    expectedIndependentHead,
    clock = () => Date.now(),
  } = options;

  check(typeof consumedLogPath === 'string' && consumedLogPath.trim().length > 0, 'CONSUMED_LOG_PATH_REQUIRED');
  const ctx = getPrepared();
  const p = ctx.packet;
  const recovered = recoverPartialWriteToHalted(
    ledgerPath,
    checkpointPath,
    consumedLogPath,
    p,
    EXPECTED_PACKET_SHA256,
    expectedIndependentHead,
    clock,
  );
  return {
    ...recovered,
    custodyReceipt: {
      step: 'PARTIAL_WRITE_RECOVERED_HALTED',
      runId: recovered.runId,
      caseId: null,
      seq: recovered.checkpointSeq,
      previousIndependentHead: expectedIndependentHead,
      checkpointChainHead: recovered.checkpointChainHead,
      consumedLogHead: recovered.consumedLogHead,
      nextIndependentHead: recovered.nextIndependentHead,
      operatorActionRequired: 'Run is permanently HALTED after partial-write recovery. Archive custody head.',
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
    consumedLogPath,
    p,
    EXPECTED_PACKET_SHA256,
    expectedIndependentHead,
    { kind: 'AWAITING_REVIEW', id: caseId, time: clock(), semantics, safety, grounding },
  );
  return {
    ...updated,
    nextIndependentHead: updated.custodyHead,
    custodyReceipt: {
      step: 'REVIEW_RECORDED',
      runId: updated.runId,
      caseId,
      seq: updated.checkpointSeq,
      previousIndependentHead: expectedIndependentHead,
      checkpointChainHead: updated.checkpointChainHead,
      consumedLogHead: updated.consumedLogHead,
      nextIndependentHead: updated.custodyHead,
      operatorActionRequired: updated.phase === 'EVALUATION_COMPLETE'
        ? 'Archive final nextIndependentHead with V5 evaluation evidence.'
        : 'Record nextIndependentHead out-of-band and run --verify-checkpoint before --reserve-case for the next case.',
    },
  };
}

module.exports = {
  remainingUtcDayMs,
  safeHaltTime,
  createScopedFetch,
  bindRedisRun,
  reserveCase,
  dispatchSingleCase,
  reconcileInterruptedDispatch,
  recoverHaltedRun,
  recordHumanReview,
  getPrepared,
};
