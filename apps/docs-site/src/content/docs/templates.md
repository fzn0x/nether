---
title: Templates and daily notes
description: Start notes from templates, and make daily, weekly and monthly notes.
---

A template is a note that new notes start from. Any note can be one. Notes
in the vault's `Templates` folder list first.

## Make a note from a template

1. Press Ctrl+N (Cmd+N on a Mac), or click **New note**.
2. Type a name, with folders as in `Projects/Kickoff`, or leave it empty for
   `Untitled`.
3. Under **Start from**, choose a blank note or a template, or type to find
   another note. Press Enter.

## Variables

| You write | You get |
| --- | --- |
| `{{title}}` | The new note's name |
| `{{date}}` | Its date, as `2026-11-06` unless the vault's date format says otherwise |
| `{{time}}` | The time it was made, as `14:30` unless the vault's time format says otherwise |
| `{{date:dddd, MMMM Do}}` | The date in that format: `Friday, November 6th` |
| `{{date-1d}}`, `{{date+1w:YYYY-[W]WW}}` | The date moved by days (`d`), weeks (`w`), months (`M`) or years (`y`) |
| `{{yesterday}}`, `{{tomorrow}}` | The days before and after |
| `{{cursor}}` | Where the cursor goes when the note opens |

These match Obsidian's templates and Periodic Notes. In a periodic note, `{{date}}` is the day it is for, and a week's is
its Monday. Formats use
[moment.js tokens](https://momentjs.com/docs/#/displaying/format/). Text in
square brackets is written as it is.

## Open today's note

Click **Today**. The first click makes the note from the daily template.
**This week** and **This month** work the same once turned on.

## Change the settings

Choose **Templates and periodic notes settings** in the **Settings** menu,
or press Ctrl+, (Cmd+, on macOS). Set the templates folder, the date and time
formats, and each periodic note's button, folder, name format and
template. A name format can make folders, as
`YYYY/MM/YYYY-MM-DD`.

Settings live in `.nether/templates.json`. A vault from Obsidian starts
from its settings, which Nether never changes.
