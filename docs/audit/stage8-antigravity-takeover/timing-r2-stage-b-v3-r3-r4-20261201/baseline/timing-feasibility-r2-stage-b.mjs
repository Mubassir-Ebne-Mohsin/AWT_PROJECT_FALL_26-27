import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { scrubEnv, fileHash } from './lib/timing-r1-native-v3.mjs';
import { repository, workspace } from './lib/protocol.mjs';
import { authorizationR2, ensureR2 } from './lib/timing-r2-core.mjs';
import {
  DEFAULT_BROKER_V3_EXE,
  DEFAULT_POWER_HELPER_EXE,
} from './lib/timing-r2-win32-broker-client-v3.mjs';
import { readAuthoritativeRunStateR2 } from './lib/timing-r2-package-binding.mjs';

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
      'Timing-r2 Stage B CLI (deferred until explicit owner Stage B authorization): --build-and-validate <stage-b-packet-path>. Never executes Stage C 9-cell measurements or creates timing-feasibility-r2-attempt-consumed.json.',
    );
  } else if (args.length === 2 && args[0] === '--build-and-validate') {
    const r = receipt();
    authorizationR2(r, { stage: 'stageB' });
    const packetFull = path.resolve(repository, args[1]);
    ensureR2(fs.existsSync(packetFull), 'STAGE_B_PACKET_MISSING');
    const actualSha = fileHash(packetFull);
    ensureR2(r.stageBPacketSha256 === actualSha, 'STAGE_B_PACKET_RECEIPT_MISMATCH');
    ensureR2(false, 'STAGE_B_EXECUTION_REQUIRES_SEPARATE_OWNER_APPROVAL');
  } else {
    throw new Error('TIMING_R2_STAGE_B_UNSUPPORTED_CLI_ARGS');
  }
} catch (error) {
  const state = readAuthoritativeRunStateR2({
    outputRoot: path.join(workspace, 'timing-feasibility-runs'),
    runId: null,
  });
  console.log(
    JSON.stringify({
      allowed: false,
      error: error.message,
      binariesExist: fs.existsSync(DEFAULT_BROKER_V3_EXE) || fs.existsSync(DEFAULT_POWER_HELPER_EXE),
      r2LedgerExists: state.ledgerExists,
    }),
  );
  process.exitCode = 2;
}
