import { Plugin } from "obsidian";
import { MigrateModal } from "./migrate";
import { DEFAULT_SETTINGS, settingsFromData, type PriorityPropertySettings } from "./settings";
import { PriorityPropertySettingTab } from "./settings-tab";
import { installPriorityWidget, refreshWidgets } from "./widget";

export default class PriorityPropertyPlugin extends Plugin {
  override settings: PriorityPropertySettings = structuredClone(DEFAULT_SETTINGS);

  override async onload(): Promise<void> {
    await this.loadSettings();
    this.register(installPriorityWidget(this));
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

  /** Persists the settings, then repaints every open pill (Properties panels and Bases cells). */
  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
    refreshWidgets();
  }
}
