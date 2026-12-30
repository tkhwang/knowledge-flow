// @vitest-environment node
import { mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { expandHome, findBaseFolder, runCalibre, saveFile } from "../src/desktop";

const bytes = (text: string): ArrayBuffer => new Uint8Array(new TextEncoder().encode(text)).buffer;

let root = "";
beforeEach(async () => void (root = await mkdtemp(join(tmpdir(), "todoist-inbox-"))));
afterEach(() => rm(root, { recursive: true }));

it("creates the folder, reuses the same file and never overwrites another", async () => {
  const folder = join(root, "Research", "Papers");
  const save = (text: string) => saveFile(root, "Research/Papers", "v1.5.pdf", bytes(text));
  expect(await save("a")).toBe(join(folder, "v1.5.pdf"));
  expect(await save("a")).toBe(join(folder, "v1.5.pdf"));
  expect(await save("b")).toBe(join(folder, "v1.5 2.pdf"));
  expect(await readdir(folder)).toHaveLength(2);
});

it("keeps the folder inside the base folder", async () => {
  for (const folder of ["../Papers", "a/../../b", "~/Papers"]) {
    await expect(saveFile(root, folder, "a.pdf", bytes("a"))).rejects.toThrow(/inside the chosen location/);
  }
  expect(await saveFile(root, "/Papers", "a.pdf", bytes("a"))).toBe(join(root, "Papers", "a.pdf"));
});

it("finds the folder of each cloud service", async () => {
  const cloud = join(root, "Library", "CloudStorage");
  const folders = {
    dropbox: join(cloud, "Dropbox"),
    icloud: join(root, "Library", "Mobile Documents", "com~apple~CloudDocs"),
    gdrive: join(cloud, "GoogleDrive-a@example.com", "내 드라이브"),
  };
  for (const [location, folder] of Object.entries(folders) as [keyof typeof folders, string][]) {
    await expect(findBaseFolder(location, "", root)).rejects.toThrow(/not found/);
    await mkdir(folder, { recursive: true });
    expect(await findBaseFolder(location, "", root)).toBe(folder);
  }
  await mkdir(join(cloud, "GoogleDrive-b@example.com", "My Drive"), { recursive: true });
  await expect(findBaseFolder("gdrive", "", root)).rejects.toThrow(/more than one/);
});

it("accepts only an existing full path as another base folder", async () => {
  expect(await findBaseFolder("other", root)).toBe(root);
  await expect(findBaseFolder("other", join(root, "typo"))).rejects.toThrow(/does not exist/);
  await expect(findBaseFolder("other", "Papers")).rejects.toThrow(/full path/);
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
