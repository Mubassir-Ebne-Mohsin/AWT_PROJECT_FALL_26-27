import type { DossierReport } from "@/lib/dossier/ops";
import { milliseconds, numberText } from "@/lib/result-presentation";

export type SimulationResult = NonNullable<NonNullable<DossierReport["run"]>["simulation"]>;
export type SimComponent = SimulationResult["components"][number];
export type GraphNode = DossierReport["graph"]["nodes"][number];

/** Engine default per-replica capacities (requests/s) from simulation/engine/catalog.ts. Clients have no finite capacity pool. */
export const ENGINE_DEFAULT_CAPACITY: Record<string, number | null> = {
  client: null,
  cdn: 40000,
  lb: 20000,
  gateway: 8000,
  app: 600,
  worker: 250,
  cache: 30000,
  db: 1800,
  replica: 1800,
  queue: 12000,
  storage: 3500,
  external: 150,
};

/** Maximum replica count enforced by graphSchema (BOUNDS.replicas = 200). */
export const MAX_REPLICAS = 200;

/** Engine utilization thresholds (catalog.ts: STATUS.ok = 0.75, STATUS.fail = 1.0). */
export const WARN_THRESHOLD = 0.75;
export const FAIL_THRESHOLD = 1.0;
/** Optional planning utilization target (strictly below 70%). */
export const PLANNING_TARGET = 0.7;

export const STATUS_LABEL: Record<SimComponent["status"], string> = {
  ok: "Healthy",
  warn: "Near limit",
  fail: "Over limit",
  idle: "Idle",
};

export const SHORT_STATUS_WORD: Record<SimComponent["status"], string> = {
  ok: "ok",
  warn: "near limit",
  fail: "over limit",
  idle: "idle",
};

/**
 * Returns the recorded simulation ONLY when the run exists, is a completed simulation, matches the selected revision,
 * and carries a usable simulation payload. Never exposes stale/mismatched results as current revision outcomes.
 */
export function usableSimulation(report: DossierReport): SimulationResult | null {
  const run = report.run;
  if (!run) return null;
  if (run.kind !== "simulation" || run.status !== "completed") return null;
  if (!run.matchesRevision || run.designRevision !== report.revision) return null;
  return run.simulation ?? null;
}

export type RunStateKind = "completed" | "no-run" | "pending" | "failed" | "mismatched" | "limits";

export function classifyRunState(report: DossierReport): RunStateKind {
  const run = report.run;
  if (!run) return "no-run";
  if (run.status === "pending") return "pending";
  if (run.status === "failed") return "failed";
  if (!run.matchesRevision || run.designRevision !== report.revision) return "mismatched";
  if (run.kind === "limits") return "limits";
  return run.simulation ? "completed" : "no-run";
}

/**
 * Maps graph nodes to simulation component metrics strictly by stable ID first.
 * Falls back to label matching ONLY when both the graph node label and simulation component label are unique
 * and their component types are consistent. Never guesses between duplicate labels.
 */
export function matchComponentResults(report: DossierReport): Map<string, SimComponent> {
  const matched = new Map<string, SimComponent>();
  const sim = usableSimulation(report);
  if (!sim) return matched;

  const nodeById = new Map(report.graph.nodes.map((n) => [n.id, n]));
  const nodeLabelCounts = new Map<string, number>();
  for (const n of report.graph.nodes) nodeLabelCounts.set(n.label, (nodeLabelCounts.get(n.label) ?? 0) + 1);

  const compLabelCounts = new Map<string, number>();
  for (const c of sim.components) compLabelCounts.set(c.label, (compLabelCounts.get(c.label) ?? 0) + 1);

  for (const c of sim.components) {
    if (c.id && nodeById.has(c.id)) {
      matched.set(c.id, c);
      continue;
    }
    if (!c.id && nodeLabelCounts.get(c.label) === 1 && compLabelCounts.get(c.label) === 1) {
      const node = report.graph.nodes.find((n) => n.label === c.label && n.type === c.type);
      if (node && !matched.has(node.id)) matched.set(node.id, c);
    }
  }
  return matched;
}

/**
 * Formats a ratio (0..∞) as a consistent percentage.
 * - Ordinary values use 1 decimal place (e.g., 40.9%, 167.0%, 200.0%).
 * - Tiny nonzero values never round to a misleading 0.0%.
 * - Values within 0.15 pp of 70%, 75%, or 100% retain 2 decimals so threshold status never visually contradicts the number.
 */
export function formatPercent(ratio: number): string {
  if (!Number.isFinite(ratio)) return "Unavailable";
  if (ratio === 0) return "0.0%";
  const pct = ratio * 100;
  const abs = Math.abs(pct);
  if (abs < 0.001) return `${pct.toExponential(2)}%`;
  if (abs < 0.1) {
    const fixed = pct.toFixed(3).replace(/0+$/, "").replace(/\.$/, "");
    return `${fixed}%`;
  }
  const nearThreshold = [70, 75, 100].some((t) => Math.abs(pct - t) > 0 && Math.abs(pct - t) < 0.15);
  if (nearThreshold) {
    return `${pct.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
  }
  return `${pct.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
}

/**
 * Formats the signed difference between two ratios in percentage points (pp).
 * Never rounds a nonzero difference to "+0.0 pp" or "-0.0 pp".
 */
export function formatPpDelta(actualRatio: number, targetRatio: number): string {
  if (!Number.isFinite(actualRatio) || !Number.isFinite(targetRatio)) return "Unavailable";
  const diffPp = (actualRatio - targetRatio) * 100;
  if (diffPp === 0) return "0.0 pp";
  const sign = diffPp > 0 ? "+" : "-";
  const abs = Math.abs(diffPp);
  if (abs < 0.001) return `${sign}${abs.toExponential(2)} pp`;
  if (abs < 0.1) {
    const fixed = abs.toFixed(3).replace(/0+$/, "").replace(/\.$/, "");
    return `${sign}${fixed} pp`;
  }
  return `${sign}${abs.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} pp`;
}

/** Signed latency delta in milliseconds (ASCII minus for WinAnsi safety). */
export function formatMsDelta(actualMs: number, targetMs: number): string {
  if (!Number.isFinite(actualMs) || !Number.isFinite(targetMs)) return "Unavailable";
  const diff = actualMs - targetMs;
  if (diff === 0) return "0 ms";
  const sign = diff > 0 ? "+" : "-";
  return `${sign}${numberText(Math.abs(diff), 2)} ms`;
}

/** Ratio to target such as "10.0× the target" (uses Latin-1 U+00D7). Null when target is not positive. */
export function formatTargetRatio(actual: number, target: number): string | null {
  if (!Number.isFinite(actual) || !Number.isFinite(target) || !(target > 0)) return null;
  const ratio = actual / target;
  if (!Number.isFinite(ratio)) return null;
  return `${ratio.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}× the target`;
}

/** Engine-consistent peak offered RPS = baseline rps * burst (simulate.ts:242). */
export function derivePeakOfferedRps(traffic: DossierReport["traffic"]): number | null {
  if (!Number.isFinite(traffic.rps) || !Number.isFinite(traffic.burst) || traffic.rps < 0 || traffic.burst < 1) return null;
  return traffic.rps * traffic.burst;
}

/** Engine-consistent write ratio = 1 - readRatio. */
export function deriveWriteRatio(traffic: DossierReport["traffic"]): number | null {
  if (!Number.isFinite(traffic.readRatio) || traffic.readRatio < 0 || traffic.readRatio > 1) return null;
  return Math.max(0, Math.min(1, 1 - traffic.readRatio));
}

export interface LatencyComparison {
  p95Text: string;
  targetText: string;
  deltaText: string;
  ratioText: string | null;
  meetsTarget: boolean | null;
}

export function latencyComparison(sim: SimulationResult): LatencyComparison {
  const validTarget = Number.isFinite(sim.p95Target) && sim.p95Target > 0;
  return {
    p95Text: milliseconds(sim.p95),
    targetText: validTarget ? milliseconds(sim.p95Target) : "Unavailable",
    deltaText: validTarget ? formatMsDelta(sim.p95, sim.p95Target) : "Unavailable",
    ratioText: validTarget ? formatTargetRatio(sim.p95, sim.p95Target) : null,
    meetsTarget: validTarget && Number.isFinite(sim.p95) ? sim.p95 <= sim.p95Target : null,
  };
}

export interface ErrorComparison {
  rateText: string;
  budgetText: string;
  deltaText: string;
  meetsBudget: boolean | null;
}

export function errorComparison(sim: SimulationResult): ErrorComparison {
  const valid = Number.isFinite(sim.errorRate) && Number.isFinite(sim.errorBudget) && sim.errorBudget >= 0;
  return {
    rateText: formatPercent(sim.errorRate),
    budgetText: formatPercent(sim.errorBudget),
    deltaText: valid ? formatPpDelta(sim.errorRate, sim.errorBudget) : "Unavailable",
    meetsBudget: valid ? sim.errorRate <= sim.errorBudget : null,
  };
}

export interface ThroughputComparison {
  servedText: string;
  baselineOffered: number | null;
  baselineText: string;
  servedShareText: string | null;
  peakOffered: number | null;
  peakText: string;
  burstText: string;
}

export function throughputComparison(sim: SimulationResult, traffic: DossierReport["traffic"]): ThroughputComparison {
  const baseline = Number.isFinite(traffic.rps) && traffic.rps >= 0 ? traffic.rps : null;
  const peak = derivePeakOfferedRps(traffic);
  const share =
    baseline !== null && baseline > 0 && Number.isFinite(sim.throughput)
      ? formatPercent(sim.throughput / baseline)
      : null;
  return {
    servedText: `${numberText(sim.throughput, 0)} rps`,
    baselineOffered: baseline,
    baselineText: baseline !== null ? `${numberText(baseline, 0)} rps` : "Unavailable",
    servedShareText: share,
    peakOffered: peak,
    peakText: peak !== null ? `${numberText(peak, 0)} rps` : "Unavailable",
    burstText: Number.isFinite(traffic.burst) ? `${numberText(traffic.burst, 2)}×` : "Unavailable",
  };
}

/**
 * Exact replica count needed to keep utilization strictly below 70% (< 0.70) under fixed peak arrivals:
 * floor(componentPeakRps / (0.70 * perReplicaCapacity)) + 1.
 * Uses integer-scaled ratio (peak * 100) / (70 * perReplicaCapacity) to avoid binary float inaccuracy at 0.70 boundaries.
 */
export function replicasForStrict70(componentPeakRps: number, perReplicaCapacity: number): number | null {
  if (!Number.isFinite(componentPeakRps) || !Number.isFinite(perReplicaCapacity)) return null;
  if (!(componentPeakRps > 0) || !(perReplicaCapacity > 0)) return null;
  // Exact decimal boundary check: when peak / (0.70 * cap) === k exactly, k replicas yields exactly 70.0% (not < 70%),
  // so floor + 1 yields k + 1 replicas.
  const exactRatio = (componentPeakRps * 100) / (70 * perReplicaCapacity);
  return Math.floor(exactRatio) + 1;
}

export interface CapacityEstimate {
  componentId: string;
  componentLabel: string;
  componentType: string;
  peakRps: number;
  currentReplicas: number;
  perReplicaCapacity: number;
  capacitySource: "configured" | "catalog-default";
  requiredReplicas: number;
  exceedsMaxReplicas: boolean;
  alreadyBelow70: boolean;
  projectedUtilAtRequired: number;
  nextComponent: { label: string; type: string; rho: number } | null;
}

/**
 * Computes a clearly labeled theoretical fixed-workload capacity estimate ONLY when Limits is absent
 * and a matching simulation identifies a scalable non-client component with valid positive demand and capacity.
 */
export function buildCapacityEstimate(report: DossierReport, matched: Map<string, SimComponent>): CapacityEstimate | null {
  if (report.limits) return null;
  const sim = usableSimulation(report);
  if (!sim) return null;

  // Build non-client candidates with matched results and positive peak arrivals.
  const candidates: Array<{ node: GraphNode; comp: SimComponent }> = [];
  for (const node of report.graph.nodes) {
    if (node.type === "client") continue;
    const comp = matched.get(node.id);
    if (!comp || !(comp.peak > 0)) continue;
    candidates.push({ node, comp });
  }
  if (!candidates.length) return null;

  candidates.sort((a, b) => {
    if (b.comp.rho !== a.comp.rho) return b.comp.rho - a.comp.rho;
    if (b.comp.peak !== a.comp.peak) return b.comp.peak - a.comp.peak;
    return a.node.label.localeCompare(b.node.label) || a.node.id.localeCompare(b.node.id);
  });

  // Prefer the simulation's declared bottleneck when it matches a valid scalable candidate.
  let target = candidates[0];
  if (sim.bottleneck) {
    const bnMatch = candidates.find(
      (c) => c.node.label === sim.bottleneck!.label && c.node.type === sim.bottleneck!.type,
    );
    if (bnMatch) target = bnMatch;
  }

  const props = target.node.props as Record<string, unknown>;
  const rawCap = props?.capacity;
  let perReplicaCapacity: number | null = null;
  let capacitySource: "configured" | "catalog-default" = "catalog-default";

  if (rawCap !== undefined) {
    if (typeof rawCap !== "number" || !Number.isFinite(rawCap) || !(rawCap > 0)) return null;
    perReplicaCapacity = rawCap;
    capacitySource = "configured";
  } else {
    const def = ENGINE_DEFAULT_CAPACITY[target.node.type] ?? null;
    if (def === null || !(def > 0)) return null;
    perReplicaCapacity = def;
    capacitySource = "catalog-default";
  }

  const rawReplicas = props?.replicas;
  const currentReplicas =
    typeof rawReplicas === "number" && Number.isInteger(rawReplicas) && rawReplicas >= 1 ? rawReplicas : 1;

  const requiredReplicas = replicasForStrict70(target.comp.peak, perReplicaCapacity);
  if (requiredReplicas === null) return null;

  const exceedsMaxReplicas = requiredReplicas > MAX_REPLICAS;
  const effectiveReplicas = Math.min(requiredReplicas, MAX_REPLICAS);
  const alreadyBelow70 = target.comp.rho < PLANNING_TARGET && currentReplicas >= requiredReplicas;
  const projectedUtilAtRequired = target.comp.peak / (effectiveReplicas * perReplicaCapacity);

  const next = candidates.find((c) => c.node.id !== target.node.id) ?? null;

  return {
    componentId: target.node.id,
    componentLabel: target.node.label,
    componentType: target.node.type,
    peakRps: target.comp.peak,
    currentReplicas,
    perReplicaCapacity,
    capacitySource,
    requiredReplicas,
    exceedsMaxReplicas,
    alreadyBelow70,
    projectedUtilAtRequired,
    nextComponent: next ? { label: next.node.label, type: next.node.type, rho: next.comp.rho } : null,
  };
}

/** Sorts non-idle simulation components descending by utilization with stable tie-breaking. */
export function sortNonIdleComponents(components: SimComponent[]): SimComponent[] {
  return components
    .filter((c) => c.status !== "idle")
    .slice()
    .sort((a, b) => {
      if (b.rho !== a.rho) return b.rho - a.rho;
      if (b.peak !== a.peak) return b.peak - a.peak;
      const byLabel = a.label.localeCompare(b.label);
      if (byLabel !== 0) return byLabel;
      return (a.id ?? "").localeCompare(b.id ?? "");
    });
}

/** Concise, evidence-grounded executive diagnosis distinguishing correlation from demonstrated cause. */
export function buildDiagnosisLines(
  report: DossierReport,
  sim: SimulationResult,
  matched: Map<string, SimComponent>,
): string[] {
  const lines: string[] = [];
  const lat = latencyComparison(sim);
  const err = errorComparison(sim);

  // 1. Target outcome / largest miss
  const p95Miss = lat.meetsTarget === false;
  const errMiss = err.meetsBudget === false;
  if (p95Miss && errMiss) {
    lines.push(
      `Both SLO targets missed: p95 latency is ${lat.p95Text} (${lat.deltaText}${lat.ratioText ? `, ${lat.ratioText}` : ""}) and error rate is ${err.rateText} (${err.deltaText} vs ${err.budgetText} budget).`,
    );
  } else if (p95Miss) {
    lines.push(
      `p95 latency missed its target at ${lat.p95Text} (${lat.deltaText}${lat.ratioText ? `, ${lat.ratioText}` : ""}), while error rate stayed within budget at ${err.rateText} (budget ${err.budgetText}).`,
    );
  } else if (errMiss) {
    lines.push(
      `Error rate exceeded its budget at ${err.rateText} (${err.deltaText} vs ${err.budgetText} budget), while p95 latency stayed within target at ${lat.p95Text} (target ${lat.targetText}).`,
    );
  } else if (sim.verdict === "strained") {
    lines.push(
      `SLO targets were met (p95 ${lat.p95Text} vs ${lat.targetText}; errors ${err.rateText} vs ${err.budgetText}), but the design is strained near its modeled utilization or latency warning thresholds.`,
    );
  } else {
    lines.push(
      `All recorded targets passed: p95 latency is ${lat.p95Text} (${lat.deltaText} vs ${lat.targetText}) and error rate is ${err.rateText} (budget ${err.budgetText}).`,
    );
  }

  // 2. Highest component pressure (careful not to over-claim causal cascades)
  const nonIdle = sortNonIdleComponents(sim.components);
  const overLimit = nonIdle.filter((c) => c.rho >= FAIL_THRESHOLD);
  const nearLimit = nonIdle.filter((c) => c.rho >= WARN_THRESHOLD && c.rho < FAIL_THRESHOLD);

  if (sim.bottleneck) {
    const bnStatus =
      sim.bottleneck.rho >= FAIL_THRESHOLD
        ? "above modeled capacity (>= 100%)"
        : sim.bottleneck.rho >= WARN_THRESHOLD
          ? "in the warning band (75%-100%)"
          : "below the 75% warning threshold";
    const othersNote =
      overLimit.length > 1
        ? ` ${overLimit.length - 1} other component${overLimit.length - 1 === 1 ? "" : "s"} also reached >= 100% utilization.`
        : nearLimit.length > 0 && sim.bottleneck.rho >= FAIL_THRESHOLD
          ? ` ${nearLimit.length} other component${nearLimit.length === 1 ? " sits" : "s sit"} in the 75%-100% warning band.`
          : "";
    lines.push(
      `Highest pressure is on ${sim.bottleneck.label} (${sim.bottleneck.type}) at ${formatPercent(sim.bottleneck.rho)} peak utilization, ${bnStatus}.${othersNote} High utilization correlates with queuing delay and shedding in this model; re-run after changes to verify system-wide effects.`,
    );
  } else if (nonIdle.length > 0) {
    const top = nonIdle[0];
    lines.push(
      `No single bottleneck was flagged by the model; highest non-idle utilization is ${top.label} (${top.type}) at ${formatPercent(top.rho)}.`,
    );
  } else {
    lines.push("All components are idle (0.0% utilization) in this recorded run; no pressure point was identified.");
  }

  // 3. Concrete next step grounded in recorded Limits or fixed-workload estimate
  if (report.limits) {
    if (report.limits.state === "found") {
      lines.push(
        `Recorded Limits search places failure between ${numberText(report.limits.passingRps ?? 0, 0)} rps (pass) and ${numberText(report.limits.failingRps ?? 0, 0)} rps (fail)${report.limits.firstComponent ? `, first saturating ${report.limits.firstComponent}` : ""}.`,
      );
    } else if (report.limits.state === "failsAtMinimumLoad") {
      lines.push("Recorded Limits search failed at the minimum tested load; inspect baseline latency, capacity, and routing before scaling load.");
    } else {
      lines.push(
        `Recorded Limits search did not reach failure within its tested range${report.limits.headroom !== null ? ` (lower bound >= ${numberText(report.limits.headroom, 2)}× headroom)` : ""}.`,
      );
    }
  } else {
    const est = buildCapacityEstimate(report, matched);
    if (est && !est.alreadyBelow70) {
      lines.push(
        est.exceedsMaxReplicas
          ? `No Limits search recorded. Under fixed peak arrivals (${numberText(est.peakRps, 1)} rps), keeping ${est.componentLabel} strictly below 70% would exceed the 200-replica bound; evaluate capacity increases, caching, or load reduction and re-simulate.`
          : `No Limits search recorded. Next step: investigate ${est.componentLabel} (fixed-workload planning estimate suggests ${est.requiredReplicas} replica${est.requiredReplicas === 1 ? "" : "s"} for < 70% utilization; see Workload & Limits) and run a new simulation or Limits search.`,
      );
    } else {
      lines.push("No Limits search was recorded for this revision. Run a Limits search to identify headroom and the first saturating component.");
    }
  }

  return lines;
}

/**
 * Resolves a node's display region from matched simulation result first, then explicit node props.
 * Returns null when unknown so callers can display "Unknown" explicitly.
 */
export function resolveNodeRegion(node: GraphNode, matched: Map<string, SimComponent>): string | null {
  const comp = matched.get(node.id);
  if (comp && comp.region) return comp.region;
  const propRegion = (node.props as { region?: string }).region;
  if (typeof propRegion === "string" && propRegion.trim().length > 0) return propRegion.trim();
  if (node.type === "cdn") return "edge";
  return null;
}

/** Describes the region hop across a directed edge, stating unknown regions explicitly. */
export function describeRegionHop(
  fromNode: GraphNode | undefined,
  toNode: GraphNode | undefined,
  matched: Map<string, SimComponent>,
): string {
  const fromR = fromNode ? resolveNodeRegion(fromNode, matched) : null;
  const toR = toNode ? resolveNodeRegion(toNode, matched) : null;
  if (!fromR && !toR) return "Unknown -> Unknown";
  if (!fromR) return `Unknown -> ${toR}`;
  if (!toR) return `${fromR} -> Unknown`;
  if (fromR === "edge" || toR === "edge") return `${fromR} -> ${toR}`;
  if (fromR === toR) return `Same (${fromR})`;
  return `${fromR} -> ${toR}`;
}

/**
 * Preserves all meaningful server-provided limitations while omitting timeline-only disclaimers
 * because the PDF report contains no load-over-time timeline chart.
 */
export function filteredLimitations(limitations: string[]): string[] {
  return limitations.filter((item) => {
    const trimmed = item.trim();
    if (!trimmed) return false;
    const isTimelineOnly = /\b(load-over-time|timeline)\b/i.test(trimmed) && /\b(chart|sample|recording|where shown)\b/i.test(trimmed);
    return !isTimelineOnly;
  });
}
