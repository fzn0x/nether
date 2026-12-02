---
title: Plugin API
description: Build plugins that add commands, blocks, panels, views and settings to Nether.
---

:::caution[A preview]
The plugin API is at version 0.1 and can change before 1.0. Nether's own
built-in plugins use the same API.
:::

A plugin is a folder in your vault with a manifest and one JavaScript
file. It runs in a sandbox, apart from the app, once you approve it.

## Quick start

1. Make the folder `.nether/plugins/hello/` in your vault.
2. Add `manifest.json`:

   ```json
   {
     "id": "hello",
     "name": "Hello",
     "version": "1.0.0",
     "api": "^0.1",
     "contributes": {
       "commands": [{ "id": "greet", "name": "Say hello", "menu": "note" }]
     }
   }
   ```

3. Add `main.js`:

   ```js
   import { definePlugin } from "@nether/plugin-api";

   export default definePlugin({
     async activate(context) {
       await context.commands.register("greet", async () => {
         // What the command does.
       });
     },
   });
   ```

4. Open the vault's settings, then the **Plugins** tab. Under **From this
   vault**, turn **hello** on. This approves it on this device.
5. Open the **Note** menu and choose **Say hello**.

## Manifest

| Field | What it says |
| --- | --- |
| `id` | Lowercase words joined by hyphens, unique among plugins |
| `name` | One string, or strings by language tag |
| `version` | Its own version, as `1.0.0` |
| `api` | The plugin API versions it works with, as `^0.1` |
| `description` | Optional. A string or strings by language |
| `author`, `authorUrl` | Optional |
| `permissions` | Optional, see [Permissions](#permissions) |
| `contributes` | What it adds, see [Extension points](#extension-points) |

The app reads the manifest before the code runs, so commands, slash menu
entries and panel tabs show at once. The code loads when first needed.
A name by language picks the app's language, then its main language
(`pt` for `pt-BR`), then English, then the first one.

Files stay in `.nether/plugins/<id>/`: `manifest.json`, and `main.js` as
one ES module with its imports bundled in. Plugins never sync. Like
everything in `.nether`, they stay on the device they were installed on.

## The context

`activate(context)` gets:

| Part | What it is |
| --- | --- |
| `context.id`, `api`, `language`, `direction` | The plugin's ID, the API version the app speaks, the app's language such as `en`, and `ltr` or `rtl` |
| `context.commands`, `codeBlocks`, `blocks`, `panels`, `views`, `layouts`, `propertyTypes`, `linkPreviews` | Each has `register`, see below |
| `context.views.open(id)` | Opens a view of the plugin's own |
| `context.settings` | `values()` and `onChange(listener)` |
| `context.vault` | Notes and files, see [The vault](#the-vault) |
| `context.connections`, `context.http`, `context.store` | See [Connections](#connections) |

- Every call is async and takes and returns plain JSON values.
- `register` returns something whose `dispose()` removes what it
  attached. Turning the plugin off removes everything it added.
- You can register only what the manifest declares.

## Extension points

| `contributes` key | Register with | Adds |
| --- | --- | --- |
| `commands` | `commands.register(id, run)` | A command in a menu, the palette and shortcuts |
| `codeBlocks` | `codeBlocks.register(language, render, act)` | Drawing for code blocks in a language, with buttons, API 0.1.5 |
| `blocks` | `blocks.register(type, view)` | A block type, stored as a code block `plugin-id/type` with JSON |
| `panels` | `panels.register(id, view)` | A sidebar tab, or a section beside the note after its comments |
| `views` | `views.register(id, view)` | A pane for files with your extensions, or a view of its own |
| `layouts` | `layouts.register(id, view)` | A layout for a database's rows, beside table, board, gallery, list, calendar and timeline |
| `propertyTypes` | `propertyTypes.register(id, view)` | A property type that stores as an app type |
| `settings` | `settings.values()` | Fields in the plugin's settings tab |
| `linkPreviews` | `linkPreviews.register(id, handler)` | Cards for links, API 0.1.3 |

Manifest fields for each:

| Key | Entry fields |
| --- | --- |
| `commands` | `id`, `name`, `menu` (`file`, `note`, `view`, `sync`, `settings` or `plugins`; the default is the **Plugins** menu at the end of the menu bar), `keys` (as `Mod+Shift+K`) |
| `codeBlocks` | `language` in lowercase. With `name`, `keywords` and `text`, the slash menu inserts a block holding `text` |
| `blocks` | `type` (a lowercase letter, then letters, digits and hyphens; the plugin's ID must start with a letter), `name`, `keywords`, `attrs` (what a new block holds) |
| `panels` | `id`, `name`, `place` (`sidebar` or `note`), `folded` (beside a note, the heading is a button that opens it) |
| `views` | `id`, `name`, `extensions` (lowercase, no dot; `md` is the app's). Without extensions, the view opens with `views.open(id)` |
| `layouts` | `id`, `name`. A database view names it `plugin-id/id` in its schema |
| `propertyTypes` | `id`, `name`, `stores` (`text`, `number`, `checkbox`, `date`, `url` or `multiSelect`) |
| `settings` | `id`, `name`, `description`, `type`, `default`, `choices` |
| `linkPreviews` | `id`, `hosts` (a leading `*.` names every host below one), `connections` (true to count the connections' web hosts too) |

- A command is `plugin-id:command` in the app. `keys` apply until you
  choose others under **Settings > Shortcuts**. A key another command has
  stays that command's. `name`, `keywords` and `description` can be
  strings by language.
- Each language, extension and layout is handled by one plugin. A plugin
  that declares one another has is not added.
- A property type shows in the type menus beside the app's. The vault
  writes it as `word-count/rating`, in `.nether/properties.json` as
  `{ "type": "word-count/rating", "stores": "number" }` and in a database
  schema as `type` and `stores`. Without the plugin, it shows and edits as
  what it stores as, and keeps its type.
- A view of a layout no plugin shows keeps the layout and options and
  shows a table.
- A block from a missing plugin shows its type, and the note keeps it.
- Mermaid, query blocks, buttons, the canvas, the PDF view, the graph and
  the sidebar and note panels (Tags, Assigned, Outline, Linked from,
  Unlinked mentions) are built-in plugins.

### A code block

```js
await context.codeBlocks.register("abc", async (source, block) => {
  if (source.trim() === "") return null;
  return { html: drawTune(source, block.theme) };
});
```

- `source` is the block's text. `block` has `language`, `info` (the line
  after the backticks), `theme` (`light` or `dark`) and `target` (`editor`
  or `html` in an exported page). A fence matches in any letter case.
- Return `{ html }`, `{ error }` or `null`. In a note the drawing shows
  below the code and redraws when typing pauses, and an error shows
  instead. In an exported page the drawing replaces the code, and an
  error or `null` leaves the code.
- Draw plain HTML and SVG. The app can remove scripts and handlers.

### Code block actions

A drawing can add up to four buttons below the block, in a note only.
API 0.1.5.

```js
await context.codeBlocks.register(
  "abc",
  async (source) => ({
    html: drawTune(source),
    actions: [{ id: "save", name: "Save as a file" }],
  }),
  async (action, source, note) => {
    if (action === "save") await saveTune(source, note);
  },
);
```

- An action has an `id` and a `name`, the button's text.
- A press calls the third function with the action's `id`, the block's
  text and the note it is in (`id`, `path`, `title`).
- The buttons wait while it runs. An error it throws shows below them.

### A block, panel or view

Blocks, panels, views, layouts and property types take a view with
`mount(element, props, ...)`. It returns `{ update(next), unmount() }`.

```js
await context.panels.register("words", {
  mount(element, props) {
    element.textContent = props.note?.title ?? "";
    return {
      update(next) {
        element.textContent = next.note?.title ?? "";
      },
    };
  },
});
```

| View | `props` | Third argument |
| --- | --- | --- |
| Block | `attrs`, `editable`, `theme` | `block.setAttrs(attrs)`, an undoable edit. A view shows and changes only `attrs` |
| Panel | `theme`, beside a note `note` with `id`, `title`, `path` | None. The app gives each panel its name and landmark |
| View | `theme`, for files `file` with `path` | None. A file no plugin opens says so in its tab |
| Layout | `view` name and `options`, `rows` (`id`, `title`, `values`), `groups`, `properties` with types, `editable`, `theme` | `database.openRow(id)`, `setValue(row, key, value)`, `setOptions(options)` |
| Property type | `key`, `value`, `editable`, `theme` | `property.setValue(value)`, checked as the type it stores as |

### Settings

`type` is `text`, `number`, `toggle` or `choice`, drawn as a text field,
number field, check box or list. `choices` is a list of `{ value, name }`.
`default` is the value until changed. Without it a field starts empty, at
0, off, or at its first choice. A stored value that does not suit its
field reads as the default. The vault keeps them in
`.nether/plugins/<id>/data.json`.

### Link previews

Answer with plain fields, never HTML: `title`, `site`, `state`, `facts` (`name`, `value`) and `actions` (`id`, `name`). The app draws the card. `preview`
returns `undefined` for a link with no card. A card keeps 12 facts and 4
actions at most, is kept in the vault outside its notes, and is asked
again when its note opens, once an hour at most. `act` runs when the
person clicks an action. A plugin with connections can draw `https:`
links to its connections' web hosts, which open in the system browser.

## Turn plugins on and off

The **Plugins** tab of the vault's settings lists the plugins that come
with Nether and turns each on or off. A plugin turned off removes what it
adds, in that vault. The vault keeps which are on in
`.nether/plugins.json`, mapping an ID to on or off. A built-in plugin it
does not name is on. Neither file syncs.

- **Integrations** lists Nether's own [integrations](../integrations/),
  each with what it asks for. They are off until a vault turns them on.
- **From this vault** lists the plugins in `.nether/plugins`, each with
  its version and what it asks for. One that cannot run says why: a
  manifest that does not read, a folder not named for its ID, or no
  `main.js`. A vault plugin is off until you turn it on, which approves
  it on this device.
- The Backlinks plugin has one setting: whether each linking note shows
  the text around its links.

### The directory

Click **Browse the directory** under **From the directory**. Nothing is
fetched before you click. Search by name, description or author, and click
**Install**. The plugin lands in `.nether/plugins`, off, until you turn it
on. An entry at another version offers **Update**, which leaves the plugin
off until you approve it again.

The directory is `registry/index.json` in Nether's repository. Each entry
names a GitHub repository, a commit and each file's SHA-256, and any other
file is refused. To add yours, follow
[`registry/README.md`](https://github.com/fzn0x/nether/blob/main/registry/README.md)
and open a pull request.

## Sandbox and permissions

A vault plugin runs in a worker inside a hidden frame with no origin of
its own. It cannot reach the app's page, storage, the server's cookie or
the vault's files. It reaches the app only through the API.

### Permissions

| Permission | What it lets the plugin do |
| --- | --- |
| `network` | Connect to `https:` and `wss:`, and keep `https:` addresses in what it draws. Without it, every request fails |
| `vault:read` | List and read notes and files, and hear of changes |
| `vault:write` | Write notes, add files, and move notes to the trash |
| `connection:<service>` | Use the person's connections to a service, as `connection:ics`. Only Nether's own plugins, for now |

- Turning a plugin on approves it on this device: its code by the hash of
  `main.js`, its version and its permissions. The device keeps the
  approval, never the vault.
- When code, version or permissions change, the plugin stops until you
  turn it on again.
- A plugin runs with all it asks for, or not at all.
- In the web app a vault plugin starts while the server answers, then
  runs offline. The desktop app starts them offline.

### What a plugin may draw

A vault plugin draws in a DOM of its worker's own: `document`, elements,
text, attributes, `innerHTML` and events, with `value`, `checked`,
`style`, `focus()` and `blur()`. A DOM framework works. The app copies the
result into the view's box, in a shadow root, and the app's theme reaches
in through CSS custom properties. HTML is cleaned in notes and exported
pages.

| Part | Allowed | Dropped |
| --- | --- | --- |
| Elements | Text, lists, tables, form controls without a form, `details`, images, SVG shapes, `style` | Scripts, frames, forms, `dialog`, SVG `use`, animations and `foreignObject` |
| Attributes | The usual ones, `aria-*`, `data-*`; `#fragment` links; `data:` images, and `https:` with `network` | `on…` handlers, `autofocus`, `contenteditable`, `accesskey`, `popover`, link addresses |
| Styles | `style` elements with `@media`, `@supports`, `@container`, `@keyframes`; `url(https:…)` with `network` | Any rule or `style` attribute that would load from an address |
| Size | At most 10,000 nodes in a view | |

- Events: clicks, keys, pointer and mouse events, `input`, `change`,
  focus, `wheel`, `scroll` and `toggle`. Moves, wheels and scrolls come
  at most once a frame. Input values and checked state come with the
  event. `preventDefault()` changes nothing, as the event has happened.
- A view that listens for `resize` gets `width` and `height` on the event
  and in `clientWidth` and `clientHeight`.
- A `canvas` does not draw yet.

## The vault

`context.vault` reads and changes notes. A call the manifest did not ask
for fails.

| Call | Asks for | What it does |
| --- | --- | --- |
| `notes()` | `vault:read` | Notes with `id`, `path` and `title` |
| `read(path)` | `vault:read` | A note's Markdown, frontmatter and all, as it is now |
| `files()` | `vault:read` | Paths of files that are not notes |
| `readFile(path)` | `vault:read` | A file's bytes as a `Uint8Array`, up to 20 MB |
| `onChange(listener)` | `vault:read` | Calls `listener` with paths of notes as they change |
| `write(path, text)` | `vault:write` | Makes a note, or changes one |
| `writeFile(path, bytes)` | `vault:write` | Adds a file that is not a note, up to 20 MB, at `path` or the first free name like it. Returns the path. Never overwrites. API 0.1.4 |
| `remove(path)` | `vault:write` | Moves a note to the trash |
| `importDatabase(database)` | `vault:write` | Shows the person a database's rows, then makes or updates it. API 0.1.5 |

- Paths use `/`, as `Projects/Plan.md`. A note's ends in `.md`.
- No path reaches a hidden folder, one starting with a dot, such as
  `.nether` or `.obsidian`.
- A written note changes as if typed in source mode: open editors show it,
  sync sends it, history keeps the old text.
- A note a plugin trashes closes its tabs. A notice names the plugin and
  offers Restore.

### Import a database

```js
const done = await context.vault.importDatabase({
  name: "Reading list",
  source: "https://example.org/lists/42",
  match: "url",
  properties: [
    { key: "url", type: "url" },
    { key: "status", type: "select", options: ["To read", "Read"] },
  ],
  rows: [
    {
      title: "Dune",
      values: { url: "https://example.org/books/1", status: "Read" },
      text: "Notes from the list.",
    },
  ],
});
// { path, made, changed }, or undefined if the person said no.
```

- The app shows what it would make and change, and writes only if the
  person agrees.
- A new database is a note at the top of the vault, its rows in a folder
  beside it.
- `source` names where the rows come from. Importing the same `source`
  again updates that database.
- `match` is the property that tells rows apart. A row whose value is
  already there gets the new values. Its text and its other properties
  stay. Any other row is made. Rows the import leaves out stay.
- `text` is the row note's Markdown, written only when the row is made.
- Types: `text`, `number`, `select`, `multiSelect`, `date` (as
  `YYYY-MM-DD`), `checkbox`, `url` and `person`.
- Limits: 30 properties, 200 options each, 1,000 rows, 100,000 characters
  of text per row.

## Connections

Plugins reach other services through the person's connections, which the
app keeps. Only Nether's own plugins may use them for now. A vault or
directory plugin that asks for one does not run, and the Plugins tab says
why. Ask with `connection:<service>`. The services are `ics`, `caldav`,
`google-calendar`, `google-drive`, `github` and `slack`. This release
keeps `ics` and `caldav` connections.

| Call | What it does |
| --- | --- |
| `connections.list()` | `id`, `service`, `name`, `address`, `where` (`device` or `server`), and `account` and `web` host when known. Never a secret. An ICS feed's `address` is its host alone |
| `connections.add(service)` | Opens the Connections tab to add one |
| `connections.onChange(listener)` | Calls `listener` with the connections when they change |
| `connections.allow(connection, origin)` | Asks whether a CalDAV connection may reach another origin its server named, as `https://p42-caldav.icloud.com`. Resolves `true` when allowed, `false` when refused. API 0.1.2 |
| `http.fetch(request)` | Sends a request with the credential. Gives `status`, `headers` and `text` or `bytes`. A server-kept connection goes through the server's relay, see [REST API and webhooks](../api/#connections) |
| `store.get(key)`, `set(key, value)`, `delete(key)`, `keys()` | JSON kept on this device for the vault, outside its folder, up to 5 MB |

| Request rule | Value |
| --- | --- |
| `url` | Resolved against the connection's address. None or `""` is the address itself. A full address must be at one of its origins |
| `method` | `GET`, `HEAD`, `POST`, `PUT`, `PATCH`, `DELETE`, `PROPFIND`, `REPORT` |
| Refused headers | `Authorization`, `Cookie`, `Host`, `Proxy-*` |
| Body | 1 MB at most |
| Redirects | Up to five. The credential goes only to the connection's origins |
| Answer headers | `content-type`, `etag`, `last-modified`, `location`, `link`, `retry-after`, `dav`, `x-ratelimit-*`; body up to 20 MB |
| Time | A minute at most. It stops when the plugin does |

An error names an origin, never a feed's secret address. A code block's
`render` gets the note it is in as `note`, and a panel's view as
`props.note`, with `id`, `title`, `path` and `day` (as `2026-11-17`) when
it is a daily note.

## Versions

The plugin API has its own version. The app speaks API 0.1.5. A manifest's
`api` is a range: `^0.1` takes any 0.1 version. Before 1.0, a new minor
version can break plugins, so `^0.1` does not take 0.2. From 1.0, `^1.2`
takes any 1.x from 1.2 on.

| Feature | Ask for |
| --- | --- |
| Connections | `^0.1.1` |
| `connections.allow` | `^0.1.2` |
| Link previews | `^0.1.3` |
| `vault.writeFile` | `^0.1.4` |
| Code block actions, `vault.importDatabase` | `^0.1.5` |

## From Obsidian

A plugin made for Obsidian does not run unchanged.

- Obsidian's API, its CodeMirror editor and Node are not there.
- The manifest uses Obsidian's field names, with `api` in place of
  `minAppVersion`.
- Command IDs are `plugin-id:command`, as in Obsidian.

## License

`@nether/plugin-api` is under the MIT license, so a plugin can use any
license. Nether itself is AGPL-3.0-or-later. The API is not on npm yet.
