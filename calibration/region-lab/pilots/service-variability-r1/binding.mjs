import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { check, freeze, hash } from './contract.mjs';

const root = fs.realpathSync(fileURLToPath(new URL('../../../../', import.meta.url)));
const engine = path.join(root, 'nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine');
const require = createRequire(path.join(root, 'nest-boilerplate/nest-boilerplate/package.json'));
const baseline = JSON.parse(fs.readFileSync(new URL('./baseline.json', import.meta.url), 'utf8'));
const shaFile = file => {
  const fd = fs.openSync(file, 'r'), buffer = Buffer.alloc(64 * 1024), h = createHash('sha256');
  try { let count; while ((count = fs.readSync(fd, buffer, 0, buffer.length, null))) h.update(buffer.subarray(0, count)); return h.digest('hex'); }
  finally { fs.closeSync(fd); }
};
export function verifyBaseline() {
  check(baseline.head === 'ba246e651c7b4adc1f2ebe364bd28dfeb5819f20', 'BASELINE_HEAD');
  for (const row of baseline.files) {
    check(typeof row.path === 'string' && !row.path.includes('..') && !row.path.includes('\\') && !path.isAbsolute(row.path) && !/(^|\/)\.env(?:\.|$)/.test(row.path), 'BASELINE_PATH');
    const resolved = path.resolve(root, row.path);
    check(fs.realpathSync(resolved) === resolved && shaFile(resolved) === row.sha256, 'PROTECTED_SOURCE_CHANGED:' + row.path);
  }
  return { verified: true, files: baseline.files.length, baselineHash: hash(baseline) };
}
export function createBinding() {
  verifyBaseline();
  const ts = require('typescript'), zodVersion = require('zod/package.json').version, cache = new Map();
  const pinned = new Map(baseline.files.map(row => [path.resolve(root, row.path), row.sha256]));
  function load(relative) {
    const file = path.resolve(engine, relative);
    check(file.startsWith(engine + path.sep) && file.endsWith('.ts') && !file.endsWith('.spec.ts') && pinned.has(file), 'UNPINNED_ENGINE_IMPORT');
    check(fs.realpathSync(file) === file && shaFile(file) === pinned.get(file), 'SOURCE_BINDING_CHANGED');
    if (cache.has(file)) return cache.get(file).exports;
    const output = ts.transpileModule(fs.readFileSync(file, 'utf8'), { fileName: file, reportDiagnostics: true,
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } });
    check(!output.diagnostics?.some(d => d.category === ts.DiagnosticCategory.Error), 'TRANSPILE_DIAGNOSTIC');
    const module = { exports: {} }; cache.set(file, module);
    const localRequire = name => {
      if (name === 'zod' || ['node:crypto', 'node:perf_hooks'].includes(name)) return require(name);
      if (name.startsWith('@/modules/region-lab/engine/')) return load(name.slice('@/modules/region-lab/engine/'.length) + '.ts');
      if (name.startsWith('.')) return load(path.relative(engine, path.resolve(path.dirname(file), name + '.ts')));
      throw Error('DISALLOWED_ENGINE_DEPENDENCY:' + name);
    };
    // Trusted, pinned repository code only. This is not an untrusted-code sandbox.
    vm.runInThisContext('(function(require,module,exports){' + output.outputText + '\n})', { filename: file })(localRequire, module, module.exports);
    return module.exports;
  }
  const identity = freeze({ head: baseline.head, baselineHash: hash(baseline), node: process.version, typescript: ts.version, zod: zodVersion });
  const instance = { identity, load, verify: verifyBaseline };
  return Object.freeze(instance);
}
