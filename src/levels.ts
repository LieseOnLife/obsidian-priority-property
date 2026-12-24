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

/** Why the level at `index` can't be saved as part of `levels`, or null. Labels are compared exactly, like `matchPriority` does. */
export function levelProblem(levels: readonly PriorityLevel[], index: number): string | null {
  const level = levels[index];
  if (!level) return "There is no such level.";
  if (level.label.trim() === "") return "Enter a label.";
  if (levels.some((other, i) => i !== index && other.label === level.label)) return "Another level already has this label.";
  if (!HEX_COLOR.test(level.color)) return "Pick a color.";
  return null;
}

/** The first reason `levels` can't be saved, or null if the list is valid. */
export function validateLevels(levels: readonly PriorityLevel[]): string | null {
  if (levels.length === 0) return "Keep at least one level.";
  for (let index = 0; index < levels.length; index++) {
    const problem = levelProblem(levels, index);
    if (problem !== null) return problem;
  }
  return null;
}

/** A copy of `levels` with the level at `from` moved to `to`; an unchanged copy if either is out of range. */
export function moveLevel(levels: readonly PriorityLevel[], from: number, to: number): PriorityLevel[] {
  const moved = [...levels];
  if (!(from in moved) || !(to in moved)) return moved;
  moved.splice(to, 0, ...moved.splice(from, 1));
  return moved;
}

/** A level to append to `levels`: "New level", or "New level 2" and up if taken, in the last level's color. */
export function newLevel(levels: readonly PriorityLevel[]): PriorityLevel {
  const taken = new Set(levels.map((level) => level.label));
  let label = "New level";
  for (let n = 2; taken.has(label); n++) label = `New level ${n}`;
  return { label, color: levels.at(-1)?.color ?? "#f8bbd0" };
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

/** Caps how many list nodes and characters an unknown value expands to, since YAML aliases can nest a list exponentially. */
const DESCRIBE_MAX_NODES = 200;
const DESCRIBE_MAX_CHARS = 200;

/** Flattens lists into ", "-joined text. Only a list inside itself shows as "…" (aliases can repeat a list without a cycle). */
export function describeRaw(raw: unknown): string {
  const leaves: string[] = [];
  const path = new Set<unknown[]>();
  let nodes = 0;
  let chars = 0;
  // Returns false once a cap is hit, which stops the whole walk.
  const walk = (value: unknown): boolean => {
    if (++nodes > DESCRIBE_MAX_NODES || chars > DESCRIBE_MAX_CHARS) return false;
    if (!Array.isArray(value)) {
      const text = describeScalar(value);
      leaves.push(text);
      chars += text.length + 2;
      return true;
    }
    if (path.has(value)) {
      leaves.push("…");
      return true;
    }
    path.add(value);
    const complete = value.every(walk);
    path.delete(value);
    return complete;
  };
  const complete = walk(raw);
  const text = leaves.join(", ");
  if (complete && text.length <= DESCRIBE_MAX_CHARS) return text;
  // Drop half an emoji left at the cut.
  return `${text.slice(0, DESCRIBE_MAX_CHARS - 1).replace(/[\uD800-\uDBFF]$/, "")}…`;
}

function describeScalar(raw: unknown): string {
  if (typeof raw === "string") return raw;
  try {
    return JSON.stringify(raw) ?? String(raw);
  } catch {
    try {
      return String(raw);
    } catch {
      return "(unreadable value)";
    }
  }
}
