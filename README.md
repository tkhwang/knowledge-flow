# Todoist Inbox

An Obsidian plugin that turns links captured in your Todoist Inbox into notes.

Share a paper, video or blog post to Todoist from your phone or Mac. The next time Obsidian is open,
the plugin creates one note per link in your inbox folder, ready to be filled in as you study.

## Behaviour

- **One-way and read-only.** Todoist is only ever read. Completing, editing or deleting tasks there is up
  to you and never affects a note.
- **Inbox only.** Other projects are not read. Tasks without a link are ignored.
- **One note per task, created once.** Notes are never overwritten. A note you move, rename or delete is
  not created again. A link that is already in the vault (`url` property) is skipped.
- **Metadata.** Title and author come from arXiv, YouTube or the page itself. `kind` is set to `paper`,
  `video`, `repo` or `article`. A GitHub repository is titled `owner/name`, with its description below. If the page cannot be read, the text of the task becomes the title.
- **Retries.** If a page is temporarily unreachable, its task is left for the next import. After three
  failed attempts the note is created anyway.
- **Memo.** Text you add to the task is kept under `## Todoist memo`.

If a task has several links, the first one becomes the note and the others go into the memo. A task that
is completed or moved out of the Inbox before Obsidian picks it up is not imported.

The plugin runs inside Obsidian: once when it opens, then every 5 minutes, or with the command
**Todoist Inbox: Import now**. Nothing runs while Obsidian is closed. It is desktop only; enable it on
one computer to avoid duplicates in a synced vault.

## Papers

The PDF of each new paper is saved as well, by default in `Papers` in your Dropbox. Choose another
**PDF location** (iCloud Drive, Google Drive or any folder) or turn it off in the settings. The **PDF folder**
is the folder inside the location. It stays the same when you change the
location; PDFs already saved are not moved. Cloud folders are found automatically on macOS only.
This covers arXiv, links that end in `.pdf`, and pages that name their PDF in a `citation_pdf_url` tag. Papers
without a freely available PDF still get their note.

With **Add to Calibre** on, each saved PDF is also added to your Calibre library with its title, authors and
the tag `paper`. Calibre does not allow this while it is open, so papers wait until it is closed.

Only papers imported while a location is set are saved. For an earlier one, open its note and run
**Todoist Inbox: Save the paper of the current note**.

## Install

Requires Obsidian 1.11.4 or later.

```sh
pnpm install
pnpm local <vault>
```

Enable **Todoist Inbox** under Settings → Community plugins, then choose or add your Todoist API token in
the plugin settings.

## Settings

| Setting | Default |
|---|---|
| Todoist API token | none; kept in Obsidian's secret storage, not in the vault |
| Note folder | `+` |
| Template | none; a built-in one is used |
| Import automatically | on |
| Interval in minutes | 5 |
| PDF location | Dropbox |
| PDF folder | `Papers`, inside the location |
| Add to Calibre | off |
| Path to calibredb | `/Applications/calibre.app/Contents/MacOS/calibredb` |

Templates can use `{{title}}`, `{{date}}`, `{{time}}` and formats such as `{{date:YYYY-MM-DD}}`. The
`author`, `url`, `kind` and `todoist_id` properties are filled in, or added if the template lacks them.

## Network use

The plugin contacts the Todoist API, and each captured link to read its title (through the arXiv API
or YouTube oEmbed for those sites). Unless saving PDFs is turned off, it also downloads the PDF of each paper. The token is sent only to Todoist.

## Development

```sh
pnpm dev    # rebuild on change
pnpm test
pnpm build  # type check and production bundle
```

### Trying it out

```sh
pnpm local          # build and install into ./test-vault, created on first use
pnpm local --reset  # also delete the imported notes, so the same tasks are imported again
```

The first time, choose "Open folder as vault" in Obsidian, select `test-vault`, trust the plugin and set
the API token in its settings. After each later build, run the command "Reload app without saving".
`test-vault` is ignored by git.

## Licence

[MIT](LICENSE)
