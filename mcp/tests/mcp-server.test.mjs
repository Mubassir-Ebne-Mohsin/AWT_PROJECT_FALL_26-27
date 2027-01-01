import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { evaluateSimulation } from "../src/scoring.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STDIO_PATH = path.resolve(__dirname, "../src/stdio.mjs");

function createMockStressForgeApi() {
  const state = {
    authCalls: 0,
    refreshCalls: 0,
    activePreviews: 0,
    maxConcurrentPreviews: 0,
    pollCount: 0,
    rlPollCount: 0,
    expiredOnce: false,
    revision: 1,
    designId: "11111111-1111-4111-8111-111111111111",
    forkId: "22222222-2222-4222-8222-222222222222",
    runId: "33333333-3333-4333-8333-333333333333",
    rlExpId: "44444444-4444-4444-8444-444444444444",
    rlForkId: "55555555-5555-4555-8555-555555555555",
    rlRunId: "66666666-6666-4666-8666-666666666666",
  };

  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : null;
    const url = new URL(req.url, "http://localhost");

    const json = (status, data, extraHeaders = {}) => {
      res.writeHead(status, { "Content-Type": "application/json", ...extraHeaders });
      res.end(JSON.stringify(data));
    };

    if (req.method === "POST" && url.pathname === "/v1/auth/login") {
      state.authCalls += 1;
      return json(
        200,
        { data: { accessToken: "tok-1", user: { id: "u1", email: body.email } } },
        { "Set-Cookie": "sf_refresh=ref-cookie-1; HttpOnly; Path=/v1/auth" },
      );
    }

    if (req.method === "POST" && url.pathname === "/v1/auth/refresh") {
      state.refreshCalls += 1;
      assert.equal(req.headers.cookie, "sf_refresh=ref-cookie-1");
      return json(
        200,
        { data: { accessToken: "tok-2", user: { id: "u1" } } },
        { "Set-Cookie": "sf_refresh=ref-cookie-2; HttpOnly; Path=/v1/auth" },
      );
    }

    if (req.method === "GET" && url.pathname === "/v1/designs") {
      if (!state.expiredOnce && req.headers.authorization === "Bearer tok-1") {
        state.expiredOnce = true;
        return json(401, { error: { code: "UNAUTHENTICATED", message: "Token expired" } });
      }
      return json(200, {
        data: [
          {
            id: state.designId,
            name: "Checkout API",
            revision: state.revision,
            nodeCount: 3,
            edgeCount: 2,
            latestRun: null,
          },
        ],
        meta: { page: 1, pageSize: 20, total: 1 },
      });
    }

    if (req.method === "POST" && url.pathname === "/v1/simulation/preview") {
      state.activePreviews += 1;
      state.maxConcurrentPreviews = Math.max(state.maxConcurrentPreviews, state.activePreviews);
      await new Promise((r) => setTimeout(r, 40));
      state.activePreviews -= 1;

      const nodes = (body.graph?.nodes ?? []).map((n) => ({
        id: n.id,
        type: n.type,
        label: n.label ?? n.id,
        region: "us-east",
        reads: 500,
        writes: 100,
        async: 0,
        peak: 600,
        cap: { kind: "finite", value: 1000 },
        rho: n.replicas >= 50 ? 0.02 : n.replicas >= 3 ? 0.58 : 0.94,
        status: n.replicas >= 3 ? "ok" : "fail",
        background: false,
        T: n.replicas >= 3 ? 95 : 420,
        S: 20,
        Wq: 10,
        servers: n.type === "client" ? null : n.replicas ?? 1,
        errors: n.replicas >= 3 ? 0 : 0.12,
        visit: 1,
        contribution: 40,
        satRps: { kind: "finite", value: 900 },
      }));

      const maxRho = Math.max(...nodes.map((n) => n.rho), 0);
      const p95 = maxRho > 0.85 ? 420 : 110;
      const errorRate = maxRho > 0.85 ? 0.12 : 0;

      return json(200, {
        data: {
          editorSessionId: body.editorSessionId,
          sequence: body.sequence,
          fingerprint: "a".repeat(64),
          engineVersion: "reference-port-v1",
          validation: { ok: true, errors: [], warnings: [] },
          summary: {
            traffic: body.traffic,
            rps: 600,
            peakRps: 600,
            p50: 45,
            p95,
            p99: p95 + 30,
            mean: 55,
            errorRate,
            throughput: errorRate ? 528 : 600,
            sloMet: errorRate === 0 && p95 <= 200,
            verdict: errorRate === 0 ? "pass" : "fail",
            validation: { ok: true, errors: [], warnings: [] },
            nodes,
            bottleneckId: nodes[0]?.id ?? null,
            maxRho,
            queues: [],
            backgroundIssues: [],
            flows: [],
            crossRegion: [],
          },
        },
      });
    }

    if (req.method === "POST" && url.pathname === `/v1/designs/${state.designId}/duplicate`) {
      return json(201, { data: { id: state.forkId, name: "Checkout API (Copy)", revision: 1 } });
    }

    if (req.method === "PATCH" && url.pathname === `/v1/designs/${state.forkId}`) {
      if (body.expectedRevision !== state.revision) {
        return json(409, {
          error: {
            code: "CONFLICT",
            message: "Revision mismatch",
            details: { reason: "REVISION_MISMATCH", currentRevision: state.revision },
          },
        });
      }
      state.revision += 1;
      return json(200, { data: { id: state.forkId, name: body.name ?? "Checkout API (Copy)", revision: state.revision } });
    }

    if (req.method === "POST" && url.pathname === `/v1/designs/${state.forkId}/validate`) {
      return json(200, { data: { ok: true, errors: [], warnings: [] } });
    }

    if (req.method === "POST" && url.pathname === `/v1/designs/${state.forkId}/simulate`) {
      state.pollCount = 0;
      return json(202, {
        data: {
          run: { id: state.runId, designId: state.forkId, designRevision: body.expectedRevision, kind: "simulation", status: "pending" },
          statusUrl: `/v1/designs/${state.forkId}/runs/${state.runId}`,
        },
      });
    }

    if (req.method === "GET" && url.pathname === `/v1/designs/${state.forkId}/runs/${state.runId}`) {
      state.pollCount += 1;
      if (state.pollCount < 2) {
        return json(200, {
          data: { id: state.runId, designId: state.forkId, designRevision: state.revision, kind: "simulation", status: "pending" },
        });
      }
      return json(200, {
        data: {
          id: state.runId,
          designId: state.forkId,
          designRevision: state.revision,
          kind: "simulation",
          status: "completed",
          result: {
            kind: "simulation",
            summary: {
              traffic: { rps: 600 },
              rps: 600,
              peakRps: 600,
              p50: 40,
              p95: 112,
              p99: 145,
              mean: 52,
              errorRate: 0,
              throughput: 600,
              sloMet: true,
              verdict: "pass",
              validation: { ok: true, errors: [], warnings: [] },
              nodes: [{ id: "app", type: "app", label: "App", rho: 0.56, status: "ok", errors: 0, T: 65, servers: 3 }],
              bottleneckId: "app",
              maxRho: 0.56,
              queues: [],
            },
          },
        },
      });
    }

    if (req.method === "GET" && url.pathname === "/v1/region-lab/profiles") {
      return json(200, { data: { regions: [{ id: "us-east-1" }, { id: "eu-west-1" }] } });
    }

    if (req.method === "POST" && url.pathname === `/v1/region-lab/experiments/${state.rlExpId}/duplicate`) {
      return json(201, {
        data: { id: state.rlForkId, name: body.name, revision: 1 },
      });
    }

    if (req.method === "POST" && url.pathname === `/v1/region-lab/experiments/${state.rlForkId}/runs`) {
      state.rlPollCount = 0;
      return json(202, {
        data: { id: state.rlRunId, experimentId: state.rlForkId, revision: body.expectedRevision, status: "queued" },
      });
    }

    if (req.method === "GET" && url.pathname === `/v1/region-lab/runs/${state.rlRunId}`) {
      state.rlPollCount += 1;
      if (state.rlPollCount < 2) {
        return json(200, { data: { id: state.rlRunId, experimentId: state.rlForkId, revision: 1, status: "running" } });
      }
      return json(200, { data: { id: state.rlRunId, experimentId: state.rlForkId, revision: 1, status: "completed" } });
    }

    if (req.method === "GET" && url.pathname === `/v1/region-lab/runs/${state.rlRunId}/results`) {
      return json(200, {
        data: {
          verdict: "pass",
          summary: { globalP95Ms: 148, availabilityPct: 99.98 },
          regions: [{ id: "us-east-1", status: "ok" }, { id: "eu-west-1", status: "ok" }],
        },
      });
    }

    return json(404, { error: { code: "NOT_FOUND", message: `Unhandled ${req.method} ${url.pathname}` } });
  });

  return { server, state };
}

function spawnMcpClient(apiUrl, extraEnv = {}) {
  const child = spawn(process.execPath, [STDIO_PATH], {
    env: {
      ...process.env,
      STRESSFORGE_API_URL: apiUrl,
      STRESSFORGE_WEB_URL: "http://localhost:3000",
      STRESSFORGE_EMAIL: "dev@stressforge.local",
      STRESSFORGE_PASSWORD: "local-dev-password",
      STRESSFORGE_MAX_PREVIEWS: "3",
      ...extraEnv,
    },
    stdio: ["pipe", "pipe", "pipe"],
  });

  const pending = new Map();
  let buf = "";
  let nextId = 1;

  child.stdout.on("data", (chunk) => {
    buf += chunk.toString("utf8");
    const lines = buf.split("\n");
    buf = lines.pop();
    for (const line of lines) {
      if (!line.trim()) continue;
      const msg = JSON.parse(line);
      const resolver = pending.get(msg.id);
      if (resolver) {
        pending.delete(msg.id);
        resolver(msg);
      }
    }
  });

  const send = (method, params) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, resolve);
      child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`, (err) => {
        if (err) reject(err);
      });
    });

  return { child, send, close: () => child.kill() };
}

test("Pareto scorer penalizes 50x over-provisioning vs right-sized feasible architecture", () => {
  const rightSized = evaluateSimulation(
    {
      p95: 115,
      maxRho: 0.58,
      errorRate: 0,
      validation: { ok: true, errors: [], warnings: [] },
      nodes: [{ id: "app", type: "app", servers: 3, rho: 0.58 }],
    },
    { maxP95Ms: 200, maxUtilization: 0.78 },
  );
  const bruteForced = evaluateSimulation(
    {
      p95: 85,
      maxRho: 0.03,
      errorRate: 0,
      validation: { ok: true, errors: [], warnings: [] },
      nodes: [{ id: "app", type: "app", servers: 50, rho: 0.03 }],
    },
    { maxP95Ms: 200, maxUtilization: 0.78 },
  );

  assert.equal(rightSized.feasible, true);
  assert.equal(bruteForced.feasible, true);
  assert.ok(rightSized.rankScore < bruteForced.rankScore, "right-sized candidate must beat 50x brute-force scaling");
});

test("End-to-end stdio MCP: static tools, 401 cookie refresh, concurrency=1 previews, 202 polling, 409 conflict, and budget cap", async () => {
  const { server, state } = createMockStressForgeApi();
  await new Promise((r) => server.listen(0, "localhost", r));
  const { port } = server.address();
  const client = spawnMcpClient(`http://localhost:${port}/v1`);

  try {
    const init = await client.send("initialize", { protocolVersion: "2025-03-26", clientInfo: { name: "test", version: "1.0" } });
    assert.equal(init.result.capabilities.tools.listChanged, false);

    const list = await client.send("tools/list");
    assert.equal(list.result.tools.length, 16);

    const resList = await client.send("resources/list");
    assert.equal(resList.result.resources.length, 3);
    const rlProfiles = await client.send("resources/read", { uri: "stressforge://region-lab/profiles" });
    assert.equal(JSON.parse(rlProfiles.result.contents[0].text).regions.length, 2);

    const promptsList = await client.send("prompts/list");
    assert.equal(promptsList.result.prompts.length, 2);

    const designsRes = await client.send("tools/call", { name: "sf_list_designs", arguments: {} });
    assert.equal(designsRes.result.isError, false);
    const designsPayload = JSON.parse(designsRes.result.content[0].text);
    assert.equal(designsPayload.designs[0].id, state.designId);
    assert.equal(state.authCalls, 1);
    assert.equal(state.refreshCalls, 1);

    const [p1, p2, p3] = await Promise.all([
      client.send("tools/call", {
        name: "sf_preview_candidate",
        arguments: {
          designId: state.designId,
          label: "baseline",
          setAsBaseline: true,
          graph: { nodes: [{ id: "app", type: "app", replicas: 1 }], edges: [] },
          traffic: { rps: 600 },
        },
      }),
      client.send("tools/call", {
        name: "sf_preview_candidate",
        arguments: {
          designId: state.designId,
          label: "right-sized",
          graph: { nodes: [{ id: "app", type: "app", replicas: 3 }], edges: [] },
          traffic: { rps: 600 },
        },
      }),
      client.send("tools/call", {
        name: "sf_preview_candidate",
        arguments: {
          designId: state.designId,
          label: "brute-force-50x",
          graph: { nodes: [{ id: "app", type: "app", replicas: 50 }], edges: [] },
          traffic: { rps: 600 },
        },
      }),
    ]);

    assert.equal(state.maxConcurrentPreviews, 1, "Compute queue must serialize parallel previews");
    const d2 = JSON.parse(p2.result.content[0].text);
    const d3 = JSON.parse(p3.result.content[0].text);
    assert.equal(d2.feasible, true);
    assert.ok(d2.rankScore < d3.rankScore);
    assert.equal(d3.bestCandidateSoFar.label, "right-sized");

    const p4 = await client.send("tools/call", {
      name: "sf_preview_candidate",
      arguments: { graph: { nodes: [], edges: [] }, traffic: { rps: 100 } },
    });
    assert.equal(p4.result.isError, true);
    const p4Err = JSON.parse(p4.result.content[0].text);
    assert.equal(p4Err.code, "SESSION_BUDGET_EXCEEDED");

    const fork = await client.send("tools/call", { name: "sf_fork_or_create", arguments: { sourceDesignId: state.designId } });
    const forkData = JSON.parse(fork.result.content[0].text);
    assert.equal(forkData.id, state.forkId);

    const stalePatch = await client.send("tools/call", {
      name: "sf_apply_patch",
      arguments: { designId: state.forkId, expectedRevision: 99, name: "Stale" },
    });
    assert.equal(stalePatch.result.isError, true);
    assert.equal(JSON.parse(stalePatch.result.content[0].text).code, "CONFLICT");

    const goodPatch = await client.send("tools/call", {
      name: "sf_apply_patch",
      arguments: { designId: state.forkId, expectedRevision: 1, name: "Checkout API (Optimized)" },
    });
    assert.equal(goodPatch.result.isError, false);
    const patchedData = JSON.parse(goodPatch.result.content[0].text);
    assert.equal(patchedData.revision, 2);

    const runRes = await client.send("tools/call", {
      name: "sf_run_and_verify",
      arguments: { designId: state.forkId, expectedRevision: 2 },
    });
    assert.equal(runRes.result.isError, false);
    const verified = JSON.parse(runRes.result.content[0].text);
    assert.equal(verified.status, "pass");
    assert.equal(verified.webUrl, `http://localhost:3000/designs/${state.forkId}`);
    assert.ok(state.pollCount >= 2, "Must poll 202 pending run until completed");

    const rlFork = await client.send("tools/call", {
      name: "rl_fork_or_create",
      arguments: { sourceExperimentId: state.rlExpId, expectedRevision: 1, name: "EU Failover Candidate" },
    });
    assert.equal(rlFork.result.isError, false);
    const rlForkData = JSON.parse(rlFork.result.content[0].text);
    assert.equal(rlForkData.id, state.rlForkId);
    assert.equal(rlForkData.webUrl, `http://localhost:3000/region-lab/${state.rlForkId}`);

    const rlRun = await client.send("tools/call", {
      name: "rl_run_and_verify",
      arguments: { experimentId: state.rlForkId, expectedRevision: 1 },
    });
    assert.equal(rlRun.result.isError, false);
    const rlRunData = JSON.parse(rlRun.result.content[0].text);
    assert.equal(rlRunData.status, "completed");
    assert.equal(rlRunData.results.verdict, "pass");
    assert.equal(rlRunData.webUrl, `http://localhost:3000/region-lab/${state.rlForkId}`);
    assert.ok(state.rlPollCount >= 2, "Must poll Region Lab 202 run until completed");
  } finally {
    client.close();
    server.close();
  }
});
