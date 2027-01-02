// Parent-side one-time transpiler for the 22 transitive V2 engine TypeScript files.
// Uses unmodified binding.mjs verifyBaseline() and exact binding.mjs ts.transpileModule options.
// Zero edits to frozen R1.4, binding.mjs, or any V2 source file.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyBaseline } from '../../../calibration/region-lab/pilots/service-variability-r2/binding.mjs';
import {
  check,
  freeze,
  hash,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/contract.mjs';

export const V2_BUNDLE_FORMAT = 'RL_SV_V2_TRANSPILED_BUNDLE_R2';
export const EXPECTED_BASELINE_HEAD = 'ba246e651c7b4adc1f2ebe364bd28dfeb5819f20';
export const V2_BUNDLE_ENTRYPOINTS = freeze(['v2/regional-engine-v2.ts', 'v2/scenario-v2.ts']);
export const MAX_V2_BUNDLE_BYTES = 2 * 1024 * 1024;

const DEFAULT_ROOT = fs.realpathSync(fileURLToPath(new URL('../../../', import.meta.url)));

function sha256Buffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function sha256Text(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

function sha256FileSync(filePath) {
  const fd = fs.openSync(filePath, 'r');
  const buf = Buffer.alloc(64 * 1024);
  const h = crypto.createHash('sha256');
  try {
    let n;
    while ((n = fs.readSync(fd, buf, 0, buf.length, null))) {
      h.update(buf.subarray(0, n));
    }
    return h.digest('hex');
  } finally {
    fs.closeSync(fd);
  }
}

function toPosixRel(engineDir, absFile) {
  return path.relative(engineDir, absFile).replace(/\\/g, '/');
}

/**
 * Verifies the full 155-file baseline via unmodified binding.mjs verifyBaseline(),
 * then recursively transpiles v2/scenario-v2.ts, v2/regional-engine-v2.ts, and all
 * transitive pinned engine dependencies into one deterministic SHA-256-addressed bundle.
 */
export function buildVerifiedV2TranspiledBundle({ repoRoot = DEFAULT_ROOT } = {}) {
  const root = fs.realpathSync(repoRoot);
  const baselineRes = verifyBaseline();
  check(baselineRes?.verified === true, 'BASELINE_VERIFY_FAILED');

  const baselinePath = path.join(root, 'calibration/region-lab/pilots/service-variability-r2/baseline.json');
  const baseline = JSON.parse(fs.readFileSync(baselinePath, 'utf8'));
  check(baseline.head === EXPECTED_BASELINE_HEAD, `BASELINE_HEAD_MISMATCH:${String(baseline.head)}`);
  const baselineHash = hash(baseline);

  const engineDir = path.join(root, 'nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine');
  const localRequire = createRequire(path.join(root, 'nest-boilerplate/nest-boilerplate/package.json'));
  const ts = localRequire('typescript');
  const zodVersion = localRequire('zod/package.json').version;
  const pinned = new Map(baseline.files.map(row => [path.resolve(root, row.path), row.sha256]));

  const compiled = new Map();
  const requireRe = /(?:^|[^\w$.])require\(\s*(['"])([^'"]+)\1\s*\)/g;

  function transpileRecursive(relative) {
    const absFile = path.resolve(engineDir, relative);
    check(
      absFile.startsWith(engineDir + path.sep) && absFile.endsWith('.ts') && !absFile.endsWith('.spec.ts') && pinned.has(absFile),
      `UNPINNED_ENGINE_IMPORT:${relative}`
    );
    const relPosix = toPosixRel(engineDir, absFile);
    if (compiled.has(relPosix)) return;

    check(fs.realpathSync(absFile) === absFile, `SOURCE_SYMLINK_FORBIDDEN:${relPosix}`);
    const srcSha256 = sha256FileSync(absFile);
    check(srcSha256 === pinned.get(absFile), `SOURCE_BINDING_CHANGED:${relPosix}`);

    const sourceText = fs.readFileSync(absFile, 'utf8');
    const output = ts.transpileModule(sourceText, {
      fileName: absFile,
      reportDiagnostics: true,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    });
    check(
      !output.diagnostics?.some(d => d.category === ts.DiagnosticCategory.Error),
      `TRANSPILE_DIAGNOSTIC:${relPosix}`
    );

    const code = output.outputText;
    compiled.set(relPosix, {
      relPath: relPosix,
      srcSha256,
      codeSha256: sha256Text(code),
      code,
    });

    const scanRe = new RegExp(requireRe.source, 'g');
    let match;
    while ((match = scanRe.exec(code)) !== null) {
      const dep = match[2];
      if (dep === 'zod' || dep === 'node:crypto' || dep === 'node:perf_hooks') continue;
      if (dep.startsWith('@/modules/region-lab/engine/')) {
        transpileRecursive(dep.slice('@/modules/region-lab/engine/'.length) + '.ts');
      } else if (dep.startsWith('.')) {
        transpileRecursive(path.relative(engineDir, path.resolve(path.dirname(absFile), dep + '.ts')));
      } else {
        throw new Error(`DISALLOWED_ENGINE_DEPENDENCY:${dep}`);
      }
    }
  }

  for (const ep of V2_BUNDLE_ENTRYPOINTS) {
    transpileRecursive(ep);
  }

  const modules = {};
  for (const key of [...compiled.keys()].sort()) {
    modules[key] = compiled.get(key);
  }

  const bundle = freeze({
    format: V2_BUNDLE_FORMAT,
    baselineHead: baseline.head,
    baselineHash,
    node: process.version,
    typescript: ts.version,
    zod: zodVersion,
    entrypoints: V2_BUNDLE_ENTRYPOINTS,
    moduleCount: Object.keys(modules).length,
    modules,
  });

  const bundleJson = JSON.stringify(bundle);
  const bundleBuf = Buffer.from(bundleJson, 'utf8');
  check(bundleBuf.length > 0 && bundleBuf.length <= MAX_V2_BUNDLE_BYTES, `V2_BUNDLE_OVERSIZE:${bundleBuf.length}`);
  const bundleSha256 = sha256Buffer(bundleBuf);

  return freeze({
    bundle,
    bundleJson,
    bundleBytes: bundleBuf.length,
    bundleSha256,
    moduleCount: bundle.moduleCount,
  });
}

/**
 * Builds and atomically writes the verified V2 transpiled bundle to `destPath`,
 * re-reading and verifying SHA-256 after rename.
 */
export function writeVerifiedV2TranspiledBundle({ destPath, repoRoot = DEFAULT_ROOT } = {}) {
  check(typeof destPath === 'string' && destPath.trim().length > 0, 'V2_BUNDLE_DEST_REQUIRED');
  const built = buildVerifiedV2TranspiledBundle({ repoRoot });
  const buf = Buffer.from(built.bundleJson, 'utf8');
  const resolvedDest = path.resolve(destPath);
  fs.mkdirSync(path.dirname(resolvedDest), { recursive: true });
  const tmpPath = `${resolvedDest}.tmp.${process.pid}.${crypto.randomBytes(6).toString('hex')}`;
  let fd = null;
  try {
    fd = fs.openSync(tmpPath, 'wx');
    let off = 0;
    while (off < buf.length) {
      const n = fs.writeSync(fd, buf, off, buf.length - off);
      check(Number.isInteger(n) && n > 0, `SHORT_WRITE:${resolvedDest}`);
      off += n;
    }
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = null;
    fs.renameSync(tmpPath, resolvedDest);
  } catch (err) {
    if (fd !== null) {
      try { fs.closeSync(fd); } catch { /* ignore */ }
    }
    try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch { /* ignore */ }
    throw err;
  }
  const postSha = sha256FileSync(resolvedDest);
  check(postSha === built.bundleSha256, `V2_BUNDLE_POST_RENAME_HASH_MISMATCH:${postSha}`);
  return freeze({
    bundlePath: resolvedDest,
    bundleSha256: built.bundleSha256,
    bundleBytes: built.bundleBytes,
    moduleCount: built.moduleCount,
  });
}
