---
title: Search, import and export
description: Find notes, bring in notes from other apps, and export them.
---

## Open a note by name

Press Ctrl+O (Cmd+O on a Mac) and type part of a name, an alias or a path,
as `projects/road`. With nothing typed, you see the notes you edited last.
Enter opens the highlighted note.

## Search the vault

Press Ctrl+Shift+F (Cmd+Shift+F on a Mac), or choose **Search** in the
sidebar. Nether finds notes whose title or text has every word, ignoring
case and accents. Title matches come first.

| Type | To find notes |
| --- | --- |
| `plan steps` | with both words |
| `"next steps"` | with the phrase, in that order |
| `plan -draft` | with plan but not draft; `-"a phrase"` works too |
| `tag:project` or `#project` | with the tag, or a tag under it such as `#project/nether` |
| `path:Projects` | in a folder, or whose path has that text |
| `prop:status=done` or `[status:done]` | whose property has that value |
| `prop:due` or `[due]` | that have the property |

Filters combine with words, and `-` excludes each one:
`plan tag:project -path:Archive`. Search works offline. With an AI provider
you can also search by meaning. See [AI](../ai/).

## Import notes

1. Run **Import…** from the command palette (Ctrl+P, or Cmd+P on macOS).
2. Choose what to import, then **Choose and import…**.
3. **Cancel** stops and keeps what is made. Click **Open** when it ends.

An import goes in a new folder named after the source, and never changes
what the vault has.

| Source | What you choose | What you get |
| --- | --- | --- |
| Obsidian vault or Markdown folder | The folder | Notes and other files as written, in the same folders. `.obsidian` and hidden files stay behind. |
| Notion | The ZIP from **Markdown & CSV** export, with subpages | A folder named **Notion**. |
| Logseq | The folder with `pages` and `journals` | A folder named after it. |
| Markdown files | One or more `.md` files | Notes in **Imported**, as written. |
| Web pages | One or more saved `.html` files | Notes in **Imported**, as Markdown. Styles and scripts stay behind. |
| CSV tables | One or more `.csv` files | A [database](../databases/) per file, a note per line. |

**Notion.** Pages keep their titles without Notion's IDs, with subpages in
the folder beside them. A title a file name cannot hold becomes an alias.
Databases become [databases](../databases/), and a row's numbers, dates,
checkboxes and web addresses are typed, with dates as `2026-10-30`. A
database's table shows the columns of the view you exported. Notion's
export holds no filters, sorts or other views, so add those in Nether.
Links become wiki links, and images become embeds. A link to a page the
export lacks stays as written, and the import counts them. Split ZIPs import as one.

**Logseq.** A page's `key:: value` lines become properties, with `tags` and
`alias` as lists. `area/project` becomes `pages/area/project.md`. A journal
is named by its date, with Logseq's title as an alias. Block IDs become
`^…`, `((…))` references become block links, and `{{embed …}}` becomes an
embed. `TODO` and `LATER` become open tasks, `DONE` a done one.

**CSV.** Each note is named by its first cell, and other columns become
properties. A column of only numbers, dates (`2026-11-15`), true or false
(also yes or no) or web addresses gets that type, and any other is text.
Names with `/` or `:` are shortened, with the full name as an alias.
Repeated names become `Name` and `Name 2`. Cells past the header get
columns named `Column 7` and so on, and the import says so.

## Export notes

1. Click **Export** at the top of a note.
2. Under **What to export**, choose the note, its folder with every note
   below it, or the whole vault.
3. Under **As**, choose Markdown files, web pages or a PDF. For a PDF,
   choose A4 or Letter.
4. Click **Export** and choose where to save.

**Cancel** stops and leaves nothing behind. **Show in folder** opens the
export. A database view exports as CSV from its toolbar. See
[Properties and databases](../databases/).

- **Markdown files, in a ZIP**: the notes as in the vault, with the files
  they show. A whole-vault export takes every file. When notes have
  [comments](../servers/), `.nether/comments.json` holds each thread, with
  the text, author and time.
- **Web pages, in a ZIP**: a page per note, an `index.html` listing them,
  and the files they show. Links lead to pages, or show as text when the note
  is outside the export. Pages follow the reader's light or dark setting.
  `%%comments%%` are left out.
- **A PDF**: every note in path order, each on a new page. Links between
  notes lead to the note's first page.

On Android and iOS an export goes to the share sheet. A PDF comes later.
**Send a copy**, in the Note menu and the command palette, sends the note's
Markdown as text and as a file.

When a server's admin keeps a workspace's notes by a
[data policy](../admin/#data-policies), the **Export** dialog and a
database's **Export CSV** offer nothing. Your device's Markdown files stay
yours.
