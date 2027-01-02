import type { RgbColor } from "@/lib/dossier/ops";

const hex = (r: number, g: number, b: number): RgbColor => [r / 255, g / 255, b / 255];

/** Restrained StressForge engineering publication palette (RGB normalized 0..1). */
export const PALETTE = {
  ink: hex(17, 24, 39), // #111827
  secondary: hex(75, 85, 99), // #4B5563
  subtle: hex(107, 114, 128), // #6B7280
  border: hex(209, 213, 219), // #D1D5DB
  borderSoft: hex(229, 231, 235), // #E5E7EB
  surface: hex(248, 250, 252), // #F8FAFC
  surfaceAlt: hex(241, 245, 249), // #F1F5F9
  white: hex(255, 255, 255), // #FFFFFF
  brand: hex(37, 99, 235), // #2563EB
  brandSoft: hex(239, 246, 255), // #EFF6FF
  brandBorder: hex(191, 219, 254), // #BFDBFE

  okFg: hex(4, 120, 87), // #047857
  okBg: hex(236, 253, 245), // #ECFDF5
  okBorder: hex(167, 243, 208), // #A7F3D0

  warnFg: hex(146, 64, 14), // #92400E
  warnBg: hex(255, 251, 235), // #FFFBEB
  warnBorder: hex(253, 230, 138), // #FDE68A

  failFg: hex(185, 28, 28), // #B91C1C
  failBg: hex(254, 242, 242), // #FEF2F2
  failBorder: hex(254, 202, 202), // #FECACA

  idleFg: hex(71, 85, 105), // #475569
  idleBg: hex(241, 245, 249), // #F1F5F9
  idleBorder: hex(203, 213, 225), // #CBD5E1
} as const;

export type ToneKey = "ok" | "warn" | "fail" | "idle" | "brand";

export interface ToneStyle {
  fg: RgbColor;
  bg: RgbColor;
  border: RgbColor;
}

export const TONES: Record<ToneKey, ToneStyle> = {
  ok: { fg: PALETTE.okFg, bg: PALETTE.okBg, border: PALETTE.okBorder },
  warn: { fg: PALETTE.warnFg, bg: PALETTE.warnBg, border: PALETTE.warnBorder },
  fail: { fg: PALETTE.failFg, bg: PALETTE.failBg, border: PALETTE.failBorder },
  idle: { fg: PALETTE.idleFg, bg: PALETTE.idleBg, border: PALETTE.idleBorder },
  brand: { fg: PALETTE.brand, bg: PALETTE.brandSoft, border: PALETTE.brandBorder },
};

export function toneForComponentStatus(status: "idle" | "ok" | "warn" | "fail" | null): ToneStyle {
  if (status === "ok") return TONES.ok;
  if (status === "warn") return TONES.warn;
  if (status === "fail") return TONES.fail;
  if (status === "idle") return TONES.idle;
  return { fg: PALETTE.secondary, bg: PALETTE.white, border: PALETTE.border };
}

export function toneForVerdict(verdict: "pass" | "strained" | "fail"): ToneStyle {
  if (verdict === "pass") return TONES.ok;
  if (verdict === "strained") return TONES.warn;
  return TONES.fail;
}
