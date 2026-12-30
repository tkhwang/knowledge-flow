import { decodeText, type HttpGet } from "./http";
import { arxivId, parseUrl, type Kind } from "./links";
import { getOk, LookupError } from "./metadata";
import { toFileName } from "./note";

/** After this many failed downloads the paper is given up. */
const MAX_DOWNLOADS = 3;

/** A paper whose PDF still has to be saved or added to Calibre. Kept across restarts. */
export interface PaperJob {
  url: string;
  title: string;
  author: string;
  /** Set once the PDF is saved, so that a retry for Calibre does not download it again. */
  pdfPath?: string;
  failedDownloads?: number;
}

export interface PaperDependencies {
  get: HttpGet;
  /** Finds the folder PDFs go into. Asked before a download, so that a missing one does not repeat it. */
  findBaseFolder(): Promise<string>;
  /** Saves a PDF without overwriting another file and returns its path. */
  savePdf(baseFolder: string, fileName: string, body: ArrayBuffer): Promise<string>;
  pdfExists(path: string): Promise<boolean>;
  /** Null when Calibre is turned off. */
  addToCalibre: ((job: PaperJob, pdfPath: string) => Promise<void>) | null;
  /** Records the progress of a job. */
  update(job: PaperJob): Promise<void>;
  /** Forgets a job that is done or given up. */
  remove(job: PaperJob): Promise<void>;
}

export interface PaperResult {
  saved: number;
  addedToCalibre: number;
  /** Left for a later run. */
  waiting: number;
  /** Given up: there is no free PDF, or it could not be downloaded. */
  unavailable: number;
  /** Why jobs are waiting on this computer, e.g. a missing folder or Calibre being open. */
  errors: string[];
}

export function isPaper(kind: Kind, rawUrl: string): boolean {
  return kind === "paper" || /\.pdf$/i.test(parseUrl(rawUrl)?.pathname ?? "");
}

export async function exportPapers(jobs: PaperJob[], deps: PaperDependencies): Promise<PaperResult> {
  const result: PaperResult = { saved: 0, addedToCalibre: 0, waiting: 0, unavailable: 0, errors: [] };
  const wait = (error: unknown): void => {
    result.waiting++;
    const message = error instanceof Error ? error.message : String(error);
    if (!result.errors.includes(message)) result.errors.push(message);
  };

  for (const job of jobs) {
    let path = job.pdfPath;
    if (!path || !(await deps.pdfExists(path))) {
      let baseFolder: string;
      try {
        baseFolder = await deps.findBaseFolder();
      } catch (error) {
        wait(error);
        continue;
      }
      let pdf: ArrayBuffer;
      try {
        pdf = await downloadPdf(deps.get, job.url);
      } catch (error) {
        console.warn("Todoist Inbox: could not download the PDF", job.url, error);
        job.failedDownloads = (job.failedDownloads ?? 0) + 1;
        if (error instanceof LookupError && error.temporary && job.failedDownloads < MAX_DOWNLOADS) {
          result.waiting++;
          await deps.update(job);
        } else {
          result.unavailable++;
          await deps.remove(job);
        }
        continue;
      }
      try {
        path = await deps.savePdf(baseFolder, `${toFileName(job.title)}.pdf`, pdf);
      } catch (error) {
        wait(error);
        continue;
      }
      job.pdfPath = path;
      result.saved++;
      await deps.update(job);
    }
    if (deps.addToCalibre) {
      try {
        await deps.addToCalibre(job, path);
        result.addedToCalibre++;
      } catch (error) {
        wait(error);
        continue;
      }
    }
    await deps.remove(job);
  }
  return result;
}

/** Downloads the PDF behind a link: the link itself, or the one its page names for search engines. */
export async function downloadPdf(get: HttpGet, rawUrl: string): Promise<ArrayBuffer> {
  const url = parseUrl(rawUrl);
  if (!url) throw new LookupError("Not a link", false);
  const arxiv = arxivId(url);
  const response = await getOk(get, arxiv ? `https://arxiv.org/pdf/${arxiv}` : rawUrl);
  if (isPdf(response.body)) return response.body;

  if (!arxiv && /html/i.test(response.contentType)) {
    const page = new DOMParser().parseFromString(decodeText(response), "text/html");
    const link = page.querySelector('meta[name="citation_pdf_url"]')?.getAttribute("content")?.trim();
    const target = link ? resolveHttp(link, pageAddress(page, rawUrl)) : null;
    if (target) {
      const { body } = await getOk(get, target);
      if (isPdf(body)) return body;
    }
  }
  // Paywalls and bot checks answer with a page instead of the file.
  throw new LookupError("No PDF behind this link", false);
}

/**
 * The address of a page as the page itself gives it. Obsidian does not tell where a redirect, such as a DOI
 * link, ended up, and a relative link only works from there.
 */
function pageAddress(page: Document, requested: string): string {
  const addresses = [
    page.querySelector("base[href]")?.getAttribute("href"),
    page.querySelector('link[rel="canonical"]')?.getAttribute("href"),
    page.querySelector('meta[name="citation_abstract_html_url"]')?.getAttribute("content"),
    page.querySelector('meta[property="og:url"]')?.getAttribute("content"),
  ];
  return addresses.map((address) => address?.trim() ?? "").find((address) => /^https?:\/\//i.test(address)) ?? requested;
}

function resolveHttp(link: string, base: string): string | null {
  try {
    const url = new URL(link, base);
    return /^https?:$/.test(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

function isPdf(body: ArrayBuffer): boolean {
  // Some files have a few stray bytes before the header.
  return new TextDecoder("latin1").decode(body.slice(0, 1024)).includes("%PDF-");
}

/** Arguments for `calibredb add`. Adding the same paper again leaves the existing book as it is. */
export function calibreArguments(job: PaperJob, pdfPath: string): string[] {
  const authors = job.author
    .split(";")
    .map((name) => name.trim())
    .filter((name) => name && name !== "et al.")
    .join(" & ");
  const url = parseUrl(job.url);
  const arxiv = url && arxivId(url);
  // "--name=value" keeps a title that starts with a dash from being read as an option.
  return [
    "add",
    "--automerge=ignore",
    `--title=${job.title}`,
    ...(authors ? [`--authors=${authors}`] : []),
    ...(arxiv ? [`--identifier=arxiv:${arxiv}`] : []),
    "--tags=paper",
    pdfPath,
  ];
}
