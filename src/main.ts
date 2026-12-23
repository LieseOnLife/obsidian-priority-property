import { Plugin } from "obsidian";
import { DEFAULT_SETTINGS, settingsFromData, type PriorityPropertySettings } from "./settings";
import { PriorityPropertySettingTab } from "./settings-tab";
import { installPriorityWidget, refreshWidgets } from "./widget";

export default class PriorityPropertyPlugin extends Plugin {
  override settings: PriorityPropertySettings = structuredClone(DEFAULT_SETTINGS);

  override async onload(): Promise<void> {
    await this.loadSettings();
    this.register(installPriorityWidget(this));
    this.addSettingTab(new PriorityPropertySettingTab(this.app, this));
  }

  async loadSettings(): Promise<void> {
    this.settings = settingsFromData(await this.loadData());
  }

  /** Repaints every open pill (Properties panels and Bases cells), then persists the settings. */
  async saveSettings(): Promise<void> {
    refreshWidgets();
    await this.saveData(this.settings);
  }
}
