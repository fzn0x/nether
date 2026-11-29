#!/usr/bin/env bash
# Tries install.sh on Linux or macOS, as the Release workflow does, on a
# machine without Nether:
#
#   bash packaging/check-installers.sh VERSION FOLDER
#
# FOLDER holds the release's files for this system and their SHA256SUMS.
# install.sh installs Nether VERSION from it, the app is checked where the
# script puts it, and --uninstall removes all of it. Where the 0.2.0
# release has a build for this machine, the same runs once more with 0.2.0
# downloaded from GitHub, for the download path. It stops where Nether is
# installed already, so it never replaces or removes someone's own
# install. Run it from apps/desktop.
set -euo pipefail

if [ $# -ne 2 ]; then
  echo "usage: $0 VERSION FOLDER" >&2
  exit 2
fi
version="$1"
folder="$2"
bundle=io.github.fzn0x.nether

fail() {
  echo "check-installers: $*" >&2
  exit 1
}

sha256() {
  if command -v sha256sum > /dev/null 2>&1; then
    sha256sum | cut -d ' ' -f 1
  else
    shasum -a 256 | cut -d ' ' -f 1
  fi
}

app="$HOME/.local/nether.app"
entry="${XDG_DATA_HOME:-$HOME/.local/share}/applications/nether.desktop"
case "$(uname -s)" in
  Linux)
    case "$(uname -m)" in
      x86_64) arch=amd64 ;;
      aarch64) arch=arm64 ;;
      *) fail "no build for $(uname -m)" ;;
    esac
    [ ! -e "$app" ] || fail "Nether is installed on this machine ($app): check the installer on one without it"
    ;;
  Darwin)
    for dir in /Applications "$HOME/Applications"; do
      [ ! -e "$dir/Nether.app" ] || fail "Nether is installed on this machine ($dir/Nether.app): check the installer on one without it"
    done
    ;;
  *) fail "install.sh is for Linux and macOS" ;;
esac

# Installs WANT with install.sh ARGS..., checks it and uninstalls it. With
# ARCHIVE, the installed app is that archive's.
try() {
  local want="$1" archive="$2"
  shift 2
  sh packaging/install.sh "$@"
  case "$(uname -s)" in
    Linux)
      [ "$(readlink "$HOME/.local/bin/nether")" = "$app/nether" ] || fail "~/.local/bin/nether is not Nether's link"
      [ -x "$app/nether" ] || fail "$app/nether is not a program"
      [ -f "$app/libmygo-sqlite3.so" ] || fail "$app has no SQLite library"
      if [ -n "$archive" ]; then
        [ "$(sha256 < "$app/nether")" = "$(tar -xzOf "$archive" nether | sha256)" ] ||
          fail "$app/nether is not the one of $(basename "$archive")"
      fi
      grep -qxF "Exec=\"$app/nether\"" "$entry" || fail "the menu entry does not run $app/nether"
      grep -qxF "Icon=$app/nether.png" "$entry" || fail "the menu entry does not show $app/nether.png"
      sh packaging/install.sh --uninstall
      for path in "$app" "$HOME/.local/bin/nether" "$entry"; do
        [ ! -e "$path" ] && [ ! -L "$path" ] || fail "--uninstall left $path"
      done
      ;;
    Darwin)
      local installed
      if [ -d /Applications/Nether.app ]; then installed=/Applications/Nether.app; else installed="$HOME/Applications/Nether.app"; fi
      [ -d "$installed" ] || fail "Nether.app is in neither /Applications nor ~/Applications"
      [ "$(plutil -extract CFBundleIdentifier raw "$installed/Contents/Info.plist")" = "$bundle" ] || fail "$installed is not Nether"
      [ "$(plutil -extract CFBundleShortVersionString raw "$installed/Contents/Info.plist")" = "$want" ] ||
        fail "$installed is not Nether $want"
      codesign --verify --deep --strict "$installed" || fail "the signature of $installed does not verify"
      sh packaging/install.sh --uninstall
      [ ! -e "$installed" ] || fail "--uninstall left $installed"
      ;;
  esac
  echo "check-installers: install.sh installed and uninstalled Nether $want"
}

if [ "$(uname -s)" = Linux ]; then
  try "$version" "$folder/nether-$version-linux-$arch.tar.gz" --version "$version" --from "$folder"
  # 0.2.0 was the first release of this name, for x64 alone.
  if [ "$arch" = amd64 ]; then
    try 0.2.0 "" --version 0.2.0
  fi
else
  try "$version" "" --version "$version" --from "$folder"
  try 0.2.0 "" --version 0.2.0
fi
