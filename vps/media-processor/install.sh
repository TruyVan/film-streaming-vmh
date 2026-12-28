#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# Film Streaming — Cài đặt dịch vụ chuyển đổi MKV -> MP4 trên Oracle Cloud VPS
# Cách chạy (từ thư mục vps/media-processor trên VPS):
#   sudo bash install.sh
# ==============================================================================

INSTALL_DIR="/opt/film-media-processor"
SERVICE_NAME="film-media-processor"
SERVICE_DST="/etc/systemd/system/${SERVICE_NAME}.service"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if [[ "${EUID}" -ne 0 ]]; then
  echo "Vui lòng chạy với sudo: sudo bash install.sh"
  exit 1
fi

echo "==> 1. Cài đặt ffmpeg và nodejs..."
apt-get update -qq
apt-get install -y ffmpeg nodejs

echo "==> 2. Kiểm tra phiên bản Node.js (cần >= 18) và ffmpeg..."
NODE_MAJOR="$(node -p "process.versions.node.split('.')[0]")"
if [[ "${NODE_MAJOR}" -lt 18 ]]; then
  echo "LỖI: Node.js hiện tại là $(node -v). Cần Node.js >= 18."
  exit 1
fi
echo "    Node:   $(node -v)"
echo "    ffmpeg: $(ffmpeg -version | head -n 1)"

echo "==> 3. Tạo thư mục làm việc & phân quyền www-data..."
mkdir -p "${INSTALL_DIR}" /var/www/cinema/{videos,subtitles,thumbnails}
cp "${SCRIPT_DIR}/server.mjs" "${INSTALL_DIR}/server.mjs"
cp "${SCRIPT_DIR}/film-media-processor.service" "${SERVICE_DST}"
chown -R www-data:www-data "${INSTALL_DIR}" /var/www/cinema

echo "==> 4. Kích hoạt systemd service (${SERVICE_NAME})..."
systemctl daemon-reload
systemctl enable --now "${SERVICE_NAME}"
systemctl restart "${SERVICE_NAME}"

sleep 1
echo "==> 5. Kiểm tra health endpoint cục bộ..."
if curl -sf http://127.0.0.1:4100/media-api/health; then
  echo ""
  echo "OK: Dịch vụ ${SERVICE_NAME} đã chạy ổn định trên 127.0.0.1:4100!"
else
  echo ""
  echo "LỖI: Service không phản hồi. Xem log:"
  journalctl -u "${SERVICE_NAME}" -n 30 --no-pager
  exit 1
fi

echo ""
echo "Bước cuối: Kiểm tra /etc/nginx/sites-available/cinema.conf đã có 2 block"
echo "  - location = /_auth_admin_strict"
echo "  - location /media-api/"
echo "(Xem mẫu đầy đủ tại: nginx/oracle-cloud-vod.conf)"
echo "Sau đó chạy: sudo nginx -t && sudo systemctl reload nginx"
