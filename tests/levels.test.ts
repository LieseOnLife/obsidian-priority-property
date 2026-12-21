import { describe, expect, it } from "vitest";
import {
  DARK_TEXT,
  DEFAULT_LEVELS,
  LIGHT_TEXT,
  contrastRatio,
  matchPriority,
  textColorFor,
} from "../src/levels";

describe("matchPriority", () => {
  it.each(DEFAULT_LEVELS.map((level, index) => [level.label, index] as const))(
    "matches %j as level %i",
    (label, index) => {
      expect(matchPriority(label, DEFAULT_LEVELS)).toEqual({
        kind: "level",
        index,
        level: DEFAULT_LEVELS[index],
      });
    },
  );

  it.each([true, false])("treats boolean %s as legacy", (value) => {
    expect(matchPriority(value, DEFAULT_LEVELS)).toEqual({ kind: "legacy", value });
  });

  it.each([undefined, null, ""])("treats %j as empty", (value) => {
    expect(matchPriority(value, DEFAULT_LEVELS)).toEqual({ kind: "empty" });
  });

  it.each([
    ["the number 2", 2],
    ["the bare string \"2\"", "2"],
    ["a case mismatch", "2 - high"],
    ["a leading space", " 2 - High"],
    ["a trailing space", "2 - High "],
    ["a list", ["2 - High"]],
    ["the string \"true\"", "true"],
  ])("treats %s as unknown and keeps the raw value", (_name, raw) => {
    expect(matchPriority(raw, DEFAULT_LEVELS)).toEqual({ kind: "unknown", raw });
  });

  it("matches against the levels it's given, not the defaults", () => {
    const levels = [{ label: "urgent", color: "#000000" }];
    expect(matchPriority("urgent", levels)).toMatchObject({ kind: "level", index: 0 });
    expect(matchPriority("0 - top", levels)).toEqual({ kind: "unknown", raw: "0 - top" });
  });
});

describe("textColorFor", () => {
  it.each(DEFAULT_LEVELS.map((level) => [level.label, level.color] as const))(
    "gives AA-readable text on %s (%s)",
    (_label, color) => {
      expect(contrastRatio(color, textColorFor(color))).toBeGreaterThanOrEqual(4.5);
    },
  );

  it("uses white on the two darkest defaults and dark text on the rest", () => {
    expect(DEFAULT_LEVELS.map((level) => textColorFor(level.color))).toEqual([
      LIGHT_TEXT,
      LIGHT_TEXT,
      DARK_TEXT,
      DARK_TEXT,
      DARK_TEXT,
      DARK_TEXT,
    ]);
  });

  it("handles the extremes", () => {
    expect(textColorFor("#000000")).toBe(LIGHT_TEXT);
    expect(textColorFor("#ffffff")).toBe(DARK_TEXT);
  });
});
