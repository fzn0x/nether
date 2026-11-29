#!/bin/sh
# Installs Nether's rpm with dnf in a Fedora container, which resolves
# every library it requires from Fedora's own packages, checks what it
# installed, and removes it again, as CI and the Release workflow do on a
# runner of the package's architecture:
#
#   sh packaging/check-rpm.sh path/to/nether-<version>-linux-<arch>.rpm
#
# It needs Docker, and changes nothing outside the container.
set -eu

rpm=$(readlink -f "$1")
name=$(basename "$rpm")
# The Fedora release the rpm installs on.
fedora=fedora:45

case "$name" in
  *-linux-amd64.rpm) machine=x86_64 ;;
  *-linux-arm64.rpm) machine=aarch64 ;;
  *) echo "$name is named for no architecture." >&2; exit 1 ;;
esac
if [ "$(uname -m)" != "$machine" ]; then
  echo "$name is for $machine, and this machine is $(uname -m)." >&2
  exit 1
fi

# Inside the container. dnf downloads from Fedora's mirrors, so a failed
# install is tried again.
inside='
set -euo pipefail
package="/packages/$NAME"
arch="$(rpm -qp --qf "%{ARCH}" "$package")"
[ "$arch" = "$MACHINE" ] || { echo "$NAME is for $arch, not $MACHINE." >&2; exit 1; }
requires="$(rpm -qpR "$package")"
echo "$requires"
for library in libgtk-3.so.0 libwebkit2gtk-4.1.so.0; do
  grep -qxF "$library()(64bit)" <<< "$requires" || {
    echo "$NAME does not require $library, which the app opens." >&2
    exit 1
  }
done
for attempt in 1 2 3 4 5; do
  if dnf install -y --setopt=install_weak_deps=False "$package" /usr/bin/ldd > /dev/null; then
    break
  fi
  [ "$attempt" -lt 5 ] || exit 1
  sleep $((attempt * 15))
done
rpm -q nether
status=0
# The command and the app files, where the Debian package puts them too.
for path in /opt/nether/libmygo-sqlite3.so /usr/share/applications/nether.desktop \
  /usr/share/icons/hicolor/256x256/apps/nether.png /usr/share/licenses/nether/LICENSE; do
  [ -f "$path" ] || { echo "The package installed no $path." >&2; status=1; }
done
[ -x /opt/nether/nether ] || { echo "/opt/nether/nether is not a program." >&2; status=1; }
[ "$(readlink -f /usr/bin/nether)" = /opt/nether/nether ] || {
  echo "/usr/bin/nether does not lead to /opt/nether/nether." >&2
  status=1
}
# The app and its SQLite library find what they link to, and the GTK and
# WebKitGTK the app opens when it starts.
for file in /opt/nether/nether /opt/nether/libmygo-sqlite3.so; do
  if ldd "$file" | grep "not found"; then
    echo "$file links to a library the package did not bring." >&2
    status=1
  fi
done
for library in libgtk-3.so.0 libwebkit2gtk-4.1.so.0; do
  ldconfig -p | grep -q "$library" || { echo "$library is not installed." >&2; status=1; }
done
dnf remove -y nether > /dev/null
for path in /opt/nether /usr/bin/nether; do
  [ ! -e "$path" ] || { echo "Removing the package left $path." >&2; status=1; }
done
exit "$status"
'

for attempt in 1 2 3; do
  docker pull --quiet "$fedora" && break
  [ "$attempt" -lt 3 ] || exit 1
  sleep $((attempt * 15))
done
docker run --rm -e NAME="$name" -e MACHINE="$machine" -v "$(dirname "$rpm"):/packages:ro" \
  "$fedora" bash -c "$inside"
echo "$name installs on $fedora ($machine) with every library it requires, and removes cleanly."
