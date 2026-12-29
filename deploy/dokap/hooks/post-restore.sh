# Loads the dump the archive carries into a fresh database; the app is stopped meanwhile.
[ -f "$DOKAP_DATA/db.dump" ] || { echo "no db.dump in the archive"; exit 1; }
docker compose stop app
docker compose up -d --wait db
docker compose exec -T db psql -U panok -d postgres -v ON_ERROR_STOP=1 \
  -c "DROP DATABASE IF EXISTS panok WITH (FORCE);" -c "CREATE DATABASE panok OWNER panok;"
docker compose exec -T db pg_restore -U panok -d panok --no-owner --exit-on-error < "$DOKAP_DATA/db.dump"
docker compose up -d app
echo "database loaded: db.dump"
