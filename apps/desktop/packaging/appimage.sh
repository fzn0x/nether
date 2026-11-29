#!/bin/sh
# Makes Nether's AppImage from a Linux build of the app: the executable,
# the SQLite library and the icon beside it, run from the AppImage's own
# folder. Like the Debian package, it uses the system's GTK and WebKitGTK.
#
#   sh packaging/appimage.sh build/linux-<arch>
#
# Run it on a machine of that architecture, amd64 or arm64. It writes
# nether-<version>-linux-<arch>.AppImage into the build folder, the name
# the release gives it. appimagetool and the AppImage runtime are
# downloaded and checked against the SHA-256 below.
set -eu

build=${1%/}
here=$(cd "$(dirname "$0")" && pwd)
version=$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' "$here/../mygo.json")
target=$(basename "$build")

case "$target" in
  linux-amd64) machine=x86_64 ;;
  linux-arm64) machine=aarch64 ;;
  *) echo "appimage.sh makes linux-amd64 and linux-arm64 builds, not $target." >&2; exit 1 ;;
esac
if [ "$(uname -m)" != "$machine" ]; then
  echo "appimage.sh: make the $target AppImage on an $machine machine, not on $(uname -m)." >&2
  exit 1
fi

# The tools, pinned, with the SHA-256 of their files when they were picked.
case "$machine" in
  x86_64)
    tool_sha256=ed4ce84f0d9caff66f50bcca6ff6f35aae54ce8135408b3fa33abfc3cb384eb0
    runtime_sha256=2fca8b443c92510f1483a883f60061ad09b46b978b2631c807cd873a47ec260d ;;
  aarch64)
    tool_sha256=f0837e7448a0c1e4e650a93bb3e85802546e60654ef287576f46c71c126a9158
    runtime_sha256=00cbdfcf917cc6c0ff6d3347d59e0ca1f7f45a6df1a428a0d6d8a78664d87444 ;;
esac
tool_url=https://github.com/AppImage/appimagetool/releases/download/1.9.1/appimagetool-$machine.AppImage
runtime_url=https://github.com/AppImage/type2-runtime/releases/download/20251108/runtime-$machine

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

# Downloads a URL to a file and checks its SHA-256. GitHub can answer a
# release download with an error for a while, so curl tries again.
fetch() {
  curl -fsSL --retry 10 --retry-all-errors --retry-max-time 600 -o "$3" "$1"
  echo "$2  $3" | sha256sum -c --quiet -
}
fetch "$tool_url" "$tool_sha256" "$work/appimagetool"
fetch "$runtime_url" "$runtime_sha256" "$work/runtime"
chmod 755 "$work/appimagetool"

appdir="$work/Nether.AppDir"
mkdir -p "$appdir/usr/lib/nether"
install -m 755 "$build/nether" "$appdir/usr/lib/nether/nether"
install -m 644 "$build/libmygo-sqlite3.so" "$build/icon.png" "$appdir/usr/lib/nether/"
install -m 644 "$build/nether.png" "$appdir/nether.png"
ln -s nether.png "$appdir/.DirIcon"
install -m 644 "$build/nether.desktop" "$appdir/nether.desktop"
cat > "$appdir/AppRun" <<'EOF'
#!/bin/sh
here=$(dirname "$(readlink -f "$0")")
exec "$here/usr/lib/nether/nether" "$@"
EOF
chmod 755 "$appdir/AppRun"

# appimagetool is an AppImage itself; extracting it runs it where FUSE is
# not. Given the runtime, it downloads none of its own.
ARCH=$machine APPIMAGE_EXTRACT_AND_RUN=1 "$work/appimagetool" --no-appstream \
  --runtime-file "$work/runtime" "$appdir" "$build/nether-$version-$target.AppImage"
