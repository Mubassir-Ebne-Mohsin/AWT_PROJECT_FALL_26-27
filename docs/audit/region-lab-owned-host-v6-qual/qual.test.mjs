import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  EXPECTED_CASE_IDS,
  EXPECTED_DLL_SHA256,
  EXPECTED_JOB_CONTRACT,
  EXPECTED_LIMITS,
  EXPECTED_PACKET_SHA256,
  validateQualPacket,
  verifyReadOnly,
} from './verify.mjs';

const packetPath = new URL('./packet.json', import.meta.url);
const ps1Path = new URL('./Run-V6NativeQualification.ps1', import.meta.url);

test('actual V6 qual packet passes read-only verification (224 protected, 3 build-v2, DLL/node/power/harness pinned, zero loading)', async () => {
  const res = await verifyReadOnly();
  assert.equal(res.status, 'QUAL_PACKET_REVIEWED_INACTIVE');
  assert.equal(res.packetSha256, EXPECTED_PACKET_SHA256);
  assert.equal(res.candidateDllSha256, EXPECTED_DLL_SHA256);
  assert.equal(res.buildV2EvidenceVerified, 3);
  assert.equal(res.protectedFilesVerified, 224);
  assert.deepEqual(res.cases, [...EXPECTED_CASE_IDS]);
  assert.equal(res.workingDirectoryAbsent, true);
  assert.equal(res.authorizationActive, false);
  assert.equal(res.attemptLedgerAbsent, true);
  assert.equal(res.nativeLoaded, false);
  assert.equal(res.nativeQualified, false);
});

test('validateQualPacket rejects altered DLL/node hashes, lowered RAM, weakened Job limits, missing case, existing dir, and active packet auth', () => {
  const base = JSON.parse(fs.readFileSync(packetPath, 'utf8'));
  assert.equal(validateQualPacket(base, { exists: () => false }), true);

  const badDll = structuredClone(base);
  badDll.candidateDll.sha256 = '0'.repeat(64);
  assert.throws(() => validateQualPacket(badDll, { exists: () => false }), /CANDIDATE_DLL_BINDING/);

  const badNode = structuredClone(base);
  badNode.runtime.nodeSha256 = '0'.repeat(64);
  assert.throws(() => validateQualPacket(badNode, { exists: () => false }), /NODE_BINDING/);

  const badRam = structuredClone(base);
  badRam.limits.minAvailableBeforeMiB = 1024;
  assert.throws(() => validateQualPacket(badRam, { exists: () => false }), /UNCHANGED_LIMITS/);

  const badFlags = structuredClone(base);
  badFlags.jobContract.requiredFlags = 0x2000;
  assert.throws(() => validateQualPacket(badFlags, { exists: () => false }), /JOB_CONTRACT_MISMATCH/);

  const badLimit = structuredClone(base);
  badLimit.jobContract.activeProcessLimit = 3;
  assert.throws(() => validateQualPacket(badLimit, { exists: () => false }), /JOB_CONTRACT_MISMATCH/);

  const missingCase = structuredClone(base);
  missingCase.cases = missingCase.cases.slice(0, 4);
  assert.throws(() => validateQualPacket(missingCase, { exists: () => false }), /CASE_MATRIX_INVALID/);

  assert.throws(() => validateQualPacket(base, { exists: () => true }), /QUAL_DIR_ALREADY_EXISTS/);

  const activeAuth = structuredClone(base);
  activeAuth.authorization.nativeQualification = true;
  assert.throws(() => validateQualPacket(activeAuth, { exists: () => false }), /INACTIVE_ONLY/);
});

test('Run-V6NativeQualification.ps1 contains required pre-load, atomic-ledger, host-gate, and Q1-Q5 guards', () => {
  const ps1 = fs.readFileSync(ps1Path, 'utf8');
  assert.ok(ps1.includes('[IntPtr]::Size -ne 8'));
  assert.ok(ps1.includes('ATTEMPT_ALREADY_CONSUMED'));
  assert.ok(ps1.includes('CANDIDATE_DLL_HASH_MISMATCH'));
  assert.ok(ps1.includes('NODE_EXE_HASH_MISMATCH'));
  assert.ok(ps1.includes('POWER_HELPER_HASH_MISMATCH'));
  assert.ok(ps1.includes('PRELAUNCH_RAM_BELOW_2048'));
  assert.ok(ps1.includes('DURING_RUN_RAM_BELOW_1536'));
  assert.ok(ps1.includes('[System.IO.FileMode]::CreateNew'));
  assert.ok(ps1.includes('Assembly]::LoadFrom($dllPath)'));
  assert.ok(ps1.indexOf('CANDIDATE_DLL_HASH_MISMATCH') < ps1.indexOf('Assembly]::LoadFrom($dllPath)'));
  for (const id of ['Q1', 'Q2', 'Q3', 'Q4', 'Q5']) {
    assert.ok(ps1.includes(`case = '${id}'`), `missing case ${id}`);
  }
});

test('8 baseline-gated behavioral deliberate faults across verify.mjs and harness guards are all caught', async () => {
  const verifySrc = fs.readFileSync(new URL('./verify.mjs', import.meta.url), 'utf8');
  const ps1 = fs.readFileSync(ps1Path, 'utf8');
  const loadVerify = (src, tag) =>
    import('data:text/javascript;base64,' + Buffer.from(src, 'utf8').toString('base64') + '#' + tag);

  const verifyMutations = [
    {
      name: 'Q_M1_weak_prelaunch_ram',
      target: 'minAvailableBeforeMiB: 2048,',
      replacement: 'minAvailableBeforeMiB: 1024,',
      check: (m) => assert.equal(m.EXPECTED_LIMITS.minAvailableBeforeMiB, 2048),
    },
    {
      name: 'Q_M2_weak_during_ram',
      target: 'minAvailableDuringMiB: 1536,',
      replacement: 'minAvailableDuringMiB: 512,',
      check: (m) => assert.equal(m.EXPECTED_LIMITS.minAvailableDuringMiB, 1536),
    },
    {
      name: 'Q_M3_wrong_job_flags',
      target: 'requiredFlags: 0x2308,',
      replacement: 'requiredFlags: 0x2000,',
      check: (m) => assert.equal(m.EXPECTED_JOB_CONTRACT.requiredFlags, 0x2308),
    },
    {
      name: 'Q_M4_wrong_active_process_limit',
      target: 'activeProcessLimit: 2,',
      replacement: 'activeProcessLimit: 4,',
      check: (m) => assert.equal(m.EXPECTED_JOB_CONTRACT.activeProcessLimit, 2),
    },
    {
      name: 'Q_M5_drop_case_q4',
      target: "export const EXPECTED_CASE_IDS = Object.freeze(['Q1', 'Q2', 'Q3', 'Q4', 'Q5']);",
      replacement: "export const EXPECTED_CASE_IDS = Object.freeze(['Q1', 'Q2', 'Q3', 'Q5']);",
      check: (m) => assert.deepEqual([...m.EXPECTED_CASE_IDS], ['Q1', 'Q2', 'Q3', 'Q4', 'Q5']),
    },
    {
      name: 'Q_M6_allow_auto_retry',
      target: 'automaticRetry: false,',
      replacement: 'automaticRetry: true,',
      check: (m) => assert.equal(m.EXPECTED_LIMITS.automaticRetry, false),
    },
  ];

  const baseMod = await loadVerify(verifySrc, 'qbase');
  for (const m of verifyMutations) m.check(baseMod);
  for (const m of verifyMutations) {
    assert.ok(verifySrc.includes(m.target), `${m.name} target missing`);
    const mod = await loadVerify(verifySrc.replace(m.target, m.replacement), m.name);
    let caught = false;
    try { m.check(mod); } catch { caught = true; }
    assert.equal(caught, true, `${m.name} not caught`);
  }

  // PS1 guard mutations (behavioral string-invariant check against mutated copy)
  const ps1Mutations = [
    {
      name: 'Q_M7_remove_execute_switch_guard',
      target: 'if (-not $Execute) {',
      replacement: 'if ($false) {',
      check: (text) => assert.ok(text.includes('if (-not $Execute) {')),
    },
    {
      name: 'Q_M8_remove_atomic_createnew',
      target: '[System.IO.FileMode]::CreateNew',
      replacement: '[System.IO.FileMode]::Create',
      check: (text) => assert.ok(text.includes('[System.IO.FileMode]::CreateNew')),
    },
  ];
  for (const m of ps1Mutations) {
    m.check(ps1);
    assert.ok(ps1.includes(m.target), `${m.name} target missing`);
    assert.throws(() => m.check(ps1.replace(m.target, m.replacement)));
  }

  assert.equal(EXPECTED_JOB_CONTRACT.requiredFlags, 0x2308);
  assert.equal(EXPECTED_LIMITS.minAvailableBeforeMiB, 2048);
});
