"use client";

import { createFrameCoalescer } from "@/lib/region-lab/frame-coalescer";
import type { CSSProperties, Dispatch, DragEvent, PointerEvent as ReactPointerEvent, ReactNode, WheelEvent as ReactWheelEvent } from "react";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { edgePath, fit, NODE_H, NODE_W, snap, world, zoomAt } from "@/lib/canvas/geometry";
import type { TopologyResultLinkage } from "@/lib/region-lab/result-linkage";
import {
  getPoolCrossRegionHopInfo,
  LEAF_NODE_TYPES,
  M3A_POOL_LIMITS,
  M3C_RETRY_LIMITS,
  REGION_LAB_LIMITS,
  REGIONS,
  SCALABLE_NODE_TYPES,
  V1_NODE_TYPES,
  type Region,
  type RegionLabNode,
  type RegionLabNodeType,
} from "@/lib/region-lab/contract";
import {
  computeFocusViewport,
  computeRegionLanes,
  findRegionAtPoint,
  LANE_PAD_BOTTOM,
  LANE_PAD_TOP,
  placeNodeInRegionLane,
} from "@/lib/region-lab/layout";
import type { RegionLabCommand, RegionLabEditorState } from "@/lib/region-lab/editor-model";

function NodeTypeIcon({ type }: { type: RegionLabNodeType }) {
  switch (type) {
    case "client":
      return (
        <svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="8" cy="7" r="2.6" />
          <path d="M3.5 15.5c0-2.5 2-4.2 4.5-4.2s4.5 1.7 4.5 4.2" />
          <circle cx="14" cy="7.5" r="1.9" />
          <path d="M13.5 11.5c1.8.2 3 1.5 3 3.5" />
        </svg>
      );
    case "cdn":
      return (
        <svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M5.5 14.5h9a3 3 0 0 0 .5-5.95A4.5 4.5 0 0 0 6.3 7.3 3.3 3.3 0 0 0 5.5 14.5Z" />
          <path d="M10 10.5v3.5m0 0-1.5-1.5m1.5 1.5 1.5-1.5" />
        </svg>
      );
    case "lb":
      return (
        <svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="4.5" cy="10" r="1.8" />
          <circle cx="15.5" cy="5.5" r="1.8" />
          <circle cx="15.5" cy="14.5" r="1.8" />
          <path d="M6.3 9.3 13.7 6.2M6.3 10.7l7.4 3.1" />
        </svg>
      );
    case "gateway":
      return (
        <svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M7 4.5 4 7.5v5l3 3M13 4.5l3 3v5l-3 3M10 6v8" />
        </svg>
      );
    case "app":
      return (
        <svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3.5" y="4" width="13" height="12" rx="2.2" />
          <path d="M3.5 8h13M6.8 6h.01M9.5 6h.01" />
        </svg>
      );
    case "worker":
      return (
        <svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="10" cy="10" r="2.6" />
          <path d="M10 3.5v2M10 14.5v2M3.5 10h2M14.5 10h2M5.4 5.4l1.4 1.4M13.2 13.2l1.4 1.4M14.6 5.4l-1.4 1.4M6.8 13.2l-1.4 1.4" />
        </svg>
      );
    case "cache":
      return (
        <svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M11 3.2 5.5 11h4.3l-.8 5.8L14.5 9h-4.3l.8-5.8Z" />
        </svg>
      );
    case "queue":
      return (
        <svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4.5 6h11M4.5 10h11M4.5 14h11" />
        </svg>
      );
    case "db":
      return (
        <svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <ellipse cx="10" cy="5.5" rx="5.5" ry="2.2" />
          <path d="M4.5 5.5v9c0 1.2 2.5 2.2 5.5 2.2s5.5-1 5.5-2.2v-9" />
          <path d="M4.5 10c0 1.2 2.5 2.2 5.5 2.2s5.5-1 5.5-2.2" />
        </svg>
      );
    case "replica":
      return (
        <svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <ellipse cx="8.5" cy="5.5" rx="4.5" ry="1.9" />
          <path d="M4 5.5v7.5c0 1 2 1.9 4.5 1.9s4.5-.9 4.5-1.9V5.5" />
          <path d="M13 8.5h1.5c1.1 0 2 .6 2 1.4v4.6c0 .8-.9 1.4-2 1.4H11" />
        </svg>
      );
    case "storage":
      return (
        <svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M10 3.5 16 6.8v6.4L10 16.5 4 13.2V6.8L10 3.5Z" />
          <path d="M10 10v6.5M10 10l6-3.2M10 10 4 6.8" />
        </svg>
      );
    case "external":
      return (
        <svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M11 4.5h4.5V9M15.5 4.5 9 11M8.5 5.5H5.5a1.5 1.5 0 0 0-1.5 1.5v7.5A1.5 1.5 0 0 0 5.5 16H13a1.5 1.5 0 0 0 1.5-1.5v-3" />
        </svg>
      );
    case "connection_pool":
      return (
        <svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3.5" y="4" width="13" height="12" rx="2" />
          <path d="M3.5 8.2h13M3.5 12h13M8 4v12M12 4v12" />
        </svg>
      );
  }
}

function ToolbarIcon({
  name,
}: {
  name: "select" | "connect" | "undo" | "redo" | "duplicate" | "delete" | "routing" | "replicas";
}) {
  switch (name) {
    case "select":
      return (
        <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3.5 2.5 12.5 7.2 8.2 8.4 6.8 12.8 3.5 2.5Z" />
        </svg>
      );
    case "connect":
      return (
        <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3.5 12.5 12.5 3.5M9 3.5h3.5V7" />
          <circle cx="3.5" cy="12.5" r="1.4" />
        </svg>
      );
    case "undo":
      return (
        <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M5.5 4.5 2.5 7.2l3 2.8" />
          <path d="M3 7.2h6.8a3.2 3.2 0 1 1 0 6.4H7.5" />
        </svg>
      );
    case "redo":
      return (
        <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M10.5 4.5 13.5 7.2l-3 2.8" />
          <path d="M13 7.2H6.2a3.2 3.2 0 1 0 0 6.4h2.3" />
        </svg>
      );
    case "duplicate":
      return (
        <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <rect x="5.5" y="5.5" width="7.5" height="7.5" rx="1.4" />
          <path d="M10.5 5.5V4a1.2 1.2 0 0 0-1.2-1.2H4A1.2 1.2 0 0 0 2.8 4v5.3A1.2 1.2 0 0 0 4 10.5h1.5" />
        </svg>
      );
    case "delete":
      return (
        <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 4.5h10M6 4.5V3.3c0-.4.3-.8.8-.8h2.4c.5 0 .8.4.8.8v1.2M4.5 4.5l.7 8.2c.1.5.5.8 1 .8h3.6c.5 0 .9-.3 1-.8l.7-8.2" />
        </svg>
      );
    case "routing":
      return (
        <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="3.5" cy="8" r="1.4" />
          <circle cx="12.5" cy="4.2" r="1.4" />
          <circle cx="12.5" cy="11.8" r="1.4" />
          <path d="M4.9 7.4 11.1 4.8M4.9 8.6l6.2 2.6" />
        </svg>
      );
    case "replicas":
      return (
        <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="3.2" width="10" height="3.2" rx="1" />
          <rect x="3" y="9.6" width="10" height="3.2" rx="1" />
        </svg>
      );
  }
}

const PALETTE_LABELS: Record<RegionLabNodeType, string> = {
  client: "Client origin",
  cdn: "CDN",
  lb: "Load balancer",
  gateway: "API gateway",
  app: "Application",
  worker: "Worker",
  cache: "Cache",
  queue: "Queue",
  db: "Primary DB",
  replica: "Read replica",
  storage: "Object storage",
  external: "External API",
  connection_pool: "Connection pool",
};

const PALETTE_GROUPS: ReadonlyArray<{ label: string; types: ReadonlyArray<RegionLabNodeType> }> = [
  { label: "Entry", types: ["client"] },
  { label: "Edge", types: ["cdn"] },
  { label: "Routing", types: ["lb", "gateway"] },
  { label: "Compute", types: ["app", "worker"] },
  { label: "Data", types: ["cache", "queue", "db", "replica", "storage", "external"] },
];

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (target.isContentEditable) return true;
  return Boolean(target.closest("[contenteditable='true']"));
}

function curvedOverlayPath(a: { x: number; y: number }, b: { x: number; y: number }, lift: number): string {
  const x1 = a.x + NODE_W / 2;
  const y1 = a.y + NODE_H / 2;
  const x2 = b.x + NODE_W / 2;
  const y2 = b.y + NODE_H / 2;
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2 - lift;
  return `M${x1} ${y1} Q${mx} ${my} ${x2} ${y2}`;
}

function formatFlowRate(rps: number): string {
  if (rps >= 1000) return `${Math.round(rps).toLocaleString("en-US")}/s`;
  if (rps >= 10) return `${Math.round(rps)}/s`;
  if (rps >= 1) return `${rps.toFixed(1)}/s`;
  return `${rps.toFixed(2)}/s`;
}

function flowDurationSec(rps: number): string {
  const norm = Math.min(1, Math.max(0, Math.log10(Math.max(1, rps)) / 4));
  return `${(1.85 - norm * 1.45).toFixed(2)}s`;
}

export interface RegionalCanvasProps {
  state: RegionLabEditorState;
  dispatch: Dispatch<RegionLabCommand>;
  onRequestDeleteNode: (nodeId: string) => void;
  resultLinkage?: TopologyResultLinkage | null;
  inspector?: ReactNode;
  isLoadActive?: boolean;
  onBaselineRpsChange?: (rps: number) => void;
}

type LocalCanvasPreview =
  | { kind: "viewport"; viewport: { x: number; y: number; k: number } }
  | { kind: "gesture"; gesture: RegionLabEditorState["viewState"]["activeGesture"] };

function RegionalCanvasInner({
  state,
  dispatch,
  onRequestDeleteNode,
  resultLinkage,
  inspector,
  isLoadActive = false,
  onBaselineRpsChange,
}: RegionalCanvasProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [paletteVisible,setPaletteVisible]=useState(true);
  const [paletteWidth,setPaletteWidth]=useState(244);
  const [loadFlowEnabled, setLoadFlowEnabled] = useState(true);
  const [localViewport, setLocalViewport] = useState<{ x: number; y: number; k: number } | null>(null);
  const [localGesture, setLocalGesture] = useState<RegionLabEditorState["viewState"]["activeGesture"]>(null);
  const [liveAnnouncement, setLiveAnnouncement] = useState("");
  const localViewportRef = useRef<{ x: number; y: number; k: number } | null>(null);
  const pointerGestureRef=useRef<typeof state.viewState.activeGesture>(null);
  const [pointerFrame]=useState(()=>createFrameCoalescer<LocalCanvasPreview>(
    fn=>window.requestAnimationFrame(fn),
    id=>window.cancelAnimationFrame(id),
    preview=>{
      if(preview.kind==="viewport"){
        localViewportRef.current=preview.viewport;
        setLocalViewport(preview.viewport);
      }else{
        pointerGestureRef.current=preview.gesture;
        setLocalGesture(preview.gesture);
      }
    }
  ));
  useEffect(()=>()=>pointerFrame.cancel(),[pointerFrame]);
  const [addRegion, setAddRegion] = useState<Region>(() => state.document.regions[0] ?? "us-east");
  const [dropHoverRegion, setDropHoverRegion] = useState<Region | null>(null);

  const suppressNextStageClickRef = useRef(false);

  const dragRef = useRef<
    | { kind: "pan"; startClientX: number; startClientY: number; startVx: number; startVy: number; moved: boolean }
    | {
        kind: "node";
        nodeId: string;
        originRegion: Region;
        startClientX: number;
        startClientY: number;
        startNodeX: number;
        startNodeY: number;
        moved: boolean;
      }
    | null
  >(null);

  const { document: doc, viewState, history } = state;
  const { viewport, selection, mode, connectFromNodeId, overlays, activeGesture } = viewState;
  const effectiveViewport = localViewport ?? viewport;
  const effectiveGesture = localGesture ?? activeGesture;

  const lanes = useMemo(
    () => computeRegionLanes(doc.regions, doc.graph.nodes),
    [doc.regions, doc.graph.nodes],
  );

  const nodeMap = useMemo(() => {
    const map = new Map<string, RegionLabNode>();
    for (const n of doc.graph.nodes) map.set(n.id, n);
    return map;
  }, [doc.graph.nodes]);

  const profileMap = useMemo(() => {
    const map = new Map<string, { origin: string; label: string }>();
    for (const p of doc.profiles) map.set(`${p.id}@${p.version}`, { origin: p.origin, label: p.label });
    return map;
  }, [doc.profiles]);

  const outageSet = useMemo(
    () => new Set(doc.outage?.affectedNodeIds ?? []),
    [doc.outage],
  );

  const hasPrimaryDb = useMemo(
    () => doc.graph.nodes.some((n) => n.type === "db"),
    [doc.graph.nodes],
  );

  const poolCount = useMemo(
    () => doc.graph.nodes.filter((n) => n.type === "connection_pool").length,
    [doc.graph.nodes],
  );

  const nodeDisplayPos = useCallback(
    (node: RegionLabNode) => {
      if (effectiveGesture && effectiveGesture.nodeId === node.id) {
        return { x: effectiveGesture.x, y: effectiveGesture.y };
      }
      return { x: node.x, y: node.y };
    },
    [effectiveGesture],
  );

  const handleFit = useCallback(() => {
    const el = stageRef.current;
    const size = el ? { w: el.clientWidth || 760, h: el.clientHeight || 460 } : { w: 760, h: 460 };
    const pts = doc.graph.nodes.map((n) => ({ x: n.x, y: n.y }));
    dispatch({ type: "SET_VIEWPORT", viewport: fit(pts, size) });
  }, [doc.graph.nodes, dispatch]);

  const handleFocusSelected = useCallback(() => {
    const el = stageRef.current;
    const size = el ? { w: el.clientWidth || 760, h: el.clientHeight || 460 } : { w: 760, h: 460 };
    const nextViewport = computeFocusViewport(doc, selection, size, viewport);
    if (nextViewport) {
      dispatch({ type: "SET_VIEWPORT", viewport: nextViewport });
    }
  }, [doc, selection, viewport, dispatch]);

  // Fit viewport once on initial mount
  const didInitialFit = useRef(false);
  useEffect(() => {
    if (didInitialFit.current) return;
    didInitialFit.current = true;
    handleFit();
  }, [handleFit]);

  // Keyboard shortcuts (strictly ignoring inputs/textareas/selects/contenteditable)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isEditableElement(e.target)) return;

      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        dispatch({ type: e.shiftKey ? "REDO" : "UNDO" });
        return;
      }
      if (mod && e.key.toLowerCase() === "y") {
        e.preventDefault();
        dispatch({ type: "REDO" });
        return;
      }
      if (e.key === "Escape") {
        if (connectFromNodeId) {
          dispatch({ type: "SET_CONNECT_FROM", nodeId: null });
        } else if (mode === "connect_request") {
          dispatch({ type: "SET_MODE", mode: "select" });
        } else if (selection) {
          dispatch({ type: "SET_SELECTION", selection: null });
        }
        return;
      }
      if (!mod && e.key.toLowerCase() === "f" && selection) {
        e.preventDefault();
        handleFocusSelected();
        return;
      }
      if (!mod && !e.altKey && e.key.toLowerCase() === "l") {
        e.preventDefault();
        setLoadFlowEnabled((v) => !v);
        return;
      }
      if (e.key === "Delete" || e.key === "Backspace") {
        if (!selection) return;
        if (selection.kind === "edge") {
          e.preventDefault();
          dispatch({ type: "DISCONNECT_EDGE", id: selection.id });
        } else if (selection.kind === "node") {
          e.preventDefault();
          onRequestDeleteNode(selection.id);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [connectFromNodeId, dispatch, handleFocusSelected, mode, onRequestDeleteNode, selection]);

  const computeNextPositionInRegion = useCallback(
    (region: Region): { x: number; y: number } => placeNodeInRegionLane(doc, region),
    [doc],
  );

  const handlePaletteClick = (nodeType: RegionLabNodeType) => {
    const pos = computeNextPositionInRegion(addRegion);
    dispatch({
      type: "ADD_NODE",
      nodeType,
      region: addRegion,
      x: pos.x,
      y: pos.y,
    });
  };

  const handlePaletteDragStart = (e: DragEvent<HTMLButtonElement>, nodeType: RegionLabNodeType) => {
    e.dataTransfer.setData("application/x-region-lab-node-type", nodeType);
    e.dataTransfer.effectAllowed = "copy";
  };

  const stageWorldPoint = (clientX: number, clientY: number) => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return world({ x: clientX - rect.left, y: clientY - rect.top }, effectiveViewport);
  };

  const handleStageDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer.types.includes("application/x-region-lab-node-type")) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    const pt = stageWorldPoint(e.clientX, e.clientY);
    setDropHoverRegion(findRegionAtPoint(lanes, pt.x, pt.y) ?? addRegion);
  };

  const handleStageDrop = (e: DragEvent<HTMLDivElement>) => {
    const rawType = e.dataTransfer.getData("application/x-region-lab-node-type");
    setDropHoverRegion(null);
    if (!rawType) return;
    e.preventDefault();
    const pt = stageWorldPoint(e.clientX, e.clientY);
    const targetRegion = findRegionAtPoint(lanes, pt.x, pt.y) ?? addRegion;
    dispatch({
      type: "ADD_NODE",
      nodeType: rawType as RegionLabNodeType,
      region: targetRegion,
      x: snap(pt.x - NODE_W / 2),
      y: snap(pt.y - NODE_H / 2),
    });
  };

  const handleStagePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest("[data-rl-node='true']") || target.closest("[data-rl-edge='true']")) {
      return;
    }
    suppressNextStageClickRef.current = false;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointerFrame.cancel();pointerGestureRef.current=null;
    dragRef.current = {
      kind: "pan",
      startClientX: e.clientX,
      startClientY: e.clientY,
      startVx: viewport.x,
      startVy: viewport.y,
      moved: false,
    };
  };

  const handleNodePointerDown = (e: ReactPointerEvent<HTMLDivElement>, node: RegionLabNode) => {
    if (e.button !== 0) return;
    e.stopPropagation();

    if (mode === "connect_request") {
      if (!connectFromNodeId) {
        dispatch({ type: "SET_CONNECT_FROM", nodeId: node.id });
      } else if (connectFromNodeId === node.id) {
        dispatch({ type: "SET_CONNECT_FROM", nodeId: null });
      } else {
        dispatch({ type: "CONNECT_EDGE", from: connectFromNodeId, to: node.id });
      }
      return;
    }

    dispatch({ type: "SET_SELECTION", selection: { kind: "node", id: node.id } });
    e.currentTarget.setPointerCapture(e.pointerId);
    pointerFrame.cancel();pointerGestureRef.current=null;
    dragRef.current = {
      kind: "node",
      nodeId: node.id,
      originRegion: node.region,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startNodeX: node.x,
      startNodeY: node.y,
      moved: false,
    };
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;

    if (drag.kind === "pan") {
      const dx = e.clientX - drag.startClientX;
      const dy = e.clientY - drag.startClientY;
      if (!drag.moved && Math.hypot(dx, dy) >= 3) {
        drag.moved = true;
      }
      const nextViewport = { x: drag.startVx + dx, y: drag.startVy + dy, k: effectiveViewport.k };
      localViewportRef.current = nextViewport;
      pointerFrame.push({ kind: "viewport", viewport: nextViewport });
      return;
    }

    const dx = (e.clientX - drag.startClientX) / effectiveViewport.k;
    const dy = (e.clientY - drag.startClientY) / effectiveViewport.k;
    if (!drag.moved && Math.hypot(dx, dy) < 3) return;
    drag.moved = true;

    const nx = snap(drag.startNodeX + dx);
    const ny = snap(drag.startNodeY + dy);
    const centerRegion = findRegionAtPoint(lanes, nx + NODE_W / 2, ny + NODE_H / 2);
    const gesture={nodeId:drag.nodeId,x:nx,y:ny,hoverRegion:centerRegion};
    pointerGestureRef.current=gesture;pointerFrame.push({kind:"gesture",gesture});
  };

  const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if(dragRef.current)handlePointerMove(event);
    pointerFrame.flush();
    const drag = dragRef.current;
    dragRef.current = null;
    if (!drag) return;

    if (drag.kind === "pan") {
      const committedViewport = localViewportRef.current;
      localViewportRef.current = null;
      setLocalViewport(null);
      if (drag.moved && committedViewport) {
        suppressNextStageClickRef.current = true;
        dispatch({ type: "SET_VIEWPORT", viewport: committedViewport });
        setLiveAnnouncement("Canvas panned.");
      }
      return;
    }

    const gesture = pointerGestureRef.current ?? effectiveGesture;
    pointerGestureRef.current=null;
    setLocalGesture(null);
    if (!drag.moved) {
      if (activeGesture) dispatch({ type: "SET_ACTIVE_GESTURE", gesture: null });
      return;
    }

    if (!gesture || gesture.nodeId !== drag.nodeId) return;

    const targetRegion = gesture.hoverRegion;
    const movedLabel = nodeMap.get(drag.nodeId)?.label ?? drag.nodeId;
    if (targetRegion && targetRegion !== drag.originRegion) {
      dispatch({
        type: "MOVE_NODE_REGION",
        id: drag.nodeId,
        targetRegion,
        x: gesture.x,
        y: gesture.y,
      });
      setLiveAnnouncement(`Moved ${movedLabel} to ${targetRegion}.`);
    } else {
      const originLane = lanes.find((l) => l.region === drag.originRegion);
      const clampedY =
        originLane && !targetRegion
          ? snap(
              Math.max(
                originLane.y + LANE_PAD_TOP,
                Math.min(originLane.y + originLane.h - LANE_PAD_BOTTOM - NODE_H, gesture.y),
              ),
            )
          : gesture.y;
      dispatch({
        type: "MOVE_NODE_POSITION",
        id: drag.nodeId,
        x: gesture.x,
        y: clampedY,
      });
      setLiveAnnouncement(`Moved ${movedLabel} to coordinates ${gesture.x}, ${clampedY}.`);
    }
  };

  const handleWheel = (e: ReactWheelEvent<HTMLDivElement>) => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return;
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
    const next = zoomAt({ x: e.clientX - rect.left, y: e.clientY - rect.top }, viewport, factor);
    dispatch({ type: "SET_VIEWPORT", viewport: next });
  };

  const zoomBy = (factor: number) => {
    const el = stageRef.current;
    const center = el ? { x: el.clientWidth / 2, y: el.clientHeight / 2 } : { x: 380, y: 230 };
    dispatch({ type: "SET_VIEWPORT", viewport: zoomAt(center, viewport, factor) });
  };

  const clientByRegion = useMemo(() => {
    const map = new Map<Region, RegionLabNode>();
    for (const n of doc.graph.nodes) {
      if (n.type === "client") map.set(n.region, n);
    }
    return map;
  }, [doc.graph.nodes]);

  const routingOverlayEdges = useMemo(() => {
    if (!overlays.routingArrows) return [];
    const seen = new Set<string>();
    const items: Array<{ key: string; from: RegionLabNode; to: RegionLabNode; kind: "primary" | "fallback" }> = [];
    for (const route of doc.routing) {
      const client = clientByRegion.get(route.originRegion);
      if (!client) continue;
      const primary = nodeMap.get(route.primaryEntryNodeId);
      if (primary) {
        const key = `p:${client.id}:${primary.id}`;
        if (!seen.has(key)) {
          seen.add(key);
          items.push({ key, from: client, to: primary, kind: "primary" });
        }
      }
      for (const fbId of route.fallbackEntryNodeIds) {
        const fb = nodeMap.get(fbId);
        if (fb) {
          const key = `f:${client.id}:${fb.id}`;
          if (!seen.has(key)) {
            seen.add(key);
            items.push({ key, from: client, to: fb, kind: "fallback" });
          }
        }
      }
    }
    return items;
  }, [clientByRegion, doc.routing, nodeMap, overlays.routingArrows]);

  const replicaOverlayEdges = useMemo(() => {
    if (!overlays.replicaLinks) return [];
    const items: Array<{ key: string; from: RegionLabNode; to: RegionLabNode }> = [];
    for (const n of doc.graph.nodes) {
      if (n.type === "replica" && n.primaryNodeId) {
        const primary = nodeMap.get(n.primaryNodeId);
        if (primary) items.push({ key: `rep:${primary.id}:${n.id}`, from: primary, to: n });
      }
    }
    return items;
  }, [doc.graph.nodes, nodeMap, overlays.replicaLinks]);

  const baselineRps = Math.max(0, doc.workload?.baselineRps ?? 0);
  const loadFlowPressed = loadFlowEnabled || isLoadActive;
  const activeLoadFlow = loadFlowPressed && baselineRps > 0;

  const edgeFlowRates = useMemo(() => {
    const routeRps = new Map<string, number>();
    const edgeRps = new Map<string, number>();
    if (!activeLoadFlow) return { routeRps, edgeRps };

    const regionShare = new Map<Region, number>();
    for (const rs of doc.workload?.regionalShares ?? []) {
      regionShare.set(rs.region, rs.shareBps / 10000);
    }
    const opShare = new Map<string, number>();
    for (const op of doc.workload?.operations ?? []) {
      opShare.set(op.id, op.shareBps / 10000);
    }

    let frontier = new Map<string, number>();
    const defaultRegionShare = 1 / Math.max(1, doc.regions.length);
    const defaultOpShare = 1 / Math.max(1, doc.workload?.operations?.length ?? 1);
    for (const route of doc.routing) {
      const rps =
        baselineRps *
        (regionShare.get(route.originRegion) ?? defaultRegionShare) *
        (opShare.get(route.operationId) ?? defaultOpShare);
      if (rps <= 0) continue;
      const client = clientByRegion.get(route.originRegion);
      if (client) {
        const rKey = `p:${client.id}:${route.primaryEntryNodeId}`;
        routeRps.set(rKey, (routeRps.get(rKey) ?? 0) + rps);
      }
      const fKey = `${route.primaryEntryNodeId}\0${route.operationId}`;
      frontier.set(fKey, (frontier.get(fKey) ?? 0) + rps);
    }

    const outgoingByNode = new Map<string, typeof doc.graph.edges>();
    for (const edge of doc.graph.edges) {
      const list = outgoingByNode.get(edge.from);
      if (list) list.push(edge);
      else outgoingByNode.set(edge.from, [edge]);
    }

    for (let hop = 0; hop < 12 && frontier.size > 0; hop++) {
      const next = new Map<string, number>();
      for (const [key, incoming] of frontier) {
        if (incoming <= 0.001) continue;
        const sep = key.indexOf("\0");
        const nodeId = key.slice(0, sep);
        const opId = key.slice(sep + 1);
        const outgoing = (outgoingByNode.get(nodeId) ?? []).filter((e) => e.operationIds.includes(opId));
        if (outgoing.length === 0) continue;

        const weighted = outgoing.filter((e) => e.dispatch === "weighted_one");
        const totalWeight = weighted.reduce((acc, e) => acc + Math.max(1, e.weight), 0);
        for (const e of outgoing) {
          const share =
            e.dispatch === "weighted_one" && totalWeight > 0
              ? incoming * (Math.max(1, e.weight) / totalWeight)
              : incoming;
          if (share <= 0.001) continue;
          edgeRps.set(e.id, (edgeRps.get(e.id) ?? 0) + share);
          const nKey = `${e.to}\0${opId}`;
          next.set(nKey, (next.get(nKey) ?? 0) + share);
        }
      }
      frontier = next;
    }

    return { routeRps, edgeRps };
  }, [activeLoadFlow, baselineRps, clientByRegion, doc.graph.edges, doc.regions.length, doc.routing, doc.workload]);

  const diagnosticNodeIds = useMemo(() => {
    const ids = new Set<string>();
    if (!state.diagnostics?.length) return ids;
    for (const d of state.diagnostics) {
      for (const n of doc.graph.nodes) {
        if (d.path.includes(n.id) || d.message.includes(n.id)) {
          ids.add(n.id);
        }
      }
    }
    return ids;
  }, [doc.graph.nodes, state.diagnostics]);

  const connectFromNode = connectFromNodeId ? nodeMap.get(connectFromNodeId) : null;
  const atNodeLimit = doc.graph.nodes.length >= REGION_LAB_LIMITS.maxNodes;

  return (
    <section className="rl-canvas-shell" aria-label="Interactive regional architecture canvas">
      {mode === "connect_request" && (
        <div className="rl-connect-banner" role="status">
          {connectFromNode ? (
            <>
              Connecting from <strong>{connectFromNode.label}</strong> — click a target component (or press Esc to
              cancel).
            </>
          ) : (
            <>
              Connect mode active — click a source component (non-client, non-leaf), then click a target component.
              Client routing is configured separately.
            </>
          )}
        </div>
      )}

      <div className="rl-canvas-main" data-palette-hidden={!paletteVisible} data-has-inspector={Boolean(inspector)} style={{"--rl-palette-width":paletteWidth+"px"} as CSSProperties}>
        <aside id="region-lab-palette" className="rl-palette" aria-label="Component palette" hidden={!paletteVisible}>
          <div className="rl-palette-top">
            <label className="rl-palette-region">
              Target region
              <select value={addRegion} onChange={(e) => setAddRegion(e.target.value as Region)}>
                {REGIONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                    {doc.regions.includes(r) ? "" : " (activate)"}
                  </option>
                ))}
              </select>
            </label>
            <p className="rl-palette-hint">{V1_NODE_TYPES.length} types · Click or drag onto a lane.</p>
          </div>

          <div className="rl-palette-list">
            {PALETTE_GROUPS.map((group) => (
              <div key={group.label} className="rl-palette-group">
                <h4 className="rl-palette-group-label">{group.label}</h4>
                {group.types.map((type) => {
                  const isClient = type === "client";
                  const isSecondDb = type === "db" && hasPrimaryDb;
                  const isReplicaWithoutDb = type === "replica" && !hasPrimaryDb;
                  const disabled = atNodeLimit || isClient || isSecondDb || isReplicaWithoutDb;
                  const reason = isClient
                    ? "Auto-created per active region"
                    : isSecondDb
                      ? "Single primary DB per scenario"
                      : isReplicaWithoutDb
                        ? "Requires a primary DB first"
                        : atNodeLimit
                          ? "36-node limit reached"
                          : undefined;
                  return (
                    <button
                      key={type}
                      type="button"
                      className="rl-palette-item"
                      draggable={!disabled}
                      disabled={disabled}
                      title={reason ?? `Add ${PALETTE_LABELS[type]} (${type})`}
                      onDragStart={(e) => handlePaletteDragStart(e, type)}
                      onClick={() => handlePaletteClick(type)}
                    >
                      <span className="rl-palette-icon" aria-hidden="true">
                        <NodeTypeIcon type={type} />
                      </span>
                      <span>
                        <b>{PALETTE_LABELS[type]}</b>
                        <small>{reason ?? type}</small>
                      </span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>

          <div className="rl-palette-v2" aria-label="Stage 9 M3a connection pools, M3b circuit breakers, and M3c retry budgets">
            <h4>Resources &amp; policies (V2 · M3a–M3c)</h4>
            {doc.schemaVersion === 1 ? (
              <div className="rl-palette-upgrade">
                <p className="rl-palette-hint">
                  Draft is on <code>schemaVersion 1</code>. Upgrade explicitly to add M3a connection pools, M3b edge
                  circuit breakers, and M3c shared retry budgets.
                </p>
                <button
                  type="button"
                  className="rl-palette-item rl-palette-upgrade-btn"
                  onClick={() => dispatch({ type: "UPGRADE_TO_V2" })}
                >
                  <span className="rl-palette-icon" aria-hidden="true">
                    ↑
                  </span>
                  <span>
                    <b>Upgrade draft to V2</b>
                    <small>Enables M3a pools, M3b breakers &amp; M3c budgets</small>
                  </span>
                </button>
              </div>
            ) : (
              (() => {
                const atPoolLimit = poolCount >= M3A_POOL_LIMITS.maxPools;
                const poolDisabled = atNodeLimit || !hasPrimaryDb || atPoolLimit;
                const poolReason = !hasPrimaryDb
                  ? "Requires a primary DB first"
                  : atPoolLimit
                    ? `Max ${M3A_POOL_LIMITS.maxPools} pools per scenario`
                    : atNodeLimit
                      ? "36-node limit reached"
                      : undefined;
                const breakerCount = doc.extensions?.circuitBreakers?.length ?? 0;
                const retryBudgetCount = doc.extensions?.retryBudgets?.length ?? 0;
                return (
                  <>
                    <button
                      type="button"
                      className="rl-palette-item rl-palette-item-pool"
                      draggable={!poolDisabled}
                      disabled={poolDisabled}
                      title={poolReason ?? "Add bounded DB Connection pool (M3a)"}
                      onDragStart={(e) => handlePaletteDragStart(e, "connection_pool")}
                      onClick={() => handlePaletteClick("connection_pool")}
                    >
                      <span className="rl-palette-icon" aria-hidden="true">
                        <NodeTypeIcon type="connection_pool" />
                      </span>
                      <span>
                        <b>{PALETTE_LABELS.connection_pool}</b>
                        <small>{poolReason ?? `pool (${poolCount}/${M3A_POOL_LIMITS.maxPools})`}</small>
                      </span>
                    </button>
                    <p className="rl-palette-hint">
                      Circuit breakers ({breakerCount}/16): select any sync request edge to attach or edit an M3b
                      breaker policy.
                    </p>
                    <p className="rl-palette-hint">
                      Retry budgets ({retryBudgetCount}/{M3C_RETRY_LIMITS.maxBudgets}): configure M3c global, regional,
                      or per-operation retry budgets in the Shared retry budgets panel below.
                    </p>
                  </>
                );
              })()
            )}
          </div>
        </aside>

        <div className="rl-stage-wrap">
          <div className="rl-canvas-toolbar" role="toolbar" aria-label="Canvas controls">
            <div className="rl-toolbar-pill rl-toolbar-pill-main">
              <div className="rl-canvas-toolbar-group">
                <button
                  type="button"
                  className={mode === "select" ? "rl-tool-active" : ""}
                  aria-pressed={mode === "select"}
                  onClick={() => dispatch({ type: "SET_MODE", mode: "select" })}
                >
                  <ToolbarIcon name="select" />
                  <span>Select</span>
                </button>
                <button
                  type="button"
                  aria-label="Connect request"
                  className={mode === "connect_request" ? "rl-tool-active" : ""}
                  aria-pressed={mode === "connect_request"}
                  onClick={() => dispatch({ type: "SET_MODE", mode: "connect_request" })}
                >
                  <ToolbarIcon name="connect" />
                  <span aria-hidden="true">Connect</span>
                </button>
              </div>

              <span className="rl-toolbar-sep" aria-hidden="true" />

              <div className="rl-canvas-toolbar-group">
                <button
                  type="button"
                  disabled={history.undoStack.length === 0}
                  onClick={() => dispatch({ type: "UNDO" })}
                  title="Undo (Ctrl+Z)"
                >
                  <ToolbarIcon name="undo" />
                  <span>Undo{history.undoStack.length > 0 ? ` (${history.undoStack.length})` : ""}</span>
                </button>
                <button
                  type="button"
                  disabled={history.redoStack.length === 0}
                  onClick={() => dispatch({ type: "REDO" })}
                  title="Redo (Ctrl+Shift+Z)"
                >
                  <ToolbarIcon name="redo" />
                  <span>Redo</span>
                </button>
              </div>

              <span className="rl-toolbar-sep" aria-hidden="true" />

              <div className="rl-canvas-toolbar-group">
                <button
                  type="button"
                  disabled={!selection || selection.kind !== "node" || atNodeLimit || nodeMap.get(selection.id)?.type === "client" || nodeMap.get(selection.id)?.type === "db"}
                  onClick={() => {
                    if (selection?.kind === "node") dispatch({ type: "DUPLICATE_NODE", id: selection.id });
                  }}
                  title="Duplicate selected component"
                >
                  <ToolbarIcon name="duplicate" />
                  <span>Duplicate</span>
                </button>
                <button
                  type="button"
                  disabled={
                    !selection ||
                    (selection.kind !== "node" && selection.kind !== "edge") ||
                    (selection.kind === "node" && nodeMap.get(selection.id)?.type === "client")
                  }
                  onClick={() => {
                    if (!selection) return;
                    if (selection.kind === "node") onRequestDeleteNode(selection.id);
                    else if (selection.kind === "edge") dispatch({ type: "DISCONNECT_EDGE", id: selection.id });
                  }}
                  title="Delete selected item (Del)"
                >
                  <ToolbarIcon name="delete" />
                  <span>Delete</span>
                </button>
              </div>
            </div>

            <div className="rl-toolbar-pill rl-toolbar-pill-overlays">
              <div className="rl-canvas-toolbar-group">
                <button
                  type="button"
                  aria-label="Routing arrows"
                  className={overlays.routingArrows ? "rl-tool-active" : ""}
                  aria-pressed={overlays.routingArrows}
                  onClick={() => dispatch({ type: "TOGGLE_OVERLAY", overlay: "routingArrows" })}
                >
                  <ToolbarIcon name="routing" />
                  <span aria-hidden="true">Routing</span>
                </button>
                <button
                  type="button"
                  aria-label="Replica links"
                  className={overlays.replicaLinks ? "rl-tool-active" : ""}
                  aria-pressed={overlays.replicaLinks}
                  onClick={() => dispatch({ type: "TOGGLE_OVERLAY", overlay: "replicaLinks" })}
                >
                  <ToolbarIcon name="replicas" />
                  <span aria-hidden="true">Replicas</span>
                </button>
                <button
                  type="button"
                  aria-label="Load flow (L)"
                  className={loadFlowPressed ? "rl-tool-active rl-tool-loadflow" : "rl-tool-loadflow"}
                  aria-pressed={loadFlowPressed}
                  onClick={() => setLoadFlowEnabled((v) => !v)}
                  title="Toggle illustrative load-flow arrows and labels (L)"
                >
                  <span className="rl-loadflow-dot" aria-hidden="true" />
                  <span aria-hidden="true">Load Flow</span>
                </button>
              </div>
              <span className="rl-toolbar-sep" aria-hidden="true" />
              <span className="rl-canvas-quota" aria-live="polite">
                {doc.graph.nodes.length}/{REGION_LAB_LIMITS.maxNodes} nodes
              </span>
            </div>
          </div>

          <div
            ref={stageRef}
            className={`rl-stage${mode === "connect_request" ? " rl-stage-connect" : ""}`}
          data-rl-dragging={effectiveGesture ? "true" : undefined}
          role="application"
          aria-label="Regional topology stage. Drag background to pan, wheel to zoom, drag components to reposition or move between regions."
          onDragOver={handleStageDragOver}
          onDragLeave={() => setDropHoverRegion(null)}
          onDrop={handleStageDrop}
          onPointerDown={handleStagePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={()=>{pointerFrame.cancel();pointerGestureRef.current=null;localViewportRef.current=null;dragRef.current=null;setLocalViewport(null);setLocalGesture(null);if(activeGesture)dispatch({type:"SET_ACTIVE_GESTURE",gesture:null});setLiveAnnouncement("Gesture cancelled.");}}
          onWheel={handleWheel}
          onClick={(e) => {
            if (suppressNextStageClickRef.current) {
              suppressNextStageClickRef.current = false;
              return;
            }
            if (e.target === e.currentTarget) {
              dispatch({ type: "SET_SELECTION", selection: null });
            }
          }}
        >
          <div
            className="rl-world"
            style={{
              transform: `translate(${effectiveViewport.x}px, ${effectiveViewport.y}px) scale(${effectiveViewport.k})`,
            }}
          >
            {/* Dynamic region lane containers */}
            {lanes.map((lane) => {
              const isDropTarget =
                dropHoverRegion === lane.region ||
                (effectiveGesture?.hoverRegion === lane.region &&
                  nodeMap.get(effectiveGesture.nodeId)?.region !== lane.region);
              return (
                <div
                  key={lane.region}
                  className={`rl-region-lane${lane.active ? "" : " rl-region-lane-inactive"}${isDropTarget ? " rl-region-lane-hover" : ""}`}
                  style={{ left: lane.x, top: lane.y, width: lane.w, height: lane.h }}
                  data-region={lane.region}
                >
                  <div className="rl-region-lane-header">
                    <span className="rl-dot" />
                    <strong>{lane.region}</strong>
                    <small>
                      {lane.active
                        ? `${doc.graph.nodes.filter((n) => n.region === lane.region).length} components`
                        : "Inactive — drop a component to activate"}
                    </small>
                  </div>
                </div>
              );
            })}

            {/* SVG layer: request edges + routing overlay + replica links */}
            <svg className="rl-edge-svg" width="1" height="1" overflow="visible" aria-hidden="true">
              <defs>
                <marker
                  id="rl-arrow-sync"
                  viewBox="0 0 10 10"
                  refX="9"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--rl-edge)" />
                </marker>
                <marker
                  id="rl-arrow-async"
                  viewBox="0 0 10 10"
                  refX="9"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--rl-edge-async)" />
                </marker>
                <marker
                  id="rl-arrow-route"
                  viewBox="0 0 10 10"
                  refX="9"
                  refY="5"
                  markerWidth="5"
                  markerHeight="5"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--rl-muted)" />
                </marker>
                <marker
                  id="rl-arrow-replica"
                  viewBox="0 0 10 10"
                  refX="9"
                  refY="5"
                  markerWidth="5"
                  markerHeight="5"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--rl-edge-replica)" />
                </marker>
              </defs>

              {/* Routing overlay (dotted, non-request) */}
              {routingOverlayEdges.map((item) => {
                const a = nodeDisplayPos(item.from);
                const b = nodeDisplayPos(item.to);
                const d = curvedOverlayPath(a, b, item.kind === "primary" ? 26 : -28);
                const rps = item.kind === "primary" ? (edgeFlowRates.routeRps.get(item.key) ?? 0) : 0;
                const animateRoute = activeLoadFlow && item.kind === "primary" && rps > 0;
                return (
                  <path
                    key={item.key}
                    d={d}
                    fill="none"
                    className={animateRoute ? "rl-edge-flow" : undefined}
                    style={animateRoute ? ({ "--rl-flow-dur": flowDurationSec(rps) } as CSSProperties) : undefined}
                    stroke="var(--rl-edge)"
                    strokeWidth={item.kind === "primary" ? 1.5 : 1.2}
                    strokeDasharray={animateRoute ? "4 3" : item.kind === "primary" ? "3 4" : "2 6"}
                    opacity={animateRoute ? 0.8 : item.kind === "primary" ? 0.65 : 0.4}
                    markerEnd="url(#rl-arrow-route)"
                  />
                );
              })}

              {/* Replica association overlay */}
              {replicaOverlayEdges.map((item) => {
                const a = nodeDisplayPos(item.from);
                const b = nodeDisplayPos(item.to);
                const d = curvedOverlayPath(a, b, 32);
                return (
                  <path
                    key={item.key}
                    d={d}
                    fill="none"
                    className={activeLoadFlow ? "rl-edge-flow" : undefined}
                    style={activeLoadFlow ? ({ "--rl-flow-dur": flowDurationSec(baselineRps * 0.25) } as CSSProperties) : undefined}
                    stroke="var(--rl-edge-replica)"
                    strokeWidth={1.75}
                    strokeDasharray={activeLoadFlow ? "9 5" : "8 3 2 3"}
                    opacity={0.85}
                    markerEnd="url(#rl-arrow-replica)"
                  />
                );
              })}

              {/* Authoritative request edges */}
              {doc.graph.edges.map((edge) => {
                const from = nodeMap.get(edge.from);
                const to = nodeMap.get(edge.to);
                if (!from || !to) return null;
                const a = nodeDisplayPos(from);
                const b = nodeDisplayPos(to);
                const d = edgePath(a, b);
                const isSelected = selection?.kind === "edge" && selection.id === edge.id;
                const isAsync = edge.mode === "async";
                const edgeBreakers =
                  doc.schemaVersion === 2
                    ? (doc.extensions?.circuitBreakers ?? []).filter(
                        (cb) => cb.scope.edgeId === edge.id,
                      )
                    : [];
                const activeBreakerCount = edgeBreakers.filter((cb) => cb.enabled).length;
                const midX = (a.x + b.x + NODE_W) / 2;
                const midY = (a.y + b.y + NODE_H) / 2;
                const flowRps = edgeFlowRates.edgeRps.get(edge.id) ?? 0;
                const animateEdge = activeLoadFlow && flowRps > 0;
                const edgeStroke = isSelected ? "var(--rl-accent)" : isAsync ? "var(--rl-edge-async)" : "var(--rl-edge)";
                return (
                  <g
                    key={edge.id}
                    data-rl-edge="true"
                    data-rl-edge-breakers={edgeBreakers.length || undefined}
                    className={`rl-edge-group${isSelected ? " rl-edge-selected" : ""}`}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      dispatch({ type: "SET_SELECTION", selection: { kind: "edge", id: edge.id } });
                    }}
                  >
                    <path d={d} fill="none" stroke="transparent" strokeWidth={16} />
                    {animateEdge && (
                      <path
                        d={d}
                        fill="none"
                        stroke={edgeStroke}
                        strokeWidth={isSelected ? 3 : 2}
                        opacity={0.22}
                      />
                    )}
                    <path
                      d={d}
                      fill="none"
                      className={animateEdge ? "rl-edge-flow" : undefined}
                      style={animateEdge ? ({ "--rl-flow-dur": flowDurationSec(flowRps) } as CSSProperties) : undefined}
                      stroke={edgeStroke}
                      strokeWidth={isSelected ? 3 : 2}
                      strokeDasharray={animateEdge ? "7 7" : isAsync ? "6 4" : undefined}
                      markerEnd={isAsync ? "url(#rl-arrow-async)" : "url(#rl-arrow-sync)"}
                    />
                    {animateEdge && edgeBreakers.length === 0 && (
                      <g className="rl-edge-flow-pill" transform={`translate(${midX}, ${midY})`}>
                        <rect
                          x={-22}
                          y={-10}
                          width={44}
                          height={20}
                          rx={10}
                          className="rl-edge-flow-pill-bg"
                        />
                        <text
                          x={0}
                          y={3.5}
                          textAnchor="middle"
                          className="rl-edge-flow-label"
                        >
                          {formatFlowRate(flowRps)}
                        </text>
                      </g>
                    )}
                    {edgeBreakers.length > 0 && (
                      <g transform={`translate(${midX}, ${midY})`}>
                        <rect
                          x={-24}
                          y={-10}
                          width={48}
                          height={20}
                          rx={10}
                          fill={activeBreakerCount > 0 ? "var(--rl-raised)" : "var(--rl-panel)"}
                          stroke={activeBreakerCount > 0 ? "var(--rl-edge-async)" : "var(--rl-muted)"}
                          strokeWidth={1.25}
                        />
                        <text
                          x={0}
                          y={4}
                          textAnchor="middle"
                          fontSize={10}
                          fontFamily="var(--font-jetbrains), monospace"
                          fill={activeBreakerCount > 0 ? "var(--rl-edge-async)" : "var(--rl-muted)"}
                        >
                          {activeBreakerCount > 0
                            ? `CB×${activeBreakerCount}`
                            : "CB off"}
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}
            </svg>

            {/* Interactive component nodes */}
            {doc.graph.nodes.map((node) => {
              const pos = nodeDisplayPos(node);
              const isSelected = selection?.kind === "node" && selection.id === node.id;
              const isConnectSource = connectFromNodeId === node.id;
              const isOutage = outageSet.has(node.id);
              const isScalable = SCALABLE_NODE_TYPES.has(node.type);
              const isLeaf = LEAF_NODE_TYPES.has(node.type);
              const poolHopInfo =
                node.type === "connection_pool" ? getPoolCrossRegionHopInfo(doc, node.id) : null;
              const profile =
                node.type !== "client"
                  ? profileMap.get(`${node.profileId}@${node.profileVersion}`)
                  : null;
              const canBeConnectSource =
                mode === "connect_request" && !connectFromNodeId && node.type !== "client" && !isLeaf;

              return (
                <div
                  key={node.id}
                  data-rl-node="true"
                  role="button"
                  tabIndex={0}
                  aria-label={`${node.label}, ${node.type} in ${node.region}`}
                  aria-pressed={isSelected}
                  className={[
                    "rl-canvas-node",
                    `rl-canvas-node-${node.type}`,
                    isSelected ? "rl-canvas-node-selected" : "",
                    isConnectSource ? "rl-canvas-node-connect-src" : "",
                    isOutage ? "rl-canvas-node-outage" : "",
                    diagnosticNodeIds.has(node.id) ? "rl-canvas-node-warn" : "",
                    canBeConnectSource ? "rl-canvas-node-connectable" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  style={{ left: pos.x, top: pos.y, width: NODE_W, minHeight: NODE_H }}
                  onPointerDown={(e) => handleNodePointerDown(e, node)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      if (mode === "connect_request") {
                        if (!connectFromNodeId) {
                          dispatch({ type: "SET_CONNECT_FROM", nodeId: node.id });
                        } else if (connectFromNodeId === node.id) {
                          dispatch({ type: "SET_CONNECT_FROM", nodeId: null });
                        } else {
                          dispatch({ type: "CONNECT_EDGE", from: connectFromNodeId, to: node.id });
                        }
                      } else {
                        dispatch({ type: "SET_SELECTION", selection: { kind: "node", id: node.id } });
                      }
                    }
                  }}
                >
                  <span className="rl-canvas-node-icon" aria-hidden="true">
                    <NodeTypeIcon type={node.type} />
                  </span>
                  <div className="rl-canvas-node-body">
                    <div className="rl-canvas-node-head">
                      <b title={node.label}>{node.label}</b>
                      {diagnosticNodeIds.has(node.id) && (
                        <span className="rl-canvas-node-warn-icon" aria-hidden="true" title="Component has a validation warning">
                          <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M8 2.2 14.2 13H1.8L8 2.2Z" />
                            <path d="M8 6.3v3.2M8 11.4h.01" />
                          </svg>
                        </span>
                      )}
                    </div>
                    <small>
                      {node.type === "connection_pool"
                        ? `pool → ${node.targetDbNodeId}`
                        : node.type}
                      {node.type !== "client" &&
                        node.type !== "connection_pool" &&
                        (isScalable
                          ? ` · ${node.replicas ?? 1}×`
                          : " · single")}
                    </small>
                    <div className="rl-canvas-node-badges">
                      {profile && <span className="rl-pill">{profile.origin}</span>}
                      {isOutage && <span className="rl-pill rl-pill-warn">outage</span>}
                      {poolHopInfo?.hasCrossRegionHop && (
                        <span
                          className="rl-pill rl-pill-info"
                          title="CROSS_REGION_POOL_HOP: Cross-region network delay applies between caller, pool, and target DB."
                        >
                          cross-region hop
                        </span>
                      )}
                      {resultLinkage?.nodeById[node.id]?.isDerivedBottleneck && (
                        <span
                          className="rl-pill rl-node-bottleneck-tag"
                          data-rl-derived-bottleneck="true"
                          title={resultLinkage.derivedBottleneck?.basis ?? "Derived bottleneck indicator from recorded telemetry"}
                        >
                          Bottleneck (derived)
                        </span>
                      )}
                      {resultLinkage?.nodeById[node.id]?.recorded?.utilizationRatio != null && (
                        <span
                          className="rl-pill rl-provenance-recorded"
                          data-rl-recorded-badge="true"
                          title="Recorded utilization telemetry from latest simulation run"
                        >
                          util {(resultLinkage.nodeById[node.id].recorded!.utilizationRatio! * 100).toFixed(0)}%
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
            </div>
          </div>

          <div className="rl-stage-bottom-bar">
            <div className="rl-toolbar-pill rl-canvas-zoom-pill">
              <button type="button" onClick={() => zoomBy(1 / 1.2)} aria-label="Zoom out">
                −
              </button>
              <button
                type="button"
                onClick={() => dispatch({ type: "SET_VIEWPORT", viewport: { x: 40, y: 60, k: 1 } })}
                title="Reset zoom to 100%"
              >
                {Math.round(viewport.k * 100)}%
              </button>
              <button type="button" onClick={() => zoomBy(1.2)} aria-label="Zoom in">
                +
              </button>
              <span className="rl-toolbar-sep" aria-hidden="true" />
              <button type="button" onClick={handleFit}>
                Fit
              </button>
              <button
                type="button"
                className="rl-focus-btn"
                disabled={!selection}
                onClick={handleFocusSelected}
                title="Focus selected component (F)"
              >
                Focus selected
              </button>
            </div>

            <div className="rl-toolbar-pill rl-canvas-panel-pill">
              <button type="button" aria-expanded={paletteVisible} aria-controls="region-lab-palette" onClick={() => setPaletteVisible((v) => !v)}>
                {paletteVisible ? "Hide components" : "Show components"}
              </button>
              <label className="rl-palette-width">
                Palette width
                <input aria-label="Palette width" type="range" min={180} max={360} step={4} value={paletteWidth} disabled={!paletteVisible} onChange={(e) => setPaletteWidth(Number(e.currentTarget.value))} />
              </label>
            </div>
          </div>
        </div>
        {inspector && <div className="rl-inspector-dock">{inspector}</div>}
      </div>

      {onBaselineRpsChange && (
        <div className="rl-load-bar" role="region" aria-label="Illustrative baseline traffic load preview">
          <label className="rl-load-slider-label">
            <span>Total baseline traffic</span>
            <input
              type="range"
              aria-label="Total baseline traffic (requests per second)"
              min={0}
              max={Math.max(10000, Math.ceil((doc.workload.baselineRps || 0) / 1000) * 1000)}
              step={50}
              value={doc.workload.baselineRps}
              onChange={(e) => onBaselineRpsChange(Number(e.currentTarget.value))}
            />
            <strong>{Math.round(doc.workload.baselineRps).toLocaleString("en-US")} rps</strong>
          </label>
          <span className={`rl-load-pill${activeLoadFlow ? " rl-load-pill-on" : ""}`}>
            {isLoadActive ? "Simulation active" : activeLoadFlow ? "Load Flow" : "Load Flow off"}
          </span>
          <span className="rl-load-honesty">
            Illustrative flow from configured baseline load — not measured traffic.
          </span>
        </div>
      )}

      <div className="rl-canvas-legend">
        <span>
          <i className="rl-swatch rl-swatch-sync" /> Sync request
        </span>
        <span>
          <i className="rl-swatch rl-swatch-async" /> Async (queue)
        </span>
        <span>
          <i className="rl-swatch rl-swatch-route" /> Client routing
        </span>
        <span>
          <i className="rl-swatch rl-swatch-replica" /> Replica link
        </span>
        <span>
          <i className="rl-swatch rl-swatch-breaker" /> Circuit breaker
        </span>
        <span className="rl-canvas-shortcuts">
          Drag to pan · Wheel to zoom · F fit · L load flow · Del delete · Ctrl+Z undo
        </span>
      </div>
      <div className="rl-sr-only" role="status" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </div>
    </section>
  );
}

export const RegionalCanvas = memo(RegionalCanvasInner);
