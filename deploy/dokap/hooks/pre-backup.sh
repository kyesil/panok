# The database goes into the archive as a dump (the volume itself is not archived).
[ "${DOKAP_RUNNING:-1}" = 1 ] || { echo "stopped: the last db.dump is used"; exit 0; }
docker compose exec -T db pg_dump -U panok -Fc panok > "$DOKAP_DATA/db.dump.tmp"
mv "$DOKAP_DATA/db.dump.tmp" "$DOKAP_DATA/db.dump"
echo "pg_dump: $(du -h "$DOKAP_DATA/db.dump" | cut -f1)"
