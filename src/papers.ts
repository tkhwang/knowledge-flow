import { decodeText, type HttpGet } from "./http";
import { arxivId, parseUrl, urlKey, type Kind } from "./links";
import { getOk, LookupError } from "./metadata";
import { toFileName } from "./note";

/** After this many failed downloads the paper is given up. */
const MAX_DOWNLOADS = 3;

/** A paper whose PDF still has to be saved or added to Calibre or Notability. Kept across restarts. */
export interface PaperJob {
  url: string;
  title: string;
  author: string;
  /** Set once the PDF is saved, so that a retry for an app does not download it again. */
  pdfPath?: string;
  /** Set once an app has the paper, so that waiting for the other one does not add it twice. */
  inCalibre?: boolean;
  inNotability?: boolean;
  failedDownloads?: number;
}

export interface PaperDependencies {
  get: HttpGet;
  /** Makes the folder PDFs go into ready. Done before a download, so that a bad folder does not repeat it. */
  prepareFolder(): Promise<string>;
  /** Saves a PDF without overwriting another file and returns its path. */
  savePdf(folder: string, fileName: string, body: ArrayBuffer): Promise<string>;
  pdfExists(path: string): Promise<boolean>;
  /** Null when Calibre is turned off. */
  addToCalibre: ((job: PaperJob, pdfPath: string) => Promise<void>) | null;
  /** Null when Notability is turned off. Every call opens the PDF there again. */
  openInNotability: ((pdfPath: string) => Promise<void>) | null;
  /** Records the progress of a job. */
  update(job: PaperJob): Promise<void>;
  /** Forgets a job that is done or given up. */
  remove(job: PaperJob): Promise<void>;
}

export interface PaperResult {
  saved: number;
  addedToCalibre: number;
  openedInNotability: number;
  /** Left for a later run. */
  waiting: number;
  /** Given up: there is no free PDF, or it could not be downloaded. */
  unavailable: number;
  /** What went wrong on this computer, e.g. a missing folder or Calibre being open. */
  errors: string[];
}

export function isPaper(kind: Kind, rawUrl: string): boolean {
  return kind === "paper" || /\.pdf$/i.test(parseUrl(rawUrl)?.pathname ?? "");
}

/**
 * Queues a paper unless it already is, and tells whether the queue changed. With `reopen`, for a paper the user
 * asks for, one that is still waiting for Calibre is opened in Notability again.
 */
export function enqueuePaper(jobs: PaperJob[], job: PaperJob, reopen = false): boolean {
  const queued = jobs.find(({ url }) => urlKey(url) === urlKey(job.url));
  if (!queued) {
    jobs.push(job);
    return true;
  }
  if (!reopen || !queued.inNotability) return false;
  queued.inNotability = false;
  return true;
}

export async function exportPapers(jobs: PaperJob[], deps: PaperDependencies): Promise<PaperResult> {
  const result: PaperResult = {
    saved: 0,
    addedToCalibre: 0,
    openedInNotability: 0,
    waiting: 0,
    unavailable: 0,
    errors: [],
  };
  const report = (error: unknown): void => {
    const message = error instanceof Error ? error.message : String(error);
    if (!result.errors.includes(message)) result.errors.push(message);
  };
  const wait = (error: unknown): void => {
    result.waiting++;
    report(error);
  };

  for (const job of jobs) {
    let path = job.pdfPath;
    if (!path || !(await deps.pdfExists(path))) {
      let folder: string;
      try {
        folder = await deps.prepareFolder();
      } catch (error) {
        wait(error);
        continue;
      }
      let pdf: ArrayBuffer;
      try {
        pdf = await downloadPdf(deps.get, job.url);
      } catch (error) {
        console.warn("Knowledge Flow: could not download the PDF", job.url, error);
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
        path = await deps.savePdf(folder, `${toFileName(job.title)}.pdf`, pdf);
      } catch (error) {
        wait(error);
        continue;
      }
      job.pdfPath = path;
      result.saved++;
      await deps.update(job);
    }
    // One app being unavailable does not hold up the other.
    if (deps.addToCalibre && !job.inCalibre) {
      try {
        await deps.addToCalibre(job, path);
        job.inCalibre = true;
        result.addedToCalibre++;
      } catch (error) {
        report(error);
      }
      if (job.inCalibre) await deps.update(job);
    }
    if (deps.openInNotability && !job.inNotability) {
      try {
        await deps.openInNotability(path);
        job.inNotability = true;
        result.openedInNotability++;
      } catch (error) {
        report(error);
      }
      if (job.inNotability) await deps.update(job);
    }
    // Read from the job, as the user may have asked for it to be opened again while its progress was being saved.
    const isWaiting = (deps.addToCalibre && !job.inCalibre) || (deps.openInNotability && !job.inNotability);
    if (isWaiting) result.waiting++;
    else await deps.remove(job);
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
