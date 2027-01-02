import type { Region, RegionLabScenario } from "@/lib/region-lab/contract";

export type PreviewSuppressionReason =
  | "invalid_baseline"
  | "invalid_schedule"
  | "variable_schedule"
  | "nearest_healthy"
  | "outage"
  | "dns_failover"
  | "circuit_breaker"
  | "retries"
  | "probabilistic_node"
  | "async_queue"
  | "invalid_graph"
  | "invalid_shares"
  | "cycle"
  | "no_edges"
  | "no_routing";

export type PreviewFlowBasis =
  | {
      kind: "estimated_offered";
      baselineRps: number;
      multiplier: number;
      offeredRps: number;
      label: string;
      ariaSummary: string;
    }
  | {
      kind: "zero_offered";
      baselineRps: number;
      multiplier: number;
      offeredRps: 0;
      label: string;
      ariaSummary: string;
    }
  | {
      kind: "suppressed";
      reason: PreviewSuppressionReason;
      label: string;
      ariaSummary: string;
    };

export interface PreviewEdgeFlowResult {
  edgeRps: Map<string, number>;
  basis: PreviewFlowBasis;
}

const EPS = 1e-9;

function formatMultiplier(m: number): string {
  if (Number.isInteger(m)) return String(m);
  return String(Number(m.toFixed(3)));
}

function formatTotalRps(rps: number): string {
  if (Number.isInteger(rps)) return rps.toLocaleString("en-US");
  return Number(rps.toFixed(2)).toLocaleString("en-US");
}

function suppressed(
  reason: PreviewSuppressionReason,
  label: string,
  ariaSummary: string,
): PreviewEdgeFlowResult {
  return {
    edgeRps: new Map(),
    basis: { kind: "suppressed", reason, label, ariaSummary },
  };
}

export function formatFlowRate(rps: number): string {
  if (rps >= 1000) return `${Math.round(rps).toLocaleString("en-US")}/s`;
  if (rps >= 10) return `${Math.round(rps)}/s`;
  if (rps >= 1) return `${rps.toFixed(1)}/s`;
  return `${rps.toFixed(2)}/s`;
}

/**
 * Computes static estimated offered per-edge RPS directly from a saved scenario.
 *
 * Semantics:
 * - Keeps configured `workload.baselineRps` strictly separate from scheduled offered
 *   traffic (`baselineRps * multiplier`), predicted component throughput, and recorded telemetry.
 * - Matches `ArrivalSchedule` constant-rate semantics: only emits numeric edge-flow labels
 *   when the schedule has at least one knot and all finite multipliers are equal and >= 0.
 * - Returns an empty map with an explicit suppression basis whenever offered flow is zero
 *   or statically ambiguous/unsupported (variable schedule, nearest_healthy, outage, DNS failover,
 *   circuit breakers, retries, cache/cdn, queue/worker/async edges, invalid shares/weights, or cycles).
 * - Uses topological propagation over the full DAG with no arbitrary hop truncation.
 */
export function computePreviewEdgeFlow(
  scenario: RegionLabScenario,
  _activeRegions?: Region[],
): PreviewEdgeFlowResult {
  const baselineRps = scenario.workload?.baselineRps;
  if (typeof baselineRps !== "number" || !Number.isFinite(baselineRps) || baselineRps < 0) {
    return suppressed(
      "invalid_baseline",
      "Flow estimates hidden · invalid baseline rate",
      "Per-edge offered flow estimates are hidden because baseline RPS is missing or invalid.",
    );
  }

  const schedule = scenario.workload?.schedule;
  if (!Array.isArray(schedule) || schedule.length === 0) {
    return suppressed(
      "invalid_schedule",
      "Flow estimates hidden · no schedule",
      "Per-edge offered flow estimates are hidden because the workload schedule is missing or empty.",
    );
  }
  for (const knot of schedule) {
    if (
      !knot ||
      typeof knot.multiplier !== "number" ||
      !Number.isFinite(knot.multiplier) ||
      knot.multiplier < 0 ||
      (knot.atSeconds !== undefined &&
        (typeof knot.atSeconds !== "number" || !Number.isFinite(knot.atSeconds) || knot.atSeconds < 0))
    ) {
      return suppressed(
        "invalid_schedule",
        "Flow estimates hidden · invalid schedule",
        "Per-edge offered flow estimates are hidden because the workload schedule contains invalid values.",
      );
    }
  }

  const multiplier = schedule[0].multiplier;
  const isConstantSchedule = schedule.every((k) => k.multiplier === multiplier);
  if (!isConstantSchedule) {
    return suppressed(
      "variable_schedule",
      "Flow estimates hidden · variable schedule",
      "Per-edge offered flow estimates are hidden because the workload schedule varies over time.",
    );
  }

  const offeredRps = baselineRps * multiplier;
  if (!Number.isFinite(offeredRps) || offeredRps < 0) {
    return suppressed(
      "invalid_schedule",
      "Flow estimates hidden · invalid offered rate",
      "Per-edge offered flow estimates are hidden because the scheduled offered rate is invalid.",
    );
  }

  if (offeredRps === 0) {
    const multLabel = formatMultiplier(multiplier);
    const label =
      baselineRps === 0
        ? "0 rps offered · baseline 0 rps"
        : `0 rps offered · constant ${multLabel}× schedule`;
    const ariaSummary =
      baselineRps === 0
        ? "Zero offered traffic (baseline 0 rps); no edge flow estimates shown."
        : `Zero offered traffic on constant ${multLabel}× schedule (baseline ${formatTotalRps(baselineRps)} rps); no edge flow estimates shown.`;
    return {
      edgeRps: new Map(),
      basis: {
        kind: "zero_offered",
        baselineRps,
        multiplier,
        offeredRps: 0,
        label,
        ariaSummary,
      },
    };
  }

  const nodes = scenario.graph?.nodes ?? [];
  const edges = scenario.graph?.edges ?? [];
  const routing = scenario.routing ?? [];

  if (edges.length === 0) {
    return suppressed(
      "no_edges",
      "No directed edges · flow estimates hidden",
      "No directed connections are declared; no edge flow estimates shown.",
    );
  }

  if (routing.length === 0) {
    return suppressed(
      "no_routing",
      "Flow estimates hidden · no routing rules",
      "Per-edge offered flow estimates are hidden because no routing rules are declared.",
    );
  }

  if (scenario.outage && (scenario.outage.affectedNodeIds?.length ?? 0) > 0) {
    return suppressed(
      "outage",
      "Flow estimates hidden · outage configured",
      "Per-edge offered flow estimates are hidden because an outage is configured in this scenario.",
    );
  }

  if (routing.some((r) => r.policy === "nearest_healthy")) {
    return suppressed(
      "nearest_healthy",
      "Flow estimates hidden · nearest_healthy routing",
      "Per-edge offered flow estimates are hidden because nearest_healthy routing depends on dynamic health.",
    );
  }

  if (scenario.schemaVersion === 2 && scenario.extensions?.dnsFailover?.enabled) {
    return suppressed(
      "dns_failover",
      "Flow estimates hidden · DNS failover enabled",
      "Per-edge offered flow estimates are hidden because V2 DNS failover is enabled.",
    );
  }

  if (
    scenario.schemaVersion === 2 &&
    scenario.extensions?.circuitBreakers?.some((b) => b.enabled)
  ) {
    return suppressed(
      "circuit_breaker",
      "Flow estimates hidden · circuit breaker enabled",
      "Per-edge offered flow estimates are hidden because one or more circuit breakers are enabled.",
    );
  }

  const operations = scenario.workload?.operations ?? [];
  if (operations.some((op) => (op.retry?.maxAttempts ?? 1) > 1)) {
    return suppressed(
      "retries",
      "Flow estimates hidden · retries enabled",
      "Per-edge offered flow estimates are hidden because operations allow retries (maxAttempts > 1).",
    );
  }

  if (nodes.some((n) => n.type === "cache" || n.type === "cdn")) {
    return suppressed(
      "probabilistic_node",
      "Flow estimates hidden · cache/CDN hit split",
      "Per-edge offered flow estimates are hidden because cache or CDN nodes split reads probabilistically.",
    );
  }

  if (
    nodes.some((n) => n.type === "queue" || n.type === "worker") ||
    edges.some((e) => e.mode === "async")
  ) {
    return suppressed(
      "async_queue",
      "Flow estimates hidden · async queue/worker path",
      "Per-edge offered flow estimates are hidden because queue, worker, or async paths are not statically determined.",
    );
  }

  // Validate nodes and edges for duplicates, dangling refs, self-loops, and invalid weights
  const nodeIds = new Set<string>();
  for (const n of nodes) {
    if (!n?.id || nodeIds.has(n.id)) {
      return suppressed(
        "invalid_graph",
        "Flow estimates hidden · invalid graph",
        "Per-edge offered flow estimates are hidden because the graph contains duplicate or invalid node identifiers.",
      );
    }
    nodeIds.add(n.id);
  }

  const edgeIds = new Set<string>();
  const outgoingByNode = new Map<string, typeof edges>();
  const inDegree = new Map<string, number>();
  for (const id of nodeIds) inDegree.set(id, 0);

  for (const e of edges) {
    if (
      !e?.id ||
      edgeIds.has(e.id) ||
      !nodeIds.has(e.from) ||
      !nodeIds.has(e.to) ||
      e.from === e.to
    ) {
      return suppressed(
        "invalid_graph",
        "Flow estimates hidden · invalid graph",
        "Per-edge offered flow estimates are hidden because the graph contains dangling, duplicate, or self-loop edges.",
      );
    }
    if (
      e.dispatch !== "all" &&
      e.dispatch !== "weighted_one"
    ) {
      return suppressed(
        "invalid_graph",
        "Flow estimates hidden · unsupported dispatch",
        "Per-edge offered flow estimates are hidden because an edge uses an unsupported dispatch mode.",
      );
    }
    if (
      e.dispatch === "weighted_one" &&
      (typeof e.weight !== "number" || !Number.isFinite(e.weight) || e.weight <= 0)
    ) {
      return suppressed(
        "invalid_shares",
        "Flow estimates hidden · invalid edge weights",
        "Per-edge offered flow estimates are hidden because a weighted edge has a non-positive or invalid weight.",
      );
    }
    edgeIds.add(e.id);
    const list = outgoingByNode.get(e.from);
    if (list) list.push(e);
    else outgoingByNode.set(e.from, [e]);
    inDegree.set(e.to, (inDegree.get(e.to) ?? 0) + 1);
  }

  // Kahn's topological sort for exact cycle detection and full-depth DAG propagation
  const queue: string[] = [];
  for (const [id, deg] of inDegree) {
    if (deg === 0) queue.push(id);
  }
  const topoOrder: string[] = [];
  for (let i = 0; i < queue.length; i++) {
    const u = queue[i];
    topoOrder.push(u);
    for (const e of outgoingByNode.get(u) ?? []) {
      const nextDeg = (inDegree.get(e.to) ?? 0) - 1;
      inDegree.set(e.to, nextDeg);
      if (nextDeg === 0) queue.push(e.to);
    }
  }
  if (topoOrder.length !== nodeIds.size) {
    return suppressed(
      "cycle",
      "Flow estimates hidden · graph contains cycle",
      "Per-edge offered flow estimates are hidden because the topology contains a cycle.",
    );
  }

  // Validate regional shares and operation shares strictly (sum to 10000 bps, no duplicates)
  const regionalShares = scenario.workload?.regionalShares ?? [];
  if (regionalShares.length === 0 || operations.length === 0) {
    return suppressed(
      "invalid_shares",
      "Flow estimates hidden · incomplete shares",
      "Per-edge offered flow estimates are hidden because regional or operation shares are missing.",
    );
  }

  const regionShare = new Map<Region, number>();
  let regionShareBpsSum = 0;
  for (const rs of regionalShares) {
    if (
      !rs ||
      regionShare.has(rs.region) ||
      typeof rs.shareBps !== "number" ||
      !Number.isFinite(rs.shareBps) ||
      rs.shareBps < 0
    ) {
      return suppressed(
        "invalid_shares",
        "Flow estimates hidden · invalid regional shares",
        "Per-edge offered flow estimates are hidden because regional shares are duplicate or invalid.",
      );
    }
    regionShare.set(rs.region, rs.shareBps / 10000);
    regionShareBpsSum += rs.shareBps;
  }
  if (Math.abs(regionShareBpsSum - 10000) > EPS) {
    return suppressed(
      "invalid_shares",
      "Flow estimates hidden · invalid regional shares",
      "Per-edge offered flow estimates are hidden because regional shares do not sum to 100%.",
    );
  }

  const opShare = new Map<string, number>();
  let opShareBpsSum = 0;
  for (const op of operations) {
    if (
      !op?.id ||
      opShare.has(op.id) ||
      typeof op.shareBps !== "number" ||
      !Number.isFinite(op.shareBps) ||
      op.shareBps <= 0
    ) {
      return suppressed(
        "invalid_shares",
        "Flow estimates hidden · invalid operation shares",
        "Per-edge offered flow estimates are hidden because operation shares are duplicate or invalid.",
      );
    }
    opShare.set(op.id, op.shareBps / 10000);
    opShareBpsSum += op.shareBps;
  }
  if (Math.abs(opShareBpsSum - 10000) > EPS) {
    return suppressed(
      "invalid_shares",
      "Flow estimates hidden · invalid operation shares",
      "Per-edge offered flow estimates are hidden because operation shares do not sum to 100%.",
    );
  }

  // Validate routing entries and seed initial arrival flow
  const arrivalsByNode = new Map<string, Map<string, number>>();
  const seenRouteKey = new Set<string>();
  let routedTotal = 0;

  for (const route of routing) {
    if (!nodeIds.has(route.primaryEntryNodeId)) {
      return suppressed(
        "invalid_graph",
        "Flow estimates hidden · invalid routing target",
        "Per-edge offered flow estimates are hidden because a routing rule references a missing node.",
      );
    }
    const rShare = regionShare.get(route.originRegion);
    const oShare = opShare.get(route.operationId);
    if (rShare === undefined || oShare === undefined) {
      return suppressed(
        "invalid_shares",
        "Flow estimates hidden · unmatched route share",
        "Per-edge offered flow estimates are hidden because a routing rule does not match declared regional and operation shares.",
      );
    }
    const rKey = `${route.originRegion}\0${route.operationId}`;
    if (seenRouteKey.has(rKey)) {
      return suppressed(
        "invalid_graph",
        "Flow estimates hidden · duplicate routing rule",
        "Per-edge offered flow estimates are hidden because duplicate routing rules exist for the same region and operation.",
      );
    }
    seenRouteKey.add(rKey);

    const rps = offeredRps * rShare * oShare;
    routedTotal += rps;
    if (rps <= 0) continue;
    let opMap = arrivalsByNode.get(route.primaryEntryNodeId);
    if (!opMap) {
      opMap = new Map();
      arrivalsByNode.set(route.primaryEntryNodeId, opMap);
    }
    opMap.set(route.operationId, (opMap.get(route.operationId) ?? 0) + rps);
  }

  if (Math.abs(routedTotal - offeredRps) > 1e-6 * Math.max(1, offeredRps)) {
    return suppressed(
      "invalid_shares",
      "Flow estimates hidden · incomplete routing coverage",
      "Per-edge offered flow estimates are hidden because routing rules do not cover 100% of offered traffic.",
    );
  }

  // Exact topological propagation over the DAG (no hop limit)
  const edgeRps = new Map<string, number>();
  for (const nodeId of topoOrder) {
    const incomingByOp = arrivalsByNode.get(nodeId);
    if (!incomingByOp) continue;
    const nodeOutgoing = outgoingByNode.get(nodeId) ?? [];
    if (nodeOutgoing.length === 0) continue;

    for (const [opId, incoming] of incomingByOp) {
      if (incoming <= EPS) continue;
      const matching = nodeOutgoing.filter((e) => e.operationIds.includes(opId));
      if (matching.length === 0) continue;

      const hasWeighted = matching.some((e) => e.dispatch === "weighted_one");
      const hasAll = matching.some((e) => e.dispatch === "all");
      if (hasWeighted && hasAll) {
        return suppressed(
          "invalid_graph",
          "Flow estimates hidden · mixed dispatch modes",
          "Per-edge offered flow estimates are hidden because outgoing edges for the same operation mix dispatch modes.",
        );
      }

      const totalWeight = hasWeighted
        ? matching.reduce((acc, e) => acc + e.weight, 0)
        : 0;
      if (hasWeighted && (!(totalWeight > 0) || !Number.isFinite(totalWeight))) {
        return suppressed(
          "invalid_shares",
          "Flow estimates hidden · invalid edge weights",
          "Per-edge offered flow estimates are hidden because weighted outgoing edges do not have a positive total weight.",
        );
      }

      for (const e of matching) {
        const share = hasWeighted ? e.weight / totalWeight : 1;
        const flow = incoming * share;
        if (flow <= EPS) continue;
        edgeRps.set(e.id, (edgeRps.get(e.id) ?? 0) + flow);
        let targetOpMap = arrivalsByNode.get(e.to);
        if (!targetOpMap) {
          targetOpMap = new Map();
          arrivalsByNode.set(e.to, targetOpMap);
        }
        targetOpMap.set(opId, (targetOpMap.get(opId) ?? 0) + flow);
      }
    }
  }

  const multLabel = formatMultiplier(multiplier);
  const totalLabel = formatTotalRps(offeredRps);
  return {
    edgeRps,
    basis: {
      kind: "estimated_offered",
      baselineRps,
      multiplier,
      offeredRps,
      label: `Estimated offered flow · constant ${multLabel}× schedule (${totalLabel} rps total)`,
      ariaSummary: `Estimated offered flow on constant ${multLabel}× schedule (${totalLabel} rps total offered; static estimate, not measured telemetry).`,
    },
  };
}
