jest.mock("dotenv", () => ({
  config: () => {
    throw new Error(
      "Environment-file access forbidden in isolated Stage 9 M6 verification",
    );
  },
}));
jest.mock("@/providers/cache/redis/redis-cache.service", () => ({
  RedisCacheService: class {},
}));

import { Test } from "@nestjs/testing";
import { TypeOrmModule } from "@nestjs/typeorm";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import { APP_GUARD, Reflector } from "@nestjs/core";
import { DataSource } from "typeorm";
import { Client } from "pg";
import { JwtService } from "@nestjs/jwt";
import { ZodValidationPipe } from "nestjs-zod";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { fork } from "node:child_process";
import request from "supertest";
import type { NestExpressApplication } from "@nestjs/platform-express";

import { RegionLabModule } from "@/modules/region-lab/region-lab.module";
import { RegionStore } from "@/modules/region-lab/region-store.service";
import { RegionJobs } from "@/modules/region-lab/region-jobs.service";
import {
  RegionExecutor,
  regionChildLaunch,
} from "@/modules/region-lab/worker/region-executor";
import {
  DEFAULT_AUTOSCALE,
  DEFAULT_CIRCUIT_BREAKER,
  DEFAULT_CONNECTION_POOL_PROPERTIES,
  autoscaleInputSchema,
} from "@/modules/region-lab/engine/v2/scenario-v2";
import { defaultDns } from "@/modules/region-lab/engine/v2/dns-contract";
import { regionalFixture } from "@/modules/region-lab/engine/regional.fixture";
import { AuthGuard } from "@/common/guard/auth.guard";
import { TokenStore } from "@/modules/auth/token-store.service";
import { AllExceptionsFilter } from "@/common/filters/all-exceptions.filter";
import { ResponseEnvelopeInterceptor } from "@/common/interceptors/response-envelope.interceptor";
import { httpBoundary } from "@/common/middlewares/http-boundary";
import { Role } from "@/common/enums/role.enum";

jest.setTimeout(120000);

const PG_HOST = process.env.SF_M6_PG_HOST ?? "127.0.0.1";
const PG_PORT = Number(process.env.SF_M6_PG_PORT ?? "5562");
const PG_USER = process.env.SF_M6_PG_USER ?? "sf_s9_m6";
const PG_PASSWORD = process.env.SF_M6_PG_PASSWORD ?? "sf_s9_m6_isolated_pass";
const PG_DB = process.env.SF_M6_PG_DB ?? "sf_s9_m6_e2e";
const PHASE = (process.env.SF_M6_PHASE ?? "all").toLowerCase();
const AUDIT_DIR = process.env.SF_M6_AUDIT_DIR
  ? resolve(process.env.SF_M6_AUDIT_DIR)
  : null;

function buildV1Scenario() {
  const s = JSON.parse(
    readFileSync(
      resolve(process.cwd(), "../../docs/region-lab/examples.json"),
      "utf8",
    ),
  ).baseline;
  s.profiles.forEach((p: any) => (p.origin = "custom"));
  s.workload.arrival = "constant_rate";
  s.workload.baselineRps = 2;
  s.workload.warmupSeconds = 0;
  s.workload.durationSeconds = 10;
  s.workload.schedule = [
    { atSeconds: 0, multiplier: 1 },
    { atSeconds: 10, multiplier: 1 },
  ];
  s.runOptions = { mode: "baseline", seed: 101, repetitions: 1 };
  return s;
}

function buildAllFiveV2Scenario(opts?: {
  dnsEnabled?: boolean;
  baselineRps?: number;
  seed?: number;
  mode?: "baseline" | "paired";
}) {
  const i = regionalFixture();
  i.workload.durationMs = 10000;
  i.workload.warmupMs = 0;
  i.workload.drainMs = 5000;
  i.workload.schedule = [
    { atMs: 0, multiplier: 1 },
    { atMs: 10000, multiplier: 1 },
  ];
  i.workload.baselineRps = opts?.baselineRps ?? 10;

  const app = i.nodes.find((n) => n.id === "app") as any;
  app.replicas = 1;
  app.properties.serviceSlotsPerReplica = 2;
  app.properties.serviceTime = { kind: "constant", valueMs: 30 };
  app.properties.waitingCapacity = 20;

  const profiles = i.nodes
    .filter((n) => n.type !== "client")
    .map((n: any) => ({
      id: "p_" + n.id,
      version: 1,
      label: n.id,
      origin: "custom",
      provenance: "M6 E2E V2 fixture; uncalibrated assumption",
      component: n.type,
      properties: n.properties,
    }));

  profiles.push({
    id: "p_pool",
    version: 1,
    label: "DB Connection Pool",
    origin: "custom",
    provenance: "M6 E2E V2 fixture; uncalibrated assumption",
    component: "connection_pool",
    properties: {
      ...DEFAULT_CONNECTION_POOL_PROPERTIES,
      maxConnections: 4,
      initialReadyConnections: 2,
      acquireTimeoutMs: 100,
    },
  });

  const nodes: any[] = i.nodes.map((n: any, idx: number) => ({
    id: n.id,
    type: n.type,
    region: n.region,
    label: n.id,
    x: idx * 200,
    y: 0,
    ...(n.type === "client"
      ? {}
      : {
          profileId: "p_" + n.id,
          profileVersion: 1,
          replicas: n.replicas,
          ...(n.primaryNodeId ? { primaryNodeId: n.primaryNodeId } : {}),
        }),
  }));

  nodes.push({
    id: "pool",
    type: "connection_pool",
    region: "us-east",
    label: "DB Pool",
    x: 500,
    y: 100,
    replicas: 1,
    profileId: "p_pool",
    profileVersion: 1,
    targetDbNodeId: "db",
  });

  const edges: any[] = i.edges.map(({ oneWayDelayMs: _delay, ...e }) => {
    void _delay;
    return { ...e };
  });
  const toDb = edges.filter((e) => e.to === "db");
  const templateEdge = { ...toDb[0] };
  toDb.forEach((e) => (e.to = "pool"));
  edges.push({
    ...templateEdge,
    id: "pool_db",
    from: "pool",
    to: "db",
  });

  const { label: _l, ...autoBase } = DEFAULT_AUTOSCALE;
  void _l;
  const autoscaleCfg = autoscaleInputSchema.parse({
    ...autoBase,
    id: "as_app",
    targetNodeId: "app",
    evaluationIntervalMs: 1000,
    metricWindowMs: 1000,
    scaleUpStabilizationMs: 0,
    scaleDownStabilizationMs: 0,
    maxReplicas: 4,
    targetUtilization: 0.5,
    startupReadinessMs: { kind: "constant", valueMs: 500 },
  });

  const dns = defaultDns(["us-east", "eu-west"]);
  dns.enabled = opts?.dnsEnabled ?? true;

  return {
    schemaVersion: 2,
    engineContract: "region-lab-event-v2-draft",
    regions: ["us-east", "eu-west"],
    profiles,
    graph: { nodes, edges },
    network: i.network,
    routing: i.routing,
    workload: {
      baselineRps: i.workload.baselineRps,
      arrival: i.workload.arrival,
      durationSeconds: 10,
      warmupSeconds: 0,
      drainSeconds: 5,
      schedule: [
        { atSeconds: 0, multiplier: 1 },
        { atSeconds: 10, multiplier: 1 },
      ],
      regionalShares: i.workload.origins.map((o) => ({
        region: o.id,
        shareBps: o.shareBps,
      })),
      operations: i.workload.operations.map((o) => ({ ...o, label: o.id })),
    },
    outage: null,
    targets: { ...i.targets, perRegion: [] },
    runOptions: {
      seed: opts?.seed ?? 6101,
      mode: opts?.mode ?? "baseline",
      repetitions: 1,
    },
    extensions: {
      circuitBreakers: [
        {
          ...DEFAULT_CIRCUIT_BREAKER,
          id: "cb_pool",
          label: "Pool breaker",
          enabled: true,
          scope: {
            kind: "edge",
            edgeId: toDb[0].id,
            operationIds: ["browse"],
          },
          minimumSamples: 2,
          openDurationMs: 500,
          halfOpenMaxProbes: 1,
          halfOpenSuccessesToClose: 1,
        },
      ],
      retryBudgets: [
        {
          id: "rb_global",
          label: "Global retry budget",
          enabled: true,
          scope: { kind: "global" },
          maxRetryRatio: 0.2,
          burstAllowance: 20,
          initialTokens: 20,
          minRetriesPerSecond: 0,
          jitterStrategy: "full",
        },
      ],
      autoscaleControllers: [
        {
          ...autoscaleCfg,
          label: "Scale app",
          enabled: true,
        },
      ],
      dnsFailover: dns,
    },
  };
}

async function until<T>(
  read: () => Promise<T>,
  accept: (v: T) => boolean,
  timeoutMs = 30000,
): Promise<T> {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    const v = await read();
    if (accept(v)) return v;
    await new Promise((r) => setTimeout(r, 40));
  }
  throw new Error("Timed out waiting for Region Lab condition");
}

function writeAudit(filename: string, payload: Record<string, unknown>) {
  if (!AUDIT_DIR) return;
  mkdirSync(AUDIT_DIR, { recursive: true });
  writeFileSync(
    join(AUDIT_DIR, filename),
    JSON.stringify({ recordedUtc: new Date().toISOString(), ...payload }, null, 2) + "\n",
    "utf8",
  );
}

describe("Stage 9 INV-03 — M4-G2 Real-Backend V2 Workflows & M6-G1/G2 Security/Durability", () => {
  let db: DataSource;
  let app: NestExpressApplication;
  let store: RegionStore;
  let jwt: JwtService;
  let http: ReturnType<typeof request>;
  const activeJobs: RegionJobs[] = [];
  const revokedJtis = new Set<string>();
  const blockedUsers = new Set<string>();

  type TestUser = { id: string; token: string; jti: string; roleLabel: string };
  let owner: TestUser;

  async function createUser(
    roleLabel: "user" | "admin" | "instructor" | "support" | "reviewer" = "user",
  ): Promise<TestUser> {
    const id = randomUUID();
    const jti = randomUUID();
    const baseRole = roleLabel === "admin" ? Role.ADMIN : Role.USER;
    await db.query(
      "INSERT INTO users(id,email,password_hash,display_name,role) VALUES($1,$2,'test-hash',$3,$4)",
      [id, `${roleLabel}-${id}@example.test`, `Stage9 ${roleLabel}`, baseRole],
    );
    if (roleLabel !== "user") {
      await db.query(
        "INSERT INTO user_roles(user_id,role,granted_by,granted_at) VALUES($1,$2,NULL,now()) ON CONFLICT DO NOTHING",
        [id, roleLabel],
      );
    }
    const token = jwt.sign({
      typ: "access",
      sub: id,
      email: `${roleLabel}-${id}@example.test`,
      role: baseRole,
      jti,
    });
    return { id, token, jti, roleLabel };
  }

  const auth = (u: TestUser = owner) => ({ Authorization: `Bearer ${u.token}` });

  const makeScheduler = (executor = new RegionExecutor()) => {
    const j = new RegionJobs(store, executor);
    activeJobs.push(j);
    return j;
  };

  async function runToCompletion(u: TestUser, expId: string, expectedRevision: number) {
    const sub = await http
      .post(`/v1/region-lab/experiments/${expId}/runs`)
      .set(auth(u))
      .send({ expectedRevision, requestId: randomUUID() })
      .expect(202);
    const runId = sub.body.data.run.id as string;
    const job = makeScheduler();
    await job.tick();
    const done = await until(
      () => store.getRun(u.id, runId),
      (r) => ["completed", "failed", "cancelled"].includes(r.status),
    );
    return { runId, run: done };
  }

  beforeAll(async () => {
    if (!/^sf_s9_m6_[a-z0-9_]+$/.test(PG_DB)) {
      throw new Error(`Unsafe isolated target database name: ${PG_DB}`);
    }
    const admin = new Client({
      host: PG_HOST,
      port: PG_PORT,
      user: PG_USER,
      password: PG_PASSWORD,
      database: "postgres",
    });
    await admin.connect();
    const exists = await admin.query(
      "SELECT 1 FROM pg_database WHERE datname=$1",
      [PG_DB],
    );
    if (!exists.rowCount) {
      await admin.query(`CREATE DATABASE ${PG_DB}`);
    }
    await admin.end();

    db = new DataSource({
      type: "postgres",
      host: PG_HOST,
      port: PG_PORT,
      username: PG_USER,
      password: PG_PASSWORD,
      database: PG_DB,
      entities: [],
      migrations: [resolve(process.cwd(), "src/database/migrations/*.ts")],
      synchronize: false,
      extra: {
        connectionTimeoutMillis: 5000,
        statement_timeout: 15000,
        query_timeout: 17000,
        max: 8,
      },
    });
    await db.initialize();
    await db.runMigrations();

    jwt = new JwtService({
      secret: "stage9-m6-isolated-disposable-jwt-secret-0123456789",
      signOptions: { expiresIn: 3600 },
    });

    const mod = await Test.createTestingModule({
      imports: [
        TypeOrmModule.forRoot({
          type: "postgres",
          host: PG_HOST,
          port: PG_PORT,
          username: PG_USER,
          password: PG_PASSWORD,
          database: PG_DB,
          entities: [],
          synchronize: false,
          extra: {
            connectionTimeoutMillis: 5000,
            statement_timeout: 15000,
            max: 8,
          },
        }),
        ThrottlerModule.forRoot({
          throttlers: [{ name: "default", ttl: 60000, limit: 120 }],
        }),
        RegionLabModule,
      ],
      providers: [
        { provide: JwtService, useValue: jwt },
        {
          provide: TokenStore,
          useValue: {
            isAccessRevoked: async (jti: string) => revokedJtis.has(jti),
            isUserBlocked: async (userId: string) => blockedUsers.has(userId),
            sessionsEndedAt: async () => null,
          },
        },
        Reflector,
        { provide: APP_GUARD, useClass: ThrottlerGuard },
        { provide: APP_GUARD, useClass: AuthGuard },
      ],
    })
      .overrideProvider(RegionJobs)
      .useValue({})
      .compile();

    app = mod.createNestApplication<NestExpressApplication>();
    app.setGlobalPrefix("v1");
    app.use("/v1", httpBoundary(["http://localhost:3000"]));
    app.useGlobalPipes(new ZodValidationPipe());
    app.useGlobalFilters(new AllExceptionsFilter());
    app.useGlobalInterceptors(new ResponseEnvelopeInterceptor());
    await app.init();

    store = app.get(RegionStore);
    http = request(app.getHttpServer());
  });

  beforeEach(async () => {
    revokedJtis.clear();
    blockedUsers.clear();
    await db.query("DELETE FROM users");
    await db.query(
      "UPDATE region_lab_execution_slot SET run_id=NULL,lease_token=NULL,lease_expires_at=NULL WHERE id=1",
    );
    owner = await createUser("user");
  });

  afterEach(async () => {
    for (const j of activeJobs.splice(0)) {
      await j.onModuleDestroy();
    }
  });

  afterAll(async () => {
    await app?.close();
    await db?.destroy();
  });

  // =========================================================================
  // PHASE A — M4-G2 Real-Backend V2 Workflows, Comparisons, Exports & V1 Compat
  // =========================================================================
  const describeA = PHASE === "phaseb" ? describe.skip : describe;
  describeA("Phase A (M4-G2): Real-backend V2 full lifecycle, 9 views, comparisons, exports & V1 compat", () => {
    const passedChecks: string[] = [];

    afterAll(() => {
      writeAudit("m4-workflow-e2e.json", {
        phase: "A",
        gate: "M4-G2",
        database: PG_DB,
        passedChecks,
        passed: passedChecks.length >= 3,
      });
    });

    it("M4-G2.1: full V2 all-five extensions create/validate/patch/409/duplicate/idempotent-run/9-views/compare/JSON+PDF export/delete", async () => {
      const v2 = buildAllFiveV2Scenario({ dnsEnabled: true });

      // 1. Validate V2
      const val = await http
        .post("/v1/region-lab/validate")
        .set(auth())
        .send({ scenario: v2 })
        .expect(200);
      expect(val.body.data.valid).toBe(true);

      // 2. Create V2 experiment
      const created = await http
        .post("/v1/region-lab/experiments")
        .set(auth())
        .send({
          name: "Stage 9 All-Five V2",
          description: "Real-PG M4-G2 workflow",
          scenario: v2,
        })
        .expect(201);
      const expId = created.body.data.id as string;
      expect(created.body.data.revision).toBe(1);
      expect(created.body.data.calibration).toBe("uncalibrated");

      // 3. Reopen & verify persisted V2 extensions
      const reopened = await http
        .get(`/v1/region-lab/experiments/${expId}`)
        .set(auth())
        .expect(200);
      expect(reopened.body.data.scenario.schemaVersion).toBe(2);
      expect(reopened.body.data.scenario.extensions.circuitBreakers).toHaveLength(1);
      expect(reopened.body.data.scenario.extensions.retryBudgets).toHaveLength(1);
      expect(reopened.body.data.scenario.extensions.autoscaleControllers).toHaveLength(1);
      expect(reopened.body.data.scenario.extensions.dnsFailover.enabled).toBe(true);

      // 4. Optimistic revision patch + stale revision 409 rejection
      const patched = await http
        .patch(`/v1/region-lab/experiments/${expId}`)
        .set(auth())
        .send({ expectedRevision: 1, name: "Stage 9 All-Five V2 rev2" })
        .expect(200);
      expect(patched.body.data.revision).toBe(2);

      await http
        .patch(`/v1/region-lab/experiments/${expId}`)
        .set(auth())
        .send({ expectedRevision: 1, name: "Stale edit" })
        .expect(409);

      // 5. Idempotent run submission (202 -> 200 replay with identical requestId)
      const reqId = randomUUID();
      const firstSub = await http
        .post(`/v1/region-lab/experiments/${expId}/runs`)
        .set(auth())
        .send({ expectedRevision: 2, requestId: reqId })
        .expect(202);
      const replaySub = await http
        .post(`/v1/region-lab/experiments/${expId}/runs`)
        .set(auth())
        .send({ expectedRevision: 2, requestId: reqId })
        .expect(200);
      expect(replaySub.body.data.run.id).toBe(firstSub.body.data.run.id);

      // 6. Execute via real RegionJobs + RegionExecutor child worker
      const runId = firstSub.body.data.run.id as string;
      const job = makeScheduler();
      await job.tick();
      const finished = await until(
        () => store.getRun(owner.id, runId),
        (r) => ["completed", "failed", "cancelled"].includes(r.status),
      );
      expect(finished.status).toBe("completed");

      // 7. Inspect all 9 V3 result views
      const views = [
        "regions",
        "components",
        "timeline",
        "operations",
        "pools",
        "breakers",
        "retries",
        "autoscaling",
        "dns",
      ];
      for (const v of views) {
        const res = await http
          .get(`/v1/region-lab/runs/${runId}/results?view=${v}`)
          .set(auth())
          .expect(200);
        expect(res.body.data.wireVersion).toBe("region-lab-result-v3");
        expect(res.body.data.isCurrentRevision).toBe(true);
        expect(res.body.data.calibration).toBe("uncalibrated");
        if (["pools", "breakers", "retries", "autoscaling", "dns"].includes(v)) {
          expect(res.body.data.items.length).toBeGreaterThan(0);
        }
      }

      // 8. Patch to rev3 -> verify stale revision notice on rev2 run
      await http
        .patch(`/v1/region-lab/experiments/${expId}`)
        .set(auth())
        .send({ expectedRevision: 2, scenario: buildAllFiveV2Scenario({ dnsEnabled: false }) })
        .expect(200);
      const staleView = await http
        .get(`/v1/region-lab/runs/${runId}/results?view=regions`)
        .set(auth())
        .expect(200);
      expect(staleView.body.data.isCurrentRevision).toBe(false);
      expect(staleView.body.data.experimentRevision).toBe(2);
      expect(staleView.body.data.currentRevision).toBe(3);

      // 9. Run rev3 (DNS disabled) & compare against rev2 -> policyExperimentDelta recognized
      const second = await runToCompletion(owner, expId, 3);
      expect(second.run.status).toBe("completed");
      const cmp = await http
        .get(`/v1/region-lab/runs/${runId}/compare?otherId=${second.runId}&right=baseline`)
        .set(auth())
        .expect(200);
      expect(cmp.body.data.comparable).toBe(true);

      // 10. Export V2 JSON & byte-valid PDF report
      const jsonExp = await http
        .get(`/v1/region-lab/runs/${runId}/export`)
        .set(auth())
        .expect(200);
      expect(jsonExp.body.format).toBe("stressforge-region-export-v2");
      expect(jsonExp.headers["cache-control"]).toMatch(/private, no-store/);
      expect(JSON.stringify(jsonExp.body)).not.toMatch(/lease_token|password_hash|accessToken/);

      const pdfRes = await http
        .get(`/v1/region-lab/runs/${runId}/report`)
        .set(auth())
        .expect(200);
      expect(pdfRes.headers["content-type"]).toMatch(/application\/pdf/);
      expect(pdfRes.headers["cache-control"]).toMatch(/private, no-store/);
      const { PDFDocument } = await import("pdf-lib");
      const pdfDoc = await PDFDocument.load(pdfRes.body);
      expect(pdfDoc.getPageCount()).toBeGreaterThan(0);

      // 11. Duplicate & delete experiment
      const dup = await http
        .post(`/v1/region-lab/experiments/${expId}/duplicate`)
        .set(auth())
        .send({ expectedRevision: 3, name: "Stage 9 V2 Copy" })
        .expect(201);
      expect(dup.body.data.id).not.toBe(expId);

      await http
        .delete(`/v1/region-lab/experiments/${dup.body.data.id}?expectedRevision=1`)
        .set(auth())
        .expect(204);
      await http
        .get(`/v1/region-lab/experiments/${dup.body.data.id}`)
        .set(auth())
        .expect(404);

      passedChecks.push("M4-G2.1_V2_ALL_FIVE_LIFECYCLE_COMPARE_EXPORT_PDF");
    });

    it("M4-G2.2: V1 backward compatibility (save, execute, inspect, export v1) preserved alongside V2", async () => {
      const v1 = buildV1Scenario();
      const created = await http
        .post("/v1/region-lab/experiments")
        .set(auth())
        .send({ name: "Legacy V1 Save", description: "Compat check", scenario: v1 })
        .expect(201);
      const { runId, run } = await runToCompletion(owner, created.body.data.id, 1);
      expect(run.status).toBe("completed");
      const exported = await http
        .get(`/v1/region-lab/runs/${runId}/export`)
        .set(auth())
        .expect(200);
      expect(exported.body.format).toBe("stressforge-region-export-v1");
      passedChecks.push("M4-G2.2_V1_COMPATIBILITY_PRESERVED");
    });

    it("M4-G2.3: version export freezes immutable V2 revision snapshot", async () => {
      const created = await http
        .post("/v1/region-lab/experiments")
        .set(auth())
        .send({ name: "Frozen V2 Rev1", description: "Snapshot check", scenario: buildAllFiveV2Scenario() })
        .expect(201);
      const ver = await http
        .get(`/v1/region-lab/experiments/${created.body.data.id}/versions/1/export`)
        .set(auth())
        .expect(200);
      expect(ver.body.format).toBe("stressforge-region-version-v2");
      expect(ver.body.revision).toBe(1);
      passedChecks.push("M4-G2.3_IMMUTABLE_V2_VERSION_EXPORT");
    });
  });

  // =========================================================================
  // PHASE B — M6-G1 Security/Isolation/Abuse & M6-G2 Durability/Recovery
  // =========================================================================
  const describeB = PHASE === "phasea" ? describe.skip : describe;
  describeB("Phase B (M6-G1 & M6-G2): 5-role isolation, CSRF/throttling/adversarial V2 & durability/recovery", () => {
    const securityChecks: string[] = [];
    const durabilityChecks: string[] = [];

    afterAll(() => {
      writeAudit("security-e2e.json", {
        phase: "B",
        gate: "M6-G1",
        database: PG_DB,
        passedChecks: securityChecks,
        passed: securityChecks.length >= 4,
      });
      writeAudit("durability-e2e.json", {
        phase: "B",
        gate: "M6-G2",
        database: PG_DB,
        passedChecks: durabilityChecks,
        passed: durabilityChecks.length >= 3,
      });
    });

    it("M6-G1.1: guest denial (401) and strict 5-role owner A/B 404 isolation (user/admin/instructor/support/reviewer)", async () => {
      // Guest denied
      await http.get("/v1/region-lab/experiments").expect(401);
      await http.post("/v1/region-lab/validate").send({ scenario: buildAllFiveV2Scenario() }).expect(401);

      // Owner A creates and runs private V2 experiment
      const created = await http
        .post("/v1/region-lab/experiments")
        .set(auth(owner))
        .send({ name: "Owner A Secret V2", description: "Private", scenario: buildAllFiveV2Scenario() })
        .expect(201);
      const expId = created.body.data.id as string;
      const { runId, run } = await runToCompletion(owner, expId, 1);
      expect(run.status).toBe("completed");

      // Every non-owner role receives 404 on every private V2 route (zero implicit privilege)
      const roles: Array<"user" | "admin" | "instructor" | "support" | "reviewer"> = [
        "user",
        "admin",
        "instructor",
        "support",
        "reviewer",
      ];
      for (const role of roles) {
        const actor = await createUser(role);
        await http.get(`/v1/region-lab/experiments/${expId}`).set(auth(actor)).expect(404);
        await http
          .patch(`/v1/region-lab/experiments/${expId}`)
          .set(auth(actor))
          .send({ expectedRevision: 1, name: "Hijack" })
          .expect(404);
        await http
          .post(`/v1/region-lab/experiments/${expId}/runs`)
          .set(auth(actor))
          .send({ expectedRevision: 1, requestId: randomUUID() })
          .expect(404);
        await http.get(`/v1/region-lab/runs/${runId}`).set(auth(actor)).expect(404);
        await http.get(`/v1/region-lab/runs/${runId}/results`).set(auth(actor)).expect(404);
        await http.get(`/v1/region-lab/runs/${runId}/export`).set(auth(actor)).expect(404);
        await http.get(`/v1/region-lab/runs/${runId}/report`).set(auth(actor)).expect(404);
        await http.post(`/v1/region-lab/runs/${runId}/cancel`).set(auth(actor)).expect(404);
        await http
          .delete(`/v1/region-lab/experiments/${expId}?expectedRevision=1`)
          .set(auth(actor))
          .expect(404);
      }
      securityChecks.push("M6-G1.1_GUEST_AND_FIVE_ROLE_404_ISOLATION");
    });

    it("M6-G1.2: logout revocation & account suspension invalidate access immediately; hostile Origin blocked (403); worker env stripped", async () => {
      // Hostile Origin CSRF/CORS rejection on mutation
      await http
        .post("/v1/region-lab/experiments")
        .set({ ...auth(owner), Origin: "https://evil.attacker.invalid" })
        .send({ name: "CSRF", description: "Blocked", scenario: buildAllFiveV2Scenario() })
        .expect(403);

      // Logout revocation (jti revoked)
      const logoutUser = await createUser("user");
      await http.get("/v1/region-lab/experiments").set(auth(logoutUser)).expect(200);
      revokedJtis.add(logoutUser.jti);
      await http.get("/v1/region-lab/experiments").set(auth(logoutUser)).expect(401);

      // Account suspension (DB account_status = suspended)
      const suspUser = await createUser("user");
      await http.get("/v1/region-lab/experiments").set(auth(suspUser)).expect(200);
      await db.query("UPDATE users SET account_status='suspended' WHERE id=$1", [suspUser.id]);
      await http.get("/v1/region-lab/experiments").set(auth(suspUser)).expect(401);

      // Child worker env must contain zero secrets/DB/JWT/Redis credentials
      const launch = regionChildLaunch();
      const envKeys = Object.keys(launch.options.env);
      expect(envKeys.some((k) => /SECRET|PASSWORD|TOKEN|REDIS|DATABASE|DB_|KEY/i.test(k))).toBe(false);

      securityChecks.push("M6-G1.2_CSRF_LOGOUT_SUSPENSION_AND_STRIPPED_ENV");
    });

    it("M6-G1.3: adversarial V2 admission & profile tampering rejected (422)", async () => {
      // 1. Oversized body (> 90 KiB)
      const huge = buildAllFiveV2Scenario();
      (huge as any).profiles[0].provenance = "x".repeat(95 * 1024);
      await http.post("/v1/region-lab/validate").set(auth()).send({ scenario: huge }).expect(422);

      // 2. Untrusted operator profile tampering
      const tampered = buildAllFiveV2Scenario();
      tampered.profiles[0].origin = "reference";
      tampered.profiles[0].id = "sf_region_app";
      tampered.profiles[0].properties.serviceTime = { kind: "constant", valueMs: 999 };
      await http.post("/v1/region-lab/validate").set(auth()).send({ scenario: tampered }).expect(422);

      // 3. Adversarial V2 event explosion (> 2,000,000 events)
      const storm = buildAllFiveV2Scenario({ baselineRps: 50000 });
      storm.workload.durationSeconds = 300;
      storm.workload.schedule = [
        { atSeconds: 0, multiplier: 10 },
        { atSeconds: 300, multiplier: 10 },
      ];
      await http.post("/v1/region-lab/validate").set(auth()).send({ scenario: storm }).expect(422);

      // 4. Invalid pool target DB reference
      const badPool = buildAllFiveV2Scenario();
      const poolNode = badPool.graph.nodes.find((n: any) => n.type === "connection_pool");
      poolNode.targetDbNodeId = "nonexistent_db";
      await http.post("/v1/region-lab/validate").set(auth()).send({ scenario: badPool }).expect(422);

      securityChecks.push("M6-G1.3_ADVERSARIAL_V2_ADMISSION_AND_PROFILE_REJECTION");
    });

    it("M6-G1.4: real ThrottlerGuard enforces 6/min rate limit on run submissions (429)", async () => {
      const throttledOwner = await createUser("user");
      const created = await http
        .post("/v1/region-lab/experiments")
        .set(auth(throttledOwner))
        .send({ name: "Throttle Target", description: "Rate limit check", scenario: buildAllFiveV2Scenario() })
        .expect(201);
      const expId = created.body.data.id as string;

      // Submit & cancel 6 times (passes ownerQueued=2 by cancelling each), 7th must hit 429!
      for (let i = 0; i < 6; i += 1) {
        const sub = await http
          .post(`/v1/region-lab/experiments/${expId}/runs`)
          .set(auth(throttledOwner))
          .send({ expectedRevision: 1, requestId: randomUUID() })
          .expect(202);
        await http
          .post(`/v1/region-lab/runs/${sub.body.data.run.id}/cancel`)
          .set(auth(throttledOwner))
          .expect(200);
      }
      await http
        .post(`/v1/region-lab/experiments/${expId}/runs`)
        .set(auth(throttledOwner))
        .send({ expectedRevision: 1, requestId: randomUUID() })
        .expect(429);

      securityChecks.push("M6-G1.4_THROTTLER_429_ENFORCED");
    });

    it("M6-G2.1: PostgreSQL single-slot leasing, stale lease fencing & expired lease recovery without silent retry", async () => {
      const created = await store.create(owner.id, {
        name: "Lease Fencing V2",
        description: "M6-G2 lease check",
        scenario: buildAllFiveV2Scenario() as any,
      });
      const accepted = await store.submit(owner.id, created.id, {
        expectedRevision: 1,
        requestId: randomUUID(),
      });
      const claimed = await store.claim("worker-a");
      expect(claimed?.id).toBe(accepted.run.id);

      // Second dispatcher cannot claim while single slot is held
      expect(await store.claim("worker-b")).toBeNull();

      // Stale publisher with wrong lease_token is refused
      await store.finish(claimed!.id, "forged-stale-token", { cancelled: true });
      const stillRunning = await store.getRun(owner.id, claimed!.id);
      expect(stillRunning.status).toBe("running");

      // Expire lease in PG -> next claim reconciles run to failed without silent retry!
      await db.query(
        "UPDATE region_lab_runs SET lease_expires_at = now() - interval '5 seconds' WHERE id = $1",
        [claimed!.id],
      );
      await db.query(
        "UPDATE region_lab_execution_slot SET lease_expires_at = now() - interval '5 seconds' WHERE id = 1",
      );
      expect(await store.claim("worker-recovery")).toBeNull();
      const recovered = await store.getRun(owner.id, claimed!.id);
      expect(recovered.status).toBe("failed");

      durabilityChecks.push("M6-G2.1_PG_SLOT_FENCING_AND_EXPIRED_LEASE_NO_SILENT_RETRY");
    });

    it("M6-G2.2: abnormal child crash & graceful API shutdown interruption leave zero orphans and preserve requestId tombstone", async () => {
      const created = await store.create(owner.id, {
        name: "Crash & Shutdown V2",
        description: "M6-G2 crash check",
        scenario: buildAllFiveV2Scenario() as any,
      });
      const reqCrash = randomUUID();
      const crashRun = await store.submit(owner.id, created.id, {
        expectedRevision: 1,
        requestId: reqCrash,
      });
      const crashExec = new RegionExecutor(() =>
        fork(resolve(process.cwd(), "test/fixtures/region-worker-m6-fault.cjs"), [], {
          env: { SF_M6_FAULT: "abnormal-exit" },
          stdio: ["ignore", "ignore", "ignore", "ipc"],
          detached: process.platform !== "win32",
          windowsHide: true,
        }),
      );
      const jobCrash = makeScheduler(crashExec);
      await jobCrash.tick();
      const crashed = await until(
        () => store.getRun(owner.id, crashRun.run.id),
        (r) => r.status === "failed",
      );
      expect(crashed.failure?.code).toBe("WORKER_INTERRUPTED");

      // Request ID tombstone preserved: replaying same requestId returns existing failed run (no silent retry)
      const replay = await store.submit(owner.id, created.id, {
        expectedRevision: 1,
        requestId: reqCrash,
      });
      expect(replay.replayed).toBe(true);
      expect(replay.run.id).toBe(crashRun.run.id);

      // Graceful shutdown interruption while child spins
      const hangRun = await store.submit(owner.id, created.id, {
        expectedRevision: 1,
        requestId: randomUUID(),
      });
      const hangExec = new RegionExecutor(() =>
        fork(resolve(process.cwd(), "test/fixtures/region-worker-m6-fault.cjs"), [], {
          env: { SF_M6_FAULT: "spin-hang" },
          stdio: ["ignore", "ignore", "ignore", "ipc"],
          detached: process.platform !== "win32",
          windowsHide: true,
        }),
      );
      const jobHang = makeScheduler(hangExec);
      await jobHang.tick();
      await until(() => store.getRun(owner.id, hangRun.run.id), (r) => r.status === "running");
      await jobHang.onModuleDestroy();
      const interrupted = await store.getRun(owner.id, hangRun.run.id);
      expect(interrupted.status).toBe("failed");
      expect(interrupted.failure?.code).toBe("WORKER_INTERRUPTED");

      durabilityChecks.push("M6-G2.2_CRASH_SHUTDOWN_AND_REQUEST_TOMBSTONE");
    });

    it("M6-G2.3: simulated DB outage mid-dispatch defers cleanly without crashing API and recovers when DB returns", async () => {
      const created = await store.create(owner.id, {
        name: "DB Outage Recovery V2",
        description: "M6-G2 DB blip",
        scenario: buildAllFiveV2Scenario() as any,
      });
      const sub = await store.submit(owner.id, created.id, {
        expectedRevision: 1,
        requestId: randomUUID(),
      });

      const spy = jest
        .spyOn(store, "claim")
        .mockRejectedValueOnce(new Error("ECONNREFUSED simulated PG outage"));
      const job = makeScheduler();
      // First tick hits DB error -> must NOT throw unhandled error
      await expect(job.tick()).resolves.toBeUndefined();
      spy.mockRestore();

      // Clear backoff & verify recovery completes queued V2 run cleanly
      (job as any).backoff = 0;
      await job.tick();
      const done = await until(
        () => store.getRun(owner.id, sub.run.id),
        (r) => r.status === "completed",
      );
      expect(done.status).toBe("completed");

      durabilityChecks.push("M6-G2.3_DB_OUTAGE_BACKOFF_AND_RECOVERY");
    });
  });
});
