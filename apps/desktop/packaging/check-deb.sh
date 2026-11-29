#!/bin/sh
# Installs a Debian package of Nether with apt, which resolves every
# package it depends on, checks what it installed, and removes it again,
# as CI and the Release workflow do on a runner of the package's
# architecture:
#
#   sh packaging/check-deb.sh path/to/nether.deb
#
# It refuses to run where Nether is installed already, so it never
# replaces or removes someone's own install.
set -eu

deb=$(readlink -f "$1")

if dpkg-query -W -f='${Status}' nether 2>/dev/null | grep -q "install ok installed"; then
  echo "Nether is installed on this machine: check the package on one without it." >&2
  exit 1
fi

arch=$(dpkg-deb -f "$deb" Architecture)
machine=$(dpkg --print-architecture)
if [ "$arch" != "$machine" ]; then
  echo "$(basename "$deb") is for $arch, and this machine is $machine." >&2
  exit 1
fi

echo "Depends: $(dpkg-deb -f "$deb" Depends)"
# The archive fails a download now and then: apt tries each one again.
sudo apt-get -o Acquire::Retries=5 update -qq
sudo apt-get -o Acquire::Retries=5 install -y --no-install-recommends "$deb"
dpkg -s nether | grep -E '^(Status|Version|Architecture):'
sudo apt-get check

status=0
# The command and the app's files, where the package puts them.
for path in /usr/bin/nether /opt/nether/nether /opt/nether/libmygo-sqlite3.so /usr/share/applications/nether.desktop; do
  if [ ! -e "$path" ]; then
    echo "The package installed no $path." >&2
    status=1
  fi
done
# A build made on Windows keeps no file modes, so its app would not start.
if [ ! -x /opt/nether/nether ]; then
  echo "/opt/nether/nether is not a program." >&2
  status=1
fi
# The app and its SQLite library find what they link to, and the GTK and
# WebKitGTK the app opens when it starts.
for file in /opt/nether/nether /opt/nether/libmygo-sqlite3.so; do
  if ldd "$file" | grep "not found"; then
    echo "$file links to a library this machine does not have." >&2
    status=1
  fi
done
for lib in libgtk-3.so.0 libwebkit2gtk-4.1.so.0; do
  if ! ldconfig -p | grep -q "$lib"; then
    echo "$lib is not installed: the package's Depends do not bring it." >&2
    status=1
  fi
done

sudo apt-get remove -y nether
if [ "$status" = 0 ]; then
  echo "$(basename "$deb") installs on $machine with every package it depends on."
fi
exit "$status"
