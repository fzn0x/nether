---
title: Vaults and folders
description: Open a folder as a vault, organize notes in folders and pages, and restore deleted notes.
---

A vault is a folder of notes. Any folder works: an empty one, a folder of
Markdown files, or an Obsidian vault, which Nether opens as it is.

## Open a vault

Choose **Open a folder**. Nether remembers it under **Recent vaults**. From
a terminal, add a note by its path to open at it:

```sh
nether ~/Notes
nether ~/Notes Projects/Plan.md
```

Notes you change with another app show up within moments.

## Organize the sidebar

Choose a view above the notes:

- **Folders**: folders and notes, as a file manager shows them.
- **Pages**: notes inside notes, as in Notion.
- **List**: every note, with its folder.

The pages of `Projects.md` are the notes in the `Projects` folder, so the
views agree and other apps see ordinary folders.

- **New folder** icon, or **File**, **New folder**: write `/` between names
  to nest, as `Projects/Website`.
- **+** beside a folder: a note in it. **+** on a note in Pages: a page
  inside it.
- Drag a note or folder onto a folder or page to move it, or below the rows
  for the top. Pages, files and empty folders go along, and links are
  rewritten.

An empty folder exists on this device only. It reaches another device with
its first note.

| Key | Does |
| --- | --- |
| ↓ and ↑ | Next or previous row |
| → | Open a folder or page, or move into it |
| ← | Close it, or move to its parent |
| Enter | Open the note, or open or close the folder |
| Home and End | First or last row |
| Shift+F10, or the menu key | Open the menu |

## Use the menus

Right-click a folder for **New note here**, **New folder here** and
**Delete folder**. A folder with notes asks first, then moves them to the
trash. **Restore** in the notice returns them. A folder with hidden files,
such as `.obsidian`, stays with only those.

Right-click a note for:

- **Open**, **Open in new tab**, **Open to the right**.
- **Rename…**, **Make a copy** (as `Name 2`), **Move to…**. Links follow.
- **Merge into…**: its text goes after the other note's, properties join,
  links lead to the other, and it moves to the trash.
- **Add tags…**: kept in its `tags` property.
- **Bookmark** or **Remove bookmark**, **Copy link**, **Copy path**, **Copy
  full path**.
- **Open in default app**, **Show in system explorer**.
- **Export…**, **Version history**, **Move to trash**.

## Bookmark notes

Bookmarks show under **Bookmarks**, in the order you added them. Use
**Bookmark the note** in the command palette for the open note, or × to
remove one. They follow renames and moves, and stay grey while the note is
in the trash. They live in `.nether/bookmarks.json`, which Obsidian also
reads. Sync does not carry them yet.

## Use tabs and panes

Clicking a note replaces the one you were reading. Ctrl+click (Cmd+click on
a Mac) or a middle click opens a tab. **Open to the right** adds a second
pane with its own tabs. Tabs return when you reopen the vault.

| Key | Does |
| --- | --- |
| Ctrl+Tab and Ctrl+Shift+Tab | Next or previous tab (Control+Tab on a Mac) |
| Ctrl+W | Close the tab |
| ← and → on a tab | Tab before or after |
| Delete on a tab | Close it |

## Delete and restore notes

**Move to trash** at the top of a note moves it to `.trash`. The sidebar
offers **Restore**. The **Trash** tab lists deleted notes, latest first.

- **Restore** returns the same note, so links and history work. If another
  note took its place, it returns as `Plan 2`.
- **Delete for good** deletes the file after one more click. **Empty
  trash** does it for all.

Notes stay 30 days, or the days you set at the bottom of the Trash tab, then
are deleted a little after the vault next opens. Notes another app put in
`.trash` show too.

A synced vault follows the server's
[data policy](../admin/#data-policies): the Trash tab shows its days. On
legal hold there is no **Delete for good** or **Empty trash**, but
**Restore** works.

## See a note's history

Nether keeps a version before each spell of editing, and every ten minutes
during one, on this computer.

1. Run **Show the note's history** from the command palette.
2. Choose a version to see the changes from it to now, with a minus for
   removed lines and a plus for added ones.
3. Click **Restore this version**. The current note is kept as a version
   first. The restore syncs like any edit.

Versions last 30 days, or the days you set at the bottom of the history,
then are deleted when the vault next opens.

A [synced](../servers/) vault also shows the server's versions, marked by
where they are kept. The server's admin sets how long it keeps them. On an
encrypted workspace each computer keeps its own history.

## Good to know

- Nether adds `.nether/vault.json`, small settings files, and `.trash`. It
  never changes your notes' files.
- Files and folders starting with a dot, such as `.obsidian` or `.git`, are
  left out.
- Nether's index and versions live in its own data folder. Deleting the
  index loses only earlier versions on this computer.
