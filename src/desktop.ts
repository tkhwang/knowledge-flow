import { execFile } from "node:child_process";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join, parse } from "node:path";

const CALIBRE_TIMEOUT_MS = 120_000;

export function expandHome(path: string): string {
  return path.replace(/^~(?=$|[\\/])/, () => homedir());
}

export async function fileExists(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

/** Saves a file under a free name. A file with the same content is reused rather than copied. */
export async function saveFile(folder: string, fileName: string, body: ArrayBuffer): Promise<string> {
  const target = expandHome(folder);
  if (!isAbsolute(target)) throw new Error(`The PDF folder must be a full path: ${folder}`);
  // Only the last level is created: a missing parent means a typo or a cloud folder that is not there.
  await mkdir(target).catch(async (error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") throw new Error(`The PDF folder does not exist: ${folder}`);
    if (error.code !== "EEXIST") throw error;
  });

  const bytes = new Uint8Array(body);
  const { name, ext } = parse(fileName);
  for (let n = 1; ; n++) {
    const path = join(target, n === 1 ? fileName : `${name} ${n}${ext}`);
    try {
      await writeFile(path, bytes, { flag: "wx" });
      return path;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      if ((await fileExists(path)) && (await readFile(path)).equals(bytes)) return path;
    }
  }
}

export function runCalibre(command: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(expandHome(command), args, { timeout: CALIBRE_TIMEOUT_MS }, (error, stdout, stderr) => {
      if (!error) return resolve();
      if (error.code === "ENOENT") return reject(new Error(`calibredb was not found: ${command}`));
      const output = `${stderr}\n${stdout}`.trim();
      if (/another calibre program/i.test(output)) {
        return reject(new Error("Calibre is open; papers are added once it is closed."));
      }
      reject(new Error(`calibredb failed: ${output.split("\n").at(-1) || error.message}`));
    });
  });
}
