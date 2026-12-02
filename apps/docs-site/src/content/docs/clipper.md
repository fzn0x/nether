---
title: Web clipper
description: Save a page or selection as Markdown to your Nether server.
---

A browser extension for Chrome and Firefox. It saves a page or selection
as Markdown to your own server.

## Install

Get the files from the
[latest release](https://github.com/fzn0x/nether/releases/latest):
`nether-clipper-chrome-<version>.zip`, `nether-clipper-firefox-<version>.xpi`
and the same Firefox files as a `.zip`.

**Chrome, Edge, Brave:**

1. Unzip the Chrome ZIP into a folder you keep.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Choose **Load unpacked** and pick the folder. To update, unzip over it
   and choose **Reload**.

**Firefox Developer Edition, Nightly or ESR 140 or later:**

1. In `about:config`, set `xpinstall.signatures.required` to `false`, as
   [Mozilla describes](https://support.mozilla.org/kb/add-on-signing-in-firefox).
2. In `about:addons`, choose **Install Add-on From File** and pick the
   `.xpi`.

**Other Firefox** loads for one session:

1. Unzip the Firefox ZIP.
2. In `about:debugging#/runtime/this-firefox`, choose **Load Temporary
   Add-on** and pick `manifest.json`.

## Connect it

1. In Nether, open **Servers and signing in**, choose **API tokens on**
   your server, and make a token with **Reads and writes**. Limit it to
   one workspace if you like. Copy it.
2. Press the clipper's button, type the server's address, paste the
   token and choose **Connect**.

The address and token stay in this browser, unsynced. **Disconnect**
forgets them. Revoke the token in Nether to stop it everywhere.

## Clip a page

1. Select text, or select nothing to clip the whole page as a reader view.
2. Press the button, edit the Markdown, and choose a workspace.
3. Choose how to save, then **Save the clip**:
   - **A new note** in a folder, `Clips` by default, with properties
     `source`, `clipped` and `author` when the page names one.
   - **Added to a note** you find by a word. It goes at the end under the
     page's title as a link. Edits made meanwhile are kept.
   - **A database row** with a new note's properties.

Encrypted workspaces take no clips. Browser pages such as settings cannot
be clipped.

## What it sends

- Your clip, to your server only.
- No telemetry, no other address, no outside code.
- A page is read only when you press the button.

## For developers

`apps/clipper` is a Manifest V3 extension that uses the
[REST API](../api/). Build it with
`pnpm --filter @nether/clipper build`. See the
[README](https://github.com/fzn0x/nether/blob/main/apps/clipper/README.md).
