'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const root = path.resolve(__dirname, '../../..');
const backend = path.resolve(root, 'nest-boilerplate/nest-boilerplate');
const src = path.join(backend, 'src');
const offline = createRequire(path.join(backend, 'package.json'));
const hash = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const digest = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const relative = file => path.relative(root, file).split(path.sep).join('/');

// Isolated CommonJS loader: no bootstrap, CLI, provider, settings, dotenv or service dependencies.
function loadCore() {
  const ts = offline('typescript');
  const cache = new Map();
  function load(filename) {
    const file = path.resolve(filename);
    const key = relative(file);
    assert.ok(file.startsWith(src + path.sep) && key.endsWith('.ts') &&
      !/\.spec\.ts$|\.provider\.ts$|\.service\.ts$|\/config\/|\/audit\//i.test(key), 'OFFLINE_IMPORT_FORBIDDEN');
    if (cache.has(file)) return cache.get(file);
    const out = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
      fileName: file, reportDiagnostics: true,
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
    });
    assert.equal(out.diagnostics.length, 0, 'OFFLINE_TRANSPILE_FAILED');
    const exports = {};
    cache.set(file, exports);
    function resolve(id) {
      if (['node:crypto', 'crypto', 'zod'].includes(id)) return offline(id);
      assert.ok(id.startsWith('@/') || id.startsWith('.'), 'OFFLINE_DEPENDENCY_FORBIDDEN:' + id);
      const base = id.startsWith('@/') ? path.resolve(src, id.slice(2)) : path.resolve(path.dirname(file), id);
      return load(fs.existsSync(base + '.ts') ? base + '.ts' : path.join(base, 'index.ts'));
    }
    const wrapper = require('node:module').wrap(out.outputText);
    require('node:vm').runInThisContext(wrapper, { filename: file })(exports, resolve, { exports }, file, path.dirname(file));
    return exports;
  }
  const ai = path.join(src, 'modules/ai/investigation');
  const corpus = load(path.join(ai, 'eval/gemini-eval-corpus.ts'));
  const model = load(path.join(ai, 'investigation-model.ts'));
  const { InvestigationCore } = load(path.join(ai, 'investigation-core.ts'));
  const { calculate } = load(path.join(src, 'modules/simulation/engine/compute.ts'));
  const { INVESTIGATION_MODEL_QUOTA: quota } = load(path.join(src, 'common/contracts/phase3/investigation-model-request.schema.ts'));
  const legacy = corpus.buildGeminiEvalCorpus();
  const current = require('./fixtures.cjs').buildV5({ legacy, calculate, InvestigationCore,
    prepareInvestigationModel: model.prepareInvestigationModel, hash });
  return { model, quota, legacy, current, score: corpus.scoreEvalOutcome, imports: [...cache.keys()].map(relative) };
}

module.exports = { loadCore, root, backend, relative, digest, hash };
