import { describe, expect, it } from "vitest";
import { importInbox, type ImportDependencies } from "../src/importer";
import { DEFAULT_TEMPLATE } from "../src/note";
import { fakeHttp, json, reply } from "./helpers";

const task = (id: string, content: string, description = "") => ({ id, content, description });

function setup(tasks: unknown[], overrides: Partial<ImportDependencies> = {}) {
  const http = fakeHttp({
    "https://api.todoist.com/api/v1/user": json({ inbox_project_id: "INBOX" }),
    "https://api.todoist.com/api/v1/tasks": json({ results: tasks, next_cursor: null }),
    "https://blog.com/": reply("<title>Post</title>"),
  });
  const notes: { name: string; content: string }[] = [];
  const processed = new Set<string>();
  const deps: ImportDependencies = {
    get: http.get,
    token: "t",
    isProcessed: (id) => processed.has(id),
    markProcessed: async (id) => void processed.add(id),
    findExisting: async () => ({ taskIds: new Set(), urlKeys: new Set() }),
    readTemplate: async () => DEFAULT_TEMPLATE,
    createNote: async (name, content) => void notes.push({ name, content }),
    formatDate: () => "2026-01-01",
    ...overrides,
  };
  return { deps, notes, processed, calls: http.calls };
}

it("imports only Inbox tasks that have a link", async () => {
  const { deps, notes, processed, calls } = setup([task("1", "우유 사기"), task("2", "https://blog.com/a", "꼭 읽기")]);
  expect(await importInbox(deps)).toEqual({ created: 1, duplicates: 0, failed: 0 });
  expect(notes[0]?.name).toBe("Post");
  expect(notes[0]?.content).toContain('todoist_id: "2"');
  expect(notes[0]?.content).toContain("## Todoist memo\n\n꼭 읽기");
  expect([...processed]).toEqual(["2"]);
  expect(calls[1]).toContain("project_id=INBOX");
});

it("does not recreate a note on the next run, even if it was deleted", async () => {
  const { deps, notes } = setup([task("2", "https://blog.com/a")]);
  await importInbox(deps);
  notes.length = 0;
  expect((await importInbox(deps)).created).toBe(0);
  expect(notes).toEqual([]);
});

it("skips links already in the vault or repeated in the Inbox", async () => {
  const { deps, notes } = setup(
    [task("1", "https://blog.com/a"), task("2", "https://blog.com/b"), task("3", "https://blog.com/b/"), task("4", "https://blog.com/c")],
    { findExisting: async () => ({ taskIds: new Set(["4"]), urlKeys: new Set(["blog.com/a"]) }) },
  );
  expect(await importInbox(deps)).toEqual({ created: 1, duplicates: 3, failed: 0 });
  expect(notes).toHaveLength(1);
});

it("falls back to the task's own text when the page cannot be read", async () => {
  const { deps, notes } = setup([task("1", "[좋은 글](https://gone.com/x)"), task("2", "https://gone.com/y")]);
  await importInbox(deps);
  expect(notes.map((note) => note.name)).toEqual(["좋은 글", "gone.com"]);
});

it("retries a task whose note could not be written, without blocking the others", async () => {
  let failures = 1;
  const { deps, processed } = setup([task("1", "https://blog.com/a"), task("2", "https://blog.com/b")], {
    createNote: async () => {
      if (failures-- > 0) throw new Error("disk");
    },
  });
  expect(await importInbox(deps)).toEqual({ created: 1, duplicates: 0, failed: 1 });
  expect([...processed]).toEqual(["2"]);
  expect((await importInbox(deps)).created).toBe(1);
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
  await importInbox(deps);
  expect(notes).toHaveLength(2);
});

it("stops when the token is rejected or the Inbox is unknown", async () => {
  await expect(importInbox(setup([], { get: async () => json({}, 401) }).deps)).rejects.toThrow(/API token/);
  await expect(importInbox(setup([], { get: async () => json({}) }).deps)).rejects.toThrow(/Inbox/);
});

describe("memo", () => {
  const memoFor = async (content: string) => {
    const { deps, notes } = setup([task("1", content)]);
    const page = reply("<title>GitHub - o/r: A tool that finds things quickly</title>");
    const base = deps.get;
    deps.get = async (url, headers) => (url.startsWith("https://github.com/") ? page : base(url, headers));
    await importInbox(deps);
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
