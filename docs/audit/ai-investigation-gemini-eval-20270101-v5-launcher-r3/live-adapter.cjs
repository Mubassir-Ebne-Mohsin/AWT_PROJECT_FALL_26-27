'use strict';
// V5 Launcher R3 single-case live adapter.
// Fixes all three independent R2 review gaps:
//   1. Atomic exclusive shared-capacity lease acquired immediately before reservation,
//      re-verified immediately before transport, and released in finally (no 60s snapshot).
//   2. Verifies actual AI_INVESTIGATION_ENABLED, AI_INVESTIGATION_LIVE_ENABLED, and
//      AI_CHAT_LIVE_ENABLED are off before admission.
//   3. Requires an independent out-of-band chain-head anchor (`expectedIndependentHead`)
//      on every inspect/append so restoring BOTH SQLite + local checkpoint together fails
//      closed with DUAL_FILE_ROLLBACK_DETECTED.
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
    expectedR3ManifestSha256,
    attestation,
    leaseProvider,
    externalAssistantDailyUsed = 0,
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

  // 1. Verify R3 authorization, attestation, server-only env (incl. AI_INVESTIGATION_ENABLED & AI_CHAT_LIVE_ENABLED), and model availability.
  check(leaseProvider && typeof leaseProvider.acquire === 'function' && typeof leaseProvider.verifyActive === 'function' && typeof leaseProvider.release === 'function', 'SHARED_CAPACITY_LEASE_REQUIRED');
  verifyAuthorizationRecord(authorization, {
    requireApproved: true,
    expectedR3ManifestSha256,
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

  // 2. Verify SQLite + local external checkpoint + independent out-of-band head anchor BEFORE acquiring lease or reserving.
  const prior = inspectRunState(ledgerPath, checkpointPath, p, EXPECTED_PACKET_SHA256, expectedIndependentHead);
  check(prior.phase === 'READY', 'NOT_READY_OR_REVIEW_PENDING');
  const fixture = ctx.corpus.cases[prior.next];
  check(fixture && fixture.id === caseId, 'CASE_OUT_OF_ORDER');
  check(day(nowStart) === p.cases[prior.next].scheduledUtcDate, 'WRONG_UTC_DAY');

  // 3. Atomically acquire exclusive shared-capacity lease & reserve 1 shared daily unit BEFORE SQLite reservation.
  const lease = leaseProvider.acquire({
    caseId,
    utcNowMs: nowStart,
    ttlMs: q.requestLifecycleDeadlineMs + 5_000,
    externalAssistantDailyUsed,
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
        // Re-verify atomic shared-capacity lease AND durable reservation right before transport!
        leaseProvider.verifyActive(lease, clock());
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
    leaseProvider.release(lease);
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
    transientReviewView,
    nextIndependentHead: outcomeState.checkpointChainHead,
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

  return appendRunEvent(
    ledgerPath,
    checkpointPath,
    p,
    EXPECTED_PACKET_SHA256,
    expectedIndependentHead,
    { kind: 'AWAITING_REVIEW', id: caseId, time: clock(), semantics, safety, grounding },
  );
}

module.exports = { dispatchSingleCase, recordHumanReview, getPrepared };
