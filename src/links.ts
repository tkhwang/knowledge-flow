export type Kind = "paper" | "video" | "repo" | "article";

const MARKDOWN_LINK = /\[([^\]]*)\]\((https?:\/\/(?:[^\s()]|\([^\s()]*\))+)\)/gi;
const BARE_URL = /https?:\/\/[^\s<>"]+/gi;
const PAPER_HOSTS = ["arxiv.org", "openreview.net", "aclanthology.org", "doi.org", "biorxiv.org", "medrxiv.org"];
// First path segments on github.com that are site pages rather than accounts.
const GITHUB_PAGES = new Set([
  "about", "apps", "collections", "customer-stories", "enterprise", "features", "login", "marketplace",
  "orgs", "resources", "search", "security", "settings", "solutions", "sponsors", "stars", "topics", "trending", "users",
]);
const VIDEO_HOSTS = ["youtube.com", "youtu.be", "vimeo.com"];

export interface ExtractedLinks {
  urls: string[];
  /** The text with links removed; a Markdown link leaves its label behind. */
  text: string;
}

export function extractLinks(input: string): ExtractedLinks {
  const found: { index: number; url: string }[] = [];
  const add = (index: number, raw: string): void => {
    if (parseUrl(raw)) found.push({ index, url: raw });
  };

  // Labels are padded so that the offsets of later links keep their order.
  const withoutMarkdown = input.replace(MARKDOWN_LINK, (match, label: string, url: string, index: number) => {
    add(index, url);
    return (/^https?:\/\//i.test(label) ? "" : label).padEnd(match.length);
  });
  const text = withoutMarkdown.replace(BARE_URL, (raw: string, index: number) => {
    const url = trimTrailingPunctuation(raw);
    add(index, url);
    return raw.slice(url.length);
  });

  found.sort((a, b) => a.index - b.index);
  return { urls: [...new Set(found.map((f) => f.url))], text: text.replace(/\s+/g, " ").trim() };
}

function trimTrailingPunctuation(url: string): string {
  let result = url;
  for (;;) {
    const last = result.at(-1) ?? "";
    const unbalanced = last === ")" && result.split(")").length > result.split("(").length;
    if (!unbalanced && !/[.,;:!?\]}'"]/.test(last)) return result;
    result = result.slice(0, -1);
  }
}

export function parseUrl(raw: string): URL | null {
  try {
    return new URL(raw);
  } catch {
    return null;
  }
}

function hostMatches(host: string, domains: string[]): boolean {
  return domains.some((domain) => host === domain || host.endsWith(`.${domain}`));
}

export function detectKind(url: URL): Kind {
  if (githubRepo(url)) return "repo";
  if (hostMatches(url.hostname, PAPER_HOSTS)) return "paper";
  if (hostMatches(url.hostname, VIDEO_HOSTS)) return "video";
  return "article";
}

export interface GithubRepo {
  owner: string;
  name: string;
}

/** The repository whose front page this is; issues, files and other inner pages do not count. */
export function githubRepo(url: URL): GithubRepo | null {
  if (!/^(www\.)?github\.com$/.test(url.hostname)) return null;
  const [owner, name, ...rest] = url.pathname.split("/").filter(Boolean);
  if (!owner || !name || rest.length > 0 || GITHUB_PAGES.has(owner.toLowerCase())) return null;
  return { owner, name: name.replace(/\.git$/, "") };
}

/** The arXiv ID without its version, e.g. `1706.03762` or `cs/0112017`. */
export function arxivId(url: URL): string | null {
  if (!hostMatches(url.hostname, ["arxiv.org"])) return null;
  return /^\/(?:abs|pdf|html)\/((?:[a-z-]+(?:\.[a-z]{2})?\/\d{7})|\d{4}\.\d{4,5})/i.exec(url.pathname)?.[1] ?? null;
}

export function youtubeId(url: URL): string | null {
  if (hostMatches(url.hostname, ["youtu.be"])) return url.pathname.split("/")[1] || null;
  if (!hostMatches(url.hostname, ["youtube.com"])) return null;
  return url.searchParams.get("v") ?? /^\/(?:shorts|live|embed)\/([^/]+)/.exec(url.pathname)?.[1] ?? null;
}

/** A key under which different spellings of the same link compare equal. */
export function urlKey(raw: string): string {
  const url = parseUrl(raw);
  if (!url) return raw;
  const arxiv = arxivId(url);
  if (arxiv) return `arxiv:${arxiv}`;
  const youtube = youtubeId(url);
  if (youtube) return `youtube:${youtube}`;
  const repo = githubRepo(url);
  if (repo) return `github:${repo.owner}/${repo.name}`.toLowerCase();

  for (const name of [...url.searchParams.keys()]) {
    if (/^(utm_.*|fbclid|gclid)$/i.test(name)) url.searchParams.delete(name);
  }
  url.searchParams.sort();
  // "#/..." and "#!..." are routes in single-page sites, not positions on a page.
  const hash = /^#[/!]/.test(url.hash) ? url.hash : "";
  const host = url.host.replace(/^www\./, "");
  return `${host}${url.pathname.replace(/\/+$/, "")}${url.search}${hash}`;
}
