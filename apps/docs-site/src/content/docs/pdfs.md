---
title: PDFs
description: Read PDFs, highlight and comment on them, and link to highlights.
---

Nether opens the PDFs in your vault in their own tab. Highlights are
plain Markdown callouts in a note, which Obsidian opens too. The PDF is
never changed. PDFs work in the web app as well, offline once opened.

## Open a PDF

PDFs show in the sidebar beside your notes, marked **pdf**. Click one to
open it. Ctrl or Cmd and a click opens a new tab.

The toolbar has **Previous page**, **Next page**, a page number and zoom.
**Highlights** shows or hides the highlights list. **Outline** shows the
PDF's bookmarks in its place. Links in the PDF work as in a PDF reader,
and **Back** returns to where you followed one from.

## Highlight words

1. Select words on a page.
2. Choose **Highlight**, or press Ctrl+Shift+H (Cmd+Shift+H).

A highlight stays on one page. Pick its color beside **Highlight**:
yellow, red, blue or purple, the colors of the PDF++ plugin for Obsidian.

From the keyboard, press Ctrl+F in the PDF and type words. Enter goes to
the next match, Shift+Enter to the one before. Then press Ctrl+Shift+H.

## Highlight an area

For a figure, a table or a scanned page:

1. Choose **Area**. A box appears on the page.
2. Draw another by dragging, or move the box with the arrow keys and
   resize it with Shift and the arrow keys.
3. Choose **Highlight**, or press Enter on the box.

An area has no words, so its whole callout is the comment. Only Obsidian
opens it at its page.

## Manage highlights

The highlights list shows each highlight's page, color and words. Choose
one to show it on its page. Under each:

- **Comment**: write Markdown, then **Save** or press Ctrl+Enter.
- **Copy link**: copy a link to paste in another note.
- **Show in note**: open the note that keeps it.
- Choose another **color**.
- **Remove**: delete the highlight and its comment.

**Linked from notes** lists every link to a passage of the PDF, from any
note, with the words around it. That includes Obsidian's **Copy as quote**
and PDF++ quotes. Choose one to show its place, or **Show in note**.
Nether does not change them from the list. A link whose numbers no longer
fit the page is listed as not found.

## Where highlights are kept

The first highlight of `paper.pdf` starts a note beside it, "paper
highlights". Each highlight is added as a callout:

```markdown
> [!quote] [[paper.pdf#page=3&selection=4,0,5,20|paper, page 3]]
> The words highlighted, as the PDF has them.
>
> Your comment, in as many paragraphs as you like.

^k3x9q2ab
```

The link is the one Obsidian's **Copy link to selection** writes. A color
other than yellow adds `&color=red` to it. An area uses a box in the
PDF's units: `[[paper.pdf#page=3&rect=72,400,300,600|paper, page 3]]`.
The last line is the block ID.

You can edit, rename or move the note. Nether finds highlights by their
links in any note and adds new ones to the note that holds most. If the
PDF changed, a highlight is found again by its words. One whose words are
gone is listed as not found.

## Link to and embed a PDF

| Write | To get |
| --- | --- |
| `[[paper.pdf#page=3]]` | The PDF opened at page 3 |
| `[[paper highlights#^k3x9q2ab]]` | The PDF opened at that highlight |
| `![[paper.pdf]]` | The PDF in a box 480 pixels tall |
| `![[paper.pdf#page=3&height=300]]` | Page 3, in a box 300 pixels tall |
| `![[paper.pdf#page=3&selection=4,0,5,20]]` | Just that passage, in its color |
| `![[paper.pdf#page=3&rect=72,400,300,600]]` | Just that box |
| `![[paper highlights#^k3x9q2ab]]` | A highlight with its words and comment |

A passage link copied from Obsidian opens there in Nether. Add `&width=`
to a box embed to set its width. **Open** on an embed opens the PDF in a
tab. Editing an embedded highlight edits the original, as with a synced
block in [Links](../links/).

## Good to know

- PDF++ callouts, `> [!PDF|red]`, show in the editor as quotes.
- A PDF with a password does not open.
