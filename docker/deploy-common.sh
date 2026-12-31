#!/usr/bin/env bash
# Shared helpers for the three deployment entry points. Run from the repository root.
vc_require_tools() {
    if ! command -v docker >/dev/null || ! docker compose version >/dev/null; then
        echo "请先安装 Docker Engine 和 Compose 插件" >&2
        return 1
    fi
    command -v curl >/dev/null || { echo "请先安装 curl" >&2; return 1; }
}

vc_write_backend_env() (
    set -e
    local file="${1:-docker/.env}"
    local origin="${CORS_ORIGIN:-https://${DOMAIN_FRONTEND:-}}"
    if [[ -z "${PUBLIC_IP_BACKEND:-}" || -z "${ADMIN_PASSWORD:-}" || ${#ADMIN_PASSWORD} -lt 15 ||
          "$ADMIN_PASSWORD" == *$'\n'* || "$ADMIN_PASSWORD" == *$'\r'* ||
          "$origin" != https://?* || "$origin" == *'*'* ]]; then
        echo "请设置后端公网地址、至少 15 个字符的单行管理员密码和明确的 HTTPS 前端来源" >&2
        exit 1
    fi
    # Escape literal backslashes, quotes and dollar signs for Compose dotenv.
    local escaped
    escaped=$(printf '%s' "$ADMIN_PASSWORD" | sed 's/\\/\\\\/g; s/"/\\"/g; s/\$/$$/g')
    umask 077
    local temp
    temp=$(mktemp "$file.XXXXXXXX")
    cat > "$temp" <<EOF
PUBLIC_IP=$PUBLIC_IP_BACKEND
ADMIN_PASSWORD="$escaped"
CORS_ORIGIN=$origin
TRUSTED_PROXY_IP=${TRUSTED_PROXY_IP:-}
MONGO_PORT=${MONGO_PORT:-27017}
MONGO_DB_NAME=${MONGO_DB_NAME:-voice-chat-prod}
BACKEND_PORT=${BACKEND_PORT:-3001}
BACKEND_HOST=${BACKEND_HOST:-0.0.0.0}
NGINX_PORT=${NGINX_PORT:-8080}
RTC_MIN_PORT=${RTC_MIN_PORT:-40000}
RTC_MAX_PORT=${RTC_MAX_PORT:-49999}
MEDIASOUP_LISTEN_IP=${MEDIASOUP_LISTEN_IP:-0.0.0.0}
EOF
    chmod 600 "$temp"
    mv -f "$temp" "$file"
)

vc_wait_http() {
    local attempt
    for attempt in {1..30}; do
        if curl --fail --silent --max-time 2 --output /dev/null "$1"; then
            echo "  $1 服务就绪"
            return 0
        fi
        sleep 1
    done
    echo "未通过健康检查，请查看容器状态和日志。检查地址为 $1" >&2
    return 1
}
