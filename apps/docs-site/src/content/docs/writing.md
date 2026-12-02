---
title: Writing
description: Type Markdown or use the slash menu to make blocks, embed files, and edit the source.
---

Open a note and type. Nether saves as you go, to the note's Markdown file.

## Format as you type

Start a line with Markdown and it turns into that block:

| Type | To get |
| --- | --- |
| `# ` to `###### ` | A heading |
| `- ` or `* ` | A bulleted list |
| `1. ` | A numbered list |
| `[ ] ` or `[x] ` | A task |
| `> ` | A quote |
| ` ``` ` and a space, or ` ```ts ` | A code block |
| `---` | A divider |

Around words: `**bold**`, `*italic*`, `~~struck~~`, `==highlight==`,
`` `code` ``. In a list, Enter adds an item, Tab indents it, Shift+Tab
outdents it.

## Add any block

Type `/` to open the block menu. Keep typing to filter, as in `/todo`,
then press Enter. It lists text, headings, lists, tasks, quotes, callouts,
toggles, code, math, dividers, tables, columns, and what plugins add, such
as diagrams and [query blocks](../databases/#query-blocks). Escape keeps
the slash as text.

## Move and change blocks

Hover a block to show its handle on the left. Drag it to move the block,
or click it to turn the block into another type, move, duplicate or
delete it. On a phone, the bar above the keyboard does the same.

| Press | To |
| --- | --- |
| Ctrl+Shift+Up or Down | Move the block |
| Ctrl+D | Duplicate it |
| Ctrl+Alt+0 | Make it text |
| Ctrl+Alt+1 to 6 | Make it a heading |
| Ctrl+Shift+8, 7 or 9 | Make it a bulleted, numbered or task list |
| Ctrl+Shift+B | Make it a quote |
| Ctrl+Alt+C | Make it code |

On a Mac, use Cmd for Ctrl.

## Math, code and diagrams

- **Math**: LaTeX between `$` in a line, or between `$$` lines. Click it
  to edit.
- **Code**: pick the language in the block's corner for highlighting.
- **Diagrams**: a code block in `mermaid` draws the diagram below it.
  Diagrams that ask for the ELK layout are not supported.

## Images, files and links

Paste or drop files into a note. Nether saves them in the vault's
`attachments` folder and embeds them. It never overwrites a file: a second
`photo.png` becomes `photo 1.png`.

| Write | To show |
| --- | --- |
| `![[photo.png]]` | An image |
| `![[photo.png\|300]]` | An image 300 pixels wide |
| `![[paper.pdf#page=3]]` | A PDF, from page 3 |
| `![[talk.m4a]]`, `![[clip.mp4]]` | Audio or video |
| `![](https://example.com/photo.png)` | An image from the web |

A link finds its file the way Obsidian does, so `![[photo.png]]` works
from any note. Click a PDF to read and highlight it, see [PDFs](../pdfs/).

A web address alone on a line, as `<https://example.com>`, shows as a
card. Nether fetches nothing until you click **Show preview**.

## Edit the Markdown source

Press Ctrl+/ or click **Markdown source** above the note to edit the file
as text, frontmatter included. Press it again to go back. Nothing is lost
either way.

In source mode, Ctrl+F finds and replaces. Turn on **Vim keys** to edit
with Vim's modes.

## Capture on a phone

On Android and iOS, touch and hold Nether's icon:

- **Capture** opens a sheet to type a note and save it.
- **New note**, **Today's note** and **Search** open your vault there.

You can also share text, links, images or files to Nether from any app.
Each capture becomes a note in the vault's `Inbox` folder. Change the
folder in **Settings**, **Quick capture**.

## Your notes stay Markdown

Every note is a `.md` file with its properties as YAML frontmatter. Open
it in any app.

- Nether rewrites only the blocks you change, so Git diffs and other
  editors see only real edits.
- Every change is stored locally before it reaches the file, so a crash
  loses nothing.
- If another app edits a note, Nether merges both sets of changes. A
  paragraph both of you rewrote keeps both versions for you to choose.
- Use one sync tool per vault, Nether's or another, not both.
- Text in Arabic, Hebrew, Persian or Urdu reads right to left, paragraph
  by paragraph.

### Obsidian syntax

Nether reads what Obsidian writes:

| Write | To get |
| --- | --- |
| `[[Note]]`, `[[Note\|alias]]` | A link |
| `[[Note#Heading]]`, `[[Note#^id]]` | A link to a heading or a block |
| `![[Note]]` | The note shown in place |
| `#tag`, `#area/project` | A tag |
| `%%text%%` | A hidden comment |
| `> [!tip] Title` | A callout, folded with `[!tip]-` |
| ` ^id` at the end of a block | A block ID |

### Blocks Markdown has no syntax for

These are written so other apps still show their content:

- **Columns** use HTML comments, so other apps show them one after another:

  ```md
  <!-- columns -->
  <!-- column 60% -->
  The wide column.
  <!-- column 40% -->
  The narrow one.
  <!-- /columns -->
  ```

- **Toggles** use `<details>` and `<summary>`.
- **Underline** is `<u>text</u>`. A line break in a table cell is `<br>`.

Anything Nether does not know, such as footnotes, stays as written.
