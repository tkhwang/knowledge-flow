import { execFile } from "node:child_process";
import { expandHome } from "../desktop";
import { arxivId, parseUrl } from "../links";
import type { Paper, PaperSink } from "./sink";

const CALIBRE_TIMEOUT_MS = 120_000;

export function calibre(command: string): PaperSink {
  return {
    id: "calibre",
    done: "added to Calibre",
    deliver: (paper, pdfPath) => runCalibre(command, calibreArguments(paper, pdfPath)),
  };
}

/** Arguments for `calibredb add`. Adding the same paper again leaves the existing book as it is. */
export function calibreArguments(paper: Paper, pdfPath: string): string[] {
  const authors = paper.author
    .split(";")
    .map((name) => name.trim())
    .filter((name) => name && name !== "et al.")
    .join(" & ");
  const url = parseUrl(paper.url);
  const arxiv = url && arxivId(url);
  // "--name=value" keeps a title that starts with a dash from being read as an option.
  return [
    "add",
    "--automerge=ignore",
    `--title=${paper.title}`,
    ...(authors ? [`--authors=${authors}`] : []),
    ...(arxiv ? [`--identifier=arxiv:${arxiv}`] : []),
    "--tags=paper",
    pdfPath,
  ];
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
