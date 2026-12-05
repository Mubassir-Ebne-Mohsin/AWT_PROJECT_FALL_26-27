import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const MUTANT = process.env.SF_R2_MUTANT || '';

export async function load(url, context, nextLoad) {
  if (!MUTANT || !url.startsWith('file:')) return nextLoad(url, context);
  const filePath = fileURLToPath(url).replace(/\\/g, '/');

  const patch = (targetSuffix, find, replace) => {
    if (!filePath.endsWith(targetSuffix)) return null;
    const src = fs.readFileSync(fileURLToPath(url), 'utf8');
    if (!src.includes(find)) throw new Error(`MUTANT_TARGET_NOT_FOUND:${MUTANT}:${targetSuffix}`);
    return { format: 'module', shortCircuit: true, source: src.replace(find, replace) };
  };

  let patched = null;
  if (MUTANT === 'M1_PARSER_ACCEPTS_NONEMPTY_STDERR') {
    patched = patch(
      'calibration/region-lab/lib/timing-r2-core.mjs',
      "if (stderr.length > 0) {\n    return { ok: false, acPower: null, reason: 'HOST_QUERY_NONEMPTY_STDERR' };\n  }",
      'if (false && stderr.length > 0) { return { ok: false, acPower: null, reason: "DISABLED" }; }',
    );
  } else if (MUTANT === 'M2_PARSER_ACCEPTS_LOWERCASE_MALFORMED') {
    patched = patch(
      'calibration/region-lab/lib/timing-r2-core.mjs',
      "if (token === 'Online') return { ok: true, acPower: true, reason: null };",
      "if (/^online$/i.test(token.trim())) return { ok: true, acPower: true, reason: null };",
    );
  } else if (MUTANT === 'M3_UNKNOWN_POWER_AFTER_READABLE_ALLOWED') {
    patched = patch(
      'calibration/region-lab/lib/timing-r2-core.mjs',
      'if (host?.acPower === false || (preflightPower === true && host?.acPower !== true)) {',
      'if (host?.acPower === false) {',
    );
  } else if (MUTANT === 'M4_STAGE_C_AUTH_BYPASS') {
    patched = patch(
      'calibration/region-lab/lib/timing-r2-core.mjs',
      'receipt.stageCPhysicalMeasurementAuthorized === true &&',
      'true &&',
    );
  } else if (MUTANT === 'M5_ALLOW_R1_PROPOSAL_REUSE') {
    patched = patch(
      'calibration/region-lab/lib/timing-r2-package-binding.mjs',
      "ensureR2(receipt?.proposalSha256 !== FORBIDDEN_R1_PROPOSAL_SHA, 'R1_RECEIPT_REUSE_FORBIDDEN');",
      '// mutant disabled R1 reuse check',
    );
  } else if (MUTANT === 'M6_ALLOW_V2_BROKER_REUSE') {
    patched = patch(
      'calibration/region-lab/lib/timing-r2-package-binding.mjs',
      'receipt.brokerV3BinarySha256 !== FORBIDDEN_V2_BROKER_SHA,',
      'true,',
    );
  } else if (MUTANT === 'M7_SUBPHASE_MONOTONICITY_DISABLED') {
    patched = patch(
      'calibration/region-lab/lib/timing-r2-host-sampler.mjs',
      'if (i > 0 && ordered[i] < ordered[i - 1]) return false;',
      'if (false && i > 0 && ordered[i] < ordered[i - 1]) return false;',
    );
  } else if (MUTANT === 'M8_R1_WEAK_EXIT_PROOF_ACCEPTS_UNVERIFIED') {
    patched = patch(
      'calibration/region-lab/lib/timing-r2-host-sampler.mjs',
      'if (proof.verified !== true) return false;',
      'if (false && proof.verified !== true) return false;',
    );
  } else if (MUTANT === 'M9_R1_EXIT_PROOF_IGNORES_ROOT_AND_DESCENDANTS') {
    patched = patch(
      'calibration/region-lab/lib/timing-r2-host-sampler.mjs',
      'if (proof.rootExited !== true) return false;\n  if (proof.descendantsChecked !== true) return false;',
      '// mutant dropped rootExited/descendantsChecked',
    );
  } else if (MUTANT === 'M10_R2_ACCEPT_PRE_EXECUTION_BOUND_FALSE') {
    patched = patch(
      'calibration/region-lab/lib/timing-r2-host-sampler.mjs',
      "if (scope.preExecutionBound !== true) return { ok: false, reason: 'OWNED_QUERY_NOT_PRE_EXECUTION_BOUND' };",
      '// mutant disabled preExecutionBound check',
    );
  } else if (MUTANT === 'M11_R2_ACCEPT_WORKER_TERMINATION_FALSE') {
    patched = patch(
      'calibration/region-lab/lib/timing-r2-host-sampler.mjs',
      "if (scope.survivesWorkerTermination !== true) {\n      return { ok: false, reason: 'OWNED_QUERY_NOT_WORKER_SURVIVING' };\n    }",
      '// mutant disabled survivesWorkerTermination check',
    );
  } else if (MUTANT === 'M12_R3_UNBOUNDED_LAUNCH_NO_DEADLINE') {
    patched = patch(
      'calibration/region-lab/lib/timing-r2-host-sampler.mjs',
      'const launchOutcome = await this.boundedUntil(',
      'const launchOutcome = { value: await (',
    );
    if (patched) {
      patched.source = patched.source.replace(
        "            launchDeadline,\n            'HOST_LAUNCH_TIMEOUT',\n            this.closeDeadlineEpochMs,\n          );",
        '          ) };',
      );
    }
  } else if (MUTANT === 'M13_R3_SECOND_CLOSE_RENEWS_CUTOFF') {
    patched = patch(
      'calibration/region-lab/lib/timing-r2-host-sampler.mjs',
      'if (this.closeDeadline !== null) {',
      'if (false && this.closeDeadline !== null) {',
    );
  } else if (MUTANT === 'M14_R3_DROP_CUTOFF_OPTS_ON_TERMINATE_VERIFY') {
    patched = patch(
      'calibration/region-lab/lib/timing-r2-host-sampler.mjs',
      'if (forced) await scope.terminateOwnedTree(callOpts());',
      'if (forced) await scope.terminateOwnedTree(undefined);',
    );
  } else if (MUTANT === 'M15_R1V2_OPTIONAL_ROLE_GENERATION') {
    patched = patch(
      'calibration/region-lab/lib/timing-r2-host-sampler.mjs',
      "if (typeof scope.role !== 'string' || scope.role !== this.role) {",
      'if (scope.role !== undefined && scope.role !== this.role) {',
    );
  } else if (MUTANT === 'M16_R1V2_OPTIONAL_CONTAINER_TOKEN') {
    patched = patch(
      'calibration/region-lab/lib/timing-r2-host-sampler.mjs',
      "if (typeof scope.containerId !== 'string' || !/^[a-zA-Z0-9_.:-]{1,120}$/.test(scope.containerId)) {",
      "if (scope.containerId !== undefined && typeof scope.containerId !== 'string') {",
    );
  } else if (MUTANT === 'M17_R1V2_SKIP_STABLE_BINDING_CHECK') {
    patched = patch(
      'calibration/region-lab/lib/timing-r2-host-sampler.mjs',
      'const exited = proofInTime && bindingValid && isVerifiedExitProofR2(result.value, proofOpts());',
      'const exited = proofInTime && isVerifiedExitProofR2(result.value, proofOpts());',
    );
  } else if (MUTANT === 'M18_R2V2_SKIP_DYNAMIC_IMPORT_CLOSURE') {
    patched = patch(
      'calibration/region-lab/lib/timing-r2-harness.mjs',
      'for (const re of [staticImportRe, dynamicImportRe]) {',
      'for (const re of [staticImportRe]) {',
    );
  }

  return patched ?? nextLoad(url, context);
}
