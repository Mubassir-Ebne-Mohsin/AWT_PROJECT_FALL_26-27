'use strict';
// Do the read-only V4 reconciliation before importing any evaluation source.
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const assert = require('node:assert/strict');
const { verify, checkedFile, root, packetDir, anchor } = require('./run-live-eval.cjs');

// The immutable corpus loader intentionally excludes services. Extend it here with a
// local dependency map for the real admission service and the isolated synthetic store.
function prepare() {
  const { packet, corpus } = verify();
  const pins = new Map(packet.sourcePins.map(s => [s.path, s.sha256]));
  const service = [...pins.keys()].find(s => s.endsWith('/investigation-model.service.ts'));
  const src = service.slice(0, service.indexOf('/modules/ai/investigation/'));
  const ai = src + '/modules/ai/investigation/';
  const local = createRequire(path.resolve(root, src, '../package.json'));
  const ts = local('typescript');
  const extra = new Set(['common/errors/index.ts', 'common/errors/app.exception.ts',
    'common/contracts/phase3/investigation-lifecycle.schema.ts'].map(s => src + '/' + s));
  const cache = new Map();
  function load(key) {
    if (cache.has(key)) return cache.get(key);
    assert.ok(key.startsWith(src + '/') && (extra.has(key) || pins.has(key)) &&
      !/\.provider\.|\/config\/|\.spec\.|\.store\.|\/ai\.module\./.test(key), 'OFFLINE_IMPORT_BLOCKED');
    const source = pins.has(key) ? checkedFile(root, key, pins.get(key)) : fs.readFileSync(path.join(root, key));
    const out = ts.transpileModule(source.toString('utf8'), {
      fileName: key, reportDiagnostics: true,
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
        experimentalDecorators: true, emitDecoratorMetadata: true, esModuleInterop: true },
    });
    assert.equal(out.diagnostics.length, 0, 'OFFLINE_TRANSPILE_FAILED');
    const exports = {};
    cache.set(key, exports);
    function resolve(name) {
      if (['node:crypto','crypto','zod','@nestjs/common'].includes(name)) return local(name);
      // Inject only the Nest token; exclude the real ORM store and bootstrap.
      if (name === './investigation-model.store') return { INVESTIGATION_MODEL_STORE: Symbol('offline-store') };
      assert.ok(name.startsWith('@/') || name.startsWith('.'), 'IMPORT_REJECTED');
      const base = name.startsWith('@/') ? src + '/' + name.slice(2) : path.posix.join(path.posix.dirname(key), name);
      return load(base + (base.endsWith('/errors') ? '/index.ts' : '.ts'));
    }
    const wrapper = require('node:module').wrap(out.outputText);
    require('node:vm').runInThisContext(wrapper, { filename: key })(exports, resolve, { exports }, key, path.posix.dirname(key));
    return exports;
  }
  const { validateEvalRegistration, InMemoryEvalModelStore } = load(ai + 'eval/gemini-eval-harness.ts');
  const { InvestigationModelService } = load(service);
  const { scoreEvalOutcome } = load(ai + 'eval/gemini-eval-corpus.ts');
  const { meetsStructuralRubric } = require(path.join(packetDir, 'rubric.cjs'));
  const registration = { packetId: packet.packetId, ownerId: packet.settings.syntheticOwnerId, model: packet.model,
    corpusSha256: packet.corpusSha256, scheduledUtcDates: packet.schedule.scheduledUtcDates,
    caseSchedule: packet.schedule.caseSchedule, authorized: false };
  validateEvalRegistration(registration, corpus);
  return {
    packet, corpus, anchor, registration,
    store: () => new InMemoryEvalModelStore(),
    service: (...args) => new InvestigationModelService(...args),
    assess: (fixture, record) => meetsStructuralRubric(fixture, record, scoreEvalOutcome),
    loaded: [...cache.keys()].sort(),
  };
}

module.exports = { prepare };
