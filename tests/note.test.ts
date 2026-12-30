import { describe, expect, it } from "vitest";
import { renderNote, toFileName } from "../src/note";

describe("toFileName", () => {
  it.each([
    ['A: B / C? [x] #1 "q"', "A B C x 1 q"],
    ["..hidden", "hidden"],
    ["끝점...", "끝점"],
    ["???", "Untitled"],
  ])("%s", (title, name) => expect(toFileName(title)).toBe(name));

  it("limits the length in bytes without splitting a character", () => {
    const name = toFileName("한".repeat(200));
    expect(new TextEncoder().encode(name).length).toBeLessThanOrEqual(200);
    expect(name).toBe("한".repeat(66));
  });
});

const input = {
  title: "A $& B: C",
  description: "",
  properties: { author: 'X "Y"', url: "https://a.com", kind: "paper", todoist_id: "123" },
  memoHeading: "Todoist memo",
  memo: "",
  formatDate: (format: string) => `<${format}>`,
};

describe("renderNote", () => {
  it("fills the vault's Source template", () => {
    const template = "---\ncreated: {{date:YYYY-MM-DD}}\ntype: source\nauthor: \nurl: \nkind: book | article\n---\n# {{title}}\n\n## My take\n";
    expect(renderNote(template, input)).toBe(
      '---\ncreated: <YYYY-MM-DD>\ntype: source\nauthor: "X \\"Y\\""\nurl: "https://a.com"\nkind: "paper"\ntodoist_id: "123"\n---\n# A $& B: C\n\n## My take\n',
    );
  });

  it("puts the description under the heading", () => {
    const note = renderNote("# {{title}}\n\n## Summary\n", { ...input, description: "costs $1" });
    expect(note).toContain("# A $& B: C\n\n> costs $1\n\n## Summary\n");
  });

  it("adds properties to a template without any, quotes titles and replaces lists", () => {
    expect(renderNote("# {{title}}", input)).toMatch(/^---\nauthor: .*\n---\n# A \$& B: C\n$/s);
    const note = renderNote("---\ntitle: {{title}}\nauthor:\n  - old\ntags: a\n---\n", { ...input, memo: "why" });
    expect(note).toContain('title: "A $& B: C"\nauthor: "X \\"Y\\""\ntags: a\n');
    expect(note).toContain("## Todoist memo\n\nwhy\n");
  });
});
