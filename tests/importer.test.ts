import { describe, expect, it } from "vitest";
import { importItems, type ImportDependencies } from "../src/importer";
import { DEFAULT_TEMPLATE } from "../src/note";
import type { PaperJob } from "../src/papers";
import { todoistInbox } from "../src/sources/todoist";
import { fakeHttp, json, reply } from "./helpers";

const task = (id: string, content: string, description = "") => ({ id, content, description });

function setup(tasks: unknown[], overrides: Partial<ImportDependencies> = {}) {
  const http = fakeHttp({
    "https://api.todoist.com/api/v1/user": json({ inbox_project_id: "INBOX" }),
    "https://api.todoist.com/api/v1/tasks": json({ results: tasks, next_cursor: null }),
    "https://blog.com/": reply("<title>Post</title>"),
  });
  const notes: { name: string; content: string }[] = [];
  const papers: PaperJob[] = [];
  const processed = new Set<string>();
  const lookups = new Map<string, number>();
  const deps: ImportDependencies = {
    get: http.get,
    // Tests replace deps.get, so it is looked up at each request.
    source: todoistInbox((url, headers) => deps.get(url, headers), "t"),
    isProcessed: (id) => processed.has(id),
    markProcessed: async (id) => void processed.add(id),
    countFailedLookup: async (id) => {
      lookups.set(id, (lookups.get(id) ?? 0) + 1);
      return lookups.get(id) as number;
    },
    findExisting: async () => ({ itemIds: new Set(), urlKeys: new Set() }),
    readTemplate: async () => DEFAULT_TEMPLATE,
    createNote: async (name, content) => void notes.push({ name, content }),
    queuePaper: async (job) => void papers.push(job),
    formatDate: () => "2026-01-01",
    ...overrides,
  };
  return { deps, notes, papers, processed, calls: http.calls };
}

it("imports only Inbox tasks that have a link", async () => {
  const { deps, notes, processed, calls } = setup([task("1", "우유 사기"), task("2", "https://blog.com/a", "꼭 읽기")]);
  expect(await importItems(deps)).toEqual({ created: 1, duplicates: 0, postponed: 0, failed: 0 });
  expect(notes[0]?.name).toBe("Post");
  expect(notes[0]?.content).toContain('todoist_id: "2"');
  expect(notes[0]?.content).toContain("## Todoist memo\n\n꼭 읽기");
  expect([...processed]).toEqual(["2"]);
  expect(calls[1]).toContain("project_id=INBOX");
});

it("queues papers and PDF links, but not other pages", async () => {
  const { deps, papers } = setup([
    task("1", "https://blog.com/a"),
    task("2", "[Some paper](https://arxiv.org/abs/1706.03762)"),
    task("3", "[Report](https://lab.org/files/Report.PDF)"),
  ]);
  await importItems(deps);
  expect(papers).toEqual([
    { url: "https://arxiv.org/abs/1706.03762", title: "Some paper", author: "" },
    { url: "https://lab.org/files/Report.PDF", title: "Report", author: "" },
  ]);
});

it("queues a page that names its PDF but has no citation title", async () => {
  const page = '<title>Our paper</title><meta name="citation_pdf_url" content="/x.pdf">';
  const { deps, papers } = setup([task("1", "https://lab.org/paper")]);
  const { get } = deps;
  await importItems({ ...deps, get: async (url) => (url === "https://lab.org/paper" ? reply(page) : get(url)) });
  expect(papers).toEqual([{ url: "https://lab.org/paper", title: "Our paper", author: "" }]);
});

it("does not recreate a note on the next run, even if it was deleted", async () => {
  const { deps, notes } = setup([task("2", "https://blog.com/a")]);
  await importItems(deps);
  notes.length = 0;
  expect((await importItems(deps)).created).toBe(0);
  expect(notes).toEqual([]);
});

it("skips links already in the vault or repeated in the Inbox", async () => {
  const { deps, notes } = setup(
    [task("1", "https://blog.com/a"), task("2", "https://blog.com/b"), task("3", "https://blog.com/b/"), task("4", "https://blog.com/c")],
    { findExisting: async () => ({ itemIds: new Set(["4"]), urlKeys: new Set(["blog.com/a"]) }) },
  );
  expect(await importItems(deps)).toEqual({ created: 1, duplicates: 3, postponed: 0, failed: 0 });
  expect(notes).toHaveLength(1);
});

it("falls back to the task's own text when the page cannot be read", async () => {
  const { deps, notes } = setup([task("1", "[좋은 글](https://gone.com/x)"), task("2", "https://gone.com/y")]);
  await importItems(deps);
  expect(notes.map((note) => note.name)).toEqual(["좋은 글", "gone.com"]);
});

describe("a page that is temporarily unreachable", () => {
  const setupOutage = (failures: number) => {
    const context = setup([task("1", "[공유 제목](https://blog.com/a)"), task("2", "https://ok.com/b")]);
    const base = context.deps.get;
    context.deps.get = async (url, headers) => {
      if (url.startsWith("https://ok.com/")) return reply("<title>Other</title>");
      if (url.startsWith("https://blog.com/") && failures-- > 0) return reply("", "text/html", 503);
      return base(url, headers);
    };
    return context;
  };

  it("is tried again on the next run, without blocking the others", async () => {
    const { deps, notes, processed } = setupOutage(1);
    expect(await importItems(deps)).toEqual({ created: 1, duplicates: 0, postponed: 1, failed: 0 });
    expect([...processed]).toEqual(["2"]);
    await importItems(deps);
    expect(notes.map((note) => note.name)).toEqual(["Other", "Post"]);
  });

  it("gets a note from the task's own text after three attempts", async () => {
    const { deps, notes } = setupOutage(Infinity);
    await importItems(deps);
    await importItems(deps);
    expect(notes).toHaveLength(1);
    expect((await importItems(deps)).created).toBe(1);
    expect(notes[1]?.name).toBe("공유 제목");
    expect(await importItems(deps)).toEqual({ created: 0, duplicates: 0, postponed: 0, failed: 0 });
  });
});

it("retries a task whose note could not be written, without blocking the others", async () => {
  let failures = 1;
  const { deps, processed } = setup([task("1", "https://blog.com/a"), task("2", "https://blog.com/b")], {
    createNote: async () => {
      if (failures-- > 0) throw new Error("disk");
    },
  });
  expect(await importItems(deps)).toEqual({ created: 1, duplicates: 0, postponed: 0, failed: 1 });
  expect([...processed]).toEqual(["2"]);
  expect((await importItems(deps)).created).toBe(1);
});

it("follows pagination", async () => {
  const { deps, notes } = setup([]);
  const base = deps.get;
  deps.get = async (url, headers) => {
    if (!url.includes("/v1/tasks")) return base(url, headers);
    return url.includes("cursor=next")
      ? json({ results: [task("2", "https://blog.com/b")], next_cursor: null })
      : json({ results: [task("1", "https://blog.com/a")], next_cursor: "next" });
  };
  await importItems(deps);
  expect(notes).toHaveLength(2);
});

it("stops when the token is rejected or the Inbox is unknown", async () => {
  await expect(importItems(setup([], { get: async () => json({}, 401) }).deps)).rejects.toThrow(/API token/);
  await expect(importItems(setup([], { get: async () => json({}) }).deps)).rejects.toThrow(/Inbox/);
});

describe("memo", () => {
  const memoFor = async (content: string) => {
    const { deps, notes } = setup([task("1", content)]);
    const page = reply("<title>GitHub - o/r: A tool that finds things quickly</title>");
    const base = deps.get;
    deps.get = async (url, headers) => (url.startsWith("https://github.com/") ? page : base(url, headers));
    await importItems(deps);
    return notes[0]?.content.split("## Todoist memo\n\n")[1]?.trim();
  };

  it.each([
    "GitHub - o/r: A tool that finds… https://github.com/o/r",
    "[GitHub - o/r: A tool that finds things quickly](https://github.com/o/r)",
    "o/r https://github.com/o/r",
    "Post - Blog https://blog.com/a",
    "[2401.1] Post https://blog.com/a",
  ])("leaves out a shared title: %s", async (content) => expect(await memoFor(content)).toBeUndefined());

  it.each([
    ["o/r 꼭 써보기 https://github.com/o/r", "o/r 꼭 써보기"],
    ["나중에… https://github.com/o/r", "나중에…"],
    ["Post 읽고 정리 https://blog.com/a", "Post 읽고 정리"],
  ])("keeps own words: %s", async (content, memo) => expect(await memoFor(content)).toBe(memo));
});

it("names the source's own property and memo in the note", async () => {
  const source = { name: "Mail", idProperty: "mail_id", fetchItems: async () => [task("7", "읽기 https://blog.com/a")] };
  const { deps, notes } = setup([], { source });
  await importItems(deps);
  expect(notes[0]?.content).toContain('mail_id: "7"');
  expect(notes[0]?.content).toContain("## Mail memo\n\n읽기");
});
