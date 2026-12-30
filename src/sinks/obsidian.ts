import { getFrontMatterInfo, normalizePath, parseYaml, TFile, type App } from "obsidian";
import { urlKey } from "../links";
import { DEFAULT_TEMPLATE } from "../note";
import type { ExistingNotes, NoteSink } from "./sink";

export function obsidianNotes(app: App, options: { folder: string; templatePath: string }): NoteSink {
  return {
    findExisting: (idProperty) => findExisting(app, idProperty),
    readTemplate: () => readTemplate(app, options.templatePath),
    createNote: (name, content) => createNote(app, options.folder, name, content),
  };
}

async function findExisting(app: App, idProperty: string): Promise<ExistingNotes> {
  const existing: ExistingNotes = { itemIds: new Set(), urlKeys: new Set() };
  for (const file of app.vault.getMarkdownFiles()) {
    const properties = await readProperties(app, file);
    if (properties?.[idProperty]) existing.itemIds.add(String(properties[idProperty]));
    if (typeof properties?.url === "string") existing.urlKeys.add(urlKey(properties.url));
  }
  return existing;
}

async function readProperties(app: App, file: TFile): Promise<Record<string, unknown> | null> {
  const cache = app.metadataCache.getFileCache(file);
  if (cache) return cache.frontmatter ?? null;
  // Right after startup some files may not be indexed yet.
  try {
    const info = getFrontMatterInfo(await app.vault.cachedRead(file));
    return info.exists ? (parseYaml(info.frontmatter) as Record<string, unknown> | null) : null;
  } catch {
    return null;
  }
}

async function readTemplate(app: App, templatePath: string): Promise<string> {
  const file = templatePath ? app.vault.getAbstractFileByPath(normalizePath(templatePath)) : null;
  return file instanceof TFile ? app.vault.read(file) : DEFAULT_TEMPLATE;
}

async function createNote(app: App, noteFolder: string, name: string, content: string): Promise<void> {
  const { vault } = app;
  const folder = normalizePath(noteFolder);
  if (folder !== "/" && !(await vault.adapter.exists(folder))) await vault.createFolder(folder);

  const pathFor = (suffix: string): string => normalizePath(`${folder}/${name}${suffix}.md`);
  let path = pathFor("");
  for (let n = 2; await vault.adapter.exists(path); n++) path = pathFor(` ${n}`);
  await vault.create(path, content);
}
