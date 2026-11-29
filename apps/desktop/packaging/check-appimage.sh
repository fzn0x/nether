#!/bin/sh
# Checks Nether's AppImage on a machine of its architecture, as CI and the
# Release workflow do: it unpacks, with no FUSE, and holds its entry, its
# icon, and the app and its SQLite library, of its architecture.
#
#   sh packaging/check-appimage.sh path/to/nether-<version>-linux-<arch>.AppImage
set -eu

appimage=$(readlink -f "$1")
name=$(basename "$appimage")
here=$(cd "$(dirname "$0")" && pwd)

case "$name" in
  *-linux-amd64.AppImage) target=linux-amd64 machine=x86_64 runtime=x86-64 ;;
  *-linux-arm64.AppImage) target=linux-arm64 machine=aarch64 runtime="ARM aarch64" ;;
  *) echo "$name is named for no architecture." >&2; exit 1 ;;
esac
if [ "$(uname -m)" != "$machine" ]; then
  echo "$name is for $machine, and this machine is $(uname -m)." >&2
  exit 1
fi

# The runtime it starts with, an ELF program of its architecture.
kind=$(file -b "$appimage")
echo "$name: $kind"
case "$kind" in
  *ELF*"$runtime"*) ;;
  *) echo "$name does not start with a runtime for $machine." >&2; exit 1 ;;
esac

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
chmod +x "$appimage"
(cd "$work" && "$appimage" --appimage-extract > /dev/null)
root="$work/squashfs-root"

status=0
for path in AppRun nether.desktop nether.png .DirIcon usr/lib/nether/icon.png; do
  if [ ! -e "$root/$path" ]; then
    echo "$name has no $path." >&2
    status=1
  fi
done
[ -x "$root/AppRun" ] || { echo "$name's AppRun is not a program." >&2; status=1; }

# The app and its library, checked as a build of its target is.
mv "$root/usr/lib/nether" "$work/$target"
bash "$here/../../../.github/scripts/check-arch.sh" "$work/$target" || status=1

if [ "$status" = 0 ]; then
  echo "$name unpacks, and holds the app for $machine."
fi
exit "$status"
