Nether is the local-first note taking app that you truly own, with a
server that syncs it on a machine you control. Your notes stay plain
Markdown files in a folder you choose, and the app works fully offline
with no account.

This release completes Nether's enterprise features, all free, and brings
its first integrations.

Workspaces get advanced permissions. Owners make custom roles that adjust
a built-in one. Teamspaces and pages can be given to groups, a
workspace's own or a directory's. And a workspace can keep its sharing
within its email domains: invitations, access and share links stay there.

Nether's own plugins now reach other services, each off until a vault
turns it on. Calendars come from ICS feeds, CalDAV servers such as
iCloud and Fastmail, and Google Calendar. GitHub issues and pull requests
preview and list in notes. Google Docs and Sheets copy into a note. Slack
messages and threads clip into one, and Slack channels hear of changed
notes. Each connects with your own account, kept on your device or sealed
on your server. Admins may bring their organization's own GitHub, Google
and Slack apps.

It also fixes a large vault on the desktop that could miss another app's
edits for minutes after it opened, a feature turned on in the console that
could read as off for a few seconds, and two smaller bugs in comments and
on Android.

## Get it

| System | Download |
| --- | --- |
| Windows 10 and 11 (x64) | [nether-{version}-windows-amd64-setup.exe]({url}/nether-{version}-windows-amd64-setup.exe) |
| Windows 11 on Arm | [nether-{version}-windows-arm64-setup.exe]({url}/nether-{version}-windows-arm64-setup.exe) |
| Windows, without installing | [nether-{version}-windows-amd64-portable.zip]({url}/nether-{version}-windows-amd64-portable.zip), or [the Arm64 zip]({url}/nether-{version}-windows-arm64-portable.zip): unpack its Nether folder anywhere and open `Nether.exe` |
| macOS 12 or later (Apple silicon and Intel) | [nether-{version}-macos-universal.dmg]({url}/nether-{version}-macos-universal.dmg) |
| Windows, in one line | In PowerShell: `irm https://github.com/fzn0x/nether/releases/latest/download/install.ps1 \| iex`. It installs the setup for your machine, x64 or Arm64, checked against `SHA256SUMS`; `-Uninstall` removes it |
| macOS and Linux (x64 and Arm64), in one line | `curl -fsSL https://github.com/fzn0x/nether/releases/latest/download/install.sh \| sh`. It installs Nether for you, checked against `SHA256SUMS`: on Linux in `~/.local`, on macOS in Applications; `sh install.sh --uninstall` removes it |
| Debian and Ubuntu (x64) | [nether-{version}-linux-amd64.deb]({url}/nether-{version}-linux-amd64.deb) |
| Debian and Ubuntu (Arm64) | [nether-{version}-linux-arm64.deb]({url}/nether-{version}-linux-arm64.deb) |
| Fedora, openSUSE and other RPM systems (x64) | [nether-{version}-linux-amd64.rpm]({url}/nether-{version}-linux-amd64.rpm) |
| Fedora, openSUSE and other RPM systems (Arm64) | [nether-{version}-linux-arm64.rpm]({url}/nether-{version}-linux-arm64.rpm) |
| Linux, any (x64) | [nether-{version}-linux-amd64.AppImage]({url}/nether-{version}-linux-amd64.AppImage) |
| Linux, any (Arm64) | [nether-{version}-linux-arm64.AppImage]({url}/nether-{version}-linux-arm64.AppImage) |
| Linux, sandboxed (x64) | [nether-{version}-linux-amd64.flatpak]({url}/nether-{version}-linux-amd64.flatpak): `flatpak install ./nether-{version}-linux-amd64.flatpak`, which fetches the GNOME runtime from Flathub the first time |
| Linux, sandboxed (Arm64) | [nether-{version}-linux-arm64.flatpak]({url}/nether-{version}-linux-arm64.flatpak): `flatpak install ./nether-{version}-linux-arm64.flatpak`, which fetches the GNOME runtime from Flathub the first time |
| macOS, with Homebrew | `brew install --cask fzn0x/tap/nether` |
| Windows, with Scoop | `scoop bucket add fzn0x https://github.com/fzn0x/scoop-bucket`, then `scoop install fzn0x/nether` |
| The server (amd64 and arm64) | `ghcr.io/fzn0x/nether-server:{version}`, started with PostgreSQL and Valkey by the [`docker-compose.yml`](https://github.com/fzn0x/nether/blob/v{version}/deploy/docker/docker-compose.yml): see [Run a server](https://fzn0x.github.io/nether/self-hosting/) |
| The server on Kubernetes | `helm install nether oci://ghcr.io/fzn0x/charts/nether --version {version}`: see [Kubernetes](https://fzn0x.github.io/nether/kubernetes/) |
| Android 7 or later | [nether-{version}-android.apk]({url}/nether-{version}-android.apk), installed over the last one; see [On Android](https://fzn0x.github.io/nether/install/#on-android) |
| iPhone and iPad, iOS 16.4 or later | Built from the source on a Mac with Xcode and a free Apple ID: see [On iPhone and iPad](https://fzn0x.github.io/nether/install/#on-iphone-and-ipad) |
| The web clipper | Chrome, Edge and Brave: [nether-clipper-chrome-{version}.zip]({url}/nether-clipper-chrome-{version}.zip); Firefox: [nether-clipper-firefox-{version}.xpi]({url}/nether-clipper-firefox-{version}.xpi), or [the ZIP]({url}/nether-clipper-firefox-{version}.zip) to load for a session. See [Web clipper](https://fzn0x.github.io/nether/clipper/) |

Nether installed from the Windows installer, the macOS disk image or an
install script updates itself, asking first; it can be turned off.
So does a portable copy from the zip, when its folder can be written.
The Debian package, the rpm, the AppImage and the Flatpak do not:
download the next release when it comes. On Linux, Nether needs GTK 3 and
WebKitGTK 4.1, which the Debian package and the rpm bring (`sudo apt
install libwebkit2gtk-4.1-0` on Debian and Ubuntu for the others); on
Windows 10, the WebView2 Runtime, which Windows 11 has. `SHA256SUMS`
lists every file's checksum.

### A server of your own

In a folder with the release's `docker-compose.yml`, `docker compose up -d`
starts the server on `http://127.0.0.1:3000`. Open it in a browser, or
connect the desktop app to it, and set it up with the code in its log
(`docker compose logs server`). Put it behind HTTPS before others use it;
the guide shows how.

### The first time you open the app

These builds are not code signed yet, so your system asks before opening
them the first time:

- **Windows**: SmartScreen says "Windows protected your PC". Click **More
  info**, then **Run anyway**.
- **macOS**: macOS says Nether cannot be opened. Open **System Settings**,
  **Privacy & Security**, and click **Open Anyway** beside Nether; or run
  `xattr -dr com.apple.quarantine /Applications/Nether.app`.
- **Linux**: make the AppImage executable, `chmod +x nether-{version}-linux-*.AppImage`.
