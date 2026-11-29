# 0091. Homebrew and Scoop installs update themselves, and their package manager updates them too

- Status: Accepted
- Date: 2026-11-29

## Context

From 0.2.1 each release writes a Homebrew cask, `nether` in the tap
fzn0x/homebrew-tap, and a Scoop manifest, `nether.json` in the bucket
fzn0x/scoop-bucket (#267). Both install a download the release has anyway:
the cask installs `Nether.app` from the macOS disk image, and the manifest
unpacks the Windows portable zip, x64 or Arm64, into Scoop's folder.

Nether updates itself through MyGO's updater, from the signed archives and
manifests of the latest release (the desktop app's
[README](../../apps/desktop/README.md#updates)). The updater runs wherever
the app can write next to itself: an app bundle
in /Applications of an administrator, or a folder the user owns. Where it
cannot, as for the Debian package and the rpm in /opt, or the Flatpak, the
package manager updates it instead and the app says so.

A cask installs into /Applications, and Scoop into the user's
`~\scoop\apps\nether`. The app can write in both, so its updater runs
there, as it does for a copy from the disk image or the zip. Homebrew and
Scoop also update apps on `brew upgrade` and `scoop update`, from the
version in the cask or the manifest.

## Decision

Both kinds of install update themselves, asking first as any other copy
does, and their package manager updates them too.

- The cask has no `auto_updates true`, as MixMusic's has none: `brew
  outdated` lists Nether when its cask is newer, and `brew upgrade`
  installs the new disk image's app. When the app has updated itself
  first, `brew upgrade` installs the same version again, which changes
  nothing a user keeps.
- The manifest installs the portable zip as it is. When the app updates
  itself, the files in Scoop's version folder are of the newer version
  until `scoop update nether` installs that version into a folder of its
  own.
- Settings stay in Nether's folder of the user's configuration
  (`~/Library/Application Support/Nether`, `%APPDATA%\Nether`), which both
  versions read, and vaults are folders the user chose. Neither package
  manager removes them on uninstall; `brew uninstall --zap` removes
  Nether's own folders, never a vault.
- The manifest's notes and the READMEs of the tap and the bucket say that
  Nether updates itself, and how the package manager updates it.

## Alternatives

- **`auto_updates true` in the cask.** The cookbook asks for it when an app
  downloads and installs its own updates. `brew upgrade` then skips Nether
  unless `--greedy`, and `brew outdated` stops listing it. Nether's own
  updater asks before it installs, and some people never open the app
  between releases, so `brew upgrade` is the only update they run. We keep
  MixMusic's choice, which lets both work.
- **Turn the updater off under a package manager.** MyGO's updater cannot
  tell a cask or a Scoop folder from a copy the user put there, so Nether
  would have to guess from its own path, and a user who installed with
  Homebrew would get no update until they ran `brew upgrade`. It would
  need its own tests and settings, for little gain.
- **A Scoop manifest of the setup.** The setup installs into
  `%LOCALAPPDATA%\Programs\Nether`, the Start menu and Settings, outside
  the folder Scoop keeps track of. The portable zip holds the same files.

## Consequences

- Homebrew and Scoop may list a version older than the one that runs,
  until the next `brew upgrade` or `scoop update`. Both then install the
  newest release.
- A cask or a manifest never needs a change for the app's updates to
  keep working.
- If MyGO's updater learns to tell a package manager's install, revisit
  turning it off there.
