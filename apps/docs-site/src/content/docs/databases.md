---
title: Properties and databases
description: Give notes properties, then gather notes into databases with views, queries and buttons.
---

A property is a typed value on a note, such as a status or a due date.
A database is a note whose rows are notes that share properties. Both
live in your notes' files, so other apps read them.

## Add a property

Properties show above the note and are stored as YAML frontmatter:

```yaml
---
tags: [start, intro]
due: 2026-11-06
done: false
---
```

1. Click **Add a property** below the note's properties.
2. Type a name and press Enter.
3. Choose a type from the menu beside the name, then enter the value.

Click a name to rename it, the × to remove it. Drag the margin handle to
reorder, or Tab to it and press the up or down arrow. In source mode,
Ctrl+/, you edit the YAML yourself.

| Type | Edited as |
| --- | --- |
| Text, select, file | A line of text |
| Number, checkbox, URL | A number field, a checkbox, a web address |
| Date | A date picker; the file gets `2026-11-06` |
| Multi-select, relation, person | A list: Enter or a comma adds a value; × or Backspace in an empty field removes one |

A type holds for that name in every note, kept in
`.nether/properties.json`. A changed type keeps the value as near as it
goes. With no type chosen, the value decides: `true` is a checkbox, `2026-11-06` a date, `https://...` a URL,
`[[Note]]` a relation, a list a multi-select. Plugins can add types. See
[Plugin API](../plugins/).

## Make a database

1. Run **New database** from the command palette, Ctrl+P, Cmd+P on macOS.
2. Rename _Untitled database_ as you rename any note.
3. Open **Properties**. Add properties with a name and a type, and tick
   one to show its column. Types: text, number, checkbox, date, link,
   select, multi-select, person, file.
4. Click **New row** to add a row, a note. Click its name to open it.

Type in a cell to change a value. Escape restores it. A value typed in
a select becomes an option.

## Views

**Add a view** adds a tab. Each view keeps its own settings.

- **Sort**: click a column name. Once is lowest first, twice highest
  first, a third time clears it. Selects sort in option order. Rows with
  no value go last.
- **Filter**: keeps rows meeting all or any conditions, such as status
  _is_ Done, number _more than_ five, name _contains_ a word, value
  _is empty_.
- **Group by**: shows rows under each value, then rows with no value.
- **Layout**: shows rows another way.

| Layout | Shows |
| --- | --- |
| Board | A column per value of a select, multi-select, checkbox or person property, set under **Columns**. Drag a card or use **Move to** to change its value. **New in** a column adds a row with that value. |
| List | Each row's name with its visible properties |
| Gallery | A card per row with a **Cover**: the image a file property names, as `[[photo.png]]` or a web address |
| Calendar | A month from Monday, rows on their **Date**, or the day last edited. **+** on a day adds a row. Arrows and **Today** move. |
| Timeline | Six weeks, bars from **Date** to **End**, or one day without it. **Earlier** and **Later** move four weeks. |

Rows with no date list under a calendar or timeline. Layouts come from
the built-in **Database layouts** plugin. Without it, a view shows as a
table.

## Relations and rollups

To link two databases:

1. Add a property of type **Notes** and choose the **Database it links
   to**, which can be the same one.
2. Tick **Both ways** for a linking-back property, named as you choose.
3. Type a row's name in the cell to link it.

Links are stored as Obsidian writes them, `Client: ["[[Acme]]"]`, and
removing one removes it at the other end.

To work out a value from linked rows, such as a project's hours from its
tasks:

1. Add a property of type **Rollup**.
2. Choose the **Relation to roll up** and a **Property of the related
   rows**.
3. Choose what to **Calculate**: count of rows or values, sum, average,
   lowest or highest number, earliest or latest date.

For a **Formula** property, see [Formulas](../formulas/). Rollups and
formulas are worked out each time the database shows, never written to a
row's file, and left out of Obsidian's view. Filters, sorts and groups
use them.

## Assign work

A **person** property names who works on a row: `owner: [Ana, Ben]` or
`[[Ana]]`. Nether offers names already used in the vault.

1. Choose **Settings**, then **Your name…**, and enter your name.
2. Open the **Assigned** tab in the sidebar, or **View**, then **Show
   what is assigned to me**.

It lists rows naming you in every database, soonest date first. Notes
outside databases show under **Other notes** when the property is typed
person vault-wide. `Ana`, `ana` and `[[Ana]]` match. Your name stays on
this device.

## Triggers

A trigger sets a property when another becomes a value: when Status
becomes Done, set Completed to today.

1. Open **Triggers** in a view's toolbar.
2. Choose the property to watch and type the value.
3. Choose the property to set and its value.
4. Click **Add the trigger**.

In the value to set, type:

| You type | It is |
| --- | --- |
| `{{date}}` | Today, as `2026-11-06` |
| `{{time}}` | The time, as `14:30` |
| `{{date:dddd}}`, `{{title}}` | The day in that format; the row's name |
| Nothing | The property is cleared |
| `true`, `false` | A checkbox's value |

Variables fill as in [Templates](../templates/).

- It runs when the value changes in a cell, on a board move, in a new
  row, or in the row's properties. Saving Done over Done does not run
  it. For a multi-select it runs when the value is added.
- It runs once, on the device where you change the row. Changes made in
  another app or through the [REST API](../api/) run none.
- What a trigger sets runs no trigger, so rules never loop.
- A rule naming a deleted property does not run. **Triggers** lists it
  as not running, with **Remove**.

The built-in **Buttons and triggers** plugin runs them. With it off, in
the settings' Plugins tab, they are kept and do not run. They are stored
as `triggers` in the database's schema, with `when`, `is` and `set`.

## Query blocks

A query block shows notes found across the vault. It is a code block in
the language `base`, as Obsidian writes a base, so Obsidian shows the
same notes. It updates as notes change. Click a name to open a note. Type `/query` and press Enter for a block
showing the ten notes changed last, or ` ```base ` and a space for an
empty one.

````markdown
```base
filters:
  and:
    - file.inFolder("Projects")
    - status != "done"
formulas:
  total: price * count
views:
  - type: table
    name: Open projects
    order: [file.name, status, formula.total]
    sort:
      - property: due
        direction: ASC
```
````

`filters` is an expression of the [formula language](../formulas/), or
`and`, `or`, `not` with a list. Without it, a block finds every note.
Read a property as `status` or `note["Due date"]`. Examples:

| Write | Finds notes |
| --- | --- |
| `file.inFolder("Projects")` | In the folder or one in it |
| `file.hasTag("project")` | With `#project` or below it |
| `file.hasProperty("due")` | With the property, even empty |
| `status == "active"` | Whose `status` is `active` |
| `due < today()` | Whose date has passed |
| `file.mtime > now() - "1 week"` | Changed in the last week |

`formulas` names expressions per note, used in views as `formula.name`.
A failure shows **Error:** and why in the cell. `views` lists views as
tabs; with none, the block shows a table of names. A view has:

| Setting | Does |
| --- | --- |
| `type` | `table`, `list` or `cards`; others such as `map` show as a table |
| `name` | Tab name |
| `order` | Properties after each name: `status`, `note.status`, `formula.total`, `file.mtime` |
| `filters` | A filter that holds as well as the block's |
| `sort` | List of `property` and `direction` (`ASC`, `DESC`); no value goes last |
| `groupBy` | A `property` and `direction` |
| `limit` | Most notes shown |
| `image` | Cards: property naming the image, a vault file or web address |

`properties` renames columns: `note.status: {displayName: State}`. A
view shows a hundred notes, then a button adds a hundred.

Broken YAML says why in place of the notes. A filter that fails for one
note leaves it out. Obsidian functions Nether lacks, such as
`file.hasLink()`, `this`, `link()` and `filter()`, are errors.

## Buttons

A button runs actions when clicked. It is a code block in the language
`meta-bind-button`, as the Meta Bind plugin for Obsidian writes one, so
it works there too. Type `/button` and press Enter for a block that sets
the note's `status` to `Done`, then edit its code.

````markdown
```meta-bind-button
label: Mark done
style: primary
actions:
  - type: updateMetadata
    bindTarget: status
    evaluate: false
    value: Done
  - type: command
    command: dayNote
```
````

Keys: `label` (required, the text), `style` (`default`, `primary`,
`destructive` or `plain`), `tooltip`, `hidden: true` for no button, and
`id`, kept for Meta Bind inline buttons that Nether does not show yet.
`class`, `cssStyle` and `backgroundImage` are kept and unused. A button
has one `action` or an `actions` list run in order. A failure stops the
rest and shows why.

| Action `type` | Keys | Does |
| --- | --- | --- |
| `command` | `command` | Runs a command by ID. A plugin's is `plugin-id:command`. Obsidian's, such as `editor:toggle-bold`, are not Nether's. |
| `createNote` | `fileName`, `folderPath`, `openNote`, `openIfAlreadyExists` | Makes a note, in the vault top if no folder. A taken name is numbered, `Weekly sync 2`, unless `openIfAlreadyExists: true` opens the old one. Without `fileName`: `Untitled`. |
| `templaterCreateNote` | as above, plus `templateFile` | Same, from a template, such as `Templates/Meeting.md`. Variables fill as in [Templates](../templates/). Templater `<% %>` stays as text. |
| `updateMetadata` | `bindTarget`, `value`, `evaluate: false` | Sets a property. `status` is this note; `Projects/Alpha#status` another. `true`, `false`, `null` and numbers are themselves, else text. Nested properties and `memory^` are not read. |
| `open` | `link` | Opens `[[Weekly sync#Agenda]]` at its note, heading or block, or a web address in the browser |
| `sleep` | `ms` | Waits, at most ten seconds |

| Command ID | Command |
| --- | --- |
| `newNote`, `newDatabase`, `newCanvas` | New note, database, canvas |
| `dayNote`, `weekNote`, `monthNote` | Open today's, this week's, this month's note |
| `toggleSource` | Markdown or blocks |
| `bookmark`, `history` | Bookmark the note; show its history |
| `splitRight` | Open the note to the right |
| `switcher`, `search` | Open by name; search the vault |
| `openGraph`, `sync` | Open the graph; sync this vault |

A button that runs commands asks first. **Cancel** runs none of its
actions. After **Run**, this device does not ask again until the block
changes. A command from a plugin in the vault's folder asks every time.
Other actions run without asking.

A button with an action that runs JavaScript (`js`, `inlineJS`,
`updateMetadata` with `evaluate: true`), asks for `input`, runs a
Templater file, or changes the note's text (`replaceInNote`,
`replaceSelf`, `regexpReplaceInNote`, `insertIntoNote`) says so and runs
none. Code in a note never runs outside the plugin sandbox. See
[Plugin API](../plugins/).

With the built-in Buttons and triggers plugin off, a button shows as
its code. A property a button sets runs the [triggers](#triggers).

## Export a view as CSV

Click **Export CSV** in a view's toolbar and choose where to save. The
file has the filtered rows in order: names, then the view's properties.
Checkboxes are `true` or `false`, lists use commas, links are note names.
It is UTF-8 with the byte order mark Excel needs. To export everything,
make a view that shows every property.

## Good to know

- A database is a note whose frontmatter has a `database` property with
  its properties, views and triggers. Its rows are the notes in the
  folder beside it with its name. Notes in folders below a row are that
  row's pages, not rows. Two views need different names.
- Nether writes only the properties you change, keeping the rest of the
  frontmatter as it was. Edits from another app merge key by key.
  Frontmatter Nether cannot read, such as YAML with an error, is never
  rewritten. Fix it in source mode.
- Beside each database, `Projects.base` is an
  [Obsidian base](https://obsidian.md/help/bases), kept current and
  moved on rename. Obsidian shows boards as kanban, galleries as cards,
  and calendars and timelines as tables. Column, group, filter and view
  changes made there come back. Sorts, covers, limits, formulas, map
  views and filters using Obsidian functions such as `file.hasTag()`
  stay only in the base.
