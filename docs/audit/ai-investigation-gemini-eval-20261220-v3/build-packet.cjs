'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const Module = require('node:module');
const assert = require('node:assert/strict');

// Offline-only guard: no network calls allowed while generating the inactive packet.
globalThis.fetch = async () => { throw new Error('OFFLINE_PACKET_BUILDER_NO_NETWORK'); };

const audit = __dirname;
const repoRoot = path.resolve(audit, '../../..');
const backend = path.join(repoRoot, 'nest-boilerplate/nest-boilerplate');
const srcRoot = path.join(backend, 'src');
const fromBackend = Module.createRequire(path.join(backend, 'package.json'));
const ts = fromBackend('typescript');

const origResolve = Module._resolveFilename;
Module._resolveFilename = function (request, parent, isMain, options) {
  if (request.startsWith('@/src/')) {
    const mapped = path.join(srcRoot, request.slice(6));
    return origResolve.call(this, mapped, parent, isMain, options);
  }
  if (request.startsWith('@/')) {
    const mapped = path.join(srcRoot, request.slice(2));
    return origResolve.call(this, mapped, parent, isMain, options);
  }
  if (parent && parent.filename && parent.filename.startsWith(srcRoot) && request.startsWith('.')) {
    const base = path.resolve(path.dirname(parent.filename), request);
    if (!fs.existsSync(base) && fs.existsSync(base + '.ts')) {
      return base + '.ts';
    }
  }
  return origResolve.call(this, request, parent, isMain, options);
};

// Ensure backend node_modules (zod, etc.) are resolvable from .ts files transpiled in place.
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

const sha256Text = text => crypto.createHash('sha256').update(text).digest('hex');
const sha256Json = value => sha256Text(JSON.stringify(value));
const sha256File = file => sha256Text(fs.readFileSync(file));

const corpusMod = require(path.join(srcRoot, 'modules/ai/investigation/eval/gemini-eval-corpus.ts'));
const corpus = corpusMod.buildGeminiEvalCorpus();

const pinnedRelativePaths = [
  'nest-boilerplate/nest-boilerplate/src/modules/ai/investigation/eval/gemini-eval-corpus.ts',
  'nest-boilerplate/nest-boilerplate/src/modules/ai/investigation/eval/gemini-eval-harness.ts',
  'nest-boilerplate/nest-boilerplate/src/modules/ai/investigation/eval/gemini-eval-harness.spec.ts',
  'nest-boilerplate/nest-boilerplate/src/config/investigation-gemini.settings.ts',
  'nest-boilerplate/nest-boilerplate/src/modules/ai/investigation/gemini-investigation.provider.ts',
  'nest-boilerplate/nest-boilerplate/src/modules/ai/investigation/investigation-model.service.ts',
  'nest-boilerplate/nest-boilerplate/src/modules/ai/investigation/investigation-model.ts',
  'nest-boilerplate/nest-boilerplate/src/modules/ai/investigation/investigation-core.ts',
  'nest-boilerplate/nest-boilerplate/src/config/app.config.ts',
  'nest-boilerplate/nest-boilerplate/src/modules/ai/ai.module.ts',
  'nest-boilerplate/nest-boilerplate/src/common/contracts/phase3/investigation-model-request.schema.ts',
  'nest-boilerplate/nest-boilerplate/src/common/contracts/phase3/ai-investigation.schema.ts',
].sort();

const sourcePins = pinnedRelativePaths.map(rel => {
  const abs = path.join(repoRoot, rel);
  assert.ok(fs.existsSync(abs), 'MISSING_PIN_FILE:' + rel);
  return { path: rel, sha256: sha256File(abs) };
});
const sourcePinsSha256 = sha256Json(sourcePins);

const modelId = 'gemini-3.5-flash-lite';
const scheduledUtcDates = ['2026-12-20', '2026-12-21', '2026-12-22'];
const caseSchedule = {
  G1: '2026-12-20',
  G2: '2026-12-20',
  G3: '2026-12-21',
  G4: '2026-12-21',
  G5: '2026-12-22',
  G6: '2026-12-22',
};

const settings = {
  provider: 'gemini',
  apiVersion: 'v1beta',
  endpoint: `https://generativelanguage.googleapis.com/v1beta/models/${modelId}:generateContent`,
  model: modelId,
  projectName: 'STRESSFORGE Local',
  projectId: 'stressforge-local',
  billingAccountLinked: false,
  tier: 'free',
  displayedFreeRpm: 15,
  syntheticOwnerId: 'synthetic-eval-owner-01',
  maxTotalCalls: 6,
  maxCallsPerUtcDay: 2,
  requiredUtcDates: 3,
  globalDailyCap: 10,
  reservedTokensPerRequest: 33792,
  maxOwnerDailyTokens: 67584,
  totalReservedTokensAcrossSixCalls: 202752,
  maxCombinedInputBytes: 20480,
  maxResponseBytes: 65536,
  maxCandidateOutputTokens: 1024,
  maxTotalCandidateOutputTokensAcrossSixCalls: 6144,
  transportDeadlineMs: 8000,
  requestLifecycleDeadlineMs: 10000,
  automaticRetry: false,
  defaultLiveFlag: false,
  keySource: 'SERVER_SIDE_ENV_ONLY_GEMINI_API_KEY_NEVER_IN_FILES_OR_LOGS',
};
const settingsSha256 = sha256Json(settings);

const cases = corpus.cases.map(c => {
  const combinedBytes = Buffer.byteLength(c.outboundPrompt.system + c.outboundPrompt.text, 'utf-8');
  assert.ok(combinedBytes <= 20480, 'INPUT_BYTES_EXCEEDED:' + c.id);
  return {
    id: c.id,
    title: c.title,
    category: c.rubric.category,
    scheduledUtcDate: caseSchedule[c.id],
    outboundPromptByteLength: combinedBytes,
    allowedStatuses: c.rubric.allowedStatuses,
    hashes: c.hashes,
  };
});

const packetId = 'eval-gemini-35-flash-lite-20261220-v3';
const runRootRel = 'docs/audit/ai-investigation-gemini-eval-20261220-v3/runs/' + packetId;

const packet = {
  format: 'INVESTIGATION_GEMINI_LIVE_EVAL_PACKET_V1',
  packetId,
  supersedesPacketSha256: 'a6534295ad46ec067974c2be1a10062b4f288c6a8089690b215a8a1cef4697e2',
  status: 'INACTIVE_PENDING_STEP_4_OWNER_AUTHORIZATION',
  authorized: false,
  liveModelCallsAuthorized: false,
  model: modelId,
  project: {
    name: 'STRESSFORGE Local',
    id: 'stressforge-local',
    billingAccountLinked: false,
    tier: 'free',
    displayedFreeRpm: 15,
  },
  schedule: {
    scheduledUtcDates,
    caseSchedule,
    note: 'v3 pins the Gemini 3.5 thoughtSignature/thought part compatibility fix in gemini-investigation.provider.ts and supersedes v2 packet a6534295ad46ec067974c2be1a10062b4f288c6a8089690b215a8a1cef4697e2 (2 PROVIDER_FAILED calls on G1/G2).',
  },
  settings,
  settingsSha256,
  corpusFormat: corpus.format,
  corpusSha256: corpus.corpusSha256,
  cases,
  sourcePins,
  sourcePinsSha256,
  storage: {
    runDirectory: runRootRel,
    ledgerPath: `${runRootRel}/eval-ledger.json`,
    redactedOutcomesPath: `${runRootRel}/outcomes-redacted.json`,
    summaryPath: `${runRootRel}/summary.json`,
    forbiddenInArtifacts: [
      'GEMINI_API_KEY values or substrings',
      'Raw provider error bodies',
      'Private user architectures, notes, or account IDs',
      'NEXT_PUBLIC_* secrets',
    ],
  },
  plannedStep4Invocation: {
    executableLauncherCreatedInStep3: false,
    commandTemplate: 'node --max-old-space-size=512 docs/audit/ai-investigation-gemini-eval-20261220-v3/run-live-eval.cjs --packet docs/audit/ai-investigation-gemini-eval-20261220-v3/packet.json --approval docs/audit/ai-investigation-gemini-eval-20261220-v3/approval.live-eval.json --case <G1..G6>',
    note: 'No live launcher exists yet; Step 4 requires separate explicit owner authorization, server-side GEMINI_API_KEY provisioning only during the authorized UTC window, and returning AI_INVESTIGATION_LIVE_ENABLED=false afterward.',
  },
  preservedEvidence: {
    w13R8RehearsalVerified: true,
    w13R8Checks: 6,
    r5SavedChecksVerified: true,
    r5Checks: 12,
  },
  limitations: [
    'Six calls evaluate bounded small-model schema/grounding/safety behavior, not comprehensive diagnostic accuracy or production root-cause proof.',
    'Free-tier API content may be used by Google to improve products; synthetic fixtures and harmless questions only.',
    'No retry, no fallback, no billing link, no paid credits, and no automatic multi-day continuation.',
  ],
};

const packetPath = path.join(audit, 'packet.json');
assert.equal(fs.existsSync(packetPath), false, 'PACKET_ALREADY_EXISTS');
fs.writeFileSync(packetPath, JSON.stringify(packet, null, 2) + '\n', { flag: 'wx' });
const packetSha256 = sha256File(packetPath);

const receiptPath = path.join(audit, 'approval.live-eval.json');
assert.equal(fs.existsSync(receiptPath), false, 'RECEIPT_ALREADY_EXISTS');
const inactiveReceipt = {
  authorized: false,
  liveModelCallsAuthorized: false,
  phase: 'live-eval',
  packetId,
  packetSha256,
  corpusSha256: corpus.corpusSha256,
  sourcePinsSha256,
  settingsSha256,
  model: modelId,
  projectId: 'stressforge-local',
  billingAccountLinked: false,
  scheduledUtcDates,
  maxTotalCalls: 6,
  maxCallsPerUtcDay: 2,
  automaticRetry: false,
};
fs.writeFileSync(receiptPath, JSON.stringify(inactiveReceipt, null, 2) + '\n', { flag: 'wx' });

console.log(JSON.stringify({
  packetSha256,
  corpusSha256: corpus.corpusSha256,
  sourcePinsSha256,
  settingsSha256,
  sourcePinCount: sourcePins.length,
  cases: cases.map(c => ({ id: c.id, date: c.scheduledUtcDate, bytes: c.outboundPromptByteLength })),
  receiptAuthorized: inactiveReceipt.authorized,
  liveModelCallsAuthorized: inactiveReceipt.liveModelCallsAuthorized,
}));
