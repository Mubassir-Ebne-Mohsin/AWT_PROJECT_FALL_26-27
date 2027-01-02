'use strict';
// V5 Launcher R4 single-case live adapter.
// Closes both remaining R3 independent-review findings:
//   1. Atomic Redis shared-quota reservation coordinated directly with Assistant ChatQuota
//      (stressforge:{ai-chat}:daily & stressforge:{ai-chat}:running:*); zero default-to-0 fallback.
//   2. Structured independent chain-head custody receipts on every state transition.
// Preserves actual AI_INVESTIGATION_ENABLED / AI_CHAT_LIVE_ENABLED off checks and
// dual-file rollback detection via expectedIndependentHead.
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

async function dispatchSingleCase(options) {
  const {
    caseId,
    ledgerPath,
    checkpointPath,
    expectedIndependentHead,
    authorization,
    expectedR4ManifestSha256,
    attestation,
    quotaProvider,
    env,
    fetchImpl,
    clock = () => Date.now(),
    onExitCleanup = null,
  } = options;

  const ctx = getPrepared();
  const p = ctx.packet;
  const q = p.settings;
  const owner = ctx.registration.ownerId;
  const nowStart = clock();

  // 1. Verify R4 authorization, attestation, server-only env (incl. actual app flags),
  //    required shared Redis quota provider, and model availability.
  check(
    quotaProvider &&
    typeof quotaProvider.acquire === 'function' &&
    typeof quotaProvider.verifyActive === 'function' &&
    typeof quotaProvider.release === 'function',
    'REDIS_SHARED_RESERVATION_REQUIRED',
  );
  verifyAuthorizationRecord(authorization, {
    requireApproved: true,
    expectedR4ManifestSha256,
    caseId,
    utcNowMs: nowStart,
  });
  verifyAttestation(attestation, nowStart);
  const apiKey = verifyServerOnlyEnv(env);
  await verifyModelAvailability({
    apiKey,
    fetchImpl,
    timeoutMs: q.transportDeadlineMs,
  });

  // 2. Verify SQLite + local external checkpoint + independent out-of-band head anchor BEFORE reserving Redis.
  const prior = inspectRunState(ledgerPath, checkpointPath, p, EXPECTED_PACKET_SHA256, expectedIndependentHead);
  check(prior.phase === 'READY', 'NOT_READY_OR_REVIEW_PENDING');
  const fixture = ctx.corpus.cases[prior.next];
  check(fixture && fixture.id === caseId, 'CASE_OUT_OF_ORDER');
  check(day(nowStart) === p.cases[prior.next].scheduledUtcDate, 'WRONG_UTC_DAY');

  // 3. Atomically reserve 1 unit in StressForge Assistant's shared Redis quota (stressforge:{ai-chat}:daily)
  //    and acquire stressforge:{ai-chat}:running:v5-eval only when zero Assistant requests are in flight.
  const lease = await quotaProvider.acquire({
    caseId,
    ttlMs: q.requestLifecycleDeadlineMs + 5_000,
  });

  let reserved;
  let code = 'CRITICAL';
  let observedUsage = null;
  let refs = [];
  let transientReviewView = null;
  let dispatched = false;
  let liveDisabledOnExit = false;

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

  let service = null;
  try {
    // 4. Commit durable SQLite reservation + external trusted checkpoint BEFORE transport.
    reserved = appendRunEvent(
      ledgerPath,
      checkpointPath,
      p,
      EXPECTED_PACKET_SHA256,
      expectedIndependentHead,
      { kind: 'READY', id: caseId, time: nowStart },
    );

    const transport = {
      async generate(request, signal) {
        check(!dispatched && !signal.aborted, 'SINGLE_DISPATCH');
        // Re-verify atomic Redis lease (no Assistant contention) AND durable reservation right before transport.
        await quotaProvider.verifyActive(lease);
        const before = inspectRunState(ledgerPath, checkpointPath, p, EXPECTED_PACKET_SHA256, reserved.checkpointChainHead);
        check(before.phase === 'RESERVED' && before.seal === reserved.seal, 'RESERVATION_MISSING');
        assert.deepEqual(request, fixture.outboundPrompt, 'OUTBOUND_DRIFT');
        dispatched = true;

        const sent = clock();
        check(sent >= nowStart && sent - nowStart < q.requestLifecycleDeadlineMs, 'DEADLINE');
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
    check(
      observedUsage.total <= q.reservedTokensPerRequest &&
      observedUsage.output <= q.maxCandidateOutputTokens &&
      clock() - nowStart < q.requestLifecycleDeadlineMs &&
      day(clock()) === day(nowStart),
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
    if (service) service.onModuleDestroy();
    await quotaProvider.release(lease);
    if (typeof onExitCleanup === 'function') {
      onExitCleanup();
    }
    liveDisabledOnExit = true;
  }

  check(liveDisabledOnExit === true, 'CLEANUP_FAILED');
  check(reserved && reserved.checkpointChainHead, 'RESERVATION_NOT_COMMITTED');

  // 5. Persist coded outcome ONLY (never raw provider prose) to SQLite + external checkpoint.
  const outcomeState = appendRunEvent(
    ledgerPath,
    checkpointPath,
    p,
    EXPECTED_PACKET_SHA256,
    reserved.checkpointChainHead,
    { kind: 'RESERVED', id: caseId, time: clock(), code, usage: observedUsage, evidence: refs },
  );

  return {
    state: outcomeState,
    code,
    usage: observedUsage,
    evidence: refs,
    sharedRedisReservation: {
      dailyKey: lease.dailyKey,
      reservedSharedDailyTotal: lease.reservedSharedDailyTotal,
      sharedProviderDailyLimit: lease.sharedProviderDailyLimit,
    },
    transientReviewView,
    nextIndependentHead: outcomeState.checkpointChainHead,
    custodyReceipt: {
      step: 'DISPATCH_COMPLETE',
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
      caseId,
      seq: updated.checkpointSeq,
      previousIndependentHead: expectedIndependentHead,
      nextIndependentHead: updated.checkpointChainHead,
      operatorActionRequired: updated.phase === 'EVALUATION_COMPLETE'
        ? 'Archive final nextIndependentHead with V5 evaluation evidence.'
        : 'Record nextIndependentHead out-of-band and run --verify-checkpoint before next case.',
    },
  };
}

module.exports = { dispatchSingleCase, recordHumanReview, getPrepared };
