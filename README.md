**English** | [한국어](README.ko.md)

<p align="center">
  <img src="./assets/readme/workflow.svg" width="100%" alt="todo goes from Todoist to an Obsidian note; paper goes to an Obsidian note and a PDF, which can be used in Calibre and Notability">
</p>

# Knowledge Flow

## TL;DR

**A personal knowledge workflow: save a link once, and it ends up where you read and think.** Today it is an Obsidian plugin that takes links from your Todoist Inbox.

- **todo** (links to videos, blog posts and GitHub repositories): Todoist → Obsidian note
- **paper** (links to papers): Todoist → Obsidian note + PDF download → Calibre, Notability

Share a link to Todoist from your phone or Mac. While Obsidian is open, the plugin creates one note per link and fills in its title, author and kind. Tasks without a link are not imported.

Todoist is only ever read. The plugin never completes, edits or deletes a task.

## Install

Requires Obsidian 1.11.4 or later (desktop) and [pnpm](https://pnpm.io).

```sh
git clone https://github.com/tkhwang/knowledge-flow.git
cd knowledge-flow
pnpm install
pnpm local <path to your vault>
```

1. In Obsidian, enable **Knowledge Flow** under Settings → Community plugins.
2. Choose or add your Todoist API token in the plugin settings. You can find it in Todoist under Settings → Integrations → Developer.
3. Save a link to your Todoist Inbox and run the command **Knowledge Flow: Import now**.

After that, the plugin imports once when Obsidian opens and then every 5 minutes. If you sync your vault, enable it on one computer only to avoid duplicate notes.

### Upgrading from Todoist Inbox

This plugin used to be called Todoist Inbox (`todoist-inbox`). Its new ID makes it a separate plugin in Obsidian:

1. Turn **Todoist Inbox** off.
2. Run `pnpm local <path to your vault>`. It copies the settings and import history, so nothing is imported twice.
3. Reload Obsidian and enable **Knowledge Flow**. Hotkeys have to be assigned again.

## What the notes contain

| Link | `kind` | Filled in for you |
|---|---|---|
| Papers, such as arXiv | `paper` | Title and authors; the PDF is saved too |
| Videos, such as YouTube | `video` | Title and channel name |
| GitHub repositories | `repo` | `owner/name` and the repository description |
| Other pages | `article` | Title, and the author if the page names one |

- **Inbox only.** Other projects and tasks without a link are ignored. A task that is completed or moved out of the Inbox before the import is not imported either.
- **Created once.** Notes are never overwritten. A note you move, rename or delete is not created again, and a link already in the vault (`url` property) is skipped.
- **Your text is kept.** Text you add to the task goes under `## Todoist memo`. If a task has several links, the first becomes the note and the others go into the memo.
- **Failures are retried.** If a page is temporarily unreachable, the plugin tries again at the next import. After three failed attempts, it creates the note with the text of the task as its title.

## Paper PDFs

The PDF of each new paper is saved to the `Papers` folder in your Dropbox by default. In the settings you can switch to iCloud Drive, Google Drive or any other folder, or turn this off. PDFs already saved are not moved when you change the location. Cloud folders are found automatically on macOS only.

- **Supported links**: arXiv, links that end in `.pdf`, and pages that name their PDF in a `citation_pdf_url` tag. Papers without a free PDF still get a note.
- **Earlier papers**: only papers imported while a PDF location is set are saved automatically. For an earlier one, open its note and run **Knowledge Flow: Save the paper of the current note**.
- **Calibre**: with **Add to Calibre** on, each saved PDF is added to your Calibre library with its title, authors and the tag `paper`. While Calibre is open, papers wait until it is closed.
- **Notability** (macOS only): with **Open in Notability** on, each saved PDF is opened once in Notability, which comes to the front. Finish the import there if it asks. The plugin cannot tell whether the import was completed; to open a paper again, run **Save the paper of the current note**.

## Settings

| Setting | Default |
|---|---|
| Todoist API token | none |
| Note folder | `+` |
| Template | none (a built-in one is used) |
| Import automatically | on |
| Interval in minutes | 5 |
| PDF location | Dropbox |
| PDF folder | `Papers` (inside the PDF location) |
| Add to Calibre | off |
| Path to calibredb | `/Applications/calibre.app/Contents/MacOS/calibredb` |
| Open in Notability | off |

Templates can use `{{title}}`, `{{date}}`, `{{time}}` and formats such as `{{date:YYYY-MM-DD}}`. The `author`, `url`, `kind` and `todoist_id` properties are filled in, or added if the template lacks them.

## Network use and privacy

- The API token is kept in Obsidian's secret storage, not in the vault, and is sent only to Todoist.
- The plugin contacts the Todoist API and the links you save. It reads arXiv details through the arXiv API and YouTube details through oEmbed.
- Unless saving PDFs is turned off, it also downloads the PDF of each paper.

<details>
<summary><b>Development</b></summary>

```sh
pnpm dev            # rebuild on change
pnpm test
pnpm build          # type check and production bundle
pnpm local          # build and install into ./test-vault, created on first use
pnpm local --reset  # also delete the imported notes, so the same tasks are imported again
```

The first time, choose "Open folder as vault" in Obsidian, select `test-vault`, trust the plugin and set the API token in its settings. After each later build, run the command "Reload app without saving". `test-vault` is ignored by git.

Links come in through a source and go out through sinks:

```
src/
  sources/   # input: todoist
  sinks/     # output: obsidian, calibre, notability
  *.ts       # what lies between: links, metadata, notes, the paper queue
```

To add an input, implement `Source`; to add an app that takes PDFs, implement `PaperSink`. Then connect it in `main.ts` and `settings.ts`. Only those two files and `sinks/obsidian.ts` may import `obsidian`, so that the rest can run outside it later.

</details>

## Licence

[MIT](LICENSE)
