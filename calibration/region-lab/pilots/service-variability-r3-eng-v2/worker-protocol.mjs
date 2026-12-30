import {
  RULES, ENG_BOUNDS, check, freeze, rootSchema, validateEngPlan, validateHandshake,
} from '../service-variability-r3-eng/eng-contract.mjs';

export const WORKER_CONTROL_MAX_BYTES = 4096;

export function encodeWorkerMessage(msg) {
  const line = JSON.stringify(msg);
  check(Buffer.byteLength(line, 'utf8') <= WORKER_CONTROL_MAX_BYTES, 'WORKER_CONTROL_LINE_TOO_LARGE');
  return line;
}

export function decodeWorkerLine(line) {
  check(typeof line === 'string', 'WORKER_LINE_TYPE');
  const bytes = Buffer.byteLength(line, 'utf8');
  check(bytes <= WORKER_CONTROL_MAX_BYTES, 'WORKER_CONTROL_LINE_TOO_LARGE');
  let parsed;
  try {
    parsed = JSON.parse(line);
  } catch {
    throw new Error('WORKER_MALFORMED_JSON');
  }
  check(parsed && typeof parsed === 'object' && typeof parsed.type === 'string', 'WORKER_MESSAGE_INVALID');
  return parsed;
}

// Concrete injectable stdio JSON-lines worker session driver.
// Drives: handshake_req -> handshake_ack (monotonic hrtime.bigint mapping) -> start_case ->
// streaming row lines (bounded) -> case_complete -> shutdown -> cleanupProof.
// Zero real child_process spawns; transport is injected (faked offline, wired only under separate authorization).
export async function runWorkerSession({
  plan: planValue,
  transport,
  clock,
  onPhaseChange = () => {},
  timeouts = {},
}) {
  const plan = validateEngPlan(planValue);
  const handshakeTimeoutMs = timeouts.handshakeTimeoutMs ?? ENG_BOUNDS.handshakeTimeoutMs;
  const caseWallTimeoutMs = timeouts.caseWallTimeoutMs ?? ENG_BOUNDS.caseWallTimeoutMs;
  const cleanupTimeoutMs = timeouts.cleanupTimeoutMs ?? ENG_BOUNDS.cleanupTimeoutMs;

  check(transport && typeof transport.send === 'function' && typeof transport.readLine === 'function', 'WORKER_TRANSPORT_REQUIRED');
  check(clock && typeof clock.nowNs === 'function' && typeof clock.nowMs === 'function', 'WORKER_CLOCK_REQUIRED');

  const caseStartMs = clock.nowMs();
  let lastParentNs = clock.nowNs();
  const readParentNs = () => {
    const t = clock.nowNs();
    check(typeof t === 'bigint' && t >= lastParentNs, 'CLOCK_REGRESSION');
    lastParentNs = t;
    return t;
  };

  let handshake = null;
  const rows = [];
  let rawBytes = 0;
  let completedMsg = null;
  let failure = null;

  try {
    // 1. Startup monotonic clock-mapping handshake.
    await onPhaseChange('handshake');
    const parentOriginNs = readParentNs();
    const hsStartNs = readParentNs();
    await transport.send(encodeWorkerMessage({
      type: 'handshake_req',
      parentOriginNs: parentOriginNs.toString(),
      handshakeStartParentNs: hsStartNs.toString(),
    }));

    const ackLine = await transport.readLine(handshakeTimeoutMs);
    if (ackLine === null) throw new Error('HANDSHAKE_TIMEOUT');
    const hsEndNs = readParentNs();
    const ack = decodeWorkerLine(ackLine);
    check(ack.type === 'handshake_ack', 'HANDSHAKE_UNEXPECTED_REPLY');

    const rttNsBig = hsEndNs - hsStartNs;
    check(rttNsBig >= 0n && rttNsBig <= BigInt(ENG_BOUNDS.maxClockRttNs), 'HANDSHAKE_RTT_BOUNDS');
    const childHandshakeNsBig = BigInt(ack.childHandshakeNs);
    const clockOffsetNsBig = childHandshakeNsBig - (hsStartNs + rttNsBig / 2n);

    handshake = validateHandshake({
      parentOriginNs: parentOriginNs.toString(),
      childOriginNs: String(ack.childOriginNs),
      handshakeStartParentNs: hsStartNs.toString(),
      handshakeEndParentNs: hsEndNs.toString(),
      childHandshakeNs: childHandshakeNsBig.toString(),
      rttNs: Number(rttNsBig),
      clockOffsetNs: clockOffsetNsBig.toString(),
    });

    // 2. Dispatch case plan and stream bounded row observations.
    await onPhaseChange('running');
    await transport.send(encodeWorkerMessage({
      type: 'start_case',
      caseId: plan.caseId,
      planHash: plan.planHash,
      warmupMs: plan.warmupMs,
      measurementMs: plan.measurementMs,
      drainMs: plan.drainMs,
      deadlineMs: plan.deadlineMs,
      waitingCapacity: plan.waitingCapacity,
      arrivalCount: plan.arrivals.length,
    }));

    const seenIds = new Set();
    while (!completedMsg) {
      const elapsed = clock.nowMs() - caseStartMs;
      if (elapsed > caseWallTimeoutMs) throw new Error('CASE_STALL_TIMEOUT');
      const remaining = Math.max(1, caseWallTimeoutMs - elapsed);
      const line = await transport.readLine(remaining);
      if (line === null) {
        if (transport.crashed === true) throw new Error('WORKER_CRASH');
        throw new Error('MISSING_OBSERVATIONS');
      }
      const msg = decodeWorkerLine(line);
      if (msg.type === 'row') {
        const rowLine = JSON.stringify(msg.row);
        const rowBytes = Buffer.byteLength(rowLine, 'utf8');
        check(rowBytes <= RULES.maxRowBytes, 'ROW_BYTES');
        rawBytes += rowBytes + 1;
        check(rawBytes <= RULES.maxRawBytes && rows.length < RULES.maxRoots, 'RAW_BUDGET');
        const parsedRow = rootSchema.parse(msg.row);
        check(!seenIds.has(parsedRow.id), 'DUPLICATE_ROOT_ID');
        seenIds.add(parsedRow.id);
        rows.push(parsedRow);
      } else if (msg.type === 'case_complete') {
        completedMsg = msg;
      } else if (msg.type === 'error') {
        throw new Error(String(msg.code || 'WORKER_CRASH'));
      } else {
        throw new Error('WORKER_UNEXPECTED_MESSAGE:' + msg.type);
      }
    }

    check(rows.length === plan.arrivals.length, 'MISSING_OBSERVATIONS');
  } catch (err) {
    failure = err;
  }

  // 3. Always run bounded cleanup and collect descendant proof.
  await onPhaseChange('cleanup');
  let cleanupProof;
  try {
    cleanupProof = await transport.shutdownAndVerifyCleanup(cleanupTimeoutMs);
  } catch {
    cleanupProof = {
      rootExited: false,
      exitCode: null,
      signal: null,
      activeProcesses: 1,
      jobEmptyVerified: false,
      tempRemoved: false,
      cleanupDurationMs: cleanupTimeoutMs,
    };
  }

  if (failure) {
    const wrapped = new Error(failure.message);
    wrapped.partial = { rowsCount: rows.length, rawBytes };
    wrapped.cleanupProof = cleanupProof;
    throw wrapped;
  }

  return freeze({
    handshake,
    capture: {
      captureMode: transport.mode === 'PHYSICAL' ? 'PHYSICAL' : 'SYNTHETIC',
      physicalExecuted: transport.mode === 'PHYSICAL',
      physicalEvidenceToken: transport.physicalEvidenceToken ?? null,
      rows,
      remainingBusy: Boolean(completedMsg.remainingBusy),
      remainingQueued: Number.isInteger(completedMsg.remainingQueued) ? completedMsg.remainingQueued : 0,
    },
    cleanupProof,
    rawBytes,
  });
}
