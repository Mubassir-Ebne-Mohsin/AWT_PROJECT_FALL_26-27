import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sha256File } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1/contract.mjs';
import { verifyConfirmatoryReceipt } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1/runner.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PACKET_PATH = path.join(HERE, 'packet.json');
const RECEIPT_PATH = path.join(HERE, 'approval.confirmatory.json');

// Fails closed immediately whenever packet is BLOCKED or receipt is inactive.
// NOT authorized for execution; never invoke live without separate owner authorization.
const packet = JSON.parse(fs.readFileSync(PACKET_PATH, 'utf8'));
if (packet.packetStatus !== 'READY_FOR_REVIEW') {
  throw new Error(`CONFIRMATORY_PACKET_BLOCKED:${packet.packetStatus}`);
}
const packetSha256 = sha256File(PACKET_PATH);
const receipt = JSON.parse(fs.readFileSync(RECEIPT_PATH, 'utf8'));
const batchArg = process.argv[2] ?? '';
verifyConfirmatoryReceipt(receipt, {
  expectedPacketSha256: packetSha256,
  expectedUnitOrBatch: batchArg,
  isDryRunForTestOnly: false,
});
throw new Error('LIVE_EXECUTION_NOT_WIRED_IN_SOURCE_ONLY_CHECKPOINT');
