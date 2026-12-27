import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  prepareContinuationProposal,
  prepareFinalCompletionProposal,
} from '../../../calibration/region-lab/pilots/service-variability-followup-exec-r1/continuation-verifier.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');

function parseArgs(argv) {
  let slotIndex = null;
  let studyDir = null;
  let outputPath = null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--slot' && i + 1 < argv.length) {
      slotIndex = Number(argv[++i]);
    } else if (argv[i] === '--study-dir' && i + 1 < argv.length) {
      studyDir = argv[++i];
    } else if (argv[i] === '--out' && i + 1 < argv.length) {
      outputPath = argv[++i];
    } else {
      throw new Error('UNKNOWN_ARGUMENT:' + argv[i]);
    }
  }
  if (!Number.isInteger(slotIndex) || slotIndex < 1 || slotIndex > 3) {
    throw new Error('USAGE: node verify-slot-outcome.mjs --slot <1|2|3> [--study-dir <dir>] [--out <path>]');
  }
  return { slotIndex, studyDir, outputPath };
}

const { slotIndex, studyDir, outputPath } = parseArgs(process.argv.slice(2));
const packetPath = path.join(HERE, 'packet.json');

const proposal = slotIndex === 3
  ? prepareFinalCompletionProposal({
      root: ROOT,
      packetPath,
      studyDir,
      outputPath,
      allowSyntheticEvidenceForTestOnly: false,
    })
  : prepareContinuationProposal({
      root: ROOT,
      packetPath,
      studyDir,
      previousSlotIndex: slotIndex,
      outputPath,
      allowSyntheticEvidenceForTestOnly: false,
    });

console.log(JSON.stringify(proposal, null, 2));
