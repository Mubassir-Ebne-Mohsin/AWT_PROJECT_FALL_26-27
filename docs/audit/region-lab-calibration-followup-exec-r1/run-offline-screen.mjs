import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkNodeOldSpaceLimit } from '../../../calibration/region-lab/pilots/service-variability-followup-exec-r1/offline-executor.mjs';
import { runCapturedSlotProcess } from '../../../calibration/region-lab/pilots/service-variability-followup-exec-r1/continuation-verifier.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');

function parseArgs(argv) {
  let slotIndex = null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--slot' && i + 1 < argv.length) {
      slotIndex = Number(argv[++i]);
    } else if (argv[i] === '--study-dir' || argv[i].startsWith('--study-dir=')) {
      throw new Error('STUDY_DIR_OVERRIDE_FORBIDDEN');
    } else {
      throw new Error('UNKNOWN_ARGUMENT:' + argv[i]);
    }
  }
  if (!Number.isInteger(slotIndex) || slotIndex < 1 || slotIndex > 3) {
    throw new Error('USAGE: node --max-old-space-size=256 run-offline-screen.mjs --slot <1|2|3>');
  }
  return { slotIndex };
}

checkNodeOldSpaceLimit();
const { slotIndex } = parseArgs(process.argv.slice(2));
const continuationReceiptPath = slotIndex > 1
  ? path.join(HERE, `continuation.slot-${slotIndex - 1}-to-${slotIndex}.json`)
  : null;

const captured = runCapturedSlotProcess({
  root: ROOT,
  packetPath: path.join(HERE, 'packet.json'),
  receiptPath: path.join(HERE, 'approval.followup-offline.json'),
  continuationReceiptPath,
  slotIndex,
  childEntryPath: path.join(HERE, 'slot-child-entry.mjs'),
  allowSyntheticDryRunForTestOnly: false,
});

if (captured.stdout) process.stdout.write(captured.stdout);
if (captured.stderr) process.stderr.write(captured.stderr);
if (captured.signal) {
  process.exitCode = 1;
} else {
  process.exitCode = typeof captured.exitCode === 'number' ? captured.exitCode : 1;
}
