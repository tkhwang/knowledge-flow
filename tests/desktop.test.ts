// @vitest-environment node
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { expandHome, runCalibre, saveFile } from "../src/desktop";

const bytes = (text: string): ArrayBuffer => new Uint8Array(new TextEncoder().encode(text)).buffer;

let root = "";
beforeEach(async () => void (root = await mkdtemp(join(tmpdir(), "todoist-inbox-"))));
afterEach(() => rm(root, { recursive: true }));

it("creates the folder, reuses the same file and never overwrites another", async () => {
  const folder = join(root, "Papers");
  expect(await saveFile(folder, "v1.5.pdf", bytes("a"))).toBe(join(folder, "v1.5.pdf"));
  expect(await saveFile(folder, "v1.5.pdf", bytes("a"))).toBe(join(folder, "v1.5.pdf"));
  expect(await saveFile(folder, "v1.5.pdf", bytes("b"))).toBe(join(folder, "v1.5 2.pdf"));
  expect(await readdir(folder)).toHaveLength(2);
});

it("does not create missing parent folders or accept a relative path", async () => {
  await expect(saveFile(join(root, "typo", "Papers"), "a.pdf", bytes("a"))).rejects.toThrow(/does not exist/);
  await expect(saveFile("Papers", "a.pdf", bytes("a"))).rejects.toThrow(/full path/);
});

it("expands the home folder only at the start", () => {
  expect(expandHome("~/Dropbox")).toBe(join(homedir(), "Dropbox"));
  expect(expandHome("/a/~/b")).toBe("/a/~/b");
});

it("explains why Calibre failed", async () => {
  const script = (code: string) => runCalibre(process.execPath, ["-e", code]);
  await expect(script("")).resolves.toBeUndefined();
  await expect(script("console.error('Another calibre program such as x is running.'); process.exit(1)")).rejects.toThrow(/Calibre is open/);
  await expect(script("console.error('first\\nbroken library'); process.exit(1)")).rejects.toThrow("calibredb failed: broken library");
  await expect(runCalibre(join(root, "none"), [])).rejects.toThrow(/not found/);
});
