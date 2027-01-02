// Child-side zero-TypeScript verified binding over a parent-transpiled V2 bundle.
// MUST NOT import `typescript` or `binding.mjs` (keeps cold child commit well under 192 MiB).
// Verifies bundle SHA-256, baseline.json head & hash, every module's codeSha256,
// and all 22 on-disk .ts source SHA-256 hashes before and after simulateRegionalV2.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import {
  check,
  freeze,
  hash,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/contract.mjs';

const V2_BUNDLE_FORMAT = 'RL_SV_V2_TRANSPILED_BUNDLE_R2';
const EXPECTED_BASELINE_HEAD = 'ba246e651c7b4adc1f2ebe364bd28dfeb5819f20';
const MAX_V2_BUNDLE_BYTES = 2 * 1024 * 1024;
const HEX64_RE = /^[a-f0-9]{64}$/;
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

function isPlainObject(v) {
  if (v == null || typeof v !== 'object' || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

/**
 * Loads a SHA-256-verified pre-transpiled V2 engine bundle and returns a frozen
 * `{ identity, load, verify }` binding compatible with frozen R1.4 engine-adapter.mjs.
 */
export function createPreTranspiledV2Binding({
  bundlePath,
  expectedBundleSha256,
  repoRoot = DEFAULT_ROOT,
} = {}) {
  check(typeof bundlePath === 'string' && bundlePath.trim().length > 0, 'V2_BUNDLE_PATH_REQUIRED');
  check(
    typeof expectedBundleSha256 === 'string' && HEX64_RE.test(expectedBundleSha256),
    'V2_BUNDLE_EXPECTED_SHA_INVALID'
  );

  const st = fs.lstatSync(bundlePath);
  check(!st.isSymbolicLink() && st.isFile(), `V2_BUNDLE_TARGET_UNSAFE:${bundlePath}`);
  check(st.size > 0 && st.size <= MAX_V2_BUNDLE_BYTES, `V2_BUNDLE_SIZE_INVALID:${st.size}`);

  const rawBuf = fs.readFileSync(bundlePath);
  const actualBundleSha = sha256Buffer(rawBuf);
  check(
    actualBundleSha === expectedBundleSha256,
    `V2_BUNDLE_HASH_MISMATCH:expected=${expectedBundleSha256}:actual=${actualBundleSha}`
  );

  const bundle = JSON.parse(rawBuf.toString('utf8'));
  check(isPlainObject(bundle), 'V2_BUNDLE_INVALID');
  check(bundle.format === V2_BUNDLE_FORMAT, `V2_BUNDLE_FORMAT_INVALID:${String(bundle.format)}`);
  check(bundle.baselineHead === EXPECTED_BASELINE_HEAD, `V2_BUNDLE_BASELINE_HEAD_INVALID:${String(bundle.baselineHead)}`);
  check(typeof bundle.baselineHash === 'string' && HEX64_RE.test(bundle.baselineHash), 'V2_BUNDLE_BASELINE_HASH_INVALID');
  check(isPlainObject(bundle.modules), 'V2_BUNDLE_MODULES_INVALID');

  const root = fs.realpathSync(repoRoot);
  const engineDir = path.join(root, 'nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine');
  const baselinePath = path.join(root, 'calibration/region-lab/pilots/service-variability-r2/baseline.json');
  const baseline = JSON.parse(fs.readFileSync(baselinePath, 'utf8'));
  check(baseline.head === EXPECTED_BASELINE_HEAD, 'BASELINE_HEAD');
  const actualBaselineHash = hash(baseline);
  check(actualBaselineHash === bundle.baselineHash, 'V2_BUNDLE_BASELINE_HASH_MISMATCH');

  const pinned = new Map(baseline.files.map(row => [path.resolve(root, row.path), row.sha256]));
  const moduleKeys = Object.keys(bundle.modules).sort();
  check(moduleKeys.length > 0, 'V2_BUNDLE_EMPTY');

  const verifiedEntries = new Map();
  for (const relPosix of moduleKeys) {
    check(
      typeof relPosix === 'string' &&
        relPosix.length > 0 &&
        !relPosix.includes('..') &&
        !relPosix.includes('\\') &&
        !path.isAbsolute(relPosix) &&
        relPosix.endsWith('.ts') &&
        !relPosix.endsWith('.spec.ts'),
      `V2_BUNDLE_MODULE_PATH_INVALID:${String(relPosix)}`
    );
    const entry = bundle.modules[relPosix];
    check(isPlainObject(entry), `V2_BUNDLE_MODULE_ENTRY_INVALID:${relPosix}`);
    check(entry.relPath === relPosix, `V2_BUNDLE_MODULE_REL_MISMATCH:${relPosix}`);
    check(typeof entry.srcSha256 === 'string' && HEX64_RE.test(entry.srcSha256), `V2_BUNDLE_SRC_SHA_INVALID:${relPosix}`);
    check(typeof entry.codeSha256 === 'string' && HEX64_RE.test(entry.codeSha256), `V2_BUNDLE_CODE_SHA_INVALID:${relPosix}`);
    check(typeof entry.code === 'string' && entry.code.length > 0, `V2_BUNDLE_CODE_INVALID:${relPosix}`);

    const absFile = path.resolve(engineDir, relPosix);
    check(absFile.startsWith(engineDir + path.sep) && pinned.has(absFile), `UNPINNED_ENGINE_IMPORT:${relPosix}`);
    check(entry.srcSha256 === pinned.get(absFile), `V2_BUNDLE_SRC_SHA_MISMATCH:${relPosix}`);
    check(sha256Text(entry.code) === entry.codeSha256, `V2_BUNDLE_MODULE_CODE_HASH_MISMATCH:${relPosix}`);

    verifiedEntries.set(relPosix, { absFile, srcSha256: entry.srcSha256, code: entry.code });
  }

  function verifySubset() {
    for (const [relPosix, entry] of verifiedEntries.entries()) {
      check(fs.realpathSync(entry.absFile) === entry.absFile, `SOURCE_SYMLINK_FORBIDDEN:${relPosix}`);
      check(sha256FileSync(entry.absFile) === entry.srcSha256, `PROTECTED_SOURCE_CHANGED:${relPosix}`);
    }
    return { verified: true, files: verifiedEntries.size, baselineHash: actualBaselineHash };
  }

  verifySubset();

  const hostRequire = createRequire(path.join(root, 'nest-boilerplate/nest-boilerplate/package.json'));
  const cache = new Map();

  function load(relative) {
    const absFile = path.resolve(engineDir, relative);
    check(
      absFile.startsWith(engineDir + path.sep) && absFile.endsWith('.ts') && !absFile.endsWith('.spec.ts') && pinned.has(absFile),
      `UNPINNED_ENGINE_IMPORT:${relative}`
    );
    const relPosix = path.relative(engineDir, absFile).replace(/\\/g, '/');
    const entry = verifiedEntries.get(relPosix);
    check(entry != null, `V2_BUNDLE_MODULE_MISSING:${relPosix}`);
    check(
      fs.realpathSync(absFile) === absFile && sha256FileSync(absFile) === entry.srcSha256,
      `SOURCE_BINDING_CHANGED:${relPosix}`
    );
    if (cache.has(absFile)) return cache.get(absFile).exports;

    const module = { exports: {} };
    cache.set(absFile, module);
    const localRequire = name => {
      if (name === 'zod' || name === 'node:crypto' || name === 'node:perf_hooks') return hostRequire(name);
      if (name.startsWith('@/modules/region-lab/engine/')) {
        return load(name.slice('@/modules/region-lab/engine/'.length) + '.ts');
      }
      if (name.startsWith('.')) {
        return load(path.relative(engineDir, path.resolve(path.dirname(absFile), name + '.ts')));
      }
      throw new Error(`DISALLOWED_ENGINE_DEPENDENCY:${name}`);
    };
    // Trusted, SHA-256-verified pre-transpiled repository code only.
    vm.runInThisContext('(function(require,module,exports){' + entry.code + '\n})', { filename: absFile })(
      localRequire,
      module,
      module.exports
    );
    return module.exports;
  }

  const identity = freeze({
    head: baseline.head,
    baselineHash: actualBaselineHash,
    node: process.version,
    typescript: bundle.typescript ?? null,
    zod: bundle.zod ?? null,
    bundleSha256: expectedBundleSha256,
    preTranspiled: true,
    moduleCount: verifiedEntries.size,
  });

  return Object.freeze({ identity, load, verify: verifySubset });
}
