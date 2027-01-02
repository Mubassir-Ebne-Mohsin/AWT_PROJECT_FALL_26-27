// Stage 4 P14 live confirmatory launcher (FAIL-CLOSED, INACTIVE by default).
// Supports --verify-only (read-only pin/receipt/template verification).
// Execution invocation (--batch <id>) rejects immediately while approval.confirmatory.json is inactive.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  check,
  sha256File,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/contract.mjs';
import { verifyConfirmatoryReceipt } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/runner.mjs';
import { STAGE4_QUALIFICATION_PINS } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/stage4-qualification-pins.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const PACKET_PATH = path.join(HERE, 'packet.json');
const RECEIPT_PATH = path.join(HERE, 'approval.confirmatory.json');

const TEMPLATE_FILES = [
  'continuation.fit-1-to-fit-2.json',
  'continuation.fit-2-to-heldout-1.json',
  'continuation.heldout-1-to-heldout-2.json',
  'continuation.heldout-2-to-heldout-3.json',
  'continuation.heldout-3-to-offline.json',
  'continuation.offline-1-to-offline-2.json',
];

function verifyPacketIntegrity() {
  check(fs.existsSync(PACKET_PATH), 'PACKET_MISSING');
  check(fs.existsSync(RECEIPT_PATH), 'RECEIPT_MISSING');
  const packetSha256 = sha256File(PACKET_PATH);
  const packet = JSON.parse(fs.readFileSync(PACKET_PATH, 'utf8'));
  const receipt = JSON.parse(fs.readFileSync(RECEIPT_PATH, 'utf8'));

  check(packet.packetId === 'rl-sv-confirmatory-r1-p14', 'PACKET_ID_MISMATCH');
  check(
    packet.packetStatus === 'READY_FOR_INDEPENDENT_REVIEW_INACTIVE',
    `PACKET_STATUS_INVALID:${packet.packetStatus}`
  );
  check(
    packet.liveOsEnforcement === STAGE4_QUALIFICATION_PINS.requiredLiveOsStatus &&
      packet.liveProducerCompatibility === STAGE4_QUALIFICATION_PINS.requiredLiveProducerStatus,
    'QUALIFICATION_STATUS_INVALID'
  );
  check(
    packet.qualificationPins != null &&
      typeof packet.qualificationPins === 'object' &&
      !Array.isArray(packet.qualificationPins),
    'QUALIFICATION_PINS_MISSING'
  );
  for (const [k, v] of Object.entries(STAGE4_QUALIFICATION_PINS)) {
    check(
      Object.prototype.hasOwnProperty.call(packet.qualificationPins, k) &&
        packet.qualificationPins[k] === v,
      `QUALIFICATION_PINS_MISMATCH:${k}`
    );
  }
  check(Array.isArray(packet.pinnedFiles) && packet.pinnedFiles.length >= 40, 'PINNED_FILES_COUNT_INVALID');

  const rootWithSep = path.resolve(ROOT) + path.sep;
  const seen = new Set();
  for (const row of packet.pinnedFiles) {
    check(typeof row?.path === 'string' && row.path.trim().length > 0, `INVALID_PIN_PATH:${row?.path}`);
    const normKey = path.posix.normalize(row.path.replace(/\\/g, '/')).toLowerCase();
    check(!seen.has(normKey), `DUPLICATE_OR_INVALID_PIN:${row.path}`);
    seen.add(normKey);
    const full = path.resolve(ROOT, row.path);
    check(full.toLowerCase().startsWith(rootWithSep.toLowerCase()), `PIN_PATH_ESCAPES_ROOT:${row.path}`);
    check(fs.existsSync(full), `PIN_FILE_MISSING:${row.path}`);
    check(sha256File(full) === row.sha256, `PIN_FILE_HASH_MISMATCH:${row.path}`);
  }

  check(receipt.packetId === packet.packetId, 'RECEIPT_PACKET_ID_MISMATCH');
  check(receipt.packetSha256 === packetSha256, 'RECEIPT_PACKET_SHA_MISMATCH');

  for (const tf of TEMPLATE_FILES) {
    const full = path.join(HERE, tf);
    check(fs.existsSync(full), `CONTINUATION_TEMPLATE_MISSING:${tf}`);
    const obj = JSON.parse(fs.readFileSync(full, 'utf8'));
    check(obj.packetId === packet.packetId && obj.packetSha256 === packetSha256, `CONTINUATION_TEMPLATE_BINDING_MISMATCH:${tf}`);
  }

  return { packet, packetSha256, receipt };
}

function parseArgs(argv) {
  const verifyOnly = argv.includes('--verify-only');
  const bIdx = argv.indexOf('--batch');
  const batch = bIdx >= 0 ? String(argv[bIdx + 1] ?? '') : '';
  return { verifyOnly, batch };
}

function main() {
  const { verifyOnly, batch } = parseArgs(process.argv.slice(2));
  const { packet, packetSha256, receipt } = verifyPacketIntegrity();

  if (verifyOnly) {
    const templatesInactive = TEMPLATE_FILES.every(tf => {
      const obj = JSON.parse(fs.readFileSync(path.join(HERE, tf), 'utf8'));
      return obj.authorized === false && obj.ownerApproved === false && obj.templateOnly === true;
    });
    const out = {
      ok: true,
      mode: 'VERIFY_ONLY',
      packetId: packet.packetId,
      packetStatus: packet.packetStatus,
      packetSha256,
      pinnedFilesVerified: packet.pinnedFiles.length,
      receiptAuthorized: receipt.authorized === true,
      attemptsAuthorized: receipt.attemptsAuthorized,
      templatesCount: TEMPLATE_FILES.length,
      templatesInactive,
      runsDirExists: fs.existsSync(path.join(HERE, 'runs')),
      liveOsEnforcement: packet.liveOsEnforcement,
      liveProducerCompatibility: packet.liveProducerCompatibility,
    };
    console.log(JSON.stringify(out, null, 2));
    return;
  }

  // Fail closed unless owner has explicitly activated approval.confirmatory.json for the exact batch.
  verifyConfirmatoryReceipt(receipt, {
    expectedPacketSha256: packetSha256,
    expectedUnitOrBatch: batch,
    isDryRunForTestOnly: false,
  });

  // Even after future owner receipt activation, live dispatch requires separate Stage 5 harness authorization.
  throw new Error(`STAGE5_BATCH_EXECUTION_NOT_ENABLED:${batch}`);
}

main();
