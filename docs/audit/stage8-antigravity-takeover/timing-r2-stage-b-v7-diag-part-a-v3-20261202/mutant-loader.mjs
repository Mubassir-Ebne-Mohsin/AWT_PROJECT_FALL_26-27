/**
 * In-memory ESM loader hook for Part A v3 assertion-mutation verification (11 runtime mutations).
 * Never edits any file on disk; activates only when DIAG_PART_A_MUTATION is set.
 */
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const MUTATIONS = {
  DPM1_MEASURE_RECONSTRUCTED_JSON_BYTES: {
    targetFile: 'timing-r2-diag-part-a-observer.mjs',
    find: 'wireLineTrimmedBytes,\n          wireLineEnding:',
    replace: "wireLineTrimmedBytes: Buffer.byteLength(JSON.stringify(parsed), 'utf8'),\n          wireLineEnding:",
  },
  DPM2_CAPTURE_AFTER_NORMALIZATION: {
    targetFile: 'timing-r2-diag-part-a-observer.mjs',
    find: 'entry.rawReplyBeforeNormalization = inbound ? inbound.rawReplyBeforeNormalization : null;',
    replace: 'entry.rawReplyBeforeNormalization = cloneRawWireValue(derivedProof);',
  },
  DPM3_COERCE_MISSING_WIN32_ERROR_TO_ZERO: {
    targetFile: 'timing-r2-diag-part-a-observer.mjs',
    find: 'entry.win32Error = hasWireErr ? entry.rawReplyBeforeNormalization.win32Error : null;',
    replace: 'entry.win32Error = hasWireErr ? entry.rawReplyBeforeNormalization.win32Error : 0;',
  },
  DPM4_H1_PRECEDES_IDENTITY_CHECK: {
    targetFile: 'timing-r2-diag-part-a-observer.mjs',
    find: "if (!insp.identityValid) addInvalid(`INITIAL_VERIFY_IDENTITY_MISMATCH:sample${st.sampleIndex}`);",
    replace: 'if (!insp.identityValid) { /* mutated: ignore identity mismatch */ }',
  },
  DPM5_30_CLEAN_SAMPLES_CLAIMS_VANISHED: {
    targetFile: 'timing-r2-diag-part-a-observer.mjs',
    find: "classification: 'INCONCLUSIVE_NO_RECURRENCE_IN_30_SAMPLES',",
    replace: "classification: 'INCONCLUSIVE_NO_RECURRENCE_IN_30_SAMPLES', claimsV7FailureVanished: true,",
  },
  DPM6_SILENT_TRUNCATE_ON_BYTE_CAP: {
    targetFile: 'timing-r2-diag-part-a-observer.mjs',
    find: 'this._diagBudgetExceeded = true;',
    replace: '/* mutated: silent drop without failing closed */',
  },
  DPM7_SKIP_ONE_SHOT_MARKER_CHECK: {
    targetFile: 'timing-feasibility-r2-stage-b-v7-diag-part-a.mjs',
    find: "ensureR2(!existsFn(resolvedMarker), 'DIAG_PART_A_ONE_SHOT_ALREADY_USED');",
    replace: '/* mutated: allow rerun over existing marker */',
  },
  DPM8_ALLOW_PART_B_DRAIN_PACKET: {
    targetFile: 'timing-feasibility-r2-stage-b-v7-diag-part-a.mjs',
    find: "ensureR2(packet?.authorization?.partBDrainIncluded === false, 'DIAG_PART_A_PART_B_DRAIN_FORBIDDEN');",
    replace: '/* mutated: allow Part B drain in diagnostic packet */',
  },
  DPM9_ALLOW_UNKNOWN_POWER_INCONCLUSIVE: {
    targetFile: 'timing-r2-diag-part-a-observer.mjs',
    find: 'if (sessionPowerViolation || firstNonOnlineSample) {',
    replace: 'if (false && (sessionPowerViolation || firstNonOnlineSample)) {',
    find2: 'phase1Result.samples.every((s) => s.valid === true && s.cleanupComplete === true && s.acPower === true)',
    replace2: 'phase1Result.samples.every((s) => s.valid === true && s.cleanupComplete === true)',
  },
  DPM10_SKIP_POWER_STOP_GATE: {
    targetFile: 'timing-r2-diag-part-a-observer.mjs',
    find: "        this._diagLatchStop({\n          reason: powerReason,\n          triggerKind: 'power',\n          scopeId: correlatedScopeId ?? rawReplyBeforeNormalization.scopeId ?? null,\n          jobId: rawReplyBeforeNormalization.jobId,\n          observedAcPower: parsedPower.acPower,\n        });",
    replace: '        /* mutated: do not stop sampling on non-Online AC power */',
  },
  DPM11_SKIP_BUDGET_STOP_GATE: {
    targetFile: 'timing-r2-diag-part-a-observer.mjs',
    find: "        this._diagLatchStop({\n          reason: 'DIAGNOSTIC_WIRE_LOG_BUDGET_EXCEEDED',\n          triggerKind: 'budget',\n          scopeId,\n          jobId: null,\n          observedAcPower: null,\n        });",
    replace: '        /* mutated: do not stop sampling after capture-budget breach */',
  },
};

export async function load(url, context, nextLoad) {
  const mutId = process.env.DIAG_PART_A_MUTATION;
  const spec = mutId ? MUTATIONS[mutId] : null;
  if (spec && url.startsWith('file://') && url.endsWith(`/${spec.targetFile}`)) {
    const filePath = fileURLToPath(url);
    const original = fs.readFileSync(filePath, 'utf8');
    if (!original.includes(spec.find)) {
      throw new Error(`MUTATION_TARGET_NOT_FOUND:${mutId}`);
    }
    let mutated = original.replace(spec.find, spec.replace);
    if (spec.find2) {
      if (!mutated.includes(spec.find2)) throw new Error(`MUTATION_TARGET_NOT_FOUND:${mutId}:2`);
      mutated = mutated.replace(spec.find2, spec.replace2);
    }
    return { format: 'module', shortCircuit: true, source: mutated };
  }
  return nextLoad(url, context);
}
