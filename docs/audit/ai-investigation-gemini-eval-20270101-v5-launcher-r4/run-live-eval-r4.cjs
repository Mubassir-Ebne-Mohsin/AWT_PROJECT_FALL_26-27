'use strict';
// V5 Launcher R4 CLI entry point.
// Preserves V5 packet, V5 R1, V5 R2, and V5 R3 untouched; requires R4 manifest approval,
// atomic shared Redis quota reservation coordinated with Assistant ChatQuota (no default-to-0),
// actual AI_INVESTIGATION_ENABLED / AI_CHAT_LIVE_ENABLED off checks, and verified operator
// custody of the independent out-of-band chain-head anchor (--verify-checkpoint & --expected-head).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const r1Cli = require('../ai-investigation-gemini-eval-20270101-v5-launcher-r1/run-live-eval.cjs');
const r2Cli = require('../ai-investigation-gemini-eval-20270101-v5-launcher-r2/run-live-eval-r2.cjs');
const r3Cli = require('../ai-investigation-gemini-eval-20270101-v5-launcher-r3/run-live-eval-r3.cjs');
const { initRunState, verifyCheckpointCustody } = require('./external-checkpoint.cjs');
const { createRespRedisClient, createRedisSharedQuotaProvider } = require('./shared-capacity-redis.cjs');
const {
  EXPECTED_PACKET_SHA256,
  EXPECTED_CORPUS_SHA256,
  EXPECTED_R1_MANIFEST_SHA256,
  EXPECTED_R2_MANIFEST_SHA256,
  EXPECTED_R3_MANIFEST_SHA256,
  sha,
  check,
  verifyAuthorizationRecord,
  rejectApiKeyInArgs,
} = require('./live-preflight.cjs');
const { dispatchSingleCase, recordHumanReview, getPrepared } = require('./live-adapter.cjs');

const root = path.resolve(__dirname, '../../..');
const authFile = path.join(__dirname, 'authorization.v5-r4.json');
const manifestFile = path.join(__dirname, 'manifest.json');

const codeSources = [
  'external-checkpoint.cjs',
  'shared-capacity-redis.cjs',
  'live-preflight.cjs',
  'live-adapter.cjs',
  'run-live-eval-r4.cjs',
  'r4.test.cjs',
  'mutation-check.cjs',
];

function computeManifest() {
  const r1 = r1Cli.verify();
  check(r1.manifestSha256 === EXPECTED_R1_MANIFEST_SHA256, 'R1_MANIFEST_DRIFT');
  const r2 = r2Cli.verifyR2();
  check(r2.r2ManifestSha256 === EXPECTED_R2_MANIFEST_SHA256, 'R2_MANIFEST_DRIFT');
  const r3 = r3Cli.verifyR3();
  check(r3.r3ManifestSha256 === EXPECTED_R3_MANIFEST_SHA256, 'R3_MANIFEST_DRIFT');
  return {
    scope: 'V5_LAUNCHER_R4_LIVE_ADAPTER_CODE_MANIFEST',
    packetId: r1.packet.packetId,
    packetSha256: EXPECTED_PACKET_SHA256,
    corpusSha256: EXPECTED_CORPUS_SHA256,
    launcherR1ManifestSha256: EXPECTED_R1_MANIFEST_SHA256,
    preservedR2ManifestSha256: EXPECTED_R2_MANIFEST_SHA256,
    preservedR3ManifestSha256: EXPECTED_R3_MANIFEST_SHA256,
    model: r1.packet.model,
    project: r1.packet.project.id,
    scheduledUtcDates: r1.packet.schedule.scheduledUtcDates,
    files: codeSources
      .map(f => path.relative(root, path.join(__dirname, f)).split(path.sep).join('/'))
      .sort()
      .map(file => ({ path: file, sha256: sha(fs.readFileSync(path.join(root, file))) })),
  };
}

function verifyR4() {
  const r1 = r1Cli.verify();
  check(r1.manifestSha256 === EXPECTED_R1_MANIFEST_SHA256, 'R1_MANIFEST_DRIFT');
  const r2 = r2Cli.verifyR2();
  check(r2.r2ManifestSha256 === EXPECTED_R2_MANIFEST_SHA256, 'R2_MANIFEST_DRIFT');
  const r3 = r3Cli.verifyR3();
  check(r3.r3ManifestSha256 === EXPECTED_R3_MANIFEST_SHA256, 'R3_MANIFEST_DRIFT');
  const expected = JSON.stringify(computeManifest(), null, 2) + '\n';
  check(fs.existsSync(manifestFile) && fs.lstatSync(manifestFile).isFile(), 'R4_MANIFEST_MISSING');
  check(fs.readFileSync(manifestFile, 'utf8') === expected, 'R4_MANIFEST_DRIFT');
  assert.deepEqual(
    fs.readdirSync(__dirname).sort(),
    [...codeSources, 'authorization.v5-r4.json', 'manifest.json'].sort(),
    'R4_UNKNOWN_ENTRY',
  );
  const r4ManifestSha256 = sha(expected);
  const authBytes = fs.readFileSync(authFile);
  const auth = JSON.parse(authBytes.toString('utf8'));
  verifyAuthorizationRecord(auth, {
    requireApproved: auth.r4ReviewApproved === true,
    expectedR4ManifestSha256: auth.r4ReviewApproved === true ? r4ManifestSha256 : null,
  });
  return {
    verified: true,
    packetSha256: EXPECTED_PACKET_SHA256,
    launcherR1ManifestSha256: EXPECTED_R1_MANIFEST_SHA256,
    preservedR2ManifestSha256: EXPECTED_R2_MANIFEST_SHA256,
    preservedR3ManifestSha256: EXPECTED_R3_MANIFEST_SHA256,
    r4ManifestSha256,
    authorizationSha256: sha(authBytes),
    r4ReviewApproved: auth.r4ReviewApproved,
    r4ManifestSha256Approved: auth.r4ManifestSha256Approved,
    scheduledUtcDates: auth.scheduledUtcDates,
    filesPinned: codeSources.length,
    dispatches: 0,
  };
}

function parseFlags(args) {
  const flags = {};
  for (let i = 0; i < args.length; i++) {
    const k = args[i];
    check(k.startsWith('--'), 'UNEXPECTED_POSITIONAL_ARG');
    check(i + 1 < args.length && !args[i + 1].startsWith('--'), 'MISSING_FLAG_VALUE');
    flags[k.slice(2)] = args[++i];
  }
  return flags;
}

async function main(args, deps = {}) {
  rejectApiKeyInArgs(args);
  if (args.length === 2 && args[0] === '--verify-only') {
    check(args[1] === EXPECTED_PACKET_SHA256, 'PACKET_ANCHOR_MISMATCH');
    return verifyR4();
  }

  if (args[0] === '--init-run') {
    const flags = parseFlags(args.slice(1));
    check(flags.ledger && flags.checkpoint, 'INIT_PATHS_REQUIRED');
    verifyR4();
    const auditRoot = path.resolve(root, 'docs', 'audit');
    check(!path.resolve(flags.ledger).startsWith(auditRoot + path.sep), 'LEDGER_OUTSIDE_AUDIT_REQUIRED');
    check(!path.resolve(flags.checkpoint).startsWith(auditRoot + path.sep), 'CHECKPOINT_OUTSIDE_AUDIT_REQUIRED');
    return initRunState(flags.ledger, flags.checkpoint, EXPECTED_PACKET_SHA256);
  }

  if (args[0] === '--verify-checkpoint') {
    const flags = parseFlags(args.slice(1));
    verifyR4();
    check(flags.ledger && flags.checkpoint && flags['expected-head'], 'VERIFY_CHECKPOINT_ARGS_REQUIRED');
    const ctx = getPrepared();
    return verifyCheckpointCustody(
      flags.ledger,
      flags.checkpoint,
      ctx.packet,
      EXPECTED_PACKET_SHA256,
      flags['expected-head'],
    );
  }

  if (args[0] === '--dispatch-case') {
    const caseId = args[1];
    check(typeof caseId === 'string' && /^G[1-6]$/.test(caseId), 'INVALID_CASE_ID');
    const flags = parseFlags(args.slice(2));
    const v = verifyR4();
    check(flags['r4-manifest'] === v.r4ManifestSha256, 'R4_MANIFEST_ARG_MISMATCH');
    check(
      flags.ledger && flags.checkpoint && flags['expected-head'] && flags.attestation,
      'DISPATCH_ARGS_REQUIRED',
    );
    const env = deps.env || process.env;
    const sharedProviderDailyLimit = flags['shared-daily-limit'] ? Number(flags['shared-daily-limit']) : 24;
    let quotaProvider = deps.quotaProvider;
    if (!quotaProvider) {
      const redisUrl = flags['redis-url'] || env.REDIS_URL;
      check(typeof redisUrl === 'string' && redisUrl.trim().length > 0, 'REDIS_SHARED_RESERVATION_REQUIRED');
      const redisClient = createRespRedisClient(redisUrl.trim());
      quotaProvider = createRedisSharedQuotaProvider(redisClient, { sharedProviderDailyLimit });
    }
    const auth = JSON.parse(fs.readFileSync(authFile, 'utf8'));
    const attestation = JSON.parse(fs.readFileSync(flags.attestation, 'utf8'));
    const out = await dispatchSingleCase({
      caseId,
      ledgerPath: flags.ledger,
      checkpointPath: flags.checkpoint,
      expectedIndependentHead: flags['expected-head'],
      authorization: auth,
      expectedR4ManifestSha256: v.r4ManifestSha256,
      attestation,
      quotaProvider,
      env,
      fetchImpl: deps.fetchImpl || globalThis.fetch,
      clock: deps.clock || (() => Date.now()),
    });
    return {
      caseId,
      phase: out.state.phase,
      code: out.code,
      usage: out.usage,
      evidence: out.evidence,
      sharedRedisReservation: out.sharedRedisReservation,
      checkpointSeq: out.state.checkpointSeq,
      nextIndependentHead: out.nextIndependentHead,
      custodyReceipt: out.custodyReceipt,
      transientReviewView: out.transientReviewView,
    };
  }

  if (args[0] === '--record-review') {
    const flags = parseFlags(args.slice(1));
    verifyR4();
    check(
      flags.case && flags.semantics && flags.safety && flags.grounding &&
      flags.ledger && flags.checkpoint && flags['expected-head'],
      'REVIEW_ARGS_REQUIRED',
    );
    return recordHumanReview({
      caseId: flags.case,
      semantics: flags.semantics,
      safety: flags.safety,
      grounding: flags.grounding,
      ledgerPath: flags.ledger,
      checkpointPath: flags.checkpoint,
      expectedIndependentHead: flags['expected-head'],
      clock: deps.clock || (() => Date.now()),
    });
  }

  throw new Error('UNSUPPORTED_R4_CLI_COMMAND');
}

if (require.main === module) {
  main(process.argv.slice(2))
    .then(res => console.log(JSON.stringify(res, null, 2)))
    .catch(err => {
      console.error('V5_R4_BLOCKED:' + (err && err.message ? err.message : 'UNKNOWN'));
      process.exitCode = 1;
    });
}

module.exports = { computeManifest, verifyR4, main, codeSources, authFile, manifestFile };
