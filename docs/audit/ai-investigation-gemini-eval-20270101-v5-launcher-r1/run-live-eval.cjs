'use strict';
// Separate V5 runner sidecar directory. Rejects dispatch by default; no key input,
// environment switches, or live network calls in R1 offline review.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const root = path.resolve(__dirname, '../../..');
const packetDir = path.join(__dirname, '..', 'ai-investigation-gemini-eval-20270101-v5');
const anchor = '408eb420dfcd3862bab197af6d1da5fb43d7183e1e5f695558803b58609fe2b6';
const inactive = 'efae280901aff7fb5dae54bf97dc5d0b7c3743576bf64dbf0160ed475a5468d9';
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

function checkedFile(rootDir, name, expected) {
  const file = path.resolve(rootDir, name);
  assert.ok(file.startsWith(rootDir + path.sep) && fs.lstatSync(file).isFile(), 'INVALID_INPUT_PATH');
  const bytes = fs.readFileSync(file);
  assert.equal(sha(bytes), expected, 'EVIDENCE_CHANGED');
  return bytes;
}

const sources = [
  'run-live-eval.cjs',
  'service.cjs',
  'journal.cjs',
  'rehearsal.cjs',
  'synthetic.cjs',
  'launcher.test.cjs',
  'mutation-check.cjs',
];

function manifest(packet) {
  const ai = packet.sourcePins.find(s => s.path.endsWith('/investigation-model.service.ts')).path;
  const src = ai.slice(0, ai.indexOf('/modules/ai/investigation/'));
  const support = [
    'common/errors/index.ts',
    'common/errors/app.exception.ts',
    'common/contracts/phase3/investigation-lifecycle.schema.ts',
    'config/chat.settings.ts',
    'config/investigation-gemini.settings.ts',
    'modules/ai/investigation/gemini-investigation.provider.ts',
  ].map(f => src + '/' + f);
  const files = [
    ...support,
    ...sources.map(f => path.relative(root, path.join(__dirname, f)).split(path.sep).join('/')),
  ];
  return {
    scope: 'V5_OFFLINE_REHEARSAL_AND_RUNNER_REVIEW_ONLY',
    authorized: false,
    liveModelCallsAuthorized: false,
    attemptsAuthorized: 0,
    packetSha256: anchor,
    inactiveReceiptSha256: inactive,
    packetId: packet.packetId,
    model: packet.model,
    settingsSha256: packet.settingsSha256,
    sourcePinsSha256: packet.sourcePinsSha256,
    corpusSha256: packet.corpusSha256,
    scheduledUtcDates: packet.schedule.scheduledUtcDates,
    scheduleStatus: packet.schedule.status,
    qualitySha256: packet.qualitySha256,
    files: [...new Set(files)].sort().map(file => ({ path: file, sha256: sha(fs.readFileSync(path.join(root, file))) })),
  };
}

function checkManifest(packet) {
  const expected = JSON.stringify(manifest(packet), null, 2) + '\n';
  const file = path.join(__dirname, 'manifest.json');
  assert.ok(fs.lstatSync(file).isFile(), 'MANIFEST_NOT_REGULAR');
  assert.ok(fs.readFileSync(file, 'utf8') === expected, 'LAUNCHER_DRIFT');
  assert.deepEqual(fs.readdirSync(__dirname).sort(), [...sources, 'manifest.json'].sort(), 'UNKNOWN_ENTRY');
  for (const pin of JSON.parse(expected).files) checkedFile(root, pin.path, pin.sha256);
  return sha(expected);
}

function verify() {
  const packet = JSON.parse(checkedFile(packetDir, 'packet.json', anchor));
  const approval = JSON.parse(checkedFile(packetDir, 'approval.live-eval.json', inactive));
  for (const v of [packet, approval]) {
    assert.equal(v.authorized, false);
    assert.equal(v.liveModelCallsAuthorized, false);
    assert.equal(v.attemptsAuthorized, 0);
  }
  assert.equal(approval.packetSha256, anchor);
  for (const s of [...packet.sourcePins, ...packet.priorEvidence]) checkedFile(root, s.path, s.sha256);
  const manifestSha256 = checkManifest(packet);
  // The parent refuses any new file or run underneath its frozen directory.
  const check = require(path.join(packetDir, 'review.cjs')).verify(anchor);
  assert.equal(check.verified, true);
  const corpus = JSON.parse(checkedFile(packetDir, 'corpus.json', packet.corpusFileSha256));
  assert.equal(corpus.corpusSha256, packet.corpusSha256);
  return { packet, corpus, manifestSha256 };
}

function main(args) {
  assert.deepEqual(args, ['--verify-only', anchor], 'INACTIVE_VERIFY_ONLY');
  const { packet, corpus, manifestSha256 } = verify();
  return {
    packetSha256: anchor,
    manifestSha256,
    verified: true,
    cases: corpus.cases.length,
    pins: packet.sourcePins.length,
    priorEvidencePins: packet.priorEvidence.length,
    authorized: false,
    attemptsAuthorized: 0,
    liveModelCallsAuthorized: false,
    dispatches: 0,
    networkTransport: false,
  };
}

if (require.main === module) {
  try {
    console.log(JSON.stringify(main(process.argv.slice(2))));
  } catch {
    console.error('V5_INACTIVE_OR_VERIFICATION_FAILED');
    process.exitCode = 1;
  }
}

module.exports = { manifest, verify, anchor, inactive, packetDir, root, checkedFile, main };
