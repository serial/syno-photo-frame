#!/usr/bin/env bash
# First-time installation on an Ubuntu server. Run as root from the repo directory:
#   sudo ./deploy/install.sh
set -euo pipefail

APP_DIR=/opt/funkyhome-photoframe
ENV_FILE=/etc/funkyhome-photoframe.env
SERVICE=funkyhome-photoframe

if [[ $EUID -ne 0 ]]; then echo "Bitte mit sudo ausführen." >&2; exit 1; fi

node_major=$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)
if (( node_major < 22 )); then echo "Node.js 22 wird benötigt (gefunden: $(node -v 2>/dev/null || echo keins))." >&2; exit 1; fi

if ss -ltn '( sport = :3080 )' | grep -q 3080; then
  echo "Achtung: Port 3080 ist bereits belegt. PORT in $ENV_FILE anpassen." >&2
fi

id photoframe &>/dev/null || useradd --system --home-dir "$APP_DIR" --shell /usr/sbin/nologin photoframe

if [[ "$(pwd)" != "$APP_DIR" ]]; then
  echo "Bitte das Repository nach $APP_DIR klonen und install.sh dort ausführen." >&2
  exit 1
fi

chown -R photoframe:photoframe "$APP_DIR"
sudo -u photoframe npm ci
sudo -u photoframe npm run build
sudo -u photoframe npm prune --omit=dev

install -d -o photoframe -g photoframe -m 700 "$APP_DIR/data"

if [[ ! -f $ENV_FILE ]]; then
  install -o root -g photoframe -m 640 deploy/funkyhome-photoframe.env.example "$ENV_FILE"
  pw=$(head -c 18 /dev/urandom | base64 | tr -d '/+=' )
  sed -i "s/^ADMIN_PASSWORD=.*/ADMIN_PASSWORD=$pw/" "$ENV_FILE"
  echo "Admin-Passwort wurde erzeugt und in $ENV_FILE gespeichert (sudo cat $ENV_FILE)."
fi

install -m 644 deploy/$SERVICE.service /etc/systemd/system/$SERVICE.service
systemctl daemon-reload
systemctl enable --now $SERVICE
sleep 2
systemctl --no-pager status $SERVICE | head -n 5
curl -fsS http://127.0.0.1:3080/api/health && echo
echo "Fertig: http://$(hostname -I | awk '{print $1}'):3080/admin"
