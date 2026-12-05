import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { scrubEnv } from './lib/timing-r1-native-v3.mjs';
import { workspace } from './lib/protocol.mjs';
import { readAuthoritativeRunStateR2 } from './lib/timing-r2-package-binding.mjs';
import { physicalPreflightR2, runTimingCampaignR2 } from './lib/timing-r2-harness.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const heap = process.execArgv.find((a) => a.startsWith('--max-old-space-size='));
if (!heap || Number(heap.split('=')[1]) > 192) {
  const child = spawnSync(
    process.execPath,
    ['--max-old-space-size=192', fileURLToPath(import.meta.url), ...args],
    { env: scrubEnv(process.env), stdio: 'inherit', windowsHide: true },
  );
  process.exit(child.status ?? 2);
}

try {
  const receipt = () => JSON.parse(fs.readFileSync(path.join(here, 'approval.timing-feasibility-r2.json'), 'utf8'));
  if (!args.length || (args.length === 1 && args[0] === '--help')) {
    console.log(
      'Timing-r2 CLI (Stage A deferred): --preflight; --measure <timing-r2-run-id>. Compilation/native validation (Stage B) and physical execution (Stage C) require separate explicit owner authorization.',
    );
  } else if (args.length === 1 && args[0] === '--preflight') {
    const sample = await physicalPreflightR2(receipt());
    console.log(JSON.stringify(sample));
    if (sample.valid !== true || sample.cleanupComplete !== true) process.exitCode = 2;
  } else if (args.length === 2 && args[0] === '--measure') {
    const result = await runTimingCampaignR2({ runId: args[1], receipt: receipt() });
    console.log(JSON.stringify(result));
    if (result.classification === 'inconclusive') process.exitCode = 2;
  } else {
    throw new Error('TIMING_R2_UNSUPPORTED_CLI_ARGS');
  }
} catch (error) {
  const state = readAuthoritativeRunStateR2({
    outputRoot: path.join(workspace, 'timing-feasibility-runs'),
    runId: args[0] === '--measure' ? args[1] : null,
  });
  console.log(JSON.stringify({ ...state, error: error.message, allowed: false }));
  process.exitCode = 2;
}
