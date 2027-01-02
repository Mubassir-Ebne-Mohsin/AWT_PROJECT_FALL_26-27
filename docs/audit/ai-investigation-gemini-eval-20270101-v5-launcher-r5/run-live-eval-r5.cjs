'use strict';
// V5 Launcher R5 CLI entry point.
// Preserves V5 packet, V5 R1, V5 R2, V5 R3, and V5 R4 untouched; enforces the app's
// effective AI_CHAT_PROJECT_DAILY_LIMIT cap (1..24) on --shared-daily-limit and
// coordinates bidirectionally with Assistant ChatQuota on stressforge:{ai-chat}:running:v5-eval.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const r4Cli = require('../ai-investigation-gemini-eval-20270101-v5-launcher-r4/run-live-eval-r4.cjs');
const { initRunState, verifyCheckpointCustody } = require('./external-checkpoint.cjs');
const {
  resolveEffectiveSharedDailyLimit,
  createRespRedisClient,
  createRedisSharedQuotaProvider,
} = require('./shared-capacity-redis.cjs');
const {
  EXPECTED_PACKET_SHA256,
  EXPECTED_CORPUS_SHA256,
  EXPECTED_R1_MANIFEST_SHA256,
  EXPECTED_R2_MANIFEST_SHA256,
  EXPECTED_R3_MANIFEST_SHA256,
  EXPECTED_R4_MANIFEST_SHA256,
  sha,
  check,
  verifyAuthorizationRecord,
  rejectApiKeyInArgs,
} = require('./live-preflight.cjs');
const { dispatchSingleCase, recordHumanReview, getPrepared } = require('./live-adapter.cjs');

const root = path.resolve(__dirname, '../../..');
const authFile = path.join(__dirname, 'authorization.v5-r5.json');
const manifestFile = path.join(__dirname, 'manifest.json');

const codeSources = [
  'external-checkpoint.cjs',
  'shared-capacity-redis.cjs',
  'live-preflight.cjs',
  'live-adapter.cjs',
  'run-live-eval-r5.cjs',
  'r5.test.cjs',
  'mutation-check.cjs',
];

function computeManifest() {
  // r4Cli.verifyR4() verifies V5 packet, R1, preserved R2, preserved R3, and preserved R4.
  const r4 = r4Cli.verifyR4();
  check(r4.r4ManifestSha256 === EXPECTED_R4_MANIFEST_SHA256, 'R4_MANIFEST_DRIFT');
  return {
    scope: 'V5_LAUNCHER_R5_LIVE_ADAPTER_CODE_MANIFEST',
    packetId: 'eval-gemini-35-flash-lite-20270101-v5',
    packetSha256: EXPECTED_PACKET_SHA256,
    corpusSha256: EXPECTED_CORPUS_SHA256,
    launcherR1ManifestSha256: EXPECTED_R1_MANIFEST_SHA256,
    preservedR2ManifestSha256: EXPECTED_R2_MANIFEST_SHA256,
    preservedR3ManifestSha256: EXPECTED_R3_MANIFEST_SHA256,
    preservedR4ManifestSha256: EXPECTED_R4_MANIFEST_SHA256,
    model: 'gemini-3.5-flash-lite',
    project: 'stressforge-local',
    scheduledUtcDates: r4.scheduledUtcDates,
    files: codeSources
      .map(f => path.relative(root, path.join(__dirname, f)).split(path.sep).join('/'))
      .sort()
      .map(file => ({ path: file, sha256: sha(fs.readFileSync(path.join(root, file))) })),
  };
}

function verifyR5() {
  const expected = JSON.stringify(computeManifest(), null, 2) + '\n';
  check(fs.existsSync(manifestFile) && fs.lstatSync(manifestFile).isFile(), 'R5_MANIFEST_MISSING');
  check(fs.readFileSync(manifestFile, 'utf8') === expected, 'R5_MANIFEST_DRIFT');
  assert.deepEqual(
    fs.readdirSync(__dirname).sort(),
    [...codeSources, 'authorization.v5-r5.json', 'manifest.json'].sort(),
    'R5_UNKNOWN_ENTRY',
  );
  const r5ManifestSha256 = sha(expected);
  const authBytes = fs.readFileSync(authFile);
  const auth = JSON.parse(authBytes.toString('utf8'));
  verifyAuthorizationRecord(auth, {
    requireApproved: auth.r5ReviewApproved === true,
    expectedR5ManifestSha256: auth.r5ReviewApproved === true ? r5ManifestSha256 : null,
  });
  return {
    verified: true,
    packetSha256: EXPECTED_PACKET_SHA256,
    launcherR1ManifestSha256: EXPECTED_R1_MANIFEST_SHA256,
    preservedR2ManifestSha256: EXPECTED_R2_MANIFEST_SHA256,
    preservedR3ManifestSha256: EXPECTED_R3_MANIFEST_SHA256,
    preservedR4ManifestSha256: EXPECTED_R4_MANIFEST_SHA256,
    r5ManifestSha256,
    authorizationSha256: sha(authBytes),
    r5ReviewApproved: auth.r5ReviewApproved,
    r5ManifestSha256Approved: auth.r5ManifestSha256Approved,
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
    return verifyR5();
  }

  if (args[0] === '--init-run') {
    const flags = parseFlags(args.slice(1));
    check(flags.ledger && flags.checkpoint, 'INIT_PATHS_REQUIRED');
    verifyR5();
    const auditRoot = path.resolve(root, 'docs', 'audit');
    check(!path.resolve(flags.ledger).startsWith(auditRoot + path.sep), 'LEDGER_OUTSIDE_AUDIT_REQUIRED');
    check(!path.resolve(flags.checkpoint).startsWith(auditRoot + path.sep), 'CHECKPOINT_OUTSIDE_AUDIT_REQUIRED');
    return initRunState(flags.ledger, flags.checkpoint, EXPECTED_PACKET_SHA256);
  }

  if (args[0] === '--verify-checkpoint') {
    const flags = parseFlags(args.slice(1));
    verifyR5();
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
    const v = verifyR5();
    check(flags['r5-manifest'] === v.r5ManifestSha256, 'R5_MANIFEST_ARG_MISMATCH');
    check(
      flags.ledger && flags.checkpoint && flags['expected-head'] && flags.attestation,
      'DISPATCH_ARGS_REQUIRED',
    );
    const env = deps.env || process.env;
    // Enforce app.config.ts AI_CHAT_PROJECT_DAILY_LIMIT cap (1..24) and reject higher --shared-daily-limit.
    const { appProjectDailyLimit, effectiveDailyLimit } = resolveEffectiveSharedDailyLimit({
      env,
      cliLimit: flags['shared-daily-limit'],
    });
    let quotaProvider = deps.quotaProvider;
    if (!quotaProvider) {
      const redisUrl = flags['redis-url'] || env.REDIS_URL;
      check(typeof redisUrl === 'string' && redisUrl.trim().length > 0, 'REDIS_SHARED_RESERVATION_REQUIRED');
      const redisClient = createRespRedisClient(redisUrl.trim());
      quotaProvider = createRedisSharedQuotaProvider(redisClient, {
        appProjectDailyLimit,
        sharedProviderDailyLimit: effectiveDailyLimit,
      });
    }
    const auth = JSON.parse(fs.readFileSync(authFile, 'utf8'));
    const attestation = JSON.parse(fs.readFileSync(flags.attestation, 'utf8'));
    const out = await dispatchSingleCase({
      caseId,
      ledgerPath: flags.ledger,
      checkpointPath: flags.checkpoint,
      expectedIndependentHead: flags['expected-head'],
      authorization: auth,
      expectedR5ManifestSha256: v.r5ManifestSha256,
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
    verifyR5();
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

  throw new Error('UNSUPPORTED_R5_CLI_COMMAND');
}

if (require.main === module) {
  main(process.argv.slice(2))
    .then(res => console.log(JSON.stringify(res, null, 2)))
    .catch(err => {
      console.error('V5_R5_BLOCKED:' + (err && err.message ? err.message : 'UNKNOWN'));
      process.exitCode = 1;
    });
}

module.exports = { computeManifest, verifyR5, main, codeSources, authFile, manifestFile };
