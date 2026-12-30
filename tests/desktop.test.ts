// @vitest-environment node
import { chmod, mkdir, mkdtemp, open, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { expandHome, findBaseFolder, prepareFolder, saveFile } from "../src/desktop";
import { runCalibre } from "../src/sinks/calibre";
import { openInNotability } from "../src/sinks/notability";

const bytes = (text: string): ArrayBuffer => new Uint8Array(new TextEncoder().encode(text)).buffer;

let root = "";
beforeEach(async () => void (root = await mkdtemp(join(tmpdir(), "knowledge-flow-"))));
afterEach(() => rm(root, { recursive: true }));

it("reuses the same file and never overwrites another", async () => {
  const folder = root;
  const save = (text: string) => saveFile(folder, "v1.5.pdf", bytes(text));
  expect(await save("a")).toBe(join(folder, "v1.5.pdf"));
  expect(await save("a")).toBe(join(folder, "v1.5.pdf"));
  expect(await save("b")).toBe(join(folder, "v1.5 2.pdf"));
  expect(await readdir(folder)).toHaveLength(2);
});

it("leaves no incomplete file behind, and keeps the files that were there", async () => {
  await writeFile(join(root, "a.pdf"), "other");
  const probe = await open(join(root, "a.pdf"));
  const handle = Object.getPrototypeOf(probe) as typeof probe;
  await probe.close();
  vi.spyOn(handle, "writeFile").mockImplementationOnce(async function (this: typeof probe) {
    await this.write("par");
    throw new Error("disk full");
  });
  await expect(saveFile(root, "a.pdf", bytes("whole"))).rejects.toThrow("disk full");
  expect(await readdir(root)).toEqual(["a.pdf"]);
  expect(await readFile(join(root, "a.pdf"), "utf8")).toBe("other");
  expect(await saveFile(root, "a.pdf", bytes("whole"))).toBe(join(root, "a 2.pdf"));
});

it("prepares a folder inside the base folder, or says why it cannot be used", async () => {
  for (const folder of ["../Papers", "a/../../b", "~/Papers"]) {
    await expect(prepareFolder(root, folder)).rejects.toThrow(/inside the chosen location/);
  }
  expect(await prepareFolder(root, "/Research/Papers")).toBe(join(root, "Research", "Papers"));
  expect(await prepareFolder(root, "Research/Papers")).toBe(join(root, "Research", "Papers"));
  await writeFile(join(root, "file"), "");
  await expect(prepareFolder(root, "file")).rejects.toThrow();
  await chmod(join(root, "Research"), 0o500);
  await expect(prepareFolder(root, "Research")).rejects.toThrow(/EACCES/);
  await chmod(join(root, "Research"), 0o700);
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

it("opens the PDF in Notability and explains why it failed", async () => {
  const command = join(root, "open");
  const run = async (script: string) => {
    await writeFile(command, `#!/bin/sh\n${script}\n`, { mode: 0o755 });
    return openInNotability("/p/a b.pdf", command);
  };
  await run(`printf '%s\\n' "$@" > "${join(root, "args")}"`);
  expect(await readFile(join(root, "args"), "utf8")).toBe("-b\ncom.gingerlabs.Notability\n/p/a b.pdf\n");
  await expect(run("echo 'no such app' >&2; exit 1")).rejects.toThrow("could not be opened: no such app");
  await expect(openInNotability("/p/a.pdf", join(root, "none"))).rejects.toThrow(/macOS only/);
});
