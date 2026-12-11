#!/usr/bin/env bash
# Update: back up the configuration, pull the code, build, restart.
#   sudo ./deploy/update.sh
set -euo pipefail
APP_DIR=/opt/funkyhome-photoframe
SERVICE=funkyhome-photoframe
cd "$APP_DIR"

backup="$APP_DIR/data/backup-$(date +%Y%m%d-%H%M%S).tar.gz"
tar -czf "$backup" -C "$APP_DIR/data" --exclude='cache' --exclude='backup-*' . 
chown photoframe:photoframe "$backup"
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
