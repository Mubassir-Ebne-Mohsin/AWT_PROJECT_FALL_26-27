import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const MUTANT = process.env.SF_STAGE_B_MUTANT || '';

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
  if (MUTANT === 'SB1_BROKER_CLIENT_SKIPS_PRE_RESUME_ROLLBACK') {
    patched = patch(
      'calibration/region-lab/lib/timing-r2-win32-broker-client-v3.mjs',
      "await rollbackSuspended(err?.message?.replace(/^TIMING_R2_/, '') || 'PRE_RESUME_REJECTED');",
      '// mutant skipped rollback and continued to resume',
    );
  } else if (MUTANT === 'SB2_BROKER_CLIENT_DISABLES_4096B_FRAMING_CAP') {
    patched = patch(
      'calibration/region-lab/lib/timing-r2-win32-broker-client-v3.mjs',
      'if (this.rxBuf.length + rem.length > MAX_CONTROL_LINE_BYTES_V3) {',
      'if (false && this.rxBuf.length + rem.length > MAX_CONTROL_LINE_BYTES_V3) {',
    );
  } else if (MUTANT === 'SB3_BUILD_ALLOWS_OVERWRITING_EXISTING_BINARY') {
    patched = patch(
      'calibration/region-lab/lib/timing-r2-stage-b-runner.mjs',
      "ensureR2(!existsFn(outFull), 'BUILD_TARGET_ALREADY_EXISTS_' + target.id);",
      '// mutant disabled one-build existing-binary check',
    );
  } else if (MUTANT === 'SB4_BUILD_BYPASSES_STAGE_B_AUTH') {
    patched = patch(
      'calibration/region-lab/lib/timing-r2-stage-b-runner.mjs',
      "authorizationR2(receipt, { stage: 'stageB' });",
      '// mutant disabled Stage B build auth',
    );
  } else if (MUTANT === 'SB5_ALLOW_STAGE_B_SCHEDULE_IN_PHYSICAL') {
    patched = patch(
      'calibration/region-lab/lib/timing-r2-host-sampler.mjs',
      "ensureR2(kind !== 'physical', 'STAGE_B_SCHEDULE_FORBIDDEN_IN_PHYSICAL');",
      '// mutant allowed Stage B schedule in Stage C physical mode',
    );
  } else if (MUTANT === 'SB6_COMPARATOR_LOOSENS_LE_TO_ALWAYS_TRUE') {
    patched = patch(
      'calibration/region-lab/lib/timing-r2-stage-b-runner.mjs',
      "if (operator === '<=') return value <= limit;",
      "if (operator === '<=') return true;",
    );
  } else if (MUTANT === 'SB7_ORCHESTRATOR_IGNORES_POST_BUILD_BUDGET_START') {
    patched = patch(
      'calibration/region-lab/lib/timing-r2-stage-b-runner.mjs',
      'const buildResult = await runBuild();\n  const nativeValidationStartMs = now();',
      'const nativeValidationStartMs = now();\n  const buildResult = await runBuild();',
    );
  } else if (MUTANT === 'SB8_PHASE3_COUNTS_UNRESOLVED_CONTAINER_AS_PASS') {
    patched = patch(
      'calibration/region-lab/lib/timing-r2-stage-b-runner.mjs',
      'const passed = Boolean(outcome?.passed === true && unresolved === 0);',
      'const passed = true;',
    );
  }

  return patched ?? nextLoad(url, context);
}
