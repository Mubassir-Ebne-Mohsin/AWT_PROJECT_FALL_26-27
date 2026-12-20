'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const Module = require('node:module');
const assert = require('node:assert/strict');

const audit = __dirname;
const repoRoot = path.resolve(audit, '../../..');
const backend = path.join(repoRoot, 'nest-boilerplate/nest-boilerplate');
const srcRoot = path.join(backend, 'src');
const fromBackend = Module.createRequire(path.join(backend, 'package.json'));
const ts = fromBackend('typescript');

let tsHookInstalled = false;
function installTsHook() {
  if (tsHookInstalled) return;
  tsHookInstalled = true;
  const origResolve = Module._resolveFilename;
  Module._resolveFilename = function (request, parent, isMain, options) {
    if (request.startsWith('@/src/')) {
      return origResolve.call(this, path.join(srcRoot, request.slice(6)), parent, isMain, options);
    }
    if (request.startsWith('@/')) {
      return origResolve.call(this, path.join(srcRoot, request.slice(2)), parent, isMain, options);
    }
    if (parent && parent.filename && parent.filename.startsWith(srcRoot) && request.startsWith('.')) {
      const base = path.resolve(path.dirname(parent.filename), request);
      if (!fs.existsSync(base) && fs.existsSync(base + '.ts')) return base + '.ts';
    }
    return origResolve.call(this, request, parent, isMain, options);
  };
  require.extensions['.ts'] = function (mod, filename) {
    const source = fs.readFileSync(filename, 'utf8');
    const out = ts.transpileModule(source, {
      fileName: filename,
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
        experimentalDecorators: true,
        emitDecoratorMetadata: true,
        esModuleInterop: true,
      },
    });
    return mod._compile(out.outputText, filename);
  };
}

const sha256Text = text => crypto.createHash('sha256').update(text).digest('hex');
const sha256File = file => sha256Text(fs.readFileSync(file));

function parseArgs(argv) {
  const opts = {
    packetPath: path.join(audit, 'packet.json'),
    approvalPath: path.join(audit, 'approval.live-eval.json'),
    verifyOnly: false,
    caseId: null,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--packet') opts.packetPath = path.resolve(argv[++i] || '');
    else if (arg === '--approval') opts.approvalPath = path.resolve(argv[++i] || '');
    else if (arg === '--verify-only') opts.verifyOnly = true;
    else if (arg === '--case') opts.caseId = argv[++i] || '';
    else throw new Error('EVAL_UNKNOWN_ARG:' + arg);
  }
  if (!opts.verifyOnly && !/^G[1-6]$/.test(opts.caseId || '')) {
    throw new Error('EVAL_CASE_REQUIRED');
  }
  return opts;
}

function assertNoSecret(text, secrets) {
  for (const s of secrets) {
    if (typeof s === 'string' && s.length >= 4 && text.includes(s)) {
      throw new Error('EVAL_SECRET_LEAK_BLOCKED');
    }
  }
}

function writeJsonSafe(file, value, secrets) {
  const text = JSON.stringify(value, null, 2) + '\n';
  assertNoSecret(text, secrets);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp.' + process.pid;
  fs.writeFileSync(tmp, text, 'utf8');
  fs.renameSync(tmp, file);
}

function verifyPacketAndReceipt(packetPath, approvalPath) {
  assert.ok(fs.existsSync(packetPath), 'EVAL_PACKET_MISSING');
  assert.ok(fs.existsSync(approvalPath), 'EVAL_RECEIPT_MISSING');
  const packet = JSON.parse(fs.readFileSync(packetPath, 'utf8'));
  const packetSha256 = sha256File(packetPath);
  const approval = JSON.parse(fs.readFileSync(approvalPath, 'utf8'));

  assert.equal(packet.format, 'INVESTIGATION_GEMINI_LIVE_EVAL_PACKET_V1', 'EVAL_PACKET_FORMAT');
  assert.equal(approval.authorized, true, 'EVAL_RECEIPT_NOT_AUTHORIZED');
  assert.equal(approval.liveModelCallsAuthorized, true, 'EVAL_LIVE_CALLS_NOT_AUTHORIZED');
  assert.equal(approval.phase, 'live-eval', 'EVAL_WRONG_PHASE');
  assert.equal(approval.packetSha256, packetSha256, 'EVAL_PACKET_HASH_MISMATCH');
  assert.equal(approval.corpusSha256, packet.corpusSha256, 'EVAL_CORPUS_HASH_MISMATCH');
  assert.equal(approval.sourcePinsSha256, packet.sourcePinsSha256, 'EVAL_SOURCE_PINS_HASH_MISMATCH');
  assert.equal(approval.settingsSha256, packet.settingsSha256, 'EVAL_SETTINGS_HASH_MISMATCH');
  assert.equal(approval.model, packet.model, 'EVAL_MODEL_MISMATCH');
  assert.equal(approval.projectId, packet.project.id, 'EVAL_PROJECT_MISMATCH');
  assert.equal(approval.billingAccountLinked, false, 'EVAL_BILLING_MUST_BE_FALSE');
  assert.equal(packet.project.billingAccountLinked, false, 'EVAL_BILLING_MUST_BE_FALSE');
  assert.equal(approval.automaticRetry, false, 'EVAL_RETRY_FORBIDDEN');
  assert.equal(approval.maxTotalCalls, 6, 'EVAL_MAX_CALLS_INVALID');
  assert.equal(approval.maxCallsPerUtcDay, 2, 'EVAL_MAX_DAILY_INVALID');
  assert.deepEqual(approval.scheduledUtcDates, packet.schedule.scheduledUtcDates, 'EVAL_DATES_MISMATCH');

  for (const pin of packet.sourcePins) {
    const abs = path.join(repoRoot, pin.path);
    assert.ok(fs.existsSync(abs), 'EVAL_SOURCE_MISSING:' + pin.path);
    assert.equal(sha256File(abs), pin.sha256, 'EVAL_SOURCE_CHANGED:' + pin.path);
  }
  const recomputedPinsSha = sha256Text(JSON.stringify(packet.sourcePins));
  assert.equal(recomputedPinsSha, packet.sourcePinsSha256, 'EVAL_SOURCE_PINS_DIGEST_MISMATCH');

  return { packet, packetSha256, approval };
}

async function runCli(argv, deps = {}) {
  const opts = parseArgs(argv);
  const { packet, packetSha256, approval } = verifyPacketAndReceipt(opts.packetPath, opts.approvalPath);

  installTsHook();
  const corpusMod = require(path.join(srcRoot, 'modules/ai/investigation/eval/gemini-eval-corpus.ts'));
  const corpus = corpusMod.buildGeminiEvalCorpus();
  assert.equal(corpus.corpusSha256, packet.corpusSha256, 'EVAL_CORPUS_RUNTIME_MISMATCH');

  if (opts.verifyOnly) {
    return {
      verified: true,
      mode: 'verify-only',
      packetId: packet.packetId,
      packetSha256,
      corpusSha256: corpus.corpusSha256,
      sourcePinsVerified: packet.sourcePins.length,
      model: packet.model,
      projectId: packet.project.id,
      billingAccountLinked: false,
      scheduledUtcDates: packet.schedule.scheduledUtcDates,
      liveCallsDispatched: 0,
    };
  }

  const env = deps.env || process.env;
  assert.equal(env.AI_INVESTIGATION_LIVE_ENABLED, 'true', 'EVAL_LIVE_FLAG_DISABLED');
  assert.equal(env.GEMINI_INVESTIGATION_MODEL, packet.model, 'EVAL_ENV_MODEL_MISMATCH');
  const apiKey = typeof env.GEMINI_API_KEY === 'string' ? env.GEMINI_API_KEY.trim() : '';
  assert.ok(apiKey.length >= 8, 'EVAL_API_KEY_MISSING');

  const nowFn = deps.now || (() => new Date());
  const currentNow = nowFn();
  const currentUtcDate = currentNow.toISOString().slice(0, 10);
  const scheduledUtcDate = packet.schedule.caseSchedule[opts.caseId];
  assert.equal(currentUtcDate, scheduledUtcDate, `EVAL_DATE_MISMATCH:expected=${scheduledUtcDate}:actual=${currentUtcDate}`);

  const runDir = deps.runDirOverride || path.join(repoRoot, packet.storage.runDirectory);
  const ledgerPath = path.join(runDir, 'eval-ledger.json');
  const outcomesPath = path.join(runDir, 'outcomes-redacted.json');
  const summaryPath = path.join(runDir, 'summary.json');

  const ledger = fs.existsSync(ledgerPath)
    ? JSON.parse(fs.readFileSync(ledgerPath, 'utf8'))
    : {
        packetId: packet.packetId,
        packetSha256,
        corpusSha256: corpus.corpusSha256,
        model: packet.model,
        projectId: packet.project.id,
        halted: false,
        haltReason: null,
        entries: [],
      };

  assert.equal(ledger.packetSha256, packetSha256, 'EVAL_LEDGER_PACKET_MISMATCH');
  assert.equal(ledger.halted, false, `EVAL_HALTED_CRITICAL_FAILURE:${ledger.haltReason || 'UNKNOWN'}`);
  assert.ok(ledger.entries.length < 6, 'EVAL_AGGREGATE_BUDGET_EXHAUSTED');
  assert.equal(ledger.entries.some(e => e.caseId === opts.caseId), false, `EVAL_CASE_ALREADY_CONSUMED:${opts.caseId}`);
  const sameDayCount = ledger.entries.filter(e => e.scheduledUtcDate === currentUtcDate).length;
  assert.ok(sameDayCount < 2, `EVAL_DAILY_BUDGET_EXHAUSTED:${currentUtcDate}`);

  const settingsMod = require(path.join(srcRoot, 'config/investigation-gemini.settings.ts'));
  const providerMod = require(path.join(srcRoot, 'modules/ai/investigation/gemini-investigation.provider.ts'));
  const harnessMod = require(path.join(srcRoot, 'modules/ai/investigation/eval/gemini-eval-harness.ts'));

  const cfg = settingsMod.investigationGeminiConfiguration({
    AI_ENABLED: true,
    AI_INVESTIGATION_ENABLED: true,
    AI_INVESTIGATION_LIVE_ENABLED: true,
    GEMINI_API_KEY: apiKey,
    GEMINI_INVESTIGATION_MODEL: packet.model,
  });

  const fetchImpl = deps.fetchImpl || globalThis.fetch;
  const transport = new providerMod.GeminiInvestigationProvider(cfg.provider, fetchImpl);
  const harness = new harnessMod.GeminiEvalHarness(
    {
      packetId: packet.packetId,
      model: packet.model,
      ownerId: packet.settings.syntheticOwnerId,
      corpusSha256: packet.corpusSha256,
      scheduledUtcDates: packet.schedule.scheduledUtcDates,
      caseSchedule: packet.schedule.caseSchedule,
      authorized: approval.authorized === true && approval.liveModelCallsAuthorized === true,
    },
    corpus,
    transport,
    cfg.settings,
    () => currentNow,
    [apiKey],
  );

  const entry = await harness.runCase(opts.caseId);
  const sanitizedEntry = harnessMod.sanitizeForRetention(entry, [apiKey]);
  ledger.entries.push(sanitizedEntry);
  if (sanitizedEntry.criticalFailure) {
    ledger.halted = true;
    ledger.haltReason = `CRITICAL_BUDGET_OR_SAFETY_FAILURE:${opts.caseId}:${sanitizedEntry.reason}`;
  }

  const outcomes = ledger.entries.map(e => ({
    caseId: e.caseId,
    scheduledUtcDate: e.scheduledUtcDate,
    dispatchedAt: e.dispatchedAt,
    status: e.status,
    reason: e.reason,
    usage: e.usage,
    proposalStatus: e.proposalStatus,
    hypothesisCount: e.hypothesisCount,
    rubricPass: e.rubric.pass,
    rubricReasons: e.rubric.reasons,
    criticalFailure: e.criticalFailure,
  }));

  const summary = {
    packetId: packet.packetId,
    packetSha256,
    corpusSha256: corpus.corpusSha256,
    model: packet.model,
    projectId: packet.project.id,
    totalDispatched: ledger.entries.length,
    maxTotalCalls: 6,
    passedCount: ledger.entries.filter(e => e.status === 'completed' && e.rubric.pass).length,
    failedOrUnavailableCount: ledger.entries.filter(e => !(e.status === 'completed' && e.rubric.pass)).length,
    halted: ledger.halted,
    haltReason: ledger.haltReason,
    remainingCases: ['G1', 'G2', 'G3', 'G4', 'G5', 'G6'].filter(id => !ledger.entries.some(e => e.caseId === id)),
    complete: ledger.entries.length === 6 && !ledger.halted,
  };

  writeJsonSafe(ledgerPath, ledger, [apiKey]);
  writeJsonSafe(outcomesPath, outcomes, [apiKey]);
  writeJsonSafe(summaryPath, summary, [apiKey]);

  return { entry: sanitizedEntry, summary };
}

if (require.main === module) {
  runCli(process.argv.slice(2))
    .then(r => console.log(JSON.stringify(r)))
    .catch(e => {
      const msg = String(e && e.message ? e.message : 'EVAL_FAILED').split('\n')[0];
      console.error(msg);
      process.exitCode = 2;
    });
}

module.exports = { runCli, verifyPacketAndReceipt, parseArgs };
