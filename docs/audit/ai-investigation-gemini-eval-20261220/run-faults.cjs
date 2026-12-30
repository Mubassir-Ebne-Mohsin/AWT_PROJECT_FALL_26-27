'use strict';
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');
const { createRequire } = require('node:module');

const audit = __dirname;
const backend = path.resolve(audit, '../../../nest-boilerplate/nest-boilerplate');
const fromBackend = createRequire(path.join(backend, 'package.json'));
const ts = fromBackend('typescript');
const output = path.join(audit, 'reviewed-mutants');
if (fs.existsSync(output)) throw Error('REVIEWED_MUTANTS_EXISTS');
fs.mkdirSync(output, { recursive: false });

const faults = JSON.parse(fs.readFileSync(path.join(audit, 'fault-definitions.json'), 'utf8'));
const baseConfig = JSON.parse(fs.readFileSync(path.join(audit, 'jest.eval-offline.json'), 'utf8'));
const transformerPath = path.join(audit, 'fault-transformer.cjs');
const results = [];

for (const f of faults) {
  const source = fs.readFileSync(path.join(backend, 'src', f.file), 'utf8');
  if (source.split(f.from).length !== 2) throw Error('FAULT_ANCHOR:' + f.id);
  const mutated = source.replace(f.from, () => f.to);
  const diagnostics = ts.transpileModule(mutated, {
    reportDiagnostics: true,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      experimentalDecorators: true,
      emitDecoratorMetadata: true,
      esModuleInterop: true,
    },
  }).diagnostics || [];
  if (diagnostics.some(d => d.category === ts.DiagnosticCategory.Error)) {
    throw Error('FAULT_SYNTAX:' + f.id);
  }
  const jestConfig = {
    ...baseConfig,
    transform: {
      '^.+.ts$': [
        transformerPath,
        {
          tsconfig: baseConfig.transform['^.+.ts$'][1].tsconfig,
          diagnostics: false,
          fault: f.id,
        },
      ],
    },
    cache: false,
  };
  const cfgPath = path.join(audit, f.id + '.jest.json');
  fs.writeFileSync(cfgPath, JSON.stringify(jestConfig, null, 2) + '\n', { flag: 'wx' });

  const result = cp.spawnSync(
    process.execPath,
    [
      '--max-old-space-size=512',
      'node_modules/jest/bin/jest.js',
      '--config', cfgPath,
      '--runInBand',
      '--runTestsByPath',
      'src/modules/ai/investigation/eval/gemini-eval-harness.spec.ts',
      '--silent',
    ],
    { cwd: backend, encoding: 'utf8', windowsHide: true, timeout: 60000, maxBuffer: 1048576 },
  );
  const out = String(result.stdout || '') + String(result.stderr || '');
  fs.writeFileSync(path.join(output, f.id + '.log'), out, { flag: 'wx' });
  const detected =
    result.status !== 0 &&
    /Tests:\s+\d+ failed/.test(out) &&
    !/heap out of memory|Test suite failed to run|FAULT_ANCHOR_MISMATCH/.test(out);
  const row = { id: f.id, file: f.file, syntaxValid: true, detected, exitCode: result.status };
  results.push(row);
  console.log(JSON.stringify(row));
}

fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(results, null, 2) + '\n', { flag: 'wx' });
const detectedCount = results.filter(v => v.detected).length;
console.log(JSON.stringify({ total: faults.length, detected: detectedCount, allDetected: detectedCount === faults.length }));
if (results.length !== faults.length || detectedCount !== faults.length) process.exitCode = 2;
