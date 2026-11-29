#!/bin/sh
# Makes the portable zip of a Windows build of the app: one Nether folder
# with the files the setup installs, the app, its SQLite library and its
# icon, to unpack anywhere and run from there.
#
#   sh packaging/portable.sh build/windows-amd64
#
# It writes nether-<version>-windows-<arch>-portable.zip into the build
# folder, the name the release gives it. A copy whose folder can be written
# updates itself, as an installed one does.
set -eu

build=${1%/}
here=$(cd "$(dirname "$0")" && pwd)
version=$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' "$here/../mygo.json")
target=$(basename "$build")
case "$target" in
  windows-*) ;;
  *) echo "$build is not a Windows build." >&2; exit 1 ;;
esac
zip="nether-$version-$target-portable.zip"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

mkdir "$work/Nether"
# What the setup installs: everything mygo build puts beside the app,
# but the setup itself and the files updates come from.
for file in "$build"/*; do
  case "$(basename "$file")" in
    *Setup*.exe | *.tar.gz | *.delta | update-*.json | *.zip) ;;
    *) cp -R "$file" "$work/Nether/" ;;
  esac
done
for file in Nether.exe mygo-sqlite3.dll; do
  if [ ! -f "$work/Nether/$file" ]; then
    echo "$build has no $file." >&2
    exit 1
  fi
done

rm -f "$build/$zip"
out=$(cd "$build" && pwd)/$zip
(cd "$work" && python3 -m zipfile -c "$out" Nether)
echo "$zip: $(cd "$work/Nether" && ls | tr '\n' ' ')"
