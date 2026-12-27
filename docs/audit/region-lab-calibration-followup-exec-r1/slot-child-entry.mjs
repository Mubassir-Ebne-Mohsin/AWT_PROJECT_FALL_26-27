import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createMonotonicHrClock } from '../../../calibration/region-lab/pilots/service-variability-followup-exec-r1/exec-controller.mjs';
import { runSupervisedOfflineSlot } from '../../../calibration/region-lab/pilots/service-variability-followup-exec-r1/slot-supervisor.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');

function parseArgs(argv) {
  let slotIndex = null;
  let invocationId = null;
  let parentOriginNs = null;
  let parentStartMs = null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--slot' && i + 1 < argv.length) {
      slotIndex = Number(argv[++i]);
    } else if (argv[i] === '--invocation-id' && i + 1 < argv.length) {
      invocationId = argv[++i];
    } else if (argv[i] === '--parent-origin-ns' && i + 1 < argv.length) {
      parentOriginNs = BigInt(argv[++i]);
    } else if (argv[i] === '--parent-start-ms' && i + 1 < argv.length) {
      parentStartMs = Number(argv[++i]);
    } else if (argv[i] === '--study-dir' || argv[i].startsWith('--study-dir=')) {
      throw new Error('STUDY_DIR_OVERRIDE_FORBIDDEN');
    } else {
      throw new Error('UNKNOWN_ARGUMENT:' + argv[i]);
    }
  }
  if (!Number.isInteger(slotIndex) || slotIndex < 1 || slotIndex > 3) {
    throw new Error('INVALID_SLOT_INDEX');
  }
  const effectiveInvocationId = invocationId ?? randomUUID();
  if (!/^[a-zA-Z0-9_-]{8,64}$/.test(effectiveInvocationId)) {
    throw new Error('INVOCATION_ID_INVALID');
  }
  if (parentStartMs != null && (!Number.isFinite(parentStartMs) || parentStartMs < 0)) {
    throw new Error('PARENT_START_MS_INVALID');
  }
  return { slotIndex, invocationId: effectiveInvocationId, parentOriginNs, parentStartMs };
}

const { slotIndex, invocationId, parentOriginNs, parentStartMs } = parseArgs(process.argv.slice(2));
const continuationReceiptPath = slotIndex > 1
  ? path.join(HERE, `continuation.slot-${slotIndex - 1}-to-${slotIndex}.json`)
  : null;
const clock = parentOriginNs != null ? createMonotonicHrClock(parentOriginNs) : createMonotonicHrClock();

const summary = runSupervisedOfflineSlot({
  root: ROOT,
  packetPath: path.join(HERE, 'packet.json'),
  receiptPath: path.join(HERE, 'approval.followup-offline.json'),
  continuationReceiptPath,
  slotIndex,
  invocationId,
  parentStartMs,
  clock,
  allowSyntheticDryRunForTestOnly: false,
});
console.log(JSON.stringify(summary, null, 2));
