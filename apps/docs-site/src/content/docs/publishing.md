---
title: Share and publish
description: Share a page by link, or publish pages as a public site.
---

Share a page by link, or publish pages as a public site. Both start from
**Share this page**, in the command palette or the **Sync** menu, with a
note open in a synced vault. Encrypted workspaces have neither.

## Share links

1. Open **Share this page**.
2. Under **Anyone with the link**, choose **Can view**, **Can comment**
   or **Can edit**. Edit visitors change text live but cannot add,
   rename, move or delete pages.
3. Choose **Make a link**. It is copied. Add an expiry date and a
   password if you want them.

- The link opens the page and its subpages in the web app, with no
  account. Visitors see nothing else of the workspace.
- Commenters and editors give a name first. Comments show it as **(by a
  link)**.
- **Copy link** copies it again. **Revoke** stops it.
- An admin can limit links to viewing, or off, with a
  [data policy](../admin/#data-policies). The server must serve the web
  app.
- With sharing domains set, new links are **Only for people signed in**
  with a proven address at them, and stay so after the domains go. Older
  links are paused until then.

## Publish a site

1. Under **Publish to the web**, choose **This page and its subpages** or
   **Its folder**.
2. Enter a **Site name**: 3 to 63 lowercase letters, digits and hyphens,
   unique on the server.
3. Choose **Publish this page** or **Publish the folder**. The address is
   copied, as `https://nether.example.org/p/handbook/`.

Edits show a few seconds after they sync. **Copy address** copies it
again. **Unpublish** takes it down at once. A page's address is its path
without `.md`, as `/p/handbook/Setup`.

What a site shows:

- Notes you can fully open. If you lose access, or leave, they leave.
- Not notes with `publish: false`. Properties are not shown.
- Links between its own pages only. Other links are plain text.
- Images and files the pages link to, from the vault or elsewhere.
- Text, lists, tables, callouts, code, math. Diagrams show their code,
  embedded notes as links. Pages run no script.

Who can publish:

- Anyone with full access publishes. They and owners and admins
  unpublish.
- Owners and admins switch publishing off under **Publish to the web**.
- An admin's [data policy](../admin/#data-policies) overrides the switch.
- Renaming a published folder takes it down until you publish again.

Search engines:

- Description: the `description` property, or the first paragraph, up to
  160 characters. Social cards use `image` or the first image.
- `sitemap.xml` lists the pages. A note with `noindex: true` is left out.
- Untick **Let search engines index** to ask them to skip the whole site.

## Custom domains

1. In the site's entry, type your domain, such as `docs.example.org`,
   in **Custom domain** and choose **Use this domain**.
2. Add the **TXT** record shown at your DNS provider: name
   `_nether-site.` plus the domain, value starting `nether-site=`.
3. Point the domain at your server with an `A` or `CNAME` record.
4. Choose **Check the record**. DNS can take minutes.

The site opens at `/` there and keeps its `/p/` address. **Remove** or
unpublishing drops it. A domain proven again for another site moves to
it. Your admin sets certificates in
[Self-hosting](../self-hosting/).
