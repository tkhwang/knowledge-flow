import { execFile } from "node:child_process";
import type { PaperSink } from "./sink";

const OPEN_TIMEOUT_MS = 30_000;

/** Every delivery opens the PDF there again. */
export const notability: PaperSink = {
  id: "notability",
  done: "opened in Notability",
  deliver: (_, pdfPath) => openInNotability(pdfPath),
};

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
