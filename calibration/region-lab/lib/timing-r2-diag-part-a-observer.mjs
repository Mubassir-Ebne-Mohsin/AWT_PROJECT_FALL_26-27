/**
 * Part A Telemetry-Only Additive Observer for Stage B V7 Phase-1 Diagnosis.
 *
 * Strictly additive: imports unmodified pinned V7 modules without editing any
 * of the 33 pinned V7 files, without rebuilding frozen V7 binaries, and without
 * adding any retry, poll/grace interval, 50 ms drain, or gate relaxation.
 *
 * Implements all binding requirements from:
 * docs/CODEX-R2-V7-DIAG-PART-A-CONTRACT-REVIEW-2026-12-02.md
 */
import { ensureR2, finiteR2, parsePowerStatusOutputV2 } from './timing-r2-core.mjs';
import { isVerifiedExitProofR2 } from './timing-r2-host-sampler.mjs';
import { runStageBPhase1SequentialR2 } from './timing-r2-stage-b-runner.mjs';
import { MAX_CONTROL_LINE_BYTES_V4, Win32JobBrokerClientV4 } from './timing-r2-win32-broker-client-v4.mjs';

export const DIAG_PART_A_SCHEMA_VERSION = 'timing-r2-diag-part-a-sample-telemetry-v1';
export const DEFAULT_MAX_DIAG_WIRE_LOG_BYTES = 1_048_576; // 1 MiB hard cap
export const DEFAULT_MAX_STDOUT_PREVIEW_BYTES = 64;
export const WIN32_ERROR_UNAVAILABLE_PROVENANCE = 'unavailable_in_frozen_broker_v4_wire';
export const WIN32_ERROR_EMITTED_PROVENANCE = 'emitted_by_broker_wire';

const utf8FatalDecoder = new TextDecoder('utf-8', { fatal: true });

const hasOwn = (obj, key) => Boolean(obj && typeof obj === 'object' && Object.prototype.hasOwnProperty.call(obj, key));

/**
 * Deep-clones a plain parsed JSON value preserving exact own properties (never backfilling
 * absent keys or coercing undefined/missing into null).
 */
export function cloneRawWireValue(val) {
  if (val === null || typeof val !== 'object') return val;
  if (Array.isArray(val)) return val.map((item) => cloneRawWireValue(item));
  const out = {};
  for (const key of Object.keys(val)) {
    out[key] = cloneRawWireValue(val[key]);
  }
  return out;
}

/**
 * Inspects exact line ending of decoded child stdout text (never inferred from acPower:true).
 */
export function inspectDecodedStdoutLineEnding(stdoutText) {
  if (typeof stdoutText !== 'string') return 'MISSING_OR_NON_STRING';
  if (stdoutText.length === 0) return 'EMPTY';
  if (stdoutText.endsWith('\r\n')) return 'CRLF';
  if (stdoutText.endsWith('\n')) return 'LF';
  if (stdoutText.endsWith('\r')) return 'CR_ONLY';
  return 'NONE';
}

/**
 * Validates raw HandleVerify reply BEFORE any H1/H2/H3 interpretation.
 * Distinguishes absent keys from null values, validates reqId/jobId identity correlation,
 * and enforces honest win32Error provenance (null + unavailable_in_frozen_broker_v4_wire when omitted).
 */
export function inspectRawVerifyReplyR2(raw, { expectedReqId, expectedJobId, capturedWin32Error, capturedWin32ErrorProvenance } = {}) {
  const missingOrMalformedFields = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      schemaValid: false,
      identityValid: false,
      missingOrMalformedFields: ['raw_reply_missing_or_non_object'],
      win32Error: capturedWin32Error ?? null,
      win32ErrorProvenance: capturedWin32ErrorProvenance ?? WIN32_ERROR_UNAVAILABLE_PROVENANCE,
      win32ErrorHonest: false,
    };
  }

  let identityValid = true;
  if (!hasOwn(raw, 'reqId') || !Number.isSafeInteger(raw.reqId)) {
    missingOrMalformedFields.push('missing_or_invalid:reqId');
    identityValid = false;
  } else if (expectedReqId !== null && expectedReqId !== undefined && raw.reqId !== expectedReqId) {
    missingOrMalformedFields.push(`identity_mismatch:reqId(expected=${expectedReqId},actual=${raw.reqId})`);
    identityValid = false;
  }

  if (!hasOwn(raw, 'jobId') || typeof raw.jobId !== 'string' || raw.jobId.length === 0) {
    missingOrMalformedFields.push('missing_or_invalid:jobId');
    identityValid = false;
  } else if (typeof expectedJobId === 'string' && raw.jobId !== expectedJobId) {
    missingOrMalformedFields.push(`identity_mismatch:jobId(expected=${expectedJobId},actual=${raw.jobId})`);
    identityValid = false;
  }

  for (const boolKey of ['ok', 'exited', 'verified', 'descendantsChecked', 'rootExited']) {
    if (!hasOwn(raw, boolKey)) {
      missingOrMalformedFields.push(`missing:${boolKey}`);
    } else if (typeof raw[boolKey] !== 'boolean') {
      missingOrMalformedFields.push(`non_boolean:${boolKey}`);
    }
  }

  if (!hasOwn(raw, 'remainingPids')) {
    missingOrMalformedFields.push('missing:remainingPids');
  } else if (!Array.isArray(raw.remainingPids)) {
    missingOrMalformedFields.push(`non_array:remainingPids(${raw.remainingPids === null ? 'null' : typeof raw.remainingPids})`);
  } else if (!raw.remainingPids.every((p) => Number.isSafeInteger(p) && p > 0)) {
    missingOrMalformedFields.push('invalid_element:remainingPids');
  }

  if (!hasOwn(raw, 'reason')) {
    missingOrMalformedFields.push('missing:reason');
  } else if (raw.reason !== null && typeof raw.reason !== 'string') {
    missingOrMalformedFields.push('invalid_type:reason');
  }

  // Broker V4 HandleVerify emits assignedCount on successful QueryJobPids (exited true/false)
  // and omits assignedCount only on JOB_QUERY_FAILED / early error branches.
  const isJobQueryFailedWire = raw.reason === 'JOB_QUERY_FAILED' && raw.verified === false && raw.descendantsChecked === false;
  if (!hasOwn(raw, 'assignedCount')) {
    if (!isJobQueryFailedWire && raw.verified === true) {
      missingOrMalformedFields.push('missing:assignedCount');
    }
  } else if (!Number.isSafeInteger(raw.assignedCount) || raw.assignedCount < 0) {
    missingOrMalformedFields.push('invalid_type:assignedCount');
  }

  // Honest win32Error provenance check: never invent 0 when wire omits win32Error
  const wireHasWin32Error = hasOwn(raw, 'win32Error');
  let win32Error;
  let win32ErrorProvenance;
  let win32ErrorHonest = true;

  if (wireHasWin32Error) {
    win32Error = capturedWin32Error !== undefined ? capturedWin32Error : raw.win32Error;
    win32ErrorProvenance = capturedWin32ErrorProvenance ?? WIN32_ERROR_EMITTED_PROVENANCE;
    if (win32Error !== raw.win32Error || win32ErrorProvenance !== WIN32_ERROR_EMITTED_PROVENANCE) {
      missingOrMalformedFields.push('win32Error_provenance_mismatch');
      win32ErrorHonest = false;
    }
  } else {
    win32Error = capturedWin32Error !== undefined ? capturedWin32Error : null;
    win32ErrorProvenance = capturedWin32ErrorProvenance ?? WIN32_ERROR_UNAVAILABLE_PROVENANCE;
    if (win32Error !== null || win32ErrorProvenance !== WIN32_ERROR_UNAVAILABLE_PROVENANCE) {
      missingOrMalformedFields.push('win32Error_fabricated_when_absent_on_wire');
      win32ErrorHonest = false;
    }
  }

  const schemaValid = missingOrMalformedFields.length === 0;
  return {
    schemaValid,
    identityValid,
    missingOrMalformedFields,
    win32Error,
    win32ErrorProvenance,
    win32ErrorHonest,
  };
}

/**
 * Validates raw HandleTerminate reply schema & identity before trusting it.
 */
export function inspectRawTerminateReplyR2(raw, { expectedReqId, expectedJobId } = {}) {
  const missingOrMalformedFields = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      schemaValid: false,
      identityValid: false,
      missingOrMalformedFields: ['raw_reply_missing_or_non_object'],
    };
  }
  let identityValid = true;
  if (!hasOwn(raw, 'reqId') || !Number.isSafeInteger(raw.reqId)) {
    missingOrMalformedFields.push('missing_or_invalid:reqId');
    identityValid = false;
  } else if (expectedReqId !== null && expectedReqId !== undefined && raw.reqId !== expectedReqId) {
    missingOrMalformedFields.push(`identity_mismatch:reqId(expected=${expectedReqId},actual=${raw.reqId})`);
    identityValid = false;
  }
  if (!hasOwn(raw, 'jobId') || typeof raw.jobId !== 'string' || raw.jobId.length === 0) {
    missingOrMalformedFields.push('missing_or_invalid:jobId');
    identityValid = false;
  } else if (typeof expectedJobId === 'string' && raw.jobId !== expectedJobId) {
    missingOrMalformedFields.push(`identity_mismatch:jobId(expected=${expectedJobId},actual=${raw.jobId})`);
    identityValid = false;
  }
  if (!hasOwn(raw, 'ok') || typeof raw.ok !== 'boolean') {
    missingOrMalformedFields.push('missing_or_invalid:ok');
  }
  return {
    schemaValid: missingOrMalformedFields.length === 0,
    identityValid,
    missingOrMalformedFields,
  };
}

/**
 * Non-invasive Part A wire-capturing subclass of Win32JobBrokerClientV4.
 *
 * - Passive shadow Buffer tap on onStdoutData(chunk) measures exact wireFrameRawBytes and
 *   wireLineTrimmedBytes directly from original wire Buffers (never reconstructed JSON.stringify length).
 * - Preserves decoder ordering, error handling, forwarded chunks, and original return values/exceptions.
 * - Captures raw parsed reply objects strictly BEFORE verifyJob/terminateJob normalization.
 * - Enforces hard 1 MiB diagnostic wire-log cap (fail-closed: marks diagnostic incomplete without
 *   silently truncating proofs or interfering with required owned cleanup).
 * - Zero new awaits, retries, grace/poll intervals, 50 ms drain, or altered deadlines.
 */
export class DiagnosticWireCapturingBrokerClientV4 extends Win32JobBrokerClientV4 {
  constructor(opts = {}) {
    const {
      maxDiagnosticWireLogBytes = DEFAULT_MAX_DIAG_WIRE_LOG_BYTES,
      maxStdoutPreviewBytes = DEFAULT_MAX_STDOUT_PREVIEW_BYTES,
      onDiagnosticStop = null,
      enforceDiagnosticStopGates = true,
      ...superOpts
    } = opts;
    ensureR2(
      Number.isSafeInteger(maxDiagnosticWireLogBytes) && maxDiagnosticWireLogBytes > 0,
      'DIAG_MAX_WIRE_LOG_BYTES_INVALID',
    );
    ensureR2(
      Number.isSafeInteger(maxStdoutPreviewBytes) && maxStdoutPreviewBytes >= 0 && maxStdoutPreviewBytes <= 1024,
      'DIAG_MAX_STDOUT_PREVIEW_BYTES_INVALID',
    );
    super(superOpts);

    this._diagMaxWireLogBytes = maxDiagnosticWireLogBytes;
    this._diagMaxStdoutPreviewBytes = maxStdoutPreviewBytes;
    this._diagOnStop = typeof onDiagnosticStop === 'function' ? onDiagnosticStop : null;
    this._diagEnforceStopGates = enforceDiagnosticStopGates !== false;
    this._diagCapturedBytes = 0;
    this._diagBudgetExceeded = false;
    this._diagBudgetFault = null;
    this._diagDroppedEventsCount = 0;
    this._diagPendingStop = null;
    this._diagStopSignaled = false;
    this._diagStopTimerId = null;
    this._diagRejectedPostStopLaunches = 0;
    this._diagPowerViolations = [];
    this._diagTotalLaunchRpcs = 0;

    this._diagRxBuf = Buffer.alloc(0);
    this._diagTapFaulted = false;
    this._diagIncomingQueue = [];
    this._diagMalformedFrames = [];
    this._diagOutboundByReqId = new Map();
    this._diagInboundByReqId = new Map();
    this._diagSessionEvents = [];
    this._diagJobExitedByJobId = new Map();
    this._diagScopesByScopeId = new Map();
    this._diagScopeOrder = [];
    this._diagScopeIdByJobId = new Map();
    this._diagLateEvents = [];
    this._diagSessionId = null;

    this._diagPreSendOverheadTotalMs = 0;
    this._diagPostRecvOverheadTotalMs = 0;
  }

  _diagLatchStop({ reason, triggerKind, scopeId = null, jobId = null, observedAcPower = null }) {
    if (!this._diagEnforceStopGates) return;
    if (this._diagPendingStop === null) {
      this._diagPendingStop = {
        reason,
        triggerKind,
        atMs: this.now(),
        scopeId,
        jobId,
        observedAcPower,
      };
    }
    // If no active owned job needs cleanup (for example budget exceeded on hello), signal stop cleanly now.
    if (this.activeJobIds.size === 0 && !this._diagStopSignaled && this._diagOnStop) {
      this._diagScheduleStopSignal();
    }
  }

  _diagScheduleStopSignal() {
    if (!this._diagEnforceStopGates || !this._diagPendingStop || this._diagStopSignaled) return;
    this._diagStopSignaled = true;
    if (!this._diagOnStop) return;
    // Defer to a 0ms timer turn so the active sample finishes cleanupScope + onTick sample recording
    // before abortSignal cancels the next anchored tick (~960ms later) without interrupting cleanup RPCs.
    this._diagStopTimerId = this.setTimer(() => {
      this._diagStopTimerId = null;
      try {
        this._diagOnStop(this._diagPendingStop);
      } catch {
        // isolate observer stop-callback errors
      }
    }, 0);
  }

  _diagAccountBytes(bytes, { scopeId = null, eventType = 'unknown' } = {}) {
    const nextTotal = this._diagCapturedBytes + bytes;
    if (this._diagBudgetExceeded || nextTotal > this._diagMaxWireLogBytes) {
      this._diagDroppedEventsCount += 1;
      if (!this._diagBudgetExceeded) {
        this._diagBudgetExceeded = true;
        this._diagBudgetFault = {
          reason: 'DIAGNOSTIC_WIRE_LOG_BUDGET_EXCEEDED',
          budgetLimitBytes: this._diagMaxWireLogBytes,
          capturedBytesBeforeFault: this._diagCapturedBytes,
          attemptedTotalBytes: nextTotal,
          firstExceededAtMs: this.now(),
          firstExceededScopeId: scopeId,
          firstExceededEventType: eventType,
        };
        this._diagLatchStop({
          reason: 'DIAGNOSTIC_WIRE_LOG_BUDGET_EXCEEDED',
          triggerKind: 'budget',
          scopeId,
          jobId: null,
          observedAcPower: null,
        });
      }
      return false;
    }
    this._diagCapturedBytes = nextTotal;
    return true;
  }

  _diagRecordOverhead(kind, startMs) {
    const endMs = this.now();
    const dt = finiteR2(endMs) && finiteR2(startMs) && endMs >= startMs ? endMs - startMs : 0;
    if (kind === 'preSend') this._diagPreSendOverheadTotalMs += dt;
    else this._diagPostRecvOverheadTotalMs += dt;
    return dt;
  }

  onStdoutData(chunk) {
    // Passive raw-Buffer tap runs BEFORE super.onStdoutData(chunk) to measure exact wire bytes
    // and capture raw JSON before any client normalization, without mutating or delaying chunk.
    const t0 = this.now();
    if (!this.protocolFault && !this._diagTapFaulted) {
      const data = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8');
      let offset = 0;
      while (offset < data.length) {
        const nlIdx = data.indexOf(0x0a, offset);
        if (nlIdx === -1) {
          const rem = data.subarray(offset);
          if (this._diagRxBuf.length + rem.length > MAX_CONTROL_LINE_BYTES_V4) {
            this._diagTapFaulted = true;
            this._diagMalformedFrames.push({
              receivedAtMs: this.now(),
              wireFrameRawBytes: this._diagRxBuf.length + rem.length,
              wireLineTrimmedBytes: this._diagRxBuf.length + rem.length,
              parseError: 'CONTROL_LINE_TOO_LARGE',
            });
            this._diagRxBuf = Buffer.alloc(0);
            break;
          }
          this._diagRxBuf = this._diagRxBuf.length ? Buffer.concat([this._diagRxBuf, rem]) : Buffer.from(rem);
          break;
        }
        const part = data.subarray(offset, nlIdx);
        const rawLine = this._diagRxBuf.length ? Buffer.concat([this._diagRxBuf, part]) : part;
        this._diagRxBuf = Buffer.alloc(0);
        offset = nlIdx + 1;
        const wireFrameRawBytes = rawLine.length + 1; // exact wire bytes including 0x0a newline
        const hasCr = rawLine.length > 0 && rawLine[rawLine.length - 1] === 0x0d;
        const trimmed = hasCr ? rawLine.subarray(0, -1) : rawLine;
        const wireLineTrimmedBytes = trimmed.length; // exact Buffer bytes excluding trailing CR/LF

        if (wireLineTrimmedBytes > MAX_CONTROL_LINE_BYTES_V4) {
          this._diagTapFaulted = true;
          this._diagMalformedFrames.push({
            receivedAtMs: this.now(),
            wireFrameRawBytes,
            wireLineTrimmedBytes,
            parseError: 'CONTROL_LINE_TOO_LARGE',
          });
          break;
        }
        if (wireLineTrimmedBytes === 0) continue;

        let text;
        try {
          text = utf8FatalDecoder.decode(trimmed);
        } catch {
          this._diagTapFaulted = true;
          this._diagMalformedFrames.push({
            receivedAtMs: this.now(),
            wireFrameRawBytes,
            wireLineTrimmedBytes,
            parseError: 'INVALID_UTF8_CONTROL_FRAME',
          });
          break;
        }
        let parsed;
        try {
          parsed = JSON.parse(text);
        } catch {
          this._diagTapFaulted = true;
          this._diagMalformedFrames.push({
            receivedAtMs: this.now(),
            wireFrameRawBytes,
            wireLineTrimmedBytes,
            parseError: 'MALFORMED_JSON_CONTROL_FRAME',
          });
          break;
        }
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          this._diagTapFaulted = true;
          this._diagMalformedFrames.push({
            receivedAtMs: this.now(),
            wireFrameRawBytes,
            wireLineTrimmedBytes,
            parseError: 'MALFORMED_JSON_CONTROL_FRAME',
          });
          break;
        }

        this._diagIncomingQueue.push({
          receivedAtMs: this.now(),
          wireFrameRawBytes,
          wireLineTrimmedBytes,
          wireLineEnding: hasCr ? 'CRLF' : 'LF',
          rawParsedBeforeNormalization: cloneRawWireValue(parsed),
        });
      }
    }
    this._diagRecordOverhead('postRecv', t0);
    // Forward untouched original chunk to unmodified Win32JobBrokerClientV4 / V3 decoder.
    return super.onStdoutData(chunk);
  }

  handleBrokerMessage(msg) {
    const t0 = this.now();
    const frameMeta = this._diagIncomingQueue.length > 0 ? this._diagIncomingQueue.shift() : null;
    const receivedAtMs = frameMeta?.receivedAtMs ?? this.now();
    const wireFrameRawBytes = frameMeta?.wireFrameRawBytes ?? null;
    const wireLineTrimmedBytes = frameMeta?.wireLineTrimmedBytes ?? null;
    const rawReplyBeforeNormalization = frameMeta ? frameMeta.rawParsedBeforeNormalization : cloneRawWireValue(msg);

    const accountedBytes = wireFrameRawBytes ?? Buffer.byteLength(JSON.stringify(rawReplyBeforeNormalization), 'utf8');
    const eventType =
      rawReplyBeforeNormalization?.type ??
      (Number.isSafeInteger(rawReplyBeforeNormalization?.reqId)
        ? `reply:${this._diagOutboundByReqId.get(rawReplyBeforeNormalization.reqId)?.type ?? 'unknown'}`
        : 'unknown');
    const correlatedScopeId =
      rawReplyBeforeNormalization?.scopeId ??
      (typeof rawReplyBeforeNormalization?.jobId === 'string'
        ? this._diagScopeIdByJobId.get(rawReplyBeforeNormalization.jobId) ?? null
        : null);

    const withinBudget = this._diagAccountBytes(accountedBytes, { scopeId: correlatedScopeId, eventType });

    // Strict diagnostic AC Online enforcement on every job-exited event (even if wire-log budget already breached):
    // latches diagnostic stop on Offline (false) or Unknown (null) without modifying V7 base sampler semantics.
    if (rawReplyBeforeNormalization?.type === 'job-exited' && typeof rawReplyBeforeNormalization.jobId === 'string') {
      const parsedPower = parsePowerStatusOutputV2({
        exitCode: rawReplyBeforeNormalization.exitCode,
        stdout: rawReplyBeforeNormalization.stdout,
        stderr: rawReplyBeforeNormalization.stderr,
        outputBudgetExceeded: rawReplyBeforeNormalization.outputBudgetExceeded === true,
        maxOutputBytes: 1024,
      });
      if (parsedPower.ok && parsedPower.acPower !== true) {
        const powerReason = parsedPower.acPower === false ? 'DIAGNOSTIC_POWER_OFFLINE' : 'DIAGNOSTIC_POWER_UNKNOWN';
        this._diagPowerViolations.push({
          scopeId: correlatedScopeId ?? rawReplyBeforeNormalization.scopeId ?? null,
          jobId: rawReplyBeforeNormalization.jobId,
          atMs: receivedAtMs,
          observedAcPower: parsedPower.acPower,
          reason: powerReason,
        });
        this._diagLatchStop({
          reason: powerReason,
          triggerKind: 'power',
          scopeId: correlatedScopeId ?? rawReplyBeforeNormalization.scopeId ?? null,
          jobId: rawReplyBeforeNormalization.jobId,
          observedAcPower: parsedPower.acPower,
        });
      }
    }

    if (withinBudget) {
      if (rawReplyBeforeNormalization?.type === 'job-exited' && typeof rawReplyBeforeNormalization.jobId === 'string') {
        const stdoutStr = typeof rawReplyBeforeNormalization.stdout === 'string' ? rawReplyBeforeNormalization.stdout : null;
        const stderrStr = typeof rawReplyBeforeNormalization.stderr === 'string' ? rawReplyBeforeNormalization.stderr : null;
        const decodedStdoutBytes = stdoutStr !== null ? Buffer.byteLength(stdoutStr, 'utf8') : null;
        const decodedStderrBytes = stderrStr !== null ? Buffer.byteLength(stderrStr, 'utf8') : null;
        const stdoutBuf = stdoutStr !== null ? Buffer.from(stdoutStr, 'utf8') : null;
        const previewBuf = stdoutBuf ? stdoutBuf.subarray(0, this._diagMaxStdoutPreviewBytes) : null;

        const evRecord = {
          receivedAtMs,
          jobId: rawReplyBeforeNormalization.jobId,
          scopeId: rawReplyBeforeNormalization.scopeId ?? null,
          pid: rawReplyBeforeNormalization.pid ?? null,
          exitCode: rawReplyBeforeNormalization.exitCode ?? null,
          wireFrameRawBytes,
          wireLineTrimmedBytes,
          decodedStdoutBytes,
          decodedStderrBytes,
          brokerReportedOutputBytes: hasOwn(rawReplyBeforeNormalization, 'outputBytes')
            ? rawReplyBeforeNormalization.outputBytes
            : null,
          stdoutLineEndingObserved: inspectDecodedStdoutLineEnding(stdoutStr),
          stdoutPreviewHex: previewBuf ? previewBuf.toString('hex') : null,
          stdoutPreviewTruncated: decodedStdoutBytes !== null ? decodedStdoutBytes > this._diagMaxStdoutPreviewBytes : false,
          outputBudgetExceeded: rawReplyBeforeNormalization.outputBudgetExceeded === true,
        };
        if (this._diagJobExitedByJobId.has(rawReplyBeforeNormalization.jobId)) {
          this._diagLateEvents.push({ kind: 'duplicate-job-exited', ...evRecord });
        } else {
          this._diagJobExitedByJobId.set(rawReplyBeforeNormalization.jobId, evRecord);
        }
        const scopeRec = this._diagScopesByScopeId.get(correlatedScopeId ?? rawReplyBeforeNormalization.scopeId);
        if (scopeRec) {
          scopeRec.jobExitedEvent = evRecord;
          scopeRec.overheadPostRecvMs += this._diagRecordOverhead('postRecv', t0);
        } else {
          this._diagRecordOverhead('postRecv', t0);
        }
      } else if (Number.isSafeInteger(rawReplyBeforeNormalization?.reqId)) {
        const reqId = rawReplyBeforeNormalization.reqId;
        const outbound = this._diagOutboundByReqId.get(reqId) ?? null;
        const rec = {
          reqId,
          outboundType: outbound?.type ?? null,
          outboundJobId: outbound?.jobId ?? null,
          sentAtMs: outbound?.sentAtMs ?? null,
          receivedAtMs,
          rttMs: outbound && finiteR2(outbound.sentAtMs) ? receivedAtMs - outbound.sentAtMs : null,
          wireFrameRawBytes,
          wireLineTrimmedBytes,
          rawReplyBeforeNormalization,
        };
        if (this._diagInboundByReqId.has(reqId)) {
          this._diagLateEvents.push({ kind: 'duplicate-reqId-reply', ...rec });
        } else {
          this._diagInboundByReqId.set(reqId, rec);
        }
        if (outbound?.type === 'hello' || outbound?.type === 'set-cleanup-cutoff' || outbound?.type === 'shutdown') {
          this._diagSessionEvents.push(rec);
        }
        const scopeId = outbound?.scopeId ?? correlatedScopeId;
        const scopeRec = scopeId ? this._diagScopesByScopeId.get(scopeId) : null;
        const dt = this._diagRecordOverhead('postRecv', t0);
        if (scopeRec) scopeRec.overheadPostRecvMs += dt;
      } else {
        this._diagLateEvents.push({
          kind: rawReplyBeforeNormalization?.fatal === true ? 'fatal-frame' : 'uncorrelated-frame',
          receivedAtMs,
          wireFrameRawBytes,
          wireLineTrimmedBytes,
          rawReplyBeforeNormalization,
        });
        this._diagRecordOverhead('postRecv', t0);
      }
    } else {
      this._diagRecordOverhead('postRecv', t0);
    }

    // Call unmodified Win32JobBrokerClientV4 / V3 message handling (which triggers normalization).
    return super.handleBrokerMessage(msg);
  }

  sendRpc(payload, opts = {}) {
    const t0 = this.now();
    const reqIdBefore = this.nextReqId;
    const promise = super.sendRpc(payload, opts);
    const reqIdAfter = this.nextReqId;
    if (reqIdAfter === reqIdBefore + 1) {
      const reqId = reqIdAfter;
      if (payload?.type === 'launch') {
        this._diagTotalLaunchRpcs += 1;
      }
      const outboundWireBytes = Buffer.byteLength(JSON.stringify({ reqId, ...payload }) + '\n', 'utf8');
      const jobId = typeof payload?.jobId === 'string' ? payload.jobId : null;
      const scopeId =
        typeof payload?.scopeId === 'string'
          ? payload.scopeId
          : jobId
            ? this._diagScopeIdByJobId.get(jobId) ?? null
            : null;
      if (payload?.type === 'hello' && typeof payload?.sessionId === 'string') {
        this._diagSessionId = payload.sessionId;
      }
      if (this._diagAccountBytes(outboundWireBytes, { scopeId, eventType: `send:${payload?.type ?? 'unknown'}` })) {
        this._diagOutboundByReqId.set(reqId, {
          reqId,
          type: payload?.type ?? null,
          jobId,
          scopeId,
          sentAtMs: t0,
          outboundWireBytes,
        });
      }
      const dt = this._diagRecordOverhead('preSend', t0);
      const scopeRec = scopeId ? this._diagScopesByScopeId.get(scopeId) : null;
      if (scopeRec) scopeRec.overheadPreSendMs += dt;
    } else {
      this._diagRecordOverhead('preSend', t0);
    }
    return promise;
  }

  async launchContainedQuery(opts) {
    if (this._diagEnforceStopGates && this._diagPendingStop !== null) {
      this._diagRejectedPostStopLaunches += 1;
      throw new Error(`TIMING_R2_${this._diagPendingStop.reason}`);
    }
    const scopeId = opts?.scopeId ?? null;
    const scopeRec = {
      scopeId,
      role: opts?.role ?? null,
      generation: opts?.generation ?? null,
      sessionId: this._diagSessionId ?? this.helloAnchor?.sessionId ?? null,
      jobId: null,
      rootPid: null,
      identityToken: null,
      clockDomain: opts?.role === 'parent' ? 'parent_monotonic_ms' : 'worker_monotonic_ms',
      timeOrigin: this.timeOrigin,
      launchReqId: null,
      resumeReqId: null,
      jobExitedEvent: null,
      cleanupCalls: [], // ordered exact log of verifyExited / terminateOwnedTree invocations on this handle
      launchError: null,
      overheadPreSendMs: 0,
      overheadPostRecvMs: 0,
    };
    if (scopeId) {
      this._diagScopesByScopeId.set(scopeId, scopeRec);
      this._diagScopeOrder.push(scopeId);
    }

    const reqIdBeforeLaunch = this.nextReqId;
    let scope;
    try {
      scope = await super.launchContainedQuery(opts);
    } catch (err) {
      scopeRec.launchError = err?.message ?? 'LAUNCH_ERROR';
      throw err;
    }

    // Correlate exact launch/resume reqIds and returned handle identity
    scopeRec.jobId = scope.containerId;
    scopeRec.rootPid = scope.pid;
    scopeRec.identityToken = scope.identityToken;
    scopeRec.sessionId = this._diagSessionId ?? this.helloAnchor?.sessionId ?? null;
    if (scope.containerId && scopeId) {
      this._diagScopeIdByJobId.set(scope.containerId, scopeId);
    }
    for (let r = reqIdBeforeLaunch + 1; r <= this.nextReqId; r++) {
      const ob = this._diagOutboundByReqId.get(r);
      if (ob && (ob.scopeId === scopeId || ob.jobId === scope.containerId)) {
        ob.scopeId = scopeId;
        ob.jobId = scope.containerId;
        if (ob.type === 'launch' && scopeRec.launchReqId === null) scopeRec.launchReqId = r;
        if (ob.type === 'resume' && scopeRec.resumeReqId === null) scopeRec.resumeReqId = r;
      }
    }
    if (this._diagJobExitedByJobId.has(scope.containerId)) {
      scopeRec.jobExitedEvent = this._diagJobExitedByJobId.get(scope.containerId);
    }

    // Wrap handle methods IN PLACE on the returned scope object BEFORE OwnedHostSamplerR2 binds it
    // (preserves binding.scope === scope, exact return values, and exact thrown exceptions).
    const origVerify = scope.verifyExited;
    const origTerminate = scope.terminateOwnedTree;
    const self = this;

    scope.verifyExited = async function diagObservedVerifyExited(callOpts = {}) {
      const tCall = self.now();
      const reqIdBefore = self.nextReqId;
      const promise = origVerify(callOpts);
      const sentReqId = self.nextReqId === reqIdBefore + 1 ? self.nextReqId : null;
      if (sentReqId !== null) {
        const ob = self._diagOutboundByReqId.get(sentReqId);
        if (ob) {
          ob.scopeId = scopeId;
          ob.jobId = scope.containerId;
        }
      }
      const entry = {
        kind: 'verify',
        callIndex: scopeRec.cleanupCalls.length,
        calledAtMs: tCall,
        reqId: sentReqId,
        sentAtMs: sentReqId !== null ? self._diagOutboundByReqId.get(sentReqId)?.sentAtMs ?? tCall : null,
        receivedAtMs: null,
        rttMs: null,
        wireFrameRawBytes: null,
        wireLineTrimmedBytes: null,
        rawReplyBeforeNormalization: null,
        rawMissingOrMalformedFields: [],
        win32Error: null,
        win32ErrorProvenance: WIN32_ERROR_UNAVAILABLE_PROVENANCE,
        derivedProof: null,
        isVerifiedExitProof: false,
        transportError: null,
        activeJobIdsRemainingAfterCall: null,
      };
      scopeRec.cleanupCalls.push(entry);
      try {
        const derivedProof = await promise;
        const inbound = sentReqId !== null ? self._diagInboundByReqId.get(sentReqId) ?? null : null;
        entry.receivedAtMs = inbound?.receivedAtMs ?? self.now();
        entry.rttMs = inbound?.rttMs ?? (entry.sentAtMs !== null ? entry.receivedAtMs - entry.sentAtMs : null);
        entry.wireFrameRawBytes = inbound?.wireFrameRawBytes ?? null;
        entry.wireLineTrimmedBytes = inbound?.wireLineTrimmedBytes ?? null;
        entry.rawReplyBeforeNormalization = inbound ? inbound.rawReplyBeforeNormalization : null;
        entry.derivedProof = cloneRawWireValue(derivedProof);
        entry.isVerifiedExitProof = isVerifiedExitProofR2(derivedProof, {
          now: () => entry.receivedAtMs,
          deadlineAt: callOpts?.deadlineAt ?? self.lockedCleanupDeadlineParentMs,
          cleanupDeadlineEpochMs: callOpts?.cleanupDeadlineEpochMs ?? self.lockedCleanupDeadlineEpochMs,
          timeOrigin: self.timeOrigin,
        });
        entry.activeJobIdsRemainingAfterCall = self.activeJobIds.size;

        if (entry.rawReplyBeforeNormalization !== null) {
          const hasWireErr = hasOwn(entry.rawReplyBeforeNormalization, 'win32Error');
          entry.win32Error = hasWireErr ? entry.rawReplyBeforeNormalization.win32Error : null;
          entry.win32ErrorProvenance = hasWireErr
            ? WIN32_ERROR_EMITTED_PROVENANCE
            : WIN32_ERROR_UNAVAILABLE_PROVENANCE;
          const inspection = inspectRawVerifyReplyR2(entry.rawReplyBeforeNormalization, {
            expectedReqId: sentReqId,
            expectedJobId: scope.containerId,
            capturedWin32Error: entry.win32Error,
            capturedWin32ErrorProvenance: entry.win32ErrorProvenance,
          });
          entry.rawMissingOrMalformedFields = inspection.missingOrMalformedFields;
        } else if (sentReqId !== null) {
          entry.rawMissingOrMalformedFields = ['raw_reply_missing_for_sent_reqId'];
        }
        // After this scope finishes verified owned cleanup cleanly, signal diagnostic stop BEFORE next tick.
        if (entry.isVerifiedExitProof && self._diagPendingStop !== null && self.activeJobIds.size === 0) {
          self._diagScheduleStopSignal();
        }
        return derivedProof;
      } catch (err) {
        entry.receivedAtMs = self.now();
        entry.transportError = err?.message ?? 'VERIFY_ERROR';
        entry.activeJobIdsRemainingAfterCall = self.activeJobIds.size;
        const inbound = sentReqId !== null ? self._diagInboundByReqId.get(sentReqId) ?? null : null;
        if (inbound) {
          entry.wireFrameRawBytes = inbound.wireFrameRawBytes;
          entry.wireLineTrimmedBytes = inbound.wireLineTrimmedBytes;
          entry.rawReplyBeforeNormalization = inbound.rawReplyBeforeNormalization;
        }
        throw err;
      }
    };

    scope.terminateOwnedTree = async function diagObservedTerminateOwnedTree(callOpts = {}) {
      const tCall = self.now();
      const reqIdBefore = self.nextReqId;
      const promise = origTerminate(callOpts);
      const sentReqId = self.nextReqId === reqIdBefore + 1 ? self.nextReqId : null;
      if (sentReqId !== null) {
        const ob = self._diagOutboundByReqId.get(sentReqId);
        if (ob) {
          ob.scopeId = scopeId;
          ob.jobId = scope.containerId;
        }
      }
      const entry = {
        kind: 'terminate',
        callIndex: scopeRec.cleanupCalls.length,
        calledAtMs: tCall,
        reqId: sentReqId,
        sentAtMs: sentReqId !== null ? self._diagOutboundByReqId.get(sentReqId)?.sentAtMs ?? tCall : null,
        receivedAtMs: null,
        rttMs: null,
        wireFrameRawBytes: null,
        wireLineTrimmedBytes: null,
        rawReplyBeforeNormalization: null,
        rawMissingOrMalformedFields: [],
        derivedResult: null,
        transportError: null,
        activeJobIdsRemainingAfterCall: null,
      };
      scopeRec.cleanupCalls.push(entry);
      try {
        const derivedResult = await promise;
        const inbound = sentReqId !== null ? self._diagInboundByReqId.get(sentReqId) ?? null : null;
        entry.receivedAtMs = inbound?.receivedAtMs ?? self.now();
        entry.rttMs = inbound?.rttMs ?? (entry.sentAtMs !== null ? entry.receivedAtMs - entry.sentAtMs : null);
        entry.wireFrameRawBytes = inbound?.wireFrameRawBytes ?? null;
        entry.wireLineTrimmedBytes = inbound?.wireLineTrimmedBytes ?? null;
        entry.rawReplyBeforeNormalization = inbound ? inbound.rawReplyBeforeNormalization : null;
        entry.derivedResult = cloneRawWireValue(derivedResult);
        entry.activeJobIdsRemainingAfterCall = self.activeJobIds.size;
        if (entry.rawReplyBeforeNormalization !== null) {
          const inspection = inspectRawTerminateReplyR2(entry.rawReplyBeforeNormalization, {
            expectedReqId: sentReqId,
            expectedJobId: scope.containerId,
          });
          entry.rawMissingOrMalformedFields = inspection.missingOrMalformedFields;
        } else if (sentReqId !== null) {
          entry.rawMissingOrMalformedFields = ['raw_reply_missing_for_sent_reqId'];
        }
        return derivedResult;
      } catch (err) {
        entry.receivedAtMs = self.now();
        entry.transportError = err?.message ?? 'TERMINATE_ERROR';
        entry.activeJobIdsRemainingAfterCall = self.activeJobIds.size;
        throw err;
      }
    };

    return scope;
  }

  async shutdown(opts = {}) {
    if (this._diagStopTimerId !== null) {
      this.clearTimer(this._diagStopTimerId);
      this._diagStopTimerId = null;
    }
    return super.shutdown(opts);
  }

  /**
   * Produces the complete per-sample telemetry array correlated 1:1 with runStageBPhase1SequentialR2's
   * returned samples, preserving honest direct-vs-derived provenance for every field.
   */
  buildDiagnosticSessionReport({ phase1Result, phases2And3Executed = false } = {}) {
    const samples = Array.isArray(phase1Result?.samples) ? phase1Result.samples : [];
    const sampleTelemetry = [];

    for (let i = 0; i < Math.max(samples.length, this._diagScopeOrder.length); i++) {
      const sample = samples[i] ?? null;
      const scopeId = this._diagScopeOrder[i] ?? null;
      const scopeRec = scopeId ? this._diagScopesByScopeId.get(scopeId) : null;
      const calls = scopeRec?.cleanupCalls ?? [];

      const firstCall = calls[0] ?? null;
      let initialForce = null;
      let initialForceProvenance = 'unavailable_no_cleanup_handle_call_observed';
      let initialForceUncertainty = 'cleanupScope did not invoke verifyExited or terminateOwnedTree on this handle';

      if (firstCall?.kind === 'verify') {
        initialForce = false;
        initialForceProvenance = 'derived_from_first_cleanup_call_verifyExited';
        initialForceUncertainty = null;
      } else if (firstCall?.kind === 'terminate') {
        initialForce = true;
        initialForceProvenance = 'derived_from_first_cleanup_call_terminateOwnedTree';
        initialForceUncertainty = null;
      }

      let initialVerify = null;
      let forcedTerminate = null;
      let postTerminateVerify = null;

      if (initialForce === false) {
        initialVerify = calls[0] ?? null;
        forcedTerminate = calls.find((c, idx) => idx > 0 && c.kind === 'terminate') ?? null;
        if (forcedTerminate) {
          postTerminateVerify =
            calls.find((c) => c.callIndex > forcedTerminate.callIndex && c.kind === 'verify') ?? null;
        }
      } else if (initialForce === true) {
        forcedTerminate = calls[0] ?? null;
        postTerminateVerify = calls.find((c, idx) => idx > 0 && c.kind === 'verify') ?? null;
      }

      const finalReasons = Array.isArray(sample?.reasons) ? [...sample.reasons] : null;
      let derivedPreCleanupReasons = null;
      let preCleanupReasonsProvenance = 'derived_not_directly_exposed_by_unmodified_sampler';
      let preCleanupReasonsUncertainty =
        'Unmodified OwnedHostSamplerR2 does not expose sample.reasons at cleanupScope entry (line 860); post-cleanup resource/freshness/fault reasons could also appear in finalSampleReasons.';
      if (initialForce === false) {
        derivedPreCleanupReasons = [];
        preCleanupReasonsProvenance = 'derived_empty_from_initialForce_false_on_cleanup_entry';
        preCleanupReasonsUncertainty =
          'Derived from verifyExited running before terminateOwnedTree (timing-r2-host-sampler.mjs:860 passes force = sample.reasons.length > 0).';
      } else if (initialForce === true && finalReasons !== null) {
        derivedPreCleanupReasons = finalReasons.filter(
          (r) => r !== 'OWNED_QUERY_TERMINATED' && r !== 'CLEANUP_INCOMPLETE',
        );
        preCleanupReasonsProvenance = 'derived_filtered_from_final_sample_reasons_internal_line860_snapshot_not_exposed';
      }

      let escalated = false;
      let escalationCause = 'NONE';
      let triggeringRawReason = null;
      let triggeringDerivedReason = null;

      if (initialForce === true) {
        escalated = true;
        escalationCause = 'PRE_CLEANUP_FAILURE_FORCE_TRUE';
        triggeringDerivedReason = derivedPreCleanupReasons?.[0] ?? null;
      } else if (initialForce === false && forcedTerminate !== null) {
        escalated = true;
        if (initialVerify?.transportError) {
          escalationCause = 'INITIAL_VERIFY_THREW_OR_TIMED_OUT';
          triggeringDerivedReason = initialVerify.transportError;
        } else {
          escalationCause = 'INITIAL_VERIFY_NON_AFFIRMATIVE';
          triggeringRawReason =
            initialVerify?.rawReplyBeforeNormalization && hasOwn(initialVerify.rawReplyBeforeNormalization, 'reason')
              ? initialVerify.rawReplyBeforeNormalization.reason
              : null;
          triggeringDerivedReason = initialVerify?.derivedProof?.reason ?? null;
        }
      } else if (initialForce === false && initialVerify && (!initialVerify.isVerifiedExitProof || initialVerify.transportError)) {
        escalated = false;
        escalationCause = initialVerify.transportError ? 'INITIAL_VERIFY_THREW_OR_TIMED_OUT' : 'INITIAL_VERIFY_NON_AFFIRMATIVE';
        triggeringRawReason =
          initialVerify.rawReplyBeforeNormalization && hasOwn(initialVerify.rawReplyBeforeNormalization, 'reason')
            ? initialVerify.rawReplyBeforeNormalization.reason
            : null;
        triggeringDerivedReason = initialVerify.transportError ?? initialVerify.derivedProof?.reason ?? null;
      }

      const lastCall = calls.length > 0 ? calls[calls.length - 1] : null;
      const cleanupFailureDerived =
        lastCall?.transportError ??
        (postTerminateVerify && !postTerminateVerify.isVerifiedExitProof
          ? postTerminateVerify.derivedProof?.reason ?? 'POST_TERMINATE_VERIFY_FAILED'
          : !forcedTerminate && initialVerify && !initialVerify.isVerifiedExitProof
            ? initialVerify.derivedProof?.reason ?? 'INITIAL_VERIFY_FAILED'
            : null);

      const rec = {
        schemaVersion: DIAG_PART_A_SCHEMA_VERSION,
        sampleIndex: sample?.sampleIndex ?? i,
        invocationClass: sample?.invocationClass ?? (i === 0 ? 'session_first' : 'session_subsequent'),
        plannedTickOffsetMs: sample?.plannedTickOffsetMs ?? null,
        sessionId: scopeRec?.sessionId ?? this._diagSessionId ?? this.helloAnchor?.sessionId ?? null,
        role: scopeRec?.role ?? null,
        generation: scopeRec?.generation ?? null,
        scopeId: scopeRec?.scopeId ?? null,
        jobId: scopeRec?.jobId ?? null,
        rootPid: scopeRec?.rootPid ?? null,
        identityToken: scopeRec?.identityToken ?? null,
        clockDomain: sample?.clockDomain ?? scopeRec?.clockDomain ?? 'worker_monotonic_ms',
        timeOrigin: this.timeOrigin,
        launchError: scopeRec?.launchError ?? null,
        jobExitedEvent: scopeRec?.jobExitedEvent ?? null,
        initialForce: {
          value: initialForce,
          provenance: initialForceProvenance,
          uncertainty: initialForceUncertainty,
        },
        preCleanupReasons: {
          directPreCleanupReasonsAvailable: false,
          derivedPreCleanupReasons,
          finalSampleReasons: finalReasons,
          provenance: preCleanupReasonsProvenance,
          uncertainty: preCleanupReasonsUncertainty,
        },
        initialVerify,
        forcedEscalation: {
          escalated,
          cause: escalationCause,
          triggeringRawReason,
          triggeringDerivedReason,
        },
        forcedTerminate,
        postTerminateVerify,
        cleanupOutcome: {
          cleanupComplete: sample?.cleanupComplete ?? null,
          cleanupCompleteProvenance: 'direct_from_phase1_sample_record',
          forced: {
            value: calls.some((c) => c.kind === 'terminate'),
            provenance: 'derived_from_terminateOwnedTree_call_count',
          },
          failure: {
            value: cleanupFailureDerived,
            provenance: 'derived_from_handle_errors_and_verify_proof_internal_cleanupScope_return_not_exposed',
          },
          activeJobIdsRemainingAfterScope: lastCall?.activeJobIdsRemainingAfterCall ?? null,
          cleanupCompletedAtMs: sample?.cleanupCompletedAt ?? null,
        },
        sampleOutcome: sample
          ? {
              valid: sample.valid,
              acPower: sample.acPower,
              availableMiB: sample.availableMiB,
              logicalCpus: sample.logicalCpus,
              reasons: [...sample.reasons],
              completeLifecycleMs: sample.completeLifecycleMs,
              completeToCleanupMs: sample.completeToCleanupMs,
            }
          : null,
        instrumentationOverheadMs: {
          capturePreSendTotalMs: scopeRec?.overheadPreSendMs ?? 0,
          capturePostRecvTotalMs: scopeRec?.overheadPostRecvMs ?? 0,
          serializationBytes: null, // populated below
        },
      };
      rec.instrumentationOverheadMs.serializationBytes = Buffer.byteLength(JSON.stringify(rec), 'utf8');
      sampleTelemetry.push(rec);
    }

    const sessionTelemetry = {
      schemaVersion: DIAG_PART_A_SCHEMA_VERSION,
      sessionId: this._diagSessionId ?? this.helloAnchor?.sessionId ?? null,
      brokerPid: this.helloAnchor?.brokerPid ?? null,
      totalOutboundRpcs: this.nextReqId,
      totalLaunchRpcs: this._diagTotalLaunchRpcs,
      capturedBytes: this._diagCapturedBytes,
      maxDiagnosticWireLogBytes: this._diagMaxWireLogBytes,
      diagnosticBudgetExceeded: this._diagBudgetExceeded,
      diagnosticBudgetFault: this._diagBudgetFault,
      droppedEventsCount: this._diagDroppedEventsCount,
      diagnosticStop: this._diagPendingStop
        ? {
            ...this._diagPendingStop,
            signaled: this._diagStopSignaled,
            rejectedPostStopLaunches: this._diagRejectedPostStopLaunches,
          }
        : null,
      powerViolations: [...this._diagPowerViolations],
      malformedFrames: [...this._diagMalformedFrames],
      lateOrUncorrelatedEvents: [...this._diagLateEvents],
      sessionControlReplies: [...this._diagSessionEvents],
      instrumentationOverheadTotalMs: {
        capturePreSendTotalMs: this._diagPreSendOverheadTotalMs,
        capturePostRecvTotalMs: this._diagPostRecvOverheadTotalMs,
      },
      timingsAreDiagnosticOnlyNotPerformanceAcceptanceEvidence: true,
    };

    const classification = classifyPartADiagnosticSessionR2({
      phase1Result,
      sampleTelemetry,
      sessionTelemetry,
      phases2And3Executed,
    });

    return {
      schemaVersion: DIAG_PART_A_SCHEMA_VERSION,
      sessionTelemetry,
      sampleTelemetry,
      classification,
    };
  }
}

/**
 * Strictly non-speculative 8-class outcome classifier.
 *
 * Precedence (highest -> lowest):
 * 1. INVALID_OR_INCOMPLETE_DIAGNOSTIC (overrides EVERYTHING: budget fault, malformed frame,
 *    protocol fault, unresolved containers, missing telemetry, raw schema/identity mismatch,
 *    win32Error honesty violation, post-terminate cleanup failure, >30 samples, phases 2/3 run)
 * 2. PRE_CLEANUP_OR_INVALID_SAMPLE_BEFORE_VERIFY (initialForce === true)
 * 3. H3_JOB_QUERY_FAILED_OBSERVED / H2_NON_ROOT_PROCESS_OBSERVED /
 *    H1_COMPATIBLE_ROOT_ONLY_SNAPSHOT / OTHER_NON_AFFIRMATIVE_INITIAL_VERIFY
 * 4. HOST_POWER_OVERLAP_OR_WATCHDOG_STOP
 * 5. INCONCLUSIVE_NO_RECURRENCE_IN_30_SAMPLES
 */
export function classifyPartADiagnosticSessionR2({
  phase1Result,
  sampleTelemetry,
  sessionTelemetry,
  phases2And3Executed = false,
} = {}) {
  const invalidReasons = [];
  const addInvalid = (reason) => {
    if (!invalidReasons.includes(reason)) invalidReasons.push(reason);
  };

  if (phases2And3Executed === true) addInvalid('PHASES_2_OR_3_FORBIDDEN');
  if (!phase1Result || typeof phase1Result !== 'object') addInvalid('PHASE1_RESULT_MISSING');
  if (!sessionTelemetry || typeof sessionTelemetry !== 'object') addInvalid('SESSION_TELEMETRY_MISSING');
  if (!Array.isArray(sampleTelemetry)) addInvalid('SAMPLE_TELEMETRY_MISSING');

  if (sessionTelemetry?.diagnosticBudgetExceeded === true) addInvalid('DIAGNOSTIC_WIRE_LOG_BUDGET_EXCEEDED');
  if (Array.isArray(sessionTelemetry?.malformedFrames) && sessionTelemetry.malformedFrames.length > 0) {
    addInvalid('MALFORMED_CONTROL_FRAME_OBSERVED');
  }
  if (phase1Result?.brokerShutdown?.protocolFault) {
    addInvalid(`BROKER_PROTOCOL_FAULT:${phase1Result.brokerShutdown.protocolFault.reason ?? 'UNKNOWN'}`);
  }
  if ((phase1Result?.unresolvedContainers ?? 0) > 0) {
    addInvalid(`UNRESOLVED_CONTAINERS:${phase1Result.unresolvedContainers}`);
  }
  if (phase1Result?.hostGateBlocked !== true) {
    if (phase1Result?.cleanupProof?.cleanupComplete !== true) addInvalid('PHASE_CLEANUP_INCOMPLETE');
    if (phase1Result?.brokerShutdown?.cleanupComplete !== true) addInvalid('BROKER_SHUTDOWN_CLEANUP_INCOMPLETE');
  }
  if ((phase1Result?.completedCount ?? 0) > 30) addInvalid('EXCEEDED_MAX_30_SAMPLES');
  if (Array.isArray(phase1Result?.samples) && Array.isArray(sampleTelemetry) && sampleTelemetry.length < phase1Result.samples.length) {
    addInvalid('SAMPLE_TELEMETRY_COUNT_SHORTFALL');
  }

  // Validate raw schema, reqId/jobId identity correlation, and win32Error honesty on EVERY executed sample
  // BEFORE any H1/H2/H3 interpretation!
  let preCleanupTriggerSample = null;
  let initialVerifyFailureSample = null;

  if (Array.isArray(sampleTelemetry)) {
    for (const st of sampleTelemetry) {
      if (!st || typeof st !== 'object') {
        addInvalid('NULL_SAMPLE_TELEMETRY_ENTRY');
        continue;
      }
      const executed = st.sampleOutcome !== null;
      if (executed && !st.launchError) {
        if (!st.scopeId || !st.jobId || !Number.isSafeInteger(st.rootPid) || !st.identityToken || !st.role || !st.generation) {
          addInvalid(`MISSING_SAMPLE_IDENTITY:sample${st.sampleIndex}`);
        }
        if (st.initialForce?.value === null) {
          addInvalid(`UNOBSERVED_CLEANUP_SEQUENCE:sample${st.sampleIndex}`);
        }
      }
      if (st.initialVerify) {
        if (st.initialVerify.transportError) {
          addInvalid(`INITIAL_VERIFY_TRANSPORT_ERROR:sample${st.sampleIndex}:${st.initialVerify.transportError}`);
        } else {
          const insp = inspectRawVerifyReplyR2(st.initialVerify.rawReplyBeforeNormalization, {
            expectedReqId: st.initialVerify.reqId,
            expectedJobId: st.jobId,
            capturedWin32Error: st.initialVerify.win32Error,
            capturedWin32ErrorProvenance: st.initialVerify.win32ErrorProvenance,
          });
          if (!insp.identityValid) addInvalid(`INITIAL_VERIFY_IDENTITY_MISMATCH:sample${st.sampleIndex}`);
          if (!insp.win32ErrorHonest) addInvalid(`INITIAL_VERIFY_WIN32_ERROR_DISHONEST:sample${st.sampleIndex}`);
          if (!insp.schemaValid) {
            addInvalid(`INITIAL_VERIFY_RAW_SCHEMA_INVALID:sample${st.sampleIndex}:${insp.missingOrMalformedFields.join(',')}`);
          }
        }
      }
      if (st.forcedTerminate) {
        if (st.forcedTerminate.transportError) {
          addInvalid(`FORCED_TERMINATE_TRANSPORT_ERROR:sample${st.sampleIndex}:${st.forcedTerminate.transportError}`);
        } else {
          const insp = inspectRawTerminateReplyR2(st.forcedTerminate.rawReplyBeforeNormalization, {
            expectedReqId: st.forcedTerminate.reqId,
            expectedJobId: st.jobId,
          });
          if (!insp.identityValid || !insp.schemaValid) {
            addInvalid(`FORCED_TERMINATE_RAW_SCHEMA_INVALID:sample${st.sampleIndex}:${insp.missingOrMalformedFields.join(',')}`);
          }
        }
        if (!st.postTerminateVerify) {
          addInvalid(`POST_TERMINATE_VERIFY_MISSING:sample${st.sampleIndex}`);
        }
      }
      if (st.postTerminateVerify) {
        if (st.postTerminateVerify.transportError) {
          addInvalid(`POST_TERMINATE_VERIFY_TRANSPORT_ERROR:sample${st.sampleIndex}:${st.postTerminateVerify.transportError}`);
        } else {
          const insp = inspectRawVerifyReplyR2(st.postTerminateVerify.rawReplyBeforeNormalization, {
            expectedReqId: st.postTerminateVerify.reqId,
            expectedJobId: st.jobId,
            capturedWin32Error: st.postTerminateVerify.win32Error,
            capturedWin32ErrorProvenance: st.postTerminateVerify.win32ErrorProvenance,
          });
          if (!insp.identityValid || !insp.win32ErrorHonest || !insp.schemaValid) {
            addInvalid(`POST_TERMINATE_VERIFY_RAW_SCHEMA_INVALID:sample${st.sampleIndex}:${insp.missingOrMalformedFields.join(',')}`);
          }
          if (!st.postTerminateVerify.isVerifiedExitProof) {
            addInvalid(`POST_TERMINATE_CLEANUP_NOT_VERIFIED:sample${st.sampleIndex}`);
          }
        }
      }
      if (st.sampleOutcome && st.cleanupOutcome?.cleanupComplete !== true) {
        addInvalid(`SAMPLE_CLEANUP_INCOMPLETE:sample${st.sampleIndex}`);
      }

      if (st.initialForce?.value === true && !preCleanupTriggerSample) {
        preCleanupTriggerSample = st;
      } else if (
        st.initialForce?.value === false &&
        st.initialVerify &&
        !st.initialVerify.isVerifiedExitProof &&
        !initialVerifyFailureSample
      ) {
        initialVerifyFailureSample = st;
      }
    }
  }

  const baseFlags = {
    provesSpontaneousDrain: false,
    claimsV7FailureVanished: false,
    stageBPassed: false,
    performanceAcceptanceEvidence: false,
    prescribesSpeculativeFix: false,
  };

  // Precedence 1: INVALID_OR_INCOMPLETE_DIAGNOSTIC
  if (invalidReasons.length > 0) {
    return {
      ...baseFlags,
      classification: 'INVALID_OR_INCOMPLETE_DIAGNOSTIC',
      triggerSampleIndex: initialVerifyFailureSample?.sampleIndex ?? preCleanupTriggerSample?.sampleIndex ?? null,
      invalidReasons,
      interpretiveLimit: 'Diagnostic telemetry or cleanup proof is invalid or incomplete; no root-cause inference permitted.',
    };
  }

  // Precedence 2: PRE_CLEANUP_OR_INVALID_SAMPLE_BEFORE_VERIFY
  if (preCleanupTriggerSample) {
    return {
      ...baseFlags,
      classification: 'PRE_CLEANUP_OR_INVALID_SAMPLE_BEFORE_VERIFY',
      triggerSampleIndex: preCleanupTriggerSample.sampleIndex,
      preCleanupReasons: preCleanupTriggerSample.preCleanupReasons,
      interpretiveLimit:
        'Sample entered cleanup with initialForce===true (failed before initial verify); distinct from V7 sample 5.',
    };
  }

  // Strict diagnostic AC Online gate check: any non-Online sample (acPower === false Offline OR acPower === null Unknown)
  // violates the diagnostic packet's explicit AC Online prerequisite and MUST NEVER classify as clean non-recurrence.
  const firstNonOnlineSample = Array.isArray(phase1Result?.samples)
    ? phase1Result.samples.find((s) => s && s.acPower !== true) ?? null
    : null;
  const sessionPowerViolation =
    sessionTelemetry?.diagnosticStop?.triggerKind === 'power'
      ? sessionTelemetry.diagnosticStop
      : Array.isArray(sessionTelemetry?.powerViolations) && sessionTelemetry.powerViolations.length > 0
        ? sessionTelemetry.powerViolations[0]
        : null;
  if (sessionPowerViolation || firstNonOnlineSample) {
    const observedAcPower =
      firstNonOnlineSample !== null
        ? firstNonOnlineSample.acPower
        : sessionPowerViolation?.observedAcPower ?? null;
    const powerReason =
      sessionPowerViolation?.reason ??
      (observedAcPower === false ? 'DIAGNOSTIC_POWER_OFFLINE' : 'DIAGNOSTIC_POWER_UNKNOWN');
    return {
      ...baseFlags,
      classification: 'HOST_POWER_OVERLAP_OR_WATCHDOG_STOP',
      triggerSampleIndex: firstNonOnlineSample?.sampleIndex ?? null,
      abortedReason: powerReason,
      diagnosticPowerGateViolation: {
        reason: powerReason,
        observedAcPower,
        sampleIndex: firstNonOnlineSample?.sampleIndex ?? null,
        overlappingNonAffirmativeInitialVerify: initialVerifyFailureSample !== null,
      },
      interpretiveLimit:
        'Diagnostic AC Online prerequisite violated (acPower was Offline or Unknown); stopped without claiming clean non-recurrence or root cause.',
    };
  }

  // Precedence 3: Non-affirmative initial verify (AFTER raw schema, identity, cleanup & AC Online checks passed!)
  if (initialVerifyFailureSample) {
    const raw = initialVerifyFailureSample.initialVerify.rawReplyBeforeNormalization;
    const rootPid = initialVerifyFailureSample.rootPid;

    if (raw.reason === 'JOB_QUERY_FAILED' && raw.verified === false && raw.descendantsChecked === false) {
      return {
        ...baseFlags,
        classification: 'H3_JOB_QUERY_FAILED_OBSERVED',
        triggerSampleIndex: initialVerifyFailureSample.sampleIndex,
        win32Error: initialVerifyFailureSample.initialVerify.win32Error,
        win32ErrorProvenance: initialVerifyFailureSample.initialVerify.win32ErrorProvenance,
        interpretiveLimit:
          'Confirms QueryJobPids failed on initial verify; win32Error is null (unavailable_in_frozen_broker_v4_wire) under frozen Broker V4.',
      };
    }

    if (
      raw.ok === true &&
      raw.exited === false &&
      raw.verified === true &&
      raw.descendantsChecked === true &&
      raw.reason === 'OWNED_TREE_REMAINS'
    ) {
      if (
        raw.rootExited === true &&
        raw.assignedCount === 1 &&
        Array.isArray(raw.remainingPids) &&
        raw.remainingPids.length === 1 &&
        raw.remainingPids[0] === rootPid
      ) {
        return {
          ...baseFlags,
          classification: 'H1_COMPATIBLE_ROOT_ONLY_SNAPSHOT',
          triggerSampleIndex: initialVerifyFailureSample.sampleIndex,
          observedRootPid: rootPid,
          observedRemainingPids: [...raw.remainingPids],
          interpretiveLimit:
            'Establishes ONLY that the already-signaled root PID was still reported in JobObjectBasicProcessIdList at initial verify. Because existing forced cleanup immediately executed terminate, this snapshot does NOT prove spontaneous drain without termination.',
        };
      }
      if (
        (Number.isSafeInteger(raw.assignedCount) && raw.assignedCount > 1) ||
        (Array.isArray(raw.remainingPids) && raw.remainingPids.some((p) => p !== rootPid))
      ) {
        return {
          ...baseFlags,
          classification: 'H2_NON_ROOT_PROCESS_OBSERVED',
          triggerSampleIndex: initialVerifyFailureSample.sampleIndex,
          observedRootPid: rootPid,
          observedNonRootPids: raw.remainingPids.filter((p) => p !== rootPid),
          observedAssignedCount: raw.assignedCount,
          interpretiveLimit:
            'Records exact non-root PID(s) assigned to the Job Object at initial verify without speculating on process identity.',
        };
      }
    }

    return {
      ...baseFlags,
      classification: 'OTHER_NON_AFFIRMATIVE_INITIAL_VERIFY',
      triggerSampleIndex: initialVerifyFailureSample.sampleIndex,
      observedRawReason: raw.reason ?? null,
      observedRootExited: raw.rootExited,
      observedAssignedCount: hasOwn(raw, 'assignedCount') ? raw.assignedCount : null,
      observedRemainingPids: [...raw.remainingPids],
      interpretiveLimit:
        'Non-affirmative initial verify with valid schema/identity that does not match H1-compatible, H2, or H3; preserved verbatim for review.',
    };
  }

  // Precedence 4: HOST_POWER_OVERLAP_OR_WATCHDOG_STOP
  if (
    phase1Result.hostGateBlocked === true ||
    (phase1Result.overlaps ?? 0) > 0 ||
    phase1Result.abortedReason !== null
  ) {
    return {
      ...baseFlags,
      classification: 'HOST_POWER_OVERLAP_OR_WATCHDOG_STOP',
      triggerSampleIndex: null,
      abortedReason: phase1Result.abortedReason ?? (phase1Result.hostGateBlocked ? 'HOST_GATE_BLOCKED' : null),
      interpretiveLimit: 'Stopped by host/power/overlap/watchdog gate prior to any recurrence; inconclusive for V7 root cause.',
    };
  }

  // Precedence 5: INCONCLUSIVE_NO_RECURRENCE_IN_30_SAMPLES (requires ALL 30 samples valid, cleanupComplete, AND acPower === true!)
  if (
    phase1Result.completedCount === 30 &&
    Array.isArray(phase1Result.samples) &&
    phase1Result.samples.length === 30 &&
    phase1Result.samples.every((s) => s.valid === true && s.cleanupComplete === true && s.acPower === true)
  ) {
    return {
      ...baseFlags,
      classification: 'INCONCLUSIVE_NO_RECURRENCE_IN_30_SAMPLES',
      triggerSampleIndex: null,
      completedCleanSamples: 30,
      interpretiveLimit:
        '30/30 samples completed with AC Online, affirmative initial verify, and zero forced escalations. Strictly INCONCLUSIVE for V7 sample-5 root cause; NOT evidence that the V7 failure vanished, NOT Stage B pass, and NOT performance acceptance evidence.',
    };
  }

  return {
    ...baseFlags,
    classification: 'INVALID_OR_INCOMPLETE_DIAGNOSTIC',
    triggerSampleIndex: null,
    invalidReasons: [`UNEXPECTED_SESSION_TERMINATION:completed=${phase1Result.completedCount}`],
    interpretiveLimit: 'Session ended without reaching 30 clean samples or a classified abort condition.',
  };
}

/**
 * Diagnostic-level Phase-1 driver wrapping unmodified runStageBPhase1SequentialR2 with an
 * AbortController + write-once immutable 5000ms sharedCleanupDeadlineAt integrated with
 * DiagnosticWireCapturingBrokerClientV4's strict AC Online and capture-budget stop gates.
 *
 * Preserves existing required owned cleanup and never cancels verification/shutdown RPCs
 * needed to close ownership.
 */
export async function runDiagnosticPartAPhase1R2({
  receipt,
  helperBinarySha256,
  createObserverClient,
  readMemory,
  now,
  timeOrigin,
  setTimer,
  clearTimer,
  samplerKind = 'stageB',
  phaseWatchdogMs = 60000,
  maxDiagnosticWireLogBytes = DEFAULT_MAX_DIAG_WIRE_LOG_BYTES,
  externalAbortSignal = null,
} = {}) {
  const abortController = new AbortController();
  let lockedCleanupCutoffAt = null;
  let diagnosticStopTrigger = null;

  const lockCutoffAndAbort = (triggerInfo) => {
    if (diagnosticStopTrigger === null && triggerInfo) {
      diagnosticStopTrigger = triggerInfo;
    }
    if (lockedCleanupCutoffAt === null) {
      lockedCleanupCutoffAt = now() + 5000;
    }
    if (!abortController.signal.aborted) {
      abortController.abort();
    }
  };

  if (externalAbortSignal) {
    if (externalAbortSignal.aborted) {
      lockCutoffAndAbort({ reason: 'EXTERNAL_ABORT', triggerKind: 'external', atMs: now() });
    } else if (typeof externalAbortSignal.addEventListener === 'function') {
      externalAbortSignal.addEventListener(
        'abort',
        () => lockCutoffAndAbort({ reason: 'EXTERNAL_ABORT', triggerKind: 'external', atMs: now() }),
        { once: true },
      );
    }
  }

  let observerClient = null;
  const phase1Result = await runStageBPhase1SequentialR2({
    receipt,
    helperBinarySha256,
    samplerKind,
    readMemory,
    now,
    timeOrigin,
    setTimer,
    clearTimer,
    phaseWatchdogMs,
    abortSignal: abortController.signal,
    sharedCleanupDeadlineAt: () => lockedCleanupCutoffAt,
    createBrokerClient: ({ mode, receipt: brokerReceipt, expectedHelperBinarySha256 }) => {
      observerClient = createObserverClient({
        mode,
        receipt: brokerReceipt,
        expectedHelperBinarySha256,
        maxDiagnosticWireLogBytes,
        onDiagnosticStop: lockCutoffAndAbort,
        now,
        timeOrigin,
        setTimer,
        clearTimer,
      });
      return observerClient;
    },
  });

  const diagnosticReport = observerClient
    ? observerClient.buildDiagnosticSessionReport({ phase1Result, phases2And3Executed: false })
    : null;

  return {
    phase1Result,
    observerClient,
    diagnosticReport,
    diagnosticStopTrigger,
    lockedCleanupCutoffAt,
  };
}
