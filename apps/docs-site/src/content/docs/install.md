---
title: Install
description: Download Nether for Windows, macOS, Linux, Android or iPhone, and open it.
---

The desktop app keeps notes on your computer, offline, with no account. A
[server](../self-hosting/) adds sync and sharing.

## Desktop

Download from the
[latest release](https://github.com/fzn0x/nether/releases/latest).

| System | Download |
| --- | --- |
| Windows 10 and 11 (x64) | [The Windows installer](https://github.com/fzn0x/nether/releases/download/v0.2.1/nether-0.2.1-windows-amd64-setup.exe) |
| Windows 11 on Arm | [The Windows installer for Arm64](https://github.com/fzn0x/nether/releases/download/v0.2.1/nether-0.2.1-windows-arm64-setup.exe) |
| Windows, without installing | [The portable zip](https://github.com/fzn0x/nether/releases/download/v0.2.1/nether-0.2.1-windows-amd64-portable.zip), or [the Arm64 zip](https://github.com/fzn0x/nether/releases/download/v0.2.1/nether-0.2.1-windows-arm64-portable.zip): unpack its Nether folder anywhere and open `Nether.exe` |
| macOS 12 or later (Apple silicon and Intel) | [The disk image](https://github.com/fzn0x/nether/releases/download/v0.2.1/nether-0.2.1-macos-universal.dmg) |
| Debian and Ubuntu | [The Debian package for x64](https://github.com/fzn0x/nether/releases/download/v0.2.1/nether-0.2.1-linux-amd64.deb), or [for Arm64](https://github.com/fzn0x/nether/releases/download/v0.2.1/nether-0.2.1-linux-arm64.deb) |
| Fedora, openSUSE and other RPM systems | [The rpm for x64](https://github.com/fzn0x/nether/releases/download/v0.2.1/nether-0.2.1-linux-amd64.rpm), or [for Arm64](https://github.com/fzn0x/nether/releases/download/v0.2.1/nether-0.2.1-linux-arm64.rpm) |
| Linux, any | [The AppImage for x64](https://github.com/fzn0x/nether/releases/download/v0.2.1/nether-0.2.1-linux-amd64.AppImage), or [for Arm64](https://github.com/fzn0x/nether/releases/download/v0.2.1/nether-0.2.1-linux-arm64.AppImage) |
| Linux, sandboxed | [The Flatpak for x64](https://github.com/fzn0x/nether/releases/download/v0.2.1/nether-0.2.1-linux-amd64.flatpak), or [for Arm64](https://github.com/fzn0x/nether/releases/download/v0.2.1/nether-0.2.1-linux-arm64.flatpak): `flatpak install ./nether-0.2.1-linux-amd64.flatpak`, which fetches the GNOME runtime from Flathub the first time |

`SHA256SUMS` lists every checksum. Linux needs GTK 3 and WebKitGTK 4.1,
which the deb, rpm and Flatpak bring. For the AppImage on Debian, run
`sudo apt install libwebkit2gtk-4.1-0`. Windows 10 needs the WebView2
Runtime.

### Install in one line

Windows, in PowerShell, checked against `SHA256SUMS`:

```powershell
irm https://github.com/fzn0x/nether/releases/latest/download/install.ps1 | iex
```

macOS and Linux, checked the same way. Linux installs in your home folder
with no root, as the `nether` command.

```sh
curl -fsSL https://github.com/fzn0x/nether/releases/latest/download/install.sh | sh
```

Remove it with `sh install.sh --uninstall` or `install.ps1 -Uninstall`,
which keeps settings and vaults. Pick a version with `--version 0.2.1` or
`-Version 0.2.1`.

### Homebrew and Scoop

```sh
brew install --cask fzn0x/tap/nether
```

```powershell
scoop bucket add fzn0x https://github.com/fzn0x/scoop-bucket
scoop install fzn0x/nether
```

### Open it the first time

The builds are not code signed yet.

- **Windows**: at "Windows protected your PC", click **More info**, then
  **Run anyway**.
- **macOS**: in **System Settings**, **Privacy & Security**, click **Open
  Anyway**. Or run `xattr -dr com.apple.quarantine /Applications/Nether.app`.
- **Linux**: run `chmod +x nether-0.2.1-linux-*.AppImage`.

Then choose **Open a folder**. See [Vaults and folders](../vaults/).

### Updates

Installers, the disk image, install scripts, Homebrew, Scoop and writable
portable copies ask before updating. **Settings**, **Check for updates…**
checks now. **Turn automatic update checks off** stops checks. The deb, rpm,
AppImage and Flatpak do not update themselves.

## Android

Each release has `nether-<version>-android.apk` for Android 7 and later.
It is free, with no store or account.

1. Open the APK on the phone. Allow your browser or files app to install
   apps when asked.
2. Name a vault. It is a folder of Markdown notes in the app's storage.

Every APK is signed with one key, so a new one installs over the old and
keeps your vaults. The certificate's SHA-256 is
`4D:41:BA:99:71:85:85:75:FF:88:BE:AC:1B:87:D2:C6:95:8C:DA:0F:22:F5:B7:47:45:9F:90:32:78:55:4B:EB`,
shown by `apksigner verify --print-certs`.

To sync, choose **Sign in to a server**, then tap a workspace. See
[Servers and sync](../servers/). For the icon shortcuts and sharing into
Nether, see [Writing](../writing/#capture-on-a-phone).

## iPhone and iPad

The iOS app is free and in no store. Build it on a Mac with Xcode 26, for
iOS 16.4 and later. A free Apple ID signs it.

1. In Xcode's settings, under **Accounts**, add your Apple ID.
2. In `apps/mobile/ios`, make `nether.local.xcconfig`, which git ignores,
   with `NETHER_BUNDLE_ID = com.yourname.nether`. Use a name no one else
   uses.
3. Run `pnpm install` and `pnpm --filter @nether/mobile build`.
4. Open `apps/mobile/ios/App/App.xcodeproj`. Under **Signing &
   Capabilities**, choose your personal team for the `App` and
   `ShareExtension` targets. Run it on your phone.

The app runs 7 days. Run it from Xcode again to renew it. Your vaults stay.
If your free team refuses the App Group, open an
[issue](https://github.com/fzn0x/nether/issues/new?template=bug_report.yml).

Vaults live in the app's Documents, under On My iPhone, Nether in the Files
app. Sign-in, shortcuts and sharing work as on Android. The share extension
and app share the App Group `group.` plus your bundle ID.

## Build from source

You need Node.js 24, pnpm 10 and Go 1.27.

```sh
git clone https://github.com/fzn0x/nether.git
cd nether
pnpm install
pnpm --filter @nether/desktop dev
```

See [CONTRIBUTING.md](https://github.com/fzn0x/nether/blob/main/CONTRIBUTING.md).
