// Builds the plugin and installs it into a vault for trying it out by hand.
//
//   pnpm local                use ./test-vault, creating it if needed
//   pnpm local --reset        also delete the imported notes and forget imported tasks (test vault only)
//   pnpm local <vault path>   install into an existing vault; nothing else in it is touched
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const { id } = JSON.parse(readFileSync(join(root, "manifest.json"), "utf8"));
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { reset: { type: "boolean", default: false } },
});

// pnpm runs scripts from the repo root; INIT_CWD is where the user typed the command.
const target = positionals[0] ? resolve(process.env.INIT_CWD ?? process.cwd(), positionals[0]) : null;
const vault = target ?? join(root, "test-vault");
const pluginDir = join(vault, ".obsidian", "plugins", id);
// The plugin's ID before it was renamed.
const oldDataPath = join(vault, ".obsidian", "plugins", "todoist-inbox", "data.json");

if (target && values.reset) fail("--reset only works on the built-in test vault.");
if (target && !existsSync(join(target, ".obsidian"))) fail(`Not an Obsidian vault (no .obsidian folder): ${target}`);

execFileSync("pnpm", ["build"], { cwd: root, stdio: "inherit" });

mkdirSync(pluginDir, { recursive: true });
// Without its record of imported tasks, the plugin would create notes again that the user has deleted.
if (existsSync(oldDataPath) && !existsSync(join(pluginDir, "data.json"))) {
  copyFileSync(oldDataPath, join(pluginDir, "data.json"));
  console.log("\nCopied the settings and import history of Todoist Inbox. Turn that plugin off before enabling this one.");
}
if (!target) prepareTestVault();
for (const file of ["main.js", "manifest.json"]) copyFileSync(join(root, file), join(pluginDir, file));

console.log(`\nInstalled ${id} into ${vault}`);
console.log("If the vault is open in Obsidian, run the command \"Reload app without saving\" to load this build.");

function prepareTestVault() {
  if (values.reset) {
    // "Todoist Inbox" was the default folder for a while; test vaults from then still have it in their settings.
    for (const folder of ["+", "Todoist Inbox"]) rmSync(join(vault, folder), { recursive: true, force: true });
    const dataPath = join(pluginDir, "data.json");
    if (existsSync(dataPath)) {
      const data = JSON.parse(readFileSync(dataPath, "utf8"));
      writeFileSync(dataPath, JSON.stringify({ ...data, processedTaskIds: [], failedLookups: {}, papers: [] }, null, 2));
    }
  }
  mkdirSync(join(vault, "Templates"), { recursive: true });
  mkdirSync(join(vault, ".obsidian"), { recursive: true });
  writeIfMissing(join(vault, ".obsidian", "community-plugins.json"), JSON.stringify([id]));
  writeIfMissing(
    join(vault, "Templates", "Source.md"),
    `---
created: {{date:YYYY-MM-DD}}
type: source
author:
url:
kind: paper | book | article | repo | video | podcast | course
---
# {{title}}

## Summary

## Highlights

## My take
`,
  );
}

function writeIfMissing(path, content) {
  if (!existsSync(path)) writeFileSync(path, content);
}

function fail(message) {
  console.error(message);
  process.exit(1);
}
