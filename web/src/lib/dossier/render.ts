import { pdfBrandOps } from "@/lib/pdf-brand";
import {
  PDFDocument,
  StandardFonts,
  appendBezierCurve,
  closePath,
  fill,
  fillAndStroke,
  grayscale,
  lineTo,
  moveTo,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  setDashPattern,
  setFillingColor,
  setLineWidth,
  setStrokingColor,
  stroke,
  type Color,
  type PDFFont,
  type PDFPage,
} from "pdf-lib";
import { buildDossier, type DossierOptions } from "@/lib/dossier/model";
import type { Dossier, DossierReport, Op, RgbColor } from "@/lib/dossier/ops";
import type { Measure } from "@/lib/dossier/text";

const clamp01 = (v: number) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0);

function strokeColorOf(color?: RgbColor, gray?: number): Color {
  if (color) return rgb(clamp01(color[0]), clamp01(color[1]), clamp01(color[2]));
  return grayscale(clamp01(gray ?? 0));
}

function fillColorOf(fillColor?: RgbColor, fillGray?: number): Color | undefined {
  if (fillColor) return rgb(clamp01(fillColor[0]), clamp01(fillColor[1]), clamp01(fillColor[2]));
  if (fillGray !== undefined) return grayscale(clamp01(fillGray));
  return undefined;
}

/**
 * Draws a rounded rectangle using native cubic Bezier corners inside an isolated PDF graphics state
 * (`q ... Q`) so fill, stroke, line width, and dash settings never leak to subsequent operations.
 */
function drawRoundedRect(
  page: PDFPage,
  specHeight: number,
  op: Extract<Op, { k: "rect" }>,
  fillCol: Color | undefined,
  strokeCol: Color,
) {
  if (!(op.w > 0) || !(op.h > 0)) return;
  const r = Math.max(0, Math.min(op.radius ?? 0, op.w / 2, op.h / 2));
  const x = op.x;
  const y = specHeight - op.y - op.h;
  const w = op.w;
  const h = op.h;
  const k = 0.5522847498 * r;
  const hasStroke = op.width > 0;
  const hasFill = fillCol !== undefined;
  if (!hasFill && !hasStroke) return;

  const ops = [pushGraphicsState()];
  if (hasFill) ops.push(setFillingColor(fillCol));
  if (hasStroke) {
    ops.push(setStrokingColor(strokeCol), setLineWidth(op.width));
    ops.push(setDashPattern(op.dash ? [op.dash[0], op.dash[1]] : [], 0));
  }
  ops.push(
    moveTo(x + r, y),
    lineTo(x + w - r, y),
    appendBezierCurve(x + w - r + k, y, x + w, y + r - k, x + w, y + r),
    lineTo(x + w, y + h - r),
    appendBezierCurve(x + w, y + h - r + k, x + w - r + k, y + h, x + w - r, y + h),
    lineTo(x + r, y + h),
    appendBezierCurve(x + r - k, y + h, x, y + h - r + k, x, y + h - r),
    lineTo(x, y + r),
    appendBezierCurve(x, y + r - k, x + r - k, y, x + r, y),
    closePath(),
  );
  if (hasFill && hasStroke) ops.push(fillAndStroke());
  else if (hasFill) ops.push(fill());
  else ops.push(stroke());
  ops.push(popGraphicsState());
  page.pushOperators(...ops);
}

/**
 * The only file that imports the PDF library. The layout is made first (model.ts, with the real font's measure), then each
 * drawing operation is turned into PDF drawing calls. Standard fonts only: Latin text (docs/PDF-DOSSIER-SCOPE.md, rule R3).
 */
export async function renderDossier(report: DossierReport, options: DossierOptions): Promise<{ bytes: Uint8Array; dossier: Dossier }> {
  return renderPdfDocument(
    (measure) => buildDossier(report, options, measure),
    report.generatedAt,
    "Design report: a model estimate, not a measurement of real infrastructure",
  );
}

/** Shared drawing pipeline; each caller supplies its own aggregate layout and fixed snapshot metadata. */
export async function renderPdfDocument(
  build: (measure: Measure) => Dossier,
  generatedAt: string,
  subject: string,
): Promise<{ bytes: Uint8Array; dossier: Dossier }> {
  const doc = await PDFDocument.create();
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const measure: Measure = (text, size, isBold) => (isBold ? bold : regular).widthOfTextAtSize(text, size);
  const source = build(measure);
  const dossier: Dossier = {
    ...source,
    pages: source.pages.map((page) => ({
      ...page,
      ops: [...page.ops, ...pdfBrandOps(page, measure, generatedAt)],
    })),
  };

  // Fixed metadata, so the same report gives the same file.
  const made = new Date(generatedAt);
  doc.setTitle(dossier.title);
  doc.setAuthor("StressForge");
  doc.setSubject(subject);
  doc.setCreator("StressForge");
  doc.setProducer("StressForge (pdf-lib)");
  if (!Number.isNaN(made.getTime())) {
    doc.setCreationDate(made);
    doc.setModificationDate(made);
  }

  for (const spec of dossier.pages) {
    const page = doc.addPage([spec.width, spec.height]);
    const fontFor = (op: Extract<Op, { k: "text" }>): PDFFont => (op.bold ? bold : regular);
    for (const op of spec.ops) {
      if (op.k === "text") {
        page.drawText(op.text, {
          x: op.x,
          y: spec.height - op.y,
          size: op.size,
          font: fontFor(op),
          color: strokeColorOf(op.color, op.gray),
        });
      } else if (op.k === "line") {
        page.drawLine({
          start: { x: op.x1, y: spec.height - op.y1 },
          end: { x: op.x2, y: spec.height - op.y2 },
          thickness: op.width,
          color: strokeColorOf(op.color, op.gray),
          ...(op.dash ? { dashArray: op.dash } : {}),
        });
      } else {
        const fillCol = fillColorOf(op.fillColor, op.fill);
        const strokeCol = strokeColorOf(op.color, op.gray);
        if (op.radius && op.radius > 0) {
          drawRoundedRect(page, spec.height, op, fillCol, strokeCol);
        } else {
          page.drawRectangle({
            x: op.x,
            y: spec.height - op.y - op.h,
            width: op.w,
            height: op.h,
            ...(fillCol !== undefined ? { color: fillCol } : {}),
            ...(op.width > 0 ? { borderWidth: op.width, borderColor: strokeCol, ...(op.dash ? { borderDashArray: op.dash } : {}) } : {}),
          });
        }
      }
    }
  }
  return { bytes: await doc.save(), dossier };
}

/** Hands the bytes to the browser as a file download. Browser only. */
export function downloadPdf(bytes: Uint8Array, fileName: string) {
  const blob = new Blob([bytes as BlobPart], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
