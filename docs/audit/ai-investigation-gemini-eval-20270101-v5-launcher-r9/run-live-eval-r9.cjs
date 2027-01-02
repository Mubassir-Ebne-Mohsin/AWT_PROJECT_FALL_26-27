'use strict';
// V5 Launcher R9 CLI entry point.
// Preserves V5 packet and R1-R8 untouched; rejects duplicate CLI flags before validation,
// enforces one-time --bind-redis-run (INIT_UNBOUND -> READY), composite independent custody
// head binding checkpoint + consumed log, and halt-only --recover-halted recovery.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const r8Cli = require('../ai-investigation-gemini-eval-20270101-v5-launcher-r8/run-live-eval-r8.cjs');
const { initRunState, verifyCheckpointCustody } = require('./external-checkpoint.cjs');
const {
  resolveVerifiedSharedQuotaConfig,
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
  EXPECTED_R5_MANIFEST_SHA256,
  EXPECTED_R6_MANIFEST_SHA256,
  EXPECTED_R7_MANIFEST_SHA256,
  EXPECTED_R8_MANIFEST_SHA256,
  sha,
  check,
  verifyAuthorizationRecord,
  rejectApiKeyInArgs,
} = require('./live-preflight.cjs');
const {
  bindRedisRun,
  reserveCase,
  dispatchSingleCase,
  reconcileInterruptedDispatch,
  recoverHaltedRun,
  recordHumanReview,
  getPrepared,
} = require('./live-adapter.cjs');

const root = path.resolve(__dirname, '../../..');
const authFile = path.join(__dirname, 'authorization.v5-r9.json');
const manifestFile = path.join(__dirname, 'manifest.json');
const MANIFEST_PREFIX = 'docs/audit/ai-investigation-gemini-eval-20270101-v5-launcher-r9';

const codeSources = [
  'external-checkpoint.cjs',
  'shared-capacity-redis.cjs',
  'live-preflight.cjs',
  'live-adapter.cjs',
  'run-live-eval-r9.cjs',
  'r9.test.cjs',
  'mutation-check.cjs',
];

function computeManifest() {
  // r8Cli.verifyR8() verifies V5 packet and R1-R8.
  const r8 = r8Cli.verifyR8();
  check(r8.r8ManifestSha256 === EXPECTED_R8_MANIFEST_SHA256, 'R8_MANIFEST_DRIFT');
  return {
    scope: 'V5_LAUNCHER_R9_LIVE_ADAPTER_CODE_MANIFEST',
    packetId: 'eval-gemini-35-flash-lite-20270101-v5',
    packetSha256: EXPECTED_PACKET_SHA256,
    corpusSha256: EXPECTED_CORPUS_SHA256,
    launcherR1ManifestSha256: EXPECTED_R1_MANIFEST_SHA256,
    preservedR2ManifestSha256: EXPECTED_R2_MANIFEST_SHA256,
    preservedR3ManifestSha256: EXPECTED_R3_MANIFEST_SHA256,
    preservedR4ManifestSha256: EXPECTED_R4_MANIFEST_SHA256,
    preservedR5ManifestSha256: EXPECTED_R5_MANIFEST_SHA256,
    preservedR6ManifestSha256: EXPECTED_R6_MANIFEST_SHA256,
    preservedR7ManifestSha256: EXPECTED_R7_MANIFEST_SHA256,
    preservedR8ManifestSha256: EXPECTED_R8_MANIFEST_SHA256,
    model: 'gemini-3.5-flash-lite',
    project: 'stressforge-local',
    scheduledUtcDates: r8.scheduledUtcDates,
    files: codeSources
      .slice()
      .sort()
      .map(file => ({
        path: `${MANIFEST_PREFIX}/${file}`,
        sha256: sha(fs.readFileSync(path.join(__dirname, file))),
      })),
  };
}

function verifyR9() {
  const expected = JSON.stringify(computeManifest(), null, 2) + '\n';
  check(fs.existsSync(manifestFile) && fs.lstatSync(manifestFile).isFile(), 'R9_MANIFEST_MISSING');
  check(fs.readFileSync(manifestFile, 'utf8') === expected, 'R9_MANIFEST_DRIFT');
  assert.deepEqual(
    fs.readdirSync(__dirname).sort(),
    [...codeSources, 'authorization.v5-r9.json', 'manifest.json'].sort(),
    'R9_UNKNOWN_ENTRY',
  );
  const r9ManifestSha256 = sha(expected);
  const authBytes = fs.readFileSync(authFile);
  const auth = JSON.parse(authBytes.toString('utf8'));
  verifyAuthorizationRecord(auth, {
    requireApproved: auth.r9ReviewApproved === true,
    expectedR9ManifestSha256: auth.r9ReviewApproved === true ? r9ManifestSha256 : null,
  });
  return {
    verified: true,
    packetSha256: EXPECTED_PACKET_SHA256,
    launcherR1ManifestSha256: EXPECTED_R1_MANIFEST_SHA256,
    preservedR2ManifestSha256: EXPECTED_R2_MANIFEST_SHA256,
    preservedR3ManifestSha256: EXPECTED_R3_MANIFEST_SHA256,
    preservedR4ManifestSha256: EXPECTED_R4_MANIFEST_SHA256,
    preservedR5ManifestSha256: EXPECTED_R5_MANIFEST_SHA256,
    preservedR6ManifestSha256: EXPECTED_R6_MANIFEST_SHA256,
    preservedR7ManifestSha256: EXPECTED_R7_MANIFEST_SHA256,
    preservedR8ManifestSha256: EXPECTED_R8_MANIFEST_SHA256,
    r9ManifestSha256,
    authorizationSha256: sha(authBytes),
    boundRunId: auth.boundRunId,
    boundInitHead: auth.boundInitHead,
    r9ReviewApproved: auth.r9ReviewApproved,
    r9ManifestSha256Approved: auth.r9ManifestSha256Approved,
    scheduledUtcDates: auth.scheduledUtcDates,
    filesPinned: codeSources.length,
    dispatches: 0,
  };
}

// Rejects duplicate CLI flags (e.g., repeated --redis-url with DB 2 then DB 0) before validation.
function parseFlags(args) {
  const flags = Object.create(null);
  for (let i = 0; i < args.length; i++) {
    const k = args[i];
    check(k.startsWith('--'), 'UNEXPECTED_POSITIONAL_ARG');
    const name = k.slice(2);
    check(name.length > 0, 'UNEXPECTED_POSITIONAL_ARG');
    check(!Object.prototype.hasOwnProperty.call(flags, name), 'DUPLICATE_CLI_FLAG');
    check(i + 1 < args.length && !args[i + 1].startsWith('--'), 'MISSING_FLAG_VALUE');
    flags[name] = args[++i];
  }
  return flags;
}

async function main(args, deps = {}) {
  rejectApiKeyInArgs(args);
  if (args.length === 2 && args[0] === '--verify-only') {
    check(args[1] === EXPECTED_PACKET_SHA256, 'PACKET_ANCHOR_MISMATCH');
    return verifyR9();
  }

  if (args[0] === '--init-run') {
    const flags = parseFlags(args.slice(1));
    check(flags.ledger && flags.checkpoint && flags['consumed-log'], 'INIT_PATHS_REQUIRED');
    verifyR9();
    const auditRoot = path.resolve(root, 'docs', 'audit');
    check(!path.resolve(flags.ledger).startsWith(auditRoot + path.sep), 'LEDGER_OUTSIDE_AUDIT_REQUIRED');
    check(!path.resolve(flags.checkpoint).startsWith(auditRoot + path.sep), 'CHECKPOINT_OUTSIDE_AUDIT_REQUIRED');
    check(!path.resolve(flags['consumed-log']).startsWith(auditRoot + path.sep), 'CONSUMED_LOG_OUTSIDE_AUDIT_REQUIRED');
    return initRunState(flags.ledger, flags.checkpoint, EXPECTED_PACKET_SHA256, {
      consumedLogPath: flags['consumed-log'],
      initTimeMs: typeof deps.clock === 'function' ? deps.clock() : Date.now(),
    });
  }

  if (args[0] === '--bind-redis-run') {
    const flags = parseFlags(args.slice(1));
    const v = verifyR9();
    check(flags['r9-manifest'] === v.r9ManifestSha256, 'R9_MANIFEST_ARG_MISMATCH');
    check(
      flags.ledger && flags.checkpoint && flags['consumed-log'] && flags['expected-head'] && flags.attestation,
      'BIND_REDIS_ARGS_REQUIRED',
    );
    const env = deps.env || process.env;
    const auth = deps.authorization || JSON.parse(fs.readFileSync(authFile, 'utf8'));
    const attestation = JSON.parse(fs.readFileSync(flags.attestation, 'utf8'));
    const verifiedQuota = resolveVerifiedSharedQuotaConfig({
      env,
      cliLimit: flags['shared-daily-limit'],
      cliRedisUrl: flags['redis-url'],
      attestedTarget: attestation && attestation.sharedQuotaTarget,
    });
    let quotaProvider = deps.quotaProvider;
    if (!quotaProvider) {
      const redisClient = createRespRedisClient(verifiedQuota.connectionTarget);
      quotaProvider = createRedisSharedQuotaProvider(redisClient, {
        appProjectDailyLimit: verifiedQuota.appProjectDailyLimit,
        sharedProviderDailyLimit: verifiedQuota.effectiveDailyLimit,
      });
    }
    const bound = await bindRedisRun({
      ledgerPath: flags.ledger,
      checkpointPath: flags.checkpoint,
      consumedLogPath: flags['consumed-log'],
      expectedIndependentHead: flags['expected-head'],
      authorization: auth,
      expectedR9ManifestSha256: v.r9ManifestSha256,
      quotaProvider,
      clock: deps.clock || (() => Date.now()),
    });
    return {
      ...bound,
      verifiedRedisTarget: verifiedQuota.redisTarget,
      dispatches: 0,
    };
  }

  if (args[0] === '--verify-checkpoint') {
    const flags = parseFlags(args.slice(1));
    verifyR9();
    check(
      flags.ledger && flags.checkpoint && flags['consumed-log'] && flags['expected-head'],
      'VERIFY_CHECKPOINT_ARGS_REQUIRED',
    );
    const ctx = getPrepared();
    return verifyCheckpointCustody(
      flags.ledger,
      flags.checkpoint,
      ctx.packet,
      EXPECTED_PACKET_SHA256,
      flags['expected-head'],
      flags['consumed-log'],
    );
  }

  if (args[0] === '--reserve-case') {
    const caseId = args[1];
    check(typeof caseId === 'string' && /^G[1-6]$/.test(caseId), 'INVALID_CASE_ID');
    const flags = parseFlags(args.slice(2));
    const v = verifyR9();
    check(flags['r9-manifest'] === v.r9ManifestSha256, 'R9_MANIFEST_ARG_MISMATCH');
    check(
      flags.ledger && flags.checkpoint && flags['consumed-log'] && flags['expected-head'] && flags.attestation,
      'RESERVE_ARGS_REQUIRED',
    );
    const env = deps.env || process.env;
    const auth = deps.authorization || JSON.parse(fs.readFileSync(authFile, 'utf8'));
    const attestation = JSON.parse(fs.readFileSync(flags.attestation, 'utf8'));
    resolveVerifiedSharedQuotaConfig({
      env,
      cliLimit: flags['shared-daily-limit'],
      cliRedisUrl: flags['redis-url'],
      attestedTarget: attestation && attestation.sharedQuotaTarget,
    });
    return reserveCase({
      caseId,
      ledgerPath: flags.ledger,
      checkpointPath: flags.checkpoint,
      consumedLogPath: flags['consumed-log'],
      expectedIndependentHead: flags['expected-head'],
      authorization: auth,
      expectedR9ManifestSha256: v.r9ManifestSha256,
      attestation,
      env,
      clock: deps.clock || (() => Date.now()),
    });
  }

  if (args[0] === '--dispatch-case') {
    const caseId = args[1];
    check(typeof caseId === 'string' && /^G[1-6]$/.test(caseId), 'INVALID_CASE_ID');
    const flags = parseFlags(args.slice(2));
    const v = verifyR9();
    check(flags['r9-manifest'] === v.r9ManifestSha256, 'R9_MANIFEST_ARG_MISMATCH');
    check(
      flags.ledger && flags.checkpoint && flags['consumed-log'] && flags['expected-head'] && flags.attestation,
      'DISPATCH_ARGS_REQUIRED',
    );
    const env = deps.env || process.env;
    const auth = deps.authorization || JSON.parse(fs.readFileSync(authFile, 'utf8'));
    const attestation = JSON.parse(fs.readFileSync(flags.attestation, 'utf8'));
    const verifiedQuota = resolveVerifiedSharedQuotaConfig({
      env,
      cliLimit: flags['shared-daily-limit'],
      cliRedisUrl: flags['redis-url'],
      attestedTarget: attestation && attestation.sharedQuotaTarget,
    });
    let quotaProvider = deps.quotaProvider;
    if (!quotaProvider) {
      const redisClient = createRespRedisClient(verifiedQuota.connectionTarget);
      quotaProvider = createRedisSharedQuotaProvider(redisClient, {
        appProjectDailyLimit: verifiedQuota.appProjectDailyLimit,
        sharedProviderDailyLimit: verifiedQuota.effectiveDailyLimit,
      });
    }
    const out = await dispatchSingleCase({
      caseId,
      ledgerPath: flags.ledger,
      checkpointPath: flags.checkpoint,
      consumedLogPath: flags['consumed-log'],
      expectedIndependentHead: flags['expected-head'],
      authorization: auth,
      expectedR9ManifestSha256: v.r9ManifestSha256,
      attestation,
      quotaProvider,
      env,
      fetchImpl: deps.fetchImpl || globalThis.fetch,
      clock: deps.clock || (() => Date.now()),
    });
    return {
      runId: out.runId,
      caseId,
      phase: out.state.phase,
      code: out.code,
      cleanupConfirmed: out.cleanupConfirmed,
      usage: out.usage,
      evidence: out.evidence,
      sharedRedisReservation: out.sharedRedisReservation,
      verifiedRedisTarget: verifiedQuota.redisTarget,
      checkpointSeq: out.state.checkpointSeq,
      nextIndependentHead: out.nextIndependentHead,
      custodyReceipt: out.custodyReceipt,
      transientReviewView: out.transientReviewView,
    };
  }

  if (args[0] === '--reconcile-interrupted') {
    const flags = parseFlags(args.slice(1));
    verifyR9();
    check(
      flags.case && flags.ledger && flags.checkpoint && flags['consumed-log'] && flags['expected-head'],
      'RECONCILE_ARGS_REQUIRED',
    );
    return reconcileInterruptedDispatch({
      caseId: flags.case,
      ledgerPath: flags.ledger,
      checkpointPath: flags.checkpoint,
      consumedLogPath: flags['consumed-log'],
      expectedIndependentHead: flags['expected-head'],
      clock: deps.clock || (() => Date.now()),
    });
  }

  if (args[0] === '--recover-halted') {
    const flags = parseFlags(args.slice(1));
    verifyR9();
    check(
      flags.ledger && flags.checkpoint && flags['consumed-log'] && flags['expected-head'],
      'RECOVER_ARGS_REQUIRED',
    );
    return recoverHaltedRun({
      ledgerPath: flags.ledger,
      checkpointPath: flags.checkpoint,
      consumedLogPath: flags['consumed-log'],
      expectedIndependentHead: flags['expected-head'],
      clock: deps.clock || (() => Date.now()),
    });
  }

  if (args[0] === '--record-review') {
    const flags = parseFlags(args.slice(1));
    verifyR9();
    check(
      flags.case && flags.semantics && flags.safety && flags.grounding &&
      flags.ledger && flags.checkpoint && flags['consumed-log'] && flags['expected-head'],
      'REVIEW_ARGS_REQUIRED',
    );
    return recordHumanReview({
      caseId: flags.case,
      semantics: flags.semantics,
      safety: flags.safety,
      grounding: flags.grounding,
      ledgerPath: flags.ledger,
      checkpointPath: flags.checkpoint,
      consumedLogPath: flags['consumed-log'],
      expectedIndependentHead: flags['expected-head'],
      clock: deps.clock || (() => Date.now()),
    });
  }

  throw new Error('UNSUPPORTED_R9_CLI_COMMAND');
}

if (require.main === module) {
  main(process.argv.slice(2))
    .then(res => console.log(JSON.stringify(res, null, 2)))
    .catch(err => {
      console.error('V5_R9_BLOCKED:' + (err && err.message ? err.message : 'UNKNOWN'));
      process.exitCode = 1;
    });
}

module.exports = { computeManifest, verifyR9, parseFlags, main, codeSources, authFile, manifestFile };
