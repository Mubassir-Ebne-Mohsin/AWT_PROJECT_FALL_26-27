"use client";

import { useId } from "react";
import { ComponentGlyph } from "@/components/canvas/component-glyph";
import { edgePath, NODE_H, NODE_W } from "@/lib/canvas/geometry";
import {
  SCALABLE_NODE_TYPES,
  type Region,
  type RegionLabNode,
  type RegionLabScenario,
} from "@/lib/region-lab/contract";
import { computeRegionLanes } from "@/lib/region-lab/layout";
import { computePreviewEdgeFlow, formatFlowRate } from "@/lib/region-lab/preview-flow";

function curvedPath(a: { x: number; y: number }, b: { x: number; y: number }, lift: number): string {
  const x1 = a.x + NODE_W / 2;
  const y1 = a.y + NODE_H / 2;
  const x2 = b.x + NODE_W / 2;
  const y2 = b.y + NODE_H / 2;
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2 - lift;
  return `M${x1} ${y1} Q${mx} ${my} ${x2} ${y2}`;
}

export function RegionTopologyPreview({
  scenario,
  title,
  loading = false,
  failed = false,
}: {
  scenario?: RegionLabScenario | null;
  title: string;
  loading?: boolean;
  failed?: boolean;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const syncMarker = `rl-prev-sync-${uid}`;
  const asyncMarker = `rl-prev-async-${uid}`;
  const routeMarker = `rl-prev-route-${uid}`;
  const nodeShadow = `rl-prev-shadow-${uid}`;

  if (loading && !scenario) {
    return (
      <div className="rl-preview-stage rl-preview-loading" aria-hidden="true">
        <span className="rl-preview-placeholder">Loading topology…</span>
      </div>
    );
  }

  const nodes = scenario?.graph?.nodes ?? [];
  const edges = scenario?.graph?.edges ?? [];
  if (!scenario || nodes.length === 0) {
    return (
      <div className="rl-preview-stage rl-preview-empty">
        <span className="rl-preview-placeholder">
          {failed ? "Preview unavailable" : "Regional topology preview"}
        </span>
        <small>
          {failed
            ? "Could not load saved graph preview"
            : "Open studio to inspect architecture"}
        </small>
      </div>
    );
  }

  const activeRegions: Region[] =
    scenario.regions?.length > 0
      ? scenario.regions
      : Array.from(new Set(nodes.map((n) => n.region)));
  const lanes = computeRegionLanes(activeRegions, nodes).filter((l) => l.active);
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const clientByRegion = new Map<Region, RegionLabNode>();
  for (const n of nodes) {
    if (n.type === "client") clientByRegion.set(n.region, n);
  }
  const outageSet = new Set(scenario.outage?.affectedNodeIds ?? []);
  const profileOriginByKey = new Map<string, string>();
  for (const p of scenario.profiles ?? []) {
    profileOriginByKey.set(`${p.id}@${p.version}`, p.origin);
  }

  const { edgeRps, basis: flowBasis } = computePreviewEdgeFlow(scenario, activeRegions);

  const xs = [
    ...nodes.map((n) => n.x),
    ...nodes.map((n) => n.x + NODE_W),
    ...lanes.map((l) => l.x),
    ...lanes.map((l) => l.x + l.w),
  ];
  const ys = [
    ...nodes.map((n) => n.y),
    ...nodes.map((n) => n.y + NODE_H + 18),
    ...lanes.map((l) => l.y),
    ...lanes.map((l) => l.y + l.h),
  ];
  const padX = 20;
  const padY = 16;
  const minX = Math.min(...xs) - padX;
  const minY = Math.min(...ys) - padY;
  const maxX = Math.max(...xs) + padX;
  const maxY = Math.max(...ys) + padY;
  const width = Math.max(360, maxX - minX);
  const height = Math.max(190, maxY - minY);

  const routingPaths: Array<{
    key: string;
    from: RegionLabNode;
    to: RegionLabNode;
    kind: "primary" | "fallback";
  }> = [];
  const seenRoute = new Set<string>();
  for (const r of scenario.routing ?? []) {
    const client = clientByRegion.get(r.originRegion);
    if (!client) continue;
    const primary = nodeMap.get(r.primaryEntryNodeId);
    if (primary) {
      const key = `p:${client.id}:${primary.id}`;
      if (!seenRoute.has(key)) {
        seenRoute.add(key);
        routingPaths.push({ key, from: client, to: primary, kind: "primary" });
      }
    }
    for (const fbId of r.fallbackEntryNodeIds ?? []) {
      const fb = nodeMap.get(fbId);
      if (!fb) continue;
      const key = `f:${client.id}:${fb.id}`;
      if (!seenRoute.has(key)) {
        seenRoute.add(key);
        routingPaths.push({ key, from: client, to: fb, kind: "fallback" });
      }
    }
  }

  const replicaPaths: Array<{ key: string; from: RegionLabNode; to: RegionLabNode }> = [];
  for (const n of nodes) {
    if (n.type === "replica" && n.primaryNodeId) {
      const primary = nodeMap.get(n.primaryNodeId);
      if (primary) replicaPaths.push({ key: `${primary.id}:${n.id}`, from: primary, to: n });
    }
  }

  return (
    <div className="rl-preview-stage">
      <svg
        className="rl-preview-svg"
        viewBox={`${minX} ${minY} ${width} ${height}`}
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label={`Regional topology for ${title}: ${activeRegions.length} regions, ${nodes.length} components, ${edges.length} connections. ${flowBasis.ariaSummary}`}
      >
        <defs>
          <filter id={nodeShadow} x="-12%" y="-12%" width="124%" height="132%">
            <feDropShadow dx="0" dy="2" stdDeviation="3" floodColor="#000000" floodOpacity="0.24" />
          </filter>
          <marker
            id={syncMarker}
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="6.5"
            markerHeight="6.5"
            orient="auto-start-reverse"
          >
            <path d="M0 1 L10 5 L0 9 z" fill="var(--rl-edge)" />
          </marker>
          <marker
            id={asyncMarker}
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="6.5"
            markerHeight="6.5"
            orient="auto-start-reverse"
          >
            <path d="M0 1 L10 5 L0 9 z" fill="var(--rl-edge-async)" />
          </marker>
          <marker
            id={routeMarker}
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="5.5"
            markerHeight="5.5"
            orient="auto-start-reverse"
          >
            <path d="M0 1 L10 5 L0 9 z" fill="var(--rl-muted)" />
          </marker>
        </defs>

        {/* Region lane containers matching Studio Console */}
        {lanes.map((lane) => {
          const regionCount = nodes.filter((n) => n.region === lane.region).length;
          const regionLabelX = lane.x + 34;
          const countX = regionLabelX + lane.region.length * 8.2 + 12;
          return (
            <g key={lane.region}>
              <rect
                x={lane.x}
                y={lane.y}
                width={lane.w}
                height={lane.h}
                rx={14}
                fill="var(--rl-studio-card)"
                fillOpacity={0.58}
                stroke="var(--rl-studio-border-strong)"
                strokeWidth={1.35}
              />
              <circle
                cx={lane.x + 19}
                cy={lane.y + 21}
                r={7.5}
                fill="var(--rl-accent)"
                fillOpacity={0.22}
              />
              <circle cx={lane.x + 19} cy={lane.y + 21} r={3.8} fill="var(--rl-accent)" />
              <text
                x={regionLabelX}
                y={lane.y + 25}
                fill="var(--rl-text)"
                fontSize={13.5}
                fontWeight={700}
              >
                {lane.region}
              </text>
              <text
                x={countX}
                y={lane.y + 25}
                fill="var(--rl-muted)"
                fontSize={12}
                fontWeight={400}
              >
                {regionCount} {regionCount === 1 ? "component" : "components"}
              </text>
            </g>
          );
        })}

        {/* Primary & fallback routing overlays */}
        {routingPaths.map((rp) => (
          <path
            key={rp.key}
            d={curvedPath(rp.from, rp.to, rp.kind === "primary" ? 22 : -26)}
            fill="none"
            stroke={rp.kind === "primary" ? "var(--rl-edge)" : "var(--rl-muted)"}
            strokeWidth={rp.kind === "primary" ? 1.6 : 1.25}
            strokeDasharray={rp.kind === "primary" ? "4 4" : "2 6"}
            opacity={rp.kind === "primary" ? 0.72 : 0.4}
            markerEnd={rp.kind === "primary" ? `url(#${routeMarker})` : undefined}
          />
        ))}

        {/* Replica sync overlays */}
        {replicaPaths.map((rp) => (
          <path
            key={rp.key}
            d={curvedPath(rp.from, rp.to, 28)}
            fill="none"
            stroke="var(--rl-edge-replica)"
            strokeWidth={1.85}
            strokeDasharray="8 4"
            opacity={0.85}
          />
        ))}

        {/* Authoritative request edges + console-style flow rate pills */}
        {edges.map((e) => {
          const from = nodeMap.get(e.from);
          const to = nodeMap.get(e.to);
          if (!from || !to) return null;
          const d = edgePath(from, to);
          const isAsync = e.mode === "async";
          const edgeStroke = isAsync ? "var(--rl-edge-async)" : "var(--rl-edge)";
          const flowRps = edgeRps.get(e.id) ?? 0;
          const midX = (from.x + to.x + NODE_W) / 2;
          const midY = (from.y + to.y + NODE_H) / 2;
          return (
            <g key={e.id}>
              <path
                d={d}
                fill="none"
                stroke={edgeStroke}
                strokeWidth={2.2}
                opacity={0.22}
              />
              <path
                d={d}
                fill="none"
                stroke={edgeStroke}
                strokeWidth={2.2}
                strokeDasharray={isAsync ? "6 4" : "7 6"}
                markerEnd={isAsync ? `url(#${asyncMarker})` : `url(#${syncMarker})`}
              />
              {flowRps > 0 && (() => {
                const flowLabel = formatFlowRate(flowRps);
                const pillW = Math.max(44, Math.ceil(flowLabel.length * 6.4 + 14));
                return (
                  <g className="rl-edge-flow-pill" transform={`translate(${midX}, ${midY})`}>
                    <title>{`Estimated offered flow: ${flowLabel}`}</title>
                    <rect
                      x={-pillW / 2}
                      y={-10}
                      width={pillW}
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
                      {flowLabel}
                    </text>
                  </g>
                );
              })()}
            </g>
          );
        })}

        {/* Studio Console-matched component node cards */}
        {nodes.map((n) => {
          const isOutage = outageSet.has(n.id);
          const isPool = n.type === "connection_pool";
          const isScalable = SCALABLE_NODE_TYPES.has(n.type);
          const profileOrigin =
            n.type !== "client"
              ? profileOriginByKey.get(`${n.profileId}@${n.profileVersion}`)
              : undefined;
          const badgeText = isOutage ? "outage" : profileOrigin;
          const cardH = badgeText ? 80 : NODE_H;
          const shortLabel = n.label.length > 17 ? n.label.slice(0, 16) + "…" : n.label;
          const subLabel =
            n.type === "connection_pool"
              ? `pool → ${n.targetDbNodeId}`
              : n.type === "client"
                ? "client"
                : `${n.type}${isScalable ? ` · ${n.replicas ?? 1}×` : " · single"}`;

          return (
            <g key={n.id} transform={`translate(${n.x} ${n.y})`} filter={`url(#${nodeShadow})`}>
              <rect
                width={NODE_W}
                height={cardH}
                rx={10}
                fill={
                  isPool
                    ? "color-mix(in srgb, var(--rl-accent) 11%, var(--rl-studio-card-2))"
                    : "var(--rl-studio-card-2)"
                }
                stroke={
                  isOutage
                    ? "var(--rl-edge-async)"
                    : isPool
                      ? "var(--rl-accent)"
                      : "var(--rl-studio-border-strong)"
                }
                strokeWidth={isOutage || isPool ? 1.8 : 1.25}
                strokeDasharray={isPool ? "5 3" : undefined}
              />

              {/* Neutral rounded-square icon tile matching Studio Console */}
              <rect
                x={12}
                y={13}
                width={28}
                height={28}
                rx={7}
                fill={
                  isPool
                    ? "color-mix(in srgb, var(--rl-accent) 18%, var(--rl-studio-card))"
                    : "var(--rl-raised)"
                }
                stroke={
                  isPool
                    ? "color-mix(in srgb, var(--rl-accent) 45%, var(--rl-studio-border))"
                    : "var(--rl-studio-border-strong)"
                }
                strokeWidth={1.1}
              />
              <g
                transform="translate(18 19)"
                color={isPool ? "var(--rl-accent)" : "var(--rl-muted)"}
              >
                {n.type === "connection_pool" ? (
                  <svg
                    width={16}
                    height={16}
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                  >
                    <rect x="3" y="3" width="8" height="8" rx="1.5" />
                    <rect x="13" y="3" width="8" height="8" rx="1.5" />
                    <rect x="3" y="13" width="8" height="8" rx="1.5" />
                    <rect x="13" y="13" width="8" height="8" rx="1.5" />
                  </svg>
                ) : (
                  <ComponentGlyph type={n.type} size={16} />
                )}
              </g>

              <text
                x={50}
                y={26}
                fill="var(--rl-text)"
                fontSize={13}
                fontWeight={600}
              >
                {shortLabel}
              </text>
              <text
                x={50}
                y={43}
                fill="var(--rl-muted)"
                fontSize={11}
              >
                {subLabel}
              </text>

              {badgeText && (
                <g transform="translate(50 53)">
                  <rect
                    x={0}
                    y={0}
                    width={Math.max(46, badgeText.length * 6.5 + 16)}
                    height={18}
                    rx={9}
                    fill="var(--rl-studio-card)"
                    stroke={isOutage ? "var(--rl-edge-async)" : "var(--rl-studio-border-strong)"}
                    strokeWidth={1.1}
                  />
                  <text
                    x={Math.max(46, badgeText.length * 6.5 + 16) / 2}
                    y={12.3}
                    textAnchor="middle"
                    fill={isOutage ? "var(--rl-edge-async)" : "var(--rl-muted)"}
                    fontSize={10}
                    fontFamily="var(--font-jetbrains), monospace"
                  >
                    {badgeText}
                  </text>
                </g>
              )}
            </g>
          );
        })}
      </svg>
      <div
        className={`rl-preview-basis${flowBasis.kind === "estimated_offered" ? " rl-preview-basis-active" : ""}`}
        data-flow-basis={flowBasis.kind}
      >
        {flowBasis.label}
      </div>
    </div>
  );
}
