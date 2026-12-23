import { Plugin } from "obsidian";
import { DEFAULT_SETTINGS, settingsFromData, type PriorityPropertySettings } from "./settings";
import { installPriorityWidget, refreshWidgets } from "./widget";

export default class PriorityPropertyPlugin extends Plugin {
  override settings: PriorityPropertySettings = structuredClone(DEFAULT_SETTINGS);

  override async onload(): Promise<void> {
    await this.loadSettings();
    this.register(installPriorityWidget(this));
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
