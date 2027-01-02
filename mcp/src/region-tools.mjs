import { StressForgeApiError } from "./api-client.mjs";

export const REGION_RESOURCES = Object.freeze([
  {
    uri: "stressforge://region-lab/profiles",
    name: "Region Lab Profiles & Component Models",
    description: "Valid Region Lab region profiles, inter-region RTTs, component models, and policy bounds from GET /v1/region-lab/profiles.",
    mimeType: "application/json",
  },
]);

export const REGION_PROMPTS = Object.freeze([
  {
    name: "optimize_region_experiment",
    description: "Run a non-destructive multi-region resilience and latency optimization loop in Region Lab.",
    arguments: [
      { name: "experimentId", description: "UUID of the starting Region Lab experiment.", required: true },
      { name: "objective", description: "Target outcome (e.g. survive us-east outage with <1% errors and p95 < 250ms).", required: false },
    ],
  },
]);

export const REGION_TOOLS = Object.freeze([
  {
    name: "rl_list_experiments",
    description: "List Region Lab multi-region experiments with IDs, revisions, and clickable studio URLs (cursor-paginated).",
    inputSchema: {
      type: "object",
      properties: {
        limit: { type: "integer", minimum: 1, maximum: 20, default: 20 },
        cursor: { type: "string", maxLength: 512 },
      },
      additionalProperties: false,
    },
  },
  {
    name: "rl_get_experiment",
    description: "Fetch a Region Lab experiment by UUID including its current revision, scenario JSON, and studio URL.",
    inputSchema: {
      type: "object",
      required: ["experimentId"],
      properties: {
        experimentId: { type: "string", format: "uuid" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "rl_validate_scenario",
    description: "Statelessly validate a candidate Region Lab scenario via POST /v1/region-lab/validate (zero DB writes).",
    inputSchema: {
      type: "object",
      required: ["scenario"],
      properties: {
        scenario: { type: "object", description: "Versioned Region Lab draft scenario payload." },
      },
      additionalProperties: false,
    },
  },
  {
    name: "rl_fork_or_create",
    description: "Duplicate an existing Region Lab experiment (requiring expectedRevision + name) or create a new one so the user's baseline stays untouched.",
    inputSchema: {
      type: "object",
      required: ["name"],
      properties: {
        sourceExperimentId: { type: "string", format: "uuid", description: "Existing experiment UUID to fork." },
        expectedRevision: { type: "integer", minimum: 1, description: "Required when sourceExperimentId is set." },
        name: { type: "string", minLength: 1, maxLength: 100 },
        description: { type: "string", maxLength: 2000 },
        scenario: { type: "object", description: "Required when creating a brand-new experiment." },
      },
      additionalProperties: false,
    },
  },
  {
    name: "rl_apply_patch",
    description: "Patch a Region Lab experiment with expectedRevision optimistic locking via PATCH /v1/region-lab/experiments/:id.",
    inputSchema: {
      type: "object",
      required: ["experimentId", "expectedRevision"],
      properties: {
        experimentId: { type: "string", format: "uuid" },
        expectedRevision: { type: "integer", minimum: 1 },
        name: { type: "string", minLength: 1, maxLength: 100 },
        description: { type: "string", maxLength: 2000 },
        scenario: { type: "object" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "rl_run_and_verify",
    description: "Submit a Region Lab run (POST /v1/region-lab/experiments/:id/runs), poll until settled, and return compact result metrics plus a clickable studio URL.",
    inputSchema: {
      type: "object",
      required: ["experimentId", "expectedRevision"],
      properties: {
        experimentId: { type: "string", format: "uuid" },
        expectedRevision: { type: "integer", minimum: 1 },
        includeRaw: { type: "boolean", default: false },
      },
      additionalProperties: false,
    },
  },
  {
    name: "rl_compare_runs",
    description: "Compare two Region Lab runs via GET /v1/region-lab/runs/:id/compare to inspect multi-region latency, availability, and failover deltas.",
    inputSchema: {
      type: "object",
      required: ["runId", "otherRunId"],
      properties: {
        runId: { type: "string", format: "uuid" },
        otherRunId: { type: "string", format: "uuid" },
      },
      additionalProperties: false,
    },
  },
]);

export function getRegionPrompt(name, args = {}) {
  if (name !== "optimize_region_experiment") return null;
  const experimentId = args.experimentId ?? "<experiment-uuid>";
  const objective = args.objective ?? "survive a regional outage with minimal error rate, p95 latency within target, and clean failover topology";
  return {
    description: "Closed-loop Region Lab multi-region optimization workflow",
    messages: [
      {
        role: "user",
        content: {
          type: "text",
          text: [
            `Optimize Region Lab experiment ${experimentId} to achieve: ${objective}.`,
            "",
            "Follow this exact loop:",
            "1. Read stressforge://region-lab/profiles and call rl_get_experiment to inspect the baseline topology, regions, and policies.",
            "2. Call rl_fork_or_create (with sourceExperimentId + expectedRevision) so the original experiment stays untouched.",
            "3. Validate candidate scenario changes statelessly with rl_validate_scenario before persisting.",
            "4. Call rl_apply_patch and rl_run_and_verify on the forked experiment.",
            "5. Call rl_compare_runs against the baseline run and present the before/after metrics plus the clickable studio webUrl.",
          ].join("\n"),
        },
      },
    ],
  };
}

export async function callRegionTool(client, name, args = {}) {
  switch (name) {
    case "rl_list_experiments": {
      const limit = Math.min(20, Math.max(1, Number(args.limit ?? 20)));
      const qs = new URLSearchParams({ limit: String(limit) });
      if (args.cursor) qs.set("cursor", String(args.cursor));
      const res = await client.request(`/region-lab/experiments?${qs.toString()}`);
      const items = Array.isArray(res?.items) ? res.items : Array.isArray(res) ? res : [];
      return {
        nextCursor: res?.nextCursor ?? null,
        experiments: items.map((e) => ({
          id: e.id,
          name: e.name,
          revision: e.revision,
          updatedAt: e.updatedAt,
          webUrl: client.regionWebUrl(e.id),
        })),
      };
    }

    case "rl_get_experiment": {
      const exp = await client.request(`/region-lab/experiments/${args.experimentId}`);
      return {
        ...exp,
        webUrl: client.regionWebUrl(exp.id ?? args.experimentId),
      };
    }

    case "rl_validate_scenario": {
      return client.request("/region-lab/validate", {
        method: "POST",
        body: args.scenario,
      });
    }

    case "rl_fork_or_create": {
      client.assertBudget("mutation");
      let created;
      if (args.sourceExperimentId) {
        if (!args.expectedRevision) {
          throw new StressForgeApiError(400, "MISSING_EXPECTED_REVISION", "expectedRevision is required when duplicating a Region Lab experiment.");
        }
        created = await client.request(`/region-lab/experiments/${args.sourceExperimentId}/duplicate`, {
          method: "POST",
          body: { expectedRevision: args.expectedRevision, name: args.name },
        });
      } else {
        created = await client.request("/region-lab/experiments", {
          method: "POST",
          body: {
            name: args.name,
            description: args.description ?? "",
            scenario: args.scenario,
          },
        });
      }
      client.usage.mutations += 1;
      return {
        id: created.id,
        name: created.name,
        revision: created.revision,
        webUrl: client.regionWebUrl(created.id),
      };
    }

    case "rl_apply_patch": {
      client.assertBudget("mutation");
      const body = { expectedRevision: args.expectedRevision };
      if (args.name !== undefined) body.name = args.name;
      if (args.description !== undefined) body.description = args.description;
      if (args.scenario !== undefined) body.scenario = args.scenario;

      const updated = await client.request(`/region-lab/experiments/${args.experimentId}`, {
        method: "PATCH",
        body,
      });
      client.usage.mutations += 1;
      return {
        id: updated.id,
        name: updated.name,
        revision: updated.revision,
        webUrl: client.regionWebUrl(updated.id ?? args.experimentId),
      };
    }

    case "rl_run_and_verify": {
      const { run, results } = await client.submitAndPollRegionRun(args.experimentId, args.expectedRevision);
      const webUrl = client.regionWebUrl(args.experimentId);
      const compactResults = results
        ? {
            verdict: results.verdict ?? results.summary?.verdict ?? null,
            summary: results.summary ?? results.headline ?? null,
            regions: Array.isArray(results.regions) ? results.regions.slice(0, 6) : undefined,
            bottlenecks: Array.isArray(results.bottlenecks) ? results.bottlenecks.slice(0, 5) : undefined,
            ...(args.includeRaw ? { rawResults: results } : {}),
          }
        : null;

      return {
        runId: run.id,
        experimentId: args.experimentId,
        revision: run.revision ?? run.experimentRevision ?? args.expectedRevision,
        status: run.status,
        failure: run.failure ?? null,
        results: compactResults,
        sessionUsage: { ...client.usage, limits: client.limits },
        webUrl,
      };
    }

    case "rl_compare_runs": {
      const q = new URLSearchParams({ other: args.otherRunId });
      return client.request(`/region-lab/runs/${args.runId}/compare?${q.toString()}`);
    }

    default:
      return null;
  }
}
