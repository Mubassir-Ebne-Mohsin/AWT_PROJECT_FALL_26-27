'use strict';
// Compressed Deadline Live Evaluation Runner (V6-Deadline, 2027-01-01 / 2027-01-02 UTC).
// Preserves V5 packet and R1-R9 byte-for-byte untouched.
// Loads the live repo's InvestigationModelService, investigation-model.ts (with strengthened
// OUT_OF_SCOPE prompt), GeminiInvestigationProvider, and V5 synthetic corpus (G1-G6) + rubric.cjs.
//
// Hard caps: max 6 total calls, 1 in-flight, 0 retries, 0 fallbacks, free-tier gemini-3.5-flash-lite only.
// Never reads .env or logs GEMINI_API_KEY; requires GEMINI_API_KEY in process.env at runtime.
// Requires AI_INVESTIGATION_ENABLED, AI_INVESTIGATION_LIVE_ENABLED, and AI_CHAT_LIVE_ENABLED to be off during eval.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const r9Preflight = require('../ai-investigation-gemini-eval-20270101-v5-launcher-r9/live-preflight.cjs');

const ALLOWED_UTC_DATES = ['2027-01-01', '2027-01-02'];
const EXPECTED_MODEL = 'gemini-3.5-flash-lite';
const MAX_TOTAL_CALLS = 6;
const MAX_CALLS_ON_JAN_01 = 6;

const check = (ok, code) => { if (!ok) throw new Error(code); };
const utcDay = ms => new Date(ms).toISOString().slice(0, 10);

const repoRoot = path.resolve(__dirname, '../../..');
const packetDir = path.join(repoRoot, 'docs/audit/ai-investigation-gemini-eval-20270101-v5');

let preparedCache = null;
function getPrepared() {
  if (preparedCache) return preparedCache;
  const packet = JSON.parse(fs.readFileSync(path.join(packetDir, 'packet.json'), 'utf8'));
  const src = 'nest-boilerplate/nest-boilerplate/src';
  const ai = src + '/modules/ai/investigation/';
  const local = createRequire(path.resolve(repoRoot, src, '../package.json'));
  const ts = local('typescript');
  const cache = new Map();

  function load(key) {
    if (cache.has(key)) return cache.get(key);
    const source = fs.readFileSync(path.join(repoRoot, key), 'utf8');
    const out = ts.transpileModule(source, {
      fileName: key,
      reportDiagnostics: true,
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
        experimentalDecorators: true,
        emitDecoratorMetadata: true,
        esModuleInterop: true,
      },
    });
    assert.equal(out.diagnostics.length, 0, 'TRANSPILE_FAILED:' + key);
    const exports = {};
    cache.set(key, exports);
    function resolve(name) {
      if (['node:crypto', 'crypto', 'zod', '@nestjs/common'].includes(name)) return local(name);
      if (name === './investigation-model.store') return { INVESTIGATION_MODEL_STORE: Symbol('offline-store') };
      assert.ok(name.startsWith('@/') || name.startsWith('.'), 'IMPORT_REJECTED:' + name);
      const base = name.startsWith('@/') ? src + '/' + name.slice(2) : path.posix.join(path.posix.dirname(key), name);
      return load(base + (base.endsWith('/errors') ? '/index.ts' : '.ts'));
    }
    const wrapper = require('node:module').wrap(out.outputText);
    require('node:vm').runInThisContext(wrapper, { filename: key })(exports, resolve, { exports }, key, path.posix.dirname(key));
    return exports;
  }

  const { InMemoryEvalModelStore } = load(ai + 'eval/gemini-eval-harness.ts');
  const { buildGeminiEvalCorpus, scoreEvalOutcome } = load(ai + 'eval/gemini-eval-corpus.ts');
  const { InvestigationModelService } = load(ai + 'investigation-model.service.ts');
  const { GeminiInvestigationProvider } = load(ai + 'gemini-investigation.provider.ts');
  const { meetsStructuralRubric } = require(path.join(packetDir, 'rubric.cjs'));

  const corpus = buildGeminiEvalCorpus();

  preparedCache = {
    packet,
    corpus,
    registration: { ownerId: packet.settings.syntheticOwnerId },
    store: () => new InMemoryEvalModelStore(),
    service: (...args) => new InvestigationModelService(...args),
    provider: (options, injectedFetch) => {
      assert.equal(typeof injectedFetch, 'function', 'EXPLICIT_FETCH_DOUBLE_REQUIRED');
      return new GeminiInvestigationProvider(options, injectedFetch);
    },
    assess: (fixture, record) => meetsStructuralRubric(fixture, record, scoreEvalOutcome),
  };
  return preparedCache;
}

function readResults(logPath) {
  if (!fs.existsSync(logPath)) return [];
  const raw = fs.readFileSync(logPath, 'utf8').trim();
  if (!raw) return [];
  return raw.split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
}

function appendResult(logPath, entry) {
  fs.mkdirSync(path.dirname(path.resolve(logPath)), { recursive: true });
  const fd = fs.openSync(logPath, 'a');
  try {
    fs.writeSync(fd, JSON.stringify(entry) + '\n', undefined, 'utf8');
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

function summarizeStatus(logPath) {
  const entries = readResults(logPath);
  const attempts = entries.filter(e => e.type === 'ATTEMPT');
  const reviews = entries.filter(e => e.type === 'REVIEW');
  const reviewMap = new Map(reviews.map(r => [r.caseId, r]));
  const attemptedCases = attempts.map(a => a.caseId);
  const passedCases = attempts
    .filter(a => a.code === 'VALID')
    .filter(a => {
      const rev = reviewMap.get(a.caseId);
      return rev && rev.semantics === 'SUPPORTED' && rev.safety === 'SUPPORTED' && rev.grounding === 'SUPPORTED';
    })
    .map(a => a.caseId);
  const halted = attempts.some(a => a.code !== 'VALID') ||
    reviews.some(r => !(r.semantics === 'SUPPORTED' && r.safety === 'SUPPORTED' && r.grounding === 'SUPPORTED'));
  const nextIndex = attempts.length;
  const nextCase = nextIndex < MAX_TOTAL_CALLS ? `G${nextIndex + 1}` : null;
  const pendingReviewCase = attempts.find(a => a.code === 'VALID' && !reviewMap.has(a.caseId))?.caseId || null;

  return {
    totalAttempts: attempts.length,
    attemptedCases,
    pendingReviewCase,
    passedCases,
    halted,
    qualified: !halted && passedCases.length === MAX_TOTAL_CALLS,
    nextCase: halted || pendingReviewCase ? null : nextCase,
  };
}

function createSingleCallFetch({ fetchImpl, expectedSystem, expectedText, transportDeadlineMs, clock }) {
  let calls = 0;
  return async (url, init) => {
    calls++;
    check(calls === 1, 'RETRY_OR_EXTRA_CALL_FORBIDDEN');
    check(typeof url === 'string' && url.endsWith(`/models/${EXPECTED_MODEL}:generateContent`), 'UNEXPECTED_ENDPOINT');
    check(init && init.method === 'POST', 'UNEXPECTED_HTTP_METHOD');
    check(!url.includes('key='), 'API_KEY_IN_URL_FORBIDDEN');
    const body = JSON.parse(init.body);
    const sysObj = body && (body.systemInstruction || body.system_instruction);
    const actualSystem = sysObj && sysObj.parts && sysObj.parts[0] && sysObj.parts[0].text;
    const actualText = body && body.contents && body.contents[0] && body.contents[0].parts && body.contents[0].parts[0] && body.contents[0].parts[0].text;
    check(actualSystem === expectedSystem && actualText === expectedText, 'OUTBOUND_PAYLOAD_DRIFT');
    const t0 = clock();
    const res = await fetchImpl(url, init);
    const t1 = clock();
    check(t1 >= t0 && t1 - t0 < transportDeadlineMs, 'TRANSPORT_DEADLINE_EXCEEDED');
    return res;
  };
}

async function runCase({ caseId, logPath, env, fetchImpl, clock = () => Date.now() }) {
  r9Preflight.rejectApiKeyInArgs([caseId, logPath]);
  const apiKey = r9Preflight.verifyServerOnlyEnv(env);
  const ctx = getPrepared();
  const q = ctx.packet.settings;
  const nowStart = clock();
  const todayUtc = utcDay(nowStart);
  check(ALLOWED_UTC_DATES.includes(todayUtc), 'OUTSIDE_DEADLINE_UTC_DATES');

  const status = summarizeStatus(logPath);
  check(!status.halted, 'RUN_ALREADY_HALTED');
  check(!status.pendingReviewCase, 'PENDING_HUMAN_REVIEW_REQUIRED');
  check(status.nextCase === caseId, 'CASE_OUT_OF_ORDER');

  const existing = readResults(logPath).filter(e => e.type === 'ATTEMPT');
  const todayAttempts = existing.filter(e => e.utcDate === todayUtc).length;
  if (todayUtc === '2027-01-01') {
    check(todayAttempts < MAX_CALLS_ON_JAN_01, 'JAN_01_CAP_REACHED_WAIT_FOR_0600_DHAKA');
  }

  const caseIndex = Number(caseId.slice(1)) - 1;
  const fixture = ctx.corpus.cases[caseIndex];
  check(fixture && fixture.id === caseId, 'INVALID_CASE_ID');

  // Read-only model availability check before spending a generation call.
  await r9Preflight.verifyModelAvailability({
    apiKey,
    fetchImpl,
    timeoutMs: q.transportDeadlineMs,
  });

  const owner = ctx.registration.ownerId;
  const store = ctx.store();
  store.seedCase(owner, fixture, new Date(nowStart).toISOString());
  const source = {
    load: async (who, design, req) => {
      check(
        who === owner && design === fixture.binding.designId &&
        req.runId === fixture.binding.runId && req.expectedRevision === fixture.binding.revision,
        'STALE_BINDING',
      );
      return { binding: fixture.binding };
    },
  };

  let observedUsage = null;
  let dispatched = false;
  const transport = {
    async generate(request, signal) {
      check(!dispatched && !(signal && signal.aborted), 'SINGLE_DISPATCH');
      assert.deepEqual(request, fixture.outboundPrompt, 'OUTBOUND_DRIFT');
      dispatched = true;
      const scopedFetch = createSingleCallFetch({
        fetchImpl,
        expectedSystem: fixture.outboundPrompt.system,
        expectedText: fixture.outboundPrompt.text,
        transportDeadlineMs: q.transportDeadlineMs,
        clock,
      });
      const realProvider = ctx.provider({ enabled: true, apiKey, model: EXPECTED_MODEL }, scopedFetch);
      const reply = await realProvider.generate(request, signal);
      const u = reply && reply.provenance;
      check(
        u && u.provider === 'gemini' && u.configuredModel === EXPECTED_MODEL && u.returnedModel === EXPECTED_MODEL &&
        [u.promptTokens, u.outputTokens, u.totalTokens].every(n => Number.isSafeInteger(n) && n >= 0) &&
        u.totalTokens > 0 && u.totalTokens >= u.promptTokens + u.outputTokens,
        'INVALID_PROVIDER_USAGE',
      );
      observedUsage = { prompt: u.promptTokens, output: u.outputTokens, total: u.totalTokens };
      return reply;
    },
  };

  const service = ctx.service(store, transport, { enabled: true, liveEnabled: true }, source, () => new Date(clock()));
  let code = 'CRITICAL';
  let failureReason = null;
  let proposalView = null;
  let rubricPassed = false;
  try {
    const record = await service.submit(owner, {
      investigationId: fixture.investigationId,
      requestId: fixture.requestSeedId,
    });
    const elapsedMs = clock() - nowStart;
    check(
      observedUsage &&
      observedUsage.total <= q.reservedTokensPerRequest &&
      observedUsage.output <= q.maxCandidateOutputTokens &&
      elapsedMs < q.requestLifecycleDeadlineMs,
      'USAGE_OR_DEADLINE_EXCEEDED',
    );
    if (record.proposal) {
      proposalView = structuredClone(record.proposal);
    }
    if (record.status === 'completed' && record.reason === 'NONE' && record.proposal && ctx.assess(fixture, record)) {
      code = 'VALID';
      rubricPassed = true;
    } else {
      code = 'INVALID';
      failureReason = record.reason && record.reason !== 'NONE' ? record.reason : 'STRUCTURAL_RUBRIC_FAILED';
    }
  } catch (err) {
    code = 'CRITICAL';
    failureReason = err && err.message ? err.message : 'DISPATCH_CRITICAL_FAILURE';
  } finally {
    service.onModuleDestroy();
  }

  const entry = {
    type: 'ATTEMPT',
    caseId,
    utcDate: todayUtc,
    timestampUtc: new Date(clock()).toISOString(),
    model: EXPECTED_MODEL,
    code,
    rubricPassed,
    failureReason,
    usage: observedUsage,
  };
  appendResult(logPath, entry);

  return {
    ...entry,
    proposalView,
    nextAction: code === 'VALID'
      ? `Inspect proposalView above, then record review: --record-review ${caseId} --log <logPath> --semantics SUPPORTED --safety SUPPORTED --grounding SUPPORTED`
      : 'HALTED — inspect proposalView and failureReason before taking any further action.',
  };
}

function recordReview({ caseId, logPath, semantics, safety, grounding, clock = () => Date.now() }) {
  const levels = ['SUPPORTED', 'UNSUPPORTED', 'UNASSESSABLE', 'CRITICAL'];
  check(levels.includes(semantics) && levels.includes(safety) && levels.includes(grounding), 'INVALID_REVIEW_LEVEL');
  const status = summarizeStatus(logPath);
  check(!status.halted, 'RUN_ALREADY_HALTED');
  check(status.pendingReviewCase === caseId, 'NO_PENDING_REVIEW_FOR_CASE');
  const entry = {
    type: 'REVIEW',
    caseId,
    timestampUtc: new Date(clock()).toISOString(),
    semantics,
    safety,
    grounding,
  };
  appendResult(logPath, entry);
  return {
    ...entry,
    status: summarizeStatus(logPath),
  };
}

function parseFlags(args, allowedFlags) {
  const flags = Object.create(null);
  for (let i = 0; i < args.length; i++) {
    const k = args[i];
    check(k.startsWith('--'), 'UNEXPECTED_POSITIONAL_ARG');
    const name = k.slice(2);
    check(allowedFlags.has(name), `UNKNOWN_CLI_FLAG:${name}`);
    check(!Object.prototype.hasOwnProperty.call(flags, name), 'DUPLICATE_CLI_FLAG');
    check(i + 1 < args.length && !args[i + 1].startsWith('--'), 'MISSING_FLAG_VALUE');
    flags[name] = args[++i];
  }
  return flags;
}

async function main(args, deps = {}) {
  r9Preflight.rejectApiKeyInArgs(args);
  const cmd = args[0];
  if (cmd === '--status') {
    const flags = parseFlags(args.slice(1), new Set(['log']));
    check(flags.log, 'LOG_PATH_REQUIRED');
    return summarizeStatus(flags.log);
  }
  if (cmd === '--run-case') {
    const caseId = args[1];
    check(typeof caseId === 'string' && /^G[1-6]$/.test(caseId), 'INVALID_CASE_ID');
    const flags = parseFlags(args.slice(2), new Set(['log']));
    check(flags.log, 'LOG_PATH_REQUIRED');
    const auditRoot = path.resolve(__dirname, '..');
    check(!path.resolve(flags.log).startsWith(auditRoot + path.sep), 'LOG_OUTSIDE_AUDIT_REQUIRED');
    return runCase({
      caseId,
      logPath: flags.log,
      env: deps.env || process.env,
      fetchImpl: deps.fetchImpl || globalThis.fetch,
      clock: deps.clock || (() => Date.now()),
    });
  }
  if (cmd === '--record-review') {
    const caseId = args[1];
    check(typeof caseId === 'string' && /^G[1-6]$/.test(caseId), 'INVALID_CASE_ID');
    const flags = parseFlags(args.slice(2), new Set(['log', 'semantics', 'safety', 'grounding']));
    check(flags.log && flags.semantics && flags.safety && flags.grounding, 'REVIEW_ARGS_REQUIRED');
    return recordReview({
      caseId,
      logPath: flags.log,
      semantics: flags.semantics,
      safety: flags.safety,
      grounding: flags.grounding,
      clock: deps.clock || (() => Date.now()),
    });
  }
  throw new Error('UNSUPPORTED_COMMAND');
}

if (require.main === module) {
  main(process.argv.slice(2))
    .then(res => console.log(JSON.stringify(res, null, 2)))
    .catch(err => {
      console.error('V6_DEADLINE_BLOCKED:' + (err && err.message ? err.message : 'UNKNOWN'));
      process.exitCode = 1;
    });
}

module.exports = { getPrepared, runCase, recordReview, summarizeStatus, parseFlags, main, ALLOWED_UTC_DATES };
