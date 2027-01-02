import type { Op } from "@/lib/dossier/ops";
import {
  FAIL_THRESHOLD,
  WARN_THRESHOLD,
  formatPercent,
  latencyComparison,
  sortNonIdleComponents,
  type SimComponent,
  type SimulationResult,
} from "@/lib/dossier/analytics";
import { PALETTE, toneForComponentStatus } from "@/lib/dossier/theme";
import { encodable, shorten, type Measure } from "@/lib/dossier/text";
import { milliseconds, numberText } from "@/lib/result-presentation";

export interface ChartBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ChartResult {
  ops: Op[];
  height: number;
  replaced: number;
}

function niceCeil(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 10;
  const exp = Math.floor(Math.log10(value));
  const base = Math.pow(10, exp);
  const norm = value / base;
  const step = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10;
  return step * base;
}

export function utilizationChartHeight(nonIdleCount: number): number {
  if (nonIdleCount === 0) return 118;
  return 58 + nonIdleCount * 19 + 20;
}

export function latencyChartHeight(): number {
  return 162;
}

/**
 * Native vector horizontal bar chart for non-idle component peak utilization.
 * Marks engine thresholds at 75% (warn) and 100% (saturation/fail).
 * Caps visual bar length cleanly while preserving exact over-capacity labels (e.g. 200.0%).
 */
export function drawUtilizationChart(
  components: SimComponent[],
  box: ChartBox,
  measure: Measure,
): ChartResult {
  const nonIdle = sortNonIdleComponents(components);
  const h = Math.max(box.h, utilizationChartHeight(nonIdle.length));
  const ops: Op[] = [];
  let replaced = 0;

  // Card frame
  ops.push({
    k: "rect",
    x: box.x,
    y: box.y,
    w: box.w,
    h,
    width: 0.75,
    fillColor: PALETTE.white,
    color: PALETTE.border,
    radius: 5,
  });

  const pad = 10;
  const titleY = box.y + 18;
  ops.push({
    k: "text",
    x: box.x + pad,
    y: titleY,
    size: 9.5,
    bold: true,
    text: "Component utilization",
    color: PALETTE.ink,
  });
  ops.push({
    k: "text",
    x: box.x + pad,
    y: titleY + 11,
    size: 7,
    text: "Non-idle components sorted by peak utilization · 75% warn · 100% limit",
    color: PALETTE.secondary,
  });

  if (!nonIdle.length) {
    const emptyText = "All components are idle (0.0% utilization) in this recorded run.";
    ops.push({
      k: "text",
      x: box.x + pad,
      y: box.y + 62,
      size: 8.5,
      text: emptyText,
      color: PALETTE.secondary,
    });
    ops.push({
      k: "text",
      x: box.x + pad,
      y: box.y + 76,
      size: 7.5,
      text: "Idle components are listed in the Components table below.",
      color: PALETTE.subtle,
    });
    return { ops, height: h, replaced };
  }

  const maxObserved = Math.max(...nonIdle.map((c) => (Number.isFinite(c.rho) ? c.rho : 0)), 0);
  const axisMax = maxObserved > 1.15 ? 1.5 : 1.2;

  const labelW = Math.min(112, Math.max(72, Math.round(box.w * 0.42)));
  const valueW = 38;
  const plotX = box.x + pad + labelW + 5;
  const trackW = Math.max(58, box.w - 2 * pad - labelW - valueW - 10);
  const plotTop = box.y + 46;
  const rowH = 19;
  const barH = 9;
  const plotBottom = plotTop + nonIdle.length * rowH - 4;

  // Threshold reference lines at 75% and 100%
  const x75 = plotX + (WARN_THRESHOLD / axisMax) * trackW;
  const x100 = plotX + (FAIL_THRESHOLD / axisMax) * trackW;

  ops.push({
    k: "line",
    x1: x75,
    y1: plotTop - 3,
    x2: x75,
    y2: plotBottom + 2,
    width: 0.7,
    dash: [2.5, 2],
    color: PALETTE.warnFg,
  });
  ops.push({
    k: "line",
    x1: x100,
    y1: plotTop - 3,
    x2: x100,
    y2: plotBottom + 2,
    width: 0.85,
    dash: [3, 2],
    color: PALETTE.failFg,
  });

  // Top labels for threshold lines
  const w75 = measure("75%", 6.5, false);
  const w100 = measure("100%", 6.5, true);
  ops.push({
    k: "text",
    x: x75 - w75 / 2,
    y: plotTop - 6,
    size: 6.5,
    text: "75%",
    color: PALETTE.warnFg,
  });
  ops.push({
    k: "text",
    x: Math.max(x75 + w75 / 2 + 4, x100 - w100 / 2),
    y: plotTop - 6,
    size: 6.5,
    bold: true,
    text: "100%",
    color: PALETTE.failFg,
  });

  // Component rows
  nonIdle.forEach((comp, idx) => {
    const rowY = plotTop + idx * rowH;
    const barY = rowY + 3;
    const tone = toneForComponentStatus(comp.status);

    // Component label
    const safeLabel = encodable(shorten(comp.label, labelW - 2, 7.5, false, measure));
    replaced += safeLabel.replaced;
    ops.push({
      k: "text",
      x: box.x + pad,
      y: rowY + 10.5,
      size: 7.5,
      bold: comp.status === "fail",
      text: safeLabel.text,
      color: PALETTE.ink,
    });

    // Background track
    ops.push({
      k: "rect",
      x: plotX,
      y: barY,
      w: trackW,
      h: barH,
      width: 0,
      fillColor: PALETTE.surfaceAlt,
      radius: 2,
    });

    // Filled bar (capped visually at axisMax)
    const rhoVal = Number.isFinite(comp.rho) ? Math.max(0, comp.rho) : 0;
    const capped = rhoVal > axisMax;
    const barW = rhoVal > 0 ? Math.max(2, (Math.min(rhoVal, axisMax) / axisMax) * trackW) : 0;
    if (barW > 0) {
      ops.push({
        k: "rect",
        x: plotX,
        y: barY,
        w: barW,
        h: barH,
        width: 0,
        fillColor: tone.fg,
        radius: 2,
      });
    }
    if (capped) {
      // Visual cap marker at right edge of capped bar (white slash marks)
      const cx = plotX + trackW - 4;
      ops.push({ k: "line", x1: cx, y1: barY + barH - 1, x2: cx + 2.5, y2: barY + 1, width: 1.1, color: PALETTE.white });
      ops.push({ k: "line", x1: cx - 3, y1: barY + barH - 1, x2: cx - 0.5, y2: barY + 1, width: 1.1, color: PALETTE.white });
    }

    // Exact percentage label right-aligned
    const pctText = formatPercent(comp.rho);
    const pctW = measure(pctText, 7.5, comp.status === "fail" || comp.status === "warn");
    ops.push({
      k: "text",
      x: box.x + box.w - pad - pctW,
      y: rowY + 10.5,
      size: 7.5,
      bold: comp.status === "fail" || comp.status === "warn",
      text: pctText,
      color: tone.fg,
    });
  });

  // Bottom baseline axis ticks
  const axisY = plotBottom + 11;
  ops.push({ k: "line", x1: plotX, y1: plotBottom + 2, x2: plotX + trackW, y2: plotBottom + 2, width: 0.45, color: PALETTE.border });
  ops.push({ k: "text", x: plotX, y: axisY, size: 6.5, text: "0%", color: PALETTE.subtle });
  const capLabel = maxObserved > axisMax ? `${Math.round(axisMax * 100)}% cap` : `${Math.round(axisMax * 100)}%`;
  const capW = measure(capLabel, 6.5, false);
  ops.push({ k: "text", x: plotX + trackW - capW, y: axisY, size: 6.5, text: capLabel, color: PALETTE.subtle });

  return { ops, height: h, replaced };
}

/**
 * Native vector latency percentile chart (p50, p95, p99) on a common linear scale including the p95 target.
 * Applies pass/fail styling strictly to p95; p50 and p99 remain neutral context bars.
 */
export function drawLatencyChart(
  sim: SimulationResult,
  box: ChartBox,
  measure: Measure,
): ChartResult {
  const h = Math.max(box.h, latencyChartHeight());
  const ops: Op[] = [];
  const lat = latencyComparison(sim);
  const validTarget = Number.isFinite(sim.p95Target) && sim.p95Target > 0;

  // Card frame
  ops.push({
    k: "rect",
    x: box.x,
    y: box.y,
    w: box.w,
    h,
    width: 0.75,
    fillColor: PALETTE.white,
    color: PALETTE.border,
    radius: 5,
  });

  const pad = 10;
  const titleY = box.y + 18;
  ops.push({
    k: "text",
    x: box.x + pad,
    y: titleY,
    size: 9.5,
    bold: true,
    text: "Latency percentiles",
    color: PALETTE.ink,
  });
  ops.push({
    k: "text",
    x: box.x + pad,
    y: titleY + 11,
    size: 7,
    text: "Common scale (ms) · pass/fail target applies to p95 only",
    color: PALETTE.secondary,
  });

  const maxVal = Math.max(
    Number.isFinite(sim.p50) ? sim.p50 : 0,
    Number.isFinite(sim.p95) ? sim.p95 : 0,
    Number.isFinite(sim.p99) ? sim.p99 : 0,
    validTarget ? sim.p95Target : 0,
    1,
  );
  const scaleMax = niceCeil(maxVal * 1.12);

  const labelW = 24;
  const valueW = 56;
  const plotX = box.x + pad + labelW + 6;
  const trackW = Math.max(60, box.w - 2 * pad - labelW - valueW - 10);
  const plotTop = box.y + 48;
  const rowH = 26;
  const barH = 12;
  const plotBottom = plotTop + 3 * rowH - 6;

  // Light vertical grid ticks (0%, 50%, 100% of scaleMax)
  const midX = plotX + trackW * 0.5;
  ops.push({ k: "line", x1: midX, y1: plotTop - 2, x2: midX, y2: plotBottom + 2, width: 0.4, color: PALETTE.borderSoft });
  ops.push({ k: "line", x1: plotX + trackW, y1: plotTop - 2, x2: plotX + trackW, y2: plotBottom + 2, width: 0.4, color: PALETTE.borderSoft });

  // Bars
  const p95Color = lat.meetsTarget === true ? PALETTE.okFg : lat.meetsTarget === false ? PALETTE.failFg : PALETTE.brand;
  const rows = [
    { label: "p50", value: sim.p50, color: PALETTE.idleFg, bold: false, textColor: PALETTE.ink },
    { label: "p95", value: sim.p95, color: p95Color, bold: true, textColor: p95Color },
    { label: "p99", value: sim.p99, color: PALETTE.brand, bold: false, textColor: PALETTE.ink },
  ];

  rows.forEach((r, idx) => {
    const rowY = plotTop + idx * rowH;
    const barY = rowY + 3;
    ops.push({
      k: "text",
      x: box.x + pad,
      y: rowY + 12,
      size: 8,
      bold: r.bold,
      text: r.label,
      color: r.bold ? PALETTE.ink : PALETTE.secondary,
    });
    ops.push({
      k: "rect",
      x: plotX,
      y: barY,
      w: trackW,
      h: barH,
      width: 0,
      fillColor: PALETTE.surfaceAlt,
      radius: 2.5,
    });
    const val = Number.isFinite(r.value) ? Math.max(0, r.value) : 0;
    const barW = val > 0 ? Math.max(2, (Math.min(val, scaleMax) / scaleMax) * trackW) : 0;
    if (barW > 0) {
      ops.push({
        k: "rect",
        x: plotX,
        y: barY,
        w: barW,
        h: barH,
        width: 0,
        fillColor: r.color,
        radius: 2.5,
      });
    }
    const vText = milliseconds(r.value);
    const vW = measure(vText, 7.5, r.bold);
    ops.push({
      k: "text",
      x: box.x + box.w - pad - vW,
      y: rowY + 12,
      size: 7.5,
      bold: r.bold,
      text: vText,
      color: r.textColor,
    });
  });

  // Labeled dashed p95 target reference line drawn on top of bars so it stays crisp and visible
  if (validTarget) {
    const tx = plotX + (Math.min(sim.p95Target, scaleMax) / scaleMax) * trackW;
    ops.push({
      k: "line",
      x1: tx,
      y1: plotTop - 4,
      x2: tx,
      y2: plotBottom + 3,
      width: 1.0,
      dash: [3, 2],
      color: PALETTE.brand,
    });
    const tLabel = `p95 target: ${milliseconds(sim.p95Target)}`;
    const tW = measure(tLabel, 6.8, true);
    const lx = Math.max(plotX, Math.min(plotX + trackW - tW, tx - tW / 2));
    ops.push({
      k: "text",
      x: lx,
      y: plotTop - 7,
      size: 6.8,
      bold: true,
      text: tLabel,
      color: PALETTE.brand,
    });
  }

  // Bottom axis ticks
  const axisY = plotBottom + 11;
  ops.push({ k: "line", x1: plotX, y1: plotBottom + 2, x2: plotX + trackW, y2: plotBottom + 2, width: 0.45, color: PALETTE.border });
  ops.push({ k: "text", x: plotX, y: axisY, size: 6.5, text: "0 ms", color: PALETTE.subtle });
  const midLabel = `${numberText(scaleMax / 2, 0)} ms`;
  ops.push({ k: "text", x: midX - measure(midLabel, 6.5, false) / 2, y: axisY, size: 6.5, text: midLabel, color: PALETTE.subtle });
  const maxLabel = `${numberText(scaleMax, 0)} ms`;
  ops.push({ k: "text", x: plotX + trackW - measure(maxLabel, 6.5, false), y: axisY, size: 6.5, text: maxLabel, color: PALETTE.subtle });

  // Concise bottom summary note inside the card
  const footY = h - 10;
  if (box.y + footY > axisY + 8) {
    const summary = validTarget
      ? `p95 vs target: ${lat.deltaText}${lat.ratioText ? ` (${lat.ratioText})` : ""}`
      : "p95 target unavailable";
    ops.push({
      k: "text",
      x: box.x + pad,
      y: box.y + footY,
      size: 7.2,
      bold: lat.meetsTarget === false,
      text: summary,
      color: lat.meetsTarget === false ? PALETTE.failFg : lat.meetsTarget === true ? PALETTE.okFg : PALETTE.secondary,
    });
  }

  return { ops, height: h, replaced: 0 };
}
