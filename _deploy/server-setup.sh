#!/usr/bin/env bash
# 伺服器初次設定（只要跑一次）：安裝 Nginx、建立網站資料夾、套用網站設定。
# 通常不用手動執行：在自己電腦跑  .\deploy.ps1 -Server root@伺服器IP -Setup  就會自動上傳並執行它。
# 支援 Ubuntu / Debian / Alibaba Cloud Linux / CentOS / Rocky。
set -euo pipefail

CONF_SRC="${1:-/tmp/babgworld-nginx.conf}"
SITE_DIR=/var/www/babgworld
DEPLOY_USER="${SUDO_USER:-root}"

if [ "$(id -u)" -ne 0 ]; then
  echo "Please run as root (or: sudo bash $0)"; exit 1
fi

echo "[1/5] Installing nginx ..."
if ! command -v nginx >/dev/null 2>&1; then
  if command -v apt-get >/dev/null 2>&1; then
    export DEBIAN_FRONTEND=noninteractive
    apt-get update -y
    apt-get install -y nginx
  elif command -v dnf >/dev/null 2>&1; then
    dnf install -y nginx
  elif command -v yum >/dev/null 2>&1; then
    yum install -y epel-release || true
    yum install -y nginx
  else
    echo "Unknown package manager - please install nginx manually, then run this again."; exit 1
  fi
else
  echo "      nginx already installed: $(nginx -v 2>&1)"
fi

echo "[2/5] Creating site folder $SITE_DIR ..."
mkdir -p "$SITE_DIR/releases"
if [ ! -e "$SITE_DIR/current" ]; then
  mkdir -p "$SITE_DIR/releases/empty"
  echo '<h1>Server is ready. Run deploy.ps1 to upload the site.</h1>' > "$SITE_DIR/releases/empty/index.html"
  ln -sfn "$SITE_DIR/releases/empty" "$SITE_DIR/current"
fi
chown -R "$DEPLOY_USER" "$SITE_DIR"
chmod 755 /var/www "$SITE_DIR" "$SITE_DIR/releases"

echo "[3/5] Installing site config ..."
install -m 644 "$CONF_SRC" /etc/nginx/conf.d/babgworld.conf
# Ubuntu/Debian: the stock "Welcome to nginx" site also claims port 80 - remove it
rm -f /etc/nginx/sites-enabled/default
# CentOS/Alibaba Cloud Linux: the stock server block in nginx.conf is marked default_server - un-mark it
if grep -qE 'listen\s+(\[::\]:)?80\s+default_server' /etc/nginx/nginx.conf; then
  [ -e /etc/nginx/nginx.conf.bak-babgworld ] || cp /etc/nginx/nginx.conf /etc/nginx/nginx.conf.bak-babgworld
  sed -i -E 's/(listen\s+(\[::\]:)?80)\s+default_server/\1/' /etc/nginx/nginx.conf
fi
command -v restorecon >/dev/null 2>&1 && restorecon -R "$SITE_DIR" || true   # SELinux label (RHEL family)

echo "[4/5] Opening firewall ports 80/443 on this machine (if a firewall is running) ..."
if command -v ufw >/dev/null 2>&1 && ufw status | grep -q "Status: active"; then
  ufw allow 80/tcp; ufw allow 443/tcp
fi
if command -v firewall-cmd >/dev/null 2>&1 && firewall-cmd --state >/dev/null 2>&1; then
  firewall-cmd --permanent --add-service=http --add-service=https
  firewall-cmd --reload
fi

echo "[5/5] Starting nginx ..."
nginx -t
systemctl enable nginx >/dev/null 2>&1 || true
systemctl restart nginx

rm -f /tmp/babgworld-setup.sh /tmp/babgworld-nginx.conf
echo
echo "Server setup done. Site folder: $SITE_DIR/current  (owner: $DEPLOY_USER)"
echo "REMEMBER: in the cloud console, allow inbound TCP 80 and 443 in the security group / firewall."
