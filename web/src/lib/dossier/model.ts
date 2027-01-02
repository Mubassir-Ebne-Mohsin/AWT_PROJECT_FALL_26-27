import {
  FAIL_THRESHOLD,
  STATUS_LABEL,
  WARN_THRESHOLD,
  buildCapacityEstimate,
  buildDiagnosisLines,
  classifyRunState,
  derivePeakOfferedRps,
  deriveWriteRatio,
  describeRegionHop,
  errorComparison,
  filteredLimitations,
  formatPercent,
  latencyComparison,
  matchComponentResults,
  resolveNodeRegion,
  sortNonIdleComponents,
  throughputComparison,
  usableSimulation,
  type SimComponent,
  type SimulationResult,
} from "@/lib/dossier/analytics";
import { drawLatencyChart, drawUtilizationChart, latencyChartHeight, utilizationChartHeight } from "@/lib/dossier/charts";
import { drawDiagram, drawLegend, fitScale, ILLEGIBLE_SCALE, READABLE_SCALE } from "@/lib/dossier/diagram";
import { A4, MARGIN, type Dossier, type DossierReport, type Op, type Page, type RgbColor } from "@/lib/dossier/ops";
import { propertyText, SETTINGS_KEY } from "@/lib/dossier/settings";
import { dossierFileName, encodable, shorten, utcStamp, wrap, type Measure } from "@/lib/dossier/text";
import { PALETTE, TONES, toneForComponentStatus, toneForVerdict, type ToneStyle } from "@/lib/dossier/theme";
import { noteScopeText, runStatementWith, verdictSentence } from "@/lib/report-presentation";
import { milliseconds, numberText } from "@/lib/result-presentation";

/**
 * Executive engineering PDF dossier layout (docs/PDF-DOSSIER-SCOPE.md).
 * Pure function of (report, options, measure): deterministic, zero DOM/network/PDF-library imports,
 * no new simulations or AI requests, and strict provenance / honesty preservation.
 */
export interface DossierOptions {
  /** Include the decisions and assumptions the report holds. */
  includeNotes: boolean;
}

const BODY = 9;
const LINE = 1.32;

const SOURCE_LINE: Record<DossierReport["source"], string> = {
  ai: "AI-drafted by a hosted model, then reviewed and created by the owner. The simulation figures below are not AI output.",
  scripted: "Keyword-rules draft (no AI), reviewed and created by the owner.",
  template: "Started from a template.",
  import: "Imported from a file.",
  blank: "Started from a blank canvas.",
};

// Re-export so existing callers and tests keep importing propertyText from model.ts.
export { propertyText };

interface TableColumn {
  title: string;
  w: number;
  align?: "left" | "right";
}

interface TableCell {
  text: string;
  bold?: boolean;
  color?: RgbColor;
}

class Layout {
  readonly pages: Page[] = [];
  private page!: Page;
  y = 0;
  replaced = 0;
  constructor(private readonly measure: Measure) {}

  get width() {
    return this.page.width - 2 * MARGIN;
  }
  /** Leaves clear room above the provenance footer line (height - 44) and brand credit (height - 14). */
  get bottom() {
    return this.page.height - 52;
  }
  get left() {
    return MARGIN;
  }
  get room() {
    return this.bottom - this.y;
  }
  get currentPage() {
    return this.page;
  }

  newPage(landscape = false) {
    this.page = { width: landscape ? A4.height : A4.width, height: landscape ? A4.width : A4.height, ops: [], replaced: 0 };
    this.pages.push(this.page);
    // Page 1 starts below the top-right pdfBrandOps band (y <= 30); continuation pages sit below the running header (y = 48).
    this.y = this.pages.length === 1 ? 36 : 56;
  }
  ensure(h: number) {
    if (this.y + h > this.bottom) this.newPage();
  }
  gap(h: number) {
    this.y += h;
  }
  push(...ops: Op[]) {
    this.page.ops.push(...ops);
  }
  safe(text: string): string {
    const e = encodable(text);
    this.page.replaced += e.replaced;
    this.replaced += e.replaced;
    return e.text;
  }
  addReplaced(n: number) {
    this.page.replaced += n;
    this.replaced += n;
  }
  safeText(text: string, page: Page): string {
    const e = encodable(text);
    page.replaced += e.replaced;
    this.replaced += e.replaced;
    return e.text;
  }
  lines(text: string, width: number, size: number, bold: boolean): string[] {
    return wrap(this.safe(text), width, size, bold, this.measure);
  }

  paragraph(
    text: string,
    o: { size?: number; bold?: boolean; color?: RgbColor; indent?: number; after?: number } = {},
  ) {
    const size = o.size ?? BODY;
    const indent = o.indent ?? 0;
    const color = o.color ?? PALETTE.ink;
    for (const line of this.lines(text, this.width - indent, size, !!o.bold)) {
      this.ensure(size * LINE);
      this.push({ k: "text", x: MARGIN + indent, y: this.y + size, size, text: line, bold: o.bold, color });
      this.y += size * LINE;
    }
    this.y += o.after ?? 3;
  }

  /** Clean engineering section header with subtle accent rule and optional right-aligned meta text. */
  heading(text: string, meta?: string, keepWith = 36) {
    this.ensure(22 + keepWith);
    this.gap(4);
    const titleSafe = this.safe(text);
    this.push({ k: "text", x: MARGIN, y: this.y + 11, size: 11, bold: true, text: titleSafe, color: PALETTE.ink });
    if (meta) {
      const metaSafe = this.safe(meta);
      const mw = this.measure(metaSafe, 7.5, false);
      this.push({ k: "text", x: MARGIN + this.width - mw, y: this.y + 11, size: 7.5, text: metaSafe, color: PALETTE.secondary });
    }
    this.y += 15;
    this.push({ k: "line", x1: MARGIN, y1: this.y, x2: MARGIN + this.width, y2: this.y, width: 0.65, color: PALETTE.border });
    this.push({ k: "line", x1: MARGIN, y1: this.y, x2: MARGIN + 36, y2: this.y, width: 1.5, color: PALETTE.brand });
    this.gap(7);
  }

  /** Rounded callout card with left accent bar; splits onto a fresh page before drawing if it won't fit intact. */
  callout(title: string, bodyLines: string[], tone: ToneStyle, opts: { badge?: string; bodySize?: number } = {}) {
    const padX = 10;
    const padY = 8;
    const bodySize = opts.bodySize ?? 8.5;
    const innerW = this.width - padX * 2 - 4;
    const wrapped: string[] = [];
    for (const para of bodyLines) {
      wrapped.push(...this.lines(para, innerW, bodySize, false));
    }
    const titleH = title ? 13 : 0;
    const h = padY * 2 + titleH + wrapped.length * (bodySize * LINE) + (wrapped.length > 0 && title ? 2 : 0);

    // If the entire card fits on one page, keep it together; otherwise render gracefully line by line.
    if (h <= this.bottom - 60) {
      this.ensure(h + 4);
      this.push({
        k: "rect",
        x: MARGIN,
        y: this.y,
        w: this.width,
        h,
        width: 0.75,
        fillColor: tone.bg,
        color: tone.border,
        radius: 4.5,
      });
      // Left accent bar
      this.push({
        k: "rect",
        x: MARGIN,
        y: this.y,
        w: 3.2,
        h,
        width: 0,
        fillColor: tone.fg,
        radius: 1.5,
      });
      let cy = this.y + padY;
      if (title) {
        const tSafe = this.safe(title);
        if (opts.badge) {
          const bSafe = this.safe(opts.badge);
          const bw = this.measure(bSafe, 7, true) + 10;
          this.push({
            k: "rect",
            x: MARGIN + padX + 2,
            y: cy - 1,
            w: bw,
            h: 11.5,
            width: 0.6,
            fillColor: PALETTE.white,
            color: tone.fg,
            radius: 3,
          });
          this.push({ k: "text", x: MARGIN + padX + 7, y: cy + 7.5, size: 7, bold: true, text: bSafe, color: tone.fg });
          this.push({ k: "text", x: MARGIN + padX + bw + 8, y: cy + 8.5, size: 9.5, bold: true, text: tSafe, color: PALETTE.ink });
        } else {
          this.push({ k: "text", x: MARGIN + padX + 2, y: cy + 8.5, size: 8.5, bold: true, text: tSafe, color: tone.fg });
        }
        cy += titleH + 2;
      }
      for (const line of wrapped) {
        this.push({ k: "text", x: MARGIN + padX + 2, y: cy + bodySize, size: bodySize, text: line, color: PALETTE.ink });
        cy += bodySize * LINE;
      }
      this.y += h + 6;
    } else {
      if (title) this.paragraph(title, { size: 9.5, bold: true, color: tone.fg, after: 2 });
      for (const para of bodyLines) this.paragraph(para, { size: bodySize, after: 2 });
      this.gap(3);
    }
  }

  bullets(items: string[], size = BODY, color: RgbColor = PALETTE.ink) {
    for (const item of items) {
      const lines = this.lines(item, this.width - 14, size, false);
      lines.forEach((line, i) => {
        this.ensure(size * LINE);
        if (i === 0) {
          this.push({ k: "text", x: MARGIN + 3, y: this.y + size, size, bold: true, text: "-", color: PALETTE.brand });
        }
        this.push({ k: "text", x: MARGIN + 13, y: this.y + size, size, text: line, color });
        this.y += size * LINE;
      });
      this.y += 2;
    }
    this.y += 2;
  }

  /**
   * Publication-grade table with rounded header bar, subtle alternating zebra rows, right-aligned numeric columns,
   * measured cell wrapping, and automatic header repetition across page breaks.
   */
  table(columns: TableColumn[], rows: Array<Array<string | TableCell>>, size = 8) {
    const padX = 4;
    const padY = 4;
    const total = columns.reduce((s, c) => s + c.w, 0);
    const scale = this.width / total;
    const widths = columns.map((c) => c.w * scale);

    const drawHeader = () => {
      const h = size * LINE + padY * 2;
      this.ensure(h + size * LINE * 1.5 + padY * 2);
      this.push({
        k: "rect",
        x: MARGIN,
        y: this.y,
        w: this.width,
        h,
        width: 0,
        fillColor: PALETTE.surfaceAlt,
        radius: 3,
      });
      this.push({
        k: "line",
        x1: MARGIN,
        y1: this.y + h,
        x2: MARGIN + this.width,
        y2: this.y + h,
        width: 0.7,
        color: PALETTE.border,
      });
      let x = MARGIN;
      columns.forEach((c, i) => {
        const title = wrap(this.safe(c.title), widths[i] - 2 * padX, size, true, this.measure)[0] ?? "";
        const tw = this.measure(title, size, true);
        const tx = c.align === "right" ? x + widths[i] - padX - tw : x + padX;
        this.push({ k: "text", x: tx, y: this.y + padY + size - 0.5, size, bold: true, text: title, color: PALETTE.secondary });
        x += widths[i];
      });
      this.y += h;
    };

    drawHeader();
    rows.forEach((rawRow, rowIdx) => {
      const normCells = rawRow.map((cell) => (typeof cell === "string" ? { text: cell } : cell));
      const wrappedCells = normCells.map((cell, i) => this.lines(cell.text, Math.max(8, widths[i] - 2 * padX), size, !!cell.bold));
      const maxLines = Math.max(1, ...wrappedCells.map((c) => c.length));
      const h = maxLines * size * LINE + padY * 2;

      if (this.y + h > this.bottom) {
        this.newPage();
        drawHeader();
      }
      if (rowIdx % 2 === 1) {
        this.push({ k: "rect", x: MARGIN, y: this.y, w: this.width, h, width: 0, fillColor: PALETTE.surface });
      }
      let x = MARGIN;
      wrappedCells.forEach((lines, i) => {
        const cell = normCells[i];
        const col = columns[i];
        lines.forEach((line, j) => {
          const lw = this.measure(line, size, !!cell.bold);
          const tx = col.align === "right" ? x + widths[i] - padX - lw : x + padX;
          this.push({
            k: "text",
            x: tx,
            y: this.y + padY + size - 0.5 + j * size * LINE,
            size,
            bold: cell.bold,
            text: line,
            color: cell.color ?? PALETTE.ink,
          });
        });
        x += widths[i];
      });
      this.y += h;
      this.push({ k: "line", x1: MARGIN, y1: this.y, x2: MARGIN + this.width, y2: this.y, width: 0.35, color: PALETTE.borderSoft });
    });
    this.y += 7;
  }

  /** Compact two-column key-value grid inside a soft rounded surface card. */
  keyValueGrid(entries: Array<[string, string]>) {
    if (!entries.length) return;
    const padX = 10;
    const padY = 8;
    const colGap = 16;
    const colW = (this.width - padX * 2 - colGap) / 2;
    const keyW = Math.min(108, colW * 0.48);
    const valW = colW - keyW - 6;
    const size = 8.2;

    const pairs: Array<Array<{ key: string; valLines: string[] }>> = [];
    for (let i = 0; i < entries.length; i += 2) {
      const row: Array<{ key: string; valLines: string[] }> = [];
      for (const item of entries.slice(i, i + 2)) {
        row.push({ key: this.safe(item[0]), valLines: this.lines(item[1], valW, size, true) });
      }
      pairs.push(row);
    }

    const rowHeights = pairs.map((row) => Math.max(...row.map((c) => Math.max(1, c.valLines.length))) * (size * LINE) + 5);
    const totalH = padY * 2 + rowHeights.reduce((a, b) => a + b, 0);
    this.ensure(totalH + 4);

    this.push({
      k: "rect",
      x: MARGIN,
      y: this.y,
      w: this.width,
      h: totalH,
      width: 0.65,
      fillColor: PALETTE.surface,
      color: PALETTE.border,
      radius: 5,
    });

    let cy = this.y + padY;
    pairs.forEach((row, rIdx) => {
      const rh = rowHeights[rIdx];
      row.forEach((cell, cIdx) => {
        const cx = MARGIN + padX + cIdx * (colW + colGap);
        this.push({ k: "text", x: cx, y: cy + size, size, text: cell.key, color: PALETTE.secondary });
        cell.valLines.forEach((line, lIdx) => {
          this.push({
            k: "text",
            x: cx + keyW + 6,
            y: cy + size + lIdx * size * LINE,
            size,
            bold: true,
            text: line,
            color: PALETTE.ink,
          });
        });
      });
      if (rIdx < pairs.length - 1) {
        this.push({
          k: "line",
          x1: MARGIN + padX,
          y1: cy + rh - 2,
          x2: MARGIN + this.width - padX,
          y2: cy + rh - 2,
          width: 0.35,
          color: PALETTE.borderSoft,
        });
      }
      cy += rh;
    });
    this.y += totalH + 6;
  }

  /** Renders the four aligned executive KPI tiles across the full portrait content width. */
  kpiStrip(sim: SimulationResult, traffic: DossierReport["traffic"]) {
    const lat = latencyComparison(sim);
    const err = errorComparison(sim);
    const thr = throughputComparison(sim, traffic);

    const gap = 8;
    const tileW = (this.width - gap * 3) / 4;
    const padX = 8;
    const innerW = tileW - padX * 2;

    interface TileSpec {
      eyebrow: string;
      value: string;
      valueSize: number;
      valueLines?: string[];
      tone: ToneStyle;
      detail1: string;
      detail2: string;
    }

    const bnTone = sim.bottleneck
      ? sim.bottleneck.rho >= FAIL_THRESHOLD
        ? TONES.fail
        : sim.bottleneck.rho >= WARN_THRESHOLD
          ? TONES.warn
          : TONES.ok
      : TONES.idle;

    const bnName = sim.bottleneck ? this.safe(sim.bottleneck.label) : "None identified";
    const bnNameLines = wrap(bnName, innerW, 10, true, this.measure).slice(0, 2);
    if (wrap(bnName, innerW, 10, true, this.measure).length > 2) {
      bnNameLines[1] = shorten(bnNameLines[1], innerW, 10, true, this.measure);
    }

    const p95Tone = lat.meetsTarget === true ? TONES.ok : lat.meetsTarget === false ? TONES.fail : TONES.idle;
    const errTone = err.meetsBudget === true ? TONES.ok : err.meetsBudget === false ? TONES.fail : TONES.idle;

    const tiles: TileSpec[] = [
      {
        eyebrow: "p95 LATENCY",
        value: this.safe(lat.p95Text),
        valueSize: 12.5,
        tone: p95Tone,
        detail1: this.safe(`Target ${lat.targetText} (${lat.deltaText})`),
        detail2: this.safe(lat.ratioText ?? "Target ratio unavailable"),
      },
      {
        eyebrow: "ERROR RATE",
        value: this.safe(err.rateText),
        valueSize: 12.5,
        tone: errTone,
        detail1: this.safe(`Budget ${err.budgetText}`),
        detail2: this.safe(`Delta ${err.deltaText}`),
      },
      {
        eyebrow: "SERVED THROUGHPUT",
        value: this.safe(thr.servedText),
        valueSize: 12.5,
        tone: TONES.brand,
        detail1: this.safe(
          thr.servedShareText ? `Baseline ${thr.baselineText} (${thr.servedShareText})` : `Baseline ${thr.baselineText}`,
        ),
        detail2: this.safe(`Peak offered ${thr.peakText} (${thr.burstText})`),
      },
      {
        eyebrow: "PRIMARY BOTTLENECK",
        value: bnName,
        valueSize: 10,
        valueLines: bnNameLines,
        tone: bnTone,
        detail1: this.safe(
          sim.bottleneck
            ? `${sim.bottleneck.type} · ${formatPercent(sim.bottleneck.rho)}`
            : "No single component",
        ),
        detail2: this.safe(
          sim.bottleneck
            ? sim.bottleneck.rho >= FAIL_THRESHOLD
              ? "Over limit (>= 100%)"
              : sim.bottleneck.rho >= WARN_THRESHOLD
                ? "Near limit (75-100%)"
                : "Healthy (< 75%)"
            : "Below threshold or idle",
        ),
      },
    ];

    // Measure wrapped detail lines across all 4 tiles so every tile shares one clean height.
    const measured = tiles.map((t) => {
      const vLines = t.valueLines ?? [t.value];
      const d1 = wrap(t.detail1, innerW, 7.2, false, this.measure);
      const d2 = wrap(t.detail2, innerW, 7.2, true, this.measure);
      const contentH = 8 + 9 + 4 + vLines.length * (t.valueSize * 1.16) + 4 + (d1.length + d2.length) * 9.6 + 8;
      return { ...t, vLines, d1, d2, contentH };
    });

    const cardH = Math.max(74, ...measured.map((m) => m.contentH));
    this.ensure(cardH + 6);

    measured.forEach((tile, idx) => {
      const tx = MARGIN + idx * (tileW + gap);
      // Card background + border
      this.push({
        k: "rect",
        x: tx,
        y: this.y,
        w: tileW,
        h: cardH,
        width: 0.75,
        fillColor: PALETTE.white,
        color: PALETTE.border,
        radius: 5,
      });
      // Top semantic accent bar inside card
      this.push({
        k: "rect",
        x: tx,
        y: this.y,
        w: tileW,
        h: 3,
        width: 0,
        fillColor: tile.tone.fg,
        radius: 1.5,
      });
      // Eyebrow
      let cy = this.y + 15;
      this.push({ k: "text", x: tx + padX, y: cy, size: 6.8, bold: true, text: tile.eyebrow, color: PALETTE.secondary });
      cy += 4;
      // Primary value (fit font size slightly if an unusually huge number exceeds innerW)
      let vSize = tile.valueSize;
      if (tile.vLines.length === 1 && this.measure(tile.vLines[0], vSize, true) > innerW) {
        vSize = Math.max(9, vSize * (innerW / this.measure(tile.vLines[0], vSize, true)));
      }
      for (const vl of tile.vLines) {
        cy += vSize * 1.12;
        this.push({
          k: "text",
          x: tx + padX,
          y: cy,
          size: vSize,
          bold: true,
          text: vl,
          color: idx === 2 ? PALETTE.ink : tile.tone.fg,
        });
      }
      cy += 5;
      // Secondary detail lines
      for (const l of tile.d1) {
        cy += 9.5;
        this.push({ k: "text", x: tx + padX, y: cy, size: 7.2, text: l, color: PALETTE.secondary });
      }
      for (const l of tile.d2) {
        cy += 9.5;
        this.push({ k: "text", x: tx + padX, y: cy, size: 7.2, bold: true, text: l, color: tile.tone.fg });
      }
    });

    this.y += cardH + 8;
  }
}

export function buildDossier(report: DossierReport, options: DossierOptions, measure: Measure): Dossier {
  const L = new Layout(measure);
  const sim = usableSimulation(report);
  const runState = classifyRunState(report);
  const matched = matchComponentResults(report);
  const labelOf = new Map(report.graph.nodes.map((n) => [n.id, n.label]));
  const nodeOf = new Map(report.graph.nodes.map((n) => [n.id, n]));
  const effectiveTraffic = sim && report.run ? report.run.traffic : report.traffic;

  // =================================================================================================
  // PAGE 1 — EXECUTIVE HEADER, VERDICT, KPI SCORECARD, DIAGNOSIS & ARCHITECTURE TOPOLOGY
  // =================================================================================================
  L.newPage();

  // Subtle StressForge Blue brand accent bar right below the top-right pdfBrandOps band (y = 33)
  L.push({ k: "line", x1: MARGIN, y1: 33, x2: MARGIN + L.width, y2: 33, width: 1.5, color: PALETTE.brand });
  L.y = 40;

  // Title (full experiment name, wrapped cleanly; y - size >= 32 guaranteed by starting at y = 40)
  L.paragraph(report.name, { size: 17, bold: true, color: PALETTE.ink, after: 3 });

  // Metadata + provenance strip
  L.paragraph(
    `Revision ${report.revision}${report.isCurrentRevision ? " (current)" : " (an earlier revision)"} · Saved ${utcStamp(report.versionCreatedAt)} · Generated ${utcStamp(report.generatedAt)}`,
    { size: 8.5, color: PALETTE.secondary, after: 1.5 },
  );
  L.paragraph(SOURCE_LINE[report.source], { size: 8, color: PALETTE.subtle, after: report.description ? 3 : 5 });
  if (report.description) {
    L.paragraph(report.description, { size: 8.8, color: PALETTE.ink, after: 5 });
  }

  // Verdict or exact run-state banner (always includes the honesty statement)
  const runStatus = runStatementWith(report.run, report.revision, utcStamp);
  if (sim) {
    const verdictBadge = sim.verdict === "pass" ? "PASS" : sim.verdict === "strained" ? "STRAINED" : "FAIL";
    const tone = toneForVerdict(sim.verdict);
    L.callout(
      verdictSentence(sim.verdict),
      [
        `${runStatus.text} Model estimate, not a measurement of real infrastructure.`,
      ],
      tone,
      { badge: verdictBadge, bodySize: 8.2 },
    );

    // Four aligned KPI tiles
    L.kpiStrip(sim, effectiveTraffic);

    // Short evidence-grounded diagnosis
    const diagnosis = buildDiagnosisLines(report, sim, matched);
    L.callout("DIAGNOSIS & NEXT FOCUS", diagnosis, { fg: PALETTE.brand, bg: PALETTE.surface, border: PALETTE.border }, { bodySize: 8.3 });
  } else {
    const badgeMap: Record<typeof runState, { badge: string; title: string; tone: ToneStyle }> = {
      "no-run": { badge: "NO RUN", title: "No simulation recorded for this revision", tone: TONES.idle },
      pending: { badge: "PENDING", title: "Run still in progress", tone: TONES.warn },
      failed: { badge: "FAILED", title: "Recorded run failed", tone: TONES.fail },
      mismatched: { badge: "STALE RUN", title: "Recorded run belongs to a different revision", tone: TONES.warn },
      limits: { badge: "LIMITS ONLY", title: "Selected run is a Limits search", tone: TONES.brand },
      completed: { badge: "NO RESULT", title: "No simulation payload available", tone: TONES.idle },
    };
    const b = badgeMap[runState];
    const bannerLines =
      runState === "mismatched"
        ? [
            `This result was recorded for revision ${report.run?.designRevision}, not revision ${report.revision}. Stale simulation metrics from revision ${report.run?.designRevision} are withheld from the revision ${report.revision} scorecard, charts, diagram, and component table.`,
          ]
        : [runStatus.text];
    bannerLines.push("Model estimate, not a measurement of real infrastructure.");
    L.callout(b.title, bannerLines, b.tone, { badge: b.badge, bodySize: 8.4 });
  }

  // Helper to render Workload & Limits so non-sim wide reports can place them cleanly on Page 1 before a landscape diagram page.
  let workloadAndLimitsPlaced = false;
  const renderWorkloadAndLimits = () => {
    if (workloadAndLimitsPlaced) return;
    workloadAndLimitsPlaced = true;
    L.heading(
      "Workload configuration",
      sim ? "Recorded with matching run" : "Saved revision configuration",
      90,
    );
    if (sim && report.run && JSON.stringify(report.run.traffic) !== JSON.stringify(report.traffic)) {
      L.callout(
        "Saved traffic differs from recorded run",
        [
          "The traffic saved with this revision differs from the traffic the result was recorded at. Figures below show the traffic recorded with the run.",
        ],
        TONES.warn,
        { bodySize: 8 },
      );
    }

    const peakOffered = derivePeakOfferedRps(effectiveTraffic);
    const writeRatio = deriveWriteRatio(effectiveTraffic);
    const trafficGrid: Array<[string, string]> = [
      ["Baseline offered RPS", `${numberText(effectiveTraffic.rps, 0)} rps`],
      ["Burst multiplier", `${numberText(effectiveTraffic.burst, 2)}×`],
      ["Peak offered RPS", peakOffered !== null ? `${numberText(peakOffered, 0)} rps (rps × burst)` : "Unavailable"],
      [
        "Read / Write split",
        writeRatio !== null
          ? `${formatPercent(effectiveTraffic.readRatio)} read / ${formatPercent(writeRatio)} write`
          : `${formatPercent(effectiveTraffic.readRatio)} read`,
      ],
      ["p95 latency target", milliseconds(effectiveTraffic.sloP95)],
      ["Error budget", formatPercent(effectiveTraffic.errorBudget)],
      ["Duration", `${numberText(effectiveTraffic.durationMin, 0)} min`],
      ["Shape / Preset", `${effectiveTraffic.shape} · ${effectiveTraffic.preset}`],
    ];
    L.keyValueGrid(trafficGrid);

    L.heading("Limits search & capacity planning", report.limits ? `State: ${report.limits.state}` : "No Limits recorded", 72);
    if (report.limits) {
      const lim = report.limits;
      const causeText = lim.cause === "both" ? "latency and errors" : lim.cause ?? "not reported";
      if (lim.state === "found") {
        L.callout(
          "Breaking point found within tested range",
          [
            `The design passes at ${lim.passingRps !== null ? `${numberText(lim.passingRps, 0)} rps` : "unavailable"} and fails at ${lim.failingRps !== null ? `${numberText(lim.failingRps, 0)} rps` : "unavailable"}${lim.headroom !== null ? ` (${numberText(lim.headroom, 2)}× headroom)` : ""}.`,
            `${lim.firstComponent ? `First saturating component: ${lim.firstComponent}. ` : ""}Primary failure cause: ${causeText}.`,
            `Limits run ${lim.runId} · recorded ${utcStamp(lim.createdAt)}.`,
          ],
          TONES.brand,
          { badge: "FOUND", bodySize: 8.3 },
        );
      } else if (lim.state === "failsAtMinimumLoad") {
        L.callout(
          "Design fails at minimum tested load",
          [
            `The design already misses its targets at the lowest load tested, so no lower passing threshold is known.${lim.firstComponent ? ` First component flagged: ${lim.firstComponent}.` : ""} Failure cause: ${causeText}.`,
            `Limits run ${lim.runId} · recorded ${utcStamp(lim.createdAt)}.`,
          ],
          TONES.fail,
          { badge: "MIN LOAD FAIL", bodySize: 8.3 },
        );
      } else {
        L.callout(
          "Failure not reached within tested range",
          [
            `The design did not fail within the tested search range${lim.headroom !== null ? `; headroom is at least ${numberText(lim.headroom, 2)}× (a lower bound, not a proven breaking point)` : ""}.${lim.firstComponent ? ` Projected first component under unshed demand: ${lim.firstComponent}.` : ""}`,
            `Limits run ${lim.runId} · recorded ${utcStamp(lim.createdAt)}.`,
          ],
          TONES.ok,
          { badge: "LOWER BOUND", bodySize: 8.3 },
        );
      }
    } else {
      L.paragraph("No Limits search was recorded.", { size: 8.8, bold: true, color: PALETTE.secondary, after: 4 });
      const est = buildCapacityEstimate(report, matched);
      if (est) {
        const capLabel = `${numberText(est.perReplicaCapacity, 2)} rps/replica (${est.capacitySource === "configured" ? "configured" : "engine default"})`;
        const estLines: string[] = [
          `Target component: ${est.componentLabel} (${est.componentType}) · modeled peak arrivals ${numberText(est.peakRps, 1)} rps · current ${est.currentReplicas} replica${est.currentReplicas === 1 ? "" : "s"} at ${capLabel}.`,
        ];
        if (est.alreadyBelow70) {
          estLines.push(
            `At ${est.currentReplicas} replica${est.currentReplicas === 1 ? "" : "s"}, peak utilization is already strictly below the optional 70% planning target (modeled ${formatPercent(est.peakRps / (est.currentReplicas * est.perReplicaCapacity))}).`,
          );
        } else if (est.exceedsMaxReplicas) {
          estLines.push(
            `Keeping ${est.componentLabel} strictly below 70% utilization under fixed peak arrivals would require ${est.requiredReplicas} replicas, which exceeds the supported 200-replica bound. Increase per-replica capacity, add caching, or reduce demand and re-simulate.`,
          );
        } else {
          estLines.push(
            `For strict utilization below 70% under fixed peak arrivals: ${est.requiredReplicas} replica${est.requiredReplicas === 1 ? "" : "s"} (projected ${formatPercent(est.projectedUtilAtRequired)} on this component alone; optional planning target, engine warn is 75%).`,
          );
        }
        if (est.nextComponent) {
          estLines.push(
            `Possible next limiting component under fixed recorded arrivals: ${est.nextComponent.label} (${est.nextComponent.type}) at ${formatPercent(est.nextComponent.rho)} utilization.`,
          );
        }
        estLines.push(
          "Fixed-workload arithmetic only: scaling may reduce upstream shedding or alter routing splits, cache hits, retries, or downstream arrivals. Run a new simulation or Limits search to verify.",
        );
        L.callout("Theoretical capacity estimate — fixed workload assumptions", estLines, TONES.idle, { bodySize: 8.1 });
      }
    }
  };

  // ---- Architecture diagram: beneath summary on Page 1 when readable (scale >= 0.45);
  // otherwise on its own portrait or landscape page; if still < 0.30, explanatory note only ----
  const BELOW = 44; // legend + honest caption beneath diagram frame
  const FRAME_PAD = 10;
  const hereH = L.room - 28 - BELOW - FRAME_PAD * 2;
  const nodesDrawn = report.graph.nodes.length > 0;
  const hereScale =
    nodesDrawn && hereH >= 135 ? fitScale(report, { w: L.width - FRAME_PAD * 2, h: Math.min(hereH, 340) }).scale : 0;
  const portraitAvailH = A4.height - 52 - 56 - 28 - BELOW - FRAME_PAD * 2;
  const landscapeAvailH = A4.width - 52 - 56 - 28 - BELOW - FRAME_PAD * 2;
  const portraitScale = nodesDrawn ? fitScale(report, { w: A4.width - 2 * MARGIN - FRAME_PAD * 2, h: portraitAvailH }).scale : 0;
  const landscapeScale = nodesDrawn ? fitScale(report, { w: A4.height - 2 * MARGIN - FRAME_PAD * 2, h: landscapeAvailH }).scale : 0;

  const readableHere = hereScale >= READABLE_SCALE;
  const ownPage = !readableHere && Math.max(portraitScale, landscapeScale) >= ILLEGIBLE_SCALE;
  // Avoid a mostly empty Page 1 when a non-simulation report moves its wide diagram to Page 2.
  if (ownPage && !sim && L.room >= 240) {
    renderWorkloadAndLimits();
  }
  if (ownPage) L.newPage(portraitScale < READABLE_SCALE && landscapeScale > portraitScale);

  const countMeta = `${report.graph.nodes.length} component${report.graph.nodes.length === 1 ? "" : "s"} · ${report.graph.edges.length} connection${report.graph.edges.length === 1 ? "" : "s"}`;
  L.heading("Architecture", countMeta, 60);

  if (!nodesDrawn) {
    L.paragraph("The design has no components.", { color: PALETTE.secondary });
  } else if (!readableHere && !ownPage) {
    L.paragraph("Too many components to draw legibly on one page; see the component and connection tables that follow.", {
      color: PALETTE.secondary,
    });
  } else {
    const availH = readableHere ? Math.min(L.room - BELOW - FRAME_PAD * 2, 340) : L.room - BELOW - FRAME_PAD * 2;
    const innerBox = { x: MARGIN + FRAME_PAD, y: L.y + FRAME_PAD, w: L.width - FRAME_PAD * 2, h: Math.max(60, availH) };
    const drawn = drawDiagram(report, innerBox, measure);

    // Subtle crisp frame around the diagram
    const frameH = drawn.height + FRAME_PAD * 2;
    L.push({
      k: "rect",
      x: MARGIN,
      y: L.y,
      w: L.width,
      h: frameH,
      width: 0.65,
      fillColor: PALETTE.surface,
      color: PALETTE.border,
      radius: 5,
    });
    L.push(...drawn.ops);
    L.addReplaced(drawn.replaced);
    L.y += frameH + 7;

    const legend = drawLegend(MARGIN, L.y, measure, L.width);
    L.push(...legend.ops);
    L.gap(legend.height + 3);

    const caption =
      runState === "mismatched"
        ? `Results are not drawn: the recorded run is for revision ${report.run?.designRevision}, not revision ${report.revision}.`
        : sim
          ? drawn.settings
            ? `Each box shows the component's name, type, region, main settings (${SETTINGS_KEY}), and peak utilization. The Components table lists every setting in full.`
            : "Each box shows the component's name, type, region, and peak utilization. The Components table lists every setting in full."
          : "No matching completed simulation is recorded for this revision, so no utilization results are drawn.";
    L.paragraph(caption, { size: 7.8, color: PALETTE.secondary, after: 4 });
  }

  // =================================================================================================
  // PAGE 2 — NATIVE VECTOR CHARTS & ENGINEERING DETAIL (RESULTS, COMPONENTS, CONNECTIONS)
  // =================================================================================================
  // Start a clean page for charts/tables when the previous page was landscape or has limited remaining height.
  if (L.currentPage.width > L.currentPage.height || L.room < 220) {
    L.newPage(false);
  }

  if (sim) {
    const nonIdle = sortNonIdleComponents(sim.components);
    const utilH = utilizationChartHeight(nonIdle.length);
    const latH = latencyChartHeight();
    const sideBySide = nonIdle.length <= 8;

    L.heading("Performance charts", "Native vector figures from recorded simulation", Math.min(utilH, latH) + 12);

    if (sideBySide) {
      const chartH = Math.max(utilH, latH);
      L.ensure(chartH + 8);
      const gap = 13;
      const halfW = (L.width - gap) / 2;
      const leftChart = drawUtilizationChart(sim.components, { x: MARGIN, y: L.y, w: halfW, h: chartH }, measure);
      const rightChart = drawLatencyChart(sim, { x: MARGIN + halfW + gap, y: L.y, w: halfW, h: chartH }, measure);
      L.push(...leftChart.ops, ...rightChart.ops);
      L.addReplaced(leftChart.replaced + rightChart.replaced);
      L.y += Math.max(leftChart.height, rightChart.height) + 10;
    } else {
      // Stack vertically when there are many non-idle components so rows stay legible and never crowd.
      L.ensure(Math.min(utilH, L.bottom - 70));
      const topChart = drawUtilizationChart(sim.components, { x: MARGIN, y: L.y, w: L.width, h: utilH }, measure);
      L.push(...topChart.ops);
      L.addReplaced(topChart.replaced);
      L.y += topChart.height + 10;

      L.ensure(latH + 8);
      const botChart = drawLatencyChart(sim, { x: MARGIN, y: L.y, w: L.width, h: latH }, measure);
      L.push(...botChart.ops);
      L.addReplaced(botChart.replaced);
      L.y += botChart.height + 10;
    }

    // Concise Results Summary Table (keep all 5 rows together so a single row never orphans onto the next page)
    const lat = latencyComparison(sim);
    const err = errorComparison(sim);
    const thr = throughputComparison(sim, effectiveTraffic);

    L.heading("Recorded results summary", `Run ${report.run?.id.slice(0, 8) ?? "n/a"} · ${report.run?.engineVersion ?? "n/a"}`, 140);
    L.table(
      [
        { title: "Measure", w: 118 },
        { title: "Predicted", w: 112, align: "right" },
        { title: "Target", w: 96, align: "right" },
        { title: "Status / Variance", w: 189 },
      ],
      [
        ["p50 latency", milliseconds(sim.p50), "—", { text: "Median latency (informational)", color: PALETTE.secondary }],
        [
          { text: "p95 latency", bold: true },
          { text: lat.p95Text, bold: true, color: lat.meetsTarget === false ? PALETTE.failFg : lat.meetsTarget === true ? PALETTE.okFg : PALETTE.ink },
          lat.targetText,
          {
            text:
              lat.meetsTarget === true
                ? `Pass · ${lat.deltaText}${lat.ratioText ? ` (${lat.ratioText})` : ""}`
                : lat.meetsTarget === false
                  ? `Exceeds · ${lat.deltaText}${lat.ratioText ? ` (${lat.ratioText})` : ""}`
                  : "Target unavailable",
            bold: lat.meetsTarget === false,
            color: lat.meetsTarget === false ? PALETTE.failFg : lat.meetsTarget === true ? PALETTE.okFg : PALETTE.secondary,
          },
        ],
        ["p99 latency", milliseconds(sim.p99), "—", { text: "Tail latency (p95 target not applied)", color: PALETTE.secondary }],
        [
          { text: "Error rate", bold: true },
          { text: err.rateText, bold: true, color: err.meetsBudget === false ? PALETTE.failFg : err.meetsBudget === true ? PALETTE.okFg : PALETTE.ink },
          err.budgetText,
          {
            text:
              err.meetsBudget === true
                ? `Pass · ${err.deltaText}`
                : err.meetsBudget === false
                  ? `Exceeds · ${err.deltaText}`
                  : "Budget unavailable",
            bold: err.meetsBudget === false,
            color: err.meetsBudget === false ? PALETTE.failFg : err.meetsBudget === true ? PALETTE.okFg : PALETTE.secondary,
          },
        ],
        [
          "Served throughput",
          thr.servedText,
          thr.baselineText,
          {
            text: thr.servedShareText
              ? `${thr.servedShareText} of baseline offered (peak offered ${thr.peakText})`
              : `Peak offered ${thr.peakText}`,
            color: PALETTE.secondary,
          },
        ],
      ],
      8.2,
    );
  }

  // ---- Components table (full names, applicable config only, right-aligned numbers, repeated header across pages) ----
  L.heading("Components", countMeta);
  if (!report.graph.nodes.length) {
    L.paragraph("No components are defined in this revision.", { color: PALETTE.secondary });
  } else {
    L.table(
      [
        { title: "Component", w: 102 },
        { title: "Type", w: 43 },
        { title: "Region", w: 48 },
        { title: "Configuration", w: 122 },
        { title: "Peak RPS", w: 54, align: "right" },
        { title: "Util.", w: 48, align: "right" },
        { title: "Status", w: 52 },
        { title: "Errors", w: 46, align: "right" },
      ],
      report.graph.nodes.map((n) => {
        const r: SimComponent | undefined = sim ? matched.get(n.id) : undefined;
        const region = resolveNodeRegion(n, matched) ?? "Unknown";
        const tone = toneForComponentStatus(r?.status ?? null);
        return [
          { text: n.label, bold: r?.status === "fail" },
          { text: n.type, color: PALETTE.secondary },
          { text: region, color: region === "Unknown" ? PALETTE.subtle : PALETTE.secondary },
          { text: propertyText(n.props as Record<string, unknown>), color: PALETTE.secondary },
          { text: r ? numberText(r.peak, 1) : "—", color: r ? PALETTE.ink : PALETTE.subtle },
          { text: r ? formatPercent(r.rho) : "—", bold: r?.status === "fail" || r?.status === "warn", color: r ? tone.fg : PALETTE.subtle },
          { text: r ? STATUS_LABEL[r.status] : "No result", bold: r?.status === "fail", color: r ? tone.fg : PALETTE.subtle },
          { text: r ? formatPercent(r.errors) : "—", color: r && r.errors > 0 ? PALETTE.failFg : PALETTE.secondary },
        ];
      }),
      7.8,
    );
  }

  // ---- Connections table (From, To, Region Hop, Flow / Routing — zero invented edge RPS) ----
  if (report.graph.edges.length > 0) {
    L.heading("Connections", `${report.graph.edges.length} directed link${report.graph.edges.length === 1 ? "" : "s"}`);
    L.table(
      [
        { title: "From", w: 155 },
        { title: "To", w: 155 },
        { title: "Region Hop", w: 115 },
        { title: "Recorded Flow", w: 90 },
      ],
      report.graph.edges.map((e) => {
        const fromNode = nodeOf.get(e.from);
        const toNode = nodeOf.get(e.to);
        const hop = describeRegionHop(fromNode, toNode, matched);
        const isCross = hop.includes("->") && !hop.startsWith("Same") && !hop.includes("Unknown") && !hop.includes("edge");
        return [
          labelOf.get(e.from) ?? e.from,
          labelOf.get(e.to) ?? e.to,
          { text: hop, bold: isCross, color: hop.includes("Unknown") ? PALETTE.subtle : isCross ? PALETTE.warnFg : PALETTE.secondary },
          { text: "Not recorded", color: PALETTE.subtle },
        ];
      }),
      8,
    );
  }

  // =================================================================================================
  // PAGE 3 (OR NEXT AVAILABLE SPACE) — WORKLOAD, LIMITS & PLANNING, NOTES, METHODOLOGY
  // =================================================================================================
  renderWorkloadAndLimits();

  // ---- Decisions & Assumptions (only when includeNotes === true) ----
  if (options.includeNotes) {
    L.heading("Decisions and assumptions", noteScopeText(report.noteScope), 36);
    if (!report.notes.length) {
      L.paragraph(
        report.noteScope === "none" ? "The owner did not include notes." : "No notes were written for this design.",
        { size: 8.5, color: PALETTE.secondary },
      );
    } else {
      L.bullets(
        report.notes.map(
          (n) =>
            `${n.kind === "decision" ? "Decision" : "Assumption"} (revision ${n.revision}${n.component ? `, on ${n.component}` : ""}): ${n.text}`,
        ),
        8.5,
      );
    }
  }

  // ---- Methodology & Limitations (keep concise section together so a single bullet never orphans onto a blank final page) ----
  const keptLimitations = filteredLimitations(report.limitations);
  const methIntro = `Model estimate, not a measurement of real infrastructure. Revision ${report.revision} (${report.isCurrentRevision ? "current" : "earlier revision"}); ${report.run ? `run ${report.run.id}` : "no recorded run"}; engine ${report.run?.engineVersion ?? "n/a"}.`;
  const estMethLines =
    wrap(encodable(methIntro).text, L.width, 8.3, false, measure).length +
    keptLimitations.reduce((sum, item) => sum + wrap(encodable(item).text, L.width - 14, 8.3, false, measure).length, 0);
  const estMethH = estMethLines * (8.3 * LINE) + keptLimitations.length * 2 + 10;
  L.heading("Methodology & limitations", `Engine ${report.run?.engineVersion ?? "n/a"} · Rev ${report.revision}`, Math.min(estMethH, 160));
  L.paragraph(methIntro, { size: 8.3, color: PALETTE.secondary, after: 3 });
  if (keptLimitations.length) {
    L.bullets(keptLimitations, 8.3, PALETTE.secondary);
  }

  // =================================================================================================
  // RUNNING HEADER (PAGES 2..N) & PROVENANCE FOOTER (ALL PAGES)
  // Harmonizes with pdfBrandOps (logo top-right y = 12..30, credit bottom-left y = height - 14).
  // Every non-brand text op strictly satisfies op.y - op.size >= 32.
  // =================================================================================================
  const total = L.pages.length;
  L.pages.forEach((page, i) => {
    if (i > 0) {
      const headerLabel = shorten(
        L.safeText(`${report.name} · Revision ${report.revision}`, page),
        page.width - 2 * MARGIN,
        8,
        false,
        measure,
      );
      page.ops.push({ k: "text", x: MARGIN, y: 41, size: 8, text: headerLabel, color: PALETTE.secondary });
      page.ops.push({ k: "line", x1: MARGIN, y1: 46, x2: page.width - MARGIN, y2: 46, width: 0.45, color: PALETTE.border });
    }

    const runId = report.run ? report.run.id : "no run recorded";
    const rightText = `Page ${i + 1} of ${total}`;
    const rightW = measure(rightText, 7, true);
    const maxLeftW = page.width - 2 * MARGIN - rightW - 14;
    const rawLeft = `Design ${report.designId} · revision ${report.revision} · run ${runId} · engine ${report.run?.engineVersion ?? "n/a"} · StressForge`;
    const leftText = shorten(L.safeText(rawLeft, page), maxLeftW, 6.5, false, measure);

    const footerRuleY = page.height - 44;
    const footerTextY = page.height - 34;
    page.ops.push({ k: "line", x1: MARGIN, y1: footerRuleY, x2: page.width - MARGIN, y2: footerRuleY, width: 0.45, color: PALETTE.border });
    page.ops.push({ k: "text", x: MARGIN, y: footerTextY, size: 6.5, text: leftText, color: PALETTE.secondary });
    page.ops.push({ k: "text", x: page.width - MARGIN - rightW, y: footerTextY, size: 7, bold: true, text: rightText, color: PALETTE.secondary });

    if (page.replaced > 0) {
      page.ops.push({
        k: "text",
        x: MARGIN,
        y: page.height - 24,
        size: 6.5,
        bold: true,
        text: "Some characters could not be shown on this page.",
        color: PALETTE.warnFg,
      });
    }
  });

  return {
    title: `${report.name} - revision ${report.revision} report`,
    fileName: dossierFileName(report.name, report.revision),
    pages: L.pages,
    replaced: L.replaced,
  };
}
