#!/bin/sh
# Installs Nether from a release, on Linux or macOS:
#
#   curl -fsSL https://github.com/fzn0x/nether/releases/latest/download/install.sh | sh
#   sh install.sh [--version X.Y.Z] [--from FOLDER_OR_ADDRESS] [--uninstall]
#
# On Linux it installs the tar.gz for this machine, x64 or Arm64, for the
# current user, where the install script of earlier releases put it and
# the app's updates find it: the app in ~/.local/nether.app, the nether
# command in ~/.local/bin, and the entry in the applications menu. On
# macOS it installs Nether.app from the release's archive into
# /Applications, or into ~/Applications when /Applications cannot be
# written. Either way Nether then updates itself, asking first.
#
# It checks every download against the release's SHA256SUMS before
# installing anything. --version picks a release, by default the one this
# script came with. --from takes the files from a folder or another
# address instead, as the Release workflow does with the files it has
# just built. --uninstall removes what the script installed; vaults,
# notes and settings stay. It needs curl or wget, tar, and sha256sum or
# shasum.

set -eu

repo=fzn0x/nether
bundle=io.github.fzn0x.nether
# The publish job of release.yml writes the release's version here.
release_version="@VERSION@"

usage="usage: install.sh [--version X.Y.Z] [--from FOLDER_OR_ADDRESS] [--uninstall]"

say() {
  printf 'install.sh: %s\n' "$*"
}

die() {
  printf 'install.sh: %s\n' "$*" >&2
  exit 1
}

version=""
from=""
uninstall=false
while [ $# -gt 0 ]; do
  case "$1" in
    --version)
      [ $# -ge 2 ] || die "--version needs a version, as 0.2.1"
      version="${2#v}"
      shift 2
      ;;
    --from)
      [ $# -ge 2 ] || die "--from needs a folder or an address"
      from="${2%/}"
      shift 2
      ;;
    --uninstall)
      uninstall=true
      shift
      ;;
    -h | --help)
      echo "$usage"
      exit 0
      ;;
    *) die "unknown option $1; $usage" ;;
  esac
done
case "$release_version" in
  @*) ;;
  *) [ -n "$version" ] || version="$release_version" ;;
esac
case "$version" in
  "" | [0-9]*.[0-9]*.[0-9]*) ;;
  *) die "--version takes a version such as 0.2.1, not $version" ;;
esac
if [ -n "$from" ]; then
  base="$from"
elif [ -n "$version" ]; then
  base="https://github.com/$repo/releases/download/v$version"
else
  base="https://github.com/$repo/releases/latest/download"
fi

# Copies the release's file NAME to DEST, from the folder or the address.
fetch() {
  case "$base" in
    http://* | https://*)
      if command -v curl > /dev/null 2>&1; then
        curl -fsSL --retry 5 --retry-delay 2 -o "$2" "$base/$1" || die "cannot download $base/$1"
      elif command -v wget > /dev/null 2>&1; then
        wget -q -O "$2" "$base/$1" || die "cannot download $base/$1"
      else
        die "it needs curl or wget to download Nether"
      fi
      ;;
    *) cp "$base/$1" "$2" || die "$base has no $1" ;;
  esac
}

sha256() {
  if command -v sha256sum > /dev/null 2>&1; then
    sha256sum "$1" | cut -d ' ' -f 1
  elif command -v shasum > /dev/null 2>&1; then
    shasum -a 256 "$1" | cut -d ' ' -f 1
  else
    die "it needs sha256sum or shasum to check the download"
  fi
}

# Downloads the release's file whose name matches the extended regular
# expression PATTERN, checked against SHA256SUMS, into the work folder,
# and prints its name. WHAT says which file it is, for a message.
download() {
  fetch SHA256SUMS "$work/SHA256SUMS"
  # A name follows its sum after two spaces, or after " *" where
  # sha256sum read the file in binary mode.
  line="$(grep -E "^[0-9a-f]{64} [ *]$1\$" "$work/SHA256SUMS" | head -n 1 || true)"
  [ -n "$line" ] || die "the release${version:+ $version} has no $2"
  want="${line%% *}"
  name="${line##* }"
  name="${name#\*}"
  fetch "$name" "$work/$name"
  [ "$(sha256 "$work/$name")" = "$want" ] ||
    die "$name does not match the release's SHA256SUMS: it was damaged or changed on the way"
  echo "$name"
}

# The version a release file name such as nether-0.2.1-linux-amd64.tar.gz
# holds.
version_of() {
  printf '%s\n' "$1" | sed -n 's/^nether-\([0-9][0-9.]*\)-.*/\1/p'
}

# Fails unless every path the archive NAME holds stays in the folder it
# is unpacked into, and starts with PREFIX.
safe_archive() {
  tar -tzf "$work/$1" > "$work/list" || die "$1 is not a tar.gz"
  if grep -Eq '^/|(^|/)\.\.(/|$)' "$work/list"; then
    die "$1 holds files outside its folder"
  fi
  if [ -n "$2" ] && grep -Ev "^$2(/|\$)" "$work/list" | grep -q .; then
    die "$1 holds more than $2"
  fi
}

if [ -n "$version" ]; then
  match="$(printf '%s' "$version" | sed 's/\./\\./g')"
else
  match='[0-9]+\.[0-9]+\.[0-9]+'
fi

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
trap 'exit 1' HUP INT TERM

install_linux() {
  [ "$(id -u)" -ne 0 ] || die "run it as yourself, not as root: it installs Nether for the current user"
  case "$(uname -m)" in
    x86_64 | amd64) arch=amd64 ;;
    aarch64 | arm64) arch=arm64 ;;
    *) die "Nether has no build for $(uname -m)" ;;
  esac
  app="$HOME/.local/nether.app"
  bin="$HOME/.local/bin"
  link="$bin/nether"
  data="${XDG_DATA_HOME:-$HOME/.local/share}"
  entry="$data/applications/nether.desktop"

  if [ "$uninstall" = true ]; then
    if [ ! -d "$app" ]; then
      say "Nether is not installed in $app"
      return
    fi
    # Only what this script and the app made: a package of the system
    # may install the same names.
    if ours "$link"; then
      rm -f "$link"
    fi
    for file in "$entry" "$data"/applications/*.url-handler.desktop; do
      if [ -f "$file" ] && grep -qF "$app/" "$file"; then
        rm -f "$file"
      fi
    done
    rm -rf "$app"
    refresh_linux
    say "uninstalled Nether; your vaults and settings stay"
    return
  fi

  # The entry holds the path, which these characters would break.
  case "$app" in
    *\"* | *\`* | *\$* | *\\* | *%*) die "the home folder's path $HOME has a character a menu entry cannot hold" ;;
  esac
  # A command of the same name that is not this script's link stays.
  if { [ -e "$link" ] || [ -L "$link" ]; } && ! ours "$link"; then
    die "$link is there already and is not Nether's: move it away, then run this again"
  fi

  name="$(download "nether-$match-linux-$arch\.tar\.gz" "tar.gz for Linux $arch")"
  v="$(version_of "$name")"
  safe_archive "$name" ""

  # Unpacked beside the app, then put in its place as a whole, so that no
  # file of another version stays.
  new="$HOME/.local/.nether.app.new"
  old="$HOME/.local/.nether.app.old"
  rm -rf "$new" "$old"
  mkdir -p "$new"
  tar -xzf "$work/$name" -C "$new"
  if [ ! -f "$new/nether" ] || [ ! -x "$new/nether" ]; then
    rm -rf "$new"
    die "$name holds no nether program"
  fi
  if [ -d "$app" ]; then
    mv "$app" "$old"
  fi
  mv "$new" "$app"
  rm -rf "$old"

  mkdir -p "$bin" "$data/applications"
  ln -sfn "$app/nether" "$link"
  # The entry runs the app and shows its icon by their paths, as the app's
  # updates write it again.
  while IFS= read -r field || [ -n "$field" ]; do
    case "$field" in
      "Exec=nether" | "Exec=nether "*) field="Exec=\"$app/nether\"${field#Exec=nether}" ;;
      "Icon=nether") [ ! -f "$app/nether.png" ] || field="Icon=$app/nether.png" ;;
    esac
    printf '%s\n' "$field"
  done < "$app/nether.desktop" > "$entry"
  refresh_linux

  say "installed Nether $v in $app: open it from your menu, or type nether"
  case ":$PATH:" in
    *":$bin:"*) ;;
    *) say "$bin is not on your PATH: add it there to type nether" ;;
  esac
  if ! has_webkit; then
    say "Nether needs WebKitGTK 4.1, which is not installed. Install it with:"
    say "  $(webkit_install_command)"
  fi
}

# Whether LINK is the link to the app this script makes.
ours() {
  [ -L "$1" ] && [ "$(readlink "$1")" = "$app/nether" ]
}

# Tells the desktop about the entry, where it has the tool.
refresh_linux() {
  if command -v update-desktop-database > /dev/null 2>&1; then
    update-desktop-database -q "$data/applications" 2> /dev/null || true
  fi
}

# Fails when the system's library cache has no WebKitGTK 4.1, which Nether
# loads. It succeeds when it cannot tell, as without ldconfig (NixOS) or a
# cache (musl).
has_webkit() {
  for ldconfig in "$(command -v ldconfig || true)" /sbin/ldconfig /usr/sbin/ldconfig; do
    [ -n "$ldconfig" ] && [ -x "$ldconfig" ] || continue
    "$ldconfig" -p > "$work/libs" 2> /dev/null || return 0
    grep -qF libc.so.6 "$work/libs" || return 0
    grep -qF libwebkit2gtk-4.1.so.0 "$work/libs"
    return
  done
  return 0
}

webkit_install_command() {
  distro=
  for file in /etc/os-release /usr/lib/os-release; do
    if [ -f "$file" ]; then
      distro="$(. "$file" && echo "${ID:-} ${ID_LIKE:-}")" || true
      break
    fi
  done
  for id in $distro; do
    case "$id" in
      debian | ubuntu) echo "sudo apt install libwebkit2gtk-4.1-0" && return ;;
      fedora) echo "sudo dnf install webkit2gtk4.1" && return ;;
      arch) echo "sudo pacman -S webkit2gtk-4.1" && return ;;
      opensuse* | suse) echo "sudo zypper install libwebkit2gtk-4_1-0" && return ;;
    esac
  done
  echo "the package manager of your system (the library is libwebkit2gtk-4.1.so.0)"
}

# The value KEY of the Info.plist of the app at PATH, or nothing.
plist() {
  /usr/bin/plutil -extract "$2" raw "$1/Contents/Info.plist" 2> /dev/null || true
}

# Quits the Nether at APP, if it is open.
close_macos() {
  if pgrep -f "$1/Contents/MacOS/Nether" > /dev/null 2>&1; then
    say "closing Nether"
    osascript -e "quit app id \"$bundle\"" > /dev/null 2>&1 || true
    tries=0
    while pgrep -f "$1/Contents/MacOS/Nether" > /dev/null 2>&1; do
      tries=$((tries + 1))
      [ "$tries" -le 20 ] || die "Nether is still open: close it, then run this again"
      sleep 0.5
    done
  fi
}

install_macos() {
  if [ "$uninstall" = true ]; then
    removed=false
    for dir in /Applications "$HOME/Applications"; do
      if [ -d "$dir/Nether.app" ] && [ "$(plist "$dir/Nether.app" CFBundleIdentifier)" = "$bundle" ]; then
        close_macos "$dir/Nether.app"
        rm -rf "$dir/Nether.app"
        say "removed $dir/Nether.app"
        removed=true
      fi
    done
    [ "$removed" = true ] || say "Nether is in neither /Applications nor ~/Applications"
    say "your vaults and settings stay"
    return
  fi

  name="$(download "nether-$match-darwin-universal\.tar\.gz" "archive for macOS")"
  v="$(version_of "$name")"
  safe_archive "$name" Nether.app
  mkdir "$work/unpacked"
  tar -xzf "$work/$name" -C "$work/unpacked"
  new="$work/unpacked/Nether.app"
  [ -d "$new" ] || die "$name holds no Nether.app"
  [ "$(plist "$new" CFBundleIdentifier)" = "$bundle" ] || die "the app in $name is not Nether"
  [ "$(plist "$new" CFBundleShortVersionString)" = "$v" ] || die "the app in $name is not Nether $v"
  codesign --verify --deep --strict "$new" 2> /dev/null || die "the app in $name has a broken signature"

  # Where it is already, else /Applications, else ~/Applications.
  if [ -d /Applications/Nether.app ] && [ -w /Applications ]; then
    dir=/Applications
  elif [ -d "$HOME/Applications/Nether.app" ]; then
    dir="$HOME/Applications"
  elif [ -w /Applications ]; then
    dir=/Applications
  else
    dir="$HOME/Applications"
  fi
  app="$dir/Nether.app"
  if [ -e "$app" ] && [ "$(plist "$app" CFBundleIdentifier)" != "$bundle" ]; then
    die "$app is another app: move it away, then run this again"
  fi
  close_macos "$app"

  mkdir -p "$dir"
  rm -rf "$dir/.Nether.app.new" "$dir/.Nether.app.old"
  # ditto keeps the bundle as it was signed.
  ditto "$new" "$dir/.Nether.app.new"
  if [ -d "$app" ]; then
    mv "$app" "$dir/.Nether.app.old"
  fi
  mv "$dir/.Nether.app.new" "$app"
  rm -rf "$dir/.Nether.app.old"
  say "installed Nether $v in $app: open it from Launchpad or Applications"
}

case "$(uname -s)" in
  Linux) install_linux ;;
  Darwin) install_macos ;;
  *) die "this installer is for Linux and macOS; on Windows, run install.ps1" ;;
esac
