---
title: Canvas
description: Arrange text, notes, images and links on an infinite board.
---

A canvas is a board holding cards and the arrows between them. Each one
is a `.canvas` file in your vault, in the open
[JSON Canvas](https://jsoncanvas.org) format, so Obsidian opens it too.

## Make and open a canvas

Choose **File**, then **New canvas**, or **New canvas here** in a folder's
menu. It starts empty, named "Untitled canvas".

Canvases show in the sidebar beside your notes, marked **canvas**. Click
one to open it. Ctrl or Cmd and a click, or a middle click, opens a new
tab. Right-click, or press Shift+F10, to move it to the trash.

## Add cards

- **Add text**, or a double-click on the board, makes a text card. Press
  Escape or Ctrl+Enter to finish. Text is Markdown, with `[[links]]`.
- **Add a note** puts a note's card on the board. Dragging a note or a
  canvas from the sidebar does the same.
- **Add a link** puts a web address on the board.
- **Add a group** draws a group around the selected cards. Rename it from
  its menu.
- Drop images onto the board. They go to the vault's `attachments`
  folder.

## Move, resize and connect

1. Click a card to select it. Shift and click selects more.
2. Drag to move. A group moves with its cards.
3. Drag the square at a corner to resize.
4. Drag from a dot on a card's side to another card to draw an arrow.

Right-click a card or arrow to edit, connect, label, color or remove it.
Delete removes the selection, and a removed card takes its arrows. **Undo**
and **Redo**, or Ctrl+Z and Ctrl+Shift+Z, step through changes. Nether
saves a moment after each change.

## Move around

Drag the background, drag with the middle button, or scroll. Hold Ctrl
and scroll, or pinch, to zoom. **Zoom in**, **Zoom out** and **Fit to
view** sit above the board.

## Use the keyboard

Tab reaches every card in reading order. On a card:

| Key | What it does |
| --- | --- |
| Arrow keys | Move it |
| Alt and an arrow key | Resize it |
| Enter | Write in a text card, open a note, or open a link |
| Delete | Remove it |
| Shift+F10, or the menu key | Open its menu, which also connects it |
| Escape | Select nothing |

After the cards, a list of connections names which card leads to which.
Enter on one opens its menu. Screen readers use the same order.

## Good to know

- A canvas changed on two devices at once keeps both, the second as a
  copy.
- If another app changes a canvas while you edit, its change is kept and
  your last one is not. Nether says so.
- Parts of a file Nether cannot read are left out, and the canvas is shown
  but not changed, so saving loses nothing.
