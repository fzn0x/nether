---
title: Servers and sync
description: Sign in to a Nether server, sync vaults, work with others, and encrypt.
---

A vault works with no server. A Nether server, which you or your
organization [runs](../self-hosting/), adds sync, sharing and teamwork.

## Connect a server

1. Press Ctrl+P (Cmd+P on a Mac) and run **Servers and signing in**.
2. Type the server's address, such as `nether.example.org`. Nether uses
   `https://` unless you type another scheme.
3. Sign in with what the server offers:
   - **Password**: your email and password.
   - **Email me a code**: eight digits, valid once for 15 minutes. Shows
     when the admin set up email.
   - **Sign in with ...**: your organization's single sign-on. It opens
     in your browser, then returns to the app.

Accounts come by invitation from a workspace owner or admin. A new
server asks for its **setup code** instead: it is in the server's log
after "Set it up from the app with this code". Enter it with your name,
email, password and a workspace name. You become the admin. **Sign out**
ends the session on the server and removes it from the app.

## Sync a vault

1. Open the vault and run **Sync this vault**.
2. Choose a server you are signed in to, then a workspace.

For another computer, open an empty folder as a vault, run **Sync this
vault** and choose the same workspace. A line at the foot of the sidebar
shows synced, notes left to send, or offline. **Stop syncing** keeps the
notes on the computer and the server.

Text merges character by character, even offline, with no conflicts.
Moves and removals follow on the other computer. If two computers change
one file such as an image before syncing, both versions are kept, the
second as `map 1.png`.

## Invite members

1. Run **Workspace members**. It lists people and roles: **Owners** do
   everything, **Admins** invite and manage members and guests,
   **Members** read and write every note, **Guests** open only pages
   shared with them.
2. Choose a role, never above your own. Add an email address if only that
   person should accept.
3. Choose **Make an invitation link** and send it. It works once, for 7
   days. **Withdraw** stops it.

To join, open **Servers and signing in**, choose **Join with an
invitation** and paste the link. Then open an empty folder as a vault and
run **Sync this vault** with that workspace. **Leave the workspace** keeps
the notes and stops syncing.

A workspace always keeps one active owner. With advanced permissions on:

- Custom roles show as **Viewer (Member)**. See
  [Roles](../admin/#roles). **Groups** in **Workspace members** lists
  groups for teamspaces and pages. **Manage** edits the workspace's own.
- Under **Sharing**, enter email domains in **Share only with addresses
  at**, such as `example.com`, then **Save the domains**. Matching is
  exact: `eu.example.com` needs its own entry. People outside are marked
  **outside the sharing domains**. **Remove those outside** removes them.
- **Deactivated** people cannot sign in and keep their role. **Through**
  a group means a directory group gives the place: owners can raise it,
  not lower it or remove it.

## Edit together

Open the same note as others. Edits arrive as typed, with each person's
caret, name and selection in their own color. In an encrypted workspace,
edits arrive seconds apart and carets do not show.

## Comments

1. Select text and press Ctrl+Alt+M (Cmd+Option+M on a Mac), or run
   **Comment on the selection**. With none selected, it comments on the
   current block.
2. Write in the **Comments** panel, then click **Comment** or press
   Ctrl+Enter.

Click commented text to show its thread. Reply in the thread. **Resolve**
folds it under **Resolved**, and **Reopen** brings it back. Comments sync
with the note, also offline, and stay out of the Markdown file. Who
**Can comment** adds them. Who **Can view** reads them.

Type **@** and a name to mention someone who can open the note. They are
told in Nether and by email if the server sends email. **Notifications**
lists mentions: choose one to open it, or **Mark all as read**. Clear
**Email me when someone mentions me** to stop emails.

## Spaces

**Spaces**, in the command palette, lists a workspace's spaces:

- **General**: every note in no other space. All members open it.
- A **teamspace**: a top-level folder for the members its makers add,
  each with **Full access**, **Can edit**, **Can comment** or **Can
  view**. Naming a new one after a folder you have takes that folder and
  its notes out of General. Renaming it renames the folder in every
  vault.
- Your **private space**: the `Private` folder. Only you open it.

A note moved into a space's folder joins it.

To share one page, open it and choose **Share this page**. People with
full access add members and invite guests by link. **Only the people
below** limits the page to those listed. **Stop sharing it on its own**
returns it to its space. With advanced permissions on, **Give the group
access** adds a group, and people it reaches show **also through**.

For links anyone can open and public sites, see
[Share and publish](../publishing/).

## End-to-end encryption

Only members' computers can read an encrypted workspace. The server
stores it but sees nothing, not even titles. You choose it when you make
a workspace, and it stays.

1. In **Servers and signing in**, choose **Turn on end-to-end
   encryption** once for your account.
2. Write down the 24-word recovery phrase in order and keep it safe. It
   is the only way to open your workspaces on a new computer. No one can
   recover it, not the admin and not Nether's makers.
3. In **Sync this vault**, name a new workspace, choose **Make it
   encrypted**, then sync.

On another computer, sign in, choose **Unlock with the recovery phrase**
and type the words. New members get the key from another member's
computer, so their sync waits until one opens Nether.

An encrypted workspace has no server search, publishing, history, spaces,
shared pages or links.

## Phone

1. Choose **Sign in to a server** on the first screen, or run **Servers
   and signing in**.
2. Sign in as on a computer. Single sign-on opens the system sheet on
   iOS or a browser tab on Android, returning by
   `io.github.fzn0x.nether:/sign-in/provider`. Servers need no setup.
3. Tap a workspace to open it as a new vault. **Sync this vault** links a
   vault already on the phone.

A phone syncs while Nether is on screen and catches up on return. Servers
must use HTTPS. Manage webhooks and API tokens from a computer.

## Web app

1. Open the server's address, such as `https://nether.example.org`, and
   sign in.
2. Open a workspace as a vault in the browser, or make a new one.

It works offline after the first open, and syncs when the server is
back. Use the browser's install button for its own window. A workspace
opens in one tab at a time. Exports download, PDFs use the print dialog,
imports use the file pickers, and link previews need the desktop app.
**Account and encryption** signs out and manages encryption. On a phone,
the menu button opens your notes and a bar over the keyboard edits
blocks, text and lists. Clearing site data removes the browser's copy,
not the synced notes.

## API tokens and webhooks

Scripts reach a server through its [REST API](../api/).

1. Open **API tokens on** your server in **Servers and signing in**, or
   **API tokens** in the **Sync** menu.
2. Choose its purpose, read-only or not, workspace and expiry. Enter your
   password, or leave it empty within ten minutes of single sign-on.
3. Copy the token. It shows once. **Revoke** stops it.

Owners and admins add **Workspace webhooks** in the **Sync** menu: an
`https://` address that hears of notes made, changed or deleted. Copy the
secret once, send a test and read recent events. A webhook can post to
Slack or Mattermost for one folder. **Add to Slack** uses the server's
Slack app.

## For admins

Setup and backups are in
[Self-hosting](../self-hosting/#back-up-and-restore) and the
[Admin console](../admin/).

## Good to know

- A session ends after 30 days unused or 90 days in all.
- Session keys live in the system keychain, never in a vault. A phone
  keeps its key on that phone only, so a restored phone signs in again.
- Hidden folders such as `.obsidian` do not sync.
- A file over the server's limit, 100 MB by default, stays local.
- A vault syncs only with an empty workspace, or into an empty vault.
