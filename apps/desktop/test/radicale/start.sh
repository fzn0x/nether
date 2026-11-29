#!/usr/bin/env sh
# Starts Radicale for the calendar's CalDAV tests (ADR 0090), as CI does:
# installed in a virtual environment in the folder named, from PyPI with
# every file's hash pinned in requirements.txt, with the tests' user in an
# htpasswd file, answering on 127.0.0.1:5232. The tests read it when
# NETHER_TEST_RADICALE=http://127.0.0.1:5232.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
folder=${1:?Name a folder to keep Radicale in.}
mkdir -p "$folder/collections"
python3 -m venv "$folder/venv"
"$folder/venv/bin/python" -m pip install --quiet --only-binary :all: --require-hashes \
  -r "$here/requirements.txt"
printf 'ada:ada-password\n' > "$folder/users"
nohup "$folder/venv/bin/python" -m radicale \
  --server-hosts 127.0.0.1:5232 \
  --auth-type htpasswd \
  --auth-htpasswd-filename "$folder/users" \
  --auth-htpasswd-encryption plain \
  --auth-delay 0 \
  --rights-type owner_only \
  --storage-filesystem-folder "$folder/collections" \
  --logging-level warning > "$folder/radicale.log" 2>&1 &
for _ in $(seq 1 30); do
  if curl -s -o /dev/null http://127.0.0.1:5232/; then
    exit 0
  fi
  sleep 1
done
cat "$folder/radicale.log"
exit 1
