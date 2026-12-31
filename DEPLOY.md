# 语音聊天室 - 部署指南

> 本次语音修复涉及 Socket.IO 回执和频道密码存储。请备份数据库，在同一发布窗口更新后端和前端，并提示用户刷新旧页面。新建或修改的密码采用 scrypt 存储。旧版本后端无法校验这种记录，回滚前应先核对数据兼容性。详见[发布与验收清单](docs/HEALTH_CHECK.md)。

## 架构

```
┌─────────────────────┐     ┌─────────────────────┐
│  前端服务器          │     │  后端服务器          │
│  <前端IP>            │     │  <后端IP>            │
│                     │     │                     │
│  Nginx (Docker)     │     │  Mediasoup (Docker)  │
│  127.0.0.1:8080     │◄───►│  0.0.0.0:3001        │
│                     │     │  MongoDB (Docker)    │
│  <前端域名>          │     │  <后端域名>          │
└─────────────────────┘     └─────────────────────┘
        WebRTC UDP / TCP 40000-49999
```

## 快速开始

| 场景 | 在哪台服务器 | 命令 |
|---|---|---|
| 全栈部署 | 后端服务器 | `bash deploy.sh` |
| 仅后端 | 后端服务器 | `bash deploy-backend.sh` |
| 仅前端 | 前端服务器 | `bash deploy-frontend.sh` |

## 前置条件

- 复制 `deploy.conf.example` 为 `deploy.conf` 并填写实际值
- 服务器已安装 Git，能访问代码仓库和构建所需的软件源
- 默认 Docker 后端使用 Linux x64 的预编译 Worker。当前内置 [mediasoup 3.40.0 官方发布包](https://github.com/versatica/mediasoup/releases/tag/3.40.0)，对应 `linux-x64-kernel6`。构建会按 `backend/package.json` 的版本选取文件并校验 SHA-256。升级时需同步更新依赖、锁文件、`mediasoup_release/` 中的二进制包和 Dockerfile 里的摘要。其他架构需要对应的镜像和 Worker。
- 按实际部署拓扑限制端口访问。脚本会尝试放行后端端口和 UDP 媒体端口，使用前请核对本机防火墙及云安全组。

| 端口 | 协议 | 用途 | 服务器 |
|---|---|---|---|
| 22 | TCP | SSH，仅限管理来源 | 两台 |
| 443 | TCP | HTTPS | 两台 |
| 3001 | TCP | 后端 API 和 Socket.IO，仅允许反向代理及本机访问 | 后端 |
| 8080 | TCP | 前端静态服务，默认只绑定本机回环地址 | 前端 |
| 40000-49999 | UDP | WebRTC 首选媒体通道 | 后端 |
| 40000-49999 | TCP | 可选媒体后备，部署脚本不会自动放行这一段 TCP 端口 | 后端 |

## 初次部署

### 1. 拉取代码

```bash
git clone https://github.com/barryu9/Voice_Chat_Room_Web.git voice-chat-room
cd voice-chat-room
cp deploy.conf.example deploy.conf
# 编辑 deploy.conf 填入实际的 IP、域名、密码
```

### 2. 上传屏蔽词库（可选）

未创建私有文件时，程序自动加载空的示例词库。以下命令适用于首次配置，已有词库请保留。

```bash
cp -n frontend/src/utils/blockedWords.example.ts frontend/src/utils/blockedWords.ts
cp -n backend/src/utils/blockedWords.example.js backend/src/utils/blockedWords.js
# 编辑词库文件填入需要屏蔽的词汇
```

### 3. 运行部署脚本

```bash
# 全栈 (后端服务器)
bash deploy.sh

# 或仅后端 (后端服务器)
bash deploy-backend.sh

# 或仅前端 (前端服务器)
bash deploy-frontend.sh
```

### 4. 验证

```bash
# 后端健康检查
curl http://127.0.0.1:3001/health

# 前端状态
curl -I http://127.0.0.1:8080

# 容器状态
docker compose -f docker/docker-compose.yml ps
```

## 更新部署

先检查 `git status`。部署脚本会生成 `frontend/.env.production`，全栈部署还会生成 `docker/nginx/default.conf`。若服务器在这些受版本控制的文件中有自定义配置，请先备份并核对与 `deploy.conf` 的对应关系，避免更新时覆盖本机设置。

```bash
cd voice-chat-room
git pull
bash deploy.sh
```

## 反向代理配置

### 前端 Nginx

```nginx
server {
    listen 443 ssl http2;
    server_name <前端域名>;

    ssl_certificate     /path/to/fullchain.pem;
    ssl_certificate_key /path/to/privkey.pem;

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    location /socket.io/ {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_read_timeout 86400s;
    }
}
```

### 后端 Nginx

```nginx
server {
    listen 443 ssl http2;
    server_name <后端域名>;

    ssl_certificate     /path/to/fullchain.pem;
    ssl_certificate_key /path/to/privkey.pem;

    location / {
        proxy_pass http://127.0.0.1:3001;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_read_timeout 86400s;
    }
}
```

## 故障排查

```bash
# 查看日志
docker compose -f docker/docker-compose.yml logs -f

# 查看单个服务
docker compose -f docker/docker-compose.yml logs -f backend

# 重启服务
docker compose -f docker/docker-compose.yml restart

# 进入容器
docker exec -it vc-backend sh

# 查看端口监听
netstat -tlnp | grep -E "3001|8080|27017"

# 查看磁盘空间
df -h
docker system df
```

## 离线部署

如果服务器无法访问代码仓库，可以传输当前已提交的版本。压缩包不会包含本机的 `deploy.conf`、私有词库或未提交的修改，请在部署端保留这些文件。首次构建仍需访问镜像源和 npm 软件源。

```bash
# 本地打包
git archive --format=tar.gz -o vc.tar.gz HEAD
scp vc.tar.gz root@<服务器IP>:/root/

# 服务器解压
mkdir -p voice-chat-room && cd voice-chat-room
tar -xzf ../vc.tar.gz
```

## 环境变量

全栈及后端部署脚本会从 `deploy.conf` 生成 `docker/.env`，Compose 再向后端注入配置。

| 变量 | 说明 |
|---|---|
| `PUBLIC_IP` | 服务器公网 IP (WebRTC 信令) |
| `ADMIN_PASSWORD` | 管理面板密码 |
| `MONGODB_URI` | MongoDB 连接串 |
| `CORS_ORIGIN` | 前端域名 (HTTPS) |
