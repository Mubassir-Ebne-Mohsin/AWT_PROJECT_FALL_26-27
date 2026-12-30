// V3 (additive) derived from frozen lib/timing-r2-m3-binding-v2.mjs for the M3 V3 high-res pipe-pacer scheduler.
/** M3 V3 measurement binding. Engineering is permitted; physical registration remains pending until separate owner authorization. */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { Win32JobBrokerClientV5 } from './timing-r2-win32-broker-client-v5.mjs';
import { computeLocalImportClosureR2 } from './timing-r2-harness.mjs';
import { TIMING_R2_SHA, hashR2, ensureR2 as ensure, makePlansR2, packetR2, authorizationR2 } from './timing-r2-core.mjs';
import { PINNED_CSC_SHA256 } from './timing-r2-stage-b-runner.mjs';
import {
  PACER_SOURCE_REL,
  PACER_BINARY_REL,
  PACER_BUILD_FLAGS,
  PACER_COMPILER_DEFAULT,
  auditHighResPacerCSharpSafetyV1,
  buildHighResPacerBinaryV3,
  HighResPipeTimerV3,
} from './timing-r2-m3-highres-timer-v3.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
export const M3_V3_NAMESPACE = Object.freeze({
  packet: 'calibration/region-lab/timing-r2-m3-measurement.v3.proposed.json',
  receipt: 'calibration/region-lab/approval.timing-r2-m3-v3.json',
  registration: 'calibration/region-lab/timing-r2-m3-registration.v3.pending.json',
  output: 'calibration/region-lab/timing-feasibility-runs',
  ledger: 'timing-feasibility-r2-v3-attempt-consumed.json',
  pacerSource: PACER_SOURCE_REL,
  pacerBinary: PACER_BINARY_REL,
});
export const V8_PACKET = 'calibration/region-lab/timing-feasibility-r2-stage-b-v8.proposed.json';
export const V8_PACKET_SHA = '035a4fae09ca9ec0c46b9fd296c5d9a1400c6f0334b80cde2a2d02c47aaf360f';
export const FROZEN_M3_BINARIES = Object.freeze({
  'calibration/region-lab/native/timing-r2-win32-power-status-v2.exe': '78a85817432785bdae54f6277623d4af5a306d271ce5d04c59c23832997b3a91',
  'calibration/region-lab/native/timing-r2-win32-job-broker-v5.exe': '4f472660be7d958311c9505dba64322efe50c424c6a35c58813ab9ea1599bf83',
});
export const M3_PROVENANCE = Object.freeze({
  'docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v8-run-20261203/helper-v2-build-provenance.json': '5d67521179c1ac94c81a3b032f68225b90ad259b29f97a823d7f244018bed1a7',
  'docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v8-run-20261203/broker-v5-build-provenance.json': '6c897341da2936ed6ee0667d91093bb20ff060fc045160d667ad25fd4f132621',
  'docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v8-review-20261203/independent-m2-evidence-decision.json': '2fd638b834fba38487a73b4d229d0d6a676e3c2b205fd72f529c01e491383082',
});
export const PRESERVED_V2_ARTIFACTS = Object.freeze({
  'calibration/region-lab/timing-r2-m3-engineering.v2.proposed.json': '5eb7ba611787f4a3b631eed4f64557885cc7f99766a2e77d87a4ee9b7216f401',
  'calibration/region-lab/timing-r2-m3-measurement.v2.proposed.json': '0e9ed1c8cfefca6472d92187bdb031d84cb81e94d74f1892182b7fe1333aef4c',
  'calibration/region-lab/timing-feasibility-runs/timing-feasibility-r2-attempt-consumed.json': '163682f68c363d6afb01d83bcb8d14e7877958f87411ab1c20ed7ac9e24994ee',
  'calibration/region-lab/approval.timing-r2-m3-v2.json': '4b6d6f9af05398754f6242c040eee71f4ae7016c436f7f30eb957dad194631a1',
  'calibration/region-lab/timing-feasibility-runs/timing-r2-m3-20261203-cleanup2-screen1/manifest.json': '1a5222885af046efe4b521af32ab54476343495c29193ab7290ea8ab6f5fc1ab',
});
export const M3_V3_JS_ENTRIES = Object.freeze(
  [
    'core',
    'highres-timer-v3',
    'binding-v3',
    'session-v3',
    'proxy',
    'workers',
    'collector',
    'cleanup-proof-v2',
    'cleanup-proof-v3',
    'runtime-v3',
    'campaign-v3',
    'resource-worker',
    'echo-worker',
    'verifier-v3',
  ]
    .map((n) => 'calibration/region-lab/lib/timing-r2-m3-' + n + '.mjs')
    .concat([
      'calibration/region-lab/timing-feasibility-r2-m3-v3.mjs',
      'calibration/region-lab/test/timing-r2-m3-v3.test.mjs',
    ]),
);
export const M3_V3_NON_JS_ENTRIES = Object.freeze([
  PACER_SOURCE_REL,
  'calibration/region-lab/run-authorized-m3-v3.ps1',
]);

const contexts = new WeakMap();
const fileHash = (p) => hashR2(fs.readFileSync(p));

export function safeM3PathV3(root, rel, { missing = false } = {}) {
  ensure(
    typeof rel === 'string' &&
      !path.isAbsolute(rel) &&
      !rel.includes('\\') &&
      !rel.includes(':') &&
      rel.split('/').every((p) => p && p !== '.' && p !== '..'),
    'M3_V3_PATH',
  );
  const realRoot = path.resolve(root);
  const full = path.resolve(root, rel);
  ensure(full.startsWith(realRoot + path.sep), 'M3_V3_ESCAPE');
  let current = realRoot;
  ensure(!fs.lstatSync(current).isSymbolicLink(), 'M3_V3_ROOT_SYMLINK');
  for (const p of rel.split('/')) {
    current = path.join(current, p);
    if (!fs.existsSync(current)) {
      ensure(missing, 'M3_V3_MISSING:' + rel);
      continue;
    }
    ensure(!fs.lstatSync(current).isSymbolicLink(), 'M3_V3_SYMLINK');
  }
  return full;
}

const readJSON = (r, p) => {
  const f = safeM3PathV3(r, p);
  ensure(fs.statSync(f).size <= 2097152, 'M3_V3_JSON_CAP');
  return JSON.parse(fs.readFileSync(f));
};

export function m3V3ExpectedInventory(root = ROOT) {
  ensure(fileHash(safeM3PathV3(root, V8_PACKET)) === V8_PACKET_SHA, 'M3_V3_V8_PACKET_CHANGED');
  const base = readJSON(root, V8_PACKET).pinnedStageBExecutableHarness.stageBSourceClosurePins;
  const closure = computeLocalImportClosureR2(M3_V3_JS_ENTRIES, root);
  const keys = [
    ...new Set([
      ...Object.keys(base),
      ...Object.keys(FROZEN_M3_BINARIES),
      ...Object.keys(M3_PROVENANCE),
      ...Object.keys(PRESERVED_V2_ARTIFACTS),
      ...M3_V3_JS_ENTRIES,
      ...M3_V3_NON_JS_ENTRIES,
      ...closure,
    ]),
  ].sort();
  const pins = Object.fromEntries(keys.map((p) => [p, fileHash(safeM3PathV3(root, p))]));
  for (const [p, h] of Object.entries({ ...base, ...FROZEN_M3_BINARIES, ...M3_PROVENANCE, ...PRESERVED_V2_ARTIFACTS })) {
    ensure(pins[p] === h, 'M3_V3_BASELINE_DRIFT:' + p);
  }
  auditHighResPacerCSharpSafetyV1(fs.readFileSync(safeM3PathV3(root, PACER_SOURCE_REL), 'utf8'));
  return pins;
}

export function verifyM3EngineeringV3(manifest, { root = ROOT } = {}) {
  ensure(
    manifest?.format === 'stressforge-r2-m3-engineering-v3' &&
      manifest.nativeExecutionAuthorized === false &&
      manifest.attemptsAuthorized === 0 &&
      manifest.noGlobalTimerMutation === true,
    'M3_V3_ENGINEERING_MANIFEST',
  );
  const pins = m3V3ExpectedInventory(root);
  ensure(hashR2(Object.keys(manifest.sourcePins ?? {}).sort()) === hashR2(Object.keys(pins)), 'M3_V3_ENGINEERING_CLOSURE');
  for (const [p, h] of Object.entries(pins)) {
    ensure(manifest.sourcePins[p] === h, 'M3_V3_ENGINEERING_PIN:' + p);
  }
  ensure(manifest.sourceInventorySha256 === hashR2(manifest.sourcePins), 'M3_V3_ENGINEERING_INVENTORY');
  return { verified: true, sourceCount: Object.keys(pins).length, nativeExecuted: false };
}

export function validateM3ProposalV3(pkg, { root = ROOT } = {}) {
  ensure(
    pkg?.format === 'stressforge-timing-r2-m3-measurement-v3' &&
      pkg.executable === false &&
      pkg.nativeExecutionAuthorized === false &&
      pkg.attemptsAuthorized === 0 &&
      pkg.noGlobalTimerMutation === true,
    'M3_V3_PROPOSAL_ONLY',
  );
  ensure(
    pkg.proposalSha256 === TIMING_R2_SHA &&
      hashR2(pkg.limits) === hashR2(packetR2().limits) &&
      hashR2(pkg.plans) === hashR2(makePlansR2()) &&
      hashR2(pkg.namespace) === hashR2(M3_V3_NAMESPACE),
    'M3_V3_METHOD_CHANGED',
  );
  ensure(hashR2(pkg.frozenBinaries) === hashR2(FROZEN_M3_BINARIES), 'M3_V3_FROZEN_BINARY_IDENTITY');
  ensure(hashR2(pkg.frozenProvenance) === hashR2(M3_PROVENANCE), 'M3_V3_FROZEN_PROVENANCE');
  ensure(hashR2(pkg.preservedV2Artifacts) === hashR2(PRESERVED_V2_ARTIFACTS), 'M3_V3_PRESERVED_V2_ARTIFACTS');

  const spec = pkg.pacerBuildSpec;
  ensure(
    spec &&
      spec.compilerExecutable === PACER_COMPILER_DEFAULT &&
      spec.compilerSha256 === PINNED_CSC_SHA256 &&
      spec.sourceFile === PACER_SOURCE_REL &&
      spec.outputBinary === PACER_BINARY_REL &&
      Array.isArray(spec.flags) &&
      hashR2(spec.flags) === hashR2([...PACER_BUILD_FLAGS]) &&
      !spec.flags.some((f) => String(f).toLowerCase().includes('deterministic')) &&
      spec.oneBuildAndFreeze === true &&
      spec.noGlobalTimerMutation === true,
    'M3_V3_PACER_BUILD_SPEC',
  );
  ensure(fs.existsSync(spec.compilerExecutable) && fileHash(spec.compilerExecutable) === PINNED_CSC_SHA256, 'M3_V3_COMPILER_SHA');

  const expectedPins = m3V3ExpectedInventory(root);
  ensure(pkg.sourcePins && Object.keys(pkg.sourcePins).length >= 50 && pkg.inventorySha256 === hashR2(pkg.sourcePins), 'M3_V3_SOURCE_INVENTORY');
  ensure(hashR2(Object.keys(pkg.sourcePins).sort()) === hashR2(Object.keys(expectedPins)), 'M3_V3_COMPLETE_EXECUTION_CLOSURE');
  for (const [p, h] of Object.entries(expectedPins)) {
    ensure(pkg.sourcePins[p] === h, 'M3_V3_PIN:' + p);
  }
  ensure(spec.sourceSha256 === expectedPins[PACER_SOURCE_REL], 'M3_V3_PACER_SOURCE_SHA');
  ensure(/^timing-r2-[a-z0-9-]{1,50}$/.test(pkg.runId), 'M3_V3_RUN_ID');
  return { verified: true, sourceCount: Object.keys(pkg.sourcePins).length, stageCAuthorized: false };
}

export function getM3ContextV3(binding) {
  const c = contexts.get(binding);
  ensure(c, 'M3_V3_PRIVATE_BINDING_REQUIRED');
  return c;
}

export function createM3TestBindingV3({
  createBroker,
  createPacer,
  buildPacer = null,
  assertStart = () => {},
  helperSha = Object.values(FROZEN_M3_BINARIES)[0],
} = {}) {
  ensure(typeof createBroker === 'function', 'M3_V3_TEST_BROKER_REQUIRED');
  ensure(typeof createPacer === 'function', 'M3_V3_TEST_PACER_REQUIRED');
  const b = Object.freeze({});
  const sessions = new Set();
  const pacers = new Set();
  contexts.set(
    b,
    Object.freeze({
      testOnly: true,
      sessions,
      pacers,
      abortFence: () => {},
      registerSession: (s) => sessions.add(s),
      unregisterSession: (s) => sessions.delete(s),
      registerPacer: (p) => pacers.add(p),
      unregisterPacer: (p) => pacers.delete(p),
      helperSha,
      receipt: {
        proposalSha256: TIMING_R2_SHA,
        stageAEngineeringAuthorized: true,
        stageBCompilationAndNativeAuthorized: false,
        stageCPhysicalMeasurementAuthorized: false,
      },
      createBroker,
      createPacer,
      buildPacer,
      getPacerBinarySha256: () => null,
      assertStart,
    }),
  );
  return b;
}

export function prepareM3PhysicalBindingV3({ root = ROOT } = {}) {
  const reg = readJSON(root, M3_V3_NAMESPACE.registration);
  ensure(reg.state === 'independently-reviewed', 'M3_V3_PHYSICAL_REGISTRATION_PENDING');
  const pkg = readJSON(root, M3_V3_NAMESPACE.packet);
  validateM3ProposalV3(pkg, { root });
  const receipt = readJSON(root, M3_V3_NAMESPACE.receipt);
  authorizationR2(receipt, { stage: 'stageC' });

  const packageSha = fileHash(safeM3PathV3(root, M3_V3_NAMESPACE.packet));
  const receiptSha = fileHash(safeM3PathV3(root, M3_V3_NAMESPACE.receipt));
  const registrationSha = fileHash(safeM3PathV3(root, M3_V3_NAMESPACE.registration));

  ensure(
    receipt.powerHelperV2Sha256 === Object.values(FROZEN_M3_BINARIES)[0] &&
      receipt.brokerV5Sha256 === Object.values(FROZEN_M3_BINARIES)[1] &&
      receipt.pacerSourceSha256 === pkg.pacerBuildSpec.sourceSha256 &&
      receipt.compilerSha256 === PINNED_CSC_SHA256,
    'M3_V3_RECEIPT_BINARIES',
  );
  ensure(
    receipt.m3Integration === true &&
      receipt.m3HighResPacerV3 === true &&
      receipt.pacerBuildAuthorized === true &&
      receipt.noGlobalTimerMutation === true &&
      receipt.packageSha256 === packageSha &&
      reg.packageSha256 === packageSha &&
      receipt.approvedRunId === pkg.runId &&
      reg.approvedRunId === pkg.runId &&
      receipt.finalSourceInventorySha256 === pkg.inventorySha256 &&
      reg.sourceInventorySha256 === pkg.inventorySha256,
    'M3_V3_EXACT_OWNER_RECEIPT',
  );
  ensure(
    pkg.runtime?.platform === process.platform &&
      pkg.runtime.arch === process.arch &&
      pkg.runtime.node === process.version &&
      pkg.runtime.nodeExecutableSha256 === fileHash(process.execPath) &&
      pkg.runtime.osRelease === os.release(),
    'M3_V3_RUNTIME_DRIFT',
  );

  const b = Object.freeze({});
  let starts = 0;
  let aborted = false;
  let pacerBuiltSha = null;
  let pacerBuildCalled = false;
  const sessions = new Set();
  const pacers = new Set();
  const output = safeM3PathV3(root, M3_V3_NAMESPACE.output, { missing: true });

  const assertPins = () => {
    ensure(
      !aborted &&
        fileHash(safeM3PathV3(root, M3_V3_NAMESPACE.receipt)) === receiptSha &&
        fileHash(safeM3PathV3(root, M3_V3_NAMESPACE.registration)) === registrationSha,
      'M3_V3_APPROVAL_DRIFT',
    );
    validateM3ProposalV3(pkg, { root });
    ensure(fileHash(safeM3PathV3(root, M3_V3_NAMESPACE.packet)) === packageSha, 'M3_V3_PACKAGE_DRIFT');
  };

  const assertLedger = () => {
    const ledger = JSON.parse(fs.readFileSync(path.join(output, M3_V3_NAMESPACE.ledger)));
    ensure(ledger.runId === pkg.runId && ledger.packageSha256 === packageSha, 'M3_V3_LEDGER_REQUIRED');
  };

  contexts.set(
    b,
    Object.freeze({
      testOnly: false,
      receipt,
      helperSha: Object.values(FROZEN_M3_BINARIES)[0],
      packageSha,
      receiptSha,
      registrationSha,
      pkg,
      root,
      output,
      sessions,
      pacers,
      abortFence: () => {
        aborted = true;
      },
      registerSession: (s) => sessions.add(s),
      unregisterSession: (s) => sessions.delete(s),
      registerPacer: (p) => pacers.add(p),
      unregisterPacer: (p) => pacers.delete(p),
      assertPins,
      assertStart: () => {
        ensure(!aborted, 'M3_V3_CAMPAIGN_FENCED');
        assertPins();
        assertLedger();
        ensure(++starts <= 10, 'M3_V3_BROKER_SESSION_LIMIT');
      },
      buildPacer: (provenancePath) => {
        ensure(!aborted && !pacerBuildCalled, 'M3_V3_PACER_BUILD_ONCE');
        assertPins();
        assertLedger();
        pacerBuildCalled = true;
        const built = buildHighResPacerBinaryV3({
          root,
          provenancePath,
          compilerExecutable: pkg.pacerBuildSpec.compilerExecutable,
          compilerSha256: pkg.pacerBuildSpec.compilerSha256,
          sourceSha256: pkg.pacerBuildSpec.sourceSha256,
          flags: pkg.pacerBuildSpec.flags,
          runId: pkg.runId,
          packageSha256: packageSha,
        });
        pacerBuiltSha = built.binarySha256;
        return built;
      },
      getPacerBinarySha256: () => pacerBuiltSha,
      createBroker: (opts) =>
        new Win32JobBrokerClientV5({
          ...opts,
          receipt,
          mode: 'power-status-v2',
          expectedHelperBinarySha256: Object.values(FROZEN_M3_BINARIES)[0],
          expectedBrokerBinarySha256: Object.values(FROZEN_M3_BINARIES)[1],
        }),
      createPacer: (opts = {}) => {
        ensure(!aborted && typeof pacerBuiltSha === 'string', 'M3_V3_PACER_NOT_BUILT');
        assertPins();
        assertLedger();
        return new HighResPipeTimerV3({
          ...opts,
          binaryPath: safeM3PathV3(root, M3_V3_NAMESPACE.pacerBinary),
          expectedBinarySha256: pacerBuiltSha,
        });
      },
    }),
  );
  return b;
}
