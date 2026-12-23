import {
  ButtonComponent,
  ConfirmationModal,
  Notice,
  PluginSettingTab,
  type App,
  type Setting,
  type SettingDefinitionItem,
} from "obsidian";
import {
  DEFAULT_LEVELS,
  levelProblem,
  moveLevel,
  newLevel,
  validateLevels,
  type PriorityLevel,
} from "./levels";
import type PriorityPropertyPlugin from "./main";
import { renderPill } from "./widget";

type RowAction = "up" | "down" | "delete";

interface LevelRow {
  labelEl: HTMLInputElement;
  buttons: Record<RowAction, HTMLButtonElement>;
  showProblem(): void;
}

const copyLevels = (levels: readonly PriorityLevel[]): PriorityLevel[] => levels.map((level) => ({ ...level }));

/**
 * Edits happen on `draft`; the plugin's levels change only when the whole draft is valid. So a
 * blank or duplicate label shows its error while pills, the dropdown and `data.json` keep the last
 * valid list. Leaving the tab drops a draft that is still invalid.
 */
export class PriorityPropertySettingTab extends PluginSettingTab {
  private draft: PriorityLevel[];
  private rows: LevelRow[] = [];
  /** The last save failed, so `data.json` is behind the plugin's levels. */
  private unsaved = false;

  constructor(
    app: App,
    private readonly host: PriorityPropertyPlugin,
  ) {
    super(app, host);
    this.draft = copyLevels(host.settings.levels);
  }

  override getSettingDefinitions(): SettingDefinitionItem[] {
    this.rows.length = this.draft.length;
    return [
      {
        name: "Priority levels",
        desc:
          "The dropdown offers these levels in this order. Renaming or deleting a level doesn't change your notes: " +
          "a note with the old label keeps it and shows it with a red outline until you pick a level.",
      },
      {
        type: "group",
        id: "levels",
        items: this.draft.map((_level, index) => ({
          name: `Level ${index + 1}`,
          searchable: false,
          render: (setting: Setting) => this.renderRow(setting, index),
        })),
      },
      {
        name: "Add a level",
        render: (setting) => {
          setting.addButton((button) => button.setButtonText("Add level").onClick(() => this.addLevel()));
        },
      },
      {
        name: "Reset to the default levels",
        desc: "Brings back the six pink levels and discards your changes.",
        render: (setting) => {
          setting.addButton((button) =>
            button
              .setButtonText("Reset levels")
              .setDestructive()
              .onClick(() => this.confirmReset()),
          );
        },
      },
    ];
  }

  /** Saves an edit that never got a change event, or drops an invalid draft. */
  override hide(): void {
    this.commit();
    this.draft = copyLevels(this.host.settings.levels);
    // Obsidian renders the next opening from definitions made now. It calls hide() while this tab
    // still counts as active, so wait until it doesn't, or update() would draw the closing tab again.
    queueMicrotask(() => this.update());
  }

  private renderRow(setting: Setting, index: number): void {
    const level = this.draft[index];
    if (!level) return;
    setting.setClass("priority-level-setting");
    const position = `level ${index + 1}`;
    setting.nameEl.empty();
    const pillEl = setting.nameEl.createSpan();
    const paint = (): void => {
      // A blank label would collapse the pill.
      const shown = level.label.trim() === "" ? { ...level, label: "\u00a0" } : level;
      renderPill(pillEl, { kind: "level", index, level: shown }, this.draft);
      pillEl.addClass("priority-pill-preview");
      pillEl.removeAttribute("title");
    };
    paint();

    let labelEl!: HTMLInputElement;
    setting.addText((text) => {
      labelEl = text.inputEl;
      labelEl.setAttribute("aria-label", `Label of ${position}`);
      text.setValue(level.label).onChange((label) => {
        level.label = label;
        paint();
        for (const row of this.rows) row.showProblem();
      });
      labelEl.addEventListener("change", () => this.commit());
    });
    // ColorComponent only reports the final pick; the preview should follow while the picker is open.
    const colorEl = setting.controlEl.createEl("input", { type: "color", attr: { "aria-label": `Color of ${position}` } });
    colorEl.value = level.color;
    colorEl.addEventListener("input", () => {
      level.color = colorEl.value;
      paint();
    });
    colorEl.addEventListener("change", () => this.commit());
    const last = this.draft.length - 1;
    const button = (icon: string, tooltip: string, disabled: boolean, onClick: () => void): HTMLButtonElement => {
      const { buttonEl } = new ButtonComponent(setting.controlEl)
        .setIcon(icon)
        .setTooltip(tooltip)
        .setDisabled(disabled)
        .onClick(onClick);
      // One step per press: at an end, focus moves to the opposite button, and a held Enter would undo the move.
      buttonEl.addEventListener("keydown", (event) => {
        if (event.repeat && event.key === "Enter") event.preventDefault();
      });
      return buttonEl;
    };
    this.rows[index] = {
      labelEl,
      buttons: {
        up: button("lucide-arrow-up", `Move ${position} up`, index === 0, () => this.move(index, -1)),
        down: button("lucide-arrow-down", `Move ${position} down`, index === last, () => this.move(index, 1)),
        delete: button("lucide-trash-2", `Delete ${position}`, last === 0, () => this.deleteLevel(index)),
      },
      showProblem: () => {
        const problem = levelProblem(this.draft, index);
        setting.setErrorMessage(problem);
        labelEl.setAttribute("aria-invalid", String(problem !== null));
      },
    };
    this.rows[index].showProblem();
  }

  private addLevel(): void {
    this.draft.push(newLevel(this.draft));
    this.redraw();
    const { labelEl } = this.rows[this.draft.length - 1] ?? {};
    labelEl?.focus();
    labelEl?.select();
  }

  private deleteLevel(index: number): void {
    if (this.draft.length <= 1) return;
    this.draft.splice(index, 1);
    this.redraw();
    this.rows[Math.min(index, this.draft.length - 1)]?.labelEl.focus();
  }

  private move(index: number, offset: -1 | 1): void {
    this.draft = moveLevel(this.draft, index, index + offset);
    this.redraw();
    // Follow the level, so pressing again keeps moving it. At an end that button is disabled.
    const buttons = this.rows[index + offset]?.buttons;
    if (!buttons) return;
    const [same, other] = offset < 0 ? [buttons.up, buttons.down] : [buttons.down, buttons.up];
    (same.disabled ? other : same).focus();
  }

  private confirmReset(): void {
    const modal = new ConfirmationModal(this.app);
    modal.setTitle("Reset to the default levels?");
    modal.setContent("Your labels, colors and order are replaced by the six pink levels. Your notes don't change.");
    modal
      .addButton((button) =>
        button
          .setButtonText("Reset levels")
          .setDestructive()
          .onClick(() => {
            this.draft = copyLevels(DEFAULT_LEVELS);
            this.redraw();
          }),
      )
      .addCancelButton()
      .open();
  }

  /** Saves the draft if it's valid, then redraws the rows from it. */
  private redraw(): void {
    this.commit();
    this.update();
  }

  private commit(): void {
    const { settings } = this.host;
    if (validateLevels(this.draft) !== null) return;
    if (!this.unsaved && JSON.stringify(this.draft) === JSON.stringify(settings.levels)) return;
    settings.levels = copyLevels(this.draft);
    this.unsaved = false;
    this.host.saveSettings().catch((error: unknown) => {
      this.unsaved = true;
      console.error("Priority Property: couldn't save the levels", error);
      new Notice("Priority Property couldn't save your levels. It tries again at your next change or when you close Settings.");
    });
  }
}
