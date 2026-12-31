# 语音聊天室 - 部署指南

> 本次语音修复涉及 Socket.IO 回执和频道密码存储。请备份数据库，在同一发布窗口更新后端和前端，并提示用户刷新旧页面。新建或修改的密码采用 scrypt 存储。旧版本后端无法校验这种记录，回滚前应先核对数据兼容性。请一并备份站点设置中的私有代号密钥。详见[发布与验收清单](docs/HEALTH_CHECK.md)与[免注册风险和测试结果](docs/UX_AUDIO_SECURITY.md)。

## 架构

```
┌─────────────────────┐     ┌─────────────────────┐
│  前端服务器          │     │  后端服务器          │
│  <前端IP>            │     │  <后端IP>            │
│                     │     │                     │
│  Nginx (Docker)     │     │  Mediasoup (Docker)  │
│  127.0.0.1:8080     │     │  0.0.0.0:3001        │
│                     │     │  MongoDB (Docker)    │
│  <前端域名>          │     │  <后端域名>          │
└─────────────────────┘     └─────────────────────┘
客户端分别访问前端 HTTPS 与后端 HTTPS / WSS
客户端 ↔ 后端 WebRTC UDP / TCP 40000-49999
```

## 快速开始

| 场景 | 在哪台服务器 | 命令 |
|---|---|---|
| 全栈部署 | 后端服务器 | `bash deploy.sh` |
| 仅后端 | 后端服务器 | `bash deploy-backend.sh` |
| 仅前端 | 前端服务器 | `bash deploy-frontend.sh` |

## 前置条件

- 复制 `deploy.conf.example` 为 `deploy.conf` 并填写实际值
- 服务器安装 Git、Bash、curl、Docker Engine 和 Compose 插件，并能访问构建所需的软件源。脚本不再直接执行网络安装脚本。参考 [Docker 官方安装说明](https://docs.docker.com/engine/install/ubuntu/)。
- 默认 Docker 后端使用 Linux x64 的预编译 Worker。当前内置 [mediasoup 3.40.0 官方发布包](https://github.com/versatica/mediasoup/releases/tag/3.40.0)，对应 `linux-x64-kernel6`。构建会按 `backend/package.json` 的版本选取文件并校验 SHA-256。升级时需同步更新依赖、锁文件、`mediasoup_release/` 中的二进制包和 Dockerfile 里的摘要。其他架构需要对应的镜像和 Worker。
- 按实际部署拓扑限制端口访问。脚本不修改防火墙，也不会撤销老版本曾添加的规则。请检查主机防火墙及云安全组，手动开放媒体 UDP 范围，限制信令端口和 SSH。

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
cp -n deploy.conf.example deploy.conf
chmod 600 deploy.conf
# 编辑 deploy.conf 填入实际的 IP、域名、密码
```

此分支尚未推送时，远端默认分支不包含本轮修改。可按下方「离线部署」从本地已提交版本打包。`deploy.conf` 由 Bash 加载，请只使用自己维护的配置。带美元符号的口令可用单引号包裹。只部署前端的主机无需复制后端初始化口令。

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

脚本先构建，成功后调用 [Compose up](https://docs.docker.com/reference/cli/docker/compose/up/) 更新所需容器。只部署后端时仅构建后端并启动 MongoDB 和后端。只部署前端时保留已有 `docker/.env`。更新后会等待本机 HTTP 健康检查，失败时返回非零退出码。语音服务重启仍会中断通话。

### 4. 验证

```bash
# 后端健康检查
curl http://127.0.0.1:3001/health

# 前端状态
curl -I http://127.0.0.1:8080

# 容器状态
docker compose -f docker/docker-compose.yml ps
```

在外网测试设备上另行检查 HTTPS、信令握手、收发媒体、断线重连和管理员登录。静态页响应应带有 `docker/nginx/security-headers.inc` 中的安全头。外层代理请保留这些头，避免叠加会阻止 RNNoise 或麦克风的冲突策略。媒体端口连通性无法通过 `/health` 验证。

## 更新部署

先检查 `git status`。部署脚本会生成 `frontend/.env.production`，全栈部署还会生成 `docker/nginx/default.conf`。若服务器在这些受版本控制的文件中有自定义配置，请先备份并核对与 `deploy.conf` 的对应关系，避免更新时覆盖本机设置。

```bash
cd voice-chat-room
git pull
bash deploy.sh
```

## 反向代理配置

同机部署可让前端域名和信令域名相同。下面第一个示例假设 HTTPS 入口和后端位于同一主机，直接将 `/socket.io/` 转到本机后端。若前端和后端分机部署，移除前端侧的 `location /socket.io/`，在后端主机按第二个示例配置 HTTPS。将 `DOMAIN_BACKEND` 设置为后端域名，脚本会把该地址写入前端构建环境。`CORS_ORIGIN` 始终填写用户实际访问的**前端**来源。

后端默认按直连来源地址限制口令尝试。同机反代通过 IPv4 回环直连时可设 `TRUSTED_PROXY_IP=127.0.0.1`，同时将 `BACKEND_HOST=127.0.0.1`。此项需要入口代理覆盖 `X-Real-IP`。如果经过额外的容器代理或 CDN，请先核对真实直连地址和各层转发规则。将所有访问者识别成同一地址会造成误限速。保留容器内 `host.docker.internal` 转发方案时，后端需要监听容器可达的地址，请用防火墙限制访问范围。

### 同机信令和前端 Nginx

```nginx
server {
    listen 443 ssl http2;
    server_name <前端域名>;

    ssl_certificate     /path/to/fullchain.pem;
    ssl_certificate_key /path/to/privkey.pem;

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_set_header Host $http_host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    location /socket.io/ {
        proxy_pass http://127.0.0.1:3001;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $http_host;
        proxy_read_timeout 86400s;
    }
}
```

### 分机部署的后端 Nginx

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
        proxy_set_header Host $http_host;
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

## 管理身份升级

首次部署或从共享管理密码升级时，先生成新的 `ADMIN_PASSWORD`，在受限网络中启动新版本并访问 `/?admin`，用昵称进入大厅，点击盾牌 → 激活账号。设置独立长密码和验证器，安全保存 8 个一次性恢复码，然后再开放站点。初始化成功后，原共享口令不能用于登录或重置账号。

**请分别备份 MongoDB 与 `admin-keys` 命名卷。** 容器使用 `/app/.admin-private/mfa.key` 解密验证器密钥。迁移、换 Compose 项目名或清理卷之前，先核对备份和恢复流程。已有账号时密钥缺失会导致后端启动失败。直接运行后端的密钥配置、单实例限制和升级验收见[管理安全指南](docs/ADMIN_SECURITY.md)。

## 环境变量

全栈及后端部署脚本从 `deploy.conf` 生成权限为 600 的 `docker/.env`。注意 [Compose 环境变量优先级与转义](https://docs.docker.com/compose/how-tos/environment-variables/variable-interpolation/)，不要在部署终端或 CI 中导出会覆盖这些值的同名变量。`bash tests/deploy.sh` 用模拟值验证配置解析，不启动容器。避免将含真实密码的 Compose 解析结果写入日志。

| 变量 | 说明 |
|---|---|
| `PUBLIC_IP` | 由 `PUBLIC_IP_BACKEND` 生成，用于向 WebRTC 客户端公布可达的媒体地址 |
| `ADMIN_PASSWORD` | 首位站长激活口令，去除首尾空白后至少 15 个字符，最长 1,024 个代码单元。部署脚本接受单行输入 |
| `MONGODB_URI` | Compose 根据 `MONGO_PORT` 和 `MONGO_DB_NAME` 生成本机 MongoDB 连接串 |
| `CORS_ORIGIN` | 前端完整 HTTPS 来源，多个值用英文逗号分隔，不含路径或通配符。未指定时默认 `https://DOMAIN_FRONTEND` |
| `TRUSTED_PROXY_IP` | 可选，仅信任这一个直连反向代理写入的 `X-Real-IP` |
| `VITE_SOCKET_URL` | 前端构建时指定的 HTTPS 信令地址。手动构建留空时走同源代理 |
