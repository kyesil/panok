#!/bin/sh
# Adds Panok's own PostgreSQL 18 to its Dokap instance (template "web-app"). Run once on the server, from this folder:
#   sh install.sh [/srv/dokap/instances/panok]
# Touches that folder only. The containers change with the instance's next "apply" in Dokap. Safe to run again.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
dir=${1:-/srv/dokap/instances/panok}
[ -f "$dir/template.json" ] && [ -f "$dir/.env" ] || { echo "Not a Dokap instance: $dir" >&2; exit 1; }
grep -q '"id": "web-app"' "$dir/template.json" || { echo "Expected the web-app template: $dir" >&2; exit 1; }

cp "$here/compose.db.yml" "$dir/"
cp "$here/hooks/pre-backup.sh" "$here/hooks/post-restore.sh" "$dir/hooks/"
grep -q '^DB_PASSWORD=' "$dir/.env" || {
  [ -z "$(tail -c1 "$dir/.env")" ] || echo >> "$dir/.env"
  echo "DB_PASSWORD=$(od -An -N24 -tx1 /dev/urandom | tr -d ' \n')" >> "$dir/.env"
}
grep -q 'compose.db.yml' "$dir/template.json" || {
  cp "$dir/template.json" "$dir/template.json.before-db"
  sed -i 's#{ "file": "compose.yml" },#{ "file": "compose.yml" },\n    { "file": "compose.db.yml" },#;
          s#"hooks": { "seed": "hooks/seed.sh" }#"hooks": { "seed": "hooks/seed.sh", "preBackup": "hooks/pre-backup.sh", "postRestore": "hooks/post-restore.sh" }#' "$dir/template.json"
}
grep -q 'compose.db.yml' "$dir/template.json" && grep -q 'preBackup' "$dir/template.json" || { echo "template.json does not have the expected form" >&2; exit 1; }
echo "ready: $dir"
