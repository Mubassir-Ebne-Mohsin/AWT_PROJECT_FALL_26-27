"use client";

import { useId } from "react";
import { ComponentGlyph } from "@/components/canvas/component-glyph";
import { edgePath, NODE_H, NODE_W } from "@/lib/canvas/geometry";
import type { Region, RegionLabNode, RegionLabScenario } from "@/lib/region-lab/contract";
import { computeRegionLanes } from "@/lib/region-lab/layout";

const TYPE_LABELS: Record<RegionLabNode["type"], string> = {
  client: "Clients",
  cdn: "CDN",
  lb: "Load balancer",
  gateway: "API gateway",
  app: "Application",
  worker: "Worker",
  cache: "Cache",
  queue: "Queue",
  db: "Primary DB",
  replica: "Read replica",
  storage: "Storage",
  external: "External API",
  connection_pool: "Conn pool",
};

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
}: {
  scenario?: RegionLabScenario | null;
  title: string;
  loading?: boolean;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const syncMarker = `rl-prev-sync-${uid}`;
  const asyncMarker = `rl-prev-async-${uid}`;
  const routeMarker = `rl-prev-route-${uid}`;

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
        <span className="rl-preview-placeholder">Regional topology preview</span>
        <small>Open studio to inspect architecture</small>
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

  const xs = [
    ...nodes.map((n) => n.x),
    ...nodes.map((n) => n.x + NODE_W),
    ...lanes.map((l) => l.x),
    ...lanes.map((l) => l.x + l.w),
  ];
  const ys = [
    ...nodes.map((n) => n.y),
    ...nodes.map((n) => n.y + NODE_H),
    ...lanes.map((l) => l.y),
    ...lanes.map((l) => l.y + l.h),
  ];
  const padX = 36;
  const padY = 26;
  const minX = Math.min(...xs) - padX;
  const minY = Math.min(...ys) - padY;
  const maxX = Math.max(...xs) + padX;
  const maxY = Math.max(...ys) + padY;
  const width = Math.max(360, maxX - minX);
  const height = Math.max(190, maxY - minY);

  const routingPaths: Array<{ key: string; from: RegionLabNode; to: RegionLabNode }> = [];
  const seenRoute = new Set<string>();
  for (const r of scenario.routing ?? []) {
    const client = clientByRegion.get(r.originRegion);
    const primary = nodeMap.get(r.primaryEntryNodeId);
    if (!client || !primary) continue;
    const key = `${client.id}:${primary.id}`;
    if (seenRoute.has(key)) continue;
    seenRoute.add(key);
    routingPaths.push({ key, from: client, to: primary });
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
        aria-label={`Regional topology for ${title}: ${activeRegions.length} regions, ${nodes.length} components, ${edges.length} connections`}
      >
        <defs>
          <marker
            id={syncMarker}
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto-start-reverse"
          >
            <path d="M0 1 L10 5 L0 9 z" fill="var(--rl-edge)" />
          </marker>
          <marker
            id={asyncMarker}
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto-start-reverse"
          >
            <path d="M0 1 L10 5 L0 9 z" fill="var(--rl-edge-async)" />
          </marker>
          <marker
            id={routeMarker}
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M0 1 L10 5 L0 9 z" fill="var(--rl-muted)" />
          </marker>
        </defs>

        {lanes.map((lane) => (
          <g key={lane.region}>
            <rect
              x={lane.x}
              y={lane.y}
              width={lane.w}
              height={lane.h}
              rx={14}
              fill="var(--rl-panel)"
              fillOpacity={0.34}
              stroke="var(--rl-line)"
              strokeWidth={1.6}
            />
            <circle cx={lane.x + 18} cy={lane.y + 18} r={4} fill="var(--rl-edge)" />
            <text
              x={lane.x + 29}
              y={lane.y + 22}
              fill="var(--rl-text)"
              fontSize={13}
              fontWeight={700}
              fontFamily="var(--font-jetbrains), monospace"
            >
              {lane.region}
            </text>
          </g>
        ))}

        {routingPaths.map((rp) => (
          <path
            key={rp.key}
            d={curvedPath(rp.from, rp.to, 22)}
            fill="none"
            stroke="var(--rl-muted)"
            strokeWidth={1.8}
            strokeDasharray="4 4"
            opacity={0.7}
            markerEnd={`url(#${routeMarker})`}
          />
        ))}

        {replicaPaths.map((rp) => (
          <path
            key={rp.key}
            d={curvedPath(rp.from, rp.to, 28)}
            fill="none"
            stroke="var(--rl-edge-replica)"
            strokeWidth={2}
            strokeDasharray="7 4"
            opacity={0.85}
          />
        ))}

        {edges.map((e) => {
          const from = nodeMap.get(e.from);
          const to = nodeMap.get(e.to);
          if (!from || !to) return null;
          const isAsync = e.mode === "async";
          return (
            <path
              key={e.id}
              d={edgePath(from, to)}
              fill="none"
              stroke={isAsync ? "var(--rl-edge-async)" : "var(--rl-edge)"}
              strokeWidth={2.5}
              strokeDasharray={isAsync ? "7 5" : undefined}
              markerEnd={isAsync ? `url(#${asyncMarker})` : `url(#${syncMarker})`}
            />
          );
        })}

        {nodes.map((n) => {
          const isOutage = outageSet.has(n.id);
          const isPool = n.type === "connection_pool";
          const shortLabel = n.label.length > 16 ? n.label.slice(0, 15) + "…" : n.label;
          return (
            <g key={n.id} transform={`translate(${n.x} ${n.y})`}>
              <rect
                width={NODE_W}
                height={NODE_H}
                rx={10}
                fill="var(--rl-panel)"
                stroke={isOutage ? "var(--rl-edge-async)" : isPool ? "var(--rl-accent)" : "var(--rl-line)"}
                strokeWidth={isOutage ? 2.4 : 1.8}
                strokeDasharray={isPool ? "5 3" : undefined}
              />
              <g transform="translate(12 22)" color="var(--rl-accent)">
                {n.type === "connection_pool" ? (
                  <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                    <rect x="3" y="3" width="8" height="8" rx="1.5" />
                    <rect x="13" y="3" width="8" height="8" rx="1.5" />
                    <rect x="3" y="13" width="8" height="8" rx="1.5" />
                    <rect x="13" y="13" width="8" height="8" rx="1.5" />
                  </svg>
                ) : (
                  <ComponentGlyph type={n.type} size={18} />
                )}
              </g>
              <text
                x={38}
                y={28}
                fill="var(--rl-text)"
                fontSize={13}
                fontWeight={600}
              >
                {shortLabel}
              </text>
              <text
                x={38}
                y={46}
                fill="var(--rl-muted)"
                fontSize={10.5}
                fontFamily="var(--font-jetbrains), monospace"
              >
                {TYPE_LABELS[n.type]}
                {"replicas" in n && n.replicas > 1 ? ` · ${n.replicas}×` : ""}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
