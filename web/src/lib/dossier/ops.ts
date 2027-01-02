import type { components } from "@/lib/api/phase3-schema";

/** The report document the PDF is made from: the server's own, with nothing added. */
export type DossierReport = components["schemas"]["DesignReport"];

/** Normalized RGB color triple with components in [0, 1]. */
export type RgbColor = readonly [number, number, number];

/**
 * The PDF as a list of drawing operations per page, with the origin at the top left and y growing downwards. The layout code builds
 * this and knows nothing about the PDF library; `render.ts` turns it into bytes. That keeps the layout testable in plain Node.
 *
 * All color/radius extensions are optional so legacy grayscale and numeric-fill callers (such as Admin snapshot and pdfBrandOps)
 * remain fully compatible.
 */
export type Op =
  | { k: "text"; x: number; y: number; size: number; text: string; bold?: boolean; gray?: number; color?: RgbColor }
  | { k: "line"; x1: number; y1: number; x2: number; y2: number; width: number; dash?: [number, number]; gray?: number; color?: RgbColor }
  | {
      k: "rect";
      x: number;
      y: number;
      w: number;
      h: number;
      width: number;
      dash?: [number, number];
      fill?: number;
      fillColor?: RgbColor;
      gray?: number;
      color?: RgbColor;
      radius?: number;
    };

export interface Page {
  width: number;
  height: number;
  ops: Op[];
  /** Characters on this page that the font cannot draw and that were replaced with "?". */
  replaced: number;
}

export interface Dossier {
  title: string;
  fileName: string;
  pages: Page[];
  /** Total characters replaced across the document for font encoding safety. */
  replaced: number;
}

export const A4 = { width: 595, height: 842 } as const;
export const MARGIN = 40;
