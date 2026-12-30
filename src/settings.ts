import { type App, PluginSettingTab, SecretComponent, Setting } from "obsidian";
import type TodoistInboxPlugin from "./main";

export interface TodoistInboxSettings {
  /** The name of the secret in Obsidian's secret storage, not the token itself. */
  tokenSecret: string;
  folder: string;
  templatePath: string;
  autoImport: boolean;
  intervalMinutes: number;
}

export const DEFAULT_SETTINGS: TodoistInboxSettings = {
  tokenSecret: "",
  folder: "+",
  templatePath: "x/Templates/Source.md",
  autoImport: true,
  intervalMinutes: 5,
};

export class TodoistInboxSettingTab extends PluginSettingTab {
  constructor(
    app: App,
    private readonly plugin: TodoistInboxPlugin,
  ) {
    super(app, plugin);
  }

  display(): void {
    const { containerEl, plugin } = this;
    const { settings } = plugin;
    containerEl.empty();

    new Setting(containerEl)
      .setName("Todoist API token")
      .setDesc(
        "Found in Todoist under Settings → Integrations → Developer. Kept in Obsidian's secret storage, not in the vault.",
      )
      .addComponent((el) =>
        new SecretComponent(this.app, el).setValue(settings.tokenSecret).onChange(async (value) => {
          settings.tokenSecret = value ?? "";
          await plugin.saveState();
        }),
      );

    new Setting(containerEl)
      .setName("Note folder")
      .setDesc("New notes are created here. You can move them afterwards.")
      .addText((text) =>
        text.setPlaceholder(DEFAULT_SETTINGS.folder).setValue(settings.folder).onChange(async (value) => {
          settings.folder = value.trim() || DEFAULT_SETTINGS.folder;
          await plugin.saveState();
        }),
      );

    new Setting(containerEl)
      .setName("Template")
      .setDesc("Supports {{title}}, {{date}} and {{time}}. A built-in template is used if this file does not exist.")
      .addText((text) =>
        text
          .setPlaceholder(DEFAULT_SETTINGS.templatePath)
          .setValue(settings.templatePath)
          .onChange(async (value) => {
            settings.templatePath = value.trim();
            await plugin.saveState();
          }),
      );

    new Setting(containerEl)
      .setName("Import automatically")
      .setDesc("Imports when Obsidian opens and then at the interval below.")
      .addToggle((toggle) =>
        toggle.setValue(settings.autoImport).onChange(async (value) => {
          settings.autoImport = value;
          await plugin.saveState();
        }),
      );

    new Setting(containerEl).setName("Interval in minutes").addText((text) => {
      text.inputEl.type = "number";
      text.inputEl.min = "1";
      text.setValue(String(settings.intervalMinutes)).onChange(async (value) => {
        const minutes = Number(value);
        if (!Number.isFinite(minutes) || minutes < 1) return;
        settings.intervalMinutes = minutes;
        await plugin.saveState();
      });
    });
  }
}
