import type { DnsConfig } from "@/lib/region-lab/dns-contract";
import { DEFAULT_AUTOSCALE, type AutoscaleDraft } from "@/lib/region-lab/contract";
import {
  BREAKER_COUNTABLE_FAILURES,
  DEFAULT_CIRCUIT_BREAKER,
  DEFAULT_COMPONENT_PROPERTIES,
  DEFAULT_RETRY_BUDGET,
  getRetryBudgetScopeKey,
  hasGraphCycle,
  LEAF_NODE_TYPES,
  M3A_POOL_LIMITS,
  M3B_BREAKER_LIMITS,
  M3C_RETRY_LIMITS,
  OUTAGE_ELIGIBLE_TYPES,
  REGION_LAB_LIMITS,
  RETRY_JITTER_STRATEGIES,
  SCALABLE_NODE_TYPES,
  validateProfileProperties,
  validateRegionLabScenario,
  type Region,
  type RegionLabCircuitBreaker,
  type RegionLabEdge,
  type RegionLabNode,
  type RegionLabNodeType,
  type RegionLabProfile,
  type RegionLabProfileComponent,
  type RegionLabRetryBudget,
  type RegionLabScenario,
  type RegionLabScenarioV2,
  type RetryBudgetScope,
  type ValidationIssue,
} from "@/lib/region-lab/contract";
import {
  computeRegionLanes,
  LANE_GAP,
  LANE_PAD_TOP,
  normalizeRegionalLayout,
  placeNodeInRegionLane,
} from "@/lib/region-lab/layout";

export type SelectionTarget =
  | { kind: "node"; id: string }
  | { kind: "edge"; id: string }
  | { kind: "route"; originRegion: Region; operationId: string }
  | { kind: "region"; region: Region };

export type EditorMode = "select" | "connect_request";

export interface ViewportState {
  x: number;
  y: number;
  k: number;
}

export interface JsonBufferState {
  text: string;
  dirty: boolean;
  parseError: string | null;
  validationErrors: ValidationIssue[];
}

export interface EditorNotice {
  kind: "info" | "warn" | "error";
  code?: string;
  message: string;
}

export interface DeleteImpactReport {
  nodeId: string;
  blocked: boolean;
  blockerReason: string | null;
  affectedEdgeIds: string[];
  affectedRouteKeys: string[];
  affectedReplicaIds: string[];
  affectedOutage: boolean;
}

export interface RegionLabEditorState {
  editVersion: number;
  document: RegionLabScenario;
  jsonBuffer: JsonBufferState;
  history: {
    undoStack: RegionLabScenario[];
    redoStack: RegionLabScenario[];
    maxDepth: number;
  };
  viewState: {
    selection: SelectionTarget | null;
    viewport: ViewportState;
    mode: EditorMode;
    connectFromNodeId: string | null;
    overlays: {
      routingArrows: boolean;
      replicaLinks: boolean;
    };
    activeGesture: {
      nodeId: string;
      x: number;
      y: number;
      hoverRegion: Region | null;
    } | null;
  };
  diagnostics: ValidationIssue[];
  lastNotice: EditorNotice | null;
}

export interface CommandOutcome {
  ok: boolean;
  code: string;
  message: string;
  repairNotes?: string[];
  deleteImpact?: DeleteImpactReport;
}

export type RegionLabCommand =
  | {type:"SET_DNS";config:DnsConfig|null}
  | {type:"ADD_AUTOSCALE"; targetNodeId:string}
  | {type:"UPDATE_AUTOSCALE";id:string;patch:Partial<AutoscaleDraft>}
  | {type:"REMOVE_AUTOSCALE";id:string}
  | { type: "LOAD_SCENARIO"; scenario: RegionLabScenario }
  | { type: "UPGRADE_TO_V2" }
  | {
      type: "ADD_NODE";
      nodeType: RegionLabNodeType;
      region: Region;
      x: number;
      y: number;
      label?: string;
    }
  | { type: "MOVE_NODE_POSITION"; id: string; x: number; y: number }
  | {
      type: "MOVE_NODE_REGION";
      id: string;
      targetRegion: Region;
      x?: number;
      y?: number;
      atomicRepair?: "remove_from_outage";
    }
  | {
      type: "CONNECT_EDGE";
      from: string;
      to: string;
      operationIds?: string[];
      mode?: "sync" | "async";
      dispatch?: "all" | "weighted_one";
      weight?: number;
    }
  | {
      type: "UPDATE_EDGE";
      id: string;
      patch: Partial<Pick<RegionLabEdge, "mode" | "dispatch" | "weight" | "operationIds">>;
    }
  | { type: "DISCONNECT_EDGE"; id: string }
  | { type: "DELETE_NODE"; id: string; repairMode: "check_only" | "atomic_cascade" }
  | { type: "DUPLICATE_NODE"; id: string; offsetX?: number; offsetY?: number }
  | {
      type: "UPDATE_NODE_META";
      id: string;
      patch: { label?: string; replicas?: number; primaryNodeId?: string; targetDbNodeId?: string };
    }
  | {
      type: "UPDATE_PROFILE_PROPERTIES";
      nodeId: string;
      properties: Record<string, unknown>;
      forkPolicy: "this_node" | "all_sharing";
    }
  | {
      type: "UPDATE_SCENARIO_PATCH";
      label?: string;
      updater: (draft: RegionLabScenario) => void;
    }
  | {
      type: "ADD_CIRCUIT_BREAKER";
      edgeId: string;
      operationIds?: string[];
      label?: string;
    }
  | {
      type: "UPDATE_CIRCUIT_BREAKER";
      id: string;
      patch: Partial<Omit<RegionLabCircuitBreaker, "id" | "scope">> & {
        operationIds?: string[];
      };
    }
  | { type: "REMOVE_CIRCUIT_BREAKER"; id: string }
  | {
      type: "ADD_RETRY_BUDGET";
      scope?: RetryBudgetScope;
      label?: string;
    }
  | {
      type: "UPDATE_RETRY_BUDGET";
      id: string;
      patch: Partial<Omit<RegionLabRetryBudget, "id">>;
    }
  | { type: "REMOVE_RETRY_BUDGET"; id: string }
  | { type: "ATTACH_EXTENSION"; extensionKind: string }
  | { type: "SET_JSON_BUFFER_TEXT"; text: string }
  | { type: "APPLY_JSON_BUFFER" }
  | { type: "DISCARD_JSON_BUFFER" }
  | { type: "UNDO" }
  | { type: "REDO" }
  | { type: "SET_SELECTION"; selection: SelectionTarget | null }
  | { type: "SET_VIEWPORT"; viewport: ViewportState }
  | { type: "SET_MODE"; mode: EditorMode }
  | { type: "SET_CONNECT_FROM"; nodeId: string | null }
  | { type: "TOGGLE_OVERLAY"; overlay: "routingArrows" | "replicaLinks" }
  | {
      type: "SET_ACTIVE_GESTURE";
      gesture: RegionLabEditorState["viewState"]["activeGesture"];
    }
  | { type: "CLEAR_NOTICE" };

const MAX_HISTORY = 100;

function clone<T>(v: T): T {
  return structuredClone(v);
}

function clampCoord(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(REGION_LAB_LIMITS.coordMin, Math.min(REGION_LAB_LIMITS.coordMax, Math.round(v)));
}

function makeUniqueId(base: string, existing: Set<string>): string {
  const clean = base.replace(/[^A-Za-z0-9_-]/g, "_").replace(/^[^A-Za-z]/, "n_").slice(0, 56);
  if (!existing.has(clean)) return clean;
  for (let i = 2; i < 1000; i++) {
    const candidate = `${clean}_${i}`.slice(0, 64);
    if (!existing.has(candidate)) return candidate;
  }
  return `${clean}_${Date.now() % 100000}`.slice(0, 64);
}

function collectAllIds(doc: RegionLabScenario): Set<string> {
  const ids = new Set<string>();
  for (const n of doc.graph.nodes) ids.add(n.id);
  for (const e of doc.graph.edges) ids.add(e.id);
  if (doc.outage) ids.add(doc.outage.id);
  if (doc.schemaVersion === 2 && doc.extensions?.circuitBreakers) {
    for (const b of doc.extensions.circuitBreakers) ids.add(b.id);
  }
  if(doc.schemaVersion === 2){for(const a of doc.extensions?.autoscaleControllers ?? [])ids.add(a.id);for(const c of doc.extensions?.dnsFailover?.cohorts ?? [])ids.add(c.id); }
  if (doc.schemaVersion === 2 && doc.extensions?.retryBudgets) {
    for (const rb of doc.extensions.retryBudgets) ids.add(rb.id);
  }
  return ids;
}

function pruneEmptyExtensions(doc: RegionLabScenarioV2): void {
  if (!doc.extensions) return;
  if (doc.extensions.circuitBreakers && doc.extensions.circuitBreakers.length === 0) {
    delete doc.extensions.circuitBreakers;
  }
  if (doc.extensions.retryBudgets && doc.extensions.retryBudgets.length === 0) {
    delete doc.extensions.retryBudgets;
  }
  if (Object.keys(doc.extensions).length === 0) {
    delete doc.extensions;
  }
}

function ensureRegionActive(doc: RegionLabScenario, region: Region, repairNotes: string[]): void {
  if (doc.regions.includes(region)) return;
  const lanesBefore = computeRegionLanes(doc.regions, doc.graph.nodes);
  const targetLane = lanesBefore.find((l) => l.region === region);
  doc.regions.push(region);
  const ids = collectAllIds(doc);
  const clientId = makeUniqueId(`${region.replace("-", "_")}_clients`, ids);
  const maxY = doc.graph.nodes.reduce((m, n) => Math.max(m, n.y), 0);
  const clientY = targetLane ? clampCoord(targetLane.y + LANE_PAD_TOP) : clampCoord(maxY + 200);
  doc.graph.nodes.push({
    id: clientId,
    label: `${region} clients`,
    type: "client",
    region,
    x: 0,
    y: clientY,
  });

  // Add complete directed network links for the newly activated region
  for (const existing of doc.regions) {
    if (!doc.network.some((l) => l.from === region && l.to === existing)) {
      doc.network.push({
        from: region,
        to: existing,
        oneWayDelay: { kind: "constant", valueMs: existing === region ? 0.5 : 60 },
        bandwidthMbps: 1000,
        provenance: "Auto-added uncalibrated default link on region activation",
      });
    }
    if (existing !== region && !doc.network.some((l) => l.from === existing && l.to === region)) {
      doc.network.push({
        from: existing,
        to: region,
        oneWayDelay: { kind: "constant", valueMs: 60 },
        bandwidthMbps: 1000,
        provenance: "Auto-added uncalibrated default link on region activation",
      });
    }
  }

  // Keep existing regionalShares summing to 10000 bps (new region starts at 0 bps; user can allocate)
  if (!doc.workload.regionalShares.some((s) => s.region === region)) {
    doc.workload.regionalShares.push({ region, shareBps: 0 });
  }

  // Add default routing entries pointing to an existing entry node
  const fallbackEntry =
    doc.routing[0]?.primaryEntryNodeId ??
    doc.graph.nodes.find((n) => n.type !== "client")?.id;
  if (fallbackEntry) {
    for (const op of doc.workload.operations) {
      if (!doc.routing.some((r) => r.originRegion === region && r.operationId === op.id)) {
        doc.routing.push({
          originRegion: region,
          operationId: op.id,
          policy: "explicit",
          primaryEntryNodeId: fallbackEntry,
          fallbackEntryNodeIds: [],
          detectionMs: 5000,
          switchMs: 1000,
          failbackMs: 10000,
          returnOnRecovery: true,
        });
      }
    }
  }
  repairNotes.push(`Activated region ${region} with client node, directed network links, and default routing (0 bps share).`);
}

function ensureProfileForComponent(
  doc: RegionLabScenario,
  component: RegionLabProfileComponent,
): { profileId: string; profileVersion: number } | null {
  const existing = doc.profiles.find((p) => p.component === component);
  if (existing) return { profileId: existing.id, profileVersion: existing.version };
  if (doc.profiles.length >= REGION_LAB_LIMITS.maxProfiles) return null;
  const ids = new Set(doc.profiles.map((p) => p.id));
  const id = makeUniqueId(`${component}_custom`, ids);
  const profile: RegionLabProfile = {
    id,
    version: 1,
    label: `Custom ${component}; uncalibrated`,
    origin: "custom",
    provenance: "Region Lab editor default; uncalibrated assumption",
    component,
    properties: clone(DEFAULT_COMPONENT_PROPERTIES[component]),
  };
  (doc.profiles as RegionLabProfile[]).push(profile);
  return { profileId: id, profileVersion: 1 };
}

export function inspectDeleteNodeImpact(doc: RegionLabScenario, id: string): DeleteImpactReport {
  const node = doc.graph.nodes.find((n) => n.id === id);
  if (!node) {
    return {
      nodeId: id,
      blocked: true,
      blockerReason: `Component "${id}" does not exist.`,
      affectedEdgeIds: [],
      affectedRouteKeys: [],
      affectedReplicaIds: [],
      affectedOutage: false,
    };
  }
  if (node.type === "db") {
    return {
      nodeId: id,
      blocked: true,
      blockerReason: "Cannot delete the sole primary database node.",
      affectedEdgeIds: [],
      affectedRouteKeys: [],
      affectedReplicaIds: [],
      affectedOutage: false,
    };
  }
  if (node.type === "client") {
    return {
      nodeId: id,
      blocked: true,
      blockerReason: `Cannot delete the client node of active region "${node.region}".`,
      affectedEdgeIds: [],
      affectedRouteKeys: [],
      affectedReplicaIds: [],
      affectedOutage: false,
    };
  }

  const affectedEdgeIds = doc.graph.edges
    .filter((e) => e.from === id || e.to === id)
    .map((e) => e.id);
  const affectedRoutes = doc.routing.filter(
    (r) => r.primaryEntryNodeId === id || r.fallbackEntryNodeIds.includes(id),
  );
  const affectedRouteKeys = affectedRoutes.map((r) => `${r.originRegion}:${r.operationId}`);
  const affectedReplicaIds = doc.graph.nodes
    .filter((n) => n.type === "replica" && n.primaryNodeId === id)
    .map((n) => n.id);
  const affectedOutage = !!doc.outage?.affectedNodeIds.includes(id);

  // Check if deleting this node leaves any route with zero remaining entry candidates
  const orphanedRoute = affectedRoutes.find(
    (r) => r.primaryEntryNodeId === id && r.fallbackEntryNodeIds.filter((f) => f !== id).length === 0,
  );
  if (orphanedRoute) {
    return {
      nodeId: id,
      blocked: true,
      blockerReason: `Deleting "${id}" would leave route ${orphanedRoute.originRegion}/${orphanedRoute.operationId} with zero entry candidates.`,
      affectedEdgeIds,
      affectedRouteKeys,
      affectedReplicaIds,
      affectedOutage,
    };
  }

  return {
    nodeId: id,
    blocked: false,
    blockerReason: null,
    affectedEdgeIds,
    affectedRouteKeys,
    affectedReplicaIds,
    affectedOutage,
  };
}

export function createInitialEditorState(scenario: RegionLabScenario): RegionLabEditorState {
  const { document: doc, repaired } = normalizeRegionalLayout(clone(scenario));
  const check = validateRegionLabScenario(doc);
  return {
    editVersion: 0,
    document: doc,
    jsonBuffer: {
      text: JSON.stringify(doc, null, 2),
      dirty: false,
      parseError: null,
      validationErrors: [],
    },
    history: {
      undoStack: [],
      redoStack: [],
      maxDepth: MAX_HISTORY,
    },
    viewState: {
      selection: doc.graph.nodes[0] ? { kind: "node", id: doc.graph.nodes[0].id } : null,
      viewport: { x: 40, y: 60, k: 0.9 },
      mode: "select",
      connectFromNodeId: null,
      overlays: {
        routingArrows: true,
        replicaLinks: true,
      },
      activeGesture: null,
    },
    diagnostics: check.errors,
    lastNotice: repaired
      ? {
          kind: "info",
          code: "LAYOUT_REBASED",
          message:
            "Adjusted overlapping visual coordinates so every component sits inside its assigned region lane (numerical model unchanged).",
        }
      : null,
  };
}

/**
 * Resolves A03: Save and Run MUST be hard-blocked whenever the JSON buffer has
 * unapplied edits, syntax errors, or schema/semantic validation errors.
 */
export function getSaveRunBlockReason(state: RegionLabEditorState): string | null {
  if (state.jsonBuffer.parseError) {
    return "Advanced JSON has a syntax error. Fix and apply or discard JSON edits before saving or running.";
  }
  if (state.jsonBuffer.validationErrors.length > 0) {
    return "Advanced JSON has validation errors. Fix and apply or discard JSON edits before saving or running.";
  }
  if (state.jsonBuffer.dirty) {
    return "Pending JSON edits must be applied or discarded before saving or running.";
  }
  if (state.diagnostics.length > 0) {
    return `Draft has ${state.diagnostics.length} validation issue(s): ${state.diagnostics[0].message}`;
  }
  return null;
}

export function canSaveOrRun(state: RegionLabEditorState): boolean {
  return getSaveRunBlockReason(state) === null;
}

function hasPendingJsonBuffer(buf: JsonBufferState): boolean {
  return buf.dirty || buf.parseError !== null || buf.validationErrors.length > 0;
}

function commitDocument(
  state: RegionLabEditorState,
  rawNextDoc: RegionLabScenario,
  notice: EditorNotice | null,
  nextSelection?: SelectionTarget | null,
): RegionLabEditorState {
  const nextDoc = normalizeRegionalLayout(rawNextDoc).document;
  const undoStack = [...state.history.undoStack, clone(state.document)].slice(-state.history.maxDepth);
  const check = validateRegionLabScenario(nextDoc);
  const selection = pruneSelection(nextDoc, nextSelection === undefined ? state.viewState.selection : nextSelection);
  return {
    ...state,
    editVersion: state.editVersion + 1,
    document: nextDoc,
    jsonBuffer: hasPendingJsonBuffer(state.jsonBuffer)
      ? state.jsonBuffer
      : {
          text: JSON.stringify(nextDoc, null, 2),
          dirty: false,
          parseError: null,
          validationErrors: [],
        },
    history: {
      ...state.history,
      undoStack,
      redoStack: [],
    },
    viewState: {
      ...state.viewState,
      selection,
      activeGesture: null,
    },
    diagnostics: check.errors,
    lastNotice: notice,
  };
}

function pruneSelection(doc: RegionLabScenario, sel: SelectionTarget | null): SelectionTarget | null {
  if (!sel) return null;
  if (sel.kind === "node") return doc.graph.nodes.some((n) => n.id === sel.id) ? sel : null;
  if (sel.kind === "edge") return doc.graph.edges.some((e) => e.id === sel.id) ? sel : null;
  if (sel.kind === "region") return doc.regions.includes(sel.region) ? sel : null;
  if (sel.kind === "route") {
    return doc.routing.some((r) => r.originRegion === sel.originRegion && r.operationId === sel.operationId)
      ? sel
      : null;
  }
  return null;
}

function reject(
  state: RegionLabEditorState,
  code: string,
  message: string,
  deleteImpact?: DeleteImpactReport,
): { state: RegionLabEditorState; outcome: CommandOutcome } {
  return {
    state: {
      ...state,
      viewState: { ...state.viewState, activeGesture: null },
      lastNotice: { kind: "error", code, message },
    },
    outcome: { ok: false, code, message, deleteImpact },
  };
}

export function applyRegionLabCommand(
  state: RegionLabEditorState,
  cmd: RegionLabCommand,
): { state: RegionLabEditorState; outcome: CommandOutcome } {
  switch (cmd.type) {
    case "LOAD_SCENARIO": {
      const next = createInitialEditorState(cmd.scenario);
      return {
        state: { ...next, viewState: { ...next.viewState, viewport: state.viewState.viewport } },
        outcome: { ok: true, code: "OK", message: "Scenario loaded." },
      };
    }

    case "UPGRADE_TO_V2": {
      if (state.document.schemaVersion === 2) {
        return {
          state,
          outcome: { ok: true, code: "NOOP", message: "Draft is already on schemaVersion 2." },
        };
      }
      const upgraded: RegionLabScenarioV2 = {
        ...clone(state.document),
        schemaVersion: 2,
        engineContract: "region-lab-event-v2-draft",
      };
      const msg =
        "Upgraded draft to schemaVersion 2 (region-lab-event-v2-draft). M3a connection pools, M3b circuit breakers, and M3c shared retry budgets and M3d modeled autoscaling are now available; M3e DNS remains disabled.";
      return {
        state: commitDocument(state, upgraded, { kind: "info", code: "UPGRADED_TO_V2", message: msg }),
        outcome: { ok: true, code: "UPGRADED_TO_V2", message: msg },
      };
    }

    case "ADD_CIRCUIT_BREAKER": {
      if (state.document.schemaVersion !== 2) {
        return reject(
          state,
          "V1_EXTENSIONS_FORBIDDEN",
          "Circuit breakers require schemaVersion 2. Upgrade the draft to V2 first.",
        );
      }
      const existing = state.document.extensions?.circuitBreakers ?? [];
      if (existing.length >= M3B_BREAKER_LIMITS.maxBreakers) {
        return reject(
          state,
          "BREAKER_MAX_COUNT_EXCEEDED",
          `Cannot add more than ${M3B_BREAKER_LIMITS.maxBreakers} circuit breakers per scenario.`,
        );
      }
      const edge = state.document.graph.edges.find((e) => e.id === cmd.edgeId);
      if (!edge) {
        return reject(state, "BREAKER_UNKNOWN_EDGE", `Connection "${cmd.edgeId}" does not exist.`);
      }
      if (edge.mode !== "sync") {
        return reject(
          state,
          "BREAKER_ASYNC_EDGE_FORBIDDEN",
          `Circuit breakers can only attach to synchronous edges ("${edge.id}" is async).`,
        );
      }
      const fromNode = state.document.graph.nodes.find((n) => n.id === edge.from);
      const toNode = state.document.graph.nodes.find((n) => n.id === edge.to);
      if (fromNode?.type === "queue" && toNode?.type === "worker") {
        return reject(
          state,
          "BREAKER_QUEUE_WORKER_FORBIDDEN",
          `Circuit breakers cannot attach to queue->worker edge "${edge.id}".`,
        );
      }
      const alreadyCovered = new Set(
        existing
          .filter((b) => b.scope.edgeId === edge.id)
          .flatMap((b) => b.scope.operationIds),
      );
      const operationIds =
        cmd.operationIds && cmd.operationIds.length > 0
          ? cmd.operationIds
          : edge.operationIds.filter((op) => !alreadyCovered.has(op));
      if (operationIds.length === 0) {
        return reject(
          state,
          "BREAKER_OVERLAPPING_SCOPE",
          `All operations on edge "${edge.id}" are already covered by a circuit breaker.`,
        );
      }
      if (new Set(operationIds).size !== operationIds.length) {
        return reject(
          state,
          "BREAKER_DUPLICATE_OPERATION",
          "Circuit breaker scope.operationIds must be unique.",
        );
      }
      for (const op of operationIds) {
        if (!edge.operationIds.includes(op)) {
          return reject(
            state,
            "BREAKER_UNKNOWN_OPERATION",
            `Operation "${op}" is not carried by edge "${edge.id}".`,
          );
        }
        if (alreadyCovered.has(op)) {
          return reject(
            state,
            "BREAKER_OVERLAPPING_SCOPE",
            `Edge "${edge.id}" operation "${op}" is already covered by another circuit breaker.`,
          );
        }
      }
      const next = clone(state.document);
      const ids = collectAllIds(next);
      const breakerId = makeUniqueId(`cb_${edge.id}`, ids);
      const label = (cmd.label?.trim() || `${edge.from} → ${edge.to} breaker`).slice(0, 80);
      const breaker: RegionLabCircuitBreaker = {
        ...clone(DEFAULT_CIRCUIT_BREAKER),
        id: breakerId,
        label,
        scope: {
          kind: "edge",
          edgeId: edge.id,
          operationIds: [...operationIds],
        },
      };
      next.extensions = {
        ...next.extensions,
        circuitBreakers: [...(next.extensions?.circuitBreakers ?? []), breaker],
      };
      const msg = `Attached circuit breaker "${breaker.id}" to edge "${edge.id}".`;
      return {
        state: commitDocument(state, next, { kind: "info", message: msg }),
        outcome: { ok: true, code: "OK", message: msg },
      };
    }

    case "UPDATE_CIRCUIT_BREAKER": {
      if (state.document.schemaVersion !== 2) {
        return reject(state, "V1_EXTENSIONS_FORBIDDEN", "Circuit breakers require schemaVersion 2.");
      }
      const breakers = state.document.extensions?.circuitBreakers ?? [];
      const idx = breakers.findIndex((b) => b.id === cmd.id);
      if (idx < 0) {
        return reject(state, "BREAKER_NOT_FOUND", `Circuit breaker "${cmd.id}" not found.`);
      }
      const next = clone(state.document);
      const list = next.extensions!.circuitBreakers!;
      const b = list[idx];
      const edge = next.graph.edges.find((e) => e.id === b.scope.edgeId);
      if (!edge) {
        return reject(state, "BREAKER_UNKNOWN_EDGE", `Edge "${b.scope.edgeId}" not found.`);
      }
      const p = cmd.patch;
      if (p.label !== undefined) {
        const trimmed = p.label.trim();
        if (!trimmed || trimmed.length > 80) {
          return reject(state, "INVALID_LABEL", "Breaker label must be 1 to 80 characters.");
        }
        b.label = trimmed;
      }
      if (p.enabled !== undefined) b.enabled = p.enabled;
      if (p.windowMs !== undefined) {
        if (
          !Number.isInteger(p.windowMs) ||
          p.windowMs < M3B_BREAKER_LIMITS.minWindowMs ||
          p.windowMs > M3B_BREAKER_LIMITS.maxWindowMs
        ) {
          return reject(
            state,
            "BREAKER_INVALID_BOUNDS",
            `windowMs must be an integer between ${M3B_BREAKER_LIMITS.minWindowMs} and ${M3B_BREAKER_LIMITS.maxWindowMs}.`,
          );
        }
        b.windowMs = p.windowMs;
      }
      if (p.minimumSamples !== undefined) {
        if (
          !Number.isInteger(p.minimumSamples) ||
          p.minimumSamples < M3B_BREAKER_LIMITS.minSamples ||
          p.minimumSamples > M3B_BREAKER_LIMITS.maxSamples
        ) {
          return reject(
            state,
            "BREAKER_INVALID_BOUNDS",
            `minimumSamples must be an integer between ${M3B_BREAKER_LIMITS.minSamples} and ${M3B_BREAKER_LIMITS.maxSamples}.`,
          );
        }
        b.minimumSamples = p.minimumSamples;
      }
      if (p.failureRateThreshold !== undefined) {
        if (
          !Number.isFinite(p.failureRateThreshold) ||
          p.failureRateThreshold < M3B_BREAKER_LIMITS.minFailureRateThreshold ||
          p.failureRateThreshold > M3B_BREAKER_LIMITS.maxFailureRateThreshold
        ) {
          return reject(
            state,
            "BREAKER_INVALID_BOUNDS",
            `failureRateThreshold must be between ${M3B_BREAKER_LIMITS.minFailureRateThreshold} and ${M3B_BREAKER_LIMITS.maxFailureRateThreshold}.`,
          );
        }
        b.failureRateThreshold = p.failureRateThreshold;
      }
      if (p.openDurationMs !== undefined) {
        if (
          !Number.isInteger(p.openDurationMs) ||
          p.openDurationMs < M3B_BREAKER_LIMITS.minOpenDurationMs ||
          p.openDurationMs > M3B_BREAKER_LIMITS.maxOpenDurationMs
        ) {
          return reject(
            state,
            "BREAKER_INVALID_BOUNDS",
            `openDurationMs must be an integer between ${M3B_BREAKER_LIMITS.minOpenDurationMs} and ${M3B_BREAKER_LIMITS.maxOpenDurationMs}.`,
          );
        }
        b.openDurationMs = p.openDurationMs;
      }
      const nextMaxProbes = p.halfOpenMaxProbes ?? b.halfOpenMaxProbes;
      const nextSuccesses = p.halfOpenSuccessesToClose ?? b.halfOpenSuccessesToClose;
      if (
        !Number.isInteger(nextMaxProbes) ||
        nextMaxProbes < M3B_BREAKER_LIMITS.minHalfOpenMaxProbes ||
        nextMaxProbes > M3B_BREAKER_LIMITS.maxHalfOpenMaxProbes
      ) {
        return reject(
          state,
          "BREAKER_INVALID_BOUNDS",
          `halfOpenMaxProbes must be an integer between ${M3B_BREAKER_LIMITS.minHalfOpenMaxProbes} and ${M3B_BREAKER_LIMITS.maxHalfOpenMaxProbes}.`,
        );
      }
      if (
        !Number.isInteger(nextSuccesses) ||
        nextSuccesses < M3B_BREAKER_LIMITS.minHalfOpenMaxProbes ||
        nextSuccesses > nextMaxProbes
      ) {
        return reject(
          state,
          "BREAKER_PROBE_BOUNDS",
          "halfOpenSuccessesToClose must be an integer between 1 and halfOpenMaxProbes.",
        );
      }
      b.halfOpenMaxProbes = nextMaxProbes;
      b.halfOpenSuccessesToClose = nextSuccesses;

      if (p.countedFailures !== undefined) {
        if (p.countedFailures.length === 0) {
          return reject(
            state,
            "BREAKER_INVALID_FAILURE_REASON",
            "Select at least one failure reason for countedFailures.",
          );
        }
        if (p.countedFailures.includes("CIRCUIT_OPEN")) {
          return reject(
            state,
            "BREAKER_SELF_COUNT_FORBIDDEN",
            "CIRCUIT_OPEN cannot be included in countedFailures.",
          );
        }
        const allowed = new Set<string>(BREAKER_COUNTABLE_FAILURES);
        if (p.countedFailures.some((r) => !allowed.has(r))) {
          return reject(
            state,
            "BREAKER_INVALID_FAILURE_REASON",
            "countedFailures contains an unsupported failure reason.",
          );
        }
        b.countedFailures = Array.from(new Set(p.countedFailures));
      }

      if (p.operationIds !== undefined) {
        if (p.operationIds.length === 0) {
          return reject(
            state,
            "BREAKER_UNKNOWN_OPERATION",
            "Circuit breaker must cover at least one operation on the edge.",
          );
        }
        if (new Set(p.operationIds).size !== p.operationIds.length) {
          return reject(
            state,
            "BREAKER_DUPLICATE_OPERATION",
            "Circuit breaker operationIds must be unique.",
          );
        }
        const otherCovered = new Set(
          list
            .filter((o) => o.id !== b.id && o.scope.edgeId === b.scope.edgeId)
            .flatMap((o) => o.scope.operationIds),
        );
        for (const op of p.operationIds) {
          if (!edge.operationIds.includes(op)) {
            return reject(
              state,
              "BREAKER_UNKNOWN_OPERATION",
              `Operation "${op}" is not carried by edge "${edge.id}".`,
            );
          }
          if (otherCovered.has(op)) {
            return reject(
              state,
              "BREAKER_OVERLAPPING_SCOPE",
              `Operation "${op}" on edge "${edge.id}" is already covered by another circuit breaker.`,
            );
          }
        }
        b.scope.operationIds = [...p.operationIds];
      }

      return {
        state: commitDocument(state, next, { kind: "info", message: `Updated circuit breaker "${b.id}".` }),
        outcome: { ok: true, code: "OK", message: `Updated circuit breaker "${b.id}".` },
      };
    }

    case "REMOVE_CIRCUIT_BREAKER": {
      if (state.document.schemaVersion !== 2) {
        return reject(state, "V1_EXTENSIONS_FORBIDDEN", "Circuit breakers require schemaVersion 2.");
      }
      const existing = state.document.extensions?.circuitBreakers ?? [];
      if (!existing.some((b) => b.id === cmd.id)) {
        return reject(state, "BREAKER_NOT_FOUND", `Circuit breaker "${cmd.id}" not found.`);
      }
      const next = clone(state.document);
      next.extensions!.circuitBreakers = existing.filter((b) => b.id !== cmd.id);
      pruneEmptyExtensions(next);
      return {
        state: commitDocument(state, next, { kind: "info", message: `Removed circuit breaker "${cmd.id}".` }),
        outcome: { ok: true, code: "OK", message: `Removed circuit breaker "${cmd.id}".` },
      };
    }

    case "SET_DNS": {
      if(state.document.schemaVersion!==2)return reject(state,"V1_EXTENSIONS_FORBIDDEN","Upgrade this draft to V2 first.");
      const next=clone(state.document);next.extensions={...next.extensions,dnsFailover:clone(cmd.config)};const check=validateRegionLabScenario(next);if(!check.ok)return reject(state,check.errors[0].code,check.errors[0].message);
      return {state:commitDocument(state,next,{kind:"info",message:"DNS resolver policy updated."}),outcome:{ok:true,code:"OK",message:"DNS resolver policy updated."}};
    }
    case "ADD_AUTOSCALE":
    case "UPDATE_AUTOSCALE":
    case "REMOVE_AUTOSCALE": {
      if(state.document.schemaVersion !== 2)return reject(state,"V1_EXTENSIONS_FORBIDDEN","Upgrade this draft to V2 first.");
      const next=clone(state.document),list=next.extensions?.autoscaleControllers ?? [];
      if(cmd.type === "ADD_AUTOSCALE") {const n=next.graph.nodes.find(n=>n.id===cmd.targetNodeId);if(!n || n.type === "client")return reject(state,"AUTOSCALE_TARGET_NOT_SCALABLE","Choose a deployment.");const a:AutoscaleDraft={...clone(DEFAULT_AUTOSCALE),id:makeUniqueId("as_"+n.id,collectAllIds(next)),targetNodeId:n.id,minReplicas:Math.min(1,n.replicas),maxReplicas:Math.max(10,n.replicas)};list.push(a);}
      else {const i=list.findIndex(a=>a.id===cmd.id);if(i<0)return reject(state,"AUTOSCALE_NOT_FOUND","Controller not found.");if(cmd.type === "REMOVE_AUTOSCALE")list.splice(i,1);else list[i]={...list[i],...cmd.patch,id:list[i].id};}
      next.extensions={...next.extensions,autoscaleControllers:list};const check=validateRegionLabScenario(next);if(!check.ok)return reject(state,check.errors[0].code,check.errors[0].message);
      return {state:commitDocument(state,next,{kind:"info",message:"Autoscaling controller updated."}),outcome:{ok:true,code:"OK",message:"Autoscaling controller updated."}};
    }
    case "ADD_RETRY_BUDGET": {
      if (state.document.schemaVersion !== 2) {
        return reject(
          state,
          "V1_EXTENSIONS_FORBIDDEN",
          "Shared retry budgets require schemaVersion 2. Upgrade the draft to V2 first.",
        );
      }
      const existing = state.document.extensions?.retryBudgets ?? [];
      if (existing.length >= M3C_RETRY_LIMITS.maxBudgets) {
        return reject(
          state,
          "RETRY_MAX_COUNT_EXCEEDED",
          `Cannot add more than ${M3C_RETRY_LIMITS.maxBudgets} retry budgets per scenario.`,
        );
      }
      const usedScopes = new Set(existing.map((rb) => getRetryBudgetScopeKey(rb.scope)));
      let scope: RetryBudgetScope | undefined = cmd.scope;
      if (!scope) {
        const candidates: RetryBudgetScope[] = [
          { kind: "global" },
          ...state.document.regions.map((region) => ({ kind: "region" as const, region })),
          ...state.document.workload.operations.map((op) => ({
            kind: "operation" as const,
            operationId: op.id,
          })),
        ];
        scope = candidates.find((c) => !usedScopes.has(getRetryBudgetScopeKey(c)));
        if (!scope) {
          return reject(
            state,
            "RETRY_DUPLICATE_SCOPE",
            "Every available global, region, and operation scope already has a retry budget.",
          );
        }
      }
      if (scope.kind === "region" && !state.document.regions.includes(scope.region)) {
        return reject(
          state,
          "RETRY_INACTIVE_REGION",
          `Region "${scope.region}" is not active in this scenario.`,
        );
      }
      if (
        scope.kind === "operation" &&
        !state.document.workload.operations.some((op) => op.id === scope.operationId)
      ) {
        return reject(
          state,
          "RETRY_UNKNOWN_OPERATION",
          `Operation "${scope.operationId}" does not exist in this scenario.`,
        );
      }
      const scopeKey = getRetryBudgetScopeKey(scope);
      if (usedScopes.has(scopeKey)) {
        return reject(
          state,
          "RETRY_DUPLICATE_SCOPE",
          `A retry budget already exists for scope "${scopeKey}".`,
        );
      }
      const next = clone(state.document);
      const ids = collectAllIds(next);
      const scopeSlug =
        scope.kind === "global"
          ? "global"
          : scope.kind === "region"
            ? scope.region.replace("-", "_")
            : scope.operationId;
      const budgetId = makeUniqueId(`rb_${scopeSlug}`, ids);
      const defaultLabel =
        scope.kind === "global"
          ? "Global retry budget"
          : scope.kind === "region"
            ? `${scope.region} retry budget`
            : `${scope.operationId} retry budget`;
      const label = (cmd.label?.trim() || defaultLabel).slice(0, 80);
      const budget: RegionLabRetryBudget = {
        ...clone(DEFAULT_RETRY_BUDGET),
        id: budgetId,
        label,
        scope: clone(scope),
      };
      next.extensions = {
        ...next.extensions,
        retryBudgets: [...(next.extensions?.retryBudgets ?? []), budget],
      };
      const msg = `Added retry budget "${budget.id}" (${scopeKey}).`;
      return {
        state: commitDocument(state, next, { kind: "info", message: msg }),
        outcome: { ok: true, code: "OK", message: msg },
      };
    }

    case "UPDATE_RETRY_BUDGET": {
      if (state.document.schemaVersion !== 2) {
        return reject(state, "V1_EXTENSIONS_FORBIDDEN", "Shared retry budgets require schemaVersion 2.");
      }
      const budgets = state.document.extensions?.retryBudgets ?? [];
      const idx = budgets.findIndex((rb) => rb.id === cmd.id);
      if (idx < 0) {
        return reject(state, "RETRY_NOT_FOUND", `Retry budget "${cmd.id}" not found.`);
      }
      const next = clone(state.document);
      const list = next.extensions!.retryBudgets!;
      const rb = list[idx];
      const p = cmd.patch;

      if (p.label !== undefined) {
        const trimmed = p.label.trim();
        if (!trimmed || trimmed.length > 80) {
          return reject(state, "INVALID_LABEL", "Retry budget label must be 1 to 80 characters.");
        }
        rb.label = trimmed;
      }
      if (p.enabled !== undefined) rb.enabled = p.enabled;
      if (p.scope !== undefined) {
        if (p.scope.kind === "region" && !next.regions.includes(p.scope.region)) {
          return reject(
            state,
            "RETRY_INACTIVE_REGION",
            `Region "${p.scope.region}" is not active in this scenario.`,
          );
        }
        if (p.scope.kind === "operation") {
          const targetOpId = p.scope.operationId;
          if (!next.workload.operations.some((op) => op.id === targetOpId)) {
            return reject(
              state,
              "RETRY_UNKNOWN_OPERATION",
              `Operation "${targetOpId}" does not exist in this scenario.`,
            );
          }
        }
        const nextScopeKey = getRetryBudgetScopeKey(p.scope);
        const dup = list.some(
          (other, otherIdx) => otherIdx !== idx && getRetryBudgetScopeKey(other.scope) === nextScopeKey,
        );
        if (dup) {
          return reject(
            state,
            "RETRY_DUPLICATE_SCOPE",
            `Another retry budget already targets scope "${nextScopeKey}".`,
          );
        }
        rb.scope = clone(p.scope);
      }
      if (p.maxRetryRatio !== undefined) {
        if (
          !Number.isFinite(p.maxRetryRatio) ||
          p.maxRetryRatio < M3C_RETRY_LIMITS.minMaxRetryRatio ||
          p.maxRetryRatio > M3C_RETRY_LIMITS.maxMaxRetryRatio
        ) {
          return reject(
            state,
            "RETRY_INVALID_BOUNDS",
            `maxRetryRatio must be between ${M3C_RETRY_LIMITS.minMaxRetryRatio} and ${M3C_RETRY_LIMITS.maxMaxRetryRatio}.`,
          );
        }
        rb.maxRetryRatio = p.maxRetryRatio;
      }
      const nextBurst = p.burstAllowance ?? rb.burstAllowance;
      const nextInitial = p.initialTokens ?? rb.initialTokens;
      if (
        !Number.isFinite(nextBurst) ||
        nextBurst < M3C_RETRY_LIMITS.minBurstAllowance ||
        nextBurst > M3C_RETRY_LIMITS.maxBurstAllowance
      ) {
        return reject(
          state,
          "RETRY_INVALID_BOUNDS",
          `burstAllowance must be between ${M3C_RETRY_LIMITS.minBurstAllowance} and ${M3C_RETRY_LIMITS.maxBurstAllowance}.`,
        );
      }
      if (
        !Number.isFinite(nextInitial) ||
        nextInitial < M3C_RETRY_LIMITS.minBurstAllowance ||
        nextInitial > M3C_RETRY_LIMITS.maxBurstAllowance
      ) {
        return reject(
          state,
          "RETRY_INVALID_BOUNDS",
          `initialTokens must be between ${M3C_RETRY_LIMITS.minBurstAllowance} and ${M3C_RETRY_LIMITS.maxBurstAllowance}.`,
        );
      }
      if (nextInitial > nextBurst) {
        return reject(
          state,
          "RETRY_INITIAL_EXCEEDS_BURST",
          "initialTokens cannot exceed burstAllowance.",
        );
      }
      rb.burstAllowance = nextBurst;
      rb.initialTokens = nextInitial;

      if (p.minRetriesPerSecond !== undefined) {
        if (
          !Number.isFinite(p.minRetriesPerSecond) ||
          p.minRetriesPerSecond < M3C_RETRY_LIMITS.minRetriesPerSecond ||
          p.minRetriesPerSecond > M3C_RETRY_LIMITS.maxRetriesPerSecond
        ) {
          return reject(
            state,
            "RETRY_INVALID_BOUNDS",
            `minRetriesPerSecond must be between ${M3C_RETRY_LIMITS.minRetriesPerSecond} and ${M3C_RETRY_LIMITS.maxRetriesPerSecond}.`,
          );
        }
        rb.minRetriesPerSecond = p.minRetriesPerSecond;
      }
      if (p.jitterStrategy !== undefined) {
        if (!RETRY_JITTER_STRATEGIES.includes(p.jitterStrategy)) {
          return reject(
            state,
            "RETRY_INVALID_JITTER",
            `Unsupported jitterStrategy "${String(p.jitterStrategy)}".`,
          );
        }
        rb.jitterStrategy = p.jitterStrategy;
      }

      return {
        state: commitDocument(state, next, { kind: "info", message: `Updated retry budget "${rb.id}".` }),
        outcome: { ok: true, code: "OK", message: `Updated retry budget "${rb.id}".` },
      };
    }

    case "REMOVE_RETRY_BUDGET": {
      if (state.document.schemaVersion !== 2) {
        return reject(state, "V1_EXTENSIONS_FORBIDDEN", "Shared retry budgets require schemaVersion 2.");
      }
      const existing = state.document.extensions?.retryBudgets ?? [];
      if (!existing.some((rb) => rb.id === cmd.id)) {
        return reject(state, "RETRY_NOT_FOUND", `Retry budget "${cmd.id}" not found.`);
      }
      const next = clone(state.document);
      next.extensions!.retryBudgets = existing.filter((rb) => rb.id !== cmd.id);
      pruneEmptyExtensions(next);
      return {
        state: commitDocument(state, next, { kind: "info", message: `Removed retry budget "${cmd.id}".` }),
        outcome: { ok: true, code: "OK", message: `Removed retry budget "${cmd.id}".` },
      };
    }

    case "ATTACH_EXTENSION":
      return reject(
        state,
        "EXTENSION_NOT_IMPLEMENTED",
        `Extension "${cmd.extensionKind}" is unavailable until M3 numerical implementation and validation.`,
      );

    case "ADD_NODE": {
      if (cmd.nodeType === "connection_pool") {
        if (state.document.schemaVersion !== 2) {
          return reject(
            state,
            "V1_POOL_NODE_FORBIDDEN",
            "Connection pool nodes require schemaVersion 2. Upgrade the draft to V2 first.",
          );
        }
        const existingPools = state.document.graph.nodes.filter((n) => n.type === "connection_pool").length;
        if (existingPools >= M3A_POOL_LIMITS.maxPools) {
          return reject(
            state,
            "POOL_MAX_COUNT_EXCEEDED",
            `Cannot add more than ${M3A_POOL_LIMITS.maxPools} connection pools per scenario.`,
          );
        }
      }
      if (state.document.graph.nodes.length >= REGION_LAB_LIMITS.maxNodes) {
        return reject(
          state,
          "NODE_LIMIT_EXCEEDED",
          `Cannot add more than ${REGION_LAB_LIMITS.maxNodes} components.`,
        );
      }
      if (cmd.nodeType === "db") {
        return reject(state, "SINGLETON_DB", "Region Lab supports exactly one primary database node.");
      }
      if (cmd.nodeType === "client" && state.document.graph.nodes.some((n) => n.type === "client" && n.region === cmd.region)) {
        return reject(state, "SINGLETON_CLIENT", `Region "${cmd.region}" already has a client node.`);
      }
      const next = clone(state.document);
      const repairNotes: string[] = [];
      ensureRegionActive(next, cmd.region, repairNotes);
      if (cmd.nodeType === "client") {
        // ensureRegionActive already added the region's client node if inactive
        const addedClient = next.graph.nodes.find((n) => n.type === "client" && n.region === cmd.region)!;
        return {
          state: commitDocument(state, next, { kind: "info", message: repairNotes.join(" ") || `Added client in ${cmd.region}.` }, { kind: "node", id: addedClient.id }),
          outcome: { ok: true, code: "OK", message: `Added client in ${cmd.region}.`, repairNotes },
        };
      }
      if (next.graph.nodes.length >= REGION_LAB_LIMITS.maxNodes) {
        return reject(state, "NODE_LIMIT_EXCEEDED", `Activating "${cmd.region}" exceeds the ${REGION_LAB_LIMITS.maxNodes}-node limit.`);
      }
      if (cmd.nodeType === "connection_pool" && next.graph.edges.length >= REGION_LAB_LIMITS.maxEdges) {
        return reject(state, "EDGE_LIMIT_EXCEEDED", `Adding a connection pool requires 1 outgoing edge to the primary DB (max ${REGION_LAB_LIMITS.maxEdges}).`);
      }
      const profRef = ensureProfileForComponent(next, cmd.nodeType);
      if (!profRef) {
        return reject(state, "PROFILE_LIMIT_EXCEEDED", `Cannot exceed ${REGION_LAB_LIMITS.maxProfiles} profiles.`);
      }
      const ids = collectAllIds(next);
      const regionPrefix = cmd.region.split("-")[0];
      const newId = makeUniqueId(`${regionPrefix}_${cmd.nodeType}`, ids);
      const label = (
        cmd.label?.trim() ||
        (cmd.nodeType === "connection_pool"
          ? `${cmd.region.toUpperCase()} DB Pool`
          : `${cmd.region.toUpperCase()} ${cmd.nodeType}`)
      ).slice(0, 80);
      const placed = placeNodeInRegionLane(next, cmd.region, undefined, cmd.x, cmd.y);
      const x = clampCoord(placed.x);
      const y = clampCoord(placed.y);

      if (cmd.nodeType === "connection_pool") {
        const primary = next.graph.nodes.find((n) => n.type === "db");
        if (!primary) return reject(state, "PRIMARY_DB_REQUIRED", "A primary db is required before adding a connection pool.");
        (next.graph.nodes as RegionLabNode[]).push({
          id: newId,
          type: "connection_pool",
          label,
          region: cmd.region,
          x,
          y,
          targetDbNodeId: primary.id,
          profileId: profRef.profileId,
          profileVersion: profRef.profileVersion,
          replicas: 1,
        });
        ids.add(newId);
        const edgeId = makeUniqueId(`${newId}_to_${primary.id}`, ids);
        next.graph.edges.push({
          id: edgeId,
          from: newId,
          to: primary.id,
          operationIds: next.workload.operations.map((o) => o.id),
          mode: "sync",
          dispatch: "all",
          weight: 1,
        });
        repairNotes.push(`Bound pool to primary DB "${primary.id}" via sync/all edge "${edgeId}". Connect an upstream caller (e.g., app or worker) to route DB queries through this pool.`);
      } else if (cmd.nodeType === "replica") {
        const primary = next.graph.nodes.find((n) => n.type === "db");
        if (!primary) return reject(state, "PRIMARY_DB_REQUIRED", "A primary db is required before adding a replica.");
        next.graph.nodes.push({
          id: newId,
          type: "replica",
          label,
          region: cmd.region,
          x,
          y,
          primaryNodeId: primary.id,
          profileId: profRef.profileId,
          profileVersion: profRef.profileVersion,
          replicas: 1,
        });
      } else if (SCALABLE_NODE_TYPES.has(cmd.nodeType)) {
        next.graph.nodes.push({
          id: newId,
          type: cmd.nodeType as "cdn" | "lb" | "gateway" | "app" | "worker" | "cache",
          label,
          region: cmd.region,
          x,
          y,
          profileId: profRef.profileId,
          profileVersion: profRef.profileVersion,
          replicas: 1,
        });
      } else {
        next.graph.nodes.push({
          id: newId,
          type: cmd.nodeType as "db" | "queue" | "storage" | "external",
          label,
          region: cmd.region,
          x,
          y,
          profileId: profRef.profileId,
          profileVersion: profRef.profileVersion,
          replicas: 1,
        });
      }
      const msg = repairNotes.length
        ? `Added ${label} (${newId}). ${repairNotes.join(" ")}`
        : `Added ${label} (${newId}).`;
      return {
        state: commitDocument(state, next, { kind: "info", message: msg }, { kind: "node", id: newId }),
        outcome: { ok: true, code: "OK", message: msg, repairNotes },
      };
    }

    case "MOVE_NODE_POSITION": {
      const idx = state.document.graph.nodes.findIndex((n) => n.id === cmd.id);
      if (idx < 0) return reject(state, "NODE_NOT_FOUND", `Component "${cmd.id}" not found.`);
      const prev = state.document.graph.nodes[idx];
      const lanesBefore = computeRegionLanes(state.document.regions, state.document.graph.nodes);
      const laneIdx = lanesBefore.findIndex((l) => l.region === prev.region);
      const prevLane = laneIdx > 0 ? lanesBefore[laneIdx - 1] : null;
      const minRegionY = prevLane ? prevLane.y + prevLane.h + LANE_GAP + LANE_PAD_TOP : -Infinity;
      const x = clampCoord(cmd.x);
      const y = clampCoord(Math.max(minRegionY, cmd.y));
      if (prev.x === x && prev.y === y) {
        return {
          state: { ...state, viewState: { ...state.viewState, activeGesture: null } },
          outcome: { ok: true, code: "NOOP", message: "Position unchanged." },
        };
      }
      const next = clone(state.document);
      next.graph.nodes[idx].x = x;
      next.graph.nodes[idx].y = y;
      return {
        state: commitDocument(state, next, null),
        outcome: { ok: true, code: "OK", message: `Moved "${prev.label}".` },
      };
    }

    case "MOVE_NODE_REGION": {
      const idx = state.document.graph.nodes.findIndex((n) => n.id === cmd.id);
      if (idx < 0) return reject(state, "NODE_NOT_FOUND", `Component "${cmd.id}" not found.`);
      const node = state.document.graph.nodes[idx];
      if (node.type === "client") {
        return reject(state, "CLIENT_REGION_PINNED", "Client nodes are pinned to their origin region.");
      }
      if (node.region === cmd.targetRegion) {
        return { state, outcome: { ok: true, code: "NOOP", message: "Already in target region." } };
      }
      const inOutageConflict =
        state.document.outage &&
        state.document.outage.affectedNodeIds.includes(node.id) &&
        state.document.outage.region !== cmd.targetRegion;
      if (inOutageConflict && cmd.atomicRepair !== "remove_from_outage") {
        return reject(
          state,
          "OUTAGE_REGION_CONFLICT",
          `Component "${node.label}" is targeted by the ${state.document.outage!.region} outage. Confirm removal from outage to move it to ${cmd.targetRegion}.`,
        );
      }
      const next = clone(state.document);
      const repairNotes: string[] = [];
      ensureRegionActive(next, cmd.targetRegion, repairNotes);
      const placed = placeNodeInRegionLane(next, cmd.targetRegion, node.id, cmd.x, cmd.y);
      next.graph.nodes[idx].region = cmd.targetRegion;
      next.graph.nodes[idx].x = clampCoord(placed.x);
      next.graph.nodes[idx].y = clampCoord(placed.y);
      if (inOutageConflict && next.outage) {
        next.outage.affectedNodeIds = next.outage.affectedNodeIds.filter((x) => x !== node.id);
        if (next.outage.affectedNodeIds.length === 0) {
          next.outage = null;
          next.runOptions.mode = "baseline";
          repairNotes.push("Cleared empty outage plan and switched run mode to baseline.");
        } else {
          repairNotes.push(`Removed "${node.label}" from outage target list.`);
        }
      }
      const msg = `Moved "${node.label}" to ${cmd.targetRegion}.` + (repairNotes.length ? ` ${repairNotes.join(" ")}` : "");
      return {
        state: commitDocument(state, next, { kind: "info", message: msg }),
        outcome: { ok: true, code: "OK", message: msg, repairNotes },
      };
    }

    case "CONNECT_EDGE": {
      const rejectConnect = (code: string, message: string) =>
        reject(
          { ...state, viewState: { ...state.viewState, connectFromNodeId: null } },
          code,
          message,
        );
      if (state.document.graph.edges.length >= REGION_LAB_LIMITS.maxEdges) {
        return rejectConnect("EDGE_LIMIT_EXCEEDED", `Cannot exceed ${REGION_LAB_LIMITS.maxEdges} request connections.`);
      }
      const from = state.document.graph.nodes.find((n) => n.id === cmd.from);
      const to = state.document.graph.nodes.find((n) => n.id === cmd.to);
      if (!from || !to) return rejectConnect("NODE_NOT_FOUND", "Both source and target components must exist.");
      if (from.type === "client" || to.type === "client") {
        return rejectConnect("CLIENT_EDGE_FORBIDDEN", "Client nodes connect via Routing, not request edges.");
      }
      if (from.id === to.id) {
        return rejectConnect("SELF_EDGE_FORBIDDEN", "Cannot connect a component to itself.");
      }
      if (LEAF_NODE_TYPES.has(from.type)) {
        return rejectConnect("LEAF_OUTGOING_EDGE_FORBIDDEN", `Leaf component "${from.label}" (${from.type}) cannot initiate downstream edges.`);
      }
      if (state.document.graph.edges.some((e) => e.from === from.id && e.to === to.id)) {
        return rejectConnect("DUPLICATE_EDGE", `Connection "${from.id} -> ${to.id}" already exists.`);
      }
      const mode: "sync" | "async" = cmd.mode ?? (to.type === "queue" ? "async" : "sync");
      if (mode === "async" && to.type !== "queue") {
        return rejectConnect("ASYNC_TARGET_MUST_BE_QUEUE", "Async edges may only target a queue.");
      }
      if (mode !== "async" && to.type === "queue") {
        return rejectConnect("QUEUE_INCOMING_MUST_BE_ASYNC", "Edges targeting a queue must use async mode.");
      }
      const dispatch = cmd.dispatch ?? "all";
      if (from.type === "queue" && (to.type !== "worker" || mode !== "sync" || dispatch !== "all")) {
        return rejectConnect("QUEUE_OUTGOING_INVALID", "Queues may only deliver synchronously (dispatch: all) to a worker.");
      }
      if (to.type === "worker" && from.type !== "queue") {
        return rejectConnect("WORKER_INCOMING_MUST_BE_QUEUE", "Workers may only consume from a queue.");
      }
      if (from.type === "connection_pool" && to.type === "connection_pool") {
        return rejectConnect("POOL_CHAINING_FORBIDDEN", "Connection pools cannot chain into another connection pool.");
      }
      if (to.type === "connection_pool" && mode !== "sync") {
        return rejectConnect("POOL_INCOMING_SYNC_ONLY", "Edges entering a connection pool must use sync mode.");
      }
      if (from.type === "connection_pool") {
        const existingOut = state.document.graph.edges.filter((e) => e.from === from.id);
        if (
          existingOut.length > 0 ||
          to.id !== from.targetDbNodeId ||
          to.type !== "db" ||
          mode !== "sync" ||
          dispatch !== "all" ||
          (cmd.weight !== undefined && cmd.weight !== 1)
        ) {
          return rejectConnect(
            "POOL_SINGLE_DB_EDGE_REQUIRED",
            `Connection pool "${from.label}" may only have one sync/all (weight 1) outgoing edge to its bound primary DB "${from.targetDbNodeId}".`,
          );
        }
      }
      const defaultOps =
        to.type === "replica"
          ? state.document.workload.operations.filter((o) => o.kind === "read").map((o) => o.id)
          : state.document.workload.operations.map((o) => o.id);
      const operationIds = cmd.operationIds?.length ? cmd.operationIds : defaultOps;
      if (operationIds.length === 0) {
        return rejectConnect("NO_ELIGIBLE_OPERATIONS", "No eligible operations for this edge (replicas accept read operations only).");
      }
      if (to.type === "replica") {
        const writeOp = operationIds.find(
          (oid) => state.document.workload.operations.find((o) => o.id === oid)?.kind === "write",
        );
        if (writeOp) {
          return rejectConnect("REPLICA_WRITE_FORBIDDEN", `Replica "${to.label}" cannot accept write operation "${writeOp}".`);
        }
      }
      const candidateEdges = [...state.document.graph.edges, { from: from.id, to: to.id }];
      if (hasGraphCycle(state.document.graph.nodes, candidateEdges)) {
        return rejectConnect("GRAPH_CYCLE_DETECTED", `Connecting "${from.label} -> ${to.label}" would create a cycle.`);
      }
      const next = clone(state.document);
      const ids = collectAllIds(next);
      const edgeId = makeUniqueId(`${from.id}_to_${to.id}`, ids);
      next.graph.edges.push({
        id: edgeId,
        from: from.id,
        to: to.id,
        operationIds,
        mode,
        dispatch,
        weight: dispatch === "all" ? 1 : Math.max(1, Math.min(10000, Math.round(cmd.weight ?? 1))),
      });
      const nextState = commitDocument(
        state,
        next,
        { kind: "info", message: `Connected ${from.label} → ${to.label} (${mode}).` },
        { kind: "edge", id: edgeId },
      );
      return {
        state: { ...nextState, viewState: { ...nextState.viewState, connectFromNodeId: null } },
        outcome: { ok: true, code: "OK", message: `Connected ${from.label} → ${to.label}.` },
      };
    }

    case "UPDATE_EDGE": {
      const idx = state.document.graph.edges.findIndex((e) => e.id === cmd.id);
      if (idx < 0) return reject(state, "EDGE_NOT_FOUND", `Connection "${cmd.id}" not found.`);
      const next = clone(state.document);
      const edge = next.graph.edges[idx];
      const from = next.graph.nodes.find((n) => n.id === edge.from);
      const to = next.graph.nodes.find((n) => n.id === edge.to);
      if (cmd.patch.mode !== undefined) {
        if (cmd.patch.mode === "async" && to?.type !== "queue") {
          return reject(state, "ASYNC_TARGET_MUST_BE_QUEUE", "Async mode is only valid when targeting a queue.");
        }
        if (cmd.patch.mode !== "async" && to?.type === "queue") {
          return reject(state, "QUEUE_INCOMING_MUST_BE_ASYNC", "Edges targeting a queue must use async mode.");
        }
        if (to?.type === "connection_pool" && cmd.patch.mode !== "sync") {
          return reject(state, "POOL_INCOMING_SYNC_ONLY", "Edges targeting a connection pool must use sync mode.");
        }
        if (from?.type === "connection_pool" && cmd.patch.mode !== "sync") {
          return reject(state, "POOL_SINGLE_DB_EDGE_REQUIRED", "Connection pool DB edge must use sync mode.");
        }
        if (from?.type === "queue" && cmd.patch.mode !== "sync") {
          return reject(state, "QUEUE_OUTGOING_INVALID", "Queue delivery edge must use sync mode.");
        }
        edge.mode = cmd.patch.mode;
      }
      if (cmd.patch.dispatch !== undefined) {
        if (from?.type === "queue" && cmd.patch.dispatch !== "all") {
          return reject(state, "QUEUE_OUTGOING_INVALID", "Queue delivery edge must use dispatch 'all'.");
        }
        if (from?.type === "connection_pool" && cmd.patch.dispatch !== "all") {
          return reject(state, "POOL_SINGLE_DB_EDGE_REQUIRED", "Connection pool DB edge must use dispatch 'all'.");
        }
        edge.dispatch = cmd.patch.dispatch;
      }
      if (cmd.patch.weight !== undefined) {
        if (from?.type === "connection_pool" && Math.round(cmd.patch.weight) !== 1) {
          return reject(state, "POOL_SINGLE_DB_EDGE_REQUIRED", "Connection pool DB edge weight must be 1.");
        }
        edge.weight = Math.max(1, Math.min(10000, Math.round(cmd.patch.weight)));
      }
      if (cmd.patch.operationIds !== undefined) {
        if (cmd.patch.operationIds.length === 0) {
          return reject(state, "EDGE_OPS_REQUIRED", "An edge must serve at least one operation.");
        }
        if (to?.type === "replica") {
          const writeOp = cmd.patch.operationIds.find(
            (oid) => next.workload.operations.find((o) => o.id === oid)?.kind === "write",
          );
          if (writeOp) return reject(state, "REPLICA_WRITE_FORBIDDEN", `Replica cannot serve write operation "${writeOp}".`);
        }
        edge.operationIds = [...cmd.patch.operationIds];
        if (next.schemaVersion === 2 && next.extensions?.circuitBreakers) {
          const allowedOps = new Set(edge.operationIds);
          next.extensions.circuitBreakers = next.extensions.circuitBreakers
            .map((b) =>
              b.scope.edgeId === edge.id
                ? {
                    ...b,
                    scope: {
                      ...b.scope,
                      operationIds: b.scope.operationIds.filter((op) => allowedOps.has(op)),
                    },
                  }
                : b,
            )
            .filter((b) => b.scope.operationIds.length > 0);
          pruneEmptyExtensions(next);
        }
      }
      if (edge.mode === "async" && next.schemaVersion === 2 && next.extensions?.circuitBreakers) {
        next.extensions.circuitBreakers = next.extensions.circuitBreakers.filter(
          (b) => b.scope.edgeId !== edge.id,
        );
        pruneEmptyExtensions(next);
      }
      return {
        state: commitDocument(state, next, { kind: "info", message: `Updated edge "${edge.id}".` }),
        outcome: { ok: true, code: "OK", message: `Updated edge "${edge.id}".` },
      };
    }

    case "DISCONNECT_EDGE": {
      const edge = state.document.graph.edges.find((e) => e.id === cmd.id);
      if (!edge) return reject(state, "EDGE_NOT_FOUND", `Connection "${cmd.id}" not found.`);
      const next = clone(state.document);
      next.graph.edges = next.graph.edges.filter((e) => e.id !== cmd.id);
      let removedBreakers = 0;
      if (next.schemaVersion === 2 && next.extensions?.circuitBreakers) {
        const before = next.extensions.circuitBreakers.length;
        next.extensions.circuitBreakers = next.extensions.circuitBreakers.filter(
          (b) => b.scope.edgeId !== cmd.id,
        );
        removedBreakers = before - next.extensions.circuitBreakers.length;
        pruneEmptyExtensions(next);
      }
      const msg =
        removedBreakers > 0
          ? `Disconnected ${edge.from} → ${edge.to} and removed ${removedBreakers} attached circuit breaker(s).`
          : `Disconnected ${edge.from} → ${edge.to}.`;
      return {
        state: commitDocument(state, next, { kind: "info", message: msg }, null),
        outcome: { ok: true, code: "OK", message: msg },
      };
    }

    case "DELETE_NODE": {
      const impact = inspectDeleteNodeImpact(state.document, cmd.id);
      if (impact.blocked) {
        return reject(state, "DELETE_BLOCKED", impact.blockerReason ?? "Cannot delete component.", impact);
      }
      if (cmd.repairMode === "check_only") {
        return {
          state,
          outcome: { ok: true, code: "CHECK_ONLY", message: "Delete impact inspected.", deleteImpact: impact },
        };
      }
      const next = clone(state.document);
      const removedEdgeIds = new Set(
        next.graph.edges.filter((e) => e.from === cmd.id || e.to === cmd.id).map((e) => e.id),
      );
      next.graph.nodes = next.graph.nodes.filter((n) => n.id !== cmd.id);
      if(next.schemaVersion === 2 && next.extensions?.autoscaleControllers)next.extensions.autoscaleControllers=next.extensions.autoscaleControllers.filter(a=>a.targetNodeId!==cmd.id);
      next.graph.edges = next.graph.edges.filter((e) => e.from !== cmd.id && e.to !== cmd.id);
      if (next.schemaVersion === 2 && next.extensions?.circuitBreakers && removedEdgeIds.size > 0) {
        next.extensions.circuitBreakers = next.extensions.circuitBreakers.filter(
          (b) => !removedEdgeIds.has(b.scope.edgeId),
        );
        pruneEmptyExtensions(next);
      }
      for (const r of next.routing) {
        if (r.primaryEntryNodeId === cmd.id) {
          const promoted = r.fallbackEntryNodeIds.find((f) => f !== cmd.id)!;
          r.primaryEntryNodeId = promoted;
          r.fallbackEntryNodeIds = r.fallbackEntryNodeIds.filter((f) => f !== cmd.id && f !== promoted);
        } else {
          r.fallbackEntryNodeIds = r.fallbackEntryNodeIds.filter((f) => f !== cmd.id);
        }
      }
      if (next.outage && next.outage.affectedNodeIds.includes(cmd.id)) {
        next.outage.affectedNodeIds = next.outage.affectedNodeIds.filter((x) => x !== cmd.id);
        if (next.outage.affectedNodeIds.length === 0) {
          next.outage = null;
          next.runOptions.mode = "baseline";
        }
      }
      const msg = `Deleted "${cmd.id}" and cleaned ${impact.affectedEdgeIds.length} edge(s).`;
      return {
        state: commitDocument(state, next, { kind: "info", message: msg }, null),
        outcome: { ok: true, code: "OK", message: msg, deleteImpact: impact },
      };
    }

    case "DUPLICATE_NODE": {
      const src = state.document.graph.nodes.find((n) => n.id === cmd.id);
      if (!src) return reject(state, "NODE_NOT_FOUND", `Component "${cmd.id}" not found.`);
      if (src.type === "db" || src.type === "client") {
        return reject(state, "SINGLETON_DUPLICATE_FORBIDDEN", `Singleton component "${src.type}" cannot be duplicated.`);
      }
      if (state.document.graph.nodes.length >= REGION_LAB_LIMITS.maxNodes) {
        return reject(state, "NODE_LIMIT_EXCEEDED", `Cannot exceed ${REGION_LAB_LIMITS.maxNodes} components.`);
      }
      if (src.type === "connection_pool") {
        const existingPools = state.document.graph.nodes.filter((n) => n.type === "connection_pool").length;
        if (existingPools >= M3A_POOL_LIMITS.maxPools) {
          return reject(
            state,
            "POOL_MAX_COUNT_EXCEEDED",
            `Cannot exceed ${M3A_POOL_LIMITS.maxPools} connection pools per scenario.`,
          );
        }
        if (state.document.graph.edges.length >= REGION_LAB_LIMITS.maxEdges) {
          return reject(
            state,
            "EDGE_LIMIT_EXCEEDED",
            `Duplicating a connection pool requires 1 outgoing DB edge (max ${REGION_LAB_LIMITS.maxEdges}).`,
          );
        }
      }
      const next = clone(state.document);
      const ids = collectAllIds(next);
      const copyId = makeUniqueId(`${src.id}_copy`, ids);
      const copy = clone(src);
      copy.id = copyId;
      copy.label = `${src.label} (copy)`.slice(0, 80);
      const placed = placeNodeInRegionLane(
        next,
        src.region,
        undefined,
        src.x + (cmd.offsetX ?? 216),
        cmd.offsetY !== undefined ? src.y + cmd.offsetY : src.y,
      );
      copy.x = clampCoord(placed.x);
      copy.y = clampCoord(placed.y);
      (next.graph.nodes as RegionLabNode[]).push(copy);
      if (copy.type === "connection_pool") {
        ids.add(copyId);
        const edgeId = makeUniqueId(`${copyId}_to_${copy.targetDbNodeId}`, ids);
        next.graph.edges.push({
          id: edgeId,
          from: copyId,
          to: copy.targetDbNodeId,
          operationIds: next.workload.operations.map((o) => o.id),
          mode: "sync",
          dispatch: "all",
          weight: 1,
        });
      }
      return {
        state: commitDocument(state, next, { kind: "info", message: `Duplicated "${src.label}" as "${copyId}" (shares profile ${src.profileId}@${src.profileVersion}).` }, { kind: "node", id: copyId }),
        outcome: { ok: true, code: "OK", message: `Duplicated as "${copyId}".` },
      };
    }

    case "UPDATE_NODE_META": {
      const idx = state.document.graph.nodes.findIndex((n) => n.id === cmd.id);
      if (idx < 0) return reject(state, "NODE_NOT_FOUND", `Component "${cmd.id}" not found.`);
      const next = clone(state.document);
      const node = next.graph.nodes[idx];
      if (cmd.patch.label !== undefined) {
        const trimmed = cmd.patch.label.trim();
        if (!trimmed || trimmed.length > 80) {
          return reject(state, "INVALID_LABEL", "Component label must be 1 to 80 characters.");
        }
        node.label = trimmed;
      }
      if (cmd.patch.replicas !== undefined) {
        if (!SCALABLE_NODE_TYPES.has(node.type)) {
          return reject(state, "NON_SCALABLE_NODE", `Component "${node.type}" is fixed at 1 replica.`);
        }
        if (!Number.isInteger(cmd.patch.replicas) || cmd.patch.replicas < 1 || cmd.patch.replicas > REGION_LAB_LIMITS.maxReplicas) {
          return reject(state, "INVALID_REPLICAS", `Replicas must be an integer between 1 and ${REGION_LAB_LIMITS.maxReplicas}.`);
        }
        if (node.type !== "client") {
          node.replicas = cmd.patch.replicas;
        }
      }
      if (cmd.patch.primaryNodeId !== undefined) {
        if (node.type !== "replica") return reject(state, "NOT_A_REPLICA", "Only replica nodes have a primaryNodeId.");
        if (next.graph.nodes.find((n) => n.id === cmd.patch.primaryNodeId)?.type !== "db") {
          return reject(state, "REPLICA_PRIMARY_INVALID", "Replica primaryNodeId must reference the primary db.");
        }
        node.primaryNodeId = cmd.patch.primaryNodeId;
      }
      if (cmd.patch.targetDbNodeId !== undefined) {
        if (node.type !== "connection_pool") {
          return reject(state, "NOT_A_POOL", "Only connection_pool nodes have a targetDbNodeId.");
        }
        if (next.graph.nodes.find((n) => n.id === cmd.patch.targetDbNodeId)?.type !== "db") {
          return reject(state, "POOL_TARGET_MUST_BE_DB", "Connection pool targetDbNodeId must reference the primary db.");
        }
        node.targetDbNodeId = cmd.patch.targetDbNodeId;
      }
      return {
        state: commitDocument(state, next, null),
        outcome: { ok: true, code: "OK", message: `Updated "${node.label}".` },
      };
    }

    case "UPDATE_PROFILE_PROPERTIES": {
      const node = state.document.graph.nodes.find((n) => n.id === cmd.nodeId);
      if (!node || node.type === "client") {
        return reject(state, "NODE_HAS_NO_PROFILE", "Selected component does not use a profile.");
      }
      const next = clone(state.document);
      const pIdx = next.profiles.findIndex((p) => p.id === node.profileId && p.version === node.profileVersion);
      if (pIdx < 0) return reject(state, "PROFILE_NOT_FOUND", `Profile "${node.profileId}@${node.profileVersion}" not found.`);
      const orig = next.profiles[pIdx];
      const propCheck = validateProfileProperties(orig.component, cmd.properties);
      if (!propCheck.ok) {
        return reject(state, "UNSUPPORTED_CAPABILITY", propCheck.message);
      }
      const validatedProps = propCheck.data;
      const sharingNodes = next.graph.nodes.filter(
        (n) => n.type !== "client" && n.profileId === orig.id && n.profileVersion === orig.version,
      );
      const mustFork = orig.origin !== "custom" || (cmd.forkPolicy === "this_node" && sharingNodes.length > 1);

      if (mustFork) {
        if (next.profiles.length >= REGION_LAB_LIMITS.maxProfiles) {
          return reject(state, "PROFILE_LIMIT_EXCEEDED", `Cannot fork profile: maximum ${REGION_LAB_LIMITS.maxProfiles} profiles reached.`);
        }
        const existingProfIds = new Set(next.profiles.map((p) => p.id));
        const forkId = makeUniqueId(`${orig.id}_custom`, existingProfIds);
        const forked: RegionLabProfile = {
          id: forkId,
          version: 1,
          label: `${orig.label.slice(0, 82)} (custom)`,
          origin: "custom",
          provenance: `Custom edit forked from ${orig.id}@${orig.version} (${orig.origin}); uncalibrated assumption`,
          component: orig.component,
          properties: clone(validatedProps),
        };
        (next.profiles as RegionLabProfile[]).push(forked);
        const targetIds = new Set(
          cmd.forkPolicy === "all_sharing" ? sharingNodes.map((n) => n.id) : [node.id],
        );
        for (const n of next.graph.nodes) {
          if (n.type !== "client" && targetIds.has(n.id)) {
            n.profileId = forked.id;
            n.profileVersion = forked.version;
          }
        }
        const msg = `Forked ${orig.origin} profile "${orig.id}@${orig.version}" into custom profile "${forkId}@1" for ${targetIds.size} component(s).`;
        return {
          state: commitDocument(state, next, { kind: "info", message: msg }),
          outcome: { ok: true, code: "FORKED_PROFILE", message: msg },
        };
      }

      // Already custom and editing in place (either sole user or all_sharing selected)
      next.profiles[pIdx].properties = clone(validatedProps);
      return {
        state: commitDocument(state, next, { kind: "info", message: `Updated custom profile "${orig.id}@${orig.version}".` }),
        outcome: { ok: true, code: "OK", message: `Updated custom profile "${orig.id}@${orig.version}".` },
      };
    }

    case "UPDATE_SCENARIO_PATCH": {
      const next = clone(state.document);
      cmd.updater(next);
      // Enforce server warmupSeconds ceiling (fixing A04)
      if (next.workload.warmupSeconds > REGION_LAB_LIMITS.maxWarmupSeconds) {
        return reject(
          state,
          "WARMUP_EXCEEDS_LIMIT",
          `Warmup seconds cannot exceed server limit of ${REGION_LAB_LIMITS.maxWarmupSeconds}s.`,
        );
      }
      return {
        state: commitDocument(state, next, cmd.label ? { kind: "info", message: cmd.label } : null),
        outcome: { ok: true, code: "OK", message: cmd.label ?? "Scenario updated." },
      };
    }

    case "SET_JSON_BUFFER_TEXT": {
      let parseError: string | null = null;
      let validationErrors: ValidationIssue[] = [];
      try {
        const parsed = JSON.parse(cmd.text);
        const check = validateRegionLabScenario(parsed);
        if (!check.ok) validationErrors = check.errors;
      } catch (e) {
        parseError = e instanceof Error ? e.message : "Invalid JSON syntax.";
      }
      const canonicalClean = JSON.stringify(state.document, null, 2);
      const dirty = cmd.text !== canonicalClean;
      return {
        state: {
          ...state,
          editVersion: state.editVersion + 1,
          jsonBuffer: { text: cmd.text, dirty, parseError, validationErrors },
        },
        outcome: { ok: true, code: "OK", message: "JSON buffer updated." },
      };
    }

    case "APPLY_JSON_BUFFER": {
      let parsed: unknown;
      try {
        parsed = JSON.parse(state.jsonBuffer.text);
      } catch (e) {
        const msg = e instanceof Error ? e.message : "Invalid JSON syntax.";
        return {
          state: {
            ...state,
            jsonBuffer: { ...state.jsonBuffer, parseError: msg },
            lastNotice: { kind: "error", code: "JSON_PARSE_ERROR", message: `Cannot apply JSON: ${msg}` },
          },
          outcome: { ok: false, code: "JSON_PARSE_ERROR", message: msg },
        };
      }
      const check = validateRegionLabScenario(parsed);
      if (!check.ok || !check.scenario) {
        const msg = check.errors[0]?.message ?? "Scenario JSON failed contract validation.";
        return {
          state: {
            ...state,
            jsonBuffer: { ...state.jsonBuffer, parseError: null, validationErrors: check.errors },
            lastNotice: { kind: "error", code: check.errors[0]?.code ?? "SCHEMA_ERROR", message: msg },
          },
          outcome: { ok: false, code: check.errors[0]?.code ?? "SCHEMA_ERROR", message: msg },
        };
      }
      const { document: normalizedScenario, repaired } = normalizeRegionalLayout(check.scenario);
      const applyMessage = repaired
        ? "Applied validated JSON to draft and rebased overlapping coordinates into their region lanes (numerical model unchanged)."
        : "Applied validated JSON to draft.";
      const normalizedJsonText = JSON.stringify(normalizedScenario, null, 2);
      const committed = commitDocument(
        {
          ...state,
          jsonBuffer: {
            text: normalizedJsonText,
            dirty: false,
            parseError: null,
            validationErrors: [],
          },
        },
        normalizedScenario,
        { kind: "info", code: repaired ? "LAYOUT_REBASED" : undefined, message: applyMessage },
      );
      return {
        state: {
          ...committed,
          jsonBuffer: {
            text: normalizedJsonText,
            dirty: false,
            parseError: null,
            validationErrors: [],
          },
        },
        outcome: { ok: true, code: "OK", message: applyMessage },
      };
    }

    case "DISCARD_JSON_BUFFER":
      return {
        state: {
          ...state,
          editVersion: state.editVersion + 1,
          jsonBuffer: {
            text: JSON.stringify(state.document, null, 2),
            dirty: false,
            parseError: null,
            validationErrors: [],
          },
          lastNotice: { kind: "info", message: "Discarded unapplied JSON edits." },
        },
        outcome: { ok: true, code: "OK", message: "Discarded JSON edits." },
      };

    case "UNDO": {
      if (state.history.undoStack.length === 0) {
        return { state, outcome: { ok: false, code: "NOTHING_TO_UNDO", message: "Nothing to undo." } };
      }
      const previous = normalizeRegionalLayout(
        state.history.undoStack[state.history.undoStack.length - 1],
      ).document;
      const undoStack = state.history.undoStack.slice(0, -1);
      const redoStack = [...state.history.redoStack, clone(state.document)].slice(-state.history.maxDepth);
      const check = validateRegionLabScenario(previous);
      const keepPendingJson = hasPendingJsonBuffer(state.jsonBuffer);
      return {
        state: {
          ...state,
          editVersion: state.editVersion + 1,
          document: previous,
          jsonBuffer: keepPendingJson
            ? state.jsonBuffer
            : {
                text: JSON.stringify(previous, null, 2),
                dirty: false,
                parseError: null,
                validationErrors: [],
              },
          history: { ...state.history, undoStack, redoStack },
          viewState: {
            ...state.viewState,
            selection: pruneSelection(previous, state.viewState.selection),
            activeGesture: null,
          },
          diagnostics: check.errors,
          lastNotice: keepPendingJson
            ? {
                kind: "warn",
                code: "PENDING_JSON_PRESERVED",
                message:
                  "Undid last draft edit. Unapplied Advanced JSON edits were preserved and still block Save/Run until applied or discarded.",
              }
            : { kind: "info", message: "Undid last edit." },
        },
        outcome: { ok: true, code: "OK", message: "Undid last edit." },
      };
    }

    case "REDO": {
      if (state.history.redoStack.length === 0) {
        return { state, outcome: { ok: false, code: "NOTHING_TO_REDO", message: "Nothing to redo." } };
      }
      const restored = normalizeRegionalLayout(
        state.history.redoStack[state.history.redoStack.length - 1],
      ).document;
      const redoStack = state.history.redoStack.slice(0, -1);
      const undoStack = [...state.history.undoStack, clone(state.document)].slice(-state.history.maxDepth);
      const check = validateRegionLabScenario(restored);
      const keepPendingJson = hasPendingJsonBuffer(state.jsonBuffer);
      return {
        state: {
          ...state,
          editVersion: state.editVersion + 1,
          document: restored,
          jsonBuffer: keepPendingJson
            ? state.jsonBuffer
            : {
                text: JSON.stringify(restored, null, 2),
                dirty: false,
                parseError: null,
                validationErrors: [],
              },
          history: { ...state.history, undoStack, redoStack },
          viewState: {
            ...state.viewState,
            selection: pruneSelection(restored, state.viewState.selection),
            activeGesture: null,
          },
          diagnostics: check.errors,
          lastNotice: keepPendingJson
            ? {
                kind: "warn",
                code: "PENDING_JSON_PRESERVED",
                message:
                  "Redid draft edit. Unapplied Advanced JSON edits were preserved and still block Save/Run until applied or discarded.",
              }
            : { kind: "info", message: "Redid edit." },
        },
        outcome: { ok: true, code: "OK", message: "Redid edit." },
      };
    }

    case "SET_SELECTION":
      return {
        state: { ...state, viewState: { ...state.viewState, selection: cmd.selection } },
        outcome: { ok: true, code: "OK", message: "Selection updated." },
      };

    case "SET_VIEWPORT":
      return {
        state: {
          ...state,
          viewState: {
            ...state.viewState,
            viewport: {
              x: Number.isFinite(cmd.viewport.x) ? cmd.viewport.x : 0,
              y: Number.isFinite(cmd.viewport.y) ? cmd.viewport.y : 0,
              k: Math.max(0.25, Math.min(2.5, Number.isFinite(cmd.viewport.k) ? cmd.viewport.k : 1)),
            },
          },
        },
        outcome: { ok: true, code: "OK", message: "Viewport updated." },
      };

    case "SET_MODE":
      return {
        state: {
          ...state,
          viewState: {
            ...state.viewState,
            mode: cmd.mode,
            connectFromNodeId: cmd.mode === "select" ? null : state.viewState.connectFromNodeId,
          },
        },
        outcome: { ok: true, code: "OK", message: `Mode set to ${cmd.mode}.` },
      };

    case "SET_CONNECT_FROM":
      return {
        state: { ...state, viewState: { ...state.viewState, connectFromNodeId: cmd.nodeId } },
        outcome: { ok: true, code: "OK", message: "Connection anchor updated." },
      };

    case "TOGGLE_OVERLAY":
      return {
        state: {
          ...state,
          viewState: {
            ...state.viewState,
            overlays: {
              ...state.viewState.overlays,
              [cmd.overlay]: !state.viewState.overlays[cmd.overlay],
            },
          },
        },
        outcome: { ok: true, code: "OK", message: `Toggled ${cmd.overlay}.` },
      };

    case "SET_ACTIVE_GESTURE":
      return {
        state: { ...state, viewState: { ...state.viewState, activeGesture: cmd.gesture } },
        outcome: { ok: true, code: "OK", message: "Gesture updated." },
      };

    case "CLEAR_NOTICE":
      return {
        state: { ...state, lastNotice: null },
        outcome: { ok: true, code: "OK", message: "Notice cleared." },
      };
  }
}

export function regionLabEditorReducer(
  state: RegionLabEditorState,
  cmd: RegionLabCommand,
): RegionLabEditorState {
  return applyRegionLabCommand(state, cmd).state;
}

export function listOutageEligibleNodes(doc: RegionLabScenario): RegionLabNode[] {
  return doc.graph.nodes.filter((n) => OUTAGE_ELIGIBLE_TYPES.has(n.type));
}
