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
  /** An app holding `notes` that, like Obsidian, writes a note unless the callback throws. */
  const fakeApp = (notes: Record<string, Record<string, unknown>>, onWrite?: () => void): App =>
    ({
      vault: { getFileByPath: (path: string) => (path in notes ? { path } : null) },
      fileManager: {
        processFrontMatter: async ({ path }: { path: string }, fn: (frontmatter: unknown) => void) => {
          if (path === "broken.md") throw new Error("bad YAML");
          await Promise.resolve();
          const draft = { ...notes[path] };
          fn(draft);
          notes[path] = draft;
          onWrite?.();
        },
      },
    }) as unknown as App;
  const change = (path: string, from = true, key = "priority"): MigrationPlan[number] => ({ path, key, from, to: from ? highest : null });

  it("skips changed values, reports failures and still runs the rest", async () => {
    const notes: Record<string, Record<string, unknown>> = {
      "label.md": { priority: "2 - High" },
      "flipped.md": { priority: false },
      "broken.md": { priority: true },
      "a.md": { Priority: true, status: "open" },
      "b.md": { priority: false, status: "open" },
    };
    const plan = [change("label.md"), change("flipped.md"), change("broken.md"), change("deleted.md"), change("a.md", true, "Priority"), change("b.md", false)];

    expect(await applyMigration(fakeApp(notes), plan)).toEqual({
      changed: ["a.md", "b.md"],
      skipped: ["label.md", "flipped.md"],
      failed: [
        { path: "broken.md", reason: "Error: bad YAML" },
        { path: "deleted.md", reason: "The note no longer exists." },
      ],
    });
    expect(notes).toEqual({
      "label.md": { priority: "2 - High" },
      "flipped.md": { priority: false },
      "broken.md": { priority: true },
      "a.md": { Priority: "1 - Highest", status: "open" },
      "b.md": { status: "open" },
    });
  });

  it("changes both spellings in one note, or neither when one of them changed", async () => {
    const notes = { "a.md": { priority: true, Priority: false }, "b.md": { priority: true, Priority: "4 - Low" } };
    const plan = ["a.md", "b.md"].flatMap((path) => [change(path), change(path, false, "Priority")]);

    expect(await applyMigration(fakeApp(notes), plan)).toEqual({ changed: ["a.md"], skipped: ["b.md"], failed: [] });
    expect(notes).toEqual({ "a.md": { priority: "1 - Highest" }, "b.md": { priority: true, Priority: "4 - Low" } });
  });

  it("stops before the next note once aborted", async () => {
    const notes = { "a.md": { priority: true }, "b.md": { priority: true } };
    const stop = new AbortController();
    const report = await applyMigration(fakeApp(notes, () => stop.abort()), [change("a.md"), change("b.md")], stop.signal);

    expect(report.changed).toEqual(["a.md"]);
    expect(notes["b.md"]).toEqual({ priority: true });
  });
});
