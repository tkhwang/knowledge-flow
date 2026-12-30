import type { HttpGet } from "./http";
import { extractLinks, urlKey } from "./links";
import { fetchMetadata, type Metadata } from "./metadata";
import { renderNote, toFileName } from "./note";
import { isPaper, type PaperJob } from "./papers";
import { fetchInboxTasks, type TodoistTask } from "./todoist";

/** After this many failed lookups the note is created without the page's title and author. */
const MAX_LOOKUPS = 3;

export interface ExistingNotes {
  taskIds: Set<string>;
  urlKeys: Set<string>;
}

export interface ImportDependencies {
  get: HttpGet;
  token: string;
  isProcessed(taskId: string): boolean;
  markProcessed(taskId: string): Promise<void>;
  /** Counts a failed lookup of the task's link and returns the total so far, across runs. */
  countFailedLookup(taskId: string): Promise<number>;
  /** Task IDs and links of notes already in the vault, wherever they were moved to. */
  findExisting(): Promise<ExistingNotes>;
  readTemplate(): Promise<string>;
  /** Creates a new note and never overwrites one. */
  createNote(fileName: string, content: string): Promise<void>;
  /** Called for each new note about a paper. */
  queuePaper(job: PaperJob): Promise<void>;
  formatDate(format: string): string;
}

export interface ImportResult {
  created: number;
  duplicates: number;
  /** Left for a later run because the page could not be reached for now. */
  postponed: number;
  failed: number;
}

export async function importInbox(deps: ImportDependencies): Promise<ImportResult> {
  const result: ImportResult = { created: 0, duplicates: 0, postponed: 0, failed: 0 };
  const tasks = await fetchInboxTasks(deps.get, deps.token);

  const candidates = tasks
    .filter((task) => !deps.isProcessed(task.id))
    .map((task) => ({ task, urls: extractLinks(`${task.content}\n${task.description}`).urls }))
    .filter(({ urls }) => urls.length > 0);
  if (candidates.length === 0) return result;

  const existing = await deps.findExisting();
  const template = await deps.readTemplate();

  for (const { task, urls } of candidates) {
    const url = urls[0] as string;
    try {
      if (existing.taskIds.has(task.id) || existing.urlKeys.has(urlKey(url))) {
        result.duplicates++;
      } else {
        const metadata = await fetchMetadata(deps.get, url);
        if (metadata.temporaryFailure && (await deps.countFailedLookup(task.id)) < MAX_LOOKUPS) {
          result.postponed++;
          continue;
        }
        await createFromTask(deps, task, url, metadata, template);
        existing.urlKeys.add(urlKey(url));
        result.created++;
      }
      // Recorded only after the note exists, so an interrupted import is retried.
      await deps.markProcessed(task.id);
    } catch (error) {
      result.failed++;
      console.error("Knowledge Flow: could not import task", task.id, error);
    }
  }
  return result;
}

async function createFromTask(
  deps: ImportDependencies,
  task: TodoistTask,
  url: string,
  metadata: Metadata,
  template: string,
): Promise<void> {
  const taskText = extractLinks(task.content).text;
  const title = metadata.title || taskText || new URL(url).hostname;
  const content = renderNote(template, {
    title,
    description: metadata.description,
    properties: { author: metadata.author, url, kind: metadata.kind, todoist_id: task.id },
    memo: buildMemo(task, taskText, metadata, url),
    formatDate: (format) => deps.formatDate(format),
  });
  await deps.createNote(toFileName(title), content);
  if (isPaper(metadata.kind, url)) await deps.queuePaper({ url, title, author: metadata.author });
}

/** Keeps what was typed into the task, minus what the note already shows. */
function buildMemo(task: TodoistTask, taskText: string, metadata: Metadata, url: string): string {
  const parts: string[] = [];
  // Without metadata the task text already became the note's title.
  if (taskText && metadata.title && !repeatsTitle(taskText, metadata)) parts.push(taskText);
  parts.push(...extractLinks(task.content).urls.filter((other) => other !== url));
  const description = task.description.trim();
  if (description && description !== url) parts.push(description);
  return parts.join("\n\n");
}

/**
 * Share sheets send the page title along with the link, sometimes cut short ("Some long ti…"), with the
 * site's name added ("Title - YouTube") or with a prefix ("[1706.03762] Title", "GitHub - owner/name").
 */
function repeatsTitle(text: string, { title, pageTitles }: Metadata): boolean {
  const normalize = (value: string): string => value.normalize("NFC").replace(/\s+/g, " ").trim();
  const withoutPrefix = (value: string): string => value.replace(/^(\[[^\]]*\d\]|GitHub -) /, "");

  const full = normalize(text);
  const cut = /(…|\.{3})$/.test(full) ? full.replace(/\s*(…|\.{3})$/, "") : null;
  return [title, ...pageTitles].map(normalize).some((known) =>
    [full, withoutPrefix(full)].some((shared) => {
      if (shared === known) return true;
      return shared.startsWith(known) && /^(:| [-|·–—:] )/.test(shared.slice(known.length));
    }) ||
    (cut !== null && [cut, withoutPrefix(cut)].some((shared) => shared !== "" && known.startsWith(shared))),
  );
}
