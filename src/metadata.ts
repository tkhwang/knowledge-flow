import { decodeText, type HttpGet, type HttpResponse } from "./http";
import { arxivId, detectKind, githubRepo, parseUrl, youtubeId, type Kind } from "./links";

export interface Metadata {
  title: string;
  author: string;
  kind: Kind;
  /** A one-line summary shown under the title; only repositories have one. */
  description: string;
  /** The titles as the page itself spells them, to recognise them in a shared task. */
  pageTitles: string[];
  /** The lookup failed for a reason that may pass, such as a timeout or a rate limit. */
  temporaryFailure: boolean;
}

export class LookupError extends Error {
  constructor(
    message: string,
    readonly temporary: boolean,
  ) {
    super(message);
  }
}

/** Titles of bot checks and error pages, which say nothing about the link itself. */
const BLOCKED_TITLE = /^(verifying your browser|just a moment|attention required|access denied|are you a robot)/i;

/** Looks up a link's title and author. Never throws: an unreachable page yields empty fields. */
export async function fetchMetadata(get: HttpGet, rawUrl: string): Promise<Metadata> {
  const url = parseUrl(rawUrl);
  const empty: Metadata = {
    title: "",
    author: "",
    kind: url ? detectKind(url) : "article",
    description: "",
    pageTitles: [],
    temporaryFailure: false,
  };
  if (!url) return empty;

  // A repository's name and owner are in the link, so they survive a failed request.
  const repo = githubRepo(url);
  if (repo) {
    empty.title = `${repo.owner}/${repo.name}`;
    empty.author = repo.owner;
  }
  try {
    const arxiv = arxivId(url);
    if (arxiv) return { ...empty, ...(await fromArxiv(get, arxiv)) };
    if (youtubeId(url)) return { ...empty, ...(await fromYoutube(get, rawUrl)) };
    const page = await fromPage(get, url);
    if (!repo) return { ...empty, ...page };
    const pageTitles = page.pageTitles ?? [];
    return { ...empty, pageTitles, description: repoDescription(pageTitles) };
  } catch (error) {
    console.warn("Knowledge Flow: could not read link metadata", rawUrl, error);
    return { ...empty, temporaryFailure: error instanceof LookupError && error.temporary };
  }
}

export async function getOk(get: HttpGet, url: string): Promise<HttpResponse> {
  let response: HttpResponse;
  try {
    response = await get(url);
  } catch (error) {
    // No answer at all: a timeout, a lost connection or an unknown host.
    throw new LookupError(error instanceof Error ? error.message : String(error), true);
  }
  const { status } = response;
  if (status !== 200) throw new LookupError(`HTTP ${status}`, status === 408 || status === 429 || status >= 500);
  return response;
}

async function getText(get: HttpGet, url: string): Promise<string> {
  return decodeText(await getOk(get, url));
}

async function fromArxiv(get: HttpGet, id: string): Promise<Partial<Metadata>> {
  const xml = await getText(get, `https://export.arxiv.org/api/query?id_list=${encodeURIComponent(id)}`);
  const entry = new DOMParser().parseFromString(xml, "text/xml").querySelector("entry");
  if (!entry) return {};
  return {
    title: clean(entry.querySelector("title")?.textContent),
    author: joinAuthors([...entry.querySelectorAll("author name")].map((name) => clean(name.textContent))),
  };
}

async function fromYoutube(get: HttpGet, url: string): Promise<Partial<Metadata>> {
  const query = new URLSearchParams({ format: "json", url });
  const data = JSON.parse(await getText(get, `https://www.youtube.com/oembed?${query}`)) as {
    title?: string;
    author_name?: string;
  };
  return { title: clean(data.title), author: clean(data.author_name) };
}

async function fromPage(get: HttpGet, url: URL): Promise<Partial<Metadata>> {
  const target = new URL(url);
  // The desktop Naver blog page is only a frame around the post.
  if (target.hostname === "blog.naver.com") target.hostname = "m.blog.naver.com";

  const response = await getOk(get, target.href);
  if (!/html/i.test(response.contentType)) return {};

  const page = new DOMParser().parseFromString(decodeText(response), "text/html");
  const meta = (name: string): string[] =>
    [...page.querySelectorAll(`meta[name="${name}"], meta[property="${name}"]`)]
      .map((element) => clean(element.getAttribute("content")))
      .filter(Boolean);

  const citationTitle = meta("citation_title")[0];
  const pageTitles = [meta("og:title")[0] ?? "", clean(page.querySelector("title")?.textContent)].filter(Boolean);
  const title = citationTitle || pageTitles[0] || "";
  if (BLOCKED_TITLE.test(title)) return {};
  return {
    title,
    pageTitles,
    author: joinAuthors(citationTitle ? meta("citation_author") : meta("author").slice(0, 1)),
    ...(citationTitle || meta("citation_pdf_url").length > 0 ? { kind: "paper" as const } : {}),
  };
}

/** GitHub titles read "GitHub - owner/name: description"; the description is optional. */
function repoDescription(pageTitles: string[]): string {
  for (const title of pageTitles) {
    const description = /^(?:GitHub - )?[^\s/]+\/[^\s:]+: (.+)$/.exec(title)?.[1];
    if (description) return description;
  }
  return "";
}

function joinAuthors(names: string[]): string {
  return names.length > 5 ? `${names.slice(0, 5).join("; ")}; et al.` : names.join("; ");
}

function clean(value: string | null | undefined): string {
  return (value ?? "").replace(/\s+/g, " ").trim();
}
