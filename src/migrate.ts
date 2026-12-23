import { ButtonComponent, Modal, Notice, Setting, type App } from "obsidian";
import { matchPriority, type PriorityLevel } from "./levels";
import { PROPERTY_NAME, type PriorityPropertySettings } from "./settings";
import { errorText, renderPill } from "./widget";

/** The label written in place of each legacy value, or null to remove the property. */
export interface MigrationChoice {
  true: string | null;
  false: string | null;
}

export interface MigrationEntry {
  path: string;
  /** The key as the note spells it, e.g. `Priority`. */
  key: string;
  value: unknown;
}

export interface MigrationChange {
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
  return entries.flatMap(({ path, key, value }) =>
    typeof value === "boolean" ? [{ path, key, from: value, to: value ? to.true : to.false }] : [],
  );
}

const STALE = new Error("The value changed after the preview");

/** Applies `plan` note by note. A note that changed since is skipped, and one that fails doesn't stop the rest. */
export async function applyMigration(app: App, plan: MigrationPlan): Promise<MigrationReport> {
  const report: MigrationReport = { changed: [], skipped: [], failed: [] };
  for (const { path, key, from, to } of plan) {
    const file = app.vault.getFileByPath(path);
    if (!file) {
      report.failed.push({ path, reason: "The note no longer exists." });
      continue;
    }
    try {
      await app.fileManager.processFrontMatter(file, (frontmatter: Record<string, unknown>) => {
        // Returning without a change would still reformat the note's YAML; only throwing leaves the file alone.
        if (frontmatter[key] !== from) throw STALE;
        if (to) frontmatter[key] = to.label;
        else delete frontmatter[key];
      });
      report.changed.push(path);
    } catch (err) {
      if (err === STALE) report.skipped.push(path);
      else report.failed.push({ path, reason: errorText(err) });
    }
  }
  return report;
}

function findPriorities(app: App): MigrationEntry[] {
  return app.vault
    .getMarkdownFiles()
    .flatMap((file) =>
      Object.entries(app.metadataCache.getFileCache(file)?.frontmatter ?? {})
        .filter(([key]) => key.toLowerCase() === PROPERTY_NAME)
        .map(([key, value]: [string, unknown]) => ({ path: file.path, key, value })),
    )
    .sort((a, b) => a.path.localeCompare(b.path));
}

/** A note can appear twice, as it may hold both `priority` and `Priority`. */
function countNotes(paths: string[]): string {
  const count = new Set(paths).size;
  return `${count} ${count === 1 ? "note" : "notes"}`;
}

/** Previews the migration, runs it once confirmed, then shows the report. */
export class MigrateModal extends Modal {
  private levels: readonly PriorityLevel[] = [];
  private choice: MigrationChoice = { true: null, false: null };
  private entries: MigrationEntry[] = [];
  private plan: MigrationPlan = [];
  private running = false;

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
    this.entries = findPriorities(this.app).filter(({ value }) => typeof value === "boolean");
    this.showPreview();
  }

  /** Stays open during a run, so its report is always seen and a second run can't start. */
  override close(): void {
    if (!this.running) super.close();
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
      new Notice("Your priority levels changed, so the preview was reset. Check it, then confirm again.");
      return;
    }
    this.running = true;
    button.setButtonText("Migrating…");
    for (const el of this.contentEl.querySelectorAll<HTMLSelectElement | HTMLButtonElement>("select, button")) el.disabled = true;
    try {
      this.showReport(await applyMigration(this.app, this.plan));
    } finally {
      this.running = false;
    }
  }

  private showReport({ changed, skipped, failed }: MigrationReport): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl("p", {
      text: `Changed ${countNotes(changed)}, skipped ${skipped.length}, failed ${failed.length}.`,
    });
    const list = (intro: string, lines: string[]): void => {
      if (lines.length === 0) return;
      contentEl.createEl("p", { text: intro });
      const listEl = contentEl.createEl("ul", { cls: "priority-migrate-list" });
      for (const text of lines) listEl.createEl("li").createSpan({ cls: "priority-migrate-path", text });
    };
    list("Skipped, because their priority changed after the preview opened:", skipped);
    list("Failed:", failed.map(({ path, reason }) => `${path}: ${reason}`));
    this.addCloseButton("Close").buttonEl.focus();
  }
}
