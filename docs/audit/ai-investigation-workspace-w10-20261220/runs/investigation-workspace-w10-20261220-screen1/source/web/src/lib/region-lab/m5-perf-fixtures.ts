import starterRaw from "../region-lab-starter.json";
import {
  DEFAULT_AUTOSCALE,
  DEFAULT_CIRCUIT_BREAKER,
  DEFAULT_RETRY_BUDGET,
  REGION_LAB_LIMITS,
  type Region,
  type RegionLabEdge,
  type RegionLabNode,
  type RegionLabScenarioV2,
} from "./contract";
import { defaultDns } from "./dns-contract";

export const M5_PERF_PROTOCOL_VERSION = "stage9-m5-perf-a11y-v1";

export const M5_PERF_THRESHOLDS = Object.freeze({
  protocolVersion: M5_PERF_PROTOCOL_VERSION,
  declaredHardware: Object.freeze({
    ramGiB: 8,
    minimumFreeRamMiB: 2048,
    minimumLogicalCpus: 4,
    acPowerRequired: true,
    viewport: Object.freeze({ width: 1440, height: 900 }),
  }),
  representative: Object.freeze({
    fixtureId: "m5-representative-v2",
    expectedNodes: 6,
    expectedEdges: 3,
    dragSteps: 48,
    panSteps: 48,
    frameDeltaP50MaxMs: 20.0,
    frameDeltaP95MaxMs: 33.4,
    inputToPaintP95MaxMs: 40.0,
    maxUndoActionsPerDrag: 1,
    maxSimulationRequestsDuringGesture: 0,
    maxWorkspaceRerendersDuringDrag: 0,
  }),
  maxSupported: Object.freeze({
    fixtureId: "m5-max-36n-120e-v2",
    expectedNodes: REGION_LAB_LIMITS.maxNodes,
    expectedEdges: REGION_LAB_LIMITS.maxEdges,
    dragSteps: 48,
    panSteps: 48,
    frameDeltaP50MaxMs: 25.0,
    frameDeltaP95MaxMs: 50.0,
    inputToPaintP95MaxMs: 60.0,
    maxUndoActionsPerDrag: 1,
    maxSimulationRequestsDuringGesture: 0,
    maxWorkspaceRerendersDuringDrag: 0,
  }),
  a11yViewports: Object.freeze([
    Object.freeze({ name: "desktop-dark", width: 1440, height: 900, theme: "dark" as const }),
    Object.freeze({ name: "desktop-light", width: 1440, height: 900, theme: "light" as const }),
    Object.freeze({ name: "tablet-dark", width: 768, height: 1024, theme: "dark" as const }),
    Object.freeze({ name: "tablet-light", width: 768, height: 1024, theme: "light" as const }),
    Object.freeze({ name: "mobile-dark", width: 390, height: 844, theme: "dark" as const }),
    Object.freeze({ name: "mobile-light", width: 390, height: 844, theme: "light" as const }),
  ]),
  wcagContrastMinRatioAA: 4.5,
});

function cloneStarter(): Record<string, unknown> {
  return JSON.parse(JSON.stringify(starterRaw)) as Record<string, unknown>;
}

/**
 * Representative valid 6-node / 2-edge V2 scenario exercising all 5 Stage 9 V2 extensions
 * (connection pool, circuit breaker, retry budget, autoscale controller, DNS failover).
 */
export function buildRepresentativeV2Fixture(): RegionLabScenarioV2 {
  const base = cloneStarter() as any;
  const profiles = [
    ...base.profiles,
    {
      id: "pool_reference",
      version: 1,
      label: "Connection pool; uncalibrated",
      origin: "custom",
      provenance: "M5 representative V2 fixture; not a production calibration",
      component: "connection_pool",
      properties: {
        maxConnections: 16,
        initialReadyConnections: 8,
        maxWaitingRequests: 64,
        acquireTimeoutMs: 250,
        connectionSetupTime: { kind: "constant", valueMs: 12 },
        idleEvictionMs: null,
      },
    },
  ];
  const nodes: RegionLabNode[] = [
    { id: "us_clients", label: "US clients", type: "client", region: "us-east", x: 60, y: 60 },
    { id: "eu_clients", label: "EU clients", type: "client", region: "eu-west", x: 60, y: 340 },
    { id: "us_app", label: "US app", type: "app", region: "us-east", x: 320, y: 60, profileId: "app_reference", profileVersion: 1, replicas: 2 },
    { id: "eu_app", label: "EU app", type: "app", region: "eu-west", x: 320, y: 340, profileId: "app_reference", profileVersion: 1, replicas: 2 },
    {
      id: "us_pool",
      label: "US DB pool",
      type: "connection_pool",
      region: "us-east",
      x: 580,
      y: 60,
      profileId: "pool_reference",
      profileVersion: 1,
      replicas: 1,
      targetDbNodeId: "primary",
    },
    { id: "primary", label: "Primary DB", type: "db", region: "us-east", x: 840, y: 60, profileId: "db_reference", profileVersion: 1, replicas: 1 },
  ];
  const edges: RegionLabEdge[] = [
    { id: "e_us_pool", from: "us_app", to: "us_pool", operationIds: ["browse", "checkout"], dispatch: "all", weight: 1, mode: "sync" },
    { id: "e_eu_pool", from: "eu_app", to: "us_pool", operationIds: ["browse", "checkout"], dispatch: "all", weight: 1, mode: "sync" },
    { id: "e_pool_db", from: "us_pool", to: "primary", operationIds: ["browse", "checkout"], dispatch: "all", weight: 1, mode: "sync" },
  ];
  const dns = { ...defaultDns(["us-east", "eu-west"]), enabled: true };
  return {
    ...base,
    schemaVersion: 2,
    engineContract: "region-lab-event-v2-draft",
    regions: ["us-east", "eu-west"],
    profiles,
    graph: { nodes, edges },
    extensions: {
      circuitBreakers: [
        {
          ...DEFAULT_CIRCUIT_BREAKER,
          id: "cb_us_pool",
          label: "US pool breaker",
          enabled: true,
          scope: { kind: "edge", edgeId: "e_us_pool", operationIds: ["browse", "checkout"] },
        },
      ],
      retryBudgets: [
        {
          ...DEFAULT_RETRY_BUDGET,
          id: "rb_global",
          label: "Global retry budget",
          enabled: true,
          scope: { kind: "global" },
        },
      ],
      autoscaleControllers: [
        {
          ...DEFAULT_AUTOSCALE,
          id: "as_us_app",
          label: "US app autoscaler",
          targetNodeId: "us_app",
          enabled: true,
        },
      ],
      dnsFailover: dns,
    },
  } as RegionLabScenarioV2;
}

/**
 * Deterministic maximum-supported 36-node / 120-edge valid 3-region V2 scenario fixture
 * (meets REGION_LAB_LIMITS.maxNodes=36, maxEdges=120, 3 active regions, 1 client per region,
 * 1 primary DB, reachable DAG topology, zero self-loops or duplicate edges).
 */
export function buildMaxSupportedV2Fixture(): RegionLabScenarioV2 {
  const rep = buildRepresentativeV2Fixture();
  const regions: Region[] = ["us-east", "eu-west", "ap-south"];

  const nodes: RegionLabNode[] = [];
  const edges: RegionLabEdge[] = [];
  const edgeKeys = new Set<string>();

  const addEdge = (from: string, to: string) => {
    if (from === to) return false;
    const key = `${from}->${to}`;
    if (edgeKeys.has(key) || edges.length >= REGION_LAB_LIMITS.maxEdges) return false;
    edgeKeys.add(key);
    edges.push({
      id: `e_${edges.length + 1}`,
      from,
      to,
      operationIds: ["browse", "checkout"],
      dispatch: "all",
      weight: 1,
      mode: "sync",
    });
    return true;
  };

  // Per region: 1 client + 10 app tiers (11 * 3 = 33 nodes) + 1 aggregator app + 1 connection_pool + 1 primary db = 36 nodes
  const regionY: Record<Region, number> = { "us-east": 60, "eu-west": 420, "ap-south": 780 };
  const tierNodesByRegion: Record<Region, string[]> = { "us-east": [], "eu-west": [], "ap-south": [] };

  for (const r of regions) {
    const baseY = regionY[r];
    const tag = r.replace("-", "_");
    nodes.push({ id: `${tag}_client`, label: `${r.toUpperCase()} clients`, type: "client", region: r, x: 40, y: baseY });
    for (let i = 1; i <= 10; i++) {
      const id = `${tag}_app_${i}`;
      const col = Math.floor((i - 1) / 2);
      const row = (i - 1) % 2;
      nodes.push({
        id,
        label: `${r.toUpperCase()} service ${i}`,
        type: "app",
        region: r,
        x: 280 + col * 240,
        y: baseY + row * 120,
        profileId: "app_reference",
        profileVersion: 1,
        replicas: 2,
      });
      tierNodesByRegion[r].push(id);
    }
  }

  nodes.push({
    id: "us_east_app_11",
    label: "US-EAST aggregator",
    type: "app",
    region: "us-east",
    x: 1480,
    y: 60,
    profileId: "app_reference",
    profileVersion: 1,
    replicas: 2,
  });
  tierNodesByRegion["us-east"].push("us_east_app_11");

  nodes.push({
    id: "us_east_pool",
    label: "Primary DB pool",
    type: "connection_pool",
    region: "us-east",
    x: 1720,
    y: 60,
    profileId: "pool_reference",
    profileVersion: 1,
    replicas: 1,
    targetDbNodeId: "primary",
  });

  nodes.push({
    id: "primary",
    label: "Primary database",
    type: "db",
    region: "us-east",
    x: 1960,
    y: 60,
    profileId: "db_reference",
    profileVersion: 1,
    replicas: 1,
  });

  // 0. Required single sync/all outgoing edge from connection pool to its target primary DB
  addEdge("us_east_pool", "primary");

  // 1. Within each region, build a reachable forward DAG from entry service (index 0) across all services
  for (const r of regions) {
    const list = tierNodesByRegion[r];
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < Math.min(list.length, i + 4); j++) {
        addEdge(list[i], list[j]);
      }
    }
  }

  // 2. Connect tail services in every region to the connection pool
  for (const r of regions) {
    const list = tierNodesByRegion[r];
    addEdge(list[list.length - 1], "us_east_pool");
    addEdge(list[list.length - 2], "us_east_pool");
  }

  // 3. Fill remaining forward DAG edges deterministically across non-client, non-db app nodes to hit exact 120 edges
  const allAppIds = [...tierNodesByRegion["us-east"], ...tierNodesByRegion["eu-west"], ...tierNodesByRegion["ap-south"]];
  for (let i = 0; i < allAppIds.length && edges.length < REGION_LAB_LIMITS.maxEdges; i++) {
    for (let j = i + 4; j < allAppIds.length && edges.length < REGION_LAB_LIMITS.maxEdges; j++) {
      addEdge(allAppIds[i], allAppIds[j]);
    }
  }

  const network: Array<{
    from: Region;
    to: Region;
    oneWayDelay: { kind: "constant"; valueMs: number };
    bandwidthMbps: number;
    provenance: string;
  }> = [];
  for (const from of regions) {
    for (const to of regions) {
      network.push({
        from,
        to,
        oneWayDelay: { kind: "constant", valueMs: from === to ? 0.5 : from === "ap-south" || to === "ap-south" ? 75 : 40 },
        bandwidthMbps: 1000,
        provenance: "M5 max-graph fixture assumption; not measured internet latency",
      });
    }
  }

  const entryByRegion: Record<Region, string> = {
    "us-east": "us_east_app_1",
    "eu-west": "eu_west_app_1",
    "ap-south": "ap_south_app_1",
  };
  const routing = regions.flatMap((originRegion) =>
    (["browse", "checkout"] as const).map((operationId) => ({
      originRegion,
      operationId,
      policy: "explicit" as const,
      primaryEntryNodeId: entryByRegion[originRegion],
      fallbackEntryNodeIds: regions.filter((r) => r !== originRegion).map((r) => entryByRegion[r]),
      detectionMs: 5000,
      switchMs: 1000,
      failbackMs: 10000,
      returnOnRecovery: true,
    })),
  );

  const poolEdgeId = edges.find((e) => e.to === "us_east_pool")?.id ?? edges[0].id;
  const dns = { ...defaultDns(regions), enabled: true };

  return {
    ...rep,
    regions,
    graph: { nodes, edges },
    network,
    routing,
    workload: {
      ...rep.workload,
      regionalShares: [
        { region: "us-east", shareBps: 4000 },
        { region: "eu-west", shareBps: 3500 },
        { region: "ap-south", shareBps: 2500 },
      ],
    },
    extensions: {
      circuitBreakers: [
        {
          ...DEFAULT_CIRCUIT_BREAKER,
          id: "cb_max_pool",
          label: "Max graph pool breaker",
          enabled: true,
          scope: { kind: "edge", edgeId: poolEdgeId, operationIds: ["browse", "checkout"] },
        },
      ],
      retryBudgets: [
        {
          ...DEFAULT_RETRY_BUDGET,
          id: "rb_max_global",
          label: "Global retry budget",
          enabled: true,
          scope: { kind: "global" },
        },
      ],
      autoscaleControllers: [
        {
          ...DEFAULT_AUTOSCALE,
          id: "as_max_us",
          label: "US entry autoscaler",
          targetNodeId: "us_east_app_1",
          enabled: true,
        },
      ],
      dnsFailover: dns,
    },
  } as RegionLabScenarioV2;
}

function relativeLuminance(hex: string): number {
  const clean = hex.replace(/^#/, "").trim();
  const full = clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) throw new Error(`INVALID_HEX_COLOR:${hex}`);
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(full.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Exact W3C WCAG 2.1 contrast ratio between two hex colors (returns >= 1 and <= 21). */
export function wcagContrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return Number(((lighter + 0.05) / (darker + 0.05)).toFixed(2));
}
