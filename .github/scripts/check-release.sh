#!/usr/bin/env bash
# Checks a release's files before the Release workflow publishes them:
#
#   bash .github/scripts/check-release.sh <version> <folder> <notes.md>
#
# The folder holds exactly the files of this version: each download, the
# files installed apps update from, and SHA256SUMS, with none missing and
# none more. The notes name every download.
set -euo pipefail

version=$1
dir=$2
notes=$3

# The desktop app's builds, as mygo build names their folders.
targets=(windows-amd64 darwin-universal linux-amd64)

# What people download, each named in the notes.
downloads=(
  "nether-$version-windows-amd64-setup.exe"
  "nether-$version-macos-universal.dmg"
  "nether-$version-linux-amd64.deb"
  "nether-$version-linux-amd64.AppImage"
  "nether-$version-linux-amd64.flatpak"
  install.sh
  "nether-$version-android.apk"
  "nether-clipper-chrome-$version.zip"
  "nether-clipper-firefox-$version.zip"
  "nether-clipper-firefox-$version.xpi"
  SHA256SUMS
)

# What installed apps update from, under the names their manifests give.
# A delta from an earlier version comes only when it saves a download.
updates=()
for target in "${targets[@]}"; do
  updates+=("update-$target.json" "nether-$version-$target.tar.gz")
done

status=0

for file in "${downloads[@]}" "${updates[@]}"; do
  if [ ! -f "$dir/$file" ]; then
    echo "The release has no $file." >&2
    status=1
  fi
done

for path in "$dir"/*; do
  file="$(basename "$path")"
  listed=0
  for name in "${downloads[@]}" "${updates[@]}"; do
    if [ "$file" = "$name" ]; then
      listed=1
      break
    fi
  done
  for target in "${targets[@]}"; do
    case "$file" in
      nether-*-to-"$version"-"$target".delta) listed=1 ;;
    esac
  done
  if [ "$listed" = 0 ]; then
    echo "$file is not one of the release's files: list it in $0, or leave it out." >&2
    status=1
  fi
done

for file in "${downloads[@]}"; do
  if ! grep -qF -- "$file" "$notes"; then
    echo "The notes do not name $file." >&2
    status=1
  fi
done

if [ "$status" = 0 ]; then
  echo "The release has its $(ls "$dir" | wc -l | tr -d ' ') files, and the notes name each download."
fi
exit "$status"
