/**
 * Additive postgres-stability-r2 measurement binding.
 * Wires the bounded 18-cell PostgreSQL stability diagnostic onto the 3 already-frozen M3 V3 native binaries
 * (Helper V2, Broker V5, High-Res Pipe Pacer V1) with zero recompilation and zero edits to frozen r1/M3 files.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PG_STABILITY_SHA, ensure, hash, loadPacket, plans } from './pg-stability-core.mjs';
import { PG_BIN, fileHash } from './pg-stability-native.mjs';
import { computeLocalImportClosureR2 } from './timing-r2-harness.mjs';
import { TIMING_R2_SHA } from './timing-r2-core.mjs';
import { Win32JobBrokerClientV5 } from './timing-r2-win32-broker-client-v5.mjs';
import { HighResPipeTimerV3, verifyPeWinExeHeaderV3 } from './timing-r2-m3-highres-timer-v3.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

export const PG_R2_NAMESPACE = Object.freeze({
  packet: 'calibration/region-lab/postgres-stability-r3.proposed.json',
  receipt: 'calibration/region-lab/approval.postgres-stability-r3.json',
  registration: 'calibration/region-lab/pg-stability-r3-registration.pending.json',
  output: 'calibration/region-lab/pg-stability-runs',
  ledger: 'postgres-stability-r3-attempt-consumed.json',
});

export const FROZEN_PG_R2_BINARIES = Object.freeze({
  'calibration/region-lab/native/timing-r2-win32-power-status-v2.exe': '78a85817432785bdae54f6277623d4af5a306d271ce5d04c59c23832997b3a91',
  'calibration/region-lab/native/timing-r2-win32-job-broker-v5.exe': '4f472660be7d958311c9505dba64322efe50c424c6a35c58813ab9ea1599bf83',
  'calibration/region-lab/native/timing-r2-win32-highres-pacer-v1.exe': 'c6919ec72e0d9d98b3edda9773c42f7e349e91bcf3c8a8cd8056be292faa8a93',
});

// POST_TIMESTAMP_PRESERVED: consumed R2 attempt is historical, never reset or reused.
export const PRESERVED_PG_R2_ARTIFACTS = Object.freeze({
"calibration/region-lab/pg-stability-runs/postgres-stability-r2-attempt-consumed.json":"18988d6970d38d97e91f3ba85f79f8ff50360c26cbb14d1dc182ada55dc8386c",
"calibration/region-lab/pg-stability-runs/pg-stability-r2-20261203-correction2/manifest.json":"5092df9f935834569eee59b4f5f05c4b2aa735b65e5a20b857e3049a89ab80c7",
"calibration/region-lab/approval.postgres-stability-r2-v2.json":"b75b034f2e149d1b53f643044789c26c49f9dc92eb1b27e96e90d52b723e2f7c",

  'calibration/region-lab/postgres-stability-r1.proposed.json': PG_STABILITY_SHA,
  'calibration/region-lab/timing-r2-m3-measurement.v3.proposed.json': '386041fff98b434b62751f4aabba359b46932dc3979776a57b3d3d8e19b98cbc',
  'calibration/region-lab/timing-feasibility-runs/timing-r2-m3-20261203-v3-pacer-screen1/manifest.json': '77864e10f5313cbecc057dc72f4fdca378587abc6753ba79913c7fe1361d7eb4',
  'docs/audit/region-lab-calibration-2026-11-28/m3-v3-screen-result-20261203/independent-m3-v3-screen-decision.json': '2dbddc94f59110bcf3123afaec759af8cdcf0324059a3de29907fe5c2cf5f644',
  'calibration/region-lab/timing-feasibility-runs/timing-feasibility-r2-v3-attempt-consumed.json': 'bfb4e9b1c6a51ae7f217f91ff7ddb0f22e7528d8fcbf9a26d8a84b5fb1378727',
  'calibration/region-lab/timing-feasibility-runs/timing-feasibility-r2-attempt-consumed.json': '163682f68c363d6afb01d83bcb8d14e7877958f87411ab1c20ed7ac9e24994ee',
});

export const PG_R2_JS_ENTRIES = Object.freeze([
  'calibration/region-lab/lib/pg-stability-core.mjs',
  'calibration/region-lab/lib/pg-stability-native.mjs',
  'calibration/region-lab/lib/pg-stability-pool-v2.mjs',
  'calibration/region-lab/lib/pg-stability-worker-v2.mjs',
  'calibration/region-lab/lib/pg-stability-collector-v2.mjs',
  'calibration/region-lab/lib/pg-stability-r3-binding.mjs',
  'calibration/region-lab/lib/pg-stability-r3-runtime.mjs',
  'calibration/region-lab/lib/pg-stability-r3-campaign.mjs',
  'calibration/region-lab/lib/pg-stability-r2v2-guards.mjs',
  'calibration/region-lab/lib/pg-stability-r2v2-native.mjs',
  'calibration/region-lab/lib/pg-stability-r3-verifier.mjs',
  'calibration/region-lab/postgres-stability-r3.mjs',
  'calibration/region-lab/test/pg-stability-r3.test.mjs',
]);

export const PG_R2_NON_JS_ENTRIES = Object.freeze([
  'calibration/region-lab/run-authorized-pg-stability-r3.ps1',
]);

export const PG_REQUIRED_BINARIES = Object.freeze(['initdb.exe', 'postgres.exe', 'pg_ctl.exe', 'createdb.exe']);

const contexts = new WeakMap();

export function safePgR2Path(root, rel, { missing = false } = {}) {
  ensure(
    typeof rel === 'string' &&
      !path.isAbsolute(rel) &&
      !rel.includes('\\') &&
      !rel.includes(':') &&
      rel.split('/').every((p) => p && p !== '.' && p !== '..'),
    'R2_PATH',
  );
  const realRoot = path.resolve(root);
  const full = path.resolve(root, rel);
  ensure(full.startsWith(realRoot + path.sep), 'R2_ESCAPE');
  let current = realRoot;
  ensure(!fs.lstatSync(current).isSymbolicLink(), 'R2_ROOT_SYMLINK');
  for (const seg of rel.split('/')) {
    current = path.join(current, seg);
    if (!fs.existsSync(current)) {
      ensure(missing, 'R2_MISSING:' + rel);
      continue;
    }
    ensure(!fs.lstatSync(current).isSymbolicLink(), 'R2_SYMLINK');
  }
  return full;
}

const readJSON = (root, rel) => {
  const full = safePgR2Path(root, rel);
  ensure(fs.statSync(full).size <= (rel.endsWith('proposed.json') ? 8388608 : 2097152), 'R2_JSON_CAP');
  return JSON.parse(fs.readFileSync(full, 'utf8'));
};

export function pgBinaryHashes(pgBinDir = PG_BIN) {
  const out = {};
  for (const name of PG_REQUIRED_BINARIES) {
    const full = path.join(pgBinDir, name);
    ensure(fs.existsSync(full), 'R2_PG_BINARY_MISSING:' + name);
    out[name] = fileHash(full);
  }
  return out;
}

export function pgStabilityR3ExpectedInventory(root = ROOT) {
  const prior='calibration/region-lab/postgres-stability-r2.v2.proposed.json';
  ensure(fileHash(safePgR2Path(root,prior))==='c2c778f8b03b371a99f3bc4958ed187b0275da8eef8568b6b465a79838a79a2c','R2_REJECTED_BASELINE_DRIFT');
  const baseline=readJSON(root,prior).sourcePins;
  const closure = computeLocalImportClosureR2(PG_R2_JS_ENTRIES, root);
  const keys = [
    ...new Set([
      prior,
      ...Object.keys(baseline),
      ...Object.keys(FROZEN_PG_R2_BINARIES),
      ...Object.keys(PRESERVED_PG_R2_ARTIFACTS),
      ...PG_R2_JS_ENTRIES,
      ...PG_R2_NON_JS_ENTRIES,
      ...closure,
    ]),
  ].sort();
  const pins = Object.fromEntries(keys.map((p) => [p, fileHash(safePgR2Path(root, p))]));
  for (const [p, expected] of Object.entries({ ...baseline, ...FROZEN_PG_R2_BINARIES, ...PRESERVED_PG_R2_ARTIFACTS })) {
    ensure(pins[p] === expected, 'R2_BASELINE_DRIFT:' + p);
  }
  // Confirm frozen high-res pacer binary is x64 GUI PE (/target:winexe).
  verifyPeWinExeHeaderV3(fs.readFileSync(safePgR2Path(root, 'calibration/region-lab/native/timing-r2-win32-highres-pacer-v1.exe')));
  return pins;
}

export function validatePgR2Proposal(pkg, { root = ROOT } = {}) {
  const basePacket = loadPacket();
  ensure(
    pkg?.format === 'stressforge-pg-stability-r3-measurement-v1' &&
      pkg.executable === false &&
      pkg.nativeExecutionAuthorized === false &&
      pkg.attemptsAuthorized === 0 &&
      pkg.noGlobalTimerMutation === true &&
      pkg.automaticRetry === false,
    'R2_PROPOSAL_ONLY',
  );
  ensure(
    pkg.parentProposalSha256 === PG_STABILITY_SHA &&
      hash(pkg.validity) === hash(basePacket.validity) &&
      hash(pkg.workload) === hash(basePacket.workload) &&
      hash(pkg.plans) === hash(plans(basePacket)) &&
      hash(pkg.namespace) === hash(PG_R2_NAMESPACE),
    'R2_METHOD_CHANGED',
  );
  ensure(hash(pkg.frozenNativeBinaries) === hash(FROZEN_PG_R2_BINARIES), 'R2_FROZEN_BINARIES');
  ensure(hash(pkg.preservedArtifacts) === hash(PRESERVED_PG_R2_ARTIFACTS), 'R2_PRESERVED_ARTIFACTS');

  const expectedPgBins = pgBinaryHashes(pkg.postgresBinaries?.directory ?? PG_BIN);
  ensure(
    pkg.postgresBinaries?.directory === PG_BIN && hash(pkg.postgresBinaries.sha256) === hash(expectedPgBins),
    'R2_POSTGRES_BINARIES',
  );

  const expectedPins = pgStabilityR3ExpectedInventory(root);
  ensure(pkg.sourcePins && Object.keys(pkg.sourcePins).length >= 20 && pkg.inventorySha256 === hash(pkg.sourcePins), 'R2_SOURCE_INVENTORY');
  ensure(hash(Object.keys(pkg.sourcePins).sort()) === hash(Object.keys(expectedPins)), 'R2_COMPLETE_CLOSURE');
  for (const [p, h] of Object.entries(expectedPins)) {
    ensure(pkg.sourcePins[p] === h, 'R2_PIN:' + p);
  }
  ensure(/^pg-stability-r3-[a-z0-9-]{1,40}$/.test(pkg.runId), 'R2_RUN_ID');
  return { verified: true, sourceCount: Object.keys(pkg.sourcePins).length, measurementAuthorized: false };
}

export function getPgR2Context(binding) {
  const c = contexts.get(binding);
  ensure(c, 'R2_PRIVATE_BINDING_REQUIRED');
  return c;
}

export function createPgR2TestBinding({
  createBroker,
  createPacer,
  assertStart = () => {},
  helperSha = Object.values(FROZEN_PG_R2_BINARIES)[0],
  pacerSha = Object.values(FROZEN_PG_R2_BINARIES)[2],
} = {}) {
  ensure(typeof createBroker === 'function', 'R2_TEST_BROKER_REQUIRED');
  ensure(typeof createPacer === 'function', 'R2_TEST_PACER_REQUIRED');
  const b = Object.freeze({});
  const sessions = new Set();
  const pacers = new Set();
  const workers = new Set();
  contexts.set(
    b,
    Object.freeze({
      testOnly: true,
      sessions,
      pacers,
      workers,
      abortFence: () => {},
      registerSession: (s) => sessions.add(s),
      unregisterSession: (s) => sessions.delete(s),
      registerPacer: (p) => pacers.add(p),
      unregisterPacer: (p) => pacers.delete(p),
      helperSha,
      pacerSha,
      receipt: {
        proposalSha256: PG_STABILITY_SHA,
        measurementExecution: 'explicitly_authorized',
        attemptsAuthorized: 1,
        attemptConsumed: false,
      },
      brokerReceipt: {
        proposalSha256: TIMING_R2_SHA,
        stageAEngineeringAuthorized: true,
        stageBCompilationAndNativeAuthorized: false,
        stageCPhysicalMeasurementAuthorized: false,
      },
      createBroker,
      createPacer,
      assertStart,
    }),
  );
  return b;
}

export function preparePgR2PhysicalBinding({ root = ROOT } = {}) {
  const reg = readJSON(root, PG_R2_NAMESPACE.registration);
  ensure(reg.format === 'stressforge-pg-stability-r3-registration-v1' && reg.state === 'independently-reviewed', 'R2_PHYSICAL_REGISTRATION_PENDING');
  const pkg = readJSON(root, PG_R2_NAMESPACE.packet);
  validatePgR2Proposal(pkg, { root });
  const receipt = readJSON(root, PG_R2_NAMESPACE.receipt);

  const packageSha = fileHash(safePgR2Path(root, PG_R2_NAMESPACE.packet));
  const receiptSha = fileHash(safePgR2Path(root, PG_R2_NAMESPACE.receipt));
  const registrationSha = fileHash(safePgR2Path(root, PG_R2_NAMESPACE.registration));

  const [helperSha, brokerSha, pacerSha] = Object.values(FROZEN_PG_R2_BINARIES);
  ensure(
    receipt.format === 'stressforge-pg-stability-r3-approval-v1' &&
      receipt.proposalSha256 === PG_STABILITY_SHA &&
      receipt.measurementExecution === 'explicitly_authorized' &&
      receipt.attemptsAuthorized === 1 &&
      receipt.attemptConsumed === false &&
      receipt.automaticRetry === false &&
      receipt.pgStabilityR3 === true &&
      receipt.m3V3FrozenRuntimeAuthorized === true &&
      receipt.noGlobalTimerMutation === true &&
      receipt.powerHelperV2Sha256 === helperSha &&
      receipt.brokerV5Sha256 === brokerSha &&
      receipt.highResPacerV1Sha256 === pacerSha &&
      receipt.packageSha256 === packageSha &&
      reg.packageSha256 === packageSha &&
      receipt.approvedRunId === pkg.runId &&
      reg.approvedRunId === pkg.runId &&
      receipt.finalSourceInventorySha256 === pkg.inventorySha256 &&
      reg.sourceInventorySha256 === pkg.inventorySha256,
    'R2_EXACT_OWNER_RECEIPT',
  );
  ensure(
    pkg.runtime?.platform === process.platform &&
      pkg.runtime.arch === process.arch &&
      pkg.runtime.node === process.version &&
      pkg.runtime.nodeExecutableSha256 === fileHash(process.execPath) &&
      pkg.runtime.osRelease === os.release(),
    'R2_RUNTIME_DRIFT',
  );

  // Scoped authorization adapter for the frozen M3 V3 Broker V5 + Helper V2 modules (never exposed outside private context).
  const brokerReceipt = Object.freeze({
    format: 'stressforge-timing-feasibility-r2-approval-v1',
    proposalSha256: TIMING_R2_SHA,
    measurementExecution: 'explicitly_authorized',
    attemptConsumed: false,
    stageAEngineeringAuthorized: true,
    stageBCompilationAndNativeAuthorized: true,
    stageCPhysicalMeasurementAuthorized: true,
    attemptsAuthorized: 1,
    automaticRetry: false,
    pgStabilityR3DerivedFromReceiptSha256: receiptSha,
  });

  const b = Object.freeze({});
  let starts = 0;
  let aborted = false;
  const sessions = new Set();
  const pacers = new Set();
  const workers = new Set();
  const output = safePgR2Path(root, PG_R2_NAMESPACE.output, { missing: true });

  const assertEvidencePins = () => {
    ensure(
        fileHash(safePgR2Path(root, PG_R2_NAMESPACE.receipt)) === receiptSha &&
        fileHash(safePgR2Path(root, PG_R2_NAMESPACE.registration)) === registrationSha,
      'R2_APPROVAL_DRIFT',
    );
    validatePgR2Proposal(pkg, { root });
    ensure(fileHash(safePgR2Path(root, PG_R2_NAMESPACE.packet)) === packageSha, 'R2_PACKAGE_DRIFT');
  };

  const assertPins = () => {ensure(!aborted,'R2_CAMPAIGN_FENCED');assertEvidencePins();};
  const assertLedger = () => {
    const ledger = JSON.parse(fs.readFileSync(path.join(output, PG_R2_NAMESPACE.ledger), 'utf8'));
    ensure(ledger.runId === pkg.runId && ledger.packageSha256 === packageSha, 'R2_LEDGER_REQUIRED');
  };

  contexts.set(
    b,
    Object.freeze({
      testOnly: false,
      receipt,
      brokerReceipt,
      helperSha,
      brokerSha,
      pacerSha,
      packageSha,
      receiptSha,
      registrationSha,
      pkg,
      root,
      output,
      sessions,
      pacers,
      workers,
      abortFence: () => {
        aborted = true;
      },
      registerSession: (s) => sessions.add(s),
      unregisterSession: (s) => sessions.delete(s),
      registerPacer: (p) => pacers.add(p),
      unregisterPacer: (p) => pacers.delete(p),
      assertPins,
      assertEvidencePins,
      assertStart: () => {
        ensure(!aborted, 'R2_CAMPAIGN_FENCED');
        assertPins();
        assertLedger();
        // 1 preflight + 18 cells = 19 broker sessions max.
        ensure(++starts <= 19, 'R2_BROKER_SESSION_LIMIT');
      },
      createBroker: (opts = {}) =>
        new Win32JobBrokerClientV5({
          ...opts,
          receipt: brokerReceipt,
          mode: 'power-status-v2',
          expectedHelperBinarySha256: helperSha,
          expectedBrokerBinarySha256: brokerSha,
        }),
      createPacer: (opts = {}) => {
        ensure(!aborted, 'R2_CAMPAIGN_FENCED');
        assertPins();
        assertLedger();
        return new HighResPipeTimerV3({
          ...opts,
          binaryPath: safePgR2Path(root, 'calibration/region-lab/native/timing-r2-win32-highres-pacer-v1.exe'),
          expectedBinarySha256: pacerSha,
        });
      },
    }),
  );
  return b;
}
