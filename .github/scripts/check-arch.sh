#!/usr/bin/env bash
# Checks that the programs of a desktop build are made for its target's
# architecture, as CI and the Release workflow do after each build:
#
#   bash .github/scripts/check-arch.sh apps/desktop/build/<target>
#
# MyGO compiles every platform from any machine, so a wrong GOARCH or a
# library of the wrong architecture would only show on someone's device.
set -euo pipefail

dir=${1%/}
target="$(basename "$dir")"

case "$target" in
  windows-amd64) files=(Nether.exe mygo-sqlite3.dll) want=("PE32+" "x86-64") ;;
  # file 5.45 says ARM64, and older ones Aarch64.
  windows-arm64) files=(Nether.exe mygo-sqlite3.dll) want=("PE32+" "ARM64|Aarch64") ;;
  linux-amd64) files=(nether libmygo-sqlite3.so) want=("ELF 64-bit" "x86-64") ;;
  linux-arm64) files=(nether libmygo-sqlite3.so) want=("ELF 64-bit" "ARM aarch64") ;;
  darwin-universal)
    files=(Nether.app/Contents/MacOS/Nether Nether.app/Contents/Resources/libmygo-sqlite3.dylib)
    want=("universal binary with 2 architectures" "arm64" "x86_64") ;;
  *)
    echo "No architecture is known for $target: add it to $0." >&2
    exit 1 ;;
esac

status=0
for file in "${files[@]}"; do
  if [ ! -f "$dir/$file" ]; then
    echo "$target has no $file." >&2
    status=1
    continue
  fi
  kind="$(file -b "$dir/$file")"
  # Each wanted word is there, or one of its forms split by |.
  for word in "${want[@]}"; do
    found=0
    IFS='|' read -ra forms <<<"$word"
    for form in "${forms[@]}"; do
      case "$kind" in *"$form"*) found=1 ;; esac
    done
    if [ "$found" = 0 ]; then
      echo "$target/$file is not for $target: $kind" >&2
      status=1
      break
    fi
  done
  echo "$target/$file: $kind"
done

# A Debian package says its architecture, which apt installs it for.
if [ "${target%%-*}" = linux ]; then
  for deb in "$dir"/*.deb; do
    [ -e "$deb" ] || continue
    arch="$(dpkg-deb -f "$deb" Architecture)"
    if [ "$arch" != "${target#linux-}" ]; then
      echo "$(basename "$deb") is for $arch, not ${target#linux-}." >&2
      status=1
    fi
    echo "$(basename "$deb"): Architecture $arch"
  done
fi

exit "$status"
