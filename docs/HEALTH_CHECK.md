# 语音聊天室体检与验收记录

> 本文保留第一轮改动、结构说明与测量数据。后续界面改进、两档降噪、18 个变声预设、多人实测和免注册安全评估请见[复查报告](UX_AUDIO_SECURITY.md)。部署以最新[部署指南](../DEPLOY.md)为准。

本次以 [barryu9/Voice_Chat_Room_Web 的 870c027](https://github.com/barryu9/Voice_Chat_Room_Web/commit/870c027830d59d029f71731a7e5f67a147aae71b) 为基线，在 `fix/voice-balance-and-stability` 分支修改。所有通话、数据库和管理操作均在本机测试环境完成。未连接生产数据库，未改动线上服务。

## 先看使用体验

- **多人音量不齐**。建议各端保留「麦克风设置 → 自动增益」，手动增益先放在 1.0x。收听端的「扬声器设置 → 自动均衡人声」默认开启。仍能单独调整某个成员，或关闭自动均衡作对照。已有手动增益和成员音量会被保留。
- **开回声消除后吞字**。外放时先保留「回声消除」，暂时关掉「降噪」，再用同一句话试听。若开头或尾音仍容易丢，可把收声阈值从默认的 −45 dB 降至 −50 dB 试一次。降低阈值也会收进更多环境声。戴耳机时可以单独对照回声消除开关。
- **边界**。回声消除（AEC）在浏览器或系统的采集层执行。项目可减少后续门限、降噪和编码带来的额外损失，无法恢复设备已经抹掉的音节。[MDN 对回声消除约束的说明](https://developer.mozilla.org/en-US/docs/Web/API/MediaTrackConstraints/echoCancellation)解释了浏览器如何处理该请求。真实外放双讲仍应按文末清单听测。

## 结构与数据流

| 入口 | 分工 | 本次重点 |
| --- | --- | --- |
| [App.tsx](../frontend/src/App.tsx)、[组件](../frontend/src/components/) | React 登录、大厅、房间、管理面板 | 反馈是否准确，重复请求和离开后的清理 |
| [hooks](../frontend/src/hooks/)、[stores](../frontend/src/stores/) | React 生命周期、设备与 Zustand 状态 | 入房预检、重连意图、音量和静音的优先级 |
| [audioService.ts](../frontend/src/services/audioService.ts)、[remoteAudioService.ts](../frontend/src/services/remoteAudioService.ts) | 采集处理和每位成员的播放 | 发送端控增益，接收端逐人平衡 |
| [mediasoupService.ts](../frontend/src/services/mediasoupService.ts)、[socketService.ts](../frontend/src/services/socketService.ts) | WebRTC 与 Socket.IO | 逐次确认、订阅顺序和重连 |
| [后端入口](../backend/src/index.js)、[事件处理](../backend/src/socket/handlers/) | Node、Express、Socket.IO | 成员身份、房间容量、管理权限、异常处理 |
| [媒体层](../backend/src/mediasoup/)、[业务层](../backend/src/services/) | mediasoup 转发，Mongoose 保存业务数据 | 传输归属、资源释放、频道与禁言的一致性 |
| [容器配置](../docker/)、[回归测试](../tests/) | Nginx、Node、MongoDB、自动验收 | 生产资源加载、临时数据库、浏览器和实际 RTP |

加入频道后先获得成员与音频源快照。点击「加入语音」才创建上行 Producer。每个用户有一条发送 Transport 和一条接收 Transport，每个远端发言者对应一个 Consumer 及一个原生 `<audio>`。服务器按房间转发 Opus 音频，客户端负责处理和播放。N 人全互听会有 N × (N − 1) 路订阅。仅看到成员头像无法证明收到了音频包。

## 两个核心问题

### 音量差来自哪里

原来自动增益在自身增益之后测量，使用 8 位波形和界面定时更新。增益限制为 0.75 至 3 倍，过响的声音最多只降约 2.5 dB。安静成员还可能先跌到噪声门以下。原来的播放端主要依赖用户手调，各人设备和距离差异会同时出现。

1. [发送端控制器](../frontend/src/services/voiceDynamics.ts)在增益之前读取浮点样本。[音频工作线程](../frontend/src/services/voiceDynamics.worklet.ts)按 10 ms 窗计算均方根电平（RMS），活动段目标约为 −24 dBFS，自动修正范围 −16 至 +20 dB。遇到突然大声会快速回收增益，持续小声才逐步补偿。停顿时暂停学习，避免把底噪越抬越高。
2. 手动增益放在自动增益之后，保留用户调整。变声器之后再压缩和软限幅。静音同时关闭输出轨并把手动增益设为零，防止混响尾音泄出。
3. [接收端控制器](../frontend/src/services/playbackBalance.ts)每 400 ms 对共享接收连接采集一次统计。按轨道或 SSRC 匹配成员，用两个采样点之间的能量差除以采样时长差得到平均功率，参照 [W3C WebRTC Stats](https://www.w3.org/TR/webrtc-stats/#dom-rtcinboundrtpstreamstats-totalaudioenergy)。目标约为 −23 dBFS，最多衰减 18 dB，压低快、恢复慢。暂停或缺失统计时保持原有设置。总音量、成员音量、静音在第一帧前生效。
4. 原生音频元素最多播放到 100%。极弱输入、已经削波的输入，以及由系统独占输出音量的移动浏览器，仍需从麦克风距离或系统输入级别调整。

### 怎么减少回声消除后的断音

- [采集约束](../frontend/src/services/captureService.ts)请求单声道、48 kHz、浏览器 AEC，并请求关闭系统自动增益和降噪，避免和应用重复处理。切换 AEC 优先在原麦克风上应用约束并核对实际结果。确需重开时只换原始输入，保留正在发送的轨道。移除了后台每 30 秒强制重开麦克风的逻辑。
- 预检一次取得的流直接进入通话，避免短时间多次开关设备。取消、拒绝授权或迟到的授权都会清理。实时变声和人声清晰使用同一个 AudioContext。
- 软噪声门在 AEC 开启时降低开启阈值 3 dB，保持 1.05 秒，关闭时留 35% 的幅度。正常模式保持 0.65 秒。高通、独立限幅和关闭 Opus DTX 减少弱音再次被切掉的机会，代价是未静音时静段流量可能上升。
- 降噪模块无法初始化、运行异常或不支持 AudioWorklet 时，切回可用的采集路径。增益控制提供浮点分析器后备方案。[MDN 的 processorerror 说明](https://developer.mozilla.org/en-US/docs/Web/API/AudioWorkletNode/processorerror_event)指出异常节点会持续输出静音，因此需要从链路移除。

## 其他体检结果

| 优先级 | 原有症状或风险 | 处理与验证 |
| --- | --- | --- |
| 高 | 直接拉取缺少私有词库，前后端无法正常解析模块 | 加入空示例兜底，保留本地私有词库优先级。需配置实际词库才会过滤词条 |
| 高 | 同时加入时漏听个别成员，旧应答可能串到下一次请求 | 先监听再读快照，按请求关联确认，消费者就绪后恢复转发，失败释放再重试。做法参照 [mediasoup 通信流程](https://mediasoup.org/documentation/v3/communication-between-client-and-server/) |
| 高 | 断网后界面已连接却没有声音，取消重连后可能重新开麦 | 快速重连也重建两条连接，旧任务失效。只有本地仍希望恢复通话时才重新采集 |
| 高 | 频道列表含敏感字段，管理员密码保存在本地，设备标识被当作恢复凭据 | 过滤密码和创建者设备字段，清理旧管理密码存储。用服务端生成的随机会话凭证恢复身份，只留在当前页面内存，参照 [OWASP 会话管理建议](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) |
| 高 | 频道密码明文存储 | 新设和修改密码用带随机盐的 scrypt，参数 N=32768、r=8、p=3，参照 [OWASP 密码存储建议](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)。旧记录可读，需重新设定密码才转换 |
| 高 | 语音和管理请求缺少一致的归属校验，异常请求可能打断异步处理 | 验证房间、身份、传输方向、订阅归属及可修改字段。服务端暂停被禁言者的 Producer，解禁后保持麦克风关闭 |
| 中 | 房间改名、满员恢复、删除和过期限制不同步 | 最终分配席位前复核容量，限制跟随房间，清理定时器和媒体资源。数据库写入失败时不误报封禁成功 |
| 中 | 同设备多用户的音量、表情、延迟或变声状态互相覆盖 | 活跃会话按用户 ID 区分，历史音量仅作为初始偏好。发言检测不再只选最响的三人 |
| 中 | 登录断网卡住，管理表单误报成功，编辑时意外清空密码 | 增加超时、断线及监听器清理。保存成功以服务器回执为准，密码框只聚焦不更改旧值 |
| 中 | 按历史总丢包率调码率，超过频道上限 | 改用近期统计和往返时延，受频道上限约束。实际码率由浏览器协商和网络状况决定 |
| 中 | 生产构建默认连接固定公网地址，开发环境写死局域网 IP，Docker 健康检查依赖缺失 | 开发默认回环，手工生产构建默认同源，容器用 Node 检查健康，镜像忽略本机依赖和后端环境文件 |

## 实测与解读

本次测试于 2026 年 12 月 31 日在 Windows 进行，使用 Node.js 24.19、npm 12.0.2、桌面 Chrome 159、mediasoup 3.40.0 和临时 MongoDB 8.2.6。早期数据另标为 3.19.22。端到端测试使用隔离的浏览器上下文、模拟输入和本机回环地址。下表为代表性单次记录。电平单位是数字音频满量程分贝（dBFS），越接近 0 越响。P75 指把每个时间窗的电平从低到高排列后，取第 75 百分位。它适合比较同一句话的响度趋势，不能代替主观听感、LUFS 或物理声压测量。

### 同一句话经多人通话后的电平

6 个客户端同时入会，建立 12 条 Transport 和 30 路订阅。其中 3 路将同一段约 9.57 秒的系统合成语音缩放后送入 RNNoise、自动增益、Opus 和真实的 mediasoup Worker。另一台浏览器按约 100 ms 读取接收统计，共 100 次。测试在静音输出下运行，最后一列依照每个采样窗口的播放器音量系数换算。

| 输入整段 RMS | 接收包数 | 丢包 | 解码电平 P75 | 计入播放音量的估算 P75 |
| ---: | ---: | ---: | ---: | ---: |
| −42 | 514 | 0 | −19.50 | −23.37 |
| −30 | 513 | 0 | −19.10 | −23.07 |
| −18 | 514 | 0 | −18.89 | −23.17 |

三路输入相差 **24 dB**，同一句话经处理后，解码端的 P75 极差为 **0.61 dB**，计入播放器调整后的估算极差为 **0.30 dB**。这次的主要改善来自发送端。早期使用相同音频处理链、mediasoup 3.19.22 的两轮，解码 P75 极差分别为 0.29、0.27 dB，播放估算分别为 0.53、0.39 dB。时间窗口未按音节同步，这些小幅变化不足以比较媒体程序的优劣。

另用两路关闭自动增益、输入为 −34 和 −12 dBFS 的信号验证接收端，安静一路的音量系数保持 1.00，过响一路降至约 0.39。关闭自动均衡后均回到手动设置值。

### 持续信号与短时衰减

旧版按原界面约 100 ms 的更新周期驱动音频处理。两版都使用 440 Hz 正弦波、默认手动增益，为避免降噪器抑制纯音，均关闭 RNNoise。新版 [浏览器音频测试](../tests/audio.browser.mjs)等待增益稳定，再取 15 个窗口的中位数。表中的旧版来自本次基线对照记录。

| 输入 RMS | 基线输出 | 修复后输出 |
| ---: | ---: | ---: |
| −42 | −27.88 | −22.73 |
| −32 | −21.84 | −22.74 |
| −22 | −19.25 | −22.73 |
| −12 | −11.48 | −22.72 |
| **极差** | **16.40 dB** | **0.02 dB** |

- 输入突然变弱 40 dB、维持 650 ms 时，输出也降低约 40 dB，没有出现额外关门。模拟突发大声时观测到的最高样本绝对值约 0.865，手动静音达到测试读数下限 −120 dBFS。
- 模拟无 AudioWorklet，−34 dBFS 输入得到约 −22.69 dBFS 输出。后备模式依赖主线程调度，后台行为仍应真机复核。
- 用同一条语音，分别以 −42、−30、−18 dBFS 进入[本地处理链](../tests/speech.browser.mjs)，每约 40 ms 采样。开启 RNNoise 时 P75 分别为 −25.55、−25.18、−24.75，极差 0.80 dB。关闭时为 −25.48、−25.14、−24.50，极差 0.98 dB。测量位置和时间窗不同，不能与前表的绝对值直接比较。

### 回声消除与网络恢复

在另一路使用 Chrome 的文件模拟麦克风，启用 RNNoise。实际采集轨的 `getSettings().echoCancellation` 依次读到开启、关闭、开启，远端三段收到 511、481、514 个包，丢包计数增量均为 0，解码 P75 为 −18.66、−18.67、−18.94 dBFS。各段有效统计窗口为 100、99、100。切换四个音频功能时，发送轨 ID 保持不变。零丢包只能说明这次回环的传输情况，浏览器仍可能把已被 AEC 压低的语音正常编码、发送。

复测中遇到过浏览器媒体连接中断、Socket.IO 仍在线的情况。对短时断线留出恢复时间，持续异常时优先按 [mediasoup 服务端](https://mediasoup.org/documentation/v3/mediasoup/api/#webRtcTransport-restartIce)和[客户端](https://mediasoup.org/documentation/v3/mediasoup-client/api/#transport-restartIce)流程，仅重协商故障连接的 ICE 参数。超过 8 秒仍未恢复、服务端传输已失效或信令重连时，才走完整语音重建。测试注入浏览器故障事件，校验双方 ICE 参数变化、所有远端收包计数继续增长、原麦克风轨保持不变。实际公网故障的成因与恢复时长不能据此推定。

### 复麦和入会时断线

后续复测发现麦克风状态可能早于服务器实际恢复，且语音预检中断后可能丢失入会请求。[复麦故障定位与多人语音压测](MIC_RECOVERY.md)记录了修复、故障注入和 8 至 16 人多轮实测。

### 8 人持续收包与异常记录

在使用 mediasoup 3.19.22 的一轮 Windows 本机测试里，16 条媒体连接全部使用 TCP。那一轮出现过媒体进程查询耗时 14.0 秒，浏览器报告传输断开，Socket.IO 仍在线。无法仅凭该轮确认是协议、机器调度还是其他因素所致。保留 UDP 优先和 TCP 后备。管理员可在「诊断」中查看 UDP、TCP、待连接数量、数据库连接状态与媒体进程响应时间。媒体进程查询超过 1.5 秒会提示超时，避免把进程仍在运行误判为转发正常。

随后分别限制本机测试只走 UDP 和只走 TCP。每轮 8 个浏览器会话、16 条传输、56 路订阅，在一台监听端连续 45 秒、每约半秒读取 7 路接收包数。

| 媒体程序版本 | 协议 | 最长采样间隔 | 相邻采样间收包计数未增长的次数 |
| --- | --- | ---: | ---: |
| 3.19.22 | UDP | 511 ms | 0 |
| 3.19.22 | TCP | 516 ms | 0 |
| 3.40.0 | UDP | 511 ms | 0 |
| 3.40.0 | TCP | 517 ms | 0 |

这个粒度无法排除更短的停顿，也不能据此断言旧版出现过的长停顿已经根治。测试还覆盖禁麦与手动恢复、ICE 更新、显式离开再入会、断网重连和取消重连。

发言状态由服务端每 200 毫秒按房间合并发送一次，前端一次更新对应的成员。停止刷新的状态会过期。该事件只影响说话指示，不控制播放增益或媒体转发。

### 其余回归

| 项目 | 本机结果 |
| --- | --- |
| `npm test` | 21 项通过。含增益、门限、接收音量、配置边界、管理权限、抢占席位、改名、禁言和数据库写失败 |
| `npm run build` | TypeScript 和 Vite 生产构建通过。另对后端全部 30 个 JS 源文件执行 `node --check` |
| [8 人同时入会](../tests/call.browser.mjs) | 16 条传输、56 路订阅，每人 7 路播放且收到 RTP。主动退出一人后为 14 条传输和 42 路订阅。重连恢复到 56 路。取消重连时保留频道席位并关闭麦克风。全员退出后各类媒体资源计数为零 |
| [窄屏交互](../tests/call.browser.mjs) | 8 人通话中依次切换至 320 × 640、390 × 844，成员音量控件留在卡片内，末排表情不被底部通话栏遮挡，定位按钮后页面未横向偏移 |
| [用户与管理面板](../tests/management.browser.mjs) | 登录断线重试、昵称变更、旧管理员密码清理、设置传播、媒体诊断、密码错误后重试、编辑不清空密码、封禁后原设备重连仍被拒、解封后原页重新登录、退出后换号 |
| [生产预览](../tests/production.browser.mjs) | 本地加载构建产物，双向音频、两个音频工作线程、RNNoise WASM、迟到授权释放、通话中录音预览和变声切换 |
| 依赖检查 | 初次 `npm audit` 在根目录、前端、后端分别报告 1、13、15 项。更新锁文件和依赖后，本次复查三处均为 0 项已知漏洞。该结果只覆盖当时 npm 能识别的公告 |
| 部署配置 | 三个部署脚本均通过 Bash 语法检查，两份 Compose 文件均通过 `config --quiet`。当前机器 Docker Linux 引擎未运行，未验证镜像启动、外部反向代理和公网媒体端口 |

### 干净安装与媒体版本

从 `76224e4` 导出的独立副本使用三份锁文件分别运行 `npm ci`，再运行生产构建和 21 项测试，全部通过。安装脚本下载的 Windows Worker 与工作区程序的 SHA-256 一致。开发数据库复用已下载的 MongoDB 8.2.6 程序，数据目录独立。该副本也完成了双向生产预览测试和 8 人通话测试。模拟单路订阅失败后 56 路都能建立，网络重连后恢复到 56 路，主动取消恢复后没有重新打开麦克风。

独立副本的 `npm run dev` 已实际启动。前端 HTTPS 页面和 Socket.IO 握手均返回 200，后端直连与前端代理的 `/health` 均返回 `ok`。Node 24 启动开发命令时会提示 `DEP0060`，启动工具的间接依赖 `spawn-command` 仍调用 `util._extend`。本次启动及代理正常，生产服务不经过这条开发命令。

最初为消除依赖告警，曾在本地分支临时强制旧媒体库使用 tar 8。已有媒体程序的工作区能正常通话，独立安装时旧解压接口报错。最终取消该覆盖规则，固定使用 [mediasoup 3.40.0](https://github.com/versatica/mediasoup/releases/tag/3.40.0)，由[它声明的依赖范围](https://github.com/versatica/mediasoup/blob/3.40.0/package.json)解析到 tar 8.2.3。传输使用 `listenInfos`、`announcedAddress` 和各协议端口范围。自动测试核对 UDP、TCP 候选地址和端口。

开发环境通过 [mediasoup 官方安装流程](https://mediasoup.org/documentation/v3/mediasoup/installation/)取得本机 Worker。后端镜像配套使用官方 Linux x64 kernel6 压缩包，Dockerfile 会检查版本、架构和 SHA-256。实际运行过的是 Windows x64 程序，核对过 Linux 文件的名称、摘要和压缩包目录。

## 本地复现

已安装依赖的工作区可直接在根目录执行 `npm.cmd run dev`，然后访问 [本地聊天室](https://127.0.0.1:5173) 和 [后端健康检查](http://127.0.0.1:3001/health)。首次使用可能看到本机开发证书提示。未指定 `MONGODB_URI` 的开发数据随服务停止清空。以下命令适合在新的 PowerShell 工作区验证。

```powershell
npm.cmd ci
npm.cmd --prefix backend ci
npm.cmd --prefix frontend ci
npm.cmd test
npm.cmd run build
$env:CALL_PARTICIPANTS = '8'
npm.cmd run test:browser
Remove-Item Env:CALL_PARTICIPANTS
npm.cmd run test:production
```

推荐 Node.js 24，最低 22.18。首次安装需要获取平台对应的 Worker 和开发数据库程序。npm 12 的安装脚本许可限定到锁定版本，升级这几个包时请一起审核 [npm 安装脚本配置](https://docs.npmjs.com/cli/v12/commands/npm-install-scripts/)。浏览器脚本自动查找本机 Chrome、Edge 或 Chromium，也可设置 `CHROME_PATH`。网页使用模拟设备，脚本不会打开真实麦克风。测试中故意制造的订阅失败、错误请求、权限拒绝和写库错误会有对应日志。

**复现持续收包测试**时可按需设置以下变量。这里的协议限制只用于本机回归脚本。默认测试不限制传输协议。

```powershell
$env:CALL_PARTICIPANTS = '8'
$env:CALL_HOLD_MS = '45000'
$env:CALL_TRACE = '1'
try {
  foreach ($protocol in 'udp', 'tcp') {
    $env:CALL_PROTOCOL = $protocol
    node tests/call.browser.mjs
    if ($LASTEXITCODE -ne 0) { throw "通话测试失败 $protocol" }
  }
} finally {
  Remove-Item Env:CALL_PARTICIPANTS, Env:CALL_HOLD_MS, Env:CALL_TRACE, Env:CALL_PROTOCOL
}
```

**复现语音实验**可使用本地的一段约 10 秒、单声道、非静音 PCM WAV。Windows PowerShell 也可以按下面的步骤用系统语音生成样本。音色、浏览器调度和丢包会影响读数。

```powershell
Add-Type -AssemblyName System.Speech
$cache = New-Item -ItemType Directory -Force -Path 'node_modules/.cache/voice-qa'
$wav = Join-Path $cache.FullName 'synthetic-speech.wav'
$voice = New-Object System.Speech.Synthesis.SpeechSynthesizer
try {
  $voice.SetOutputToWaveFile($wav)
  $voice.Speak("Before the next meeting, could you move your microphone a little closer? I can hear you clearly now. Let's try talking at the same time.")
} finally {
  $voice.Dispose()
}
node tests/speech.browser.mjs $wav
$env:CALL_SPEECH_WAV = $wav
$env:CALL_PARTICIPANTS = '6'
try {
  node tests/call.browser.mjs
} finally {
  Remove-Item Env:CALL_PARTICIPANTS
  Remove-Item Env:CALL_SPEECH_WAV
}
```

## 上线前验收与回退

1. **先做真机盲听**。至少一台电脑外放、一台手机外放和一副耳机，分别使用 Chrome、Safari 或实际反馈问题的浏览器。让近讲和远讲者轮流读同一句话，再同时说话，记录开头、轻声、句尾、回声和底噪。保持音量不变，每轮只切换一个选项。优先比较默认设置和仅关闭 RNNoise，其次比较接收均衡开关。
2. **检查移动端和网络切换**。测试蓝牙耳机接入和断开、网页切后台再返回、Wi-Fi 切换移动网络、断网后主动取消恢复。验证成员数、持续收包、能否听见，以及取消后系统麦克风指示灯关闭。桌面浏览器模拟的小屏幕只覆盖窄屏交互。
3. **按真实规模评估容量**。当前为单 Worker，每路音频转发给所有其他成员，未配置 TURN 中继。建议在预发布环境按预期房间大小记录 Worker CPU、上行带宽、丢包、抖动、往返时延和连续通话结果。8 人本机测试不代表 50 人公网容量。外网受限环境另验 UDP 和 TCP 候选地址及防火墙。
4. **复核配置与权限**。此次使用 [Vite 7](https://v7.vite.dev/guide/migration.html) 和 [Mongoose 9](https://mongoosejs.com/docs/migrating_to_9.html)。生产需使用受信 HTTPS 证书、强管理密码、明确的 `CORS_ORIGIN`、持久化 MongoDB 与可达的 `MEDIASOUP_ANNOUNCED_IP`。不要复用开发证书、默认管理密码或通配来源。当前部署脚本保留原有防火墙配置，请结合实际代理拓扑限制后端端口访问。设备 ID 由客户端提供，基于它的封禁和配额只能作为免注册场景下的管理措施。
5. **备份并成对发布**。先备份数据库并验证可恢复性。手动构建前端默认走同源代理，分离部署需设置 `VITE_SOCKET_URL`。部署脚本会根据 `deploy.conf` 生成配置。先更新后端再更新前端，提示用户刷新旧标签页。核对 [部署指南](../DEPLOY.md)、代理的 WebSocket 转发、`/health`、两端通话、禁麦及频道密码。
6. **回退时保护数据**。仅听感问题可先在界面单独关闭自动均衡或自动增益作比较。完整回滚需同时切换前后端。旧后端无法校验新版 scrypt 密码记录，回滚前应核对新增和修改的频道，提前准备兼容方案，避免用旧备份直接覆盖新的业务数据。
