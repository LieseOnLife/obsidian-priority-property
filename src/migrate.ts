import { ButtonComponent, Modal, Notice, Setting, type App, type TFile } from "obsidian";
import { matchPriority, type PriorityLevel } from "./levels";
import { PROPERTY_NAME, type PriorityPropertySettings } from "./settings";
import { errorText, renderPill } from "./widget";

/** The label written in place of each legacy value, or null to remove the property. */
export interface MigrationChoice {
  true: string | null;
  false: string | null;
}

export interface MigrationEntry {
  file: TFile;
  /** Where the preview shows the note; `file.path` changes when it's moved. */
  path: string;
  /** The key as the note spells it, e.g. `Priority`. */
  key: string;
  value: unknown;
}

export interface MigrationChange {
  file: TFile;
  path: string;
  key: string;
  from: boolean;
  /** The level to write, or null to remove the property. */
  to: PriorityLevel | null;
}

export type MigrationPlan = MigrationChange[];

export interface MigrationReport {
  changed: string[];
  /** Notes whose value was no longer the one in the plan; left untouched. */
  skipped: string[];
  failed: { path: string; reason: string }[];
}

/** The second-highest level for `true` (or the only one); `false` loses the property. */
export function defaultChoice(levels: readonly PriorityLevel[]): MigrationChoice {
  return { true: (levels[1] ?? levels[0])?.label ?? null, false: null };
}

/** One change per entry holding a real `true` or `false`; every other value is left out. Throws if a chosen label isn't a level. */
export function planMigration(
  entries: readonly MigrationEntry[],
  choice: MigrationChoice,
  levels: readonly PriorityLevel[],
): MigrationPlan {
  const target = (label: string | null): PriorityLevel | null => {
    if (label === null) return null;
    const match = matchPriority(label, levels);
    if (match.kind !== "level") throw new Error(`"${label}" is not a priority level`);
    return match.level;
  };
  const to = { true: target(choice.true), false: target(choice.false) };
  return entries.flatMap(({ file, path, key, value }) =>
    typeof value === "boolean" ? [{ file, path, key, from: value, to: value ? to.true : to.false }] : [],
  );
}

const STALE = new Error("The value changed after the preview");
const GONE = new Error("The note was moved or deleted after the preview opened.");

/**
 * Applies `plan` note by note. A note where any planned value changed since is skipped whole, and one that fails
 * doesn't stop the rest. Another note that took a planned path is never written. Aborting `signal` stops before the
 * next note.
 */
export async function applyMigration(app: App, plan: MigrationPlan, signal?: AbortSignal): Promise<MigrationReport> {
  const report: MigrationReport = { changed: [], skipped: [], failed: [] };
  const byPath = new Map<string, { file: TFile; changes: MigrationChange[] }>();
  for (const change of plan) {
    const note = byPath.get(change.path);
    if (note) note.changes.push(change);
    else byPath.set(change.path, { file: change.file, changes: [change] });
  }
  for (const [path, { file, changes }] of byPath) {
    if (signal?.aborted) break;
    const checkFile = (): void => {
      if (app.vault.getFileByPath(path) !== file) throw GONE;
    };
    try {
      checkFile();
      await app.fileManager.processFrontMatter(file, (frontmatter: Record<string, unknown>) => {
        // The update reads the note first, which leaves time for another one to take its path.
        checkFile();
        // Returning without a change would still reformat the note's YAML; only throwing leaves the file alone.
        if (changes.some(({ key, from }) => frontmatter[key] !== from)) throw STALE;
        for (const { key, to } of changes) {
          if (to) frontmatter[key] = to.label;
          else delete frontmatter[key];
        }
      });
      report.changed.push(path);
    } catch (err) {
      if (err === STALE) report.skipped.push(path);
      else report.failed.push({ path, reason: err === GONE ? GONE.message : errorText(err) });
    }
  }
  return report;
}

function findLegacy(app: App): MigrationEntry[] {
  return app.vault
    .getMarkdownFiles()
    .flatMap((file) =>
      Object.entries(app.metadataCache.getFileCache(file)?.frontmatter ?? {})
        .filter(([key, value]) => key.toLowerCase() === PROPERTY_NAME && typeof value === "boolean")
        .map(([key, value]: [string, unknown]) => ({ file, path: file.path, key, value })),
    )
    .sort((a, b) => a.path.localeCompare(b.path));
}

/** A note can appear twice, as it may hold both `priority` and `Priority`. */
function countNotes(paths: string[]): string {
  const count = new Set(paths).size;
  return `${count} ${count === 1 ? "note" : "notes"}`;
}

/**
 * Previews the migration, runs it once confirmed, then shows the report. One instance serves every use, so runs
 * never overlap: opening it while it's open does nothing.
 */
export class MigrateModal extends Modal {
  private levels: readonly PriorityLevel[] = [];
  private choice: MigrationChoice = { true: null, false: null };
  private entries: MigrationEntry[] = [];
  private plan: MigrationPlan = [];
  private running = false;
  private readonly unloaded = new AbortController();

  constructor(
    app: App,
    private readonly host: { settings: PriorityPropertySettings },
  ) {
    super(app);
    this.modalEl.addClass("priority-migrate");
    this.setTitle("Migrate true/false priority values");
  }

  override onOpen(): void {
    this.levels = this.host.settings.levels;
    this.choice = defaultChoice(this.levels);
    this.entries = findLegacy(this.app);
    this.showPreview();
  }

  override onClose(): void {
    this.entries = [];
    this.plan = [];
    this.contentEl.empty();
  }

  /** Stays open during a run, so its report is always seen. */
  override close(): void {
    if (!this.running) super.close();
  }

  /** For plugin unload: closes even during a run, which then stops before its next note. */
  unload(): void {
    this.unloaded.abort();
    this.running = false;
    this.close();
  }

  private showPreview(): void {
    const { contentEl, entries, levels, choice } = this;
    contentEl.empty();
    if (entries.length === 0) {
      contentEl.createEl("p", { text: "No note has a true or false priority. There is nothing to migrate." });
      this.addCloseButton("Close");
      return;
    }
    contentEl.createEl("p", {
      text: "Nothing changes until you confirm. Back up your vault first: the plugin can't undo a migration.",
    });
    for (const from of ["true", "false"] as const) {
      const paths = entries.filter(({ value }) => String(value) === from).map(({ path }) => path);
      new Setting(contentEl)
        .setName(`Change ${from} to`)
        .setDesc(countNotes(paths))
        .addDropdown((dropdown) => {
          // Labels are free text, so options are keyed by position; "" removes the property.
          for (const [index, { label }] of levels.entries()) dropdown.addOption(String(index), label);
          const current = levels.findIndex(({ label }) => label === choice[from]);
          dropdown
            .addOption("", "Remove the property")
            .setValue(current < 0 ? "" : String(current))
            .onChange((index) => {
              choice[from] = index === "" ? null : (levels[Number(index)]?.label ?? null);
              drawList();
            });
          dropdown.selectEl.setAttribute("aria-label", `Change ${from} to`);
        });
    }
    const listEl = contentEl.createEl("ul", { cls: "priority-migrate-list" });
    const drawList = (): void => {
      this.plan = planMigration(entries, choice, levels);
      listEl.empty();
      for (const { path, from, to } of this.plan) {
        const itemEl = listEl.createEl("li");
        itemEl.createSpan({ cls: "priority-migrate-path", text: path });
        itemEl.createEl("code", { text: String(from) });
        itemEl.createSpan({ text: "→" });
        const resultEl = itemEl.createSpan({ text: "Remove the property" });
        if (!to) continue;
        renderPill(resultEl, matchPriority(to.label, levels), levels);
        resultEl.addClass("priority-pill-preview");
        resultEl.removeAttribute("title");
      }
    };
    drawList();
    const buttonsEl = contentEl.createDiv("modal-button-container");
    const button = new ButtonComponent(buttonsEl)
      .setButtonText(`Migrate ${countNotes(entries.map(({ path }) => path))}`)
      .setCta()
      .onClick(() => void this.run(button));
    this.addCloseButton("Cancel", buttonsEl);
  }

  private addCloseButton(text: string, containerEl = this.contentEl.createDiv("modal-button-container")): ButtonComponent {
    return new ButtonComponent(containerEl).setButtonText(text).onClick(() => this.close());
  }

  private async run(button: ButtonComponent): Promise<void> {
    if (this.running) return;
    if (this.host.settings.levels !== this.levels) {
      // Settings can be edited in their own window while the preview is open.
      this.onOpen();
      this.contentEl.querySelector<HTMLElement>("select, button")?.focus();
      new Notice("Your priority levels changed, so the preview was reset.");
      return;
    }
    this.running = true;
    button.setButtonText("Migrating…");
    for (const el of this.contentEl.querySelectorAll<HTMLSelectElement | HTMLButtonElement>("select, button")) el.disabled = true;
    try {
      const report = await applyMigration(this.app, this.plan, this.unloaded.signal);
      if (!this.unloaded.signal.aborted) this.showReport(report);
    } finally {
      this.running = false;
    }
  }

  private showReport({ changed, skipped, failed }: MigrationReport): void {
    const { contentEl } = this;
    contentEl.empty();
    const summaryEl = contentEl.createEl("p", {
      text: `Changed ${countNotes(changed)}, skipped ${skipped.length}, failed ${failed.length}.`,
      attr: { tabindex: "-1" },
    });
    const list = (intro: string, lines: string[]): void => {
      if (lines.length === 0) return;
      contentEl.createEl("p", { text: intro });
      const listEl = contentEl.createEl("ul", { cls: "priority-migrate-list" });
      for (const text of lines) listEl.createEl("li").createSpan({ cls: "priority-migrate-path", text });
    };
    list("Skipped, because their priority changed after the preview opened:", skipped);
    list("Failed:", failed.map(({ path, reason }) => `${path}: ${reason}`));
    this.addCloseButton("Close");
    // The focused button is gone; from here a screen reader reads the result.
    summaryEl.focus();
  }
}
