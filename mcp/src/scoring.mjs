const STATEFUL_WEIGHT = {
  db: 3.0,
  readReplica: 2.5,
  cache: 1.8,
  queue: 1.8,
  storage: 1.5,
  external: 1.2,
  app: 1.0,
  worker: 1.0,
  lb: 0.8,
  gateway: 0.8,
  cdn: 0.9,
  client: 0,
};

export const DEFAULT_GOAL = Object.freeze({
  maxP95Ms: 200,
  maxUtilization: 0.78,
  maxErrorRate: 0,
  maxTotalInstances: null,
  maxAddedComponents: null,
});

export function normalizeGoal(goal = {}) {
  return {
    maxP95Ms: typeof goal.maxP95Ms === "number" && goal.maxP95Ms > 0 ? goal.maxP95Ms : DEFAULT_GOAL.maxP95Ms,
    maxUtilization:
      typeof goal.maxUtilization === "number" && goal.maxUtilization > 0 && goal.maxUtilization <= 1
        ? goal.maxUtilization
        : DEFAULT_GOAL.maxUtilization,
    maxErrorRate:
      typeof goal.maxErrorRate === "number" && goal.maxErrorRate >= 0 && goal.maxErrorRate <= 1
        ? goal.maxErrorRate
        : DEFAULT_GOAL.maxErrorRate,
    maxTotalInstances:
      typeof goal.maxTotalInstances === "number" && goal.maxTotalInstances > 0 ? goal.maxTotalInstances : null,
    maxAddedComponents:
      typeof goal.maxAddedComponents === "number" && goal.maxAddedComponents >= 0 ? goal.maxAddedComponents : null,
  };
}

export function computeComplexity(nodes = [], baselineNodeCount = null) {
  let totalInstances = 0;
  let componentCount = 0;
  let weightedCost = 0;
  let activeRhoSum = 0;
  let activeNodes = 0;

  for (const node of nodes) {
    if (node.type === "client") continue;
    componentCount += 1;
    const servers = typeof node.servers === "number" && node.servers > 0 ? node.servers : Number(node.replicas || 1);
    totalInstances += servers;
    const w = STATEFUL_WEIGHT[node.type] ?? 1.0;
    weightedCost += w * (1 + (servers - 1) * 0.65);
    if (typeof node.rho === "number" && node.rho > 0) {
      activeRhoSum += node.rho;
      activeNodes += 1;
    }
  }

  const meanUtilization = activeNodes > 0 ? activeRhoSum / activeNodes : 0;
  // Penalize blatant over-provisioning (e.g., setting 50x replicas so mean rho drops near 0).
  const overProvisionPenalty = meanUtilization > 0 && meanUtilization < 0.25 ? (0.25 - meanUtilization) * 20 : 0;
  const addedComponents = baselineNodeCount !== null ? Math.max(0, componentCount - baselineNodeCount) : 0;

  return {
    componentCount,
    totalInstances,
    addedComponents,
    meanUtilization: Number(meanUtilization.toFixed(3)),
    complexityScore: Number((weightedCost + overProvisionPenalty).toFixed(2)),
  };
}

/**
 * Deterministic Pareto evaluation.
 * Lower rankScore is better; feasible candidates ALWAYS beat infeasible candidates.
 */
export function evaluateSimulation(summary, goalInput = {}, baseline = null) {
  const goal = normalizeGoal(goalInput);
  if (!summary) {
    return {
      feasible: false,
      rankScore: 1e9,
      sloChecks: { validationOk: false, p95Ok: false, utilizationOk: false, errorOk: false, instanceCapOk: false, componentCapOk: false },
      complexity: computeComplexity([]),
      goal,
    };
  }

  const validationOk = Boolean(summary.validation?.ok ?? true);
  const p95Ok = summary.p95 <= goal.maxP95Ms;
  const utilizationOk = summary.maxRho <= goal.maxUtilization;
  const errorOk = summary.errorRate <= goal.maxErrorRate;

  const complexity = computeComplexity(summary.nodes ?? [], baseline?.complexity?.componentCount ?? null);
  const instanceCapOk = goal.maxTotalInstances === null || complexity.totalInstances <= goal.maxTotalInstances;
  const componentCapOk = goal.maxAddedComponents === null || complexity.addedComponents <= goal.maxAddedComponents;

  const feasible = validationOk && p95Ok && utilizationOk && errorOk && instanceCapOk && componentCapOk;

  let rankScore;
  if (feasible) {
    // Among feasible candidates, minimize complexity first, then latency tail.
    rankScore = Number((complexity.complexityScore * 10 + (summary.p95 / goal.maxP95Ms) * 5).toFixed(2));
  } else {
    const p95Excess = Math.max(0, (summary.p95 - goal.maxP95Ms) / Math.max(1, goal.maxP95Ms));
    const rhoExcess = Math.max(0, summary.maxRho - goal.maxUtilization);
    const errExcess = Math.max(0, summary.errorRate - goal.maxErrorRate);
    const capPenalty = (instanceCapOk ? 0 : 500) + (componentCapOk ? 0 : 500) + (validationOk ? 0 : 5000);
    rankScore = Number((10000 + capPenalty + errExcess * 4000 + rhoExcess * 2000 + p95Excess * 1000 + complexity.complexityScore).toFixed(2));
  }

  return {
    feasible,
    rankScore,
    sloChecks: { validationOk, p95Ok, utilizationOk, errorOk, instanceCapOk, componentCapOk },
    complexity,
    goal,
  };
}

export function buildSimulationDigest({ summary, validation, goal, baseline = null, webUrl = null, includeRaw = false }) {
  const evaluation = evaluateSimulation(summary, goal, baseline);
  const nodes = summary?.nodes ?? [];
  const topStrainedNodes = [...nodes]
    .filter((n) => n.type !== "client")
    .sort((a, b) => (b.rho ?? 0) - (a.rho ?? 0))
    .slice(0, 5)
    .map((n) => ({
      id: n.id,
      type: n.type,
      label: n.label,
      servers: n.servers,
      rho: Number((n.rho ?? 0).toFixed(3)),
      status: n.status,
      errors: Number((n.errors ?? 0).toFixed(4)),
      latencyMs: Number((n.T ?? 0).toFixed(1)),
    }));

  const bottleneckNode = summary?.bottleneckId ? nodes.find((n) => n.id === summary.bottleneckId) : null;
  const firstBottleneck = bottleneckNode
    ? {
        id: bottleneckNode.id,
        type: bottleneckNode.type,
        label: bottleneckNode.label,
        rho: Number((bottleneckNode.rho ?? 0).toFixed(3)),
        status: bottleneckNode.status,
        errors: Number((bottleneckNode.errors ?? 0).toFixed(4)),
      }
    : null;

  const queues = (summary?.queues ?? []).map((q) => ({
    id: q.id,
    label: q.label,
    state: q.state,
    backlog: Number((q.backlog ?? 0).toFixed(1)),
    overflow: Number((q.overflow ?? 0).toFixed(4)),
  }));

  const digest = {
    status: !validation?.ok ? "invalid" : evaluation.feasible ? "pass" : "fail",
    verdict: summary?.verdict ?? null,
    feasible: evaluation.feasible,
    rankScore: evaluation.rankScore,
    sloChecks: evaluation.sloChecks,
    goal: evaluation.goal,
    metrics: summary
      ? {
          rps: summary.rps,
          peakRps: summary.peakRps,
          throughput: Number((summary.throughput ?? 0).toFixed(1)),
          p50Ms: Number((summary.p50 ?? 0).toFixed(1)),
          p95Ms: Number((summary.p95 ?? 0).toFixed(1)),
          p99Ms: Number((summary.p99 ?? 0).toFixed(1)),
          errorRate: Number((summary.errorRate ?? 0).toFixed(4)),
          maxRho: Number((summary.maxRho ?? 0).toFixed(3)),
          sloMet: summary.sloMet,
        }
      : null,
    complexity: evaluation.complexity,
    firstBottleneck,
    topStrainedNodes,
    queues: queues.length > 0 ? queues : undefined,
    validationErrors: (validation?.errors ?? []).map((e) => ({ code: e.code, message: e.message, repair: e.repair, nodeIds: e.nodeIds })),
    validationWarnings: (validation?.warnings ?? []).map((w) => ({ code: w.code, message: w.message, nodeIds: w.nodeIds })),
    deltaVsBaseline:
      baseline?.metrics && summary
        ? {
            p95MsDelta: Number((summary.p95 - baseline.metrics.p95Ms).toFixed(1)),
            maxRhoDelta: Number((summary.maxRho - baseline.metrics.maxRho).toFixed(3)),
            errorRateDelta: Number((summary.errorRate - baseline.metrics.errorRate).toFixed(4)),
            instancesDelta: evaluation.complexity.totalInstances - baseline.complexity.totalInstances,
            improvedRank: evaluation.rankScore < baseline.rankScore,
          }
        : undefined,
    webUrl: webUrl ?? undefined,
  };

  if (includeRaw && summary) {
    digest.rawSummary = summary;
  }

  return digest;
}
