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
import { fileExists, findBaseFolder, openInNotability, prepareFolder, runCalibre, saveFile } from "./desktop";
import type { HttpGet } from "./http";
import { importInbox, type ExistingNotes, type ImportResult } from "./importer";
import { urlKey } from "./links";
import { DEFAULT_TEMPLATE } from "./note";
import { calibreArguments, exportPapers, type PaperJob, type PaperResult } from "./papers";
import { DEFAULT_SETTINGS, TodoistInboxSettingTab, type TodoistInboxSettings } from "./settings";

// Obsidian types `moment` as a namespace, which TypeScript refuses to call.
const now = moment as unknown as () => { format(format: string): string };

const REQUEST_TIMEOUT_MS = 20_000;
const DOWNLOAD_TIMEOUT_MS = 120_000;
const TICK_MS = 60_000;

interface SavedState {
  settings?: Partial<TodoistInboxSettings>;
  processedTaskIds?: string[];
  failedLookups?: Record<string, number>;
  papers?: PaperJob[];
}

interface RunResult {
  /** Null when the Inbox could not be read. */
  notes: ImportResult | null;
  importError: string;
  papers: PaperResult;
}

export default class TodoistInboxPlugin extends Plugin {
  settings: TodoistInboxSettings = { ...DEFAULT_SETTINGS };
  private processed = new Set<string>();
  private failedLookups = new Map<string, number>();
  /** Papers whose PDF is not yet saved or not yet in Calibre or Notability. */
  private papers: PaperJob[] = [];
  private running = false;
  private lastRun = 0;
  private lastAutoError = "";
  private lastPaperError = "";

  async onload(): Promise<void> {
    const saved = ((await this.loadData()) ?? {}) as SavedState;
    this.settings = { ...DEFAULT_SETTINGS, ...saved.settings };
    // Empty used to mean off.
    this.settings.pdfFolder ||= DEFAULT_SETTINGS.pdfFolder;
    this.processed = new Set(saved.processedTaskIds ?? []);
    this.failedLookups = new Map(Object.entries(saved.failedLookups ?? {}));

    this.papers = saved.papers ?? [];

    this.addSettingTab(new TodoistInboxSettingTab(this.app, this));
    this.addCommand({ id: "import-now", name: "Import now", callback: () => void this.runManually() });
    this.addCommand({
      id: "save-paper",
      name: "Save the paper of the current note",
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        const url = file && this.app.metadataCache.getFileCache(file)?.frontmatter?.url;
        if (!file || typeof url !== "string" || !url) return false;
        if (!checking) void this.savePaperOf(file, url);
        return true;
      },
    });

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
      papers: this.papers,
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
      new Notice(`Todoist Inbox: ${describe(result, true) || "nothing new."}`);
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
      const { notes, importError, papers } = result;
      // Being offline would otherwise raise the same notice at every interval.
      const isNewImportError = importError !== "" && importError !== this.lastAutoError;
      this.lastAutoError = importError;
      // Waiting for Calibre to be closed is worth saying once, not at every interval.
      const paperError = papers.errors.join(" ");
      const isNewError = paperError !== "" && paperError !== this.lastPaperError;
      this.lastPaperError = paperError;
      const { saved, addedToCalibre, openedInNotability, unavailable } = papers;
      const progress = (notes?.created ?? 0) + saved + addedToCalibre + openedInNotability + unavailable;
      if (progress > 0 || isNewError || isNewImportError) {
        new Notice(`Todoist Inbox: ${describe(result, isNewError)}`);
      }
    } catch (error) {
      console.error("Todoist Inbox: import failed", error);
      const message = errorMessage(error);
      if (message !== this.lastAutoError) new Notice(`Todoist Inbox: ${message}`);
      this.lastAutoError = message;
    }
  }

  private async run(token: string): Promise<RunResult> {
    this.running = true;
    this.lastRun = Date.now();
    try {
      let notes: ImportResult | null = null;
      let importError = "";
      try {
        notes = await this.importNotes(token);
      } catch (error) {
        console.error("Todoist Inbox: could not read the Inbox", error);
        importError = errorMessage(error);
      }
      // Without Todoist, saved PDFs can still go to Calibre and Notability. Downloads wait, as this computer may be
      // offline and a paper is given up after a few failed ones.
      return { notes, importError, papers: await this.exportPapers(notes === null) };
    } finally {
      this.running = false;
    }
  }

  private importNotes(token: string): Promise<ImportResult> {
    return importInbox({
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
      queuePaper: async (job) => {
        if (this.settings.pdfLocation !== "off") await this.queuePaper(job);
      },
      formatDate: (format) => now().format(format),
    });
  }

  private async savePaperOf(file: TFile, url: string): Promise<void> {
    if (this.settings.pdfLocation === "off") {
      new Notice("Todoist Inbox: choose a PDF location in the plugin settings first.");
      return;
    }
    const author: unknown = this.app.metadataCache.getFileCache(file)?.frontmatter?.author;
    try {
      await this.queuePaper({ url, title: file.basename, author: typeof author === "string" ? author : "" });
    } catch (error) {
      new Notice(`Todoist Inbox: ${errorMessage(error)}`);
      return;
    }
    if (this.running) {
      new Notice("Todoist Inbox: an import is running; the paper is saved with the next one.");
      return;
    }
    this.running = true;
    try {
      new Notice(`Todoist Inbox: ${describePapers(await this.exportPapers(), true)}`);
    } catch (error) {
      new Notice(`Todoist Inbox: ${errorMessage(error)}`);
    } finally {
      this.running = false;
    }
  }

  private async queuePaper(job: PaperJob): Promise<void> {
    if (this.papers.some((queued) => urlKey(queued.url) === urlKey(job.url))) return;
    this.papers.push(job);
    await this.saveState();
  }

  private async exportPapers(savedOnly = false): Promise<PaperResult> {
    const { pdfLocation, pdfOtherFolder, pdfFolder, addToCalibre, calibredbPath } = this.settings;
    // With saving turned off, papers already queued stay queued.
    const jobs = this.papers.filter((job) => pdfLocation !== "off" && (!savedOnly || job.pdfPath));
    return exportPapers(jobs, {
      get: httpGetWithin(DOWNLOAD_TIMEOUT_MS),
      prepareFolder: async () => prepareFolder(await findBaseFolder(pdfLocation, pdfOtherFolder), pdfFolder),
      savePdf: saveFile,
      pdfExists: fileExists,
      addToCalibre: addToCalibre ? (job, path) => runCalibre(calibredbPath, calibreArguments(job, path)) : null,
      openInNotability: this.settings.openInNotability ? (path) => openInNotability(path) : null,
      update: () => this.saveState(),
      remove: async (job) => {
        this.papers = this.papers.filter((queued) => queued !== job);
        await this.saveState();
      },
    });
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

const httpGetWithin = (timeoutMs: number): HttpGet => async (url, headers) => {
  let timer = 0;
  const timeout = new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => reject(new Error("The request timed out.")), timeoutMs);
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
const httpGet = httpGetWithin(REQUEST_TIMEOUT_MS);

function describe({ notes, importError, papers }: RunResult, withErrors: boolean): string {
  const done = [notes && describeNotes(notes), describePapers(papers, withErrors)].filter(Boolean).join(", ");
  return [importError, done].filter(Boolean).join(" ");
}

function describePapers(
  { saved, addedToCalibre, openedInNotability, waiting, unavailable, errors }: PaperResult,
  withErrors: boolean,
): string {
  const counts = [
    saved && `${saved} PDF${saved === 1 ? "" : "s"} saved`,
    addedToCalibre && `${addedToCalibre} added to Calibre`,
    openedInNotability && `${openedInNotability} opened in Notability`,
    waiting && `${waiting} paper${waiting === 1 ? "" : "s"} waiting`,
    unavailable && `${unavailable} without a downloadable PDF`,
  ].filter(Boolean);
  return [counts.join(", "), withErrors ? errors.join(" ") : ""].filter(Boolean).join(". ");
}

function describeNotes({ created, duplicates, postponed, failed }: ImportResult): string {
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
