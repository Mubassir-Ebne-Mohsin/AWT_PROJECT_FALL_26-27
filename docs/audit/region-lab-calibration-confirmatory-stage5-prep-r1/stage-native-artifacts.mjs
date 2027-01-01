// Stage 5 prep native artifact verifier and opt-in atomic staging tool.
// Read-only by default (--verify-only). NEVER copies unless apply === true / --apply --dest <abs>.
// Hard-rejects calibration/region-lab/native/ (and subdirectories / case / slash / relative / symlink variants).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  STAGE4_QUALIFICATION_PINS,
  assertWindowsBackslashPath,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/stage4-qualification-pins.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_REPO_ROOT = path.win32.resolve(HERE, '..\\..\\..');
export const STAGE5_NATIVE_MANIFEST_FORMAT = 'RL_SV_STAGE5_NATIVE_MANIFEST_R1';

export const NATIVE_ARTIFACT_SPECS = Object.freeze({
  v6BrokerExe: Object.freeze({
    key: 'v6BrokerExe',
    filename: 'V6WatchdogBroker.exe',
    stageToDest: true,
    defaultPath: 'C:\\Users\\mubas\\AppData\\Local\\Temp\\sf-s2b-a3-broker-build-38334c91991b683d\\V6WatchdogBroker.exe',
    expectedSha256: STAGE4_QUALIFICATION_PINS.qualifiedV6BrokerExeSha256,
  }),
  pinHelperExe: Object.freeze({
    key: 'pinHelperExe',
    filename: 'Win32CollectionPinHelper.exe',
    stageToDest: true,
    defaultPath: 'C:\\Users\\mubas\\AppData\\Local\\Temp\\sf-s2b-a3-pin-build-cf4b0de78ae878db\\Win32CollectionPinHelper.exe',
    expectedSha256: STAGE4_QUALIFICATION_PINS.qualifiedPinHelperExeSha256,
  }),
  v6Dll: Object.freeze({
    key: 'v6Dll',
    filename: 'stressforge-owned-host-v6.dll',
    stageToDest: true,
    defaultPath: 'C:\\Users\\mubas\\AppData\\Local\\Temp\\stressforge-rl-v6-build-v2-b1ba893f9bd095d43b6228838d7f3e0f\\stressforge-owned-host-v6.dll',
    expectedSha256: STAGE4_QUALIFICATION_PINS.qualifiedV6DllSha256,
  }),
  nodeExe: Object.freeze({
    key: 'nodeExe',
    filename: 'node.exe',
    stageToDest: false,
    defaultPath: 'C:\\Program Files\\nodejs\\node.exe',
    expectedSha256: STAGE4_QUALIFICATION_PINS.pinnedNodeSha256,
  }),
  powerHelperExe: Object.freeze({
    key: 'powerHelperExe',
    filename: 'timing-r2-win32-power-status-v2.exe',
    stageToDest: false,
    defaultPath: path.win32.join(
      DEFAULT_REPO_ROOT,
      'calibration\\region-lab\\native\\timing-r2-win32-power-status-v2.exe'
    ),
    expectedSha256: STAGE4_QUALIFICATION_PINS.pinnedPowerHelperSha256,
  }),
});

export const STAGED_ARTIFACT_KEYS = Object.freeze(['v6BrokerExe', 'pinHelperExe', 'v6Dll']);
export const EXTERNAL_PINNED_ARTIFACT_KEYS = Object.freeze(['nodeExe', 'powerHelperExe']);

function defaultHashRegularFileSync(filePath) {
  const st = fs.lstatSync(filePath);
  if (st.isSymbolicLink() || !st.isFile()) {
    throw new Error(`ARTIFACT_TARGET_UNSAFE:${filePath}`);
  }
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function getDefaultSourcePaths(repoRoot) {
  const resolvedRoot = path.win32.resolve(String(repoRoot).replace(/\//g, '\\'));
  return {
    v6BrokerExe: NATIVE_ARTIFACT_SPECS.v6BrokerExe.defaultPath,
    pinHelperExe: NATIVE_ARTIFACT_SPECS.pinHelperExe.defaultPath,
    v6Dll: NATIVE_ARTIFACT_SPECS.v6Dll.defaultPath,
    nodeExe: NATIVE_ARTIFACT_SPECS.nodeExe.defaultPath,
    powerHelperExe: path.win32.join(
      resolvedRoot,
      'calibration\\region-lab\\native\\timing-r2-win32-power-status-v2.exe'
    ),
  };
}

function isEqualOrInsideWin32(candidatePath, baseDir) {
  const normCandidate = path.win32.resolve(candidatePath).replace(/\\+$/, '').toLowerCase();
  const normBase = path.win32.resolve(baseDir).replace(/\\+$/, '').toLowerCase();
  return normCandidate === normBase || normCandidate.startsWith(normBase + '\\');
}

function resolveWithExistingAncestorRealpath(absPath) {
  let cursor = path.win32.resolve(absPath);
  const trailing = [];
  while (true) {
    if (fs.existsSync(cursor)) {
      const realBase = path.win32.resolve(fs.realpathSync(cursor).replace(/\//g, '\\'));
      return trailing.length === 0 ? realBase : path.win32.join(realBase, ...trailing.reverse());
    }
    const parent = path.win32.dirname(cursor);
    if (parent === cursor) return path.win32.resolve(absPath);
    trailing.push(path.win32.basename(cursor));
    cursor = parent;
  }
}

export function isForbiddenNativeDest(destDir, repoRoot = DEFAULT_REPO_ROOT) {
  if (typeof destDir !== 'string' || destDir.trim().length === 0 || destDir.includes('\0')) {
    return false;
  }
  const resolvedRoot = path.win32.resolve(String(repoRoot).replace(/\//g, '\\'));
  const nativeDir = path.win32.join(resolvedRoot, 'calibration\\region-lab\\native');
  const nativeRealDir = fs.existsSync(nativeDir)
    ? path.win32.resolve(fs.realpathSync(nativeDir).replace(/\//g, '\\'))
    : nativeDir;

  const slashed = destDir.replace(/\//g, '\\');
  const resolvedDest = path.win32.resolve(resolvedRoot, slashed);
  if (isEqualOrInsideWin32(resolvedDest, nativeDir) || isEqualOrInsideWin32(resolvedDest, nativeRealDir)) {
    return true;
  }
  try {
    const resolvedReal = resolveWithExistingAncestorRealpath(resolvedDest);
    if (isEqualOrInsideWin32(resolvedReal, nativeDir) || isEqualOrInsideWin32(resolvedReal, nativeRealDir)) {
      return true;
    }
  } catch {
    return true;
  }
  return false;
}

function assertSafeStagingDestDir(destDir, repoRoot) {
  if (typeof destDir !== 'string' || destDir.trim().length === 0 || destDir.includes('\0')) {
    throw new Error(`STAGING_DEST_REQUIRED:${String(destDir)}`);
  }
  if (isForbiddenNativeDest(destDir, repoRoot)) {
    throw new Error(`STAGING_DEST_FORBIDDEN_NATIVE_DIR:${destDir}`);
  }
  assertWindowsBackslashPath(destDir, 'destDir');
  const resolvedDest = path.win32.resolve(destDir);
  if (isForbiddenNativeDest(resolvedDest, repoRoot)) {
    throw new Error(`STAGING_DEST_FORBIDDEN_NATIVE_DIR:${resolvedDest}`);
  }
  if (fs.existsSync(resolvedDest)) {
    const st = fs.lstatSync(resolvedDest);
    if (st.isSymbolicLink() || !st.isDirectory()) {
      throw new Error(`STAGING_DEST_NOT_REAL_DIRECTORY:${resolvedDest}`);
    }
    const realDest = path.win32.resolve(fs.realpathSync(resolvedDest).replace(/\//g, '\\'));
    if (isForbiddenNativeDest(realDest, repoRoot)) {
      throw new Error(`STAGING_DEST_FORBIDDEN_NATIVE_DIR:${realDest}`);
    }
  }
  return resolvedDest;
}

function writeAllSync(fd, buf, label) {
  let offset = 0;
  while (offset < buf.length) {
    const n = fs.writeSync(fd, buf, offset, buf.length - offset);
    if (!Number.isInteger(n) || n <= 0) {
      throw new Error(`SHORT_WRITE:${label}:written=${n}:offset=${offset}:expected=${buf.length}`);
    }
    offset += n;
  }
}

function copyFileAtomicallyVerified(srcPath, destPath, expectedSha256, { hashFile = defaultHashRegularFileSync } = {}) {
  assertWindowsBackslashPath(srcPath, 'srcPath');
  assertWindowsBackslashPath(destPath, 'destPath');

  // Pre-verify source lstat + SHA-256 before creating any temp file.
  const srcStat = fs.lstatSync(srcPath);
  if (srcStat.isSymbolicLink() || !srcStat.isFile()) {
    throw new Error(`SOURCE_ARTIFACT_UNSAFE:${srcPath}`);
  }
  const preSha = hashFile(srcPath);
  if (preSha !== expectedSha256) {
    throw new Error(`SOURCE_ARTIFACT_HASH_MISMATCH:${path.win32.basename(srcPath)}:expected=${expectedSha256}:actual=${preSha}`);
  }

  if (fs.existsSync(destPath)) {
    const existingStat = fs.lstatSync(destPath);
    if (existingStat.isSymbolicLink() || !existingStat.isFile()) {
      throw new Error(`DEST_ARTIFACT_UNSAFE:${destPath}`);
    }
  }

  const buf = fs.readFileSync(srcPath);
  const tmpPath = `${destPath}.tmp.${process.pid}.${crypto.randomBytes(6).toString('hex')}`;
  let fd = null;
  try {
    fd = fs.openSync(tmpPath, 'wx');
    writeAllSync(fd, buf, path.win32.basename(destPath));
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = null;

    const tmpSha = defaultHashRegularFileSync(tmpPath);
    if (tmpSha !== expectedSha256) {
      throw new Error(`TEMP_COPY_HASH_MISMATCH:${path.win32.basename(destPath)}:expected=${expectedSha256}:actual=${tmpSha}`);
    }
    fs.renameSync(tmpPath, destPath);
  } catch (err) {
    if (fd !== null) {
      try { fs.closeSync(fd); } catch { /* ignore */ }
    }
    if (fs.existsSync(tmpPath)) {
      try { fs.unlinkSync(tmpPath); } catch { /* ignore */ }
    }
    throw err;
  }

  const finalStat = fs.lstatSync(destPath);
  if (finalStat.isSymbolicLink() || !finalStat.isFile()) {
    throw new Error(`POST_RENAME_ARTIFACT_UNSAFE:${destPath}`);
  }
  const postSha = defaultHashRegularFileSync(destPath);
  if (postSha !== expectedSha256) {
    throw new Error(`POST_RENAME_HASH_MISMATCH:${path.win32.basename(destPath)}:expected=${expectedSha256}:actual=${postSha}`);
  }
  return { stagedPath: destPath, actualSha256: postSha, sizeBytes: finalStat.size };
}

function writeAtomicJsonVerified(absPath, obj) {
  assertWindowsBackslashPath(absPath, 'manifestPath');
  if (fs.existsSync(absPath)) {
    const existingStat = fs.lstatSync(absPath);
    if (existingStat.isSymbolicLink() || !existingStat.isFile()) {
      throw new Error(`MANIFEST_DEST_UNSAFE:${absPath}`);
    }
  }
  const buf = Buffer.from(JSON.stringify(obj, null, 2) + '\n', 'utf8');
  const expectedSha = crypto.createHash('sha256').update(buf).digest('hex');
  const tmpPath = `${absPath}.tmp.${process.pid}.${crypto.randomBytes(6).toString('hex')}`;
  let fd = null;
  try {
    fd = fs.openSync(tmpPath, 'wx');
    writeAllSync(fd, buf, path.win32.basename(absPath));
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = null;
    const tmpSha = defaultHashRegularFileSync(tmpPath);
    if (tmpSha !== expectedSha) {
      throw new Error(`MANIFEST_TEMP_HASH_MISMATCH:${absPath}`);
    }
    fs.renameSync(tmpPath, absPath);
  } catch (err) {
    if (fd !== null) {
      try { fs.closeSync(fd); } catch { /* ignore */ }
    }
    if (fs.existsSync(tmpPath)) {
      try { fs.unlinkSync(tmpPath); } catch { /* ignore */ }
    }
    throw err;
  }
  const postSha = defaultHashRegularFileSync(absPath);
  if (postSha !== expectedSha) {
    throw new Error(`MANIFEST_POST_RENAME_HASH_MISMATCH:${absPath}`);
  }
  return { manifestPath: absPath, manifestSha256: postSha, sizeBytes: buf.length };
}

export function verifyNativeArtifacts({
  sourcePaths = null,
  hashFile = defaultHashRegularFileSync,
  repoRoot = DEFAULT_REPO_ROOT,
} = {}) {
  const defaults = getDefaultSourcePaths(repoRoot);
  const resolvedSources = sourcePaths ? { ...defaults, ...sourcePaths } : defaults;
  const failures = [];
  const artifacts = {};

  for (const [key, spec] of Object.entries(NATIVE_ARTIFACT_SPECS)) {
    const filePath = resolvedSources[key];
    try {
      assertWindowsBackslashPath(filePath, key);
      let sizeBytes = null;
      if (hashFile === defaultHashRegularFileSync) {
        if (!fs.existsSync(filePath)) {
          failures.push(`ARTIFACT_MISSING:${key}:${filePath}`);
          artifacts[key] = { key, filename: spec.filename, path: filePath, expectedSha256: spec.expectedSha256, actualSha256: null, sizeBytes: null, ok: false };
          continue;
        }
        const st = fs.lstatSync(filePath);
        if (st.isSymbolicLink() || !st.isFile()) {
          failures.push(`ARTIFACT_TARGET_UNSAFE:${key}:${filePath}`);
          artifacts[key] = { key, filename: spec.filename, path: filePath, expectedSha256: spec.expectedSha256, actualSha256: null, sizeBytes: null, ok: false };
          continue;
        }
        sizeBytes = st.size;
      }
      const actualSha256 = hashFile(filePath);
      const ok = actualSha256 === spec.expectedSha256;
      if (!ok) {
        failures.push(`ARTIFACT_HASH_MISMATCH:${key}:expected=${spec.expectedSha256}:actual=${actualSha256}`);
      }
      artifacts[key] = { key, filename: spec.filename, path: filePath, expectedSha256: spec.expectedSha256, actualSha256, sizeBytes, ok };
    } catch (err) {
      failures.push(`ARTIFACT_ERROR:${key}:${String(err?.message ?? err)}`);
      artifacts[key] = { key, filename: spec.filename, path: filePath, expectedSha256: spec.expectedSha256, actualSha256: null, sizeBytes: null, ok: false };
    }
  }

  return { ok: failures.length === 0, failures, artifacts };
}

export function stageNativeArtifacts({
  apply = false,
  destDir = null,
  sourcePaths = null,
  hashFile = defaultHashRegularFileSync,
  repoRoot = DEFAULT_REPO_ROOT,
} = {}) {
  if (apply !== true) {
    const verified = verifyNativeArtifacts({ sourcePaths, hashFile, repoRoot });
    return {
      ok: verified.ok,
      mode: 'VERIFY_ONLY',
      applied: false,
      failures: verified.failures,
      artifacts: verified.artifacts,
      destDir: null,
      manifestPath: null,
      manifestSha256: null,
      stagedFiles: [],
      externalPinnedFiles: [],
    };
  }

  // Validate destination strictly BEFORE any filesystem mutation.
  const resolvedDestDir = assertSafeStagingDestDir(destDir, repoRoot);

  // Pre-verify ALL 5 source artifacts (fail closed with zero files written to destDir).
  const verified = verifyNativeArtifacts({ sourcePaths, hashFile, repoRoot });
  if (!verified.ok) {
    throw new Error(`NATIVE_ARTIFACTS_PREVERIFY_FAILED:${verified.failures.join(';')}`);
  }

  // Ensure destDir exists and is a real directory not pointing into calibration/region-lab/native/.
  fs.mkdirSync(resolvedDestDir, { recursive: true });
  assertSafeStagingDestDir(resolvedDestDir, repoRoot);

  const stagedFiles = [];
  for (const key of STAGED_ARTIFACT_KEYS) {
    const spec = NATIVE_ARTIFACT_SPECS[key];
    const srcInfo = verified.artifacts[key];
    const targetPath = path.win32.join(resolvedDestDir, spec.filename);
    const copied = copyFileAtomicallyVerified(srcInfo.path, targetPath, spec.expectedSha256, { hashFile });
    stagedFiles.push({
      key,
      filename: spec.filename,
      sourcePath: srcInfo.path,
      stagedPath: copied.stagedPath,
      expectedSha256: spec.expectedSha256,
      actualSha256: copied.actualSha256,
      sizeBytes: copied.sizeBytes,
    });
  }

  const externalPinnedFiles = EXTERNAL_PINNED_ARTIFACT_KEYS.map(key => {
    const spec = NATIVE_ARTIFACT_SPECS[key];
    const srcInfo = verified.artifacts[key];
    return {
      key,
      filename: spec.filename,
      path: srcInfo.path,
      expectedSha256: spec.expectedSha256,
      actualSha256: srcInfo.actualSha256,
      sizeBytes: srcInfo.sizeBytes,
    };
  });

  const manifestObj = {
    format: STAGE5_NATIVE_MANIFEST_FORMAT,
    createdAt: new Date().toISOString(),
    repoRoot: path.win32.resolve(String(repoRoot).replace(/\//g, '\\')),
    destDir: resolvedDestDir,
    deployedToNativeDir: false,
    stagedFiles,
    externalPinnedFiles,
  };
  const manifestOut = writeAtomicJsonVerified(
    path.win32.join(resolvedDestDir, 'staged-manifest.json'),
    manifestObj
  );

  return {
    ok: true,
    mode: 'APPLIED',
    applied: true,
    failures: [],
    artifacts: verified.artifacts,
    destDir: resolvedDestDir,
    manifestPath: manifestOut.manifestPath,
    manifestSha256: manifestOut.manifestSha256,
    stagedFiles,
    externalPinnedFiles,
  };
}

export function verifyStagedManifest(
  manifestPath,
  { hashFile = defaultHashRegularFileSync, repoRoot = DEFAULT_REPO_ROOT } = {}
) {
  const failures = [];
  assertWindowsBackslashPath(manifestPath, 'manifestPath');
  if (!fs.existsSync(manifestPath)) {
    return { ok: false, failures: [`MANIFEST_MISSING:${manifestPath}`], manifest: null, artifacts: {} };
  }
  let manifest;
  try {
    const st = fs.lstatSync(manifestPath);
    if (st.isSymbolicLink() || !st.isFile()) {
      return { ok: false, failures: [`MANIFEST_TARGET_UNSAFE:${manifestPath}`], manifest: null, artifacts: {} };
    }
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch (err) {
    return { ok: false, failures: [`MANIFEST_READ_ERROR:${String(err?.message ?? err)}`], manifest: null, artifacts: {} };
  }

  if (manifest?.format !== STAGE5_NATIVE_MANIFEST_FORMAT) {
    failures.push(`MANIFEST_FORMAT_INVALID:${String(manifest?.format)}`);
  }
  if (manifest?.deployedToNativeDir !== false) {
    failures.push('MANIFEST_DEPLOYED_TO_NATIVE_DIR_FORBIDDEN');
  }
  try {
    assertSafeStagingDestDir(manifest?.destDir, repoRoot);
  } catch (err) {
    failures.push(String(err?.message ?? err));
  }

  const artifacts = {};
  const stagedByKey = new Map(
    Array.isArray(manifest?.stagedFiles) ? manifest.stagedFiles.map(row => [row?.key, row]) : []
  );
  for (const key of STAGED_ARTIFACT_KEYS) {
    const spec = NATIVE_ARTIFACT_SPECS[key];
    const row = stagedByKey.get(key);
    if (!row || typeof row.stagedPath !== 'string') {
      failures.push(`MANIFEST_STAGED_ENTRY_MISSING:${key}`);
      continue;
    }
    try {
      assertWindowsBackslashPath(row.stagedPath, `manifest.${key}`);
      if (isForbiddenNativeDest(row.stagedPath, repoRoot)) {
        failures.push(`MANIFEST_STAGED_PATH_FORBIDDEN_NATIVE_DIR:${key}:${row.stagedPath}`);
        continue;
      }
      const actualSha = hashFile(row.stagedPath);
      const ok = actualSha === spec.expectedSha256;
      if (!ok) failures.push(`MANIFEST_STAGED_HASH_MISMATCH:${key}`);
      artifacts[key] = { key, filename: spec.filename, path: row.stagedPath, expectedSha256: spec.expectedSha256, actualSha256: actualSha, ok };
    } catch (err) {
      failures.push(`MANIFEST_STAGED_ERROR:${key}:${String(err?.message ?? err)}`);
    }
  }

  const extByKey = new Map(
    Array.isArray(manifest?.externalPinnedFiles) ? manifest.externalPinnedFiles.map(row => [row?.key, row]) : []
  );
  for (const key of EXTERNAL_PINNED_ARTIFACT_KEYS) {
    const spec = NATIVE_ARTIFACT_SPECS[key];
    const row = extByKey.get(key);
    if (!row || typeof row.path !== 'string') {
      failures.push(`MANIFEST_EXTERNAL_ENTRY_MISSING:${key}`);
      continue;
    }
    try {
      assertWindowsBackslashPath(row.path, `manifest.${key}`);
      const actualSha = hashFile(row.path);
      const ok = actualSha === spec.expectedSha256;
      if (!ok) failures.push(`MANIFEST_EXTERNAL_HASH_MISMATCH:${key}`);
      artifacts[key] = { key, filename: spec.filename, path: row.path, expectedSha256: spec.expectedSha256, actualSha256: actualSha, ok };
    } catch (err) {
      failures.push(`MANIFEST_EXTERNAL_ERROR:${key}:${String(err?.message ?? err)}`);
    }
  }

  return { ok: failures.length === 0, failures, manifest, artifacts };
}

function parseCliArgs(argv) {
  let verifyOnly = false;
  let apply = false;
  let destDir = null;
  let manifestPath = null;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--verify-only') {
      verifyOnly = true;
    } else if (arg === '--apply') {
      apply = true;
    } else if (arg === '--dest') {
      destDir = argv[i + 1] ?? '';
      i += 1;
    } else if (arg === '--manifest') {
      manifestPath = argv[i + 1] ?? '';
      i += 1;
    } else {
      throw new Error(`UNKNOWN_CLI_ARG:${arg}`);
    }
  }
  if (verifyOnly && apply) {
    throw new Error('CONFLICTING_CLI_FLAGS:VERIFY_ONLY_AND_APPLY');
  }
  if (apply && !destDir) {
    throw new Error('APPLY_REQUIRES_DEST_DIR');
  }
  if (!apply && destDir !== null) {
    throw new Error('DEST_FLAG_REQUIRES_APPLY');
  }
  if (apply && manifestPath !== null) {
    throw new Error('MANIFEST_FLAG_FORBIDDEN_WITH_APPLY');
  }
  return { verifyOnly: !apply, apply, destDir, manifestPath };
}

function main() {
  const args = parseCliArgs(process.argv.slice(2));
  if (args.apply) {
    const out = stageNativeArtifacts({ apply: true, destDir: args.destDir });
    console.log(JSON.stringify(out, null, 2));
    if (!out.ok) process.exitCode = 1;
    return;
  }
  if (args.manifestPath) {
    const out = verifyStagedManifest(args.manifestPath);
    console.log(JSON.stringify({ mode: 'VERIFY_MANIFEST', ...out }, null, 2));
    if (!out.ok) process.exitCode = 1;
    return;
  }
  const out = stageNativeArtifacts({ apply: false });
  console.log(JSON.stringify(out, null, 2));
  if (!out.ok) process.exitCode = 1;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  try {
    main();
  } catch (err) {
    console.error(JSON.stringify({ ok: false, error: String(err?.message ?? err) }));
    process.exitCode = 1;
  }
}
