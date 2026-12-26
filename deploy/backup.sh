#!/bin/sh
# Daily pg_dump of the nidaa database into /backups, keeping BACKUP_KEEP_DAYS days.
# A failed dump leaves no partial file and is retried an hour later.
set -u
while :; do
  stamp=$(date -u +%Y%m%dT%H%M%SZ)
  if pg_dump -h db -U postgres -Fc -f "/backups/nidaa-$stamp.dump.partial" nidaa; then
    mv "/backups/nidaa-$stamp.dump.partial" "/backups/nidaa-$stamp.dump"
    find /backups -name 'nidaa-*.dump' -mtime +"${BACKUP_KEEP_DAYS:-14}" -delete
    echo "backup ok: nidaa-$stamp.dump"
    sleep 86400
  else
    rm -f "/backups/nidaa-$stamp.dump.partial"
    echo "backup FAILED at $stamp, retrying in 1 hour" >&2
    sleep 3600
  fi
done
