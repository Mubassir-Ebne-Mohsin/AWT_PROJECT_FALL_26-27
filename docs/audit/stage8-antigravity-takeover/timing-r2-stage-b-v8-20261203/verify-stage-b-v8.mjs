/**
 * Retained explicitly non-native source-only verification & mutation-check runner for
 * Stage B V8 (`calibration/region-lab/timing-feasibility-r2-stage-b-v8.proposed.json`).
 * Zero C# compilation, zero native binary execution, zero receipt activation, zero live file edits.
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { repository } from '../../../../calibration/region-lab/lib/protocol.mjs';
import { fileHash } from '../../../../calibration/region-lab/lib/timing-r1-native-v3.mjs';
import {
  STAGE_B_V8_RECEIPT_REL,
  STAGE_B_V8_ADDITIVE_SOURCES,
  verifyStageBV8PackageAndSourcesR2,
} from '../../../../calibration/region-lab/timing-feasibility-r2-stage-b-v8.mjs';

const AUDIT_DIR = path.join(
  repository,
  'docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v8-20261203',
);
const AUDIT_FILE = path.join(AUDIT_DIR, 'stage-b-v8-verification-v2.json');
const PACKET_REL = 'calibration/region-lab/timing-feasibility-r2-stage-b-v8.proposed.json';
const PACKET_FULL = path.resolve(repository, PACKET_REL);

function shaText(text) {
  return crypto.createHash('sha256').update(text).digest('hex');
}

function main() {
  const startedAtUtc = new Date().toISOString();

  // 1. Confirm V8 receipt, V8 binaries, V8 run dir, and R2 ledger are all absent
  const absentChecks = {
    v8ReceiptAbsent: !fs.existsSync(path.resolve(repository, STAGE_B_V8_RECEIPT_REL)),
    v8HelperExeAbsent: !fs.existsSync(path.resolve(repository, 'calibration/region-lab/native/timing-r2-win32-power-status-v2.exe')),
    v8BrokerExeAbsent: !fs.existsSync(path.resolve(repository, 'calibration/region-lab/native/timing-r2-win32-job-broker-v5.exe')),
    v8RunDirAbsent: !fs.existsSync(path.resolve(repository, 'docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v8-run-20261203')),
    r2LedgerAbsent: !fs.existsSync(path.resolve(repository, 'calibration/region-lab/timing-feasibility-runs/timing-feasibility-r2-attempt-consumed.json')),
  };
  for (const [k, ok] of Object.entries(absentChecks)) {
    assert.equal(ok, true, `Expected absent: ${k}`);
  }

  // 2. ESM syntax checks + PowerShell parser check
  const mjsFiles = STAGE_B_V8_ADDITIVE_SOURCES.filter((p) => p.endsWith('.mjs'));
  for (const rel of mjsFiles) {
    execFileSync(process.execPath, ['--check', path.resolve(repository, rel)], { cwd: repository, encoding: 'utf8' });
  }
  const psParseOut = execFileSync(
    'powershell',
    [
      '-NoProfile',
      '-Command',
      "$errs = $null; $null = [System.Management.Automation.Language.Parser]::ParseFile('calibration/region-lab/run-authorized-stage-b-v8.ps1', [ref]$null, [ref]$errs); if ($errs.Count -ne 0) { throw $errs[0].Message }; Write-Output 'PS_PARSE_OK'",
    ],
    { cwd: repository, encoding: 'utf8' },
  ).trim();
  assert.equal(psParseOut, 'PS_PARSE_OK');

  // 3. Run full Stage B V8 synthetic suite (V8-1..V8-8)
  const tapOut = execFileSync(
    process.execPath,
    ['--test', '--test-timeout=15000', '--test-reporter=tap', path.resolve(repository, 'calibration/region-lab/test/timing-r2-stage-b-v8.test.mjs')],
    { cwd: repository, encoding: 'utf8' },
  );
  const passCount = Number((tapOut.match(/# pass (\d+)/) ?? [0, 0])[1]);
  const failCount = Number((tapOut.match(/# fail (\d+)/) ?? [0, -1])[1]);
  assert.equal(passCount, 8, `Expected 8 V8 tests passing, got ${passCount}`);
  assert.equal(failCount, 0, `Expected 0 V8 tests failing, got ${failCount}`);

  // 4. Run PowerShell launcher -VerifyPacket (strictly non-native)
  const psVerifyOut = execFileSync(
    'powershell',
    [
      '-NoProfile',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      path.resolve(repository, 'calibration/region-lab/run-authorized-stage-b-v8.ps1'),
      '-VerifyPacket',
    ],
    { cwd: repository, encoding: 'utf8' },
  ).trim();
  const psVerifyJson = JSON.parse(psVerifyOut);
  assert.equal(psVerifyJson.exitCode, 0);
  assert.equal(psVerifyJson.verified, true);
  assert.equal(psVerifyJson.nativeExecuted, false);
  assert.equal(psVerifyJson.sourcePinCount, 40);

  // 5. Targeted mutation checks (10 mutations: 7 packet/verifier + 3 source/runtime mutations in isolated temp copies)
  const livePacketRaw = fs.readFileSync(PACKET_FULL, 'utf8');
  const livePacketSha = fileHash(PACKET_FULL);
  const livePacket = JSON.parse(livePacketRaw);

  const packetMutations = [
    {
      id: 'V8M1_REVERT_WINEXE_TO_EXE',
      expectedError: /STAGE_B_V8_TARGET_SPEC_INVALID/,
      mutate: (p) => {
        p.buildAndFreezeSpec.orderedBuildTargets[0].exactCommandArgs[1] = '/target:exe';
      },
    },
    {
      id: 'V8M2_ALLOW_DETERMINISTIC_FLAG',
      expectedError: /STAGE_B_V8_COMPILER_CONTRACT_INVALID/,
      mutate: (p) => {
        p.buildAndFreezeSpec.compiler.requiredCommonFlags.push('/deterministic');
      },
    },
    {
      id: 'V8M3_UNPIN_V7_FROZEN_BINARY',
      expectedError: /STAGE_B_V8_PRIOR_BINARIES_UNPINNED/,
      mutate: (p) => {
        delete p.parentsAndAcceptedStageAProvenance.preservedPriorFrozenBinaries.v7BrokerV4Binary;
      },
    },
    {
      id: 'V8M4_DROP_ADDITIVE_SOURCE_PIN',
      expectedError: /STAGE_B_V8_REQUIRED_SOURCE_UNPINNED_/,
      mutate: (p) => {
        delete p.pinnedStageBExecutableHarness.stageBSourceClosurePins['calibration/region-lab/native/timing-r2-win32-power-status-v2.cs'];
      },
    },
    {
      id: 'V8M5_PACKET_MARKED_AUTHORIZED',
      expectedError: /STAGE_B_V8_PACKET_SCOPE_VIOLATION/,
      mutate: (p) => {
        p.authorization.stageBCompilationAndNativeAuthorized = true;
      },
    },
    {
      id: 'V8M6_STALE_COMPILER_PIN',
      expectedError: /STAGE_B_V8_COMPILER_CONTRACT_INVALID/,
      mutate: (p) => {
        p.buildAndFreezeSpec.compiler.sha256 = '46809206110e589b3296472094d1249a21f404b84ebbf8d33a929e83440120b7';
      },
    },
    {
      id: 'V8M7_TAMPER_SOURCE_INVENTORY_HASH',
      expectedError: /STAGE_B_V8_SOURCE_CLOSURE_INVENTORY_HASH_MISMATCH/,
      mutate: (p) => {
        p.pinnedStageBExecutableHarness.stageBSourceClosureInventorySha256 = '0'.repeat(64);
      },
    },
    {
      id: 'V8M11_BROKER_V5_WINEXE_FORBIDDEN',
      expectedError: /STAGE_B_V8_TARGET_SPEC_INVALID/,
      mutate: (p) => {
        p.buildAndFreezeSpec.orderedBuildTargets[1].exactCommandArgs.push('/target:winexe');
      },
    },
  ];

  const mutationResults = [];
  for (const m of packetMutations) {
    const mutated = structuredClone(livePacket);
    m.mutate(mutated);
    const mutatedText = JSON.stringify(mutated);
    let errMsg = null;
    try {
      verifyStageBV8PackageAndSourcesR2({
        requireReceipt: false,
        packetPath: PACKET_REL,
        root: repository,
        readFileFn: (fullPath) => (path.resolve(fullPath) === PACKET_FULL ? mutatedText : fs.readFileSync(fullPath, 'utf8')),
        hashFn: (fullPath) => (path.resolve(fullPath) === PACKET_FULL ? shaText(mutatedText) : fileHash(fullPath)),
      });
    } catch (err) {
      errMsg = err.message;
    }
    assert(errMsg !== null, `Mutation ${m.id} was not caught`);
    assert.match(errMsg, m.expectedError, `Mutation ${m.id} wrong error: ${errMsg}`);
    mutationResults.push({ id: m.id, caught: true, error: errMsg });
  }

  // Runtime/C# contract mutations run via isolated temporary copy of repo test+client+C# modules
  const tmpMutRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-stage-b-v8-mut-'));
  try {
    const copyRel = (rel) => {
      const dst = path.join(tmpMutRoot, rel);
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(path.resolve(repository, rel), dst);
    };
    for (const rel of Object.keys(livePacket.pinnedStageBExecutableHarness.stageBSourceClosurePins)) {
      copyRel(rel);
    }
    copyRel(PACKET_REL);

    const runMutant = (id, targetRel, findStr, replaceStr, expectedTestFail) => {
      const targetFull = path.join(tmpMutRoot, targetRel);
      const orig = fs.readFileSync(targetFull, 'utf8');
      assert(orig.includes(findStr), `Mutant anchor missing in ${targetRel} for ${id}`);
      fs.writeFileSync(targetFull, orig.replace(findStr, replaceStr));
      let exitCode = 0;
      let stdout = '';
      try {
        stdout = execFileSync(
          process.execPath,
          ['--test', '--test-timeout=15000', '--test-reporter=tap', path.join(tmpMutRoot, 'calibration/region-lab/test/timing-r2-stage-b-v8.test.mjs')],
          { cwd: tmpMutRoot, encoding: 'utf8' },
        );
      } catch (err) {
        exitCode = err.status ?? 1;
        stdout = (err.stdout ?? '') + (err.stderr ?? '');
      } finally {
        fs.writeFileSync(targetFull, orig);
      }
      assert.equal(exitCode, 1, `Runtime mutation ${id} did not fail with exit 1`);
      assert.doesNotMatch(stdout, /testTimeoutFailure/, `Runtime mutation ${id} timed out instead of assertion failure`);
      assert.match(stdout, expectedTestFail, `Runtime mutation ${id} did not fail expected test`);
      mutationResults.push({ id, caught: true, exitCode, timedOut: false });
    };

    runMutant(
      'V8M8_REVERT_DETACHED_TO_CREATE_NO_WINDOW',
      'calibration/region-lab/native/timing-r2-win32-job-broker-v5.cs',
      'uint consoleFlag = isHelperLaunch ? NativeMethods.DETACHED_PROCESS : NativeMethods.CREATE_NO_WINDOW;',
      'uint consoleFlag = NativeMethods.CREATE_NO_WINDOW;',
      /not ok 1 - V8-1/,
    );
    runMutant(
      'V8M9_CONSOLE_CALL_IN_HELPER_V2',
      'calibration/region-lab/native/timing-r2-win32-power-status-v2.cs',
      'WriteUtf8ToStdHandle(STD_ERROR_HANDLE, "ERROR:UNEXPECTED_ARGS\\n");',
      'Console.WriteLine("ERROR:UNEXPECTED_ARGS");',
      /not ok 1 - V8-1/,
    );
    runMutant(
      'V8M10_COERCE_NULL_WIN32ERROR_TO_ZERO',
      'calibration/region-lab/lib/timing-r2-win32-broker-client-v5.mjs',
      'return Number.isSafeInteger(val) && val > 0 ? val : null;',
      'return Number.isSafeInteger(val) && val > 0 ? val : 0;',
      /not ok 3 - V8-3/,
    );
    runMutant(
      'V8M12_BREAK_NON_SYNTHETIC_CHECK2_PIN_SPLIT',
      'calibration/region-lab/lib/timing-r2-win32-broker-client-v5.mjs',
      'const diskHelperSha = opts.pinnedDiskHelperBinarySha256 ?? opts.expectedHelperBinarySha256;',
      'const diskHelperSha = opts.expectedHelperBinarySha256;',
      /not ok 8 - V8-8/,
    );
  } finally {
    assert(tmpMutRoot.startsWith(path.join(os.tmpdir(), 'sf-stage-b-v8-mut-')));
    fs.rmSync(tmpMutRoot, { recursive: true, force: true });
  }

  // 6. Preservation audit: 49 frozen LP1/V7 sources, 4 prior frozen binaries, ALL 5/5 LP1 observation-1 evidence files
  const lp1Eng = JSON.parse(fs.readFileSync(path.resolve(repository, 'calibration/region-lab/lp1-native-engineering.v3.proposed.json'), 'utf8'));
  for (const [rel, expectedSha] of Object.entries(lp1Eng.sourcePins)) {
    assert.equal(fileHash(path.resolve(repository, rel)), expectedSha, `Frozen 49-source drift: ${rel}`);
  }
  for (const ref of Object.values(livePacket.parentsAndAcceptedStageAProvenance.preservedPriorFrozenBinaries)) {
    assert.equal(fileHash(path.resolve(repository, ref.file)), ref.sha256, `Frozen binary drift: ${ref.file}`);
  }
  const lp1Dir = path.resolve(repository, 'docs/audit/region-lab-calibration-2026-11-28/lp1-native-observation-1');
  const lp1ManifestPath = path.join(lp1Dir, 'manifest.json');
  assert.equal(
    fileHash(lp1ManifestPath),
    'ed54f416e7523195ed1379ba4fea4e6ea6d59a5dfe7fa12a6a5254844d76bea3',
    'LP1 observation-1 manifest drift',
  );
  const lp1Manifest = JSON.parse(fs.readFileSync(lp1ManifestPath, 'utf8'));
  let lp1VerifiedFiles = 1; // manifest.json
  for (const [fname, meta] of Object.entries(lp1Manifest.files)) {
    const fpath = path.join(lp1Dir, fname);
    assert.equal(fs.statSync(fpath).size, meta.bytes, `LP1 evidence size drift: ${fname}`);
    assert.equal(fileHash(fpath), meta.sha256, `LP1 evidence sha256 drift: ${fname}`);
    lp1VerifiedFiles += 1;
  }
  assert.equal(lp1VerifiedFiles, 5, 'Expected all 5 LP1 observation-1 evidence files verified');

  const report = {
    format: 'stressforge-stage-b-v8-source-only-verification-v1',
    dateLocal: '2026-12-03',
    startedAtUtc,
    completedAtUtc: new Date().toISOString(),
    compiledBinaries: false,
    nativeExecuted: false,
    physicalExecutionAuthorized: false,
    stage8Complete: false,
    latestFullSimulatorAccuracy: '29 passed, 9 failed, 4 inconclusive of 42',
    packet: {
      file: PACKET_REL,
      sha256: livePacketSha,
      sourcePinCount: livePacket.pinnedStageBExecutableHarness.stageBSourceClosurePinCount,
      localImportClosureCount: livePacket.pinnedStageBExecutableHarness.stageBLocalImportClosureCount,
      sourceInventorySha256: livePacket.pinnedStageBExecutableHarness.stageBSourceClosureInventorySha256,
    },
    syntaxChecks: { mjsCount: mjsFiles.length, mjsPassed: mjsFiles.length, powershellParse: psParseOut },
    v8SyntheticTests: { passed: passCount, failed: failCount },
    powershellVerifyPacket: psVerifyJson,
    mutations: {
      total: mutationResults.length,
      caught: mutationResults.filter((m) => m.caught).length,
      results: mutationResults,
    },
    preservedPins: {
      frozen49SourcesIntact: true,
      prior4FrozenBinariesIntact: true,
      lp1Observation1EvidenceIntact: true,
    },
    absentChecks,
  };

  fs.mkdirSync(AUDIT_DIR, { recursive: true });
  fs.writeFileSync(AUDIT_FILE, `${JSON.stringify(report, null, 2)}\n`, { flag: 'wx' });
  const auditSha = fileHash(AUDIT_FILE);
  console.log(
    JSON.stringify(
      {
        status: 'VERIFIED_SOURCE_ONLY',
        compiledBinaries: false,
        nativeExecuted: false,
        packetSha256: livePacketSha,
        sourceInventorySha256: livePacket.pinnedStageBExecutableHarness.stageBSourceClosureInventorySha256,
        v8TestsPassed: `${passCount}/${passCount}`,
        mutationsCaught: `${mutationResults.length}/${mutationResults.length}`,
        auditFile: path.relative(repository, AUDIT_FILE).replaceAll('\\', '/'),
        auditSha256: auditSha,
      },
      null,
      2,
    ),
  );
}

main();
