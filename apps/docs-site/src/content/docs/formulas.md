---
title: Formulas
description: The formula language for databases, with every operator, function and method.
---

A formula works out a property's value for each row from its other
values, such as `Price * Count`. Its syntax follows Obsidian's. It can
only work out a value, so a formula from a shared vault is safe to open.

To add one, open **Properties** in a database's view and add a property
of type **Formula**. Edit it there later. Nether works it out each time
the database shows and never writes it to a row's file. A
[query block](../databases/#query-blocks) writes its filters in this
language too.

## Values

- Numbers `3`, `2.5`. Text `"Done"` or `'Done'`, with `\"`, `\n`, `\t`.
- `true`, `false`, `null` (nothing).
- Lists `[1, 2, 3]`.
- Dates from date properties, `date()`, `today()`, `now()`. They show as
  `2026-11-15`, with the time when there is one.

## Reading the row

| Write | Reads |
| --- | --- |
| `Price` or `note.Price` | The row's property; rollups and formulas as worked out |
| `note["Big points"]` | A name with spaces or other signs |
| `formula.Total` | Another formula |
| `file.name` | File name: `Launch.md` |
| `file.basename` | Without extension: `Launch` |
| `file.path` | `Projects/Launch.md` |
| `file.folder` | `Projects`, or `/` at the top |
| `file.ext` | `md` |
| `file.tags` | Tags without `#`, as a list |
| `file.mtime` | Last changed |

A missing property is `null`. A link such as `[[Acme]]` reads as its
note's name in comparisons and text.

## Operators

| Operator | Does |
| --- | --- |
| `+` `-` `*` `/` `%` | Number math; dividing by zero is an error |
| `+` | Joins text if either side is text, or two lists |
| `date + "3 days"`, `date - "1 week"` | Moves a date; units `minutes`, `hours`, `days`, `weeks`, `months`, `years` |
| `date - date` | Days between |
| `==` `!=` | Equal, not equal |
| `>` `<` `>=` `<=` | Compares numbers, text, dates, booleans; else `false` |
| `&&` `\|\|` `!` | And, or, not |
| `( )` | Groups |

Number math with `null` gives `null`; text joined to `null` is the text.
In a condition, `null`, `false`, `0`, `""` and `[]` are false.

## Functions

| Function | Gives |
| --- | --- |
| `if(cond, then, else)` | `then` or `else` (`null` if omitted); only one is worked out |
| `min(…)`, `max(…)` | Least, greatest of numbers and lists |
| `abs(n)`, `floor(n)`, `ceil(n)` | Without sign, down, up |
| `round(n, digits)` | Rounded to `digits` decimals, default none |
| `number(v)`, `text(v)` | To number (true is 1, false 0, else `null`); to text |
| `date(text)` | From `YYYY-MM-DD` or `"2026-11-15 09:30"` |
| `today()`, `now()` | Today from midnight; this moment |
| `file.hasTag(tag, …)` | Row has any tag or a tag below it: `"area"` matches `#area/web` |
| `file.inFolder(folder)` | In the folder or one in it |
| `file.hasProperty(name)` | Has the property, even empty |

## Methods

Write a method after a dot: `Name.lower()`. A method of `null` gives
`null`.

| Of | Method | Gives |
| --- | --- | --- |
| Text | `length` | Character count |
| Text | `lower()`, `upper()`, `trim()` | Case changed; spaces at ends removed |
| Text | `contains(t)`, `startsWith(t)`, `endsWith(t)` | Has `t`, case aside |
| Text | `slice(start, end)` | Characters from `start` up to `end` |
| Text | `replace(a, b)` | Every `a` written as `b` |
| Text | `split(sep)` | List of parts |
| List | `length`, `first()`, `last()` | Count; first; last |
| List | `contains(v)` | Has the value |
| List | `join(sep)` | Items as text, commas by default |
| List | `[0]`, `[-1]` | Item from the start; below zero, from the end |
| Number | `round(d)`, `toFixed(d)` | Rounded; text with `d` decimals |
| Date | `format(pattern)` | Text by pattern such as `"YYYY-MM-DD"` or `"dddd, MMMM Do"`, as templates |
| Date | `year`, `month`, `day`, `hour`, `minute` | Parts; months from 1 |
| Any | `isEmpty()` | `null`, empty text or empty list |

## Errors and limits

A formula Nether cannot read, such as `Price *`, says why as you write
it and cannot be added. One that fails for a row shows **Error:** and
why in the cell, and counts as empty in filters and sorts. Limits: 2,000
characters, 64 levels of nesting, 100,000 steps per row. A formula that
reads itself is an error.
