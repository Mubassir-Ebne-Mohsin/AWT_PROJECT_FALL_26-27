"use client";

import type { CSSProperties, PointerEvent as ReactPointerEvent } from "react";
import { useState } from "react";
import { Icon } from "@/components/ui/icon";

type PreviewScenario = {
  id: "baseline" | "burst" | "spike";
  label: string;
  rps: string;
  peak: string;
  p95: string;
  status: string;
  tone: "ok" | "warn" | "fail";
  caption: string;
};

const PREVIEW_SCENARIOS: ReadonlyArray<PreviewScenario> = [
  {
    id: "baseline",
    label: "Baseline",
    rps: "6,000 rps",
    peak: "Workers 68%",
    p95: "42 ms",
    status: "Healthy",
    tone: "ok",
    caption: "Live 3D topology · balanced flow across API, Kafka & Time-series DB",
  },
  {
    id: "burst",
    label: "×2 Burst",
    rps: "12,000 rps",
    peak: "App 88%",
    p95: "118 ms",
    status: "Strained",
    tone: "warn",
    caption: "Queue depth rising on Kafka · workers approaching saturation",
  },
  {
    id: "spike",
    label: "×3 Spike",
    rps: "18,000 rps",
    peak: "Workers 99%",
    p95: "410 ms",
    status: "Breaks",
    tone: "fail",
    caption: "Bottleneck isolated: background workers & Time-series DB saturated",
  },
];

export function AuthSide() {
  const [scenarioIdx, setScenarioIdx] = useState(0);
  const [tilt, setTilt] = useState({ rx: 0, ry: 0, gx: 50, gy: 42, hovering: false });

  const active = PREVIEW_SCENARIOS[scenarioIdx];

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    const ry = (px - 0.5) * 14;
    const rx = (0.5 - py) * 11;
    setTilt({
      rx,
      ry,
      gx: Math.round(px * 100),
      gy: Math.round(py * 100),
      hovering: true,
    });
  };

  const handlePointerLeave = () => {
    setTilt({ rx: 0, ry: 0, gx: 50, gy: 42, hovering: false });
  };

  const stageStyle = {
    "--auth-rx": `${tilt.rx.toFixed(2)}deg`,
    "--auth-ry": `${tilt.ry.toFixed(2)}deg`,
    "--auth-gx": `${tilt.gx}%`,
    "--auth-gy": `${tilt.gy}%`,
  } as CSSProperties;

  return (
    <div className="auth-side paper">
      <div className="stack" style={{ gap: 8 }}>
        <span className="eyebrow">What you will do here</span>
        <h2 className="display" style={{ fontSize: 30, maxWidth: "18ch" }}>
          Find where your design breaks before your users do.
        </h2>
      </div>

      <div
        className={`auth-3d-showcase auth-3d-tone-${active.tone}${tilt.hovering ? " is-hovering" : ""}`}
        style={stageStyle}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
      >
        <div className="auth-3d-ambient" aria-hidden="true" />
        <div className="auth-3d-card">
          <div className="auth-3d-media">
            <img
              src="/images/signup-console-3d.jpg"
              alt="3D interactive StressForge system architecture showing Users, API gateway, Load balancer, App servers, Kafka, Workers, and Time-series DB under live load"
              className="auth-3d-img"
              draggable={false}
            />
            <div className="auth-3d-sheen" aria-hidden="true" />
            <div className="auth-3d-scan" aria-hidden="true" />
            <div className="auth-3d-badge-row">
              <span className={`auth-3d-live-pill auth-3d-pill-${active.tone}`}>
                <span className="auth-3d-pulse-dot" aria-hidden="true" />
                Live load preview
              </span>
              <div className="auth-3d-modes" role="group" aria-label="Preview traffic intensity">
                {PREVIEW_SCENARIOS.map((sc, idx) => (
                  <button
                    key={sc.id}
                    type="button"
                    className={`auth-3d-mode-btn${idx === scenarioIdx ? " is-active" : ""}`}
                    aria-pressed={idx === scenarioIdx}
                    onClick={() => setScenarioIdx(idx)}
                  >
                    {sc.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="auth-3d-hud">
            <div className="auth-3d-metrics">
              <div className="auth-3d-metric">
                <span>THROUGHPUT</span>
                <strong>{active.rps}</strong>
              </div>
              <div className="auth-3d-metric">
                <span>PEAK NODE</span>
                <strong>{active.peak}</strong>
              </div>
              <div className="auth-3d-metric">
                <span>LATENCY P95</span>
                <strong>{active.p95}</strong>
              </div>
            </div>
            <div className="auth-3d-foot">
              <span className="muted">{active.caption}</span>
              <span className={`pill ${active.tone}`}>
                <span className="dot" />
                {active.status}
              </span>
            </div>
          </div>
        </div>
      </div>

      <ul className="ph-list">
        <li>
          <Icon n="pencil" s={14} />
          <span>Draw the system: load balancer, app servers, cache, database, queue.</span>
        </li>
        <li>
          <Icon n="gauge" s={14} />
          <span>Ramp the traffic and see the first component to fail.</span>
        </li>
        <li>
          <Icon n="sparkle" s={14} />
          <span>Get fixes chosen by the real bottleneck, and learn why they work.</span>
        </li>
      </ul>
    </div>
  );
}
