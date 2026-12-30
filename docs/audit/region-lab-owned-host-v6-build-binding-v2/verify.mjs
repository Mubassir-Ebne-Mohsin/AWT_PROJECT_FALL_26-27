import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';

// Read-only v2 binding verifier. No compiler, native loader, process or service imports.
export const ROOT = 'C:\\ADVANCED WEB TECH\\AWT_PROJECT_FALL_26-27\\STRESSFORGE';
export const EXPECTED_PACKET_SHA256 = '9f6bee9fe99c2a4deded79fd0f3f00122e78c99bf4794b91c8776f48d7425b29';
export const ORIGINAL_PATH = 'calibration/region-lab/pilots/owned-host-v6-source/build-plan.json';
export const ORIGINAL_SHA256 = '071361ccdd11a1db4c416911dc7e8f976fce65fe3665155376263c37179e7cb8';
export const INVENTORY_SHA256 = 'b16a18017f82ce3d29f203dcadc18d254e29cc54c15f21b00d567800682a794c';
export const V2_PARENT = 'C:\\Users\\mubas\\AppData\\Local\\Temp';
export const V2_DIRECTORY = 'C:\\Users\\mubas\\AppData\\Local\\Temp\\stressforge-rl-v6-build-v2-b1ba893f9bd095d43b6228838d7f3e0f';
export const V2_OUTPUT_FILE = V2_DIRECTORY + '\\stressforge-owned-host-v6.dll';

export const EXPECTED_LIMITS = Object.freeze({
  compilerWallMs: 60000,
  cleanupMs: 30000,
  automaticRetry: false,
  minAvailableBeforeMiB: 2048,
  minAvailableDuringMiB: 1536,
  minCpus: 4,
  acRequired: true,
  monitorIntervalMs: 500,
  monitorMaxGapMs: 1000,
  maxArtifactBytes: 67108864,
});

export const EXPECTED_SUPERSEDES = Object.freeze({
  packetPath: 'docs/audit/region-lab-owned-host-v6-build-binding/bound-plan.json',
  packetSha256: 'c97a9f2ae9b9dca77e378d77ca9615f730a4796c82e9bb85dfe85f10ed5a0da5',
  attemptPath: 'docs/audit/region-lab-owned-host-v6-build-exec/attempt.v6-build.json',
  attemptSha256: 'd8d2318de639f2744fb11e124b92c483a13ef28bb428ba8086f1870682ae5b18',
  buildResultPath: 'docs/audit/region-lab-owned-host-v6-build-exec/build-result.json',
  buildResultSha256: '469b85f6f5a363dd83f27f64461433674e441349abff0a7838aa9641c86252df',
  stdoutPath: 'docs/audit/region-lab-owned-host-v6-build-exec/stdout.log',
  stdoutSha256: 'bb254581f30a8cb65da79df0230e0d74339fdd805ca3c9aa32c749d24629c070',
  reason: 'CONSUMED_FAILED_CS1504_FORWARD_SLASH_SOURCE_PATH',
});

export function check(ok, code) {
  if (!ok) {
    const err = new Error(code);
    err.code = code;
    throw err;
  }
}

function canonical(v) {
  if (Array.isArray(v)) return v.map(canonical);
  if (v && typeof v === 'object') {
    return Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical(v[k])]));
  }
  return v;
}

export const hash = (v) => createHash('sha256').update(JSON.stringify(canonical(v))).digest('hex');
const equal = (a, b) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
const readJson = (p) => {
  check(fs.statSync(p).size <= 524288, 'JSON_SIZE');
  return JSON.parse(fs.readFileSync(p, 'utf8'));
};

export async function digest(p) {
  const h = createHash('sha256');
  for await (const b of fs.createReadStream(p, { highWaterMark: 65536 })) h.update(b);
  return h.digest('hex');
}

export function toWinPath(p) {
  return String(p).replace(/\//g, '\\');
}

export function assertWinBackslashPath(value, code) {
  check(typeof value === 'string' && value.length > 3, code + ':TYPE');
  check(!value.includes('/'), code + ':FORWARD_SLASH_FORBIDDEN');
  check(/^[A-Za-z]:\\/.test(value), code + ':ABSOLUTE_WIN_PATH_REQUIRED');
  return value;
}

export function validatePlanV2(p, original, { exists = fs.existsSync } = {}) {
  check(p?.format === 'RL_SV_V6_BOUND_BUILD_ONLY_2' && p.id === 'rl-sv-owned-host-v6-build-only-2', 'PACKET_ID');
  check(equal(p.supersedes, EXPECTED_SUPERSEDES), 'SUPERSEDES_BINDING');
  check(equal(p.originalPlan, { path: ORIGINAL_PATH, sha256: ORIGINAL_SHA256 }), 'ORIGINAL_BINDING');
  check(equal(p.source, { path: original.sourcePath, sha256: original.sourceSha256 }), 'SOURCE_BINDING');
  check(equal(p.compiler, original.compiler) && equal(p.references, original.references), 'TOOLCHAIN_BINDING');
  check(
    equal(p.authorization, { build: false, nativeLoading: false, physicalExecution: false, attemptsAuthorized: 0 }) &&
      p.buildAttemptConsumed === false &&
      p.nativeCompiled === false &&
      p.nativeLoaded === false &&
      p.physicalExecuted === false,
    'INACTIVE_ONLY'
  );
  check(
    equal(p.output, {
      parent: V2_PARENT,
      directory: V2_DIRECTORY,
      file: V2_OUTPUT_FILE,
      directoryExistsAtReview: false,
      overwriteExisting: false,
      createOnlyAfterSeparateAuthorization: true,
    }),
    'EXACT_OUTPUT'
  );
  assertWinBackslashPath(p.output.parent, 'OUTPUT_PARENT_PATH');
  assertWinBackslashPath(p.output.directory, 'OUTPUT_DIR_PATH');
  assertWinBackslashPath(p.output.file, 'OUTPUT_FILE_PATH');
  check(!exists(p.output.directory) && !exists(p.output.file), 'OUTPUT_ALREADY_EXISTS');

  check(p.invocation && typeof p.invocation === 'object', 'INVOCATION_MISSING');
  assertWinBackslashPath(p.invocation.executable, 'EXECUTABLE_PATH');
  assertWinBackslashPath(p.invocation.workingDirectory, 'WORKING_DIR_PATH');
  check(p.invocation.useShellExecute === false, 'SHELL_EXECUTE_FORBIDDEN');
  check(p.invocation.loadCandidateAfterBuild === false, 'POST_BUILD_LOAD_FORBIDDEN');
  check(p.invocation.pathStyle === 'windows-backslash-only', 'PATH_STYLE_MISMATCH');

  const expectedArgs = original.arguments.map((x) => {
    if (x.startsWith('/reference:')) return '/reference:' + toWinPath(x.slice('/reference:'.length));
    if (x.startsWith('/out:')) return '/out:' + p.output.file;
    if (x.startsWith('/')) return x;
    return toWinPath(x);
  });
  check(Array.isArray(p.invocation.arguments) && p.invocation.arguments.length === expectedArgs.length, 'ARGUMENTS_LENGTH');
  for (let i = 0; i < expectedArgs.length; i++) {
    const actual = p.invocation.arguments[i];
    check(typeof actual === 'string', 'ARG_TYPE:' + i);
    check(!actual.startsWith('@'), 'RESPONSE_FILE_FORBIDDEN:' + i);
    if (actual.startsWith('/reference:')) {
      assertWinBackslashPath(actual.slice('/reference:'.length), 'REF_PATH:' + i);
    } else if (actual.startsWith('/out:')) {
      assertWinBackslashPath(actual.slice('/out:'.length), 'OUT_PATH:' + i);
    } else if (!actual.startsWith('/')) {
      assertWinBackslashPath(actual, 'SOURCE_PATH:' + i);
    }
    check(actual === expectedArgs[i], 'ARG_MISMATCH:' + i);
  }
  check(
    equal(p.invocation, {
      executable: toWinPath(original.compiler.path),
      arguments: expectedArgs,
      workingDirectory: V2_DIRECTORY,
      useShellExecute: false,
      loadCandidateAfterBuild: false,
      pathStyle: 'windows-backslash-only',
    }),
    'EXACT_INVOCATION'
  );
  check(equal(p.limits, EXPECTED_LIMITS), 'UNCHANGED_LIMITS');
  check(Array.isArray(p.executorRequirements) && p.executorRequirements.length === 8, 'EXECUTOR_REQUIREMENTS');
  check(
    Array.isArray(p.protectedFiles) &&
      p.protectedFiles.length === 224 &&
      p.protectedInventorySha256 === INVENTORY_SHA256 &&
      hash(p.protectedFiles) === INVENTORY_SHA256,
    'PRESERVATION_INVENTORY'
  );
  return true;
}

function noReparseAncestors(value) {
  let current = path.resolve(value);
  for (;;) {
    if (fs.existsSync(current)) check(!fs.lstatSync(current).isSymbolicLink(), 'REPARSE_ANCESTOR');
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
}

export async function verifyReadOnly(file = new URL('./bound-plan.json', import.meta.url)) {
  check((await digest(file)) === EXPECTED_PACKET_SHA256, 'PACKET_HASH');
  check((await digest(path.join(ROOT, ORIGINAL_PATH))) === ORIGINAL_SHA256, 'ORIGINAL_PLAN_HASH');
  const p = readJson(file);
  const original = readJson(path.join(ROOT, ORIGINAL_PATH));
  validatePlanV2(p, original);
  noReparseAncestors(p.output.directory);
  check(fs.statSync(p.output.parent).isDirectory(), 'TEMP_PARENT');

  // Verify superseded v1 consumed-failure artifacts
  for (const [rel, expected] of [
    [p.supersedes.packetPath, p.supersedes.packetSha256],
    [p.supersedes.attemptPath, p.supersedes.attemptSha256],
    [p.supersedes.buildResultPath, p.supersedes.buildResultSha256],
    [p.supersedes.stdoutPath, p.supersedes.stdoutSha256],
  ]) {
    check((await digest(path.join(ROOT, rel))) === expected, 'SUPERSEDES_HASH:' + rel);
  }

  // Verify compiler & references
  for (const e of [p.compiler, ...p.references]) {
    check((await digest(e.path)) === e.sha256, 'TOOLCHAIN_HASH:' + e.path);
  }

  // Verify all 224 protected files
  for (const e of p.protectedFiles) {
    check(!path.win32.isAbsolute(e.path) && !e.path.split('/').includes('..'), 'PROTECTED_PATH');
    check((await digest(path.join(ROOT, e.path))) === e.sha256, 'PROTECTED_HASH:' + e.path);
  }

  // Verify inactive receipt and absent attempt ledger
  const approvalFile = new URL('./approval.v6-build-v2.json', import.meta.url);
  const attemptFile = new URL('./attempt.v6-build-v2.json', import.meta.url);
  check(fs.existsSync(approvalFile), 'APPROVAL_MISSING');
  const approval = readJson(approvalFile);
  check(
    approval.authorized === false &&
      approval.attemptsAuthorized === 0 &&
      approval.packetSha256 === EXPECTED_PACKET_SHA256 &&
      approval.automaticRetry === false,
    'APPROVAL_MUST_BE_INACTIVE'
  );
  check(!fs.existsSync(attemptFile), 'ATTEMPT_LEDGER_MUST_BE_ABSENT');

  return {
    format: 'RL_SV_V6_BOUND_BUILD_REVIEW_2',
    status: 'INVOCATION_V2_REVIEWED_INACTIVE',
    packetSha256: EXPECTED_PACKET_SHA256,
    supersedesPacketSha256: p.supersedes.packetSha256,
    supersedesVerified: 4,
    pathStyle: 'windows-backslash-only',
    protectedFilesVerified: p.protectedFiles.length,
    toolchainFilesVerified: 3,
    outputDirectory: p.output.directory,
    outputDirectoryAbsent: true,
    authorizationActive: false,
    attemptLedgerAbsent: true,
    compilerInvocations: 0,
    nativeLoads: 0,
    physicalExecutions: 0,
  };
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  check(process.argv.length === 3 && process.argv[2] === '--verify-readonly', 'READONLY_ARGUMENT_REQUIRED');
  console.log(JSON.stringify(await verifyReadOnly()));
}
