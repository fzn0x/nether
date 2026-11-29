#!/usr/bin/env bash
# Writes the release's Homebrew cask and Scoop manifest, as the Release
# workflow does:
#
#   bash apps/desktop/packaging/render-packages.sh VERSION FOLDER OUTDIR
#
# FOLDER holds the release's files and its SHA256SUMS. OUTDIR gets
# nether.rb, for the tap fzn0x/homebrew-tap, with the disk image's
# SHA-256, and nether.json, for the bucket fzn0x/scoop-bucket, with the
# portable zips'. Both come from the templates in packaging/homebrew and
# packaging/scoop. A file the release lacks stops it, so no manifest ever
# points at a download that is not there. It checks the cask's Ruby and
# the manifest's JSON where ruby and python3 are installed.
set -euo pipefail

if [ $# -ne 3 ]; then
  echo "usage: $0 VERSION FOLDER OUTDIR" >&2
  exit 2
fi
version="$1"
folder="$2"
outdir="$3"
here="$(cd "$(dirname "$0")" && pwd)"

# The SHA-256 of the release's file NAME, from SHA256SUMS.
sha256_of() {
  local sum
  sum="$(awk -v name="$1" '$2 == name || $2 == "*" name { print $1 }' "$folder/SHA256SUMS")"
  if ! [[ "$sum" =~ ^[0-9a-f]{64}$ ]]; then
    echo "render-packages: SHA256SUMS has no line for $1" >&2
    exit 1
  fi
  if [ ! -f "$folder/$1" ]; then
    echo "render-packages: the release has no $1" >&2
    exit 1
  fi
  echo "$sum"
}

dmg="$(sha256_of "nether-$version-macos-universal.dmg")"
amd64="$(sha256_of "nether-$version-windows-amd64-portable.zip")"
arm64="$(sha256_of "nether-$version-windows-arm64-portable.zip")"
mkdir -p "$outdir"
sed -e "s/@VERSION@/$version/g" -e "s/@DMG_SHA256@/$dmg/g" \
  "$here/homebrew/nether.rb.in" > "$outdir/nether.rb"
sed -e "s/@VERSION@/$version/g" -e "s/@AMD64_ZIP_SHA256@/$amd64/g" -e "s/@ARM64_ZIP_SHA256@/$arm64/g" \
  "$here/scoop/nether.json.in" > "$outdir/nether.json"
if grep -n '@[A-Z0-9_]*@' "$outdir/nether.rb" "$outdir/nether.json"; then
  echo "render-packages: a placeholder was left unfilled" >&2
  exit 1
fi
if command -v ruby > /dev/null 2>&1; then
  ruby -c "$outdir/nether.rb" > /dev/null
  echo "render-packages: the cask's Ruby parses"
fi
if command -v python3 > /dev/null 2>&1; then
  python3 -m json.tool "$outdir/nether.json" > /dev/null
  echo "render-packages: the manifest's JSON parses"
fi
echo "$outdir/nether.rb"
echo "$outdir/nether.json"
