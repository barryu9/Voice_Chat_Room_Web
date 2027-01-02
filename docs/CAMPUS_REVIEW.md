# 《校园七大不可思议》改编与验收记录 · campus-1

> 含真凶、私人信息和机关答案，供制作与审稿使用。给初次试玩的玩家只发[空白试玩单](../tools/mystery-audit/playtest.md)。

本案由《校园七大不可思议》可制作改编稿 v1.1 改编。房间编号为 `campus`。固定五人，默认不作幕间投票。练习席可以补人。前后端继续走原有的免注册房间、语音、选角、讨论、投票和复盘流程。首局建议预留一小时。

## 第三方 v4 问题复核

本次检查的是本地分支 `feat/tabletop-rooms` 上的五人版本。下列编号对应第三方报告。剧透内容只交制作人和审稿人。

| 编号 | 处理和验证 |
| --- | --- |
| CP-T01、T03、T06、T07 | 删去打给门卫室的电话。李川回答老陈后发现少了张耀，靠近枯井才拨号。林夏在 23:36 把空药盒收回包里。白布盖住腰腿，调查用近照，老陈说明钱包和样本的来历。 |
| CP-T02、T04、T08 至 T11 | 缺条件时只说要去哪里再看看。专长不预判死因，鞋印无法区分两人。老陈先提应急物资，王勉再解释比对。档案沿用学校分类。没拿到备忘录的人只能看到空袋。 |
| CP-T05、T12 至 T14 | 对齐一号柜画具袋、四号柜头像、手电电池盖和王勉离楼时间。统一敏感措辞，校对错字、图标标点和尾声。 |
| CP-M01 至 M04 | 调整布告栏两名角色和主调查、林边小径、档案柜等位置。比对首次点击、取证和补查。厕所、窗、纸篓、井口分别有图块，总览路线按门格折到实际入口，施工围挡向北延伸。 |
| CP-A01 至 A10 | 重画遗体、井边、门卫、坑底、布告栏、锁柜及相关图标。重排郝宁走路四向三帧，浏览器检查每帧左右空隙。在分步近景查过停表、纸片、小号鞋印、日记时间和比对卡。 |
| 其他视觉问题 | 更换演出、立绘、各场景原图与图集。时间和货号画进材质。保留王勉单独的手机图标。检查第一幕的井口、坑底、石膏像、隔间和楼内光源。带编号的表和纸片只给调查人临时显示。原件取走后，空位可供其他人核验。 |
| 合成复查中追加 | 一次修图后，单开玻璃门仍会把分类卡标题切掉一半。将铁柜、斜放的显色卡和玻璃门分开裁切。新增[浏览器图层回归](../tests/campus-art.mjs)，比对分开打开、一起打开、撤去一层、交换顺序时的局部和整图。 |

## 对齐人物与现场

| 玩家可能问什么 | 可以拿什么核实 | 改编时的处理 |
| --- | --- | --- |
| 能翻进来，为什么翻不出去？隔这么远怎么听见手机？ | 开场、门卫对白、手册 | 后门外有土坡，里面没有垫脚处。老陈拦住五人后一起沿后墙找人，走到东北角附近才听到铃声。 |
| 赵越早一分钟看到的光是哪来的？ | 两人时间线、王勉在楼梯的「核时」 | 王勉 23:24 打开手机手电，23:42 才关。手机只证明开灯时间，所在位置还得请赵越作证。 |
| 23:34 是停表还是案发？表被藏起来怎么办？ | 井外运动表、口鼻观察、隔间封盖、说明书、各人目击 | 表停在 23:34。没见到表的人只知道 23:22 前后隔间有人，以及虚构药物的起效时段。伸手和服药有时间差。先问谁和谁当时在一起，再核对谁能从隔间赶到井边。仅靠伸手的时间推不出遇害的准确分钟。 |
| 为何有力气搬石头的人还有可能无辜？ | 郝宁的目击、布告栏路线、赵越的「辨路」、遗体背部 | 23:30 二人仍在西南角，赵越 23:31 动身，有表时能排除他在 23:34 之前赶到。没有表时，单靠绕行时间无法排除他。他 23:40 到井边，之后才移动遗体。 |
| 两个女生如何相互抗辩？ | 隔间门框、手指衣线、五人的去向、两段遇见的时间 | 衣色和妆粉有两个来源。先问谁可能在隔间，再把树林、枯井、记录和各自的时间对上。唯一交易单只写货号，动机物件也不能单独锁凶。 |

## 机关、物件与防卡关

- 第二幕 4 号柜要先看布告栏传单和五楼石膏像便签。按有房门的地点从低层到高层排列，二楼厕所、四楼生物室、五楼音乐室的传说编号依次为 4、2、3。漏看传单可以在第二幕补查。
- 第三幕档案柜要核对口鼻记录、隔间封盖和水箱纸角。粉态为 2，有配套解药为 1，提前十分钟为 10，合起来是 2110。漏查第一幕遗体可到校长像旁看现场记录，漏查隔间或纸角可回原处补查。旧记录按原幕入包。
- 试剂盒由王勉使用。别人先拿到要主动递交，由他接收。在场者也能分别从门卫室领备用包。同一人只领一次。拿走唯一物件、隐瞒原件、拒绝递交、王勉出局，都不会让所有人失去比对路线。
- 任务全为选做。凶手逃脱时，两项任务是否都做完会改变尾声。做满任务后被投出仍然落败。对照[案件原文](../backend/src/games/mystery/campusCase.json)和[引擎测试](../tests/mystery.test.mjs)查看具体条件。

## 操作与画面复查

| 检查范围 | 做过的检查与修正 |
| --- | --- |
| 三幕 × 门厅、高区、校园 | 查看审计画册按调查顺序合成的现场，检查近景、全景、取空和相邻物件。高区和校园保留 3∶2 画幅，门厅和担架用宽幅。人物、演出和背包另看切出的成品。[制作记录](CAMPUS_ART.md)保留原图和生成说明。 |
| 地图与近景 | 23 个位置分开处理柜门、纸篓、抽屉、玻璃柜、隔间和水箱等目标。第三幕水箱的标签曾盖住隔间，已调整间距和标签点击行为。浏览器回归检查多个地图状态下各标记中心是否被挡。 |
| 私人调查与工具 | 王勉「核时」从秒表改成独立手机图标。检查同一位置的主调查与个人区域，156 个导出点击区均保留至少 3% 边缘余量，6 个局部椭圆、16 个直边裁切和 1 个多边形均未越界。 |
| 五客户端联机 | [本地浏览器脚本](../tests/campus.browser.mjs)通过真实房间入座，一端模拟 390 × 844 竖屏触控。检查阅读、查看全图、点击取证和个人背包，桌面端走过三张图，两道机关和终投。使用模拟音源并加快阶段计时。 |

## 逐幕记录

2027-01-02，五个独立 Chromium 会话，桌面主控李川，第二个会话模拟 390 × 844 竖握触控。以下另存自[本次导出的空白检查表](../mystery-audit/scene-review.md)。本地重新导出可打开图册链接。表格里的桌面和触控只覆盖记录栏中的实际操作。所有幕末图均按游戏实际图层先看整图，再放大看细节。

## 校园七大不可思议 · campus-1

| 幕次 | 全景回放 | 本幕末图 | 主调查与背包对照 | 整图和相邻物件 | 桌面 | 模拟触控 | 真机 | 记录 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| [第 1 幕](../mystery-audit/campus.md#campus-act-1) | [旧楼门厅与楼梯](../mystery-audit/art.html#campus-scene-campusEntry) | [看整图](../mystery-audit/art/campus/views/campusEntry-1-1.jpg) | [校园耗时图与七大传说传单](../mystery-audit/art.html#campus-clue-campusMap) | 通过 | 通过 | 通过 | 未测 | 五人同图，李川首次点击布告栏，手机端另行确认。地图有隔间和水箱，初始画面关门。 |
| [第 1 幕](../mystery-audit/campus.md#campus-act-1) | [高区 · 生物室与音乐室](../mystery-audit/art.html#campus-scene-campusUpper) | [看整图](../mystery-audit/art/campus/views/campusUpper-1-6.jpg) | [滤网里的假血碎袋与摔松手电](../mystery-audit/art.html#campus-clue-sinkBlood) | 通过 | 未测 | 未测 | 未测 | 水槽手电和碎片独立出现，石膏像没有便签，柜旁分类卡完整。桌面端看过地图，未实点水槽。 |
| [第 1 幕](../mystery-audit/campus.md#campus-act-1) | [夜间校园](../mystery-audit/art.html#campus-scene-campusGround) | [看整图](../mystery-audit/art/campus/views/campusGround-1-8.jpg) | [僵硬的怪笑与白粉](../mystery-audit/art.html#campus-clue-bodySmile)　[停在 23:34 的运动表](../mystery-audit/art.html#campus-clue-campusWatch)　[门卫巡逻本与窗台青苔泥](../mystery-audit/art.html#campus-clue-guardLog)　[四十多斤大石与井沿拖痕](../mystery-audit/art.html#campus-clue-wellStone) | 通过 | 通过 | 未测 | 未测 | 李川检查照片、手表、井沿。另看表取走前后和巡逻本独开，坑口由枯叶覆盖。 |
| [第 2 幕](../mystery-audit/campus.md#campus-act-2) | [旧楼门厅与楼梯](../mystery-audit/art.html#campus-scene-campusEntry) | [看整图](../mystery-audit/art/campus/views/campusEntry-2-19.jpg) | [铝箔解药封盖与门框细闪妆痕](../mystery-audit/art.html#campus-clue-toiletLid)　[水箱缝里的撕角说明书](../mystery-audit/art.html#campus-clue-noteTorn)　[黑市暗线取货总单](../mystery-audit/art.html#campus-clue-lockerList) | 通过 | 通过 | 未测 | 未测 | 桌面端按传单和便签交答案，四号柜打开。一号柜没变。隔间与水箱另看回放及逆序。 |
| [第 2 幕](../mystery-audit/campus.md#campus-act-2) | [高区 · 生物室与音乐室](../mystery-audit/art.html#campus-scene-campusUpper) | [看整图](../mystery-audit/art/campus/views/campusUpper-2-15.jpg) | [贝多芬像底座的社团便签](../mystery-audit/art.html#campus-clue-beethovenNote)　[音乐室窗台的空瘪怪水瓶](../mystery-audit/art.html#campus-clue-waterBottle) | 通过 | 通过 | 未测 | 未测 | 桌面端取便签。另看水瓶翻面，谱架没露出滴管。 |
| [第 2 幕](../mystery-audit/campus.md#campus-act-2) | [夜间校园](../mystery-audit/art.html#campus-scene-campusGround) | [看整图](../mystery-audit/art/campus/views/campusGround-2-14.jpg) | [发白的擦伤和衣领上的干苔](../mystery-audit/art.html#campus-clue-bodyBack)　[深坑里的白衣假人与麻绳](../mystery-audit/art.html#campus-clue-pitDummy)　[直指东北枯井的逃跑鞋印](../mystery-audit/art.html#campus-clue-forestTrack) | 通过 | 未测 | 未测 | 未测 | 回放对照长假发、白裙、绳子和两串脚印。桌面端这幕未走进树林。 |
| [第 3 幕](../mystery-audit/campus.md#campus-act-3) | [旧楼门厅与楼梯](../mystery-audit/art.html#campus-scene-campusEntry) | [看整图](../mystery-audit/art/campus/views/campusEntry-3-32.jpg) | [联姻备忘录复印件与退婚撕页](../mystery-audit/art.html#campus-clue-marriageContract) | 通过 | 通过 | 未测 | 未测 | 补查地砖和水箱，查看一号柜的纸张从出现到取走，四号柜维持空位。 |
| [第 3 幕](../mystery-audit/campus.md#campus-act-3) | [高区 · 生物室与音乐室](../mystery-audit/art.html#campus-scene-campusUpper) | [看整图](../mystery-audit/art/campus/views/campusUpper-3-29.jpg) | [刺鼻的昏迷手帕与 C-0725 残角](../mystery-audit/art.html#campus-clue-chloroformCloth)　[塑料滴管与 B-0412 残角](../mystery-audit/art.html#campus-clue-hallucinogenDrop)　[生物室生物碱检测试剂盒](../mystery-audit/art.html#campus-clue-testKit)　[毒理档案与试纸比对单](../mystery-audit/art.html#campus-clue-powderMatch) | 通过 | 通过 | 未测 | 未测 | 依次检查玻璃柜、取空、分类卡与显色卡。再用浏览器先开铁柜，复查纸篓和玻璃门。 |
| [第 3 幕](../mystery-audit/campus.md#campus-act-3) | [夜间校园](../mystery-audit/art.html#campus-scene-campusGround) | [看整图](../mystery-audit/art/campus/views/campusGround-3-28.jpg) | [外衣口袋、指缝里的细闪和衣线](../mystery-audit/art.html#campus-clue-bodyPocket)　[枯井毒粉样本与 A-09.. 撕角纸片](../mystery-audit/art.html#campus-clue-wellPowder)　[备用试纸与棉签包](../mystery-audit/art.html#campus-clue-cottonSwab) | 通过 | 通过 | 未测 | 未测 | 桌面端检查纸片和急救箱。另看手指近照及先开急救箱、后翻巡逻本的画面。 |

| 角色 | 个人任务与专长画面 | 缺条件提示与私人奖励 | 旁人视角 | 记录 |
| --- | --- | --- | --- | --- |
| [李川](../mystery-audit/art.html#campus-role-liChuan) | [收回音乐室的买药便条](../mystery-audit/art.html#campus-action-liChuan-cover)　[翻看表哥的旧伤退名单](../mystery-audit/art.html#campus-action-liChuan-task)　[认人](../mystery-audit/art.html#campus-action-liChuan-power)　[识水](../mystery-audit/art.html#campus-action-liChuan-insight) | 自动回放 | 未测 | 查过立绘、四向图和四枚个人图标。未逐个角色做另一客户端旁观实点。 |
| [王勉](../mystery-audit/art.html#campus-role-wangMian) | [藏好生物室的假血包装角](../mystery-audit/art.html#campus-action-wangMian-cover)　[收起藏在生物室的旧病历夹](../mystery-audit/art.html#campus-action-wangMian-task)　[验剂](../mystery-audit/art.html#campus-action-wangMian-power)　[核时](../mystery-audit/art.html#campus-action-wangMian-insight) | 自动回放 | 未测 | 查过立绘、四向图和四枚个人图标。未逐个角色做另一客户端旁观实点。 |
| [赵越](../mystery-audit/art.html#campus-role-zhaoYue) | [抹掉门卫室窗台的卫衣线头](../mystery-audit/art.html#campus-action-zhaoYue-cover)　[拾回雕像旁滑落的旧合影](../mystery-audit/art.html#campus-action-zhaoYue-task)　[估重](../mystery-audit/art.html#campus-action-zhaoYue-power)　[辨路](../mystery-audit/art.html#campus-action-zhaoYue-insight) | 自动回放 | 未测 | 查过立绘、四向图和四枚个人图标。未逐个角色做另一客户端旁观实点。 |
| [林夏](../mystery-audit/art.html#campus-role-linXia) | [毁掉储物柜角落的私密联系条](../mystery-audit/art.html#campus-action-linXia-cover)　[拿回被退回的折角情书](../mystery-audit/art.html#campus-action-linXia-task)　[辨妆](../mystery-audit/art.html#campus-action-linXia-power)　[听风](../mystery-audit/art.html#campus-action-linXia-insight) | 自动回放 | 未测 | 查过立绘、四向图和四枚个人图标。未逐个角色做另一客户端旁观实点。 |
| [郝宁](../mystery-audit/art.html#campus-role-haoNing) | [扯掉林子边草皮里的快递单残角](../mystery-audit/art.html#campus-action-haoNing-cover)　[取出老槐树洞里的表姐旧日记](../mystery-audit/art.html#campus-action-haoNing-task)　[查痕](../mystery-audit/art.html#campus-action-haoNing-power)　[察细](../mystery-audit/art.html#campus-action-haoNing-insight) | 自动回放 | 未测 | 查过立绘、四向图和四枚个人图标。未逐个角色做另一客户端旁观实点。 |

## 可重复的验证和未测项

在项目根目录运行 `npm test`、`npm --prefix frontend run build`、`npm run test:campus` 和 `npm run export:mystery`。本轮 153 项测试、前端类型检查与生产构建、五人浏览器终投通过。三部剧本合计 36 局回放，审计包解压后核对了 475 个文件。校园本有八条引擎回放，分别在打开和关闭幕间投票后走投出真凶、零调查、全任务、藏证复查四条路线。另测连续误投两名平民、工具转交后旧答题失效、逐项补查、错题提示、还原再解和旁观权限。

对照 32 张合成画面、42 枚背包图标、25 张演出图和五位角色的头像及行走帧。相邻顺序测试覆盖玻璃柜与档案柜、纸篓与档案柜、一号与四号储物柜、地砖与水箱、巡逻本与急救箱。正反顺序的整图应完全相同，局部比较容许每个颜色通道 3 级的渲染舍入差。未穷举所有组合。

真人盲测、真机微信、实际移动网络语音、断线重连以及逐个角色用手机重做全部专属操作仍需独立验证。自动输入机关答案只能验证交互和判定。首桌应记录玩家自行得到的解题步骤、第一次判断凶手的根据、谁有机会反驳、花掉的时间和要靠提示才能继续的位置。暂无真人胜率或实测时长。
