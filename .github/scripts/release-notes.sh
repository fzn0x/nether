#!/usr/bin/env bash
# Writes a release's notes, as the Release workflow publishes them:
#
#   bash .github/scripts/release-notes.sh <version> <folder> <notes.md>
#
# The notes are .github/release-notes.md with the version and the
# release's address filled in, less the row of a Flatpak the folder lacks;
# then the version's section of CHANGELOG.md; then a Full Changelog link
# from the tag before. Release pages break lines where the file does, so
# each wrapped paragraph and bullet is joined into one line, but code
# blocks, headings and tables stay as they are. Run it in a clone with the
# tags (checkout's fetch-depth: 0).
set -euo pipefail

version=$1
dir=$2
out=$3
root="$(cd "$(dirname "$0")/../.." && pwd)"
repo="${GITHUB_REPOSITORY:-fzn0x/nether}"
url="https://github.com/$repo/releases/download/v$version"

grep -q "^## \[$version\]" "$root/CHANGELOG.md" || {
  echo "release-notes: CHANGELOG.md has no section for $version" >&2
  exit 1
}

# The release's tag, or HEAD in a dry run, which has none, and the newest
# tag before it.
tag="v$version"
if git -C "$root" rev-parse -q --verify "refs/tags/$tag" > /dev/null; then
  head="$tag"
  before="$tag^"
else
  head="$(git -C "$root" rev-parse HEAD)"
  before=HEAD
fi
prev="$(git -C "$root" describe --tags --abbrev=0 --match 'v*' "$before" 2> /dev/null || true)"
if [ -n "$prev" ]; then
  link="https://github.com/$repo/compare/$prev...$head"
else
  link="https://github.com/$repo/commits/$head"
fi

downloads="$(mktemp)"
trap 'rm -f "$downloads"' EXIT
cp "$root/.github/release-notes.md" "$downloads"
for arch in amd64 arm64; do
  if [ ! -f "$dir/nether-$version-linux-$arch.flatpak" ]; then
    echo "::warning::The release has no $arch Flatpak: its job failed. Run the failed jobs again to add it."
    sed -i "/-linux-$arch\.flatpak/d" "$downloads"
  fi
done

{
  sed "s|{version}|$version|g; s|{url}|$url|g" "$downloads"
  echo
  echo "## What's in $version"
  echo
  # The version's section of the changelog, without its heading or the
  # link references at the end of the file.
  awk -v head="## [$version]" '
    index($0, head) == 1 { found = 1; next }
    found && /^## \[/ { exit }
    found && /^\[[^]]+\]: / { exit }
    found { print }
  ' "$root/CHANGELOG.md"
  echo
  echo "**Full Changelog**: $link"
} | awk '
  function flush() { if (buf != "") print buf; buf = "" }
  /^[[:space:]]*```/ { flush(); code = !code; print; next }
  code { print; next }
  /^[[:space:]]*$/ || /^(#|\|)/ { flush(); print; next }
  # A bullet or a numbered item starts a line of its own, nested ones too.
  /^[[:space:]]*([-*]|[0-9]+\.) / { flush(); buf = $0; next }
  { line = $0; sub(/^[[:space:]]+/, "", line); buf = buf == "" ? line : buf " " line }
  END { flush() }
' | cat -s > "$out"
