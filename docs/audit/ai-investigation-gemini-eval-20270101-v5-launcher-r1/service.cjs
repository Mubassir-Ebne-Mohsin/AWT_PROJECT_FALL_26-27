'use strict';
// Do the read-only V5 reconciliation before importing any evaluation source.
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const assert = require('node:assert/strict');
const { verify, checkedFile, root, packetDir, anchor } = require('./run-live-eval.cjs');

// Loads real pinned Investigation service, provider, scorer, and pure config guards
// in isolation without Nest bootstrap, ORM, Redis, dotenv, or real network fetch.
function prepare() {
  const { packet, corpus, manifestSha256 } = verify();
  const pins = new Map(packet.sourcePins.map(s => [s.path, s.sha256]));
  const servicePath = [...pins.keys()].find(s => s.endsWith('/investigation-model.service.ts'));
  const src = servicePath.slice(0, servicePath.indexOf('/modules/ai/investigation/'));
  const ai = src + '/modules/ai/investigation/';
  const local = createRequire(path.resolve(root, src, '../package.json'));
  const ts = local('typescript');
  const extra = new Set([
    'common/errors/index.ts',
    'common/errors/app.exception.ts',
    'common/contracts/phase3/investigation-lifecycle.schema.ts',
  ].map(s => src + '/' + s));
  const allowedPureConfig = new Set([
    src + '/config/chat.settings.ts',
    src + '/config/investigation-gemini.settings.ts',
  ]);
  const cache = new Map();
  function load(key) {
    if (cache.has(key)) return cache.get(key);
    const isAllowedConfig = allowedPureConfig.has(key);
    const isAllowedProvider = key === ai + 'gemini-investigation.provider.ts';
    assert.ok(
      key.startsWith(src + '/') &&
      (extra.has(key) || pins.has(key)) &&
      !/\.spec\.|\.store\.|\/ai\.module\.|\/app\.config\./.test(key) &&
      (isAllowedConfig || !/\/config\//.test(key)) &&
      (isAllowedProvider || !/\.provider\./.test(key)),
      'OFFLINE_IMPORT_BLOCKED:' + key,
    );
    const source = pins.has(key) ? checkedFile(root, key, pins.get(key)) : fs.readFileSync(path.join(root, key));
    const out = ts.transpileModule(source.toString('utf8'), {
      fileName: key, reportDiagnostics: true,
      compilerOptions: {
        target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
        experimentalDecorators: true, emitDecoratorMetadata: true, esModuleInterop: true,
      },
    });
    assert.equal(out.diagnostics.length, 0, 'OFFLINE_TRANSPILE_FAILED');
    const exports = {};
    cache.set(key, exports);
    function resolve(name) {
      if (['node:crypto', 'crypto', 'zod', '@nestjs/common'].includes(name)) return local(name);
      // Inject only the Nest token; exclude the real ORM store and bootstrap.
      if (name === './investigation-model.store') return { INVESTIGATION_MODEL_STORE: Symbol('offline-store') };
      assert.ok(name.startsWith('@/') || name.startsWith('.'), 'IMPORT_REJECTED:' + name);
      const base = name.startsWith('@/') ? src + '/' + name.slice(2) : path.posix.join(path.posix.dirname(key), name);
      return load(base + (base.endsWith('/errors') ? '/index.ts' : '.ts'));
    }
    const wrapper = require('node:module').wrap(out.outputText);
    require('node:vm').runInThisContext(wrapper, { filename: key })(exports, resolve, { exports }, key, path.posix.dirname(key));
    return exports;
  }

  const { validateEvalRegistration, InMemoryEvalModelStore } = load(ai + 'eval/gemini-eval-harness.ts');
  const { InvestigationModelService } = load(servicePath);
  const { GeminiInvestigationProvider } = load(ai + 'gemini-investigation.provider.ts');
  const { scoreEvalOutcome } = load(ai + 'eval/gemini-eval-corpus.ts');
  const { chatSettings } = load(src + '/config/chat.settings.ts');
  const { investigationGeminiConfiguration } = load(src + '/config/investigation-gemini.settings.ts');
  const { meetsStructuralRubric } = require(path.join(packetDir, 'rubric.cjs'));

  const registration = {
    packetId: packet.packetId,
    ownerId: packet.settings.syntheticOwnerId,
    model: packet.model,
    corpusSha256: packet.corpusSha256,
    scheduledUtcDates: packet.schedule.scheduledUtcDates,
    caseSchedule: packet.schedule.caseSchedule,
    authorized: false,
  };
  validateEvalRegistration(registration, corpus);

  // Offline provider factory: requires an explicit injected fetch double; never uses globalThis.fetch.
  function provider(options, injectedFetch) {
    assert.equal(typeof injectedFetch, 'function', 'EXPLICIT_FETCH_DOUBLE_REQUIRED');
    return new GeminiInvestigationProvider(options, injectedFetch);
  }

  return {
    packet,
    corpus,
    anchor,
    manifestSha256,
    registration,
    store: () => new InMemoryEvalModelStore(),
    service: (...args) => new InvestigationModelService(...args),
    provider,
    chatSettings,
    investigationGeminiConfiguration,
    assess: (fixture, record) => meetsStructuralRubric(fixture, record, scoreEvalOutcome),
    loaded: [...cache.keys()].sort(),
  };
}

module.exports = { prepare };
