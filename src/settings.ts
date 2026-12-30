import { type App, PluginSettingTab, SecretComponent, Setting } from "obsidian";
import type TodoistInboxPlugin from "./main";

export interface TodoistInboxSettings {
  /** The name of the secret in Obsidian's secret storage, not the token itself. */
  tokenSecret: string;
  folder: string;
  templatePath: string;
  autoImport: boolean;
  intervalMinutes: number;
  /** A folder outside the vault, e.g. in Dropbox. Empty turns saving PDFs off. */
  pdfFolder: string;
  addToCalibre: boolean;
  calibredbPath: string;
}

export const DEFAULT_SETTINGS: TodoistInboxSettings = {
  tokenSecret: "",
  folder: "Todoist Inbox",
  templatePath: "",
  autoImport: true,
  intervalMinutes: 5,
  pdfFolder: "",
  addToCalibre: false,
  calibredbPath: "/Applications/calibre.app/Contents/MacOS/calibredb",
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
      .setDesc("Supports {{title}}, {{date}} and {{time}}. Leave empty to use the built-in template.")
      .addText((text) =>
        text
          .setPlaceholder("Templates/Source.md")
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

    new Setting(containerEl).setName("Papers").setHeading();

    new Setting(containerEl)
      .setName("PDF folder")
      .setDesc("PDFs of new papers are saved here, e.g. in a Dropbox folder. Use a full path or ~. Leave empty to turn this off.")
      .addText((text) =>
        text.setPlaceholder("~/Dropbox/Papers").setValue(settings.pdfFolder).onChange(async (value) => {
          settings.pdfFolder = value.trim();
          await plugin.saveState();
        }),
      );

    new Setting(containerEl)
      .setName("Add to Calibre")
      .setDesc("Also adds each saved PDF to your Calibre library. While Calibre is open, papers wait until it is closed.")
      .addToggle((toggle) =>
        toggle.setValue(settings.addToCalibre).onChange(async (value) => {
          settings.addToCalibre = value;
          await plugin.saveState();
        }),
      );

    new Setting(containerEl)
      .setName("Path to calibredb")
      .setDesc("The command line tool that comes with Calibre.")
      .addText((text) =>
        text
          .setPlaceholder(DEFAULT_SETTINGS.calibredbPath)
          .setValue(settings.calibredbPath)
          .onChange(async (value) => {
            settings.calibredbPath = value.trim() || DEFAULT_SETTINGS.calibredbPath;
            await plugin.saveState();
          }),
      );
  }
}
