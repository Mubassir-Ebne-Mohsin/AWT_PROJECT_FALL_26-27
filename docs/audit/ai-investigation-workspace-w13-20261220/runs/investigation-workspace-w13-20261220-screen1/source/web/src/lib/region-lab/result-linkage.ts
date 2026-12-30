import type { Region, RegionLabNode, RegionLabScenario } from "./contract";

export type LinkageProvenance = "recorded" | "derived";

export interface RecordedComponentMetrics {
  nodeId: string;
  label?: string;
  region?: string;
  type?: string;
  utilizationRatio: number | null;
  errorRateRatio: number | null;
  p95Ms: number | null;
  queueWaitMs: number | null;
  requests: number | null;
  provenance: "recorded";
}

export interface RecordedRegionMetrics {
  region: string;
  verdict: string;
  offeredRequests: number | null;
  successfulRequests: number | null;
  errorRateRatio: number | null;
  p95Ms: number | null;
  provenance: "recorded";
}

export interface LinkedNodeTelemetry {
  nodeId: string;
  label: string;
  type: RegionLabNode["type"];
  region: Region;
  outgoingEdgeCount: number;
  incomingEdgeCount: number;
  recorded: RecordedComponentMetrics | null;
  attachedExtensions: {
    pools: Array<Record<string, unknown>>;
    breakers: Array<Record<string, unknown>>;
    autoscalers: Array<Record<string, unknown>>;
    retryBudgets: Array<Record<string, unknown>>;
    dnsRelevant: boolean;
  };
  isDerivedBottleneck: boolean;
  derivedStressScore: number | null;
  derivedStressReason: string | null;
  derivedProvenance: "derived";
}

export interface DerivedBottleneckIndicator {
  nodeId: string;
  label: string;
  region: Region;
  type: RegionLabNode["type"];
  score: number;
  basis: string;
  provenance: "derived";
}

export interface TopologyResultLinkage {
  recordedRevision: number | null;
  isCurrentRevision: boolean | null;
  wireVersion: string | null;
  nodes: LinkedNodeTelemetry[];
  nodeById: Record<string, LinkedNodeTelemetry>;
  regions: RecordedRegionMetrics[];
  regionById: Record<string, RecordedRegionMetrics>;
  derivedBottleneck: DerivedBottleneckIndicator | null;
  recordedTelemetryCount: number;
  derivedNotice: string;
}

export type RegionLabUiStateKind =
  | "offline"
  | "forbidden"
  | "loading"
  | "empty"
  | "failed"
  | "cancelled"
  | "stale"
  | "ready";

export interface RegionLabUiState {
  kind: RegionLabUiStateKind;
  label: string;
  summary: string;
  role: "alert" | "status";
  symbol: string;
  nonColorText: true;
  blocksMutation: boolean;
}

export interface VerdictBadge {
  verdict: string;
  symbol: string;
  label: string;
  tone: "pass" | "fail" | "warn" | "neutral";
  ariaLabel: string;
  nonColorText: true;
}

function finiteOrNull(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function readComponentRow(raw: Record<string, unknown>): RecordedComponentMetrics | null {
  const nodeId = String(raw.nodeId ?? raw.componentId ?? raw.id ?? "").trim();
  if (!nodeId) return null;
  const lat = (raw.latency && typeof raw.latency === "object" ? raw.latency : {}) as Record<string, unknown>;
  const queue = (raw.queueWait && typeof raw.queueWait === "object" ? raw.queueWait : {}) as Record<string, unknown>;
  const utilizationRatio =
    finiteOrNull(raw.utilizationRatio) ??
    finiteOrNull(raw.utilization) ??
    finiteOrNull(raw.occupancyRatio);
  const errorRateRatio = finiteOrNull(raw.errorRateRatio) ?? finiteOrNull(raw.errorRate);
  const p95Ms = finiteOrNull(lat.p95Ms) ?? finiteOrNull(raw.p95Ms);
  const queueWaitMs = finiteOrNull(queue.p95Ms) ?? finiteOrNull(queue.meanMs) ?? finiteOrNull(raw.queueWaitMs);
  const requests = finiteOrNull(raw.requests) ?? finiteOrNull(raw.calls) ?? finiteOrNull(raw.offeredRequests);
  return {
    nodeId,
    label: typeof raw.label === "string" ? raw.label : undefined,
    region: typeof raw.region === "string" ? raw.region : undefined,
    type: typeof raw.type === "string" ? raw.type : undefined,
    utilizationRatio,
    errorRateRatio,
    p95Ms,
    queueWaitMs,
    requests,
    provenance: "recorded",
  };
}

function readRegionRow(raw: Record<string, unknown>): RecordedRegionMetrics | null {
  const region = String(raw.region ?? raw.id ?? "").trim();
  if (!region) return null;
  const src = (raw.summary && typeof raw.summary === "object" ? raw.summary : raw) as Record<string, unknown>;
  const lat = (src.latency && typeof src.latency === "object" ? src.latency : {}) as Record<string, unknown>;
  return {
    region,
    verdict: String(raw.verdict ?? src.verdict ?? "unknown"),
    offeredRequests: finiteOrNull(src.offeredRequests) ?? finiteOrNull(raw.offeredRequests),
    successfulRequests: finiteOrNull(src.successfulRequests) ?? finiteOrNull(raw.successfulRequests),
    errorRateRatio:
      finiteOrNull(src.errorRateRatio) ??
      finiteOrNull(src.errorRate) ??
      finiteOrNull(raw.errorRateRatio) ??
      finiteOrNull(raw.errorRate),
    p95Ms: finiteOrNull(lat.p95Ms) ?? finiteOrNull(src.p95Ms) ?? finiteOrNull(raw.p95Ms),
    provenance: "recorded",
  };
}

function computeDerivedStress(
  rec: RecordedComponentMetrics | null,
  pools: Array<Record<string, unknown>>,
  breakers: Array<Record<string, unknown>>,
): { score: number; reason: string } | null {
  if (!rec && pools.length === 0 && breakers.length === 0) return null;
  const util = rec?.utilizationRatio ?? 0;
  const err = rec?.errorRateRatio ?? 0;
  const p95 = rec?.p95Ms ?? 0;
  const poolOcc = pools.reduce((m, p) => Math.max(m, finiteOrNull(p.occupancyRatio) ?? 0), 0);
  const breakerRej = breakers.reduce((s, b) => s + (finiteOrNull(b.rejectedOpenCalls) ?? 0), 0);

  const score =
    Math.max(util, poolOcc) * 100 +
    err * 120 +
    Math.min(p95, 5000) * 0.02 +
    (breakerRej > 0 ? 40 : 0);

  const parts: string[] = [];
  if (Math.max(util, poolOcc) > 0) parts.push(`utilization ${(Math.max(util, poolOcc) * 100).toFixed(1)}%`);
  if (err > 0) parts.push(`error rate ${(err * 100).toFixed(2)}%`);
  if (p95 > 0) parts.push(`p95 ${p95.toFixed(1)} ms`);
  if (breakerRej > 0) parts.push(`${breakerRej} open-breaker rejections`);

  return {
    score: Number(score.toFixed(3)),
    reason: parts.length ? parts.join(", ") : "recorded telemetry present",
  };
}

export function buildTopologyResultLinkage(
  scenario: RegionLabScenario | null | undefined,
  resultData: Record<string, unknown> | null | undefined,
): TopologyResultLinkage | null {
  if (!scenario || !resultData) return null;

  const rawComponents = Array.isArray(resultData.components)
    ? (resultData.components as Array<Record<string, unknown>>)
    : Array.isArray(resultData.componentItems)
      ? (resultData.componentItems as Array<Record<string, unknown>>)
      : resultData.view === "components" && Array.isArray(resultData.items)
        ? (resultData.items as Array<Record<string, unknown>>)
        : [];

  const rawRegions = Array.isArray(resultData.regions)
    ? (resultData.regions as Array<Record<string, unknown>>)
    : resultData.view === "regions" && Array.isArray(resultData.items)
      ? (resultData.items as Array<Record<string, unknown>>)
      : [];

  const compMap = new Map<string, RecordedComponentMetrics>();
  for (const row of rawComponents) {
    const parsed = readComponentRow(row);
    if (parsed) compMap.set(parsed.nodeId, parsed);
  }

  const regions: RecordedRegionMetrics[] = [];
  const regionById: Record<string, RecordedRegionMetrics> = {};
  for (const row of rawRegions) {
    const parsed = readRegionRow(row);
    if (parsed) {
      regions.push(parsed);
      regionById[parsed.region] = parsed;
    }
  }

  const ext = (resultData.extensions && typeof resultData.extensions === "object"
    ? resultData.extensions
    : {}) as Record<string, unknown>;
  const pools = Array.isArray(ext.connectionPools) ? (ext.connectionPools as Array<Record<string, unknown>>) : [];
  const breakers = Array.isArray(ext.circuitBreakers) ? (ext.circuitBreakers as Array<Record<string, unknown>>) : [];
  const autoscalers = Array.isArray(ext.autoscaleControllers)
    ? (ext.autoscaleControllers as Array<Record<string, unknown>>)
    : [];
  const retryBudgets = Array.isArray(ext.retryBudgets) ? (ext.retryBudgets as Array<Record<string, unknown>>) : [];
  const hasDns = Boolean(ext.dnsFailover && typeof ext.dnsFailover === "object");

  const edgeById = new Map(scenario.graph.edges.map((e) => [e.id, e]));
  const outCount = new Map<string, number>();
  const inCount = new Map<string, number>();
  for (const e of scenario.graph.edges) {
    outCount.set(e.from, (outCount.get(e.from) ?? 0) + 1);
    inCount.set(e.to, (inCount.get(e.to) ?? 0) + 1);
  }

  let bestNode: LinkedNodeTelemetry | null = null;
  const nodes: LinkedNodeTelemetry[] = [];
  const nodeById: Record<string, LinkedNodeTelemetry> = {};

  for (const node of scenario.graph.nodes) {
    const recorded = compMap.get(node.id) ?? null;
    const nodePools = pools.filter((p) => p.poolId === node.id || p.targetDbNodeId === node.id);
    const nodeBreakers = breakers.filter((b) => {
      const edge = edgeById.get(String(b.edgeId ?? ""));
      return edge ? edge.from === node.id || edge.to === node.id : false;
    });
    const nodeAutoscalers = autoscalers.filter((a) => a.targetNodeId === node.id);
    const nodeRetries = retryBudgets.filter(
      (r) => r.scopeKind === "global" || r.scopeTarget === node.id || r.scopeTarget === node.region,
    );
    const dnsRelevant = hasDns && (node.type === "client" || node.type === "lb" || node.type === "gateway" || node.type === "app");

    const stress = computeDerivedStress(recorded, nodePools, nodeBreakers);
    const item: LinkedNodeTelemetry = {
      nodeId: node.id,
      label: node.label,
      type: node.type,
      region: node.region,
      outgoingEdgeCount: outCount.get(node.id) ?? 0,
      incomingEdgeCount: inCount.get(node.id) ?? 0,
      recorded,
      attachedExtensions: {
        pools: nodePools,
        breakers: nodeBreakers,
        autoscalers: nodeAutoscalers,
        retryBudgets: nodeRetries,
        dnsRelevant,
      },
      isDerivedBottleneck: false,
      derivedStressScore: stress?.score ?? null,
      derivedStressReason: stress?.reason ?? null,
      derivedProvenance: "derived",
    };
    nodes.push(item);
    nodeById[node.id] = item;

    if (
      stress &&
      node.type !== "client" &&
      (!bestNode ||
        stress.score > (bestNode.derivedStressScore ?? -1) ||
        (stress.score === bestNode.derivedStressScore && item.nodeId.localeCompare(bestNode.nodeId) < 0))
    ) {
      bestNode = item;
    }
  }

  let derivedBottleneck: DerivedBottleneckIndicator | null = null;
  if (bestNode && bestNode.derivedStressScore !== null) {
    bestNode.isDerivedBottleneck = true;
    derivedBottleneck = {
      nodeId: bestNode.nodeId,
      label: bestNode.label,
      region: bestNode.region,
      type: bestNode.type,
      score: bestNode.derivedStressScore,
      basis: `Derived from recorded telemetry (${bestNode.derivedStressReason ?? "component metrics"}); not a raw simulator field.`,
      provenance: "derived",
    };
  }

  return {
    recordedRevision: finiteOrNull(resultData.experimentRevision),
    isCurrentRevision: typeof resultData.isCurrentRevision === "boolean" ? resultData.isCurrentRevision : null,
    wireVersion: typeof resultData.wireVersion === "string" ? resultData.wireVersion : null,
    nodes,
    nodeById,
    regions,
    regionById,
    derivedBottleneck,
    recordedTelemetryCount: compMap.size + regions.length,
    derivedNotice:
      "Bottleneck highlight and stress ranking are derived client-side visualizations computed from recorded telemetry; raw recorded fields are marked Recorded telemetry.",
  };
}

export function formatVerdictBadge(verdict: unknown): VerdictBadge {
  const raw = verdict == null ? "" : String(verdict).trim();
  const norm = raw.toLowerCase();
  if (norm === "pass" || norm === "passed") {
    return {
      verdict: norm,
      symbol: "PASS",
      label: "PASS — within declared targets",
      tone: "pass",
      ariaLabel: "Verdict: PASS, within declared targets",
      nonColorText: true,
    };
  }
  if (norm === "fail" || norm === "failed") {
    return {
      verdict: norm,
      symbol: "FAIL",
      label: "FAIL — target threshold exceeded",
      tone: "fail",
      ariaLabel: "Verdict: FAIL, target threshold exceeded",
      nonColorText: true,
    };
  }
  if (norm === "inconclusive") {
    return {
      verdict: norm,
      symbol: "INCONCLUSIVE",
      label: "INCONCLUSIVE — insufficient samples or unverified",
      tone: "warn",
      ariaLabel: "Verdict: INCONCLUSIVE, insufficient samples or unverified",
      nonColorText: true,
    };
  }
  return {
    verdict: norm || "unknown",
    symbol: "UNAVAILABLE",
    label: `STATUS: ${norm ? norm.toUpperCase() : "UNAVAILABLE"}`,
    tone: "neutral",
    ariaLabel: `Verdict status: ${norm || "unavailable"}`,
    nonColorText: true,
  };
}

export function classifyRegionLabUiState(input: {
  online: boolean;
  httpStatus?: number | null;
  errorMessage?: string | null;
  loading?: boolean;
  empty?: boolean;
  runStatus?: string | null;
  isCurrentRevision?: boolean | null;
  dirty?: boolean;
}): RegionLabUiState {
  if (!input.online) {
    return {
      kind: "offline",
      label: "OFFLINE",
      summary: "Browser is offline. Network saves and simulation runs are paused until connection returns; local edits stay in memory.",
      role: "alert",
      symbol: "OFFLINE",
      nonColorText: true,
      blocksMutation: true,
    };
  }
  const msg = (input.errorMessage ?? "").trim();
  if (input.httpStatus === 403 || /\b403\b|forbidden|access denied|permission denied/i.test(msg)) {
    return {
      kind: "forbidden",
      label: "FORBIDDEN (403)",
      summary: msg || "You do not have permission to access or modify this private Region Lab resource.",
      role: "alert",
      symbol: "FORBIDDEN",
      nonColorText: true,
      blocksMutation: true,
    };
  }
  if (input.loading) {
    return {
      kind: "loading",
      label: "LOADING",
      summary: "Loading Region Lab state…",
      role: "status",
      symbol: "LOADING",
      nonColorText: true,
      blocksMutation: false,
    };
  }
  if (input.runStatus === "cancelled") {
    return {
      kind: "cancelled",
      label: "CANCELLED",
      summary: "This simulation run was cancelled before completion. No partial numbers are reported as a passing result.",
      role: "status",
      symbol: "CANCELLED",
      nonColorText: true,
      blocksMutation: false,
    };
  }
  if (input.runStatus === "failed" || Boolean(msg)) {
    return {
      kind: "failed",
      label: "FAILED",
      summary: msg || "The request or simulation run failed. Inspect details and retry explicitly.",
      role: "alert",
      symbol: "FAILED",
      nonColorText: true,
      blocksMutation: false,
    };
  }
  if (input.isCurrentRevision === false || input.dirty) {
    return {
      kind: "stale",
      label: "STALE",
      summary:
        input.isCurrentRevision === false
          ? "Recorded result belongs to an earlier saved revision. Run the current saved revision to compare updated topology."
          : "Local draft has unsaved changes compared to the last saved revision.",
      role: "status",
      symbol: "STALE",
      nonColorText: true,
      blocksMutation: false,
    };
  }
  if (input.empty) {
    return {
      kind: "empty",
      label: "EMPTY",
      summary: "No recorded items yet. Create an experiment or run a saved revision to populate telemetry.",
      role: "status",
      symbol: "EMPTY",
      nonColorText: true,
      blocksMutation: false,
    };
  }
  return {
    kind: "ready",
    label: "READY",
    summary: "Workspace ready.",
    role: "status",
    symbol: "READY",
    nonColorText: true,
    blocksMutation: false,
  };
}
