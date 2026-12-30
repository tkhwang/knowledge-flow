import { execFile } from "node:child_process";
import { access, constants, mkdir, open, readdir, readFile, rm, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join, parse } from "node:path";

const CALIBRE_TIMEOUT_MS = 120_000;
const OPEN_TIMEOUT_MS = 30_000;

export function expandHome(path: string): string {
  return path.replace(/^~(?=$|[\\/])/, () => homedir());
}

export type PdfLocation = "off" | "dropbox" | "icloud" | "gdrive" | "other";

async function isFolder(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory();
  } catch {
    return false;
  }
}

/** Finds the folder a cloud service syncs on this Mac, or checks the user's own base folder. */
export async function findBaseFolder(location: PdfLocation, otherFolder: string, home = homedir()): Promise<string> {
  const cloudStorage = join(home, "Library", "CloudStorage");
  if (location === "other") {
    const folder = expandHome(otherFolder);
    if (!isAbsolute(folder)) throw new Error("The base folder must be a full path.");
    if (!(await isFolder(folder))) throw new Error(`The base folder does not exist: ${otherFolder}`);
    return folder;
  }
  if (location === "dropbox") {
    for (const folder of [join(cloudStorage, "Dropbox"), join(home, "Dropbox")]) {
      if (await isFolder(folder)) return folder;
    }
    throw new Error("The Dropbox folder was not found on this computer.");
  }
  if (location === "icloud") {
    const folder = join(home, "Library", "Mobile Documents", "com~apple~CloudDocs");
    if (await isFolder(folder)) return folder;
    throw new Error("iCloud Drive was not found on this computer.");
  }
  if (location === "gdrive") {
    // One folder per account, "GoogleDrive-<email>". The name of "My Drive" follows the system language.
    const accounts = (await readdir(cloudStorage).catch(() => [])).filter((name) => name.startsWith("GoogleDrive"));
    const found: string[] = [];
    for (const account of accounts) {
      for (const name of ["My Drive", "내 드라이브"]) {
        const folder = join(cloudStorage, account, name);
        if (await isFolder(folder)) {
          found.push(folder);
          break;
        }
      }
    }
    if (found.length > 1) throw new Error("There is more than one Google Drive account; choose Other and enter its folder.");
    if (found[0]) return found[0];
    throw new Error("Google Drive was not found on this computer.");
  }
  throw new Error("Saving PDFs is turned off.");
}

export async function fileExists(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

/** Creates a folder inside an existing base folder if needed, and checks that files can be saved there. */
export async function prepareFolder(base: string, folder: string): Promise<string> {
  if (/^~|(^|[\\/])\.\.([\\/]|$)/.test(folder)) {
    throw new Error(`The PDF folder must be inside the chosen location: ${folder}`);
  }
  const target = join(base, folder);
  await mkdir(target, { recursive: true });
  await access(target, constants.W_OK | constants.X_OK);
  return target;
}

/** Creates a file and never overwrites one. A file that could not be written in full is removed again. */
async function writeNewFile(path: string, bytes: Uint8Array): Promise<void> {
  const file = await open(path, "wx");
  try {
    try {
      await file.writeFile(bytes);
    } finally {
      await file.close();
    }
  } catch (error) {
    await rm(path, { force: true }).catch(() => {});
    throw error;
  }
}

/** Saves a file under a free name. A file with the same content is reused rather than copied. */
export async function saveFile(folder: string, fileName: string, body: ArrayBuffer): Promise<string> {
  const bytes = new Uint8Array(body);
  const { name, ext } = parse(fileName);
  for (let n = 1; ; n++) {
    const path = join(folder, n === 1 ? fileName : `${name} ${n}${ext}`);
    try {
      await writeNewFile(path, bytes);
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

/**
 * Opens a PDF in Notability, which has no command line tool. Succeeds once the app has been handed the file;
 * what happens in the app after that is not known.
 */
export function openInNotability(pdfPath: string, command = "/usr/bin/open"): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(command, ["-b", "com.gingerlabs.Notability", pdfPath], { timeout: OPEN_TIMEOUT_MS }, (error, _, stderr) => {
      if (!error) return resolve();
      if (error.code === "ENOENT") return reject(new Error("Opening papers in Notability works on macOS only."));
      reject(new Error(`Notability could not be opened: ${stderr.trim().split("\n").at(-1) || error.message}`));
    });
  });
}
