#!/usr/bin/env bash
# Checks a release's files before the Release workflow publishes them:
#
#   bash .github/scripts/check-release.sh <version> <folder> <notes.md>
#
# The folder holds exactly the files of this version: each download, the
# files installed apps update from, and SHA256SUMS, with none missing and
# none more. Each update manifest is of this version and names only files
# of this release. The notes name every download. A Flatpak may be
# missing, when its job failed: the notes then leave it out.
set -euo pipefail

version=$1
dir=$2
notes=$3

# Where the manifests say the release is: the updates of mygo.json.
root="$(cd "$(dirname "$0")/../.." && pwd)"
repo="$(jq -r .updates.github "$root/apps/desktop/mygo.json")"
base="https://github.com/$repo/releases/download/v$version/"

# The desktop app's builds, as mygo build names their folders.
targets=(windows-amd64 windows-arm64 darwin-universal linux-amd64 linux-arm64)

# What people download, each named in the notes.
downloads=(
  "nether-$version-windows-amd64-setup.exe"
  "nether-$version-windows-arm64-setup.exe"
  "nether-$version-windows-amd64-portable.zip"
  "nether-$version-windows-arm64-portable.zip"
  "nether-$version-macos-universal.dmg"
  "nether-$version-linux-amd64.deb"
  "nether-$version-linux-arm64.deb"
  "nether-$version-linux-amd64.rpm"
  "nether-$version-linux-arm64.rpm"
  "nether-$version-linux-amd64.AppImage"
  "nether-$version-linux-arm64.AppImage"
  install.sh
  install.ps1
  "nether-$version-android.apk"
  "nether-clipper-chrome-$version.zip"
  "nether-clipper-firefox-$version.zip"
  "nether-clipper-firefox-$version.xpi"
  SHA256SUMS
)

# Downloads a release goes out without, when their job failed.
optional=(
  "nether-$version-linux-amd64.flatpak"
  "nether-$version-linux-arm64.flatpak"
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
  for name in "${downloads[@]}" "${optional[@]}" "${updates[@]}"; do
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

# Each app reads update-<target>.json, then downloads what it names: its
# archive, or a delta from the version it runs. The first release of a
# target has no deltas.
for target in "${targets[@]}"; do
  manifest="$dir/update-$target.json"
  [ -f "$manifest" ] || continue
  got="$(jq -r .version "$manifest")"
  if [ "$got" != "$version" ]; then
    echo "update-$target.json is of version $got, not $version." >&2
    status=1
  fi
  url="$(jq -r .url "$manifest")"
  if [ "$url" != "${base}nether-$version-$target.tar.gz" ]; then
    echo "update-$target.json names $url, not ${base}nether-$version-$target.tar.gz." >&2
    status=1
  fi
  for url in $(jq -r '(.deltas // [])[].url' "$manifest"); do
    file="${url#"$base"}"
    if [ "$file" = "$url" ] || [ ! -f "$dir/$file" ]; then
      echo "update-$target.json names $url, which this release does not have." >&2
      status=1
    fi
  done
done

for file in "${downloads[@]}"; do
  if ! grep -qF -- "$file" "$notes"; then
    echo "The notes do not name $file." >&2
    status=1
  fi
done

for file in "${optional[@]}"; do
  if [ -f "$dir/$file" ]; then
    if ! grep -qF -- "$file" "$notes"; then
      echo "The notes do not name $file." >&2
      status=1
    fi
  else
    echo "The release goes out without $file." >&2
    if grep -qF -- "$file" "$notes"; then
      echo "The notes name $file, which the release does not have." >&2
      status=1
    fi
  fi
done

if [ "$status" = 0 ]; then
  echo "The release has its $(ls "$dir" | wc -l | tr -d ' ') files, and the notes name each download."
fi
exit "$status"
