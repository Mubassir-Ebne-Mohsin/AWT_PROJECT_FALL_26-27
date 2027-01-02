"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import "@/styles/budget-donut.css";

/* ══ Budget donut (MIT licensed — bencho.dev/licence) ═══════════
   Adapted for StressForge dashboard design health while keeping the
   exact spring physics, 3D/Flat SVG projection, and interaction feel.

   A summary as a ring of soft slices, one per category. Tap one
   and it comes forward, the others step back, and the figure in the
   middle rolls to that category's count. Tap it again, or the
   hole, and it settles back.

   ── TWO VIEWS, ONE RING ───────────────────────────────────
   Flat is the ring seen from straight above; 3D is the same ring lying
   on the table with walls under it. `t` is how far it has tipped over,
   and everything in between is drawn, so a change of view is the ring
   itself going over: it leans back, widens and turns once round, and
   its slices rise out of the table one after another. Going back they
   sink first and the ring stands up.

   ── DRAWN, NOT 3D ──────────────────────────────────────────
   Plain SVG. A point at angle a, radius r and height z sits at
   (r cos, r sin × tilt − z). A wall is the stretch of a slice's
   outline that faces you, pulled down to the table. Walls first, far
   to near, then the tops, and the lifted slice last of all.

   ── SPRINGS ────────────────────────────────────────────────
   Each slice has a lift, a hover, a drop and a rise, all integrated
   here on one rAF that only runs while something is moving. Lift is
   slightly under-damped, so a slice comes out a touch past its mark
   and settles, the way a thing picked up does. */

export type DonutCategory = {
  name: string;
  amount: number;
  hue: string;
};

const DEFAULT_CATS: DonutCategory[] = [
  { name: "Passing", amount: 0, hue: "#34c759" },
  { name: "Strained", amount: 0, hue: "#ffb224" },
  { name: "Failing", amount: 0, hue: "#ff6450" },
  { name: "Untested", amount: 0, hue: "#7d95ff" },
];
const MONO = [100, 72, 54, 38, 24]; /* ink steps for Mono */

const PLOT = 320; /* the card's inner width */
const VIEWS = ["3D", "Flat"] as const;
type View = (typeof VIEWS)[number];
const H = 196; /* the drawing's height, the same in both styles */
const CX = PLOT / 2;
const CY = H / 2; /* and where the figure sits in both */
/* each pair is [Flat, 3D] */
const BIG = [88, 126] as const; /* outer radius */
const TILT = [1, 0.6] as const; /* 1 is straight down */
const ROUND = [8, 10] as const; /* a slice's corners */
const GAP = 5; /* air between two slices */
const SWELL = 7; /* Flat: how far a picked slice grows outward */
const LIFT_OUT = 16; /* 3D: how far it moves out along its middle */
const LIFT_UP = 12; /* and how far up at the back; a slice at the front only comes
   forward, or the two would cancel and it would hardly move */
const DROP = 46; /* 3D: px the slices fall from on first view */
const mix = (p: readonly [number, number], t: number) => p[0] + (p[1] - p[0]) * t;

const rad = (a: number) => ((a - 90) * Math.PI) / 180;
type Pt = [number, number];

/* a slice from above, clockwise. Each corner is a small circle touching
   both the arc and the cut */
function outline(a0: number, a1: number, ri: number, ro: number, rawC: number): Pt[] {
  const span = Math.max(0.5, a1 - a0);
  const safeRi = Math.max(8, ri);
  const safeRo = Math.max(safeRi + 6, ro);
  /* clamp corner radius & gap for narrow slices so Math.asin never NaNs */
  const maxC = Math.min(rawC, (safeRo - safeRi) * 0.42, (safeRi * Math.sin(((span * Math.PI) / 180) * 0.35)));
  const c = Math.max(1, maxC);
  const gap = Math.min(GAP, safeRi * Math.sin(((span * Math.PI) / 180) * 0.28) * 1.4);
  const off = gap / 2 + c;
  const out: Pt[] = [];
  const bend = (x: number, y: number, rr: number, from: number, to: number, n: number) => {
    for (let k = 0; k <= n; k++) {
      const t = from + ((to - from) * k) / n;
      out.push([x + rr * Math.cos(t), y + rr * Math.sin(t)]);
    }
  };
  const A = rad(a0), B = rad(a1), Q = Math.PI / 2;
  const go = Math.asin(Math.min(0.95, off / Math.max(1, safeRo - c)));
  const gi = Math.asin(Math.min(0.95, off / Math.max(1, safeRi + c)));
  const at = (t: number, rr: number): Pt => [rr * Math.cos(t), rr * Math.sin(t)];
  const arcSteps = Math.max(4, Math.ceil(span / 3));
  bend(...at(A + go, safeRo - c), c, A - Q, A + go, 6);
  bend(0, 0, safeRo, A + go, B - go, arcSteps);
  bend(...at(B - go, safeRo - c), c, B - go, B + Q, 6);
  bend(...at(B - gi, safeRi + c), c, B + Q, B - gi + Math.PI, 6);
  bend(0, 0, safeRi, B - gi, A + gi, arcSteps);
  bend(...at(A + gi, safeRi + c), c, A + gi - Math.PI, A - Q, 6);
  /* where two bends meet the point is there twice, which would cut a wall in two */
  return out.filter((p, k) => {
    const q = out[(k + 1) % out.length];
    return Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-4;
  });
}

/* the stretches of an outline that face you: the ones running right to left */
function facing(pts: Pt[]): Pt[][] {
  const n = pts.length, runs: Pt[][] = [];
  const near = pts.map((p, k) => pts[(k + 1) % n][0] < p[0] - 1e-6);
  const start = near.findIndex((v, k) => v && !near[(k + n - 1) % n]);
  for (let k = 0; k < n && start >= 0; k++) {
    const j = (start + k) % n;
    if (!near[j]) continue;
    if (!near[(j + n - 1) % n]) runs.push([pts[j]]);
    runs[runs.length - 1].push(pts[(j + 1) % n]);
  }
  return runs;
}
const line = (pts: Pt[]) => pts.map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`).join(" L ");

/* a spring per value, integrated by hand so one loop moves them all */
type Spring = { x: number; v: number; to: number };
const settle = (s: Spring) => Math.abs(s.x - s.to) < 0.001 && Math.abs(s.v) < 0.001;

function Figure({ v, up }: { v: string; up: boolean }) {
  const prev = useRef(v);
  const changed = prev.current !== v;
  useEffect(() => {
    prev.current = v;
  }, [v]);
  return (
    <span className="bdg-roll" aria-hidden="true">
      {v.split("").map((c, i) => (
        <span key={`${v.length - i}-${c}`} className="bdg-wheel">
          <span
            className={changed ? "bdg-digit " + (up ? "is-up" : "is-down") : "bdg-digit"}
            style={changed ? { animationDelay: `${i * 30}ms` } : undefined}
          >
            {c}
          </span>
        </span>
      ))}
    </span>
  );
}

export type BudgetDonutProps = {
  title?: string;
  subtitle?: string;
  items?: DonutCategory[];
  unit?: string;
  tone?: "Colour" | "Mono";
  depth?: number;
  hole?: number;
};

export function BudgetDonut({
  title = "Design health",
  subtitle,
  items = DEFAULT_CATS,
  unit = "",
  tone = "Colour",
  depth = 22,
  hole = 68,
}: BudgetDonutProps) {
  const activeItems = useMemo(() => items.filter((c) => c.amount > 0), [items]);
  const total = useMemo(() => activeItems.reduce((s, c) => s + c.amount, 0), [activeItems]);

  /* the slices' angles, clockwise from the top */
  const spans = useMemo(() => {
    if (total <= 0) return [] as Array<readonly [number, number]>;
    if (activeItems.length === 1) return [[0, 358.5] as const];
    let a = 0;
    return activeItems.map((c) => {
      const s = a;
      a += (c.amount / total) * 360;
      return [s, a] as const;
    });
  }, [activeItems, total]);

  const count = activeItems.length;
  const root = useRef<HTMLDivElement>(null);
  const [sel, setSel] = useState<number | null>(null);
  const [hot, setHot] = useState<number | null>(null);
  const [, setFrame] = useState(0);
  /* the slice drawn last: the lifted one, and still the one coming down
     until another is lifted, so it never sinks under its neighbours
     on the way back into the ring */
  const top = useRef<number | null>(null);
  const lift = useRef<Spring[]>([]);
  const hov = useRef<Spring[]>([]);
  const drop = useRef<Spring[]>([]);
  const uid = useId();
  const [view, setView] = useState<View>("3D");
  const solid = view === "3D";
  const tip = useRef<Spring>({ x: solid ? 1 : 0, v: 0, to: solid ? 1 : 0 });
  const rise = useRef<Spring[]>([]);
  const raf = useRef(0);
  const seen = useRef(false);
  const prevSel = useRef<number | null>(null);

  /* keep spring arrays synced with dynamic StressForge category count */
  if (lift.current.length !== count) {
    lift.current = Array.from({ length: count }, () => ({ x: 0, v: 0, to: 0 }));
    hov.current = Array.from({ length: count }, () => ({ x: 0, v: 0, to: 0 }));
    drop.current = Array.from({ length: count }, () => ({ x: seen.current ? 0 : 1, v: 0, to: seen.current ? 0 : 1 }));
    rise.current = Array.from({ length: count }, () => ({ x: solid ? 1 : 0, v: 0, to: solid ? 1 : 0 }));
    if (sel !== null && sel >= count) setSel(null);
    if (top.current !== null && top.current >= count) top.current = null;
  }

  const kick = () => {
    if (raf.current) return;
    let last = performance.now();
    const step = (now: number) => {
      const dt = Math.min(1 / 30, (now - last) / 1000);
      last = now;
      let moving = false;
      const run = (s: Spring, k: number, c: number) => {
        /* two half steps keep a stiff spring stable at 30fps */
        for (let n = 0; n < 2; n++) {
          const a = -k * (s.x - s.to) - c * s.v;
          s.v += a * (dt / 2);
          s.x += s.v * (dt / 2);
        }
        if (settle(s)) { s.x = s.to; s.v = 0; } else moving = true;
      };
      lift.current.forEach((s) => run(s, 320, 22)); /* zeta 0.61: up a touch past, settles */
      hov.current.forEach((s) => run(s, 500, 40));
      drop.current.forEach((s) => run(s, 260, 20));
      run(tip.current, 40, 12.6); /* critically damped: a ring tipping past flat would look broken */
      rise.current.forEach((s) => run(s, 190, 17));
      setFrame((f) => f + 1);
      raf.current = moving ? requestAnimationFrame(step) : 0;
    };
    raf.current = requestAnimationFrame(step);
  };

  useEffect(() => () => cancelAnimationFrame(raf.current), []);

  /* first view: the slices fall into the ring one after another */
  useEffect(() => {
    const el = root.current;
    if (!el || count === 0) return;
    const timers: number[] = [];
    const reveal = () => {
      if (seen.current) return;
      seen.current = true;
      if (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
        drop.current.forEach((s) => { s.x = s.to = 0; s.v = 0; });
        kick();
        return;
      }
      for (let i = 0; i < count; i++) {
        timers.push(window.setTimeout(() => {
          if (drop.current[i]) drop.current[i].to = 0;
          kick();
        }, 80 + i * 85));
      }
    };
    if (typeof IntersectionObserver === "undefined") {
      reveal();
      return () => timers.forEach(clearTimeout);
    }
    const io = new IntersectionObserver((es) => {
      if (es.some((e) => e.isIntersecting)) reveal();
    });
    io.observe(el);
    return () => { io.disconnect(); timers.forEach(clearTimeout); };
  }, [count]);

  /* a change of view: over it goes, and the slices rise once it is on
     its way down; standing up, they sink first */
  const was = useRef(solid);
  useEffect(() => {
    if (was.current === solid) return;
    was.current = solid;
    const to = solid ? 1 : 0;
    if (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      [tip.current, ...rise.current].forEach((s) => { s.x = s.to = to; s.v = 0; });
      kick();
      return;
    }
    const timers = Array.from({ length: count }, (_, i) =>
      window.setTimeout(() => {
        if (rise.current[i]) rise.current[i].to = to;
        kick();
      }, solid ? 340 + i * 80 : i * 30),
    );
    timers.push(window.setTimeout(() => { tip.current.to = to; kick(); }, solid ? 0 : 120));
    return () => timers.forEach(clearTimeout);
  }, [solid, count]);

  const pick = (i: number | null) => {
    const next = i === sel ? null : i;
    lift.current.forEach((s, k) => { s.to = k === next ? 1 : 0; });
    if (next !== null) top.current = next;
    prevSel.current = sel;
    setSel(next);
    kick();
  };

  const point = (i: number | null) => {
    if (i === hot) return;
    hov.current.forEach((s, k) => { s.to = k === i ? 1 : 0; });
    setHot(i);
    kick();
  };

  const t = tip.current.x;
  const tilt = mix(TILT, t), big = mix(BIG, t), table = CY + (depth / 2) * t;

  /* one slice as it is this frame: its top, and the walls under it */
  const slice = (i: number) => {
    const [s0, s1] = spans[i], turn = 360 * t, m = rad((s0 + s1) / 2 + turn);
    const L = lift.current[i]?.x ?? 0;
    const up = (hov.current[i]?.x ?? 0) * (1 - Math.min(1, Math.max(0, L)));
    const d = drop.current[i]?.x ?? 0;
    const ro = big + (L * SWELL + up * 2 - d * 14) * (1 - t);
    const pts = outline(s0 + turn, s1 + turn, (big * hole) / 100 - d * 14 * (1 - t), ro, mix(ROUND, t));
    const tall = Math.max(0, depth * (rise.current[i]?.x ?? (solid ? 1 : 0)));
    const ox = CX + Math.cos(m) * L * LIFT_OUT * t;
    const oy = table + Math.sin(m) * L * LIFT_OUT * t * tilt - (L * LIFT_UP * (1 - Math.max(0, Math.sin(m))) + up * 3 + d * DROP) * t;
    const at = (z: number) => ([x, y]: Pt): Pt => [ox + x, oy + y * tilt - z];
    return {
      top: `M ${line(pts.map(at(tall)))} Z`,
      walls: tall < 0.3 ? [] : facing(pts).map((run) => ({
        d: `M ${line(run.map(at(tall + 0.5)))} L ${line([...run].reverse().map(at(0)))} Z`,
        y: run.reduce((sum, p) => sum + p[1], 0) / run.length,
      })),
    };
  };

  const colour = (i: number) =>
    tone === "Mono" ? `color-mix(in srgb, var(--on) ${MONO[i % MONO.length]}%, var(--sl))` : activeItems[i].hue;

  const all = activeItems.map((_, i) => slice(i));
  /* nearly home, it goes back to its own place in the order */
  const last = top.current !== null && (lift.current[top.current]?.x ?? 0) > 0.08 ? top.current : null;
  const rest = activeItems.map((_, i) => i).filter((i) => i !== last);
  const walls = rest.flatMap((i) => all[i].walls.map((w, k) => ({ ...w, i, k }))).sort((a, b) => a.y - b.y);
  const sliceProps = (i: number) => ({
    style: { ["--c" as string]: colour(i), opacity: Math.min(1, Math.max(0, 1 - (drop.current[i]?.x ?? 0)) ** 2) },
    "data-dim": (sel !== null && sel !== i) || undefined,
    onPointerEnter: () => point(i),
    onClick: (e: React.MouseEvent) => { e.stopPropagation(); pick(i); },
  });

  const shown = sel === null ? total : (activeItems[sel]?.amount ?? total);
  const shownLabel = sel === null ? (subtitle ?? (total === 1 ? "design" : "designs")) : activeItems[sel]?.name ?? "";
  const formatted = `${shown.toLocaleString("en-US")}${unit}`;
  const up = sel === null ? prevSel.current !== null : true;
  const pct = (n: number) => (total > 0 ? Math.round((n / total) * 100) : 0);

  return (
    <div className="bdg" ref={root} data-tone={tone === "Mono" ? "mono" : "colour"} data-testid="design-health-donut">
      <div className="bdg-head">
        <div>
          <h3 className="bdg-title">{title}</h3>
        </div>
        <div className="bdg-seg" role="radiogroup" aria-label="Chart view" data-view={view}>
          <span className="bdg-seg-thumb" aria-hidden="true" data-index={view === "3D" ? "0" : "1"} />
          {VIEWS.map((x) => (
            <button key={x} id={`${uid}-${x}`} type="button" role="radio" aria-checked={view === x} className="bdg-seg-opt" onClick={() => setView(x)}>
              <span className="bdg-seg-text">{x}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="bdg-plot" onPointerLeave={() => point(null)} onClick={() => sel !== null && pick(null)}>
        <svg viewBox={`0 0 ${PLOT} ${H}`} aria-hidden="true">
          {total === 0 ? (
            <ellipse
              cx={CX}
              cy={CY}
              rx={big * 0.84}
              ry={big * 0.84 * tilt}
              fill="none"
              stroke="var(--line)"
              strokeWidth={18}
              strokeDasharray="6 6"
            />
          ) : (
            <>
              {walls.map(({ i, k, d }) => <path key={`w${i}${k}`} className="bdg-wall" d={d} {...sliceProps(i)} />)}
              {rest.map((i) => <path key={`t${i}`} className="bdg-top" d={all[i].top} {...sliceProps(i)} />)}
              {last !== null && (
                <g>
                  {all[last].walls.map((w, k) => <path key={k} className="bdg-wall" d={w.d} {...sliceProps(last)} />)}
                  <path className="bdg-top" d={all[last].top} {...sliceProps(last)} />
                </g>
              )}
            </>
          )}
        </svg>

        <div className="bdg-mid">
          <span
            className="bdg-fig"
            role="img"
            aria-label={sel === null ? `Total ${formatted} ${shownLabel}` : `${shownLabel} ${formatted}`}
          >
            <Figure v={formatted} up={up} />
          </span>
          <span className="bdg-sub">{shownLabel}</span>
        </div>
      </div>

      <div className="bdg-keys" role="radiogroup" aria-label="Design status breakdown">
        {total === 0 ? (
          <span className="bdg-empty">Run a simulation to see design health</span>
        ) : (
          activeItems.map((c, i) => (
            <button
              key={c.name}
              type="button"
              role="radio"
              aria-checked={sel === i}
              className="bdg-key"
              data-dim={(sel !== null && sel !== i) || undefined}
              style={{ ["--c" as string]: colour(i) }}
              onClick={() => pick(i)}
              onPointerEnter={() => point(i)}
              onPointerLeave={() => point(null)}
            >
              <span className="bdg-dot" />
              <span className="bdg-key-name">{c.name}</span>
              <span className="bdg-key-pct">{pct(c.amount)}%</span>
            </button>
          ))
        )}
      </div>
    </div>
  );
}

export default BudgetDonut;
