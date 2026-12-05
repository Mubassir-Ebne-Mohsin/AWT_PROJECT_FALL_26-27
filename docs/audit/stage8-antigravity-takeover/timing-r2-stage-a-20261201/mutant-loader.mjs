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
      "if (host?.acPower === false || (preflightPower === true && host?.acPower !== true)) {",
      'if (host?.acPower === false) {',
    );
  } else if (MUTANT === 'M4_STAGE_C_AUTH_BYPASS') {
    patched = patch(
      'calibration/region-lab/lib/timing-r2-core.mjs',
      "receipt.stageCPhysicalMeasurementAuthorized === true &&",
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
  }

  return patched ?? nextLoad(url, context);
}
