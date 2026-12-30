import {
  getFrontMatterInfo,
  moment,
  normalizePath,
  Notice,
  parseYaml,
  Plugin,
  requestUrl,
  TFile,
  type RequestUrlResponse,
} from "obsidian";
import type { HttpGet } from "./http";
import { importInbox, type ExistingNotes, type ImportResult } from "./importer";
import { urlKey } from "./links";
import { DEFAULT_TEMPLATE } from "./note";
import { DEFAULT_SETTINGS, TodoistInboxSettingTab, type TodoistInboxSettings } from "./settings";

// Obsidian types `moment` as a namespace, which TypeScript refuses to call.
const now = moment as unknown as () => { format(format: string): string };

const REQUEST_TIMEOUT_MS = 20_000;
const TICK_MS = 60_000;

interface SavedState {
  settings?: Partial<TodoistInboxSettings>;
  processedTaskIds?: string[];
  failedLookups?: Record<string, number>;
}

export default class TodoistInboxPlugin extends Plugin {
  settings: TodoistInboxSettings = { ...DEFAULT_SETTINGS };
  private processed = new Set<string>();
  private failedLookups = new Map<string, number>();
  private running = false;
  private lastRun = 0;
  private lastAutoError = "";

  async onload(): Promise<void> {
    const saved = ((await this.loadData()) ?? {}) as SavedState;
    this.settings = { ...DEFAULT_SETTINGS, ...saved.settings };
    this.processed = new Set(saved.processedTaskIds ?? []);
    this.failedLookups = new Map(Object.entries(saved.failedLookups ?? {}));

    this.addSettingTab(new TodoistInboxSettingTab(this.app, this));
    this.addCommand({ id: "import-now", name: "Import now", callback: () => void this.runManually() });

    this.app.workspace.onLayoutReady(() => {
      void this.runAutomatically();
      // A short tick rather than one long timer, so a new interval applies at once.
      this.registerInterval(window.setInterval(() => void this.runAutomatically(), TICK_MS));
    });
  }

  async saveState(): Promise<void> {
    const state: SavedState = {
      settings: this.settings,
      processedTaskIds: [...this.processed],
      failedLookups: Object.fromEntries(this.failedLookups),
    };
    await this.saveData(state);
  }

  private async runManually(): Promise<void> {
    const token = this.getToken();
    if (!token) {
      new Notice("Todoist Inbox: set your API token in the plugin settings first.");
      return;
    }
    if (this.running) {
      new Notice("Todoist Inbox: an import is already running.");
      return;
    }
    try {
      const result = await this.run(token);
      new Notice(`Todoist Inbox: ${describe(result) || "nothing new."}`);
    } catch (error) {
      new Notice(`Todoist Inbox: ${errorMessage(error)}`);
    }
  }

  private async runAutomatically(): Promise<void> {
    const token = this.getToken();
    const due = Date.now() - this.lastRun >= this.settings.intervalMinutes * 60_000;
    if (!this.settings.autoImport || !token || this.running || !due) return;
    try {
      const result = await this.run(token);
      this.lastAutoError = "";
      if (result.created > 0) new Notice(`Todoist Inbox: ${describe(result)}`);
    } catch (error) {
      console.error("Todoist Inbox: import failed", error);
      // Being offline would otherwise raise the same notice at every interval.
      const message = errorMessage(error);
      if (message !== this.lastAutoError) new Notice(`Todoist Inbox: ${message}`);
      this.lastAutoError = message;
    }
  }

  private async run(token: string): Promise<ImportResult> {
    this.running = true;
    this.lastRun = Date.now();
    try {
      return await importInbox({
        get: httpGet,
        token,
        isProcessed: (id) => this.processed.has(id),
        markProcessed: async (id) => {
          this.processed.add(id);
          this.failedLookups.delete(id);
          await this.saveState();
        },
        countFailedLookup: async (id) => {
          const count = (this.failedLookups.get(id) ?? 0) + 1;
          this.failedLookups.set(id, count);
          await this.saveState();
          return count;
        },
        findExisting: () => this.findExisting(),
        readTemplate: () => this.readTemplate(),
        createNote: (name, content) => this.createNote(name, content),
        formatDate: (format) => now().format(format),
      });
    } finally {
      this.running = false;
    }
  }

  private getToken(): string | null {
    const { tokenSecret } = this.settings;
    return tokenSecret ? this.app.secretStorage.getSecret(tokenSecret)?.trim() || null : null;
  }

  private async findExisting(): Promise<ExistingNotes> {
    const existing: ExistingNotes = { taskIds: new Set(), urlKeys: new Set() };
    for (const file of this.app.vault.getMarkdownFiles()) {
      const properties = await this.readProperties(file);
      if (properties?.todoist_id) existing.taskIds.add(String(properties.todoist_id));
      if (typeof properties?.url === "string") existing.urlKeys.add(urlKey(properties.url));
    }
    return existing;
  }

  private async readProperties(file: TFile): Promise<Record<string, unknown> | null> {
    const cache = this.app.metadataCache.getFileCache(file);
    if (cache) return cache.frontmatter ?? null;
    // Right after startup some files may not be indexed yet.
    try {
      const info = getFrontMatterInfo(await this.app.vault.cachedRead(file));
      return info.exists ? (parseYaml(info.frontmatter) as Record<string, unknown> | null) : null;
    } catch {
      return null;
    }
  }

  private async readTemplate(): Promise<string> {
    const { templatePath } = this.settings;
    const file = templatePath ? this.app.vault.getAbstractFileByPath(normalizePath(templatePath)) : null;
    return file instanceof TFile ? this.app.vault.read(file) : DEFAULT_TEMPLATE;
  }

  private async createNote(name: string, content: string): Promise<void> {
    const { vault } = this.app;
    const folder = normalizePath(this.settings.folder);
    if (folder !== "/" && !(await vault.adapter.exists(folder))) await vault.createFolder(folder);

    const pathFor = (suffix: string): string => normalizePath(`${folder}/${name}${suffix}.md`);
    let path = pathFor("");
    for (let n = 2; await vault.adapter.exists(path); n++) path = pathFor(` ${n}`);
    await vault.create(path, content);
  }
}

const httpGet: HttpGet = async (url, headers) => {
  let timer = 0;
  const timeout = new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => reject(new Error("The request timed out.")), REQUEST_TIMEOUT_MS);
  });
  try {
    const response: RequestUrlResponse = await Promise.race([
      requestUrl({ url, method: "GET", headers, throw: false }),
      timeout,
    ]);
    const contentType =
      Object.entries(response.headers).find(([name]) => name.toLowerCase() === "content-type")?.[1] ?? "";
    return { status: response.status, contentType, body: response.arrayBuffer };
  } finally {
    window.clearTimeout(timer);
  }
};

function describe({ created, duplicates, postponed, failed }: ImportResult): string {
  return [
    created && `${created} note${created === 1 ? "" : "s"} created`,
    duplicates && `${duplicates} already in the vault`,
    postponed && `${postponed} postponed (page not reachable)`,
    failed && `${failed} failed (see the developer console)`,
  ]
    .filter(Boolean)
    .join(", ");
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
