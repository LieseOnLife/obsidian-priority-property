import { describe, expect, it, vi } from "vitest";
import type { App } from "obsidian";
import { DEFAULT_LEVELS } from "../src/levels";
import { applyMigration, defaultChoice, planMigration, type MigrationPlan } from "../src/migrate";

// The npm package holds only types; the plan and its writes need none of these at runtime.
vi.mock("obsidian", () => ({ ButtonComponent: class {}, Menu: class {}, Modal: class {}, Notice: class {}, Setting: class {} }));

const [top, highest] = DEFAULT_LEVELS as [(typeof DEFAULT_LEVELS)[0], (typeof DEFAULT_LEVELS)[0]];
const legacy = [
  { path: "a.md", key: "priority", value: true },
  { path: "b.md", key: "priority", value: false },
  { path: "c.md", key: "Priority", value: true },
];

describe("defaultChoice", () => {
  it("maps true to the second level and removes false", () => {
    expect(defaultChoice(DEFAULT_LEVELS)).toEqual({ true: "1 - Highest", false: null });
  });

  it("falls back to the only level", () => {
    expect(defaultChoice([top])).toEqual({ true: "0 - top", false: null });
  });
});

describe("planMigration", () => {
  it("maps true and false to their own choice and keeps the key's spelling", () => {
    expect(planMigration(legacy, { true: "1 - Highest", false: "0 - top" }, DEFAULT_LEVELS)).toEqual([
      { path: "a.md", key: "priority", from: true, to: highest },
      { path: "b.md", key: "priority", from: false, to: top },
      { path: "c.md", key: "Priority", from: true, to: highest },
    ]);
  });

  it.each([...DEFAULT_LEVELS.map((level) => [level.label, level] as const), [null, null] as const])(
    "changes false to %s",
    (label, to) => {
      expect(planMigration(legacy, { true: null, false: label }, DEFAULT_LEVELS)).toEqual([
        { path: "a.md", key: "priority", from: true, to: null },
        { path: "b.md", key: "priority", from: false, to },
        { path: "c.md", key: "Priority", from: true, to: null },
      ]);
    },
  );

  it.each([["2 - High"], ["true"], ["false"], [1], [0], [null], [undefined], [""], [[true]], [[]]])("leaves %j alone", (value) => {
    expect(planMigration([{ path: "a.md", key: "priority", value }], defaultChoice(DEFAULT_LEVELS), DEFAULT_LEVELS)).toEqual([]);
  });

  it("is empty without entries", () => {
    expect(planMigration([], defaultChoice(DEFAULT_LEVELS), DEFAULT_LEVELS)).toEqual([]);
  });

  it("refuses a label that isn't a level", () => {
    expect(() => planMigration(legacy, { true: "Gone", false: null }, DEFAULT_LEVELS)).toThrow("Gone");
  });
});

describe("applyMigration", () => {
  it("skips a changed value, reports a failure and still runs the rest", async () => {
    const notes: Record<string, Record<string, unknown>> = {
      "changed.md": { priority: "2 - High" },
      "broken.md": { priority: true },
      "a.md": { priority: true, status: "open" },
      "b.md": { priority: false, status: "open" },
    };
    const written: string[] = [];
    const app = {
      vault: { getFileByPath: (path: string) => (path in notes ? { path } : null) },
      fileManager: {
        // Like Obsidian: writes unless the callback throws.
        processFrontMatter: async ({ path }: { path: string }, fn: (frontmatter: unknown) => void) => {
          if (path === "broken.md") throw new Error("bad YAML");
          await Promise.resolve();
          fn(notes[path]);
          written.push(path);
        },
      },
    } as unknown as App;
    const plan: MigrationPlan = ["changed.md", "broken.md", "deleted.md", "a.md", "b.md"].map((path) => ({
      path,
      key: "priority",
      from: path !== "b.md",
      to: path === "b.md" ? null : highest,
    }));

    expect(await applyMigration(app, plan)).toEqual({
      changed: ["a.md", "b.md"],
      skipped: ["changed.md"],
      failed: [
        { path: "broken.md", reason: "Error: bad YAML" },
        { path: "deleted.md", reason: "The note no longer exists." },
      ],
    });
    expect(written).toEqual(["a.md", "b.md"]);
    expect(notes["a.md"]).toEqual({ priority: "1 - Highest", status: "open" });
    expect(notes["b.md"]).toEqual({ status: "open" });
  });
});
