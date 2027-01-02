import { buildSimulationDigest, DEFAULT_GOAL } from "./scoring.mjs";
import { StressForgeApiError } from "./api-client.mjs";
import { REGION_RESOURCES, REGION_PROMPTS, REGION_TOOLS, getRegionPrompt, callRegionTool } from "./region-tools.mjs";

const GOAL_SCHEMA = {
  type: "object",
  description: "Explicit SLO and complexity guardrails to prevent infinite-scale reward hacking.",
  properties: {
    maxP95Ms: { type: "number", description: "Target max p95 latency in ms (default 200)." },
    maxUtilization: { type: "number", description: "Target max component utilization rho 0..1 (default 0.78)." },
    maxErrorRate: { type: "number", description: "Target max error rate 0..1 (default 0)." },
    maxTotalInstances: { type: "integer", description: "Hard ceiling on total server replicas across all components." },
    maxAddedComponents: { type: "integer", description: "Hard ceiling on added components relative to baseline." },
  },
};

export const RESOURCES = Object.freeze([
  {
    uri: "stressforge://catalog/components",
    name: "StressForge Component Catalog",
    description: "Valid component types, default capacities, editable properties, regions, and traffic presets from GET /v1/simulation/catalog.",
    mimeType: "application/json",
  },
  {
    uri: "stressforge://catalog/templates",
    name: "StressForge Starter Templates",
    description: "Built-in starter architectures from GET /v1/templates.",
    mimeType: "application/json",
  },
  ...REGION_RESOURCES,
]);

export const PROMPTS = Object.freeze([
  {
    name: "optimize_architecture",
    description: "Run a disciplined, non-destructive closed-loop optimization of a StressForge design without brute-force over-provisioning.",
    arguments: [
      { name: "designId", description: "UUID of the starting StressForge design.", required: true },
      { name: "maxP95Ms", description: "Target max p95 latency in ms (e.g. 180).", required: false },
      { name: "maxUtilization", description: "Target max utilization rho (e.g. 0.75).", required: false },
      { name: "burstMultiplier", description: "Required burst headroom multiplier (e.g. 2).", required: false },
    ],
  },
  ...REGION_PROMPTS,
]);

export const TOOLS = Object.freeze([
  {
    name: "sf_list_designs",
    description: "List the user's StressForge designs with IDs, revisions, node/edge counts, and latest run verdicts.",
    inputSchema: {
      type: "object",
      properties: {
        page: { type: "integer", minimum: 1, default: 1 },
        pageSize: { type: "integer", minimum: 1, maximum: 50, default: 20 },
      },
      additionalProperties: false,
    },
  },
  {
    name: "sf_get_design",
    description: "Fetch a StressForge design by UUID, including its revision, graph, traffic config, and web app link.",
    inputSchema: {
      type: "object",
      required: ["designId"],
      properties: {
        designId: { type: "string", format: "uuid" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "sf_diagnose_design",
    description: "Validate a saved design and, when a completed runId is given, run deterministic verified fix suggestions and 2x/5x/10x traffic ladder checks (compute-only, zero DB writes).",
    inputSchema: {
      type: "object",
      required: ["designId", "expectedRevision"],
      properties: {
        designId: { type: "string", format: "uuid" },
        expectedRevision: { type: "integer", minimum: 1 },
        runId: { type: "string", format: "uuid", description: "Optional completed simulation runId to fetch verified fixes and traffic ladder." },
        preference: { type: "string", enum: ["default", "simplest", "lowest_latency", "fewest_errors"] },
        excludeFixes: { type: "array", items: { type: "string", enum: ["replicas", "capacity", "cache", "readReplica"] } },
        includeFixGraphs: { type: "boolean", default: false, description: "Include full patched graph JSON inside each fix suggestion." },
      },
      additionalProperties: false,
    },
  },
  {
    name: "sf_preview_candidate",
    description: "Run a fast, stateless simulation preview (POST /v1/simulation/preview) on a candidate graph + traffic config and score it against SLO + complexity constraints. Always use this for exploratory iterations before saving.",
    inputSchema: {
      type: "object",
      required: ["graph", "traffic"],
      properties: {
        designId: { type: "string", format: "uuid", description: "Optional baseline designId for delta comparison." },
        label: { type: "string", description: "Short label for this candidate mutation (e.g. 'add-redis-cache')." },
        schemaVersion: { type: "integer", default: 2 },
        graph: { type: "object", description: "StressForge graph snapshot ({ nodes, edges })." },
        traffic: { type: "object", description: "StressForge traffic configuration." },
        goal: GOAL_SCHEMA,
        setAsBaseline: { type: "boolean", default: false },
        includeRaw: { type: "boolean", default: false },
      },
      additionalProperties: false,
    },
  },
  {
    name: "sf_what_if",
    description: "Evaluate a saved design under modified traffic (multiply/set RPS, shape, readShare) using POST /v1/designs/:id/what-if without mutating the design.",
    inputSchema: {
      type: "object",
      required: ["designId", "expectedRevision", "runId", "change"],
      properties: {
        designId: { type: "string", format: "uuid" },
        expectedRevision: { type: "integer", minimum: 1 },
        runId: { type: "string", format: "uuid" },
        change: {
          type: "object",
          required: ["trafficMode", "value", "shape", "readShare"],
          properties: {
            trafficMode: { type: "string", enum: ["keep", "multiply", "set"] },
            value: { type: "number" },
            shape: { type: "string", enum: ["keep", "steady", "ramp", "spike"] },
            readShare: { type: "string", enum: ["keep", "mostly_reads", "balanced", "mostly_writes"] },
          },
          additionalProperties: false,
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "sf_fork_or_create",
    description: "Create a safe working copy of an existing design (via POST /v1/designs/:id/duplicate) or create a brand-new design (POST /v1/designs) so the user's original baseline stays intact.",
    inputSchema: {
      type: "object",
      properties: {
        sourceDesignId: { type: "string", format: "uuid", description: "Existing design UUID to duplicate before optimizing." },
        name: { type: "string", minLength: 1, maxLength: 100 },
        description: { type: "string", maxLength: 2000 },
        source: { type: "string", enum: ["blank", "template", "import", "scripted", "ai"], default: "ai" },
        templateId: { type: ["string", "null"], default: null },
        schemaVersion: { type: "integer", default: 2 },
        graph: { type: "object" },
        traffic: { type: "object" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "sf_apply_patch",
    description: "Apply a graph/traffic/metadata patch to a design using expectedRevision optimistic locking, then immediately validate the saved revision.",
    inputSchema: {
      type: "object",
      required: ["designId", "expectedRevision"],
      properties: {
        designId: { type: "string", format: "uuid" },
        expectedRevision: { type: "integer", minimum: 1 },
        name: { type: "string", minLength: 1, maxLength: 100 },
        description: { type: "string", maxLength: 2000 },
        graph: { type: "object" },
        traffic: { type: "object" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "sf_run_and_verify",
    description: "Submit a durable simulation (or limits) run on a saved design, poll internally until completion, score against SLO + complexity constraints, and return a clickable StressForge web app URL.",
    inputSchema: {
      type: "object",
      required: ["designId", "expectedRevision"],
      properties: {
        designId: { type: "string", format: "uuid" },
        expectedRevision: { type: "integer", minimum: 1 },
        kind: { type: "string", enum: ["simulation", "limits"], default: "simulation" },
        goal: GOAL_SCHEMA,
        includeRaw: { type: "boolean", default: false },
      },
      additionalProperties: false,
    },
  },
  {
    name: "sf_compare_revisions",
    description: "Compare two revisions of a StressForge design via GET /v1/designs/:id/compare to verify before/after metric and topology improvements.",
    inputSchema: {
      type: "object",
      required: ["designId", "fromRevision", "toRevision"],
      properties: {
        designId: { type: "string", format: "uuid" },
        fromRevision: { type: "integer", minimum: 1 },
        toRevision: { type: "integer", minimum: 1 },
      },
      additionalProperties: false,
    },
  },
  ...REGION_TOOLS,
]);

export async function readResource(client, uri) {
  if (uri === "stressforge://catalog/components") {
    const data = await client.request("/simulation/catalog");
    return { uri, mimeType: "application/json", text: JSON.stringify(data) };
  }
  if (uri === "stressforge://catalog/templates") {
    const data = await client.request("/templates");
    return { uri, mimeType: "application/json", text: JSON.stringify(data) };
  }
  if (uri === "stressforge://region-lab/profiles") {
    const data = await client.request("/region-lab/profiles");
    return { uri, mimeType: "application/json", text: JSON.stringify(data) };
  }
  throw new StressForgeApiError(404, "RESOURCE_NOT_FOUND", `Unknown resource URI: ${uri}`);
}

export function getPrompt(name, args = {}) {
  const regionPrompt = getRegionPrompt(name, args);
  if (regionPrompt) return regionPrompt;
  if (name !== "optimize_architecture") {
    throw new StressForgeApiError(404, "PROMPT_NOT_FOUND", `Unknown prompt: ${name}`);
  }
  const designId = args.designId ?? "<design-uuid>";
  const maxP95Ms = args.maxP95Ms ?? String(DEFAULT_GOAL.maxP95Ms);
  const maxUtilization = args.maxUtilization ?? String(DEFAULT_GOAL.maxUtilization);
  const burstMultiplier = args.burstMultiplier ?? "2";
  return {
    description: "Closed-loop StressForge architecture optimization workflow",
    messages: [
      {
        role: "user",
        content: {
          type: "text",
          text: [
            `Optimize StressForge design ${designId} to satisfy:`,
            `- p95 <= ${maxP95Ms}ms, maxUtilization <= ${maxUtilization}, errorRate == 0, and survive ${burstMultiplier}x burst traffic.`,
            `- Minimize complexity/instance count; do NOT brute-force scale every node.`,
            "",
            "Follow this exact loop:",
            "1. Call sf_get_design and sf_diagnose_design to inspect the baseline and deterministic fix suggestions.",
            "2. Call sf_fork_or_create (with sourceDesignId) so the original design stays untouched.",
            "3. Iterate statelessly using sf_preview_candidate (prefer architectural fixes like cache, readReplica, queue, or targeted right-sizing over blind scaling).",
            "4. Once a candidate achieves feasible=true with the lowest rankScore, call sf_apply_patch and sf_run_and_verify on the fork.",
            "5. Call sf_compare_revisions and present the before/after metrics plus the clickable webUrl.",
          ].join("\n"),
        },
      },
    ],
  };
}

export async function callTool(client, name, args = {}) {
  switch (name) {
    case "sf_list_designs": {
      const page = args.page ?? 1;
      const pageSize = args.pageSize ?? 20;
      const res = await client.request(`/designs?page=${page}&pageSize=${pageSize}`, { envelope: true });
      const items = res?.data ?? [];
      return {
        meta: res?.meta ?? { page, pageSize, total: items.length },
        designs: items.map((d) => ({
          id: d.id,
          name: d.name,
          revision: d.revision,
          nodeCount: d.nodeCount,
          edgeCount: d.edgeCount,
          latestRun: d.latestRun,
          webUrl: client.designWebUrl(d.id),
        })),
      };
    }

    case "sf_get_design": {
      const design = await client.request(`/designs/${args.designId}`);
      return {
        id: design.id,
        name: design.name,
        description: design.description,
        revision: design.revision,
        schemaVersion: design.schemaVersion,
        graph: design.graph,
        traffic: design.traffic,
        webUrl: client.designWebUrl(design.id),
      };
    }

    case "sf_diagnose_design": {
      const validation = await client.request(`/designs/${args.designId}/validate`, {
        method: "POST",
        body: { expectedRevision: args.expectedRevision },
      });
      const out = { designId: args.designId, revision: args.expectedRevision, validation };

      if (args.runId) {
        const fixBody = { expectedRevision: args.expectedRevision, runId: args.runId };
        if (args.preference || args.excludeFixes) {
          fixBody.filter = {
            exclude: args.excludeFixes ?? [],
            preference: args.preference ?? "default",
          };
        }
        const [fixes, ladder] = await client.runCompute(async () => {
          const f = await client.request(`/designs/${args.designId}/fixes`, { method: "POST", body: fixBody });
          const l = await client.request(`/designs/${args.designId}/ladder`, {
            method: "POST",
            body: { expectedRevision: args.expectedRevision, runId: args.runId },
          });
          return [f, l];
        });
        out.fixes = {
          status: fixes.status,
          baseline: fixes.baseline,
          limiter: fixes.limiter,
          suggestions: (fixes.suggestions ?? []).map((s) => ({
            id: s.id,
            kind: s.kind,
            title: s.title,
            detail: s.detail,
            assumption: s.assumption,
            after: s.after,
            ...(args.includeFixGraphs ? { graph: s.graph } : {}),
          })),
        };
        out.ladder = ladder.rungs;
      }
      return out;
    }

    case "sf_preview_candidate": {
      const raw = await client.previewSnapshot({
        schemaVersion: args.schemaVersion ?? 2,
        graph: args.graph,
        traffic: args.traffic,
      });
      const baselineKey = args.designId ?? "__default__";
      const priorBaseline = args.setAsBaseline ? null : (client.baselineByDesign.get(baselineKey) ?? null);
      const digest = buildSimulationDigest({
        summary: raw.summary,
        validation: raw.validation,
        goal: args.goal,
        baseline: priorBaseline,
        includeRaw: Boolean(args.includeRaw),
      });

      if (args.setAsBaseline || !client.baselineByDesign.has(baselineKey)) {
        client.baselineByDesign.set(baselineKey, digest);
      }

      const isNewBest = !client.bestCandidate || digest.rankScore < client.bestCandidate.rankScore;
      if (isNewBest) {
        client.bestCandidate = {
          label: args.label ?? `preview-${client.usage.previews}`,
          rankScore: digest.rankScore,
          feasible: digest.feasible,
          metrics: digest.metrics,
          complexity: digest.complexity,
        };
      }

      return {
        label: args.label ?? `preview-${client.usage.previews}`,
        isNewBest,
        bestCandidateSoFar: client.bestCandidate,
        sessionUsage: { ...client.usage, limits: client.limits },
        ...digest,
      };
    }

    case "sf_what_if": {
      return client.runCompute(() =>
        client.request(`/designs/${args.designId}/what-if`, {
          method: "POST",
          body: {
            expectedRevision: args.expectedRevision,
            runId: args.runId,
            change: args.change,
          },
        }),
      );
    }

    case "sf_fork_or_create": {
      client.assertBudget("mutation");
      let created;
      if (args.sourceDesignId) {
        created = await client.request(`/designs/${args.sourceDesignId}/duplicate`, { method: "POST" });
        if (args.name || args.description) {
          created = await client.request(`/designs/${created.id}`, {
            method: "PATCH",
            body: {
              expectedRevision: created.revision,
              ...(args.name ? { name: args.name } : {}),
              ...(args.description !== undefined ? { description: args.description } : {}),
            },
          });
        }
      } else {
        created = await client.request("/designs", {
          method: "POST",
          body: {
            name: args.name ?? "MCP Candidate Design",
            description: args.description ?? "",
            source: args.source ?? "ai",
            templateId: args.templateId ?? null,
            schemaVersion: args.schemaVersion ?? 2,
            graph: args.graph,
            traffic: args.traffic,
          },
        });
      }
      client.usage.mutations += 1;
      return {
        id: created.id,
        name: created.name,
        revision: created.revision,
        webUrl: client.designWebUrl(created.id),
      };
    }

    case "sf_apply_patch": {
      client.assertBudget("mutation");
      const body = { expectedRevision: args.expectedRevision };
      if (args.name !== undefined) body.name = args.name;
      if (args.description !== undefined) body.description = args.description;
      if (args.graph !== undefined) body.graph = args.graph;
      if (args.traffic !== undefined) body.traffic = args.traffic;

      const updated = await client.request(`/designs/${args.designId}`, {
        method: "PATCH",
        body,
      });
      client.usage.mutations += 1;

      const validation = await client.request(`/designs/${args.designId}/validate`, {
        method: "POST",
        body: { expectedRevision: updated.revision },
      });

      return {
        id: updated.id,
        name: updated.name,
        revision: updated.revision,
        validation,
        webUrl: client.designWebUrl(updated.id),
      };
    }

    case "sf_run_and_verify": {
      const kind = args.kind ?? "simulation";
      const run = await client.submitAndPollRun(args.designId, kind, args.expectedRevision);
      const webUrl = client.designWebUrl(args.designId);

      if (run.status === "failed") {
        return {
          runId: run.id,
          designId: args.designId,
          revision: run.designRevision,
          status: "failed",
          failure: run.failure,
          webUrl,
        };
      }

      if (kind === "limits") {
        const res = run.result;
        return {
          runId: run.id,
          designId: args.designId,
          revision: run.designRevision,
          kind: "limits",
          state: res.state,
          passingRps: res.passingRps ?? null,
          failingRps: res.failingRps ?? null,
          headroom: res.headroom,
          firstId: res.firstId,
          cause: res.cause,
          webUrl,
        };
      }

      const baseline = client.baselineByDesign.get(args.designId) ?? client.baselineByDesign.get("__default__") ?? null;
      const digest = buildSimulationDigest({
        summary: run.result?.summary,
        validation: run.result?.summary?.validation ?? { ok: true, errors: [], warnings: [] },
        goal: args.goal,
        baseline,
        webUrl,
        includeRaw: Boolean(args.includeRaw),
      });

      return {
        runId: run.id,
        designId: args.designId,
        revision: run.designRevision,
        sessionUsage: { ...client.usage, limits: client.limits },
        ...digest,
      };
    }

    case "sf_compare_revisions": {
      const q = new URLSearchParams({
        a: String(args.fromRevision),
        b: String(args.toRevision),
      });
      if (args.runA) q.set("runA", String(args.runA));
      if (args.runB) q.set("runB", String(args.runB));
      const comparison = await client.request(`/designs/${args.designId}/compare?${q.toString()}`);
      return {
        designId: args.designId,
        webUrl: client.designWebUrl(args.designId),
        comparison,
      };
    }

    default: {
      const regionResult = await callRegionTool(client, name, args);
      if (regionResult !== null) return regionResult;
      throw new StressForgeApiError(404, "TOOL_NOT_FOUND", `Unknown tool: ${name}`);
    }
  }
}
