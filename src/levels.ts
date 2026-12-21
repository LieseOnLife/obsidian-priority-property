/** One selectable priority. `label` is stored verbatim in frontmatter; `color` is `#rrggbb`. */
export interface PriorityLevel {
  label: string;
  color: string;
}

export const DEFAULT_LEVELS: readonly PriorityLevel[] = [
  { label: "0 - top", color: "#ad1457" },
  { label: "1 - Highest", color: "#d81b60" },
  { label: "2 - High", color: "#ec407a" },
  { label: "3 - Medium", color: "#f06292" },
  { label: "4 - Low", color: "#f48fb1" },
  { label: "5 - Lowest", color: "#f8bbd0" },
];

export type PriorityMatch =
  | { kind: "level"; index: number; level: PriorityLevel }
  | { kind: "legacy"; value: boolean }
  | { kind: "empty" }
  | { kind: "unknown"; raw: unknown };

/**
 * Classifies a raw frontmatter value. Labels match exactly (no trimming or case folding),
 * so `2 - high` is unknown rather than coerced to `2 - High`.
 */
export function matchPriority(value: unknown, levels: readonly PriorityLevel[]): PriorityMatch {
  if (value === undefined || value === null || value === "") return { kind: "empty" };
  if (typeof value === "boolean") return { kind: "legacy", value };
  if (typeof value === "string") {
    const index = levels.findIndex((level) => level.label === value);
    const level = levels[index];
    if (level) return { kind: "level", index, level };
  }
  return { kind: "unknown", raw: value };
}

export const LIGHT_TEXT = "#ffffff";
export const DARK_TEXT = "#000000";

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

/** True for a `{ label, color }` entry with a non-empty label and a `#rrggbb` color. */
export function isPriorityLevel(value: unknown): value is PriorityLevel {
  if (typeof value !== "object" || value === null) return false;
  const { label, color } = value as Partial<Record<keyof PriorityLevel, unknown>>;
  return typeof label === "string" && label !== "" && typeof color === "string" && HEX_COLOR.test(color);
}

/** WCAG 2 relative luminance of a `#rrggbb` color. */
export function luminance(hex: string): number {
  const channel = (offset: number): number => {
    const c = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** Whichever of white or black text has the higher contrast on `bg`. */
export function textColorFor(bg: string): string {
  return contrastRatio(bg, LIGHT_TEXT) >= contrastRatio(bg, DARK_TEXT) ? LIGHT_TEXT : DARK_TEXT;
}
