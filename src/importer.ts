import type { HttpGet } from "./http";
import { extractLinks, urlKey } from "./links";
import { fetchMetadata, type Metadata } from "./metadata";
import { renderNote, toFileName } from "./note";
import { isPaper, type PaperJob } from "./papers";
import type { NoteSink } from "./sinks/sink";
import type { Source, SourceItem } from "./sources/source";

/** After this many failed lookups the note is created without the page's title and author. */
const MAX_LOOKUPS = 3;

export interface ImportDependencies extends NoteSink {
  get: HttpGet;
  source: Source;
  isProcessed(itemId: string): boolean;
  markProcessed(itemId: string): Promise<void>;
  /** Counts a failed lookup of the item's link and returns the total so far, across runs. */
  countFailedLookup(itemId: string): Promise<number>;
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

export async function importItems(deps: ImportDependencies): Promise<ImportResult> {
  const result: ImportResult = { created: 0, duplicates: 0, postponed: 0, failed: 0 };
  const items = await deps.source.fetchItems();

  const candidates = items
    .filter((item) => !deps.isProcessed(item.id))
    .map((item) => ({ item, urls: extractLinks(`${item.content}\n${item.description}`).urls }))
    .filter(({ urls }) => urls.length > 0);
  if (candidates.length === 0) return result;

  const existing = await deps.findExisting(deps.source.idProperty);
  const template = await deps.readTemplate();

  for (const { item, urls } of candidates) {
    const url = urls[0] as string;
    try {
      if (existing.itemIds.has(item.id) || existing.urlKeys.has(urlKey(url))) {
        result.duplicates++;
      } else {
        const metadata = await fetchMetadata(deps.get, url);
        if (metadata.temporaryFailure && (await deps.countFailedLookup(item.id)) < MAX_LOOKUPS) {
          result.postponed++;
          continue;
        }
        await createFromItem(deps, item, url, metadata, template);
        existing.urlKeys.add(urlKey(url));
        result.created++;
      }
      // Recorded only after the note exists, so an interrupted import is retried.
      await deps.markProcessed(item.id);
    } catch (error) {
      result.failed++;
      console.error("Knowledge Flow: could not import item", item.id, error);
    }
  }
  return result;
}

async function createFromItem(
  deps: ImportDependencies,
  item: SourceItem,
  url: string,
  metadata: Metadata,
  template: string,
): Promise<void> {
  const itemText = extractLinks(item.content).text;
  const title = metadata.title || itemText || new URL(url).hostname;
  const content = renderNote(template, {
    title,
    description: metadata.description,
    properties: { author: metadata.author, url, kind: metadata.kind, [deps.source.idProperty]: item.id },
    memoHeading: `${deps.source.name} memo`,
    memo: buildMemo(item, itemText, metadata, url),
    formatDate: (format) => deps.formatDate(format),
  });
  await deps.createNote(toFileName(title), content);
  if (isPaper(metadata.kind, url)) await deps.queuePaper({ url, title, author: metadata.author });
}

/** Keeps what was typed into the item, minus what the note already shows. */
function buildMemo(item: SourceItem, itemText: string, metadata: Metadata, url: string): string {
  const parts: string[] = [];
  // Without metadata the item's text already became the note's title.
  if (itemText && metadata.title && !repeatsTitle(itemText, metadata)) parts.push(itemText);
  parts.push(...extractLinks(item.content).urls.filter((other) => other !== url));
  const description = item.description.trim();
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
