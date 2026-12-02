---
title: Customize
description: Choose themes and CSS snippets, and use and change shortcuts.
---

Each vault keeps its own look and shortcuts. On a Mac, read Cmd for Ctrl.

## Choose light or dark, and a theme

1. Press Ctrl+P and run **Appearance**.
2. Choose **As the system**, **Light** or **Dark**.
3. Under **Theme**, choose one. **Nether's own** is the default.

Changes show at once and are saved in the vault's
`.nether/appearance.json`. Without a vault open, Nether follows your
system.

Two themes are built in, each in light and dark:

- **Anime**: katakana and hiragana drift behind the app. It keeps drawing,
  so Nether's own theme uses less battery.
- **Pixel grid**: a grid whose cells light up around the pointer.

With reduced motion on, the effects stand still. They pause while the
window is hidden.

## Add a theme

A theme is a CSS file in the vault's `.nether/themes` folder. `Ocean.css`
is the theme **Ocean**.

1. Put the file in the folder.
2. In **Appearance**, click **Reload**.
3. Choose it under **Theme**. One theme applies at a time.

To install from the directory, choose **Browse the directory** at the
bottom of **Appearance**, then **Install**. Directory themes load nothing
from the web, and Nether refuses one that would. To list yours, follow
[`registry/README.md`](https://github.com/fzn0x/nether/blob/main/registry/README.md).

A theme sets design tokens, CSS custom properties on `:root`.
`:root[data-mode="dark"]` and `:root[data-mode="light"]` set one mode:

```css
:root {
  --accent: #2f6fd0;
}

:root[data-mode="dark"] {
  --bg: #0f1420;
  --text: #e6ebf5;
  --accent: #7fb0ff;
}
```

| Token | What it colors |
| --- | --- |
| `--bg` | The page behind everything |
| `--text` | Text |
| `--muted` | Quieter text, as hints, captions and the graph's dots |
| `--accent` | Links, the selection, buttons that act, and the open note in the graph |
| `--rule` | Lines and borders |
| `--panel-shadow` | The shadow under menus and dialogs |
| `--mark-bg` | Behind ==highlighted== text |
| `--sidebar-bg` | The sidebar; a shade off `--bg` unless set |
| `--hover`, `--pressed` | Behind a control under the pointer, and one pressed |
| `--code-keyword`, `--code-string`, `--code-number`, `--code-title`, `--code-type` | Highlighted code |

Class names may change between versions. The tokens are kept, and a
change to them is noted in the changelog.

## Add a CSS snippet

A snippet is a CSS file in `.nether/snippets`, for a small change such as
a wider page. Put the file there, click **Reload**, and tick it under
**CSS snippets**. Snippets apply after the theme, in the order you turned
them on. Click **Reload** after editing one.

## Resize the sidebar

Drag its edge. From the keyboard, Tab to the edge and press Left and
Right, or Home and End. Double-click the edge, or press Enter on it, for
the first width. The width is remembered on this device.

## Use the menus and command palette

The menus at the top of the sidebar hold every command with its shortcut:
**File**, **Note**, **View**, **Sync** and **Settings**. Templates,
appearance, shortcuts and plugins are tabs of one settings dialog, and Up
and Down move between them. Plugin commands follow a menu's own, or sit
in a **Plugins** menu. See [Plugin API](../plugins/). Tab reaches the
menus, Left and Right move between them, and Down, Enter or Space opens
one.

Press Ctrl+P for the command palette. Type part of a name, move with the
arrow keys, and press Enter. Note commands show once a note is open.

## Shortcuts

| Command | Shortcut |
| --- | --- |
| Open the command palette | Ctrl+P |
| Open a note by its name | Ctrl+O |
| Search the vault | Ctrl+Shift+F |
| New note | Ctrl+N |
| Open today's note | Ctrl+Shift+D |
| Show the note as Markdown or as blocks | Ctrl+/ |
| Rename the note | F2 |
| Export | Ctrl+Shift+E |
| Show the next tab | Ctrl+Tab |
| Show the previous tab | Ctrl+Shift+Tab |
| Close the tab | Ctrl+W |
| Open the graph | Ctrl+G |
| Templates and periodic notes settings | Ctrl+, |

Other commands have no shortcut until you give one. Ctrl+D duplicates a
block, and Ctrl+Shift+Up or Down moves it. In a PDF, Ctrl+F finds words
and Ctrl+Shift+H highlights them.

## Change a shortcut

1. Run **Keyboard shortcuts** from the command palette.
2. Click **Change** beside a command and press the keys. Escape stops
   listening. Backspace leaves the command with none.
3. Click **Save**.

A shortcut needs Ctrl, Alt or Cmd, or is a function key such as F2. Keys
another command had move to this one, and Nether says which lost them.
**Reset** restores a shortcut. They are kept in `.nether/hotkeys.json`.

## Good to know

- Themes and snippets style the app. Exported pages and PDFs keep
  Nether's look.
- A theme or snippet can load fonts and images from the web. Turn on only
  those you trust.
- Nether does not read Obsidian's themes and snippets.
- Nether's own colors meet WCAG 2.2 AA contrast. A theme's may not.
