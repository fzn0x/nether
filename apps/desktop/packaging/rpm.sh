#!/bin/sh
# Makes Nether's rpm, for Fedora, openSUSE and other RPM systems, from a
# Linux build of the app: the Debian package's files and links, packed
# again with nfpm, so both install the same, and the license. It requires
# the libraries the app and its SQLite library link, and GTK 3 and
# WebKitGTK 4.1, which the app opens: each by its library's name, as rpm
# names what a package provides, so any RPM system's packages will do.
#
#   sh packaging/rpm.sh build/linux-<arch>
#
# It writes nether-<version>-linux-<arch>.rpm into the build folder, the
# name the release gives it. Run it on Linux with dpkg-deb and readelf, as
# Ubuntu has. nfpm, for the machine it runs on, is downloaded and checked
# against the SHA-256 below; it packs an rpm of either architecture.
set -eu

build=${1%/}
here=$(cd "$(dirname "$0")" && pwd)
version=$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' "$here/../mygo.json")
target=$(basename "$build")

case "$target" in
  linux-amd64 | linux-arm64) arch=${target#linux-} ;;
  *) echo "rpm.sh packs linux-amd64 and linux-arm64 builds, not $target." >&2; exit 1 ;;
esac

# nfpm 2.48.0, pinned, with the SHA-256 of its files when it was picked.
case "$(uname -m)" in
  x86_64)
    nfpm_file=nfpm_2.48.0_Linux_x86_64.tar.gz
    nfpm_sha256=6d7f9a28b2f397934403950fcbba83f598b08d02edbe79a0815b3b4897341750 ;;
  aarch64)
    nfpm_file=nfpm_2.48.0_Linux_arm64.tar.gz
    nfpm_sha256=a9a75213763783b7669719e505474c748c5ad7dc66591a195619deb50f85c2f4 ;;
  *) echo "rpm.sh runs on x86_64 or aarch64, not $(uname -m)." >&2; exit 1 ;;
esac

set -- "$build"/*.deb
if [ $# -ne 1 ] || [ ! -f "$1" ]; then
  echo "$build should hold one Debian package." >&2
  exit 1
fi
deb=$1
deb_arch=$(dpkg-deb -f "$deb" Architecture)
if [ "$deb_arch" != "$arch" ]; then
  echo "$(basename "$deb") is for $deb_arch, not $arch." >&2
  exit 1
fi

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
root="$work/root"
dpkg-deb -x "$deb" "$root"
# A build made on Windows keeps no file modes, so its app would not start.
if [ ! -x "$root/opt/nether/nether" ]; then
  echo "$(basename "$deb") holds /opt/nether/nether, but not as a program: build it on Linux." >&2
  exit 1
fi

curl -fsSL --retry 10 --retry-all-errors --retry-max-time 600 -o "$work/nfpm.tar.gz" \
  "https://github.com/goreleaser/nfpm/releases/download/v2.48.0/$nfpm_file"
echo "$nfpm_sha256  $work/nfpm.tar.gz" | sha256sum -c --quiet -
tar -xzf "$work/nfpm.tar.gz" -C "$work" nfpm

# What the ELF files link, and what the app opens when it starts.
libraries=$(
  {
    for file in "$root/opt/nether/nether" "$root/opt/nether/libmygo-sqlite3.so"; do
      readelf -d "$file" | sed -n 's/.*(NEEDED).*\[\(.*\)\]/\1/p'
    done
    echo libgtk-3.so.0
    echo libwebkit2gtk-4.1.so.0
  } | sort -u
)
summary=$(dpkg-deb -f "$deb" Description | head -n 1)

config="$work/nfpm.yaml"
{
  echo "name: nether"
  echo "arch: $arch"
  echo "platform: linux"
  echo "version: $version"
  echo "release: 1"
  echo "maintainer: \"$(dpkg-deb -f "$deb" Maintainer)\""
  echo "description: \"$summary\""
  echo "homepage: https://github.com/fzn0x/nether"
  echo "license: AGPL-3.0-or-later"
  echo "depends:"
  for library in $libraries; do
    echo "  - \"$library()(64bit)\""
  done
  echo "rpm:"
  echo "  summary: \"$summary\""
  echo "  compression: xz"
  echo "contents:"
  # Its own folder, which removing the package removes.
  echo "  - dst: /opt/nether"
  echo "    type: dir"
  echo "    file_info: {mode: 0755}"
  (cd "$root" && find . -type f | sed 's|^\./||' | sort) | while read -r file; do
    echo "  - src: \"$root/$file\""
    echo "    dst: \"/$file\""
    echo "    file_info: {mode: 0$(stat -c %a "$root/$file")}"
  done
  (cd "$root" && find . -type l | sed 's|^\./||' | sort) | while read -r link; do
    echo "  - src: \"$(readlink "$root/$link")\""
    echo "    dst: \"/$link\""
    echo "    type: symlink"
  done
  echo "  - src: \"$here/../../../LICENSE\""
  echo "    dst: /usr/share/licenses/nether/LICENSE"
  echo "    type: license"
  echo "    file_info: {mode: 0644}"
} > "$config"
cat "$config"
"$work/nfpm" package --config "$config" --packager rpm --target "$build/nether-$version-$target.rpm"
