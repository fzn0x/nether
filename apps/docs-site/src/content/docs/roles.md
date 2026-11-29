---
title: Roles
description: What each role may do in a workspace, and how a workspace's owners make custom roles from a built-in one, with advanced permissions on.
---

Everyone in a workspace has a role, which decides what they may do there.
Four roles are built in: owner, admin, member and guest. With **Advanced
permissions** on, a workspace's owners also make **custom roles**, each
starting from a built-in role and changing what it may do.

## What a role may do

A role is ten settings. The built-in roles set them so:

| Setting | Owner | Admin | Member | Guest |
| --- | --- | --- | --- | --- |
| General | Full access | Full access | Full access | Not opened |
| At most | Full access | Full access | Full access | Full access |
| Teamspaces | Makes and joins them | Makes and joins them | Makes and joins them | None |
| Has a private space | Yes | Yes | Yes | No |
| Members | Manages members and guests | Manages members and guests | Sees who is here | Sees no one |
| Invites guests to pages | Yes | Yes | Yes | Yes |
| Makes share links | Yes | Yes | Yes | Yes |
| Publishes sites | Yes | Yes | Yes | Yes |
| Exports notes | Yes | Yes | Yes | Yes |
| Changes the workspace's settings, sites and webhooks | Yes | Yes | No | No |

- **General** is the level General opens at.
- **At most** is the highest level anything opens at, whatever is given:
  at edit, a role changes notes and manages no space; at comment or view,
  it only comments or reads. Its private space stays at full access.
- **Teamspaces**: making one, joining those someone gives it, or none.
- **Members**: seeing who is in the workspace, inviting members and
  admins, or changing and removing members and guests too.
- Guests, links and publishing take full access to the page as well,
  as they always have.

Owners alone make, change and delete custom roles, give the owner role,
and change or remove owners and admins.

## Custom roles

Open **Workspace members** from the command palette. As an owner, under
**Roles**, choose **New role**:

1. Name it: 1 to 60 characters, no other role's name in the workspace,
   and none of the built-in roles'.
2. Choose what it **Starts from**: admin, member or guest. Its settings
   start as that role's. A role keeps what it starts from, its base.
3. Change any of its ten settings, then **Make the role**.

The form keeps the settings together, as the server asks: General goes
no higher than At most, and below full access a role makes no
teamspaces, invites no guests, makes no share links and publishes
nothing. A workspace has at most 30 custom roles.

**Change** a role to rename it or change its settings: everyone who holds
it works by the new settings at once, as their apps connect again.
**Delete** takes away a role no one holds. While a member, a group's
place or an open invitation holds it, the server says how many, and you
give them another role first.

A change that would leave a teamspace, or a page restricted to its own
people, with no one at full access is refused, and names it: give
someone else full access there first.

## Giving a custom role

A custom role is given beside the built-in roles, each shown with what it
starts from, as **Viewer (Member)**:

- in **Workspace members**, in a member's role, and in an invitation's;
- on the admin console's **Workspaces** page, by an instance admin;
- to a group of your organization's directory, as the place it gives in a
  workspace, on the directory's **Groups and their places**.

No one but an owner gives a role that may do more than their own, in any
setting, and no one but an owner changes their own role.

Someone in groups as well as in the workspace on their own holds the most
of each setting their roles give. Being in one more group never takes
anything away.

## What the apps offer

The apps offer only what your roles may do: a role that makes no
teamspaces has no new teamspace in **Spaces**, one that sees no members no
list of them, one that exports nothing no export. A note in a space you
open below edit access only reads. The apps keep the server's last word
for when they cannot reach it, and the server decides every action.

## Turned off, and older apps

Turned off, each custom role acts as what it starts from, and is kept for
when advanced permissions are on again. The server's answers always name
a role's base too: older apps show it, and the server refuses them what
the custom role takes away. The console's **Features** turns advanced
permissions on only once every node of the server runs this version (see
the [admin guide](../admin/#nodes)).
