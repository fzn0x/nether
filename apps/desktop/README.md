# @nether/desktop

The desktop app for Windows, macOS and Linux, built with
[MyGO](https://github.com/egoist/mygo). It keeps the vault as Markdown files
in a folder the user chooses, and works with no account and no server.

Its window shows the Nether UI as a web page, built by Vite from `src/`,
and the page calls the Go services in `main.go` through the client that
`mygo generate` writes to `src/mygo.ts`. Go keeps to what only the desktop
can do: the vault folder, the file watcher, SQLite and the operating
system. See [ADR 0004](../../docs/adr/0004-desktop-on-mygo.md).

## Develop

You need Go 1.27, Node.js and pnpm. MyGO uses no cgo, so there is no C
compiler to install. To run the app, Linux needs GTK 3 and WebKitGTK 4.1
(`sudo apt install libwebkit2gtk-4.1-0` on Debian and Ubuntu), and
Windows 10 the WebView2 Runtime, which Windows 11 includes.

```sh
pnpm --filter @nether/desktop dev         # go tool mygo dev: the app, reloading as you edit
pnpm --filter @nether/desktop build:app   # go tool mygo build: the app and its installer in build/
```

`go tool mygo` runs the MyGO command at the version `go.mod` pins.

## Tests

```sh
go test ./...                             # the Go side
pnpm --filter @nether/desktop typecheck
pnpm --filter @nether/desktop test:e2e    # the page in Chromium, with Playwright
```

After changing a bound Go service, run `pnpm --filter @nether/desktop
generate` and commit the new `src/mygo.ts`; CI fails when it is out of
date.

## Packages

`go tool mygo build` writes, for each platform in `build/`:

| Platform | Packages |
| --- | --- |
| Windows, x64 and Arm64 | the app and its installer, `Nether Setup <version> <arch>.exe` |
| macOS | the app, universal for Intel and Apple silicon, and its disk image |
| Linux, x64 and Arm64 | the app, its Debian package, and an archive with `install.sh`, which installs it for the user and lets it update itself |

MyGO needs no cgo, so one machine builds them all, for example
`go tool mygo build -platform windows/arm64,linux/arm64`; only the disk
image needs macOS. `.github/scripts/check-arch.sh build/<target>` checks
that a build's programs are of its architecture, and
`sh packaging/check-deb.sh <package>` installs a Debian package with apt,
checks it, and removes it, on a machine without Nether.

`sh packaging/portable.sh build/windows-<arch>` zips a Windows build's
files, those the setup installs, into one Nether folder, to run from
wherever it is unpacked; like an installed copy, it updates itself when its
folder can be written. `packaging/check-setup.ps1 -Setup <setup> -Version
<version> -Portable <zip>` installs the setup silently, checks it and the
zip, and uninstalls it, on a Windows machine without Nether.

A release attaches its own install scripts, in place of the `install.sh`
mygo build writes, with the release's version written into each:
`packaging/install.sh` for Linux and macOS, and `packaging/install.ps1` for
Windows. Each checks its download against the release's `SHA256SUMS`, and
takes `--version`, `--from` and `--uninstall` (`-Version`, `-From` and
`-Uninstall`). `install.sh` installs where mygo build's did,
`~/.local/nether.app`, so the app's updates and earlier installs find it,
and on macOS it installs the app of the release's archive into
Applications. `install.ps1` runs the setup for the machine silently.
`bash packaging/check-installers.sh <version> <folder>` and
`packaging/check-installers.ps1 -Version <version> -From <folder>` install
from a folder of a release's files, check the install and remove it, on a
machine without Nether.

On Linux, more packages are made from the Linux build's own files, as CI
does for every change, each on a machine of the build's architecture:

```sh
sh packaging/rpm.sh build/linux-<arch>        # nether-<version>-linux-<arch>.rpm
sh packaging/appimage.sh build/linux-<arch>   # nether-<version>-linux-<arch>.AppImage
# The Flatpak packs the build's archive, from packaging/flatpak/dist/.
mkdir -p packaging/flatpak/dist
cp build/linux-<arch>/nether-<version>-linux-<arch>.tar.gz packaging/flatpak/dist/nether-linux-<arch>.tar.gz
flatpak-builder --user --install out packaging/flatpak/io.github.fzn0x.Nether.yml
```

The rpm holds the Debian package's files, packed again with nfpm, and the
AppImage the app with its SQLite library; both scripts download their
tools, pinned by SHA-256. The Flatpak runs on the GNOME 51 runtime. All of
them use the system's, or the Flatpak runtime's, GTK and WebKitGTK.
`sh packaging/check-rpm.sh <rpm>` installs the rpm with dnf in a Fedora
container (it needs Docker), checks it, and removes it;
`sh packaging/check-appimage.sh <AppImage>` unpacks an AppImage and checks
that it holds the app of its architecture; and
`bash packaging/flatpak/check.sh <bundle>` installs a Flatpak bundle,
checks its permissions, its files and its architecture, loads its
libraries in the sandbox, and uninstalls it.

A release names each download `nether-<version>-<os>-<arch>[-kind].<ext>`
from its build folder, `build/<target>/`:

| Download | Name |
| --- | --- |
| The Windows installer | `nether-<version>-windows-amd64-setup.exe`, `nether-<version>-windows-arm64-setup.exe` |
| The portable zip | `nether-<version>-windows-amd64-portable.zip`, `nether-<version>-windows-arm64-portable.zip` |
| The macOS disk image | `nether-<version>-macos-universal.dmg` |
| The Debian package | `nether-<version>-linux-amd64.deb`, `nether-<version>-linux-arm64.deb` |
| The rpm | `nether-<version>-linux-amd64.rpm`, `nether-<version>-linux-arm64.rpm` |
| The AppImage | `nether-<version>-linux-amd64.AppImage`, `nether-<version>-linux-arm64.AppImage` |
| The Flatpak bundle | `nether-<version>-linux-amd64.flatpak`, `nether-<version>-linux-arm64.flatpak` |

The files installed apps update from keep the names `mygo build` gives
them, since each manifest names its own archive and deltas:
`update-<target>.json`, `nether-<version>-<target>.tar.gz` and
`nether-<from>-to-<version>-<target>.delta`.

Each release also writes the Homebrew cask `nether`, for
`brew install --cask fzn0x/tap/nether`, from the disk image, and the Scoop
manifest `nether.json`, for `scoop install fzn0x/nether`, from the portable
zips: `bash packaging/render-packages.sh <version> <folder> <out>` fills
`packaging/homebrew/nether.rb.in` and `packaging/scoop/nether.json.in`
with the SHA-256 of those downloads. Once the release is out, its packages
job puts them in [fzn0x/homebrew-tap](https://github.com/fzn0x/homebrew-tap)
and [fzn0x/scoop-bucket](https://github.com/fzn0x/scoop-bucket) with the
`PACKAGES_TOKEN` secret, a fine-grained token that can write the contents
of those two repositories only. Both kinds of install update themselves,
and `brew upgrade` and `scoop update` update them too
([ADR 0091](../../docs/adr/0091-homebrew-and-scoop-installs-update-themselves-and-their-package-manager-updates-them-too.md)).

## Updates

The app updates itself through MyGO's updater once it is built with an
update key; until then, it checks for nothing and the command palette
offers no update commands. A maintainer sets it up once:

1. `go tool mygo keygen` writes the key pair; keep the secret key in a
   password manager and in the repository's CI secrets as
   `MYGO_UPDATER_PRIVATE_KEY`.
2. Add `"updates": { "publicKey": "…", "github": "fzn0x/nether" }` to
   `mygo.json`.
3. Release with `MYGO_UPDATER_PRIVATE_KEY` set, which signs each
   platform's build and writes its update manifest.

The app checks in the background, and the command palette turns the
checks off or on and checks now. Apps a package manager installed, from
the Debian package, the rpm or the Flatpak, are updated by it instead.

## The icon

`resources/icon.png` is rendered from `icon.svg` by
`pnpm --filter @nether/desktop icon`.
