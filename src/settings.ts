import { type App, PluginSettingTab, SecretComponent, Setting } from "obsidian";
import { findBaseFolder, type PdfLocation } from "./desktop";
import type KnowledgeFlowPlugin from "./main";

export interface KnowledgeFlowSettings {
  /** The name of the secret in Obsidian's secret storage, not the token itself. */
  tokenSecret: string;
  folder: string;
  templatePath: string;
  autoImport: boolean;
  intervalMinutes: number;
  pdfLocation: PdfLocation;
  /** The base folder when the location is "other". */
  pdfOtherFolder: string;
  /** The folder inside the location, the same for every location. */
  pdfFolder: string;
  addToCalibre: boolean;
  calibredbPath: string;
  openInNotability: boolean;
}

export const DEFAULT_SETTINGS: KnowledgeFlowSettings = {
  tokenSecret: "",
  folder: "+",
  templatePath: "",
  autoImport: true,
  intervalMinutes: 5,
  pdfLocation: "dropbox",
  pdfOtherFolder: "",
  pdfFolder: "Papers",
  addToCalibre: false,
  calibredbPath: "/Applications/calibre.app/Contents/MacOS/calibredb",
  openInNotability: false,
};

export class KnowledgeFlowSettingTab extends PluginSettingTab {
  constructor(
    app: App,
    private readonly plugin: KnowledgeFlowPlugin,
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

    const location = new Setting(containerEl)
      .setName("PDF location")
      .setDesc("PDFs of new papers are saved here.")
      .addDropdown((dropdown) =>
        dropdown
          .addOptions({
            off: "Do not save PDFs",
            dropbox: "Dropbox",
            icloud: "iCloud Drive",
            gdrive: "Google Drive",
            other: "Other folder",
          } satisfies Record<PdfLocation, string>)
          .setValue(settings.pdfLocation)
          .onChange(async (value) => {
            settings.pdfLocation = value as PdfLocation;
            await plugin.saveState();
            this.display();
          }),
      );
    // Says at once whether the service is there, rather than at the next paper.
    if (settings.pdfLocation !== "off" && settings.pdfLocation !== "other") {
      // A Setting has a then() method, so a callback that returned it would make the promise wait on it forever
      // and freeze Obsidian. Hence the braces.
      void findBaseFolder(settings.pdfLocation, "").then(
        (folder) => {
          location.setDesc(folder);
        },
        (error: Error) => {
          location.setDesc(error.message);
        },
      );
    }

    if (settings.pdfLocation === "other") {
      new Setting(containerEl)
        .setName("Base folder")
        .setDesc("An existing folder, as a full path or starting with ~.")
        .addText((text) =>
          text.setPlaceholder("~/Documents").setValue(settings.pdfOtherFolder).onChange(async (value) => {
            settings.pdfOtherFolder = value.trim();
            await plugin.saveState();
          }),
        );
    }

    new Setting(containerEl)
      .setName("PDF folder")
      .setDesc("The folder inside the location above. It stays the same when you change the location, and is created if needed.")
      .addText((text) =>
        text.setPlaceholder(DEFAULT_SETTINGS.pdfFolder).setValue(settings.pdfFolder).onChange(async (value) => {
          settings.pdfFolder = value.trim() || DEFAULT_SETTINGS.pdfFolder;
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

    new Setting(containerEl)
      .setName("Open in Notability")
      .setDesc("Also opens each saved PDF once in Notability, to be imported there. macOS only.")
      .addToggle((toggle) =>
        toggle.setValue(settings.openInNotability).onChange(async (value) => {
          settings.openInNotability = value;
          await plugin.saveState();
        }),
      );
  }
}
