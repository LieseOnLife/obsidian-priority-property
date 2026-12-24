import { Notice, Plugin } from "obsidian";
import { MigrateModal } from "./migrate";
import { DEFAULT_SETTINGS, settingsFromData, type PriorityPropertySettings } from "./settings";
import { PriorityPropertySettingTab } from "./settings-tab";
import { installPriorityWidget, refreshWidgets } from "./widget";

export default class PriorityPropertyPlugin extends Plugin {
  override settings: PriorityPropertySettings = structuredClone(DEFAULT_SETTINGS);
  private saveWarning: Notice | null = null;
  private turnedOff = false;

  override async onload(): Promise<void> {
    await this.loadSettings();
    this.register(installPriorityWidget(this));
    this.register(() => {
      this.turnedOff = true;
      this.saveWarning?.hide();
      this.saveWarning = null;
    });
    this.addSettingTab(new PriorityPropertySettingTab(this.app, this));
    const migrateModal = new MigrateModal(this.app, this);
    this.register(() => migrateModal.unload());
    this.addCommand({
      id: "migrate-legacy",
      name: "Migrate true/false priority values",
      callback: () => migrateModal.open(),
    });
  }

  async loadSettings(): Promise<void> {
    this.settings = settingsFromData(await this.loadData());
  }

  /**
   * Persists the settings, then repaints every open pill (Properties panels and Bases cells).
   * Obsidian swallows write errors, so only reading the file back shows whether the save worked.
   */
  async saveSettings(): Promise<void> {
    const { levels } = this.settings;
    await this.saveData(this.settings);
    refreshWidgets();
    const saved: unknown = await this.loadData();
    // Levels edited meanwhile have their own save, which does its own check.
    // Once the plugin is off, nothing would ever clear the message.
    if (this.turnedOff || levels !== this.settings.levels) return;
    this.saveWarning?.hide();
    this.saveWarning = null;
    if (JSON.stringify(saved) === JSON.stringify(this.settings)) return;
    this.showSaveWarning();
  }

  private showSaveWarning(): void {
    // Obsidian shows a Notice in the active window, usually Settings, and it goes when that window closes.
    const shownIn = activeWindow;
    const warning = new Notice(
      "Priority Property couldn't save your levels. They work until Obsidian restarts, then they're lost. " +
        `Check that ${this.manifest.dir}/data.json can be read and written and the disk isn't full, then edit a level to save again.`,
      0,
    );
    this.saveWarning = warning;
    if (shownIn === window) return;
    // By then Obsidian has made the main window active again, so the next Notice shows there.
    shownIn.addEventListener("pagehide", () => {
      if (this.saveWarning === warning) this.showSaveWarning();
    });
  }
}
