# Voice Chat Room 语音聊天室

[English](./README_EN.md)

一个轻量、无需注册的实时多人语音聊天室。用户输入昵称即可进入频道列表，点击“加入语音”后才会出现在频道成员网格中。项目专注于稳定的语音通话、清晰的麦克风处理、主题化界面，以及适合小团队或朋友临时开麦的管理能力。

## 主要功能

[八项新功能的入口、默认值和验收步骤](docs/ROOM_FEATURES.md)

- [无人主持的桌游房](docs/TABLETOP.md)提供像素风《月隐村》和漫画风《雾港议会》。可免注册组桌、编辑职业和房规、单人练习。服务器负责发牌、切换语音、计票和判胜。桌内可读故事、玩法、职业图鉴与 Wiki，也能给其他席位做私人标注。
- [剧本杀](docs/MYSTERY.md)可选新手本《雨夜末场》（4 至 6 人）、中等难度《校园七大不可思议》（固定 5 人）和进阶本《江湖客栈》（固定 4 人）。每桌另有 6 个幽灵观战席，支持私密剧本、分场景语音、像素地图、插画搜证、角色对白、私人背包、同场景拖动分享与递交、选角换角、调查动态、讨论出示、机关、专长、讨论缓冲、投票加时、按幕投票与终局复盘。WASD 和 E 或点击标记，手机横屏游玩。
- 免注册进入。输入昵称即可加入，勾选后 30 天内可自动进入。设备标识仅用于访客管理，其他成员看到的是站内代号。同名成员用短号区分。
- 频道大厅：支持系统频道和用户自建频道，可设置人数上限、密码、公告和管理配置。
- 实时语音：基于 Mediasoup SFU，语音成员只在真正加入语音后显示。
- 麦克风处理：支持 RNNoise 降噪、浏览器原生回声消除、自研自动增益、手动增益、峰值限制、收声阈值和静音。
- 共享 AudioContext 上的原生人声均衡器。支持用同一段录音对比不降噪、轻柔和标准降噪。
- 18 种变声预设支持本机试听、独立电平补偿和切换过渡。手动静音同时截断混响。
- 智能校准可先试听再应用。麦克风菜单提供日常通话、安静耳机、手机外放、游戏开黑和嘈杂环境五种场景。
- 可选按住 V 键或长按麦克风说话。点亮星标可在本机重点收听，点击通话质量栏可查看每路接收统计。
- 自定义变声支持调整音高、共振峰模拟、低音、明亮度和混响，可在本机保存 8 组参数。
- 频道分享提供普通链接、可撤销的限时邀请和本地生成的二维码。文字聊天支持屏蔽、举报、链接控制与发言间隔，管理员可以全站关闭。
- 提示音系统：偏好设置中可开关并预览提示音。
- 扬声器设置支持自动均衡人声、总音量和成员独立音量。
- 说话状态：服务端 AudioLevelObserver 统一判断所有用户的说话状态，自己的卡片也使用同一套触发条件。
- 主题系统：外观和主题色分离，支持暗夜、日光、涂鸦、极黑、霓虹、纸张、海盐、漫画，以及红、黄、蓝、绿、青、紫、粉、橙和自定义主题色。
- 主题化 UI：按钮、提示、单选开关、音量条、正在说话光效、当前外观指示器等都会随主题变化。
- 管理面板：支持频道管理、公告、封禁、踢出、站点设置等能力。
- 部署友好：提供 Docker Compose、Nginx 和 MongoDB 配置。

## 界面预览

桌面端可将指针移到图标上或用 Tab 聚焦查看提示。移动端保留底部通话栏，频道菜单收纳分享、设置和管理操作。昵称登录及全部八种外观继续可用。

![新版桌面频道大厅，包括成员侧栏和频道人数、音质](docs/review/modern-lobby.png)

| 昵称进入 | 手机通话 | 管理员聊天设置 |
| --- | --- | --- |
| ![免注册登录页](docs/review/modern-login.png) | ![重点收听、成员音量和通话控制](docs/review/modern-priority-mobile.png) | ![全局聊天、链接与发言间隔开关](docs/review/modern-settings.png) |

## 技术栈

**前端**

- React 18 + TypeScript + Vite
- TailwindCSS
- Zustand
- Socket.io-client
- mediasoup-client
- Tone.js

**后端**

- Node.js + Express
- Socket.io
- Mediasoup 3.x
- Mongoose
- mongodb-memory-server 开发环境兜底

**部署**

- Docker + Docker Compose
- MongoDB
- Nginx

## 快速开始

推荐使用 Node.js 24，最低为 22.18。首次安装后端时需要下载与操作系统匹配的 mediasoup worker 和开发用 MongoDB 二进制文件。请在仓库根目录执行以下命令。

```bash
git clone https://github.com/barryu9/Voice_Chat_Room_Web.git voice-chat-room
cd voice-chat-room
npm ci
npm --prefix backend ci
npm --prefix frontend ci
npm run dev
```

前端位于 [https://127.0.0.1:5173](https://127.0.0.1:5173)，后端健康检查位于 [http://127.0.0.1:3001/health](http://127.0.0.1:3001/health)。开发模式默认只监听本机。未配置 `MONGODB_URI` 时，开发用数据库随进程退出清空。示例词库为空，可以在 `frontend/src/utils/blockedWords.ts` 和 `backend/src/utils/blockedWords.js` 配置私有词库。

仓库中的证书仅用于本机调试。需要管理功能时，在启动后端前配置至少 15 个字符的 `ADMIN_PASSWORD` 作为站长初始化口令。局域网联调请先使用受设备信任的 HTTPS 证书，设置后端 `HOST`、`MEDIASOUP_LISTEN_IP`，将 `MEDIASOUP_ANNOUNCED_IP` 设为客户端能访问的局域网地址，并给 Vite 指定对应的 `--host`。详见[项目体检与真机验收](docs/HEALTH_CHECK.md)和[界面、降噪、变声与访客安全复查](docs/UX_AUDIO_SECURITY.md)。

## 音频链路

```text
麦克风 → 浏览器回声消除 → 可选 RNNoise → 可选人声均衡 → 85 Hz 高通
       → 自动增益与软噪声门 → 手动增益和静音 → 可选变声 → 峰值限制
       → Opus → mediasoup SFU → 每位发言者独立的原生 <audio>
```

- 麦克风默认启用回声消除和应用自动增益，并请求关闭浏览器降噪和自动增益。默认启用标准 RNNoise。设备强制使用内置降噪时跳过应用降噪。外放吞字时保留回声消除，在「麦克风设置」中试听轻柔和不降噪。
- 自动增益用增益前的浮点样本估计音量，目标为约 `−24 dBFS`，修正范围为 `−16 至 +20 dB`。软噪声门在启用回声消除时延长保持时间，手动静音独立生效。
- 扬声器设置中的「自动均衡人声」默认开启。浏览器按接收流的近期能量分别衰减过响声音，始终保留总音量、成员音量和静音选择。原生播放音量上限为 100%，极弱输入仍需在说话端调节。
- 测试录音只保留在当前浏览器内存中。通话时优先戴耳机并先静音，避免外放被麦克风采集。音效在客户端处理，媒体由服务端转发，未提供端到端加密。

## 说话状态

后端通过 Mediasoup `AudioLevelObserver` 判断正在说话的用户，并广播给房间内客户端。前端不再用本地音量单独判断自己的说话状态，因此自己看到的状态和其他人看到的状态保持一致。

用户卡片在说话时会显示：

- 头像外扩散波纹
- 主题化卡片光效
- 昵称旁的绿色扬声器图标

卡片本身不会再因为说话而放大。

## 外观与偏好设置

登录页和频道页都使用偏好设置弹窗管理外观、主题色和提示音。外观决定整体视觉风格，主题色决定主色调，两者互相独立。

可用外观：

- 暗夜
- 日光
- 涂鸦
- 极黑
- 霓虹
- 纸张
- 海盐
- 漫画

可用主题色：

- 红、黄、蓝、绿、青、紫、粉、橙
- 自定义深色主题色
- 自定义浅色主题色

## 管理能力

普通访客仍然只需昵称。首次部署或升级请先更换 `ADMIN_PASSWORD`，通过 `/?admin` 进入大厅，点击盾牌 → 激活账号，设置个人密码、绑定验证器并保存一次性恢复码。之后使用独立账号、密码和动态码登录。详见[管理账号与安全升级](docs/ADMIN_SECURITY.md)。

管理面板提供以下功能。

- 创建、编辑、删除频道
- 配置频道人数、密码和功能开关
- 发布和管理公告
- 踢出用户
- 封禁用户
- 修改站点设置，关闭聊天、调整发言间隔和链接权限
- 处理举报、删除消息、限制文字发言
- 更换验证器和密码。站长可管理其他账号、查询 90 天操作审计

管理操作采用请求-确认模式：前端等待后端 ACK 后再显示成功提示，避免误报保存成功。

访客昵称和设备标识均不能作为身份凭证。熟人房间可设置密码，公开运营前应评估入场审核、共享出口限流和隐私要求。

## 生产部署

部署前请阅读[部署指南](DEPLOY.md)，备份数据库，并在同一发布窗口更新前后端。手动生产构建默认走同源代理，分离部署需要为构建设置 `VITE_SOCKET_URL`。部署脚本会从 `deploy.conf` 生成对应配置。

生产结构：

```text
Internet
  -> Your reverse proxy / TLS
     -> Nginx container (static files, 127.0.0.1:8080)
     -> Socket.IO (127.0.0.1:3001 on the backend host)
        -> MongoDB
WebRTC client <-> Mediasoup RTP UDP/TCP 40000-49999
```

注意事项：

- 后端镜像使用 `node:22-slim` 和配套的 Linux x64 Worker，构建时检查版本和压缩包摘要。
- Docker 后端使用宿主机网络，默认监听 `0.0.0.0:3001`，请限制信令端口的外部访问。
- Nginx 默认绑定 `127.0.0.1:8080`。
- 媒体首选 UDP `40000-49999`。部署脚本不修改防火墙，请核对媒体端口和所需的 TCP 后备端口。
- 生产环境需要独立初始化口令（至少 15 个字符）、验证器密钥的持久备份、HTTPS 来源清单 `CORS_ORIGIN` 及持久 MongoDB。代理限速配置见[部署指南](DEPLOY.md)。

## 项目结构

| 目录 | 职责 |
| --- | --- |
| `frontend/src/components/` | 大厅、房间、音频设置和管理面板 |
| `frontend/src/hooks/` | 设备选取、入房预检、通话生命周期和录音预览 |
| `frontend/src/services/` | 音频处理、远端播放、WebRTC 和 Socket.IO 信令 |
| `frontend/src/stores/` | Zustand 用户、频道、语音、管理和变声状态 |
| `backend/src/socket/handlers/` | 登录与恢复、房间、媒体和管理请求 |
| `backend/src/mediasoup/` | Worker、Router、Transport、Producer、Consumer 和发言观察 |
| `backend/src/services/` 与 `models/` | 频道、权限、限制、公告及 MongoDB 数据模型 |
| `docker/` 与 `mediasoup_release/` | 容器配置、Nginx 和配套 Linux worker |
| `tests/` | 音频算法、本地服务器、浏览器和生产构建测试 |

## 常用检查

在仓库根目录运行。浏览器测试使用本机 Chrome、Edge 或 Chromium，可通过 `CHROME_PATH` 指定可执行文件。测试使用临时 MongoDB、模拟麦克风和本机回环地址。

```bash
npm test
npm run build
npm run test:browser
npm run test:mic
npm run test:voice
npm run test:room
npm run test:tabletop
node tests/mystery.browser.mjs 4
npm run test:tabletop:full
npm run test:security
npm run test:effects
npm run test:a11y
npm run test:production
```

`test:mic` 检查复麦延迟、丢失回执、快速静音、按住说话、旧会话和入会中断。详见[复麦故障定位与多人语音压测](docs/MIC_RECOVERY.md)。

`test:security` 验证双因素认证、角色、审计和访客举报。`test:room` 用三名访客联调八项新功能，并独立解码二维码。`test:voice` 检查试听、断线和变声权限，`test:effects` 检查降噪、音量和音高，`test:a11y` 检查界面与键盘操作。`test:production` 会单独构建隔离的生产包并检查安全头和通话。

用本地 WAV 生成独立试听页，可在无需服务器和麦克风时比较 18 个变声预设与两档降噪。下面示例截取前 5 秒。生成的 `local-audio-review/listen.html` 包含录音，请仅使用允许保存和分享的素材。输出文件不纳入 Git。

```bash
npm run review:audio -- ./speech.wav 5
```

## 许可证

MIT
