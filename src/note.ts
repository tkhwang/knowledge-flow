export const DEFAULT_TEMPLATE = `---
created: {{date:YYYY-MM-DD}}
type: source
author:
url:
kind:
---
# {{title}}

## Summary

## Highlights

## My take
`;

const MAX_NAME_BYTES = 200;

/** Turns a title into a file name that is valid on every platform and safe inside a [[wikilink]]. */
export function toFileName(title: string): string {
  const name = title
    .normalize("NFC")
    .replace(/[\\/:*?"<>|#^[\]\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+/, "");

  const encoder = new TextEncoder();
  let result = "";
  let bytes = 0;
  for (const character of name) {
    bytes += encoder.encode(character).length;
    if (bytes > MAX_NAME_BYTES) break;
    result += character;
  }
  return result.replace(/[. ]+$/, "").trim() || "Untitled";
}

export interface NoteInput {
  title: string;
  /** Shown as a quote under the heading when not empty. */
  description: string;
  properties: Record<string, string>;
  memoHeading: string;
  memo: string;
  formatDate: (format: string) => string;
}

export function renderNote(template: string, input: NoteInput): string {
  const normalized = template.replace(/\r\n/g, "\n");
  const match = /^---\n([\s\S]*?\n)?---(?:\n|$)/.exec(normalized);
  const body = match ? normalized.slice(match[0].length) : normalized;

  let lines = (match?.[1] ?? "").split("\n").filter((line) => line !== "");
  lines = lines.map((line) => {
    const filled = fillDates(line, input);
    if (!filled.includes("{{title}}")) return filled;
    // A raw title may contain ":" or "#", which would break the YAML.
    const key = /^([^:]+):/.exec(filled)?.[1];
    return key ? `${key}: ${JSON.stringify(input.title)}` : filled;
  });
  for (const [key, value] of Object.entries(input.properties)) lines = setProperty(lines, key, value);

  const memo = input.memo ? `\n## ${input.memoHeading}\n\n${input.memo}\n` : "";
  const filledBody = addDescription(
    fillDates(body, input).replace(/\{\{title\}\}/g, () => input.title),
    input.description,
  );
  return `---\n${lines.join("\n")}\n---\n${filledBody.replace(/\n*$/, "\n")}${memo}`;
}

function addDescription(body: string, description: string): string {
  if (!description) return body;
  const quote = `> ${description}`;
  return /^# .*$/m.test(body)
    ? body.replace(/^# .*$/m, (heading) => `${heading}\n\n${quote}`)
    : `${quote}\n\n${body}`;
}

function fillDates(text: string, input: NoteInput): string {
  return text
    .replace(/\{\{date(?::([^}]+))?\}\}/g, (_, format?: string) => input.formatDate(format ?? "YYYY-MM-DD"))
    .replace(/\{\{time(?::([^}]+))?\}\}/g, (_, format?: string) => input.formatDate(format ?? "HH:mm"));
}

function setProperty(lines: string[], key: string, value: string): string[] {
  // JSON strings are valid YAML, so quoting this way is always safe.
  const line = `${key}: ${value === "" ? "" : JSON.stringify(value)}`.trimEnd();
  const start = lines.findIndex((existing) => existing.startsWith(`${key}:`));
  if (start === -1) return [...lines, line];
  let end = start + 1;
  while (end < lines.length && /^(\s|- )/.test(lines[end] ?? "")) end++;
  return [...lines.slice(0, start), line, ...lines.slice(end)];
}
