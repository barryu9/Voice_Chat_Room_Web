#!/bin/bash
# === 语音聊天室 - 全栈部署 ===
# 在后端服务器上执行: bash deploy.sh
# 部署: MongoDB + Mediasoup 后端 + Nginx 前端
# 需要 deploy.conf 配置文件

set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
CONFIG="$SCRIPT_DIR/deploy.conf"
NGINX_TEMPLATE="$SCRIPT_DIR/docker/nginx/default.conf.template"
NGINX_CONF="$SCRIPT_DIR/docker/nginx/default.conf"

if [ ! -f "$CONFIG" ]; then
    echo "ERROR: 找不到 deploy.conf"
    echo "  cp deploy.conf.example deploy.conf"
    exit 1
fi

cd "$SCRIPT_DIR"
source "$CONFIG"
source docker/deploy-common.sh
vc_require_tools

vc_write_backend_env
BACKEND_PORT="${BACKEND_PORT:-3001}"

# ---- 生成 nginx 配置 ----
sed "s/BACKEND_PORT_PLACEHOLDER/${BACKEND_PORT}/g" "$NGINX_TEMPLATE" > "$NGINX_CONF"

# ---- 生成前端生产配置 ----
cat > frontend/.env.production << EOF
VITE_SOCKET_URL=https://${DOMAIN_BACKEND:-$PUBLIC_IP_BACKEND}
VITE_API_URL=https://${DOMAIN_BACKEND:-$PUBLIC_IP_BACKEND}/api
EOF

NGINX_PORT="${NGINX_PORT:-8080}"

echo "========================================"
echo "  语音聊天室 - 全栈部署"
echo "  前端:  https://${DOMAIN_FRONTEND:-$PUBLIC_IP_FRONTEND}"
echo "  后端:  https://${DOMAIN_BACKEND:-$PUBLIC_IP_BACKEND}"
echo "  端口:  前端 $NGINX_PORT | 后端 $BACKEND_PORT | Mongo $MONGO_PORT"
echo "  版本:  v2026.05.27.1"
echo "========================================"

echo "[1/5] 检查 Docker..."
echo "  Docker $(docker --version 2>&1 | head -1) ✓"

echo "[2/5] 核对防火墙..."
echo "  请确认已放行媒体端口 UDP ${RTC_MIN_PORT:-40000}-${RTC_MAX_PORT:-49999}，并限制 SSH 和信令端口的访问来源。"
echo "  此脚本不会改动服务器防火墙。"

echo "[3/5] 拉取基础镜像..."
docker pull mongo:7.0 &
docker pull nginx:stable-alpine &
docker pull node:22-slim &
wait
echo "  基础镜像就绪 ✓"

echo "[4/5] 构建并启动..."
docker compose -f docker/docker-compose.yml build
docker compose -f docker/docker-compose.yml up -d
echo "  容器已启动 ✓"

echo "[5/5] 验证..."
vc_wait_http "http://127.0.0.1:${BACKEND_PORT}/health"
vc_wait_http "http://127.0.0.1:${NGINX_PORT}/"
docker compose -f docker/docker-compose.yml ps

echo ""
echo "========================================"
echo "  部署完成!"
echo "========================================"
