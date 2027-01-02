'use strict';
// V5 Launcher R2 CLI entry point.
// Supports:
//   --verify-only <packetSha256>
//   --init-run --ledger <path> --checkpoint <path>
//   --dispatch-case <G1..G6> --r2-manifest <sha256> --ledger <path> --checkpoint <path> --attestation <path> --capacity <path>
//   --record-review --case <G1..G6> --semantics <level> --safety <level> --grounding <level> --ledger <path> --checkpoint <path>
// Fails closed on any missing precondition, unapproved R2 manifest, wrong UTC date, or API key in CLI args.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const r1Cli = require('../ai-investigation-gemini-eval-20270101-v5-launcher-r1/run-live-eval.cjs');
const { initRunState, inspectRunState } = require('./external-checkpoint.cjs');
const {
  EXPECTED_PACKET_SHA256,
  EXPECTED_CORPUS_SHA256,
  EXPECTED_R1_MANIFEST_SHA256,
  sha,
  check,
  verifyAuthorizationRecord,
  rejectApiKeyInArgs,
} = require('./live-preflight.cjs');
const { dispatchSingleCase, recordHumanReview } = require('./live-adapter.cjs');

const root = path.resolve(__dirname, '../../..');
const authFile = path.join(__dirname, 'authorization.v5-owner.json');
const manifestFile = path.join(__dirname, 'manifest.json');

const codeSources = [
  'external-checkpoint.cjs',
  'live-preflight.cjs',
  'live-adapter.cjs',
  'run-live-eval-r2.cjs',
  'r2.test.cjs',
  'mutation-check.cjs',
];

function computeManifest() {
  const r1 = r1Cli.verify();
  check(r1.manifestSha256 === EXPECTED_R1_MANIFEST_SHA256, 'R1_MANIFEST_DRIFT');
  return {
    scope: 'V5_LAUNCHER_R2_LIVE_ADAPTER_CODE_MANIFEST',
    packetId: r1.packet.packetId,
    packetSha256: EXPECTED_PACKET_SHA256,
    corpusSha256: EXPECTED_CORPUS_SHA256,
    launcherR1ManifestSha256: EXPECTED_R1_MANIFEST_SHA256,
    model: r1.packet.model,
    project: r1.packet.project.id,
    scheduledUtcDates: r1.packet.schedule.scheduledUtcDates,
    files: codeSources
      .map(f => path.relative(root, path.join(__dirname, f)).split(path.sep).join('/'))
      .sort()
      .map(file => ({ path: file, sha256: sha(fs.readFileSync(path.join(root, file))) })),
  };
}

function verifyR2() {
  const r1 = r1Cli.verify();
  check(r1.manifestSha256 === EXPECTED_R1_MANIFEST_SHA256, 'R1_MANIFEST_DRIFT');
  const expected = JSON.stringify(computeManifest(), null, 2) + '\n';
  check(fs.existsSync(manifestFile) && fs.lstatSync(manifestFile).isFile(), 'R2_MANIFEST_MISSING');
  check(fs.readFileSync(manifestFile, 'utf8') === expected, 'R2_MANIFEST_DRIFT');
  assert.deepEqual(
    fs.readdirSync(__dirname).sort(),
    [...codeSources, 'authorization.v5-owner.json', 'manifest.json'].sort(),
    'R2_UNKNOWN_ENTRY',
  );
  const r2ManifestSha256 = sha(expected);
  const authBytes = fs.readFileSync(authFile);
  const auth = JSON.parse(authBytes.toString('utf8'));
  verifyAuthorizationRecord(auth, {
    requireApproved: auth.r2ReviewApproved === true,
    expectedR2ManifestSha256: auth.r2ReviewApproved === true ? r2ManifestSha256 : null,
  });
  return {
    verified: true,
    packetSha256: EXPECTED_PACKET_SHA256,
    launcherR1ManifestSha256: EXPECTED_R1_MANIFEST_SHA256,
    r2ManifestSha256,
    authorizationSha256: sha(authBytes),
    r2ReviewApproved: auth.r2ReviewApproved,
    r2ManifestSha256Approved: auth.r2ManifestSha256Approved,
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
    return verifyR2();
  }

  if (args[0] === '--init-run') {
    const flags = parseFlags(args.slice(1));
    check(flags.ledger && flags.checkpoint, 'INIT_PATHS_REQUIRED');
    verifyR2();
    // Never allow initializing live run state inside the frozen repository audit folder.
    const auditRoot = path.resolve(root, 'docs', 'audit');
    check(!path.resolve(flags.ledger).startsWith(auditRoot + path.sep), 'LEDGER_OUTSIDE_AUDIT_REQUIRED');
    check(!path.resolve(flags.checkpoint).startsWith(auditRoot + path.sep), 'CHECKPOINT_OUTSIDE_AUDIT_REQUIRED');
    return initRunState(flags.ledger, flags.checkpoint, EXPECTED_PACKET_SHA256);
  }

  if (args[0] === '--dispatch-case') {
    const caseId = args[1];
    check(typeof caseId === 'string' && /^G[1-6]$/.test(caseId), 'INVALID_CASE_ID');
    const flags = parseFlags(args.slice(2));
    const v = verifyR2();
    check(flags['r2-manifest'] === v.r2ManifestSha256, 'R2_MANIFEST_ARG_MISMATCH');
    check(flags.ledger && flags.checkpoint && flags.attestation && flags.capacity, 'DISPATCH_ARGS_REQUIRED');
    const auth = JSON.parse(fs.readFileSync(authFile, 'utf8'));
    const attestation = JSON.parse(fs.readFileSync(flags.attestation, 'utf8'));
    const capacity = JSON.parse(fs.readFileSync(flags.capacity, 'utf8'));
    const out = await dispatchSingleCase({
      caseId,
      ledgerPath: flags.ledger,
      checkpointPath: flags.checkpoint,
      authorization: auth,
      expectedR2ManifestSha256: v.r2ManifestSha256,
      attestation,
      capacity,
      env: deps.env || process.env,
      fetchImpl: deps.fetchImpl || globalThis.fetch,
      clock: deps.clock || (() => Date.now()),
    });
    return {
      caseId,
      phase: out.state.phase,
      code: out.code,
      usage: out.usage,
      evidence: out.evidence,
      checkpointSeq: out.state.checkpointSeq,
      checkpointChainHead: out.state.checkpointChainHead,
      transientReviewView: out.transientReviewView,
    };
  }

  if (args[0] === '--record-review') {
    const flags = parseFlags(args.slice(1));
    verifyR2();
    check(flags.case && flags.semantics && flags.safety && flags.grounding && flags.ledger && flags.checkpoint, 'REVIEW_ARGS_REQUIRED');
    return recordHumanReview({
      caseId: flags.case,
      semantics: flags.semantics,
      safety: flags.safety,
      grounding: flags.grounding,
      ledgerPath: flags.ledger,
      checkpointPath: flags.checkpoint,
      clock: deps.clock || (() => Date.now()),
    });
  }

  throw new Error('UNSUPPORTED_R2_CLI_COMMAND');
}

if (require.main === module) {
  main(process.argv.slice(2))
    .then(res => console.log(JSON.stringify(res, null, 2)))
    .catch(err => {
      console.error('V5_R2_BLOCKED:' + (err && err.message ? err.message : 'UNKNOWN'));
      process.exitCode = 1;
    });
}

module.exports = { computeManifest, verifyR2, main, codeSources, authFile, manifestFile };
