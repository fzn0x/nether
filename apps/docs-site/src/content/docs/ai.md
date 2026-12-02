---
title: AI
description: Connect your own AI provider to rewrite, ask your notes, and build.
---

Nether's AI uses a provider you choose, with your own key: any
OpenAI-compatible endpoint such as OpenAI, Ollama, vLLM or LM Studio, or
Anthropic. Nether ships no provider and sends nothing until you ask.
Until a provider is set up, nothing of AI shows in the app.

## Set up a provider

1. Choose **Settings**, then the **AI** tab, then **Add a provider**.
2. Fill in the fields:
   - **Name**: such as "Ollama".
   - **API**: **OpenAI-compatible** for OpenAI, Ollama, vLLM, LM Studio
     and most gateways, or **Anthropic**.
   - **Address**: `https://api.openai.com/v1` for OpenAI,
     `http://localhost:11434/v1` for Ollama on this computer,
     `https://api.anthropic.com` for Anthropic.
   - **Model**: as the provider names it, such as `llama3.2` or
     `claude-sonnet-5-5`. Nether lists none, so type yours.
   - **Key**: the provider's key. Leave it empty for a local model that
     needs none.

The key goes to your system's keychain, never to a file or a vault. The
first provider is the default. **Make default** changes it. **Edit** keeps
the key unless you type another or choose **Remove the key**. Providers
belong to this computer. **AI in this vault** picks the default, another
provider, or **Off in this vault**.

### In the web app

The **AI** tab lists the providers your server keeps: those admins set for
everyone, marked **Everyone's**, and your own. Add yours the same way. The
server seals the key and never shows it again. Admins choose under **For**
whether a provider is theirs or everyone's. Your requests go through the
server, and Writing assist names the route. The server:

- reaches your own providers at public `https://` addresses only;
- reaches providers set for everyone on its own network too, when its
  admin allows it with `NETHER_AI_PRIVATE`;
- keeps no keys until its admin sets `NETHER_SECRET_KEY`, though a
  provider that needs none still works;
- sends no AI for a workspace whose owners turned it off, or for an
  end-to-end encrypted one. Use the desktop app there.

Server settings are in [Self-hosting](../self-hosting/).

### Turn AI off or limit it

- **A workspace**: owners and admins clear **Members' apps may offer AI
  in** the workspace, in the AI tab of a vault that syncs with it. Apps
  then show no AI and check the server before every request.
- **Approved endpoints**: an admin can lock a server's workspaces to
  endpoints such as `https://llm.example.com/v1`, in the
  [admin console](../admin/#ai-endpoints). A provider elsewhere is marked
  **Not allowed by** the server and is not used, and search by meaning
  waits. A vault that syncs with no server is not locked.
- **Encrypted workspaces**: a vault that syncs with one uses no provider
  until you choose one in **AI in this vault**. A local provider such as
  Ollama keeps the text on your computer.

## Writing assist

1. Select text in a note, or put the caret in a paragraph.
2. Press Ctrl+J (Cmd+J on a Mac), or choose **Writing assist** in the
   **Note** menu. It says where the text goes.
3. Choose what to do:
   - **Rewrite**: type how in **How to rewrite, if you like**, such as
     "shorter".
   - **Fix grammar**: spelling, grammar and punctuation only.
   - **Summarize**: a few sentences, put after the text.
   - **Translate**: into the language in **Into**.
   - **Continue writing**: a paragraph or two, put after the text.
4. **Stop** ends a reply early. Then choose **Replace**, **Insert
   below**, **Try again**, or **Discard** (Escape).

Nothing goes into the note until you choose, and Ctrl+Z takes it out. Only
the selected text is sent, as Markdown, with the instruction. Nether
records nothing of what is sent or received. It does not work in source
mode.

## Ask your notes

With a provider, the sidebar has an **Ask** tab and the **View** menu has
**Ask your notes**. Type a question and press Enter. Shift+Enter starts a
new line.

Nether finds notes with the vault's search, and by meaning once that is
on. It sends your question, earlier questions and answers, and at most
eight passages, each under its heading. If no note has your words, nothing
is sent. Try others.

The answer cites passages by number, as [2]. Choose one to open the note
there. A dotted citation names no passage Nether sent and is not a link.
**Read from** lists every passage sent, the cited ones in bold.

**Save as note** keeps the questions as a note, named by the first
question. **Clear** starts again. In the web app it goes through your
server, and an encrypted workspace has it in the desktop app only.

## Search by meaning

Search by meaning finds notes by what they are about. "Keeping tomatoes
from splitting" finds a note on watering that never says "split". It is
off until you turn it on for a vault.

1. In the **AI** tab, under **Search by meaning**, choose an
   OpenAI-compatible provider and its embedding model, such as
   `text-embedding-3-small` for OpenAI or `nomic-embed-text` for Ollama.
   Anthropic offers none.
2. Choose **Turn on**.
3. In the sidebar's **Search**, choose **By meaning**, type, and press
   Enter.

Each note shows its closest passage and opens at that heading. Filters
such as `tag:` and `path:` work as usual.

Nether sends the whole vault once, then each passage that changes, and a
paid provider charges for it. Results stay in the vault's index on this
computer. A different model embeds the vault anew. **Turn off** stops and
keeps what was embedded. It is also off while AI is off in the vault or
its workspace.

## Build with AI

With a provider, the **File** menu has **Build with AI**.

1. Choose what to build:
   - **A database**: properties and views. Tick **With a few sample
     rows** for starter rows.
   - **A template**: a note in the templates folder.
   - **A project plan**: a folder of notes, the first its outline, and a
     database of its tasks.
2. Describe it and choose **Build**.
3. Review what it would make. Change the **Name** and the paths follow.
   Untick rows or notes to leave them out.
4. Choose **Make it**, or **Cancel** to make nothing.

Nether checks the answer as it checks a database you make by hand. If it
does not read, as a board with no property to group by, Nether says why
and makes nothing. Existing names get a number. Relations and rollups to
other databases are added once the database exists.
