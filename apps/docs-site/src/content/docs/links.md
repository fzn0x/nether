---
title: Links and the graph
description: Link notes with [[, embed them, see backlinks and tags, and open the graph.
---

Notes link with `[[`. Nether shows backlinks, outline and tags beside
each note, and draws all links as a graph.

## Write a link

Type `[[` outside code. Nether lists notes as you type. Pick one with
the arrow keys and Enter, or click it. Click a link to open it. A link to a
missing note makes it, in the folder the name gives.

| Write | Result |
| --- | --- |
| `[[Roadmap]]` | Link to a note. `[[Projects/Next steps]]` names a folder. |
| `[[Roadmap#` | Pick a heading. `[[#` lists the current note's. |
| `[[Roadmap#^` | Pick a block by its words. `[[#^` lists the current note's. |
| `[[Roadmap\|Plan]]` | Shows Plan, leads to Roadmap. |
| `![[Roadmap]]` | Embed the whole note. |
| `![[Roadmap#Next steps]]` | Embed a heading and what follows, up to the next heading as high or higher. |
| `![[Roadmap#^b1]]` | Embed one block, as a synced block. |

An embed goes alone on its line and follows the note as it changes.
Click its title to open the note. Embeds in an embed go one level deep.
An embed inside a line of text shows as written and counts as a
backlink.

A block with no ID gets one, written after it in the file as `^b1`, as
Obsidian writes IDs. A link to a PDF highlight, page or passage opens
the PDF there. See [PDFs](../pdfs/).

To give a note other names, add `aliases`. Then `[[Plan` suggests the
note and writes `[[Roadmap|Plan]]`.

```yaml
---
aliases: [Plan, The plan]
---
```

## Edit a synced block

A block embedded by its ID has a dashed line beside it. Edit it in any
note that embeds it: Nether writes the edit to the block's own note,
half a second after you stop typing and when you leave. To sync several
blocks, give a callout, quote or list item an ID and embed that. Embeds
of a heading, a note, or a block of the same note are read only.

## Backlinks and outline

Beside each note, the outline jumps to a heading, and backlinks list
the notes that link here with the text around each link.

**Unlinked mentions** lists notes that write this note's name or an
alias without linking it. **Link** turns a mention into `[[Roadmap]]`,
or `[[Roadmap|roadmap]]`. Whole words only, case aside, never inside
links, tags, paths, code, math, comments or HTML.

## Tags

**Tags** in the sidebar lists every tag, from `#tag` and `tags`
properties, with nested tags such as `#area/project` under theirs and a
count. Click a tag to list its notes, nested tags included.

## Rename a note

Click the note's name above it, change it, and press Enter. Escape
cancels. Nether rewrites every link to it, in text and properties.

- A wiki link uses the new name, or the path if another note has that
  name. It keeps heading, block and alias: `[[Plan#Goals|goals]]`
  becomes `[[Roadmap#Goals|goals]]`.
- A Markdown link such as `[the plan](Plan.md)` gets the new path.
- Links in code stay as they are.

A name cannot contain `\ / : * ? " < > | # ^ [ ]` or start with a dot.

## The graph

Run **Open the graph** in the command palette, or press Ctrl+G, Cmd+G on
macOS. Notes are dots and links are lines. **Back to** the note's name
returns. Dots grow with their links, and the note you came from has the
accent color. Point at a dot to see its links alone, click it to open
the note, scroll to zoom, drag to move.

**Every note** shows the vault. **The notes around** shows the note you
came from and notes up to one, two or three links away, set under
**Links away**.

Type in **Filter** to keep some notes. Only links between kept notes are
drawn. Around a note, that note always stays.

| Write | Keeps |
| --- | --- |
| `tag:project` | Notes with the tag or a tag below it |
| `path:Projects` | Path has the text |
| `prop:status` or `prop:status=active` | Has the property, or that value |
| `roadmap` | Word in name or path |
| `-tag:archive` | Notes without the tag |

Commands: **Find a note** (name, alias or path) centres the view, and
**Open** opens it. **Zoom in**, **Zoom out**, **Show all** and
**Arrange again** move the view or re-lay the notes.

## Good to know

- Links to files, to missing notes and within a note draw nothing.
- Links resolve as in Obsidian, by name or path, case aside. When names
  clash, Nether writes the shorter path, as `[[Archive/Roadmap]]`.
- A large vault shows link-reading progress below the list of notes.
- The graph needs WebGL and stays smooth at ten thousand notes.
