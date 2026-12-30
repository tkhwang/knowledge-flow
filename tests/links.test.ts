import { describe, expect, it } from "vitest";
import { detectKind, extractLinks, urlKey } from "../src/links";

describe("extractLinks", () => {
  it.each([
    ["우유 사기", [], "우유 사기"],
    ["읽기 https://a.com/x.", ["https://a.com/x"], "읽기 ."],
    ["[제목](https://a.com/x)", ["https://a.com/x"], "제목"],
    ["[https://a.com](https://a.com)", ["https://a.com"], ""],
    ["(https://en.wikipedia.org/wiki/A_(b))", ["https://en.wikipedia.org/wiki/A_(b)"], "()"],
    ["[w](https://en.wikipedia.org/wiki/A_(b))", ["https://en.wikipedia.org/wiki/A_(b)"], "w"],
    ["https://a.com [b](https://b.com) https://c.com", ["https://a.com", "https://b.com", "https://c.com"], "b"],
    ["https://", [], "https://"],
  ])("%s", (input, urls, text) => {
    expect(extractLinks(input)).toEqual({ urls, text });
  });
});

describe("urlKey", () => {
  it.each([
    ["https://arxiv.org/abs/1706.03762v7", "https://arxiv.org/pdf/1706.03762"],
    ["https://youtu.be/abc?si=1", "https://www.youtube.com/watch?v=abc&t=10"],
    ["https://github.com/O/R.git", "https://github.com/o/r?tab=readme-ov-file"],
    ["https://www.a.com/p/?utm_source=x#top", "http://a.com/p"],
  ])("treats %s and %s as the same link", (a, b) => expect(urlKey(a)).toBe(urlKey(b)));

  it("keeps different pages apart", () => {
    expect(urlKey("https://a.com/?id=1")).not.toBe(urlKey("https://a.com/?id=2"));
    expect(urlKey("https://a.com/#/one")).not.toBe(urlKey("https://a.com/#/two"));
  });
});

it("detects the kind from the host", () => {
  expect(detectKind(new URL("https://arxiv.org/abs/1"))).toBe("paper");
  expect(detectKind(new URL("https://m.youtube.com/watch?v=1"))).toBe("video");
  expect(detectKind(new URL("https://github.com/o/r"))).toBe("repo");
  expect(detectKind(new URL("https://github.com/o/r/issues/1"))).toBe("article");
  expect(detectKind(new URL("https://github.com/topics/mcp"))).toBe("article");
  expect(detectKind(new URL("https://notarxiv.org/abs/1"))).toBe("article");
});
