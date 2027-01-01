/*
 * 3D Glass Card adapted from Uiverse.io by Smit-Prajapati - https://uiverse.io/Smit-Prajapati/smart-liger-5
 * MIT License, Copyright (c) Smit-Prajapati (Smit Prajapati)
 */
"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

type IsoMode = "normal" | "outage" | "breaker";
type IsoRegionId = "us-east" | "eu-west" | "ap-south";

interface RegionMeta {
  id: IsoRegionId;
  label: string;
  role: string;
  nodesLabel: string;
  healthyLoad: string;
  outageLoad: string;
  breakerLoad: string;
  normalStatus: string;
  outageStatus: string;
  breakerStatus: string;
}

const ISO_REGIONS: RegionMeta[] = [
  {
    id: "us-east",
    label: "us-east",
    role: "Primary ingress cluster · closest to Primary DB write path",
    nodesLabel: "CDN · Gateway · App (2x) · Cache",
    healthyLoad: "38% load",
    outageLoad: "FAULT / DETECTING",
    breakerLoad: "28% · protected",
    normalStatus: "HEALTHY",
    outageStatus: "DEGRADED",
    breakerStatus: "FAST-FAIL GUARD",
  },
  {
    id: "eu-west",
    label: "eu-west",
    role: "Peer compute cluster · absorbs failover traffic over cross-region link",
    nodesLabel: "LB · Gateway · App (2x) · Replica",
    healthyLoad: "34% load",
    outageLoad: "67% · failover surge",
    breakerLoad: "36% · protected",
    normalStatus: "HEALTHY",
    outageStatus: "ABSORBING",
    breakerStatus: "HEALTHY",
  },
  {
    id: "ap-south",
    label: "ap-south",
    role: "Secondary region · explicit route candidate during outage switchover",
    nodesLabel: "Gateway · App (2x) · Queue · Worker",
    healthyLoad: "28% load",
    outageLoad: "59% · failover surge",
    breakerLoad: "30% · protected",
    normalStatus: "HEALTHY",
    outageStatus: "ABSORBING",
    breakerStatus: "HEALTHY",
  },
];

const ISO_MODES: { id: IsoMode; label: string; badge: string; summary: string }[] = [
  {
    id: "normal",
    label: "Normal Flow",
    badge: "3/3 HEALTHY",
    summary: "All three regions route bidirectionally to peer clusters and the shared Primary DB.",
  },
  {
    id: "outage",
    label: "us-east Outage",
    badge: "DETECTION -> SWITCHOVER",
    summary: "us-east degrades; explicit routes redirect traffic streams to eu-west and ap-south.",
  },
  {
    id: "breaker",
    label: "V2 Circuit Breaker",
    badge: "M3a / M3b ACTIVE",
    summary: "Concentric pool shield caps Primary DB slots (<= 512) while sync-edge breakers isolate overload.",
  },
];

interface LifecyclePhase {
  id: string;
  num: string;
  short: string;
  title: string;
  tag: string;
  summary: string;
  facts: string[];
  bars: { label: string; value: number; tone: "ok" | "warn" | "danger" | "accent"; readout: string }[];
  footer: string;
}

const LIFECYCLE_PHASES: LifecyclePhase[] = [
  {
    id: "baseline",
    num: "01",
    short: "Baseline",
    title: "Baseline Steady State",
    tag: "SEEDED ARRIVALS",
    summary:
      "us-east, eu-west, and ap-south process configured Baseline RPS (0-20,000 rps) with deterministic random seeds so every later comparison shares the exact same arrival stream.",
    facts: [
      "Regions: us-east, eu-west, ap-south (max 36 nodes, 120 edges)",
      "Warmup settles queues (0-120 s) before recording histograms",
      "Load distribution follows explicit regional traffic shares",
    ],
    bars: [
      { label: "us-east queue", value: 32, tone: "ok", readout: "32% utilization" },
      { label: "eu-west queue", value: 29, tone: "ok", readout: "29% utilization" },
      { label: "ap-south queue", value: 24, tone: "ok", readout: "24% utilization" },
      { label: "Primary DB pool", value: 38, tone: "accent", readout: "balanced" },
    ],
    footer: "Paired baseline side records healthy reference cohorts.",
  },
  {
    id: "fault",
    num: "02",
    short: "Fault",
    title: "Regional Fault Injected",
    tag: "DETECTION CLOCK",
    summary:
      "The outage plan targets eligible tiers (app, lb, gateway, cache, worker; up to 12 nodes). Failures are not detected instantaneously — incoming requests queue while the detection clock expires.",
    facts: [
      "Eligible outage types: app, lb, gateway, cache, worker",
      "Max 12 targeted outage nodes per controlled scenario",
      "Highest error and timeout exposure occurs before switchover",
    ],
    bars: [
      { label: "us-east queue", value: 94, tone: "danger", readout: "saturating" },
      { label: "Detection clock", value: 62, tone: "warn", readout: "counting down" },
      { label: "eu-west queue", value: 31, tone: "ok", readout: "awaiting route" },
      { label: "Primary DB pool", value: 52, tone: "warn", readout: "retried writes" },
    ],
    footer: "Outage cohorts separate detection-delay errors from failover errors.",
  },
  {
    id: "switchover",
    num: "03",
    short: "Switchover",
    title: "Traffic Switchover & Peer Surge",
    tag: "EXPLICIT ROUTES",
    summary:
      "Once detected, explicit route candidates redirect requests across directed cross-region links. Region Lab models link propagation delay, bandwidth limits, and the resulting queue surge on healthy peers.",
    facts: [
      "Cross-region propagation latency and directed bandwidth apply",
      "Degraded cluster sheds traffic toward eu-west and ap-south",
      "Peer queues rise immediately unless headroom or scaling absorbs it",
    ],
    bars: [
      { label: "us-east ingress", value: 14, tone: "danger", readout: "isolated" },
      { label: "eu-west queue", value: 78, tone: "warn", readout: "failover surge" },
      { label: "ap-south queue", value: 68, tone: "warn", readout: "failover surge" },
      { label: "Link bandwidth", value: 74, tone: "accent", readout: "elevated" },
    ],
    footer: "Cross-region routing and network links are separate explicit inputs.",
  },
  {
    id: "containment",
    num: "04",
    short: "V2 Policies",
    title: "Schema V2 Resilience Containment",
    tag: "M3a - M3d ACTIVE",
    summary:
      "Schema V2 layers four modeled back-pressure mechanisms to keep overload from cascading into the shared Primary DB. M3e DNS policy editing remains explicitly disabled.",
    facts: [
      "M3a Connection Pools: <= 4 pools, <= 512 conns, <= 5,000 waiting",
      "M3b Edge Circuit Breakers: <= 16 sync edges (CLOSED -> OPEN -> HALF-OPEN)",
      "M3c Retry Budgets (<= 8) & M3d Busy-Slot Autoscaling (<= 200 replicas)",
    ],
    bars: [
      { label: "M3a Pool slots", value: 58, tone: "accent", readout: "capped <= 512" },
      { label: "M3b Breakers", value: 82, tone: "warn", readout: "OPEN on bad edge" },
      { label: "M3c Retry tokens", value: 44, tone: "ok", readout: "storms suppressed" },
      { label: "M3d Replicas", value: 66, tone: "ok", readout: "scaled up" },
    ],
    footer: "All V2 policy dynamics are modeled & uncalibrated assumptions.",
  },
  {
    id: "evidence",
    num: "05",
    short: "Evidence",
    title: "Seeded Evidence & Comparison",
    tag: "HONEST GATES",
    summary:
      "Baseline and Outage sides share identical inputs and random seeds. Missing samples stay unavailable instead of inventing percentiles, and PDF/JSON exports retain full provenance.",
    facts: [
      "p95 requires >= 1,000 successful observations; p99 requires >= 10,000",
      "Topology linkage separates Recorded telemetry from Derived bottlenecks",
      "Comparison reports mismatched foundations instead of subtracting bad pairs",
    ],
    bars: [
      { label: "Sample gate p95", value: 100, tone: "ok", readout: ">= 1,000 obs" },
      { label: "Sample gate p99", value: 72, tone: "accent", readout: ">= 10,000 obs" },
      { label: "Provenance match", value: 100, tone: "ok", readout: "same seed" },
      { label: "PDF / JSON export", value: 100, tone: "ok", readout: "ready" },
    ],
    footer: "Deterministic discrete-event engine · zero AI calls required.",
  },
];

/**
 * Scroll progress hairline and IntersectionObserver scroll-reveal controller.
 * Scoped strictly to the landing page; respects prefers-reduced-motion.
 */
export function RegionLabScrollFx() {
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    const prefersReduced =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const updateProgress = () => {
      const doc = document.documentElement;
      const max = Math.max(1, doc.scrollHeight - window.innerHeight);
      setProgress(Math.min(1, Math.max(0, window.scrollY / max)));
    };
    updateProgress();
    window.addEventListener("scroll", updateProgress, { passive: true });
    window.addEventListener("resize", updateProgress, { passive: true });

    const targets = Array.from(document.querySelectorAll<HTMLElement>(".rl-reveal"));
    let observer: IntersectionObserver | null = null;
    if (prefersReduced || typeof IntersectionObserver === "undefined") {
      targets.forEach((el) => el.classList.add("rl-reveal-visible"));
    } else {
      observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting) {
              entry.target.classList.add("rl-reveal-visible");
              observer?.unobserve(entry.target);
            }
          }
        },
        { threshold: 0.12, rootMargin: "0px 0px -36px 0px" },
      );
      targets.forEach((el) => observer?.observe(el));
    }

    return () => {
      window.removeEventListener("scroll", updateProgress);
      window.removeEventListener("resize", updateProgress);
      observer?.disconnect();
    };
  }, []);

  return (
    <div className="rl-fx rl-scroll-progress" aria-hidden="true">
      <div
        className="rl-fx rl-scroll-progress-bar"
        style={{ transform: `scaleX(${progress})` }}
      />
    </div>
  );
}

/**
 * Interactive animated isometric 3-region + central Primary DB hero stage.
 * Inspired by dark architectural isometric drafting blueprints.
 */
export function RegionLabHeroIsometric() {
  const [mode, setMode] = useState<IsoMode>("normal");
  const [activeRegion, setActiveRegion] = useState<IsoRegionId>("us-east");
  const [tilt, setTilt] = useState({ rx: 0, ry: 0 });
  const frameRef = useRef<HTMLDivElement>(null);

  const currentMode = ISO_MODES.find((m) => m.id === mode) ?? ISO_MODES[0];
  const selectedRegion =
    ISO_REGIONS.find((r) => r.id === activeRegion) ?? ISO_REGIONS[0];

  const healthyCount = mode === "outage" ? "2/3" : "3/3";

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = frameRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const px = (e.clientX - rect.left) / Math.max(1, rect.width) - 0.5;
    const py = (e.clientY - rect.top) / Math.max(1, rect.height) - 0.5;
    setTilt({ rx: -(py * 4.5), ry: px * 5.5 });
  };

  const handlePointerLeave = () => {
    setTilt({ rx: 0, ry: 0 });
  };

  const clusterClass = (id: IsoRegionId) => {
    const classes = ["rl-fx", "rl-iso-cluster"];
    if (activeRegion === id) classes.push("rl-iso-cluster-active");
    if (mode === "outage" && id === "us-east") classes.push("rl-iso-cluster-degraded");
    if (mode === "outage" && id !== "us-east") classes.push("rl-iso-cluster-surge");
    if (mode === "breaker") classes.push("rl-iso-cluster-guarded");
    return classes.join(" ");
  };

  return (
    <div
      ref={frameRef}
      className={`rl-fx rl-iso-stage rl-iso-mode-${mode}`}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      aria-label="Interactive isometric multi-region architecture preview"
    >
      <div className="rl-fx rl-iso-toolbar">
        <div className="rl-fx rl-iso-modes" role="group" aria-label="Simulation preview mode">
          {ISO_MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              className={`rl-fx rl-iso-mode-btn${mode === m.id ? " rl-iso-mode-btn-active" : ""}`}
              aria-pressed={mode === m.id}
              onClick={() => setMode(m.id)}
            >
              {m.label}
            </button>
          ))}
        </div>
        <span className={`rl-fx rl-iso-status rl-iso-status-${mode}`}>
          {currentMode.badge}
        </span>
      </div>

      <div
        className="rl-fx rl-iso-canvas-wrap"
        style={{
          transform: `perspective(1100px) rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
        }}
      >
        <svg
          className="rl-fx rl-iso-svg"
          viewBox="0 0 640 360"
          role="img"
          aria-label="Isometric blueprint showing us-east, eu-west, and ap-south regions connected around a central Primary DB"
        >
          <defs>
            <pattern
              id="rlIsoGrid"
              width="32"
              height="32"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(45) scale(1 0.56)"
            >
              <path
                d="M 32 0 L 0 0 0 32"
                fill="none"
                stroke="currentColor"
                strokeOpacity="0.11"
                strokeWidth="1"
              />
            </pattern>
            <linearGradient id="rlDbGrad" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#262421" />
              <stop offset="50%" stopColor="#3c3832" />
              <stop offset="100%" stopColor="#22201d" />
            </linearGradient>
            <filter id="rlPacketGlow" x="-60%" y="-60%" width="220%" height="220%">
              <feGaussianBlur stdDeviation="2.6" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
            {/* Shared motion paths for glowing request packets */}
            <path id="pathUsToDb" d="M 320 112 C 292 134, 292 152, 308 168" />
            <path id="pathDbToUs" d="M 332 168 C 348 152, 348 134, 320 112" />
            <path id="pathEuToDb" d="M 224 224 C 254 206, 272 198, 294 188" />
            <path id="pathDbToAp" d="M 346 188 C 370 198, 388 206, 418 224" />
            <path id="pathUsToEu" d="M 244 92 C 176 112, 138 152, 146 212" />
            <path id="pathUsToAp" d="M 396 92 C 464 112, 502 152, 494 212" />
            <path id="pathEuToAp" d="M 244 294 C 292 318, 348 318, 396 294" />
            <path id="pathApToEu" d="M 396 294 C 348 318, 292 318, 244 294" />
          </defs>

          {/* Isometric diamond floor plane */}
          <polygon
            points="320,10 618,180 320,350 22,180"
            fill="url(#rlIsoGrid)"
            stroke="currentColor"
            strokeOpacity="0.16"
            strokeWidth="1"
          />

          {/* Curved peer & DB arcs */}
          <g className="rl-fx rl-iso-arcs" fill="none">
            {/* us-east <-> Primary DB */}
            <path
              d="M 320 112 C 292 134, 292 152, 308 168"
              className={`rl-fx rl-iso-arc${mode === "outage" ? " rl-iso-arc-broken" : ""}`}
            />
            <path
              d="M 332 168 C 348 152, 348 134, 320 112"
              className={`rl-fx rl-iso-arc rl-iso-arc-alt${mode === "outage" ? " rl-iso-arc-broken" : ""}`}
            />
            {/* eu-west <-> Primary DB */}
            <path
              d="M 224 224 C 254 206, 272 198, 294 188"
              className={`rl-fx rl-iso-arc${mode === "outage" ? " rl-iso-arc-surge" : ""}`}
            />
            <path
              d="M 232 238 C 266 220, 286 208, 306 198"
              className="rl-fx rl-iso-arc rl-iso-arc-alt"
            />
            {/* ap-south <-> Primary DB */}
            <path
              d="M 346 188 C 370 198, 388 206, 418 224"
              className={`rl-fx rl-iso-arc${mode === "outage" ? " rl-iso-arc-surge" : ""}`}
            />
            <path
              d="M 336 198 C 356 208, 374 220, 408 238"
              className="rl-fx rl-iso-arc rl-iso-arc-alt"
            />
            {/* Outer peer links */}
            <path
              d="M 244 92 C 176 112, 138 152, 146 212"
              className={`rl-fx rl-iso-arc rl-iso-arc-peer${mode === "outage" ? " rl-iso-arc-surge" : ""}`}
            />
            <path
              d="M 396 92 C 464 112, 502 152, 494 212"
              className={`rl-fx rl-iso-arc rl-iso-arc-peer${mode === "outage" ? " rl-iso-arc-surge" : ""}`}
            />
            <path
              d="M 244 294 C 292 318, 348 318, 396 294"
              className={`rl-fx rl-iso-arc rl-iso-arc-peer${mode === "outage" ? " rl-iso-arc-surge" : ""}`}
            />
          </g>

          {/* Animated glowing packets traveling along arcs */}
          <g className="rl-fx rl-iso-packets" filter="url(#rlPacketGlow)">
            {mode !== "outage" && (
              <>
                <circle r="3.4" className="rl-fx rl-iso-packet">
                  <animateMotion dur="2.6s" repeatCount="indefinite">
                    <mpath href="#pathUsToDb" />
                  </animateMotion>
                </circle>
                <circle r="3" className="rl-fx rl-iso-packet rl-iso-packet-soft">
                  <animateMotion dur="2.9s" repeatCount="indefinite" begin="1.1s">
                    <mpath href="#pathDbToUs" />
                  </animateMotion>
                </circle>
              </>
            )}
            <circle r="3.6" className="rl-fx rl-iso-packet">
              <animateMotion dur={mode === "outage" ? "1.4s" : "2.4s"} repeatCount="indefinite">
                <mpath href="#pathEuToDb" />
              </animateMotion>
            </circle>
            <circle r="3.6" className="rl-fx rl-iso-packet">
              <animateMotion dur={mode === "outage" ? "1.5s" : "2.7s"} repeatCount="indefinite" begin="0.6s">
                <mpath href="#pathDbToAp" />
              </animateMotion>
            </circle>
            <circle r="3.2" className="rl-fx rl-iso-packet rl-iso-packet-peer">
              <animateMotion dur={mode === "outage" ? "1.6s" : "3.8s"} repeatCount="indefinite">
                <mpath href="#pathUsToEu" />
              </animateMotion>
            </circle>
            <circle r="3.2" className="rl-fx rl-iso-packet rl-iso-packet-peer">
              <animateMotion dur={mode === "outage" ? "1.6s" : "3.8s"} repeatCount="indefinite" begin="0.9s">
                <mpath href="#pathUsToAp" />
              </animateMotion>
            </circle>
            <circle r="3.2" className="rl-fx rl-iso-packet rl-iso-packet-peer">
              <animateMotion dur={mode === "outage" ? "1.7s" : "4.2s"} repeatCount="indefinite" begin="0.4s">
                <mpath href="#pathEuToAp" />
              </animateMotion>
            </circle>
          </g>

          {/* Central Primary Database Cylinder + V2 Shield Halo */}
          <g className="rl-fx rl-iso-db" transform="translate(320, 180)">
            <ellipse
              cx="0"
              cy="14"
              rx="42"
              ry="19"
              className={`rl-fx rl-iso-db-halo${mode === "breaker" ? " rl-iso-db-shield" : ""}`}
            />
            {mode === "breaker" && (
              <ellipse
                cx="0"
                cy="2"
                rx="54"
                ry="32"
                className="rl-fx rl-iso-breaker-ring"
              />
            )}
            <ellipse cx="0" cy="18" rx="28" ry="12" fill="#171614" stroke="#6f6a62" strokeWidth="1" />
            <path d="M -28 -16 L -28 14 A 28 12 0 0 0 28 14 L 28 -16 Z" fill="url(#rlDbGrad)" stroke="#b5b0a8" strokeWidth="1.2" />
            <ellipse cx="0" cy="-16" rx="28" ry="12" fill="#2f2c27" stroke="#efefef" strokeWidth="1.2" />
            <path d="M -28 -5 A 28 12 0 0 0 28 -5" fill="none" stroke="#8a847b" strokeWidth="1" />
            <path d="M -28 5 A 28 12 0 0 0 28 5" fill="none" stroke="#8a847b" strokeWidth="1" />
            <text y="38" textAnchor="middle" className="rl-fx rl-iso-label">
              {mode === "breaker" ? "PRIMARY DB · M3a POOL" : "PRIMARY DB"}
            </text>
          </g>

          {/* Cluster 1: us-east (top) */}
          <g
            className={clusterClass("us-east")}
            transform="translate(320, 74)"
            role="button"
            tabIndex={0}
            aria-label="Inspect us-east region cluster"
            onClick={() => setActiveRegion("us-east")}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                setActiveRegion("us-east");
              }
            }}
          >
            <polygon points="0,-32 76,6 0,44 -76,6" className="rl-fx rl-iso-plate-shadow" transform="translate(0, 8)" />
            <polygon points="0,-32 76,6 0,44 -76,6" className="rl-fx rl-iso-plate" />
            {/* Server rack blocks */}
            <g className="rl-fx rl-iso-racks">
              <polygon points="-32,-12 -14,-3 -14,16 -32,7" className="rl-fx rl-iso-rack-left" />
              <polygon points="-14,-3 0,-10 0,9 -14,16" className="rl-fx rl-iso-rack-right" />
              <polygon points="-32,-12 -18,-19 0,-10 -14,-3" className="rl-fx rl-iso-rack-top" />

              <polygon points="-4,-24 14,-15 14,6 -4,-3" className="rl-fx rl-iso-rack-left" />
              <polygon points="14,-15 28,-22 28,-1 14,6" className="rl-fx rl-iso-rack-right" />
              <polygon points="-4,-24 10,-31 28,-22 14,-15" className="rl-fx rl-iso-rack-top" />

              <polygon points="10,-2 26,6 26,20 10,12" className="rl-fx rl-iso-rack-left" />
              <polygon points="26,6 38,0 38,14 26,20" className="rl-fx rl-iso-rack-right" />
              <polygon points="10,-2 22,-8 38,0 26,6" className="rl-fx rl-iso-rack-top" />
            </g>
            <text y="-40" textAnchor="middle" className="rl-fx rl-iso-cluster-label">
              us-east{mode === "outage" ? " · FAULT" : ""}
            </text>
          </g>

          {/* Cluster 2: eu-west (bottom-left) */}
          <g
            className={clusterClass("eu-west")}
            transform="translate(178, 250)"
            role="button"
            tabIndex={0}
            aria-label="Inspect eu-west region cluster"
            onClick={() => setActiveRegion("eu-west")}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                setActiveRegion("eu-west");
              }
            }}
          >
            <polygon points="0,-32 76,6 0,44 -76,6" className="rl-fx rl-iso-plate-shadow" transform="translate(0, 8)" />
            <polygon points="0,-32 76,6 0,44 -76,6" className="rl-fx rl-iso-plate" />
            <g className="rl-fx rl-iso-racks">
              <polygon points="-36,-10 -18,-1 -18,16 -36,7" className="rl-fx rl-iso-rack-left" />
              <polygon points="-18,-1 -4,-8 -4,9 -18,16" className="rl-fx rl-iso-rack-right" />
              <polygon points="-36,-10 -22,-17 -4,-8 -18,-1" className="rl-fx rl-iso-rack-top" />

              <polygon points="-6,-22 12,-13 12,10 -6,1" className="rl-fx rl-iso-rack-left" />
              <polygon points="12,-13 26,-20 26,3 12,10" className="rl-fx rl-iso-rack-right" />
              <polygon points="-6,-22 8,-29 26,-20 12,-13" className="rl-fx rl-iso-rack-top" />

              <polygon points="10,-1 26,7 26,20 10,12" className="rl-fx rl-iso-rack-left" />
              <polygon points="26,7 38,1 38,14 26,20" className="rl-fx rl-iso-rack-right" />
              <polygon points="10,-1 22,-7 38,1 26,7" className="rl-fx rl-iso-rack-top" />
            </g>
            <text y="60" textAnchor="middle" className="rl-fx rl-iso-cluster-label">
              eu-west{mode === "outage" ? " · SURGE" : ""}
            </text>
          </g>

          {/* Cluster 3: ap-south (bottom-right) */}
          <g
            className={clusterClass("ap-south")}
            transform="translate(462, 250)"
            role="button"
            tabIndex={0}
            aria-label="Inspect ap-south region cluster"
            onClick={() => setActiveRegion("ap-south")}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                setActiveRegion("ap-south");
              }
            }}
          >
            <polygon points="0,-32 76,6 0,44 -76,6" className="rl-fx rl-iso-plate-shadow" transform="translate(0, 8)" />
            <polygon points="0,-32 76,6 0,44 -76,6" className="rl-fx rl-iso-plate" />
            <g className="rl-fx rl-iso-racks">
              <polygon points="-36,-10 -18,-1 -18,16 -36,7" className="rl-fx rl-iso-rack-left" />
              <polygon points="-18,-1 -4,-8 -4,9 -18,16" className="rl-fx rl-iso-rack-right" />
              <polygon points="-36,-10 -22,-17 -4,-8 -18,-1" className="rl-fx rl-iso-rack-top" />

              <polygon points="-6,-22 12,-13 12,10 -6,1" className="rl-fx rl-iso-rack-left" />
              <polygon points="12,-13 26,-20 26,3 12,10" className="rl-fx rl-iso-rack-right" />
              <polygon points="-6,-22 8,-29 26,-20 12,-13" className="rl-fx rl-iso-rack-top" />

              <polygon points="10,-1 26,7 26,20 10,12" className="rl-fx rl-iso-rack-left" />
              <polygon points="26,7 38,1 38,14 26,20" className="rl-fx rl-iso-rack-right" />
              <polygon points="10,-1 22,-7 38,1 26,7" className="rl-fx rl-iso-rack-top" />
            </g>
            <text y="60" textAnchor="middle" className="rl-fx rl-iso-cluster-label">
              ap-south{mode === "outage" ? " · SURGE" : ""}
            </text>
          </g>
        </svg>
      </div>

      {/* Interactive region readout chips (keeps .rl-node compatibility inside .rl-hero) */}
      <div className="rl-fx rl-iso-nodes">
        {ISO_REGIONS.map((region) => {
          const loadText =
            mode === "outage"
              ? region.outageLoad
              : mode === "breaker"
                ? region.breakerLoad
                : region.healthyLoad;
          const statusText =
            mode === "outage"
              ? region.outageStatus
              : mode === "breaker"
                ? region.breakerStatus
                : region.normalStatus;
          return (
            <button
              key={region.id}
              type="button"
              className={`rl-fx rl-node rl-iso-node-card${activeRegion === region.id ? " rl-iso-node-card-active" : ""}${mode === "outage" && region.id === "us-east" ? " rl-iso-node-degraded" : ""}`}
              onClick={() => setActiveRegion(region.id)}
              aria-pressed={activeRegion === region.id}
            >
              <span className="rl-iso-node-top">
                <b>{region.label}</b>
                <small>{statusText}</small>
              </span>
              <span className="rl-iso-node-load">{loadText}</span>
            </button>
          );
        })}
      </div>

      <div className="rl-fx rl-iso-foot">
        <p className="rl-iso-summary">
          <strong>{selectedRegion.label}:</strong> {selectedRegion.role} ({selectedRegion.nodesLabel}).{" "}
          <span>{currentMode.summary}</span>
        </p>
        <p className="rl-caption rl-iso-caption">
          {healthyCount} regions active · 1 Primary DB · Interactive preview — illustrative assumptions, not measured cloud hardware
        </p>
      </div>
    </div>
  );
}

/**
 * Second landing-page animation driven entirely by real Region Lab mechanics
 * and contract caps (M3a-M3d, outage timeline, sample gates).
 */
export function RegionLabLifecycleStage() {
  const [phaseIdx, setPhaseIdx] = useState(0);
  const [autoPlay, setAutoPlay] = useState(true);

  useEffect(() => {
    const prefersReduced =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReduced) {
      setAutoPlay(false);
      return;
    }
    if (!autoPlay) return;
    const timer = window.setInterval(() => {
      setPhaseIdx((prev) => (prev + 1) % LIFECYCLE_PHASES.length);
    }, 3800);
    return () => window.clearInterval(timer);
  }, [autoPlay]);

  const phase = LIFECYCLE_PHASES[phaseIdx];
  const progressPct = ((phaseIdx + 1) / LIFECYCLE_PHASES.length) * 100;

  return (
    <section
      id="live-model"
      className="rl-panel rl-fx rl-reveal rl-sim-stage"
      aria-label="Interactive Region Lab simulation lifecycle"
    >
      <div className="rl-fx rl-sim-head">
        <div>
          <p className="rl-eyebrow">INTERACTIVE MODEL WALKTHROUGH</p>
          <h2>How Region Lab simulates a regional outage</h2>
        </div>
        <button
          type="button"
          className="rl-fx rl-sim-toggle"
          aria-pressed={autoPlay}
          onClick={() => setAutoPlay((v) => !v)}
        >
          {autoPlay ? "Pause cycle" : "Play cycle"}
        </button>
      </div>

      <div className="rl-fx rl-sim-track" aria-hidden="true">
        <div
          className="rl-fx rl-sim-track-fill"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      <div className="rl-fx rl-sim-tabs" role="tablist" aria-label="Simulation lifecycle phases">
        {LIFECYCLE_PHASES.map((item, idx) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={idx === phaseIdx}
            className={`rl-fx rl-sim-tab${idx === phaseIdx ? " rl-sim-tab-active" : ""}`}
            onClick={() => {
              setPhaseIdx(idx);
              setAutoPlay(false);
            }}
          >
            <span>{item.num}</span>
            <b>{item.short}</b>
          </button>
        ))}
      </div>

      <div key={phase.id} className="rl-fx rl-sim-body">
        <div className="rl-fx rl-sim-copy">
          <span className="rl-fx rl-sim-badge">{phase.tag}</span>
          <h3>
            {phase.num} · {phase.title}
          </h3>
          <p>{phase.summary}</p>
          <ul className="rl-sim-facts">
            {phase.facts.map((fact) => (
              <li key={fact}>{fact}</li>
            ))}
          </ul>
        </div>

        <div className="rl-fx rl-sim-telemetry" aria-label={`Illustrative telemetry for ${phase.title}`}>
          {phase.bars.map((bar) => (
            <div key={bar.label} className="rl-fx rl-sim-bar-row">
              <div className="rl-sim-bar-meta">
                <span>{bar.label}</span>
                <strong>{bar.readout}</strong>
              </div>
              <div className="rl-sim-bar-track">
                <div
                  className={`rl-fx rl-sim-bar-fill rl-sim-bar-${bar.tone}`}
                  style={{ width: `${bar.value}%` }}
                />
              </div>
            </div>
          ))}
          <p className="rl-caption rl-sim-foot">{phase.footer}</p>
        </div>
      </div>
    </section>
  );
}

/**
 * 3D Glass Card adapted from Uiverse.io by Smit-Prajapati (smart-liger-5).
 * Restyled in Region Lab's warm charcoal + terracotta (#d97757 / #a34f35) palette
 * and adapted to wrap the hero content block with zero text blur.
 */
export function RegionLabUiverseCard({ children }: { children: ReactNode }) {
  return (
    <div className="rl-fx rl-uv-parent rl-uv-hero">
      <div className="rl-fx rl-uv-card">
        <div className="rl-fx rl-uv-logo" aria-hidden="true">
          <span className="rl-fx rl-uv-circle rl-uv-circle1" />
          <span className="rl-fx rl-uv-circle rl-uv-circle2" />
          <span className="rl-fx rl-uv-circle rl-uv-circle3" />
          <span className="rl-fx rl-uv-circle rl-uv-circle4" />
          <span className="rl-fx rl-uv-circle rl-uv-circle5">
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" className="rl-fx rl-uv-svg">
              <path d="M16 3 28 16 16 29 4 16 16 3Zm0 6.2L9.2 16 16 22.8 22.8 16 16 9.2Z" />
            </svg>
          </span>
        </div>

        <div className="rl-fx rl-uv-glass" aria-hidden="true" />

        <div className="rl-fx rl-uv-content">{children}</div>
      </div>
    </div>
  );
}
