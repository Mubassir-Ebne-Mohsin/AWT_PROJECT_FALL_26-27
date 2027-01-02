const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const Module = require("node:module");
const ts = require("typescript");
const { createClient } = require("redis");

// Guard: refuse direct execution without verified runner context.
function assertVerifiedContext(env) {
  if (env.PHASE5_REDIS_VERIFIED_CONTEXT !== "1") {
    throw new Error("Refusing direct execution: PHASE5_REDIS_VERIFIED_CONTEXT=1 is required from Run-Phase5RedisCheck.ps1");
  }
  const runId = env.PHASE5_REDIS_RUN_ID || "";
  if (!/^p5-[0-9a-f]{16}$/.test(runId)) {
    throw new Error(`Refusing execution: invalid PHASE5_REDIS_RUN_ID '${runId}'`);
  }
  const containerId = env.PHASE5_REDIS_CONTAINER_ID || "";
  if (!/^[0-9a-fA-F]{12,64}$/.test(containerId)) {
    throw new Error(`Refusing execution: invalid PHASE5_REDIS_CONTAINER_ID '${containerId}'`);
  }
  const host = env.PHASE5_REDIS_HOST || "";
  if (host !== "127.0.0.1") {
    throw new Error(`Refusing non-loopback Redis host '${host}'`);
  }
  const port = Number(env.PHASE5_REDIS_PORT);
  if (!Number.isInteger(port) || port < 1024 || port > 65535 || [3000, 5001, 6379].includes(port)) {
    throw new Error(`Refusing unsafe or default Redis port '${env.PHASE5_REDIS_PORT}'`);
  }
  const identityKey = env.PHASE5_REDIS_IDENTITY_KEY || "";
  const identityToken = env.PHASE5_REDIS_IDENTITY_TOKEN || "";
  if (!identityKey.startsWith(`stressforge:phase5:identity:${runId}`) || !identityToken) {
    throw new Error("Refusing execution: missing per-run identity marker binding");
  }
  return { runId, containerId, host, port, identityKey, identityToken };
}

// Lightweight TS loader for loading the real production ChatQuota, ChatService, and grounding modules.
function registerBackendTsLoader() {
  const backendRoot = path.resolve(__dirname, "..");
  const srcRoot = path.join(backendRoot, "src");
  const origResolve = Module._resolveFilename;
  Module._resolveFilename = function (request, parent, isMain, options) {
    if (request.startsWith("@/")) {
      const target = path.join(srcRoot, request.slice(2));
      for (const candidate of [target, `${target}.ts`, path.join(target, "index.ts")]) {
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
      }
    }
    if (request.startsWith(".") && parent && parent.filename) {
      const base = path.resolve(path.dirname(parent.filename), request);
      for (const candidate of [`${base}.ts`, path.join(base, "index.ts")]) {
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
      }
    }
    return origResolve.call(this, request, parent, isMain, options);
  };

  require.extensions[".ts"] = function (mod, filename) {
    const source = fs.readFileSync(filename, "utf8");
    const { outputText } = ts.transpileModule(source, {
      fileName: filename,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        experimentalDecorators: true,
        emitDecoratorMetadata: true,
        esModuleInterop: true,
      },
    });
    mod._compile(outputText, filename);
  };
}

const PREFIX = "stressforge:{ai-chat}:";

async function runVerification(ctx) {
  registerBackendTsLoader();
  require("reflect-metadata");
  const { ChatQuota } = require("../src/modules/ai/chat/chat-quota.ts");
  const { ChatService } = require("../src/modules/ai/chat/chat.service.ts");
  const { AppException } = require("../src/common/errors");

  const quotaSource = fs.readFileSync(
    path.resolve(__dirname, "../src/modules/ai/chat/chat-quota.ts"),
    "utf8",
  );
  const reserveMatch = quotaSource.match(/const RESERVE = `([\s\S]*?)`;/);
  const releaseMatch = quotaSource.match(/const RELEASE = `([\s\S]*?)`;/);
  assert.ok(reserveMatch && releaseMatch, "Failed to extract production RESERVE/RELEASE Lua scripts");
  const RESERVE_LUA = reserveMatch[1];
  const RELEASE_LUA = releaseMatch[1];

  const url = `redis://${ctx.host}:${ctx.port}`;
  const clientA = createClient({ url });
  const clientB = createClient({ url });
  await clientA.connect();
  await clientB.connect();

  try {
    // 0. Bind to exact disposable container via per-run identity marker.
    const actualToken = await clientA.get(ctx.identityKey);
    assert.equal(actualToken, ctx.identityToken, "Connected Redis instance failed per-run identity verification");

    // Seed synthetic non-chat sentinel keys (never flushed or cleared).
    const sentinelInvKey = `sentinel:investigation:${ctx.runId}:quota`;
    const sentinelOtherKey = `sentinel:session:${ctx.runId}:marker`;
    await clientA.set(sentinelInvKey, "inv-untouched-v1", { EX: 600 });
    await clientA.set(sentinelOtherKey, "session-untouched-v1");
    const sentinelInvTtlBefore = await clientA.ttl(sentinelInvKey);
    assert.ok(sentinelInvTtlBefore > 0 && sentinelInvTtlBefore <= 600);

    // Two independently instantiated production ChatQuota services sharing the same Redis.
    const quotaA = new ChatQuota({ getClient: () => clientA });
    const quotaB = new ChatQuota({ getClient: () => clientB });

    const acct = (suffix) => `${ctx.runId}-${suffix}`;

    // 1. Cross-instance concurrency: one active request per account across two ChatQuota instances.
    const acct1 = acct("acct1");
    const settled = await Promise.allSettled([
      quotaA.reserve(acct1, 2, 6, 5000),
      quotaB.reserve(acct1, 2, 6, 5000),
    ]);
    const wins = settled.filter((s) => s.status === "fulfilled");
    const losses = settled.filter((s) => s.status === "rejected");
    assert.equal(wins.length, 1, "Exactly one cross-instance ChatQuota reservation must succeed");
    assert.equal(losses.length, 1, "Second concurrent ChatQuota reservation must be refused");
    assert.ok(losses[0].reason instanceof AppException);
    assert.equal(losses[0].reason.code, "RATE_LIMITED");
    assert.equal(losses[0].reason.details.limit, "busy");

    // Refused busy request leaves daily counters unchanged (user=1, project=1).
    assert.equal(await clientA.hGet(PREFIX + "daily:" + acct1, "count"), "1");
    assert.equal(await clientA.hGet(PREFIX + "daily", "count"), "1");

    // 2. Stale release token cannot unlock active request; owning release unlocks cleanly.
    const releaseWinner = wins[0].value;
    const staleReleased = await clientB.eval(RELEASE_LUA, {
      keys: [PREFIX + "running:" + acct1],
      arguments: [randomUUID()],
    });
    assert.equal(staleReleased, 0, "Stale/non-owning token must not release active lease");
    assert.ok((await clientA.pTTL(PREFIX + "running:" + acct1)) > 0);
    await releaseWinner();
    assert.equal(await clientA.pTTL(PREFIX + "running:" + acct1), -2);

    // 3. Charged dispatch after cancellation/timeout/provider failure + default 2/user cap.
    const releaseCancel = await quotaA.reserve(acct1, 2, 6, 5000);
    await releaseCancel();
    assert.equal(await clientA.hGet(PREFIX + "daily:" + acct1, "count"), "2");
    assert.equal(await clientA.hGet(PREFIX + "daily", "count"), "2");

    await assert.rejects(
      () => quotaB.reserve(acct1, 2, 6, 5000),
      (err) => err instanceof AppException && err.code === "RATE_LIMITED" && err.details.limit === "user",
    );
    assert.equal(await clientA.hGet(PREFIX + "daily:" + acct1, "count"), "2");
    assert.equal(await clientA.hGet(PREFIX + "daily", "count"), "2");

    // 4. Lower configured user cap (1) works on fresh synthetic account.
    const acctLow = acct("low");
    const relLow = await quotaA.reserve(acctLow, 1, 6, 5000);
    await relLow();
    await assert.rejects(
      () => quotaB.reserve(acctLow, 1, 6, 5000),
      (err) => err instanceof AppException && err.code === "RATE_LIMITED" && err.details.limit === "user",
    );
    assert.equal(await clientA.hGet(PREFIX + "daily:" + acctLow, "count"), "1");
    assert.equal(await clientA.hGet(PREFIX + "daily", "count"), "3");

    // 5. Default 6/application project cap across multiple accounts; refused request leaves count at 6.
    for (const [suffix, times] of [["acct2", 2], ["acct3", 1]]) {
      for (let i = 0; i < times; i++) {
        const rel = await quotaB.reserve(acct(suffix), 2, 6, 5000);
        await rel();
      }
    }
    assert.equal(await clientA.hGet(PREFIX + "daily", "count"), "6");
    await assert.rejects(
      () => quotaA.reserve(acct("acct4"), 2, 6, 5000),
      (err) => err instanceof AppException && err.code === "RATE_LIMITED" && err.details.limit === "project",
    );
    assert.equal(await clientA.hGet(PREFIX + "daily", "count"), "6");

    // 6. Lease expiry & worker disappearance recovery (unmodified ChatQuota + Lua; no FLUSHDB).
    const acctCrash = acct("crash");
    const crashedRelease = await quotaA.reserve(acctCrash, 2, 10, 250);
    await assert.rejects(
      () => quotaB.reserve(acctCrash, 2, 10, 250),
      (err) => err instanceof AppException && err.code === "RATE_LIMITED" && err.details.limit === "busy",
    );
    await new Promise((r) => setTimeout(r, 350));
    const recoveredRelease = await quotaB.reserve(acctCrash, 2, 10, 5000);
    // Stale release callback from vanished worker must not unlock the newer request's lease.
    await crashedRelease();
    assert.ok((await clientA.pTTL(PREFIX + "running:" + acctCrash)) > 0);
    await recoveredRelease();
    assert.equal(await clientA.pTTL(PREFIX + "running:" + acctCrash), -2);

    // 7. Fail-closed on Redis errors and malformed responses (real ChatQuota).
    const quotaOnError = new ChatQuota({
      getClient: () => ({ eval: async () => { throw new Error("ECONNRESET"); } }),
    });
    await assert.rejects(
      () => quotaOnError.reserve(acct("err"), 2, 6, 5000),
      (err) => err instanceof AppException && err.code === "UNAVAILABLE" && err.details.reason === "CHAT_QUOTA_UNAVAILABLE",
    );
    const quotaOnMalformed = new ChatQuota({
      getClient: () => ({ eval: async () => ["unknown", 0] }),
    });
    await assert.rejects(
      () => quotaOnMalformed.reserve(acct("malformed"), 2, 6, 5000),
      (err) => err instanceof AppException && err.code === "UNAVAILABLE" && err.details.reason === "CHAT_QUOTA_UNAVAILABLE",
    );

    // 8. Local clarification consumes ZERO model reservations through real ChatService.
    const countBeforeClarify = await clientA.hGet(PREFIX + "daily", "count");
    let transportCalls = 0;
    const chatService = new ChatService(
      { enabled: true, liveEnabled: true, model: "gemini-synthetic", userLimit: 2, projectLimit: 10 },
      quotaA,
      { generate: async () => { transportCalls += 1; return {}; } },
    );
    const clarifyReply = await chatService.ask(
      acct("clarify"),
      { message: "What was my p95 in my last saved run?" },
      new AbortController().signal,
    );
    assert.equal(clarifyReply.kind, "clarification");
    assert.equal(transportCalls, 0);
    assert.equal(await clientA.hGet(PREFIX + "daily", "count"), countBeforeClarify);
    assert.equal(await clientA.exists(PREFIX + "daily:" + acct("clarify")), 0);

    // 9. UTC midnight rollover (controlled-clock Lua fixture; strictly future epoch so EXPIREAT does NOT expire prematurely).
    const redisTime = await clientA.time();
    const nowSec = redisTime instanceof Date
      ? Math.floor(redisTime.getTime() / 1000)
      : Array.isArray(redisTime)
        ? Number(redisTime[0])
        : Number(redisTime && typeof redisTime === "object" && "seconds" in redisTime ? redisTime.seconds : Math.floor(Date.now() / 1000));
    assert.ok(Number.isFinite(nowSec) && nowSec > 1700000000, `Unexpected Redis TIME value: ${JSON.stringify(redisTime)}`);
    const futureDay = Math.floor(nowSec / 86400) + 2; // 2 UTC days ahead of Redis server clock
    const beforeMidnight = futureDay * 86400 + 86399; // 23:59:59 UTC
    const afterMidnight = (futureDay + 1) * 86400 + 1; // 00:00:01 UTC next day
    const withClock = (sec) => RESERVE_LUA.replace("tonumber(redis.call('TIME')[1])", String(sec));

    const midPrefix = `stressforge:{ai-chat-midnight-${ctx.runId}}:`;
    const midOwner = acct("mid");
    const midKeys = [midPrefix + "running:" + midOwner, midPrefix + "daily:" + midOwner, midPrefix + "daily"];
    const leaseAcrossMidnight = randomUUID();

    // Before rollover: reserve succeeds, counter hash exists with TTL > 0, count=1, cap=1 enforced.
    assert.deepEqual(
      await clientA.eval(withClock(beforeMidnight), { keys: midKeys, arguments: ["1", "6", leaseAcrossMidnight, "5000"] }),
      ["ok", 0],
    );
    assert.equal(await clientA.exists(midKeys[1]), 1, "Counter hash must exist before rollover (not expired by EXPIREAT)");
    assert.ok((await clientA.ttl(midKeys[1])) > 86400, "Counter hash EXPIREAT must remain strictly in the future");
    assert.equal(await clientA.hGet(midKeys[1], "count"), "1");
    assert.equal(await clientA.hGet(midKeys[1], "day"), String(futureDay));

    // Across rollover while active lease is still held: lease MUST remain valid and return busy.
    const busyAfterMidnight = await clientB.eval(withClock(afterMidnight), {
      keys: midKeys,
      arguments: ["1", "6", randomUUID(), "5000"],
    });
    assert.equal(busyAfterMidnight[0], "busy", "Active lease must survive UTC midnight rollover");

    // Release lease after rollover: new UTC day starts fresh even with cap=1, and writes new day + count=1.
    assert.equal(await clientA.eval(RELEASE_LUA, { keys: [midKeys[0]], arguments: [leaseAcrossMidnight] }), 1);
    const afterMidnightToken = randomUUID();
    assert.deepEqual(
      await clientB.eval(withClock(afterMidnight), { keys: midKeys, arguments: ["1", "6", afterMidnightToken, "5000"] }),
      ["ok", 0],
    );
    assert.equal(await clientA.hGet(midKeys[1], "day"), String(futureDay + 1));
    assert.equal(await clientA.hGet(midKeys[1], "count"), "1");
    assert.ok((await clientA.ttl(midKeys[1])) > 86400);
    assert.equal(await clientB.eval(RELEASE_LUA, { keys: [midKeys[0]], arguments: [afterMidnightToken] }), 1);

    // 10. Non-chat sentinel keys & Investigation isolation check (values and expiry preserved).
    assert.equal(await clientA.get(sentinelInvKey), "inv-untouched-v1");
    const sentinelInvTtlAfter = await clientA.ttl(sentinelInvKey);
    assert.ok(sentinelInvTtlAfter > 0 && sentinelInvTtlAfter <= sentinelInvTtlBefore);
    assert.equal(await clientA.get(sentinelOtherKey), "session-untouched-v1");
    assert.equal(await clientA.ttl(sentinelOtherKey), -1);

    console.log(
      `PHASE5_REDIS_VERIFICATION_PASS runId=${ctx.runId} unmodified_chat_quota_assertions=8 clock_adjusted_midnight_fixture=1 sentinel_keys_preserved=2`,
    );
  } finally {
    await clientA.quit().catch(() => {});
    await clientB.quit().catch(() => {});
  }
}

if (require.main === module) {
  let ctx;
  try {
    ctx = assertVerifiedContext(process.env);
  } catch (err) {
    console.error("PHASE5_REDIS_CONTEXT_REFUSED:", err.message);
    process.exit(2);
  }
  runVerification(ctx).catch((err) => {
    console.error("PHASE5_REDIS_VERIFICATION_FAIL:", err);
    process.exit(1);
  });
}

module.exports = { assertVerifiedContext };
