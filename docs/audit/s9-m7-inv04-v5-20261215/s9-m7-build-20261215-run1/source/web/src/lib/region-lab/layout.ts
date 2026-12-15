import { NODE_H, NODE_W, snap } from "@/lib/canvas/geometry";
import {
  REGION_LAB_LIMITS,
  REGIONS,
  type Region,
  type RegionLabNode,
  type RegionLabScenario,
} from "@/lib/region-lab/contract";

export interface RegionLaneBox {
  region: Region;
  active: boolean;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ViewportLike {
  x: number;
  y: number;
  k: number;
}

export interface StageSize {
  w: number;
  h: number;
}

export type FocusSelectionTarget =
  | { kind: "node"; id: string }
  | { kind: "edge"; id: string }
  | { kind: "route"; originRegion: Region; operationId: string }
  | { kind: "region"; region: Region };

export const LANE_PAD_X = 36;
export const LANE_PAD_TOP = 44;
export const LANE_PAD_BOTTOM = 28;
export const LANE_MIN_W = 540;
export const LANE_MIN_H = 148;
export const LANE_INACTIVE_H = 112;
export const LANE_GAP = 32;

const FOCUS_MIN_K = 0.3;
const FOCUS_MAX_K = 2.0;

/**
 * Computes strictly disjoint, non-overlapping regional lane frames ordered canonically
 * (active regions first in REGIONS order, then inactive regions in REGIONS order).
 *
 * Invariant: for every i > 0, lanes[i - 1].y + lanes[i - 1].h + LANE_GAP <= lanes[i].y.
 * This is the single shared geometry & hit-test authority used by both the reducer
 * (MOVE_NODE_REGION / ensureRegionActive) and RegionalCanvas rendering/drag-drop.
 */
export function computeRegionLanes(
  activeRegions: readonly Region[],
  nodes: readonly RegionLabNode[],
): RegionLaneBox[] {
  const activeSet = new Set<Region>(activeRegions);
  const orderedActive = REGIONS.filter((r) => activeSet.has(r));
  const orderedInactive = REGIONS.filter((r) => !activeSet.has(r));

  const byRegion = new Map<Region, RegionLabNode[]>();
  for (const r of REGIONS) byRegion.set(r, []);
  for (const n of nodes) {
    byRegion.get(n.region)?.push(n);
  }

  let commonLeft = -LANE_PAD_X;
  let commonRight = LANE_MIN_W - LANE_PAD_X;
  for (const n of nodes) {
    commonLeft = Math.min(commonLeft, n.x - LANE_PAD_X);
    commonRight = Math.max(commonRight, n.x + NODE_W + LANE_PAD_X);
  }
  const sharedWidth = Math.max(LANE_MIN_W, commonRight - commonLeft);

  const lanes: RegionLaneBox[] = [];
  let prevBottom = -Infinity;

  for (const region of orderedActive) {
    const rNodes = byRegion.get(region) ?? [];
    if (rNodes.length === 0) {
      const y = Number.isFinite(prevBottom) ? prevBottom + LANE_GAP : -LANE_PAD_TOP;
      lanes.push({ region, active: true, x: commonLeft, y, w: sharedWidth, h: LANE_MIN_H });
      prevBottom = y + LANE_MIN_H;
      continue;
    }

    let minY = Infinity;
    let maxY = -Infinity;
    for (const n of rNodes) {
      minY = Math.min(minY, n.y);
      maxY = Math.max(maxY, n.y + NODE_H);
    }

    const naturalTop = minY - LANE_PAD_TOP;
    const y = Number.isFinite(prevBottom) ? Math.max(naturalTop, prevBottom + LANE_GAP) : naturalTop;
    const bottom = Math.max(maxY + LANE_PAD_BOTTOM, y + LANE_MIN_H);
    const h = bottom - y;

    lanes.push({ region, active: true, x: commonLeft, y, w: sharedWidth, h });
    prevBottom = y + h;
  }

  for (const region of orderedInactive) {
    const y = Number.isFinite(prevBottom) ? prevBottom + LANE_GAP : 0;
    lanes.push({ region, active: false, x: commonLeft, y, w: sharedWidth, h: LANE_INACTIVE_H });
    prevBottom = y + LANE_INACTIVE_H;
  }

  return lanes;
}

/**
 * Unambiguous hit-test over strictly disjoint regional lanes.
 * Because lanes never overlap, any point belongs to at most one region.
 */
export function findRegionAtPoint(
  lanes: readonly RegionLaneBox[],
  wx: number,
  wy: number,
): Region | null {
  for (const lane of lanes) {
    if (wx >= lane.x && wx <= lane.x + lane.w && wy >= lane.y && wy <= lane.y + lane.h) {
      return lane.region;
    }
  }
  return null;
}

export interface LayoutNormalizationResult {
  document: RegionLabScenario;
  repaired: boolean;
}

const GRID_STEP = 12;
const MAX_PACKED_REGION_SPAN = 4000;

function clampCoordValue(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(REGION_LAB_LIMITS.coordMin, Math.min(REGION_LAB_LIMITS.coordMax, Math.round(v)));
}

function ceilGrid(v: number): number {
  return Math.ceil(v / GRID_STEP) * GRID_STEP;
}

/**
 * Enforces one coherent node/region-frame mapping for any admitted scenario document
 * (initial load, LOAD_SCENARIO, APPLY_JSON_BUFFER, UNDO/REDO, MOVE_NODE_POSITION, etc.).
 *
 * Guarantees:
 * - Already-disjoint layouts are returned unchanged (repaired: false).
 * - Every node's bounding box and center lie strictly inside its own region's disjoint lane
 *   from computeRegionLanes, so rendering, hit-testing, Fit, and Focus always agree.
 * - Numerical fields, region assignments, and numerical fingerprints are NEVER modified.
 * - Extreme coordinate spans near coordMin/coordMax are packed safely within valid V1 bounds.
 */
export function normalizeRegionalLayout(doc: RegionLabScenario): LayoutNormalizationResult {
  if (!doc?.graph?.nodes || !Array.isArray(doc.graph.nodes) || doc.graph.nodes.length === 0) {
    return { document: doc, repaired: false };
  }

  const activeSet = new Set<Region>(doc.regions);
  const orderedActive = REGIONS.filter((r) => activeSet.has(r));
  const orderedInactive = REGIONS.filter((r) => !activeSet.has(r));

  const coords = doc.graph.nodes.map((n) => ({
    x: clampCoordValue(n.x),
    y: clampCoordValue(n.y),
  }));

  const byRegionIdx = new Map<Region, number[]>();
  for (const r of REGIONS) byRegionIdx.set(r, []);
  for (let i = 0; i < doc.graph.nodes.length; i++) {
    byRegionIdx.get(doc.graph.nodes[i].region)?.push(i);
  }

  // Pass 1: uniform downward shift per overlapping region (preserves intra-region geometry)
  let prevBottom = -Infinity;
  for (const region of orderedActive) {
    const idxs = byRegionIdx.get(region) ?? [];
    if (idxs.length === 0) {
      const y = Number.isFinite(prevBottom) ? prevBottom + LANE_GAP : -LANE_PAD_TOP;
      prevBottom = y + LANE_MIN_H;
      continue;
    }

    let minY = Infinity;
    let maxY = -Infinity;
    for (const i of idxs) {
      minY = Math.min(minY, coords[i].y);
      maxY = Math.max(maxY, coords[i].y + NODE_H);
    }

    const naturalTop = minY - LANE_PAD_TOP;
    const requiredTop = Number.isFinite(prevBottom) ? prevBottom + LANE_GAP : naturalTop;
    let deltaY = 0;
    if (naturalTop < requiredTop) {
      deltaY = ceilGrid(requiredTop - naturalTop);
      for (const i of idxs) {
        coords[i].y += deltaY;
      }
    }

    const laneTop = minY + deltaY - LANE_PAD_TOP;
    const laneBottom = Math.max(maxY + deltaY + LANE_PAD_BOTTOM, laneTop + LANE_MIN_H);
    prevBottom = laneBottom;
  }

  for (const region of orderedInactive) {
    const laneY = Number.isFinite(prevBottom) ? prevBottom + LANE_GAP : 0;
    const idxs = byRegionIdx.get(region) ?? [];
    if (idxs.length > 0) {
      const minAllowed = laneY + LANE_PAD_TOP;
      const maxAllowed = Math.max(minAllowed, laneY + LANE_INACTIVE_H - LANE_PAD_BOTTOM - NODE_H);
      for (const i of idxs) {
        if (coords[i].y < minAllowed || coords[i].y > maxAllowed) {
          coords[i].y = snap(Math.max(minAllowed, Math.min(maxAllowed, coords[i].y)));
        }
      }
    }
    prevBottom = laneY + LANE_INACTIVE_H;
  }

  // Pass 2 (overflow guard): if shifting exceeded valid V1 coordinate bounds, pack cleanly from y = 0
  const overflowed = coords.some(
    (c) => c.y < REGION_LAB_LIMITS.coordMin || c.y > REGION_LAB_LIMITS.coordMax,
  );
  if (overflowed) {
    let cursorNodeY = 0;
    for (const region of orderedActive) {
      const idxs = byRegionIdx.get(region) ?? [];
      if (idxs.length === 0) {
        cursorNodeY = ceilGrid(cursorNodeY - LANE_PAD_TOP + LANE_MIN_H + LANE_GAP + LANE_PAD_TOP);
        continue;
      }
      const origYs = idxs.map((i) => clampCoordValue(doc.graph.nodes[i].y));
      const origMin = Math.min(...origYs);
      const origMax = Math.max(...origYs);
      const span = origMax - origMin;

      let maxPlacedBottom = -Infinity;
      for (let k = 0; k < idxs.length; k++) {
        const i = idxs[k];
        const rawOffset = origYs[k] - origMin;
        const offset =
          span <= MAX_PACKED_REGION_SPAN
            ? rawOffset
            : Math.round((rawOffset / span) * MAX_PACKED_REGION_SPAN);
        const ny = snap(cursorNodeY + offset);
        coords[i].y = ny;
        maxPlacedBottom = Math.max(maxPlacedBottom, ny + NODE_H);
      }

      const laneTop = cursorNodeY - LANE_PAD_TOP;
      const laneBottom = Math.max(maxPlacedBottom + LANE_PAD_BOTTOM, laneTop + LANE_MIN_H);
      cursorNodeY = ceilGrid(laneBottom + LANE_GAP + LANE_PAD_TOP);
    }

    for (const region of orderedInactive) {
      const idxs = byRegionIdx.get(region) ?? [];
      if (idxs.length > 0) {
        for (const i of idxs) coords[i].y = snap(cursorNodeY);
      }
      cursorNodeY = ceilGrid(cursorNodeY - LANE_PAD_TOP + LANE_INACTIVE_H + LANE_GAP + LANE_PAD_TOP);
    }
  }

  let changed = false;
  for (let i = 0; i < doc.graph.nodes.length; i++) {
    if (coords[i].x !== doc.graph.nodes[i].x || coords[i].y !== doc.graph.nodes[i].y) {
      changed = true;
      break;
    }
  }
  if (!changed) {
    return { document: doc, repaired: false };
  }

  const next = structuredClone(doc);
  for (let i = 0; i < next.graph.nodes.length; i++) {
    next.graph.nodes[i].x = coords[i].x;
    next.graph.nodes[i].y = coords[i].y;
  }
  return { document: next, repaired: true };
}

/**
 * Computes unambiguous snapped (x, y) placement strictly inside the target region's
 * disjoint lane so node membership, rendered frame, and future drag hit-testing agree.
 */
export function placeNodeInRegionLane(
  doc: Pick<RegionLabScenario, "regions" | "graph">,
  targetRegion: Region,
  movingNodeId?: string,
  preferredX?: number,
  preferredY?: number,
): { x: number; y: number } {
  const otherNodes = movingNodeId
    ? doc.graph.nodes.filter((n) => n.id !== movingNodeId)
    : doc.graph.nodes;
  const lanes = computeRegionLanes(doc.regions, otherNodes);
  const lane = lanes.find((l) => l.region === targetRegion);
  const targetNodes = otherNodes.filter((n) => n.region === targetRegion);

  const minY = lane ? lane.y + LANE_PAD_TOP : 0;
  const maxY = lane ? Math.max(minY, lane.y + lane.h - LANE_PAD_BOTTOM - NODE_H) : minY;

  let y: number;
  if (typeof preferredY === "number" && Number.isFinite(preferredY)) {
    y = snap(Math.max(minY, Math.min(maxY, preferredY)));
  } else if (targetNodes.length > 0) {
    // Align with existing target-region nodes (clamped inside lane)
    const anchorY = targetNodes[0].y;
    y = snap(Math.max(minY, Math.min(maxY, anchorY)));
  } else {
    y = snap(minY);
  }

  let x: number;
  if (typeof preferredX === "number" && Number.isFinite(preferredX)) {
    x = snap(preferredX);
  } else if (targetNodes.length > 0) {
    const maxX = targetNodes.reduce((m, n) => Math.max(m, n.x), 0);
    x = snap(maxX + NODE_W + 48);
  } else {
    x = snap((lane ? lane.x + LANE_PAD_X : 0) + 220);
  }

  // Ensure placed node center still falls strictly inside the lane vertically after snapping
  const centerY = y + NODE_H / 2;
  if (lane && centerY < lane.y + LANE_PAD_TOP) {
    y = snap(lane.y + LANE_PAD_TOP + 12);
  } else if (lane && centerY > lane.y + lane.h - LANE_PAD_BOTTOM) {
    y = snap(Math.max(lane.y + LANE_PAD_TOP, lane.y + lane.h - LANE_PAD_BOTTOM - NODE_H));
  }

  return { x, y };
}

/**
 * Pure viewport calculation for "Focus selected component" (M2 mandatory navigation).
 * Brings the selected node or edge cleanly into the center of the stage viewport
 * without mutating scenario coordinates, region membership, undo history, or hashes.
 */
export function computeFocusViewport(
  doc: Pick<RegionLabScenario, "regions" | "graph">,
  selection: FocusSelectionTarget | null,
  size: StageSize,
  currentViewport: ViewportLike,
): ViewportLike | null {
  if (!selection) return null;
  const w = Math.max(160, Number.isFinite(size.w) ? size.w : 760);
  const h = Math.max(160, Number.isFinite(size.h) ? size.h : 460);
  const baseK = Number.isFinite(currentViewport.k) ? currentViewport.k : 1;

  if (selection.kind === "node") {
    const node = doc.graph.nodes.find((n) => n.id === selection.id);
    if (!node) return null;
    const k = Math.max(FOCUS_MIN_K, Math.min(FOCUS_MAX_K, Math.max(0.85, Math.min(1.25, baseK))));
    const cx = node.x + NODE_W / 2;
    const cy = node.y + NODE_H / 2;
    return {
      k,
      x: Math.round(w / 2 - cx * k),
      y: Math.round(h / 2 - cy * k),
    };
  }

  if (selection.kind === "edge") {
    const edge = doc.graph.edges.find((e) => e.id === selection.id);
    if (!edge) return null;
    const from = doc.graph.nodes.find((n) => n.id === edge.from);
    const to = doc.graph.nodes.find((n) => n.id === edge.to);
    if (!from || !to) return null;
    const left = Math.min(from.x, to.x);
    const top = Math.min(from.y, to.y);
    const spanW = Math.max(NODE_W, Math.max(from.x, to.x) + NODE_W - left);
    const spanH = Math.max(NODE_H, Math.max(from.y, to.y) + NODE_H - top);
    const fitK = Math.min((w - 96) / spanW, (h - 96) / spanH);
    const k = Math.max(FOCUS_MIN_K, Math.min(1.15, Math.min(FOCUS_MAX_K, fitK)));
    const cx = left + spanW / 2;
    const cy = top + spanH / 2;
    return {
      k,
      x: Math.round(w / 2 - cx * k),
      y: Math.round(h / 2 - cy * k),
    };
  }

  if (selection.kind === "region") {
    const lanes = computeRegionLanes(doc.regions, doc.graph.nodes);
    const lane = lanes.find((l) => l.region === selection.region);
    if (!lane) return null;
    const fitK = Math.min((w - 80) / lane.w, (h - 80) / lane.h);
    const k = Math.max(FOCUS_MIN_K, Math.min(1.1, Math.min(FOCUS_MAX_K, fitK)));
    return {
      k,
      x: Math.round(w / 2 - (lane.x + lane.w / 2) * k),
      y: Math.round(h / 2 - (lane.y + lane.h / 2) * k),
    };
  }

  return null;
}
