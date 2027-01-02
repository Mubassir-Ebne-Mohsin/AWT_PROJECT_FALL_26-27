import type { DossierReport, Op } from "@/lib/dossier/ops";
import { SHORT_STATUS_WORD, formatPercent, matchComponentResults } from "@/lib/dossier/analytics";
import { PALETTE, toneForComponentStatus } from "@/lib/dossier/theme";
import { encodable, shorten, wrap, type Measure } from "@/lib/dossier/text";
import { compactTokens } from "@/lib/dossier/settings";

/**
 * The architecture diagram, drawn from the graph's own positions (rules R5 and R6 in docs/PDF-DOSSIER-SCOPE.md).
 * A component's result is shown with restrained status color, distinct monochrome border patterns, and explicit text
 * status so it reads cleanly both on screen and in grayscale print.
 */
export const NODE_W = 150;
export const NODE_H = 60;
export const READABLE_SCALE = 0.45;
export const ILLEGIBLE_SCALE = 0.3;

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The scale that fits the graph in the box (never enlarged beyond 1), and the size the graph needs at scale 1. */
export function fitScale(report: Pick<DossierReport, "graph">, box: Pick<Box, "w" | "h">): { scale: number; width: number; height: number } {
  const nodes = report.graph.nodes;
  if (!nodes.length) return { scale: 1, width: 0, height: 0 };
  const minX = Math.min(...nodes.map((n) => n.x)), maxX = Math.max(...nodes.map((n) => n.x));
  const minY = Math.min(...nodes.map((n) => n.y)), maxY = Math.max(...nodes.map((n) => n.y));
  const width = maxX - minX + NODE_W, height = maxY - minY + NODE_H;
  return { scale: Math.min(1, box.w / width, box.h / height), width, height };
}

/**
 * The smallest vertical distance, in the graph's own units, between two components that sit over the same stretch of the page: no box
 * may grow past it without touching the box below. Large when no two components share a column.
 */
export function verticalClearance(nodes: { x: number; y: number }[]): number {
  let best = Infinity;
  for (let i = 0; i < nodes.length; i++)
    for (let j = i + 1; j < nodes.length; j++) {
      const dy = Math.abs(nodes[i].y - nodes[j].y);
      if (dy > 0 && Math.abs(nodes[i].x - nodes[j].x) < NODE_W) best = Math.min(best, dy);
    }
  return best;
}

export const MAX_SETTINGS_LINES = 2;

/** Packs the settings, in order, onto as few lines as fit the width; an item is never split. Always at least one line when there are items. */
export function wrapTokens(tokens: string[], width: number, size: number, measure: Measure): string[] {
  const lines: string[] = [];
  let current = "";
  for (const token of tokens) {
    const next = current ? current + "  " + token : token;
    if (current && measure(next, size, false) > width) {
      lines.push(current);
      current = token;
    } else current = next;
  }
  if (current) lines.push(current);
  return lines;
}

type Status = keyof typeof SHORT_STATUS_WORD;

/**
 * Status-tinted rounded card + distinct monochrome border pattern:
 * - ok: solid border
 * - warn: dashed [4, 2]
 * - fail: double solid border (outer + 2 pt inset)
 * - idle: dotted [1, 2]
 * - no result: thin neutral border
 */
function borderOps(status: Status | null, x: number, y: number, w: number, h: number, radius = 3.5): Op[] {
  const tone = toneForComponentStatus(status);
  const r = Math.min(radius, w / 4, h / 4);
  const outer = (width: number, dash?: [number, number]): Extract<Op, { k: "rect" }> => ({
    k: "rect",
    x,
    y,
    w,
    h,
    width,
    fill: 1,
    fillColor: tone.bg,
    color: status ? tone.fg : PALETTE.border,
    radius: r,
    ...(dash ? { dash } : {}),
  });
  if (status === "fail") {
    const inset = Math.min(2, w / 8, h / 8);
    return [
      outer(1.2),
      {
        k: "rect",
        x: x + inset,
        y: y + inset,
        w: w - 2 * inset,
        h: h - 2 * inset,
        width: 1.0,
        color: tone.fg,
        radius: Math.max(0, r - inset * 0.6),
      },
    ];
  }
  if (status === "warn") return [outer(1.3, [4, 2])];
  if (status === "idle") return [outer(0.8, [1, 2])];
  if (status === "ok") return [outer(1.0)];
  return [outer(0.6)];
}

/** The point where the line from the centre of the box towards (tx, ty) leaves the box. */
function exitPoint(cx: number, cy: number, w: number, h: number, tx: number, ty: number) {
  const dx = tx - cx, dy = ty - cy;
  if (dx === 0 && dy === 0) return { x: cx, y: cy };
  const t = Math.min(dx === 0 ? Infinity : w / 2 / Math.abs(dx), dy === 0 ? Infinity : h / 2 / Math.abs(dy));
  return { x: cx + dx * t, y: cy + dy * t };
}

export interface Drawn {
  ops: Op[];
  scale: number;
  legible: boolean;
  /** The height the drawing actually uses, so the caller can place what follows right under it. */
  height: number;
  /** Characters replaced because the font cannot draw them. */
  replaced: number;
  /** True when each box also carries a line of its main settings (there was room, and at least one component has settings). */
  settings: boolean;
}

/** What the diagram can truthfully say about each component's result. Statuses belong to the report's revision only if the run matches it. */
export function statusesFor(report: DossierReport): Map<string, { status: Status; rho: number }> | null {
  const run = report.run;
  if (!run || !run.matchesRevision || run.designRevision !== report.revision || !run.simulation) return null;
  const matched = matchComponentResults(report);
  const byId = new Map<string, { status: Status; rho: number }>();
  for (const [id, c] of matched.entries()) byId.set(id, { status: c.status, rho: c.rho });
  return byId;
}

/** Wraps a component label up to `maxLines` lines, shortening only the final line if it still overflows. */
function wrapLabel(text: string, width: number, size: number, maxLines: number, measure: Measure): string[] {
  if (maxLines <= 1 || measure(text, size, true) <= width) return [shorten(text, width, size, true, measure)];
  const raw = wrap(text, width, size, true, measure);
  if (raw.length <= maxLines) return raw;
  const kept = raw.slice(0, maxLines - 1);
  const rest = raw.slice(maxLines - 1).join(" ");
  kept.push(shorten(rest, width, size, true, measure));
  return kept;
}

export function drawDiagram(report: DossierReport, box: Box, measure: Measure): Drawn {
  const nodes = report.graph.nodes;
  const { scale, width, height } = fitScale(report, box);
  if (!nodes.length) return { ops: [], scale: 1, legible: true, height: 0, replaced: 0, settings: false };
  if (scale < ILLEGIBLE_SCALE) return { ops: [], scale, legible: false, height: 0, replaced: 0, settings: false };
  const statuses = statusesFor(report);
  const minX = Math.min(...nodes.map((n) => n.x)), minY = Math.min(...nodes.map((n) => n.y));
  const ox = box.x + (box.w - width * scale) / 2, oy = box.y;
  const baseH = NODE_H * scale;
  const place = new Map(nodes.map((n) => [n.id, { x: ox + (n.x - minX) * scale, y: oy + (n.y - minY) * scale }]));
  const size = Math.max(4.5, Math.min(8.2, 13.5 * scale));
  const small = Math.max(3.8, size - 1.4);
  const bw = NODE_W * scale;
  const innerW = Math.max(12, bw - 9);
  const lineGap = 1.6;
  const labelGap = 1.4;

  // Measure whether any node benefits from a 2-line wrapped label so full names (e.g. "Flash Sale Shopping") stay readable.
  const encodedLabels = nodes.map((n) => encodable(n.label));
  const twoLineLabels = encodedLabels.map((e) => wrapLabel(e.text, innerW, size, 2, measure));
  const needsTwoLabelLines = twoLineLabels.some((ls) => ls.length > 1);

  const wrappedSettings = nodes.map((n) => wrapTokens(compactTokens(n.props as Record<string, unknown>), innerW, small, measure));
  const wantedSettings = Math.min(MAX_SETTINGS_LINES, Math.max(0, ...wrappedSettings.map((w) => w.length)));

  const clearance = verticalClearance(nodes) * scale - 4;
  const pageRoom = Math.max(0, box.h - height * scale);
  const reach = Math.min(clearance, baseH + pageRoom);

  const needFor = (labelLines: number, settingLines: number) => {
    // Exact stack height matching draw coordinates:
    // top pad (4.5) + label block + meta gap (2.5) + meta (small) + settings rows + clearance gap (4.0) + status (small) + bottom pad (4.0)
    const labelBlock = labelLines * size + Math.max(0, labelLines - 1) * labelGap;
    const settingsBlock = settingLines > 0 ? settingLines * (small + lineGap) : 0;
    return 4.5 + labelBlock + 2.5 + small + settingsBlock + 4.0 + small + 4.0;
  };

  // Choose label line count (prefer 2 lines when needed and room permits) and settings line count (prefer full, then 1, then 0).
  const canUseTwoLabel = needsTwoLabelLines && reach >= needFor(2, 0);
  const maxLabelLines = canUseTwoLabel ? 2 : 1;
  let settingLines = 0;
  if (wantedSettings >= 1) {
    if (reach >= needFor(maxLabelLines, wantedSettings)) settingLines = wantedSettings;
    else if (reach >= needFor(maxLabelLines, 1)) settingLines = 1;
  }
  const withSettings = settingLines > 0;
  const requiredH = needFor(maxLabelLines, settingLines);
  const bh = Math.max(baseH, Math.min(reach, requiredH));

  const ops: Op[] = [];
  let replaced = 0;

  // Connections first, so the filled component boxes sit cleanly over edge endpoints.
  // Never invent per-edge RPS labels (DesignReport does not provide per-edge flow values).
  for (const e of report.graph.edges) {
    const a = place.get(e.from), b = place.get(e.to);
    if (!a || !b) continue;
    const ac = { x: a.x + bw / 2, y: a.y + bh / 2 }, bc = { x: b.x + bw / 2, y: b.y + bh / 2 };
    const start = exitPoint(ac.x, ac.y, bw, bh, bc.x, bc.y), end = exitPoint(bc.x, bc.y, bw, bh, ac.x, ac.y);
    ops.push({ k: "line", x1: start.x, y1: start.y, x2: end.x, y2: end.y, width: 0.85, color: PALETTE.subtle });
    const angle = Math.atan2(end.y - start.y, end.x - start.x);
    const head = Math.max(3.2, 6 * Math.min(1, scale * 1.45));
    for (const side of [-0.45, 0.45]) {
      ops.push({
        k: "line",
        x1: end.x,
        y1: end.y,
        x2: end.x - head * Math.cos(angle + side),
        y2: end.y - head * Math.sin(angle + side),
        width: 0.85,
        color: PALETTE.subtle,
      });
    }
  }

  const radius = Math.max(2, Math.min(4.5, 5.5 * scale));
  nodes.forEach((n, idx) => {
    const p = place.get(n.id)!;
    const result = statuses?.get(n.id) ?? null;
    const tone = toneForComponentStatus(result?.status ?? null);
    ops.push(...borderOps(result?.status ?? null, p.x, p.y, bw, bh, radius));

    const labelEnc = encodedLabels[idx];
    const labelRows = maxLabelLines > 1 ? twoLineLabels[idx] : [shorten(labelEnc.text, innerW, size, true, measure)];
    const regionPart = n.props && "region" in n.props && n.props.region ? " · " + n.props.region : "";
    const metaEnc = encodable(shorten(`${n.type}${regionPart}`, innerW, small, false, measure));
    const statusText = result ? `${SHORT_STATUS_WORD[result.status]} ${formatPercent(result.rho)}` : "no result";
    const statusEnc = encodable(shorten(statusText, innerW, small, true, measure));
    replaced += labelEnc.replaced + metaEnc.replaced + statusEnc.replaced;

    const lastLabelY = p.y + 4.5 + size + (labelRows.length - 1) * (size + labelGap);
    labelRows.forEach((row, rIdx) => {
      ops.push({
        k: "text",
        x: p.x + 4.5,
        y: p.y + 4.5 + size + rIdx * (size + labelGap),
        size,
        bold: true,
        text: row,
        color: PALETTE.ink,
      });
    });

    const metaY = lastLabelY + 2.5 + small;
    ops.push({ k: "text", x: p.x + 4.5, y: metaY, size: small, text: metaEnc.text, color: PALETTE.secondary });

    if (withSettings) {
      const mine = wrappedSettings[idx];
      const rows = settingLines === 1 && mine.length > 1 ? [mine.join("  ")] : mine.slice(0, settingLines);
      rows.forEach((row, k) => {
        const line = encodable(shorten(row, innerW, small, false, measure));
        replaced += line.replaced;
        if (line.text) {
          ops.push({
            k: "text",
            x: p.x + 4.5,
            y: metaY + (k + 1) * (small + lineGap),
            size: small,
            text: line.text,
            color: PALETTE.ink,
          });
        }
      });
    }

    ops.push({
      k: "text",
      x: p.x + 4.5,
      y: p.y + bh - 4,
      size: small,
      bold: result?.status === "fail" || result?.status === "warn",
      text: statusEnc.text,
      color: tone.fg,
    });
  });

  return { ops, scale, legible: true, height: height * scale + Math.max(0, bh - baseH), replaced, settings: withSettings };
}

/** The legend in words: how a status is shown both in color and in monochrome border style. */
export const LEGEND: { status: Status | null; text: string }[] = [
  { status: "ok", text: "solid: healthy (<75%)" },
  { status: "warn", text: "dashed: near limit (75-100%)" },
  { status: "fail", text: "double: over limit (>=100%)" },
  { status: "idle", text: "dotted: idle" },
  { status: null, text: "thin: no result" },
];

/** Legend swatches as drawing operations starting at (x, y), wrapping cleanly to a second row when `maxWidth` is set. */
export function drawLegend(
  x: number,
  y: number,
  measure: Measure,
  maxWidth = Infinity,
): { ops: Op[]; width: number; height: number } {
  const ops: Op[] = [];
  let cx = x;
  let cy = y;
  let maxUsedW = 0;
  const rowHeight = 13;

  for (const item of LEGEND) {
    const t = encodable(item.text).text;
    const itemW = 18 + measure(t, 6.8, false) + 12;
    if (cx > x && cx - x + itemW - 12 > maxWidth) {
      cx = x;
      cy += rowHeight;
    }
    ops.push(...borderOps(item.status, cx, cy, 13, 8.5, 2));
    ops.push({ k: "text", x: cx + 17, y: cy + 6.8, size: 6.8, text: t, color: PALETTE.secondary });
    cx += itemW;
    maxUsedW = Math.max(maxUsedW, cx - x);
  }
  return { ops, width: maxUsedW, height: cy - y + 10 };
}
