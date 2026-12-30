import { expect, it } from "vitest";
import { fetchMetadata } from "../src/metadata";
import { fakeHttp, json, reply } from "./helpers";

it("reads arXiv papers from the entry, not the feed", async () => {
  const xml = `<?xml version='1.0'?><feed xmlns="http://www.w3.org/2005/Atom"><title>arXiv Query</title>
    <entry><title>Attention Is
      All You Need</title><author><name>A B</name></author><author><name>C D</name></author></entry></feed>`;
  const { get, calls } = fakeHttp({ "https://export.arxiv.org/": reply(xml, "application/atom+xml") });
  expect(await fetchMetadata(get, "https://arxiv.org/pdf/1706.03762v7")).toMatchObject({
    title: "Attention Is All You Need", author: "A B; C D", kind: "paper",
  });
  expect(calls[0]).toContain("id_list=1706.03762");
});

it("reads YouTube videos through oEmbed", async () => {
  const { get } = fakeHttp({ "https://www.youtube.com/oembed": json({ title: "T", author_name: "Ch" }) });
  expect(await fetchMetadata(get, "https://youtu.be/abc")).toMatchObject({ title: "T", author: "Ch", kind: "video" });
});

it("prefers og:title and decodes entities", async () => {
  const { get } = fakeHttp({
    "https://b.com": reply(`<title>x</title><meta property="og:title" content="A &amp; B"><meta name="author" content="Me">`),
  });
  expect(await fetchMetadata(get, "https://b.com/p")).toMatchObject({ title: "A & B", author: "Me", kind: "article" });
});

it("decodes EUC-KR pages", async () => {
  const bytes = new Uint8Array([...new TextEncoder().encode('<meta charset="euc-kr"><title>'), 0xb0, 0xa1, ...new TextEncoder().encode("</title>")]);
  const { get } = fakeHttp({ "https://old.kr": reply(bytes, "text/html") });
  expect((await fetchMetadata(get, "https://old.kr/")).title).toBe("가");
});

it("recognises a paper by its citation tags", async () => {
  const { get } = fakeHttp({
    "https://j.com": reply(`<meta name="citation_title" content="P"><meta name="citation_author" content="X, Y">`),
  });
  expect(await fetchMetadata(get, "https://j.com/1")).toMatchObject({ title: "P", author: "X, Y", kind: "paper" });
});

it("returns empty fields when the page is unavailable or not HTML", async () => {
  const { get } = fakeHttp({ "https://f.com": reply("%PDF", "application/pdf") });
  expect((await fetchMetadata(get, "https://f.com/a.pdf")).title).toBe("");
  expect((await fetchMetadata(get, "https://gone.com/")).title).toBe("");
});

it.each([
  [404, false],
  [403, false],
  [408, true],
  [429, true],
  [503, true],
])("tells a passing failure from a lasting one: HTTP %i", async (status, temporaryFailure) => {
  const { get } = fakeHttp({ "https://b.com": reply("", "text/html", status) });
  expect(await fetchMetadata(get, "https://b.com/p")).toMatchObject({ title: "", temporaryFailure });
});

it("treats a request without an answer as a passing failure", async () => {
  const get = async () => Promise.reject(new Error("The request timed out."));
  expect((await fetchMetadata(get, "https://b.com/p")).temporaryFailure).toBe(true);
});

it("ignores the title of a bot check", async () => {
  const { get } = fakeHttp({ "https://openreview.net": reply("<title>Verifying your browser | OpenReview</title>") });
  expect(await fetchMetadata(get, "https://openreview.net/forum?id=1")).toMatchObject({ title: "", author: "", kind: "paper" });
});

it("titles a GitHub repository by name and keeps its description apart", async () => {
  const { get } = fakeHttp({ "https://github.com": reply("<title>GitHub - o/r.js: Does: things</title>") });
  expect(await fetchMetadata(get, "https://github.com/o/r.js")).toMatchObject({
    title: "o/r.js", author: "o", kind: "repo", description: "Does: things",
  });
  expect(await fetchMetadata(fakeHttp({}).get, "https://github.com/o/r")).toMatchObject({
    title: "o/r", author: "o", kind: "repo", description: "",
  });
});
