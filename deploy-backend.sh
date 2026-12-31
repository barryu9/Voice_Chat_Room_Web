#!/bin/bash
# === 语音聊天室 - 后端部署 ===
# 在后端服务器上执行: bash deploy-backend.sh
# 首次部署或 Dockerfile 有改动: bash deploy-backend.sh --clean
# 部署: MongoDB + Mediasoup 后端

set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
CONFIG="$SCRIPT_DIR/deploy.conf"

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

BLOCKED_WORDS_FILE="$SCRIPT_DIR/backend/src/utils/blockedWords.js"
BLOCKED_WORDS_EXAMPLE="$SCRIPT_DIR/backend/src/utils/blockedWords.example.js"
if [ ! -f "$BLOCKED_WORDS_FILE" ] && [ -f "$BLOCKED_WORDS_EXAMPLE" ]; then
  cp "$BLOCKED_WORDS_EXAMPLE" "$BLOCKED_WORDS_FILE"
  echo "  ⚠ 已从示例文件创建 blockedWords.js（词库为空，可按需编辑）"
fi

BUILD_FLAG=""
if [ "$1" == "--clean" ]; then
  echo "  ▶ --clean 模式：强制重新构建（不使用缓存）"
  BUILD_FLAG="--no-cache"
fi

echo "========================================"
echo "  语音聊天室 - 后端部署"
echo "  域名:  https://${DOMAIN_BACKEND:-$PUBLIC_IP_BACKEND}"
echo "  端口:  $BACKEND_PORT"
echo "  版本:  v2026.05.27.1"
echo "========================================"

echo "[1/5] 检查 Docker..."
echo "  Docker $(docker --version 2>&1 | head -1) ✓"

echo "[2/5] 检查 mediasoup-worker 预编译二进制..."
if ls "$SCRIPT_DIR/mediasoup_release/mediasoup-worker-"*.tgz >/dev/null 2>&1; then
  MEDIA_RELEASE=$(ls "$SCRIPT_DIR/mediasoup_release/mediasoup-worker-"*.tgz 2>/dev/null | head -1)
  echo "  mediasoup-worker 预编译文件存在 ✓ ($(basename "$MEDIA_RELEASE"))"
else
  echo "  ⚠ 未找到 mediasoup-worker 预编译文件，Dockerfile 将回退处理"
fi

echo "[3/5] 核对防火墙..."
echo "  请确认已放行媒体端口 UDP ${RTC_MIN_PORT:-40000}-${RTC_MAX_PORT:-49999}，并限制 SSH 和信令端口的访问来源。"
echo "  此脚本不会改动服务器防火墙。"

echo "[4/5] 构建并启动..."
docker pull mongo:7.0 2>/dev/null || true
docker compose -f docker/docker-compose.yml build $BUILD_FLAG backend
docker compose -f docker/docker-compose.yml up -d mongo backend
echo "  后端容器已启动 ✓"

echo "[5/5] 验证..."
vc_wait_http "http://127.0.0.1:${BACKEND_PORT}/health"

echo ""
echo "========================================"
echo "  后端部署完成!"
echo "========================================"
