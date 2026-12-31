FROM node:22-slim

# apt 阿里云镜像 + mediasoup 编译依赖
RUN sed -i 's/deb.debian.org/mirrors.aliyun.com/g' /etc/apt/sources.list.d/debian.sources \
    && apt-get update && apt-get install -y --no-install-recommends \
    python3 python3-pip make g++ \
    && ln -s /usr/bin/python3 /usr/bin/python \
    && rm -rf /var/lib/apt/lists/*

# npm 淘宝镜像 + pip 阿里云镜像
RUN npm config set registry https://registry.npmmirror.com
ENV PIP_BREAK_SYSTEM_PACKAGES=1
ENV PIP_INDEX_URL=https://mirrors.aliyun.com/pypi/simple/

WORKDIR /app
COPY backend/package*.json ./
COPY mediasoup_release/mediasoup-worker-*-linux-x64-kernel6.tgz /tmp/mediasoup_release/

# The Node package and the prebuilt worker must come from the same release.
# Check the official Linux x64 archive before extracting or executing it.
ENV MEDIASOUP_WORKER_BIN=/tmp/mediasoup_release/mediasoup-worker
RUN version="$(node -p 'require("./package.json").dependencies.mediasoup')" && \
    archive="/tmp/mediasoup_release/mediasoup-worker-${version}-linux-x64-kernel6.tgz" && \
    test "$(node -p 'process.arch')" = x64 && \
    echo "1f172ba7777fb1ddd9664e627362a2f0761c09bb2892b2394d62189455892469  ${archive}" | sha256sum -c - && \
    tar xzf "${archive}" -C /tmp/mediasoup_release/ mediasoup-worker && \
    chmod +x "${MEDIASOUP_WORKER_BIN}"
RUN npm ci --omit=dev --no-audit

COPY backend/src ./src
# Compose supplies all production environment variables at runtime.
ENV NODE_ENV=production
EXPOSE 3001
EXPOSE 40000-49999/udp 40000-49999/tcp
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3001) + '/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
CMD ["node", "src/index.js"]
