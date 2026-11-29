#!/usr/bin/env bash
# Checks a bundle of Nether's Flatpak, in the flatpak-builder container
# where ci.yml and release.yml build it, on a machine of the bundle's
# architecture, x64 or Arm64:
#
#   bash packaging/flatpak/check.sh nether-<version>-linux-<arch>.flatpak
#
# It installs the bundle for the user and checks the sandbox's permissions.
# In the sandbox it finds the app, its SQLite library, entry, icon,
# metadata and license where the manifest puts them, checks that the app is
# for this machine and that the runtime has its loader, and loads the
# libraries Nether needs from the runtime. Then it uninstalls the bundle.
set -euo pipefail

bundle="${1:?usage: check.sh <bundle>}"
id=io.github.fzn0x.Nether

fail() {
  echo "check.sh: $*" >&2
  exit 1
}

case "$(basename "$bundle")" in
  *-linux-amd64.flatpak) want=x86_64 ;;
  *-linux-arm64.flatpak) want=aarch64 ;;
  *) fail "$bundle is not named nether-<version>-linux-<amd64|arm64>.flatpak" ;;
esac
[ "$(uname -m)" = "$want" ] || fail "$bundle is for $want: check it on a machine of that architecture, not $(uname -m)"

flatpak install --user --noninteractive --assumeyes --bundle "$bundle"
flatpak info --user "$id"

echo "== The sandbox's permissions"
permissions="$(flatpak info --user --show-permissions "$id")"
echo "$permissions"
# One "key=a;b;" line per kind, under [Context].
granted() {
  sed -n "s/^$1=//p" <<<"$permissions" | tr ';' '\n' | grep -v '^$' | sort | tr '\n' ' '
}
[ "$(granted shared)" = "ipc network " ] || fail "it shares '$(granted shared)', not ipc and network"
[ "$(granted sockets)" = "fallback-x11 wayland " ] || fail "its sockets are '$(granted sockets)'"
[ "$(granted devices)" = "dri " ] || fail "its devices are '$(granted devices)', not dri"
[ "$(granted filesystems)" = "home " ] || fail "its files are '$(granted filesystems)', not home"

echo "== The app and its files"
flatpak run --user --command=sh "$id" -c "
  set -e
  test -x /app/lib/nether/nether
  test -f /app/lib/nether/libmygo-sqlite3.so
  test -f /app/lib/nether/icon.png
  test \"\$(readlink -f /app/bin/nether)\" = /app/lib/nether/nether
  test -f /app/share/applications/$id.desktop
  grep -qx 'Icon=$id' /app/share/applications/$id.desktop
  test -f /app/share/icons/hicolor/scalable/apps/$id.svg
  test -f /app/share/metainfo/$id.metainfo.xml
  test -f /app/share/licenses/$id/LICENSE
  cat /app/share/applications/$id.desktop
"

# The archive of another architecture, or a loader the runtime lacks,
# would keep Nether from starting.
echo "== The app is for this machine, and its loader is in the runtime"
flatpak run --user --command=python3 "$id" -c '
import os, platform, struct
for path in ["/app/lib/nether/nether", "/app/lib/nether/libmygo-sqlite3.so"]:
    with open(path, "rb") as f:
        elf = f.read()
    if elf[:4] != b"\x7fELF":
        raise SystemExit(f"{path} is not an ELF file")
    machine = {62: "x86_64", 183: "aarch64"}.get(struct.unpack_from("<H", elf, 0x12)[0])
    if machine != platform.machine():
        raise SystemExit(f"{path} is for {machine}, the sandbox runs on {platform.machine()}")
    print(f"{path} is for {machine}")
with open("/app/lib/nether/nether", "rb") as f:
    elf = f.read()
phoff = struct.unpack_from("<Q", elf, 0x20)[0]
phentsize, phnum = struct.unpack_from("<HH", elf, 0x36)
for i in range(phnum):
    kind, _, offset, _, _, size = struct.unpack_from("<IIQQQQ", elf, phoff + i * phentsize)
    if kind == 3:  # PT_INTERP
        loader = bytes(elf[offset : offset + size]).split(b"\0")[0].decode()
        if not os.path.exists(loader):
            raise SystemExit(f"The app asks for {loader}, which the runtime lacks")
        print(f"The app runs on {loader}")
'

echo "== The libraries Nether loads, from the runtime"
flatpak run --user --command=python3 "$id" -c '
import ctypes
for lib in [
    "libgtk-3.so.0", "libgdk-3.so.0", "libglib-2.0.so.0", "libgobject-2.0.so.0",
    "libwebkit2gtk-4.1.so.0", "libjavascriptcoregtk-4.1.so.0", "libsoup-3.0.so.0",
    "/app/lib/nether/libmygo-sqlite3.so",
]:
    ctypes.CDLL(lib)
    print("loaded", lib)
'

flatpak uninstall --user --noninteractive --assumeyes "$id"
echo "check.sh: $bundle installs, holds Nether for $want, and uninstalls"
