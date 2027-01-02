/**
 * Test-only isolated NestJS HTTP backend for Phase 5 full-stack browser rehearsal.
 * Runs the ACTUAL NestJS ChatModule, ChatController, ChatService, ChatQuota, grounding service,
 * AuthGuard, ZodValidationPipe, AllExceptionsFilter, and ResponseEnvelopeInterceptor on an
 * ephemeral loopback port (127.0.0.1:0).
 *
 * Mocked dependencies (explicitly documented):
 * - JwtService.verifyAsync & TokenStore: synthetic Bearer tokens only (no real auth DB or .env).
 * - RedisCacheService: in-memory Lua-faithful quota stand-in when Docker Redis is unavailable.
 * - CHAT_TRANSPORT: test-only simulated Gemini transport (zero live Gemini calls).
 */
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");

function registerBackendTsLoader() {
  const backendRoot = path.resolve(__dirname, "..");
  const srcRoot = path.join(backendRoot, "src");
  const origResolve = Module._resolveFilename;
  Module._resolveFilename = function (request, parent, isMain, options) {
    if (request === "@/config") {
      return path.join(__dirname, "__phase5_stub_config.cjs");
    }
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

// Provide an in-memory stub for @/config so zero .env files are ever read.
const stubConfigPath = path.join(__dirname, "__phase5_stub_config.cjs");
require.cache[stubConfigPath] = {
  id: stubConfigPath,
  filename: stubConfigPath,
  loaded: true,
  exports: { appConfig: { env: {} } },
};

registerBackendTsLoader();
require("reflect-metadata");

const { Global, Module: NestModule } = require("@nestjs/common");
const { Reflector } = require("@nestjs/core");
const { Test } = require("@nestjs/testing");
const { ZodValidationPipe } = require("nestjs-zod");

const { AuthGuard } = require("../src/common/guard/auth.guard.ts");
const { AllExceptionsFilter } = require("../src/common/filters/all-exceptions.filter.ts");
const { ResponseEnvelopeInterceptor } = require("../src/common/interceptors/response-envelope.interceptor.ts");
const { RedisCacheService } = require("../src/providers/cache/redis/redis-cache.service.ts");
const { ChatModule } = require("../src/modules/ai/chat/chat.module.ts");
const { CHAT_SETTINGS, CHAT_TRANSPORT } = require("../src/modules/ai/chat/chat.service.ts");

const stats = {
  chatPostCount: 0,
  refreshPostCount: 0,
  quotaReserveCalls: 0,
  transportCalls: 0,
};

class InMemoryQuotaRedis {
  constructor() {
    this.counts = new Map();
    this.running = new Map();
  }
  async eval(_script, options) {
    const [lock, userKey, projectKey] = options.keys;
    const [arg1, arg2, token] = options.arguments;
    if (options.keys.length === 1) {
      if (this.running.get(lock) === arg1) this.running.delete(lock);
      return 0;
    }
    stats.quotaReserveCalls += 1;
    if (this.running.has(lock)) return ["busy", 12];
    const used = this.counts.get(userKey) ?? 0;
    const total = this.counts.get(projectKey) ?? 0;
    if (used >= Number(arg1)) return ["user", 120];
    if (total >= Number(arg2)) return ["project", 120];
    this.running.set(lock, token);
    this.counts.set(userKey, used + 1);
    this.counts.set(projectKey, total + 1);
    return ["ok", 0];
  }
}

const quotaRedis = new InMemoryQuotaRedis();

// Decorate a dynamic Nest global module providing RedisCacheService.
class OfflineCacheModule {}
Global()(OfflineCacheModule);
NestModule({
  providers: [{ provide: RedisCacheService, useValue: { getClient: () => quotaRedis } }],
  exports: [RedisCacheService],
})(OfflineCacheModule);

function buildSimulatedGeminiText(body) {
  const userTurns = (body.contents || []).filter((c) => c.role === "user").map((c) => c.parts?.[0]?.text || "");
  const latest = (userTurns[userTurns.length - 1] || "").toLowerCase();
  const conceptPart = body.systemInstruction?.parts?.[1]?.text || "{}";
  let topics = [];
  try {
    topics = JSON.parse(conceptPart).conceptHelp || [];
  } catch {
    topics = [];
  }
  const primaryId = topics[0]?.id || "";
  const primaryTitle = topics[0]?.title || "StressForge concept";

  if (latest.includes("write") && (primaryId.includes("cache") || userTurns.some((t) => t.toLowerCase().includes("cache")))) {
    return "Caches speed up reads, but writes still have to update or invalidate cached entries and hit the backing store. If your workload is write-heavy, a cache can add staleness risk without reducing database load. Next step: check your read-to-write ratio before adding a cache.";
  }
  if (latest.includes("cache")) {
    return "Add a cache when repeated reads hit the same data and your database is the bottleneck. A cache serves hot reads from memory so fewer requests reach storage. Next step: verify hit-rate assumptions and plan invalidation for writes.";
  }
  if (primaryId === "p95" || latest.includes("p95")) {
    return "p95 is the 95th percentile latency: 95 out of 100 requests finish at or below that time, while the slowest 5% take longer. Watching p95 exposes tail slowdowns that averages hide. Next step: compare p95 against your SLO target under peak load.";
  }
  if (primaryId.includes("queue") || latest.includes("queue") || latest.includes("spike")) {
    return "Queues absorb short traffic spikes by buffering work so downstream workers process jobs at a steady rate instead of failing immediately. However, if arrival rate stays above worker capacity, queue depth and wait time grow continuously. Next step: bound queue depth and monitor consumer lag.";
  }
  return `Simulated grounded answer for ${primaryTitle}: StressForge models how load affects latency and capacity under your chosen topology. Next step: inspect the linked lesson and test one parameter change at a time.`;
}

const simulatedTransport = {
  async generate(_model, body, signal) {
    stats.transportCalls += 1;
    const latest = (body.contents || []).slice(-1)[0]?.parts?.[0]?.text || "";
    if (latest.includes("[slow-stop]") || latest.includes("[late-reply]")) {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(resolve, 3000);
        signal.addEventListener("abort", () => {
          clearTimeout(timer);
          reject(new Error("aborted"));
        }, { once: true });
      });
    } else if (latest.includes("[slow-timeout]")) {
      await new Promise((resolve) => setTimeout(resolve, 12000));
    }
    const text = buildSimulatedGeminiText(body);
    return {
      candidates: [{ finishReason: "STOP", content: { role: "model", parts: [{ text }] } }],
      usageMetadata: { candidatesTokenCount: 64 },
    };
  },
};

async function start() {
  const settings = {
    enabled: true,
    liveEnabled: true,
    model: "gemini-synthetic-phase5",
    userLimit: 2,
    projectLimit: 40,
  };

  const moduleRef = await Test.createTestingModule({
    imports: [OfflineCacheModule, ChatModule],
  })
    .overrideProvider(CHAT_SETTINGS)
    .useValue(settings)
    .overrideProvider(CHAT_TRANSPORT)
    .useValue(simulatedTransport)
    .compile();

  const app = moduleRef.createNestApplication({ logger: false });
  app.setGlobalPrefix("v1");
  app.enableCors({
    origin: /^http:\/\/(127\.0\.0\.1|localhost):\d+$/,
    credentials: true,
  });

  // Count raw POST /v1/ai/chat hits before guards so we can verify zero automatic 401 replay.
  const expressApp = app.getHttpAdapter().getInstance();
  expressApp.use("/v1/ai/chat", (req, _res, next) => {
    if (req.method === "POST") stats.chatPostCount += 1;
    next();
  });

  // Test-only refresh endpoint so askAssistantChat 401 no-replay behavior can be verified over HTTP.
  expressApp.post("/v1/auth/refresh", (_req, res) => {
    stats.refreshPostCount += 1;
    res.status(200).json({
      data: {
        accessToken: "synth-refreshed-token",
        user: { id: "synth-expired", email: "expired@example.test", displayName: "Synth Expired" },
      },
    });
  });

  // Test-only stats endpoint (read-only).
  expressApp.get("/v1/__test_stats", (_req, res) => {
    res.status(200).json(stats);
  });

  const jwtService = {
    async verifyAsync(token) {
      if (!token || token === "synth-expired") {
        throw new Error("jwt expired");
      }
      return {
        sub: token,
        jti: token,
        typ: "access",
        iat: Math.floor(Date.now() / 1000),
        role: "user",
        email: `${token}@example.test`,
      };
    },
  };
  const tokenStore = {
    async isAccessRevoked(id) { return id === "synth-revoked"; },
    async isUserBlocked() { return false; },
    async sessionsEndedAt() { return null; },
  };

  app.useGlobalGuards(new AuthGuard(moduleRef.get(Reflector), jwtService, tokenStore));
  app.useGlobalPipes(new ZodValidationPipe());
  app.useGlobalFilters(new AllExceptionsFilter());
  app.useGlobalInterceptors(new ResponseEnvelopeInterceptor());

  await app.listen(0, "127.0.0.1");
  const addr = app.getHttpServer().address();
  process.stdout.write(JSON.stringify({ ready: true, host: "127.0.0.1", port: addr.port }) + "\n");

  const shutdown = async () => {
    await app.close();
    process.exit(0);
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

start().catch((err) => {
  console.error("PHASE5_REAL_BACKEND_FAIL:", err);
  process.exit(1);
});
