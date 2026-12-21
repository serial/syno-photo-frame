#!/usr/bin/env bash
# Update: back up the configuration, pull the code, build, restart.
#   sudo ./deploy/update.sh
set -euo pipefail
APP_DIR=/opt/syno-photo-frame
SERVICE=syno-photo-frame
cd "$APP_DIR"

backup="$APP_DIR/data/backup-$(date +%Y%m%d-%H%M%S).tar.gz"
# Write the archive outside data/ first: tar aborts with "file changed as we read it"
# if the archive grows inside the folder it is reading.
tmp=$(mktemp /tmp/syno-photo-frame-backup.XXXXXX)
rc=0
tar -czf "$tmp" -C "$APP_DIR/data" --exclude='cache' --exclude='backup-*' --exclude='*.tmp' . || rc=$?
# Exit code 1 only means a file changed while reading, e.g. settings saved at that moment.
# The service writes atomically, so the archive is still usable.
if [ "$rc" -gt 1 ]; then
  rm -f "$tmp"
  echo "Sicherung fehlgeschlagen (tar Code $rc), Update abgebrochen." >&2
  exit 1
fi
mv "$tmp" "$backup"
chown photoframe:photoframe "$backup"
chmod 600 "$backup"
echo "Konfiguration gesichert: $backup"
# Keep only the last 5 backups
ls -1t "$APP_DIR"/data/backup-*.tar.gz 2>/dev/null | tail -n +6 | xargs -r rm --

# Pull as root: uses root's GitHub access (gh auth setup-git or deploy key in /root/.ssh).
# The service user has no access to GitHub.
git -c safe.directory="$APP_DIR" pull --ff-only
chown -R photoframe:photoframe "$APP_DIR"
sudo -u photoframe npm ci
sudo -u photoframe npm run build
sudo -u photoframe npm prune --omit=dev
systemctl restart $SERVICE
sleep 2
curl -fsS http://127.0.0.1:3080/api/health && echo
