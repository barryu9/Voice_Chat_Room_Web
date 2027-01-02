const { check } = require('../rules');

// Only physical gestures cross the table. Never forward a client's text,
// the contents of a clue, a role's ability, a dial value or a solution.
const gestures = {
  lens:'举起放大镜查看细节', stow:'收起放大镜', tool:'取出随身工具，对准画中物件',
  putAway:'收回随身工具', reread:'回头复查刚才查看的位置', dial:'逐位拨动机关转轮',
  book:'打开背包，比对随身记录', adjust:'凑近物件，调整观察角度', tryLock:'低头检查锁扣',
};
// Visible movements only. Task descriptions and rewards stay private.
const special = {
  scroll:'将旧军函翻到背面细读', blade:'把刀刃斜对着烛火察看', medicine:'逐格清点药屉',
  books:'拨动算盘，逐行核账', cage:'凑近鸽笼查看笼底', map:'掀起舆图一角，查看纸背',
  mengBody:'隔着门槛举灯查看掌柜的衣物', songBody:'俯身打着手电查看宋延身边的痕迹',
  rail:'俯身听雨廊下的回声', pillow:'沿着锦枕检查缝边', privy:'沿门槛比对两侧的痕迹',
  screen:'翻看银幕前的场记板', tray:'低头翻看盆旁的即时照片', ticket:'逐张翻检售票窗的存根',
  locker:'俯身查看柜子深处', clock:'在钟下打开信封，翻看里面的单据', projector:'调整放映机，侧耳听声',
  stairs:'拂去楼梯口铁盒上的灰，俯身瞧了瞧封口',
  seal:'查看门闩旁的签绳',
};
const powerMovements = {
  clock:'核对前厅挂钟和校时条', stairs:'沿楼梯查看门框和闭门器', screen:'靠近银幕，留意声光的变化',
  projector:'俯身查看压片轮两侧', desk:'检查值班机的线路', tray:'把盆边的废片对着光看',
};
// Only visible gestures. The public label never mentions the result.
const roleMovements = {
  "liChuan:cpStand": "弯腰整理乐谱架下的散落纸页",
  "liChuan:cpBoard": "凑近布告栏右下角仔细辨认旧纸背",
  "liChuan:cpTurn": "蹲在楼梯拐角比划刚才站立的位置",
  "liChuan:cpWindow": "凑近窗台低头打量台面角落",
  "wangMian:cpSink": "伸手在生物室水槽旁的柜缝里摸索",
  "wangMian:cpDrawer": "蹲下身翻看实验台最底层的旧抽屉",
  "wangMian:cpDesk": "凑近实验台台面查看瓶罐标签",
  "wangMian:cpStairs": "停在四楼楼梯口低头核对手机屏幕",
  "zhaoYue:cpGuard": "贴近门卫室窗台下沿抹了抹木框",
  "zhaoYue:cpBust": "蹲在校长雕像长椅下翻找掉落物件",
  "zhaoYue:cpWell": "蹲在井沿比对地面拖痕与石块重量",
  "zhaoYue:cpBoard": "凑近校园地图用手指比划各处路线距离",
  "linXia:cpLocker": "弯腰在门厅储物柜下层翻找杂物",
  "linXia:cpBust": "坐在校长雕像旁长椅边低头整理包带",
  "linXia:cpStall": "在二楼厕所外沿借着月光整理妆容",
  "linXia:cpGrass": "站在枯井边抬手感受夜风方向",
  "haoNing:cpPit": "蹲在小树林灌木边拨弄枯枝与草皮",
  "haoNing:cpTree": "伸手探进老槐树干的树洞里摸索",
  "haoNing:cpPath": "弯腰沿着林边泥土仔细辨认地面痕迹",
  "haoNing:cpGrass": "蹲在枯井石阶旁凑近细看地面浅印",
  'tickets:ticket':'把票窗下的单据挨张铺开', 'keeper:ticket':'俯身查看传单小窗边的签章',
  'singer:ticket':'翻看票窗边的票联', 'press:locker':'查看寄物格旁的存根',
  'tickets:locker':'侧过身看寄物格旁的夹板', 'keeper:locker':'把手搭在寄物格的小锁上轻轻试转',
  'repair:locker':'摆弄寄物格里帆布包的侧扣', 'press:stairs':'沿着楼梯扶手看倒影',
  'repair:stairs':'查看闭门器里的弹簧', 'press:screen':'把手电光投在银幕旁的白墙上',
  'singer:screen':'侧耳听着扬声器的尾音', 'porter:well':'轻晃井绳，听铜箍的声音',
  'fighter:privy':'沿着门框上的刻痕比划', 'singer:desk':'俯身贴近线路，侧耳细听',
};
// These are visible parts of the set. Avoid indicating what is hidden inside.
const focus = {
  "cpStall": "二楼东厕 · 隔间门",
  "cpTurn": "三楼西楼梯转角",
  "cpLocker": "门厅储物柜",
  "cpStairs": "四楼西楼梯",
  "cpBoard": "门厅布告栏",
  "cpTank": "二楼东厕 · 水箱",
  "cpSink": "四楼水槽",
  "cpDesk": "实验台 · 档案柜",
  "cpBeethoven": "五楼石膏像",
  "cpWindow": "音乐室窗台",
  "cpStand": "乐谱架",
  "cpDrawer": "实验台 · 下层抽屉",
  "cpBin": "实验台 · 纸篓",
  "cpKit": "实验台 · 玻璃柜",
  "cpBust": "校长像与长椅",
  "cpPit": "小树林深处",
  "cpPath": "林边小径",
  "cpWell": "枯井井沿",
  "cpGrass": "井边石阶",
  "cpGuard": "门卫室窗口",
  "cpBody": "临时担架",
  "cpTree": "老槐树洞",
  "cpRecord": "老陈的现场记录",
  shrine:'灯下的供桌', gong:'铜锣和悬着的木签', books:'桌上的蓝皮账簿', seal:'门缝上的封条',
  wine:'酒壶和杯沿', loom:'衣架上的锦缎', map:'桌面的驿路图', palm:'竹筹和漆匣',
  mengBody:'孟三春身上的痕迹', songBody:'宋延身上的痕迹',
  privy:'门槛两侧的碎瓷', pit:'排水口铁格栅', rail:'雨廊的木板', tree:'滴水的枫树枝',
  stele:'石碑表面的划痕', well:'井栏旁的绳结', mud:'石灰道上的脚印', shed:'檐下的柴堆',
  bed:'床幔下的床沿', blade:'盒子里的长刀', scroll:'旧军函的系带', medicine:'药箱里的小屉',
  lamp:'廊灯下的红穗', wardrobe:'衣橱的柜门', pillow:'榻上的锦枕', ink:'妆台的菱花镜',
  altar:'香案上的供器', apron:'衣架上的围裙', cabinet:'柜门和柜内衣物', sabre:'刀架上的刀鞘',
  kitchen:'灶膛下的暗处', drawer:'垫蓝布的小屉', cage:'信鸽笼的底板', laundry:'盆里和盆旁的衣物',
  projector:'放映机的片盘', screen:'银幕和幕前的桌面', stairs:'楼梯口的打卡机', tray:'显影盆和盆旁的避光袋',
  locker:'寄物格与登记夹板', desk:'设备台上的电话和簿册', ticket:'售票窗和票卷', clock:'墙上的挂钟',
  safelight:'楼梯边的暗房灯座',
};
const duration = 75000;

function checkAccess(g,s,site,cmd,now) {
  const other = g.seats.find(p => p !== s && p.detail?.at === site.id && p.detail.until > now);
  if (other) check(false,other.no + ' 号 · ' + other.role.name + ' 正在调查' + site.name + '，请稍等');
  if (cmd.action !== 'inspect') {
    check(s.detail?.at === cmd.at && cmd.at === site.id && s.detail.until > now && s.detail.step === cmd.step,
      '现场已释放，请重新查看');
  }
  if (cmd.action === 'gesture') {
    const code = cmd.gesture;
    check(typeof code === 'string' && Object.hasOwn(gestures,code));
    check(!s.detail.gestureAt || s.detail.gestureAt <= now, '请稍后再试');
    s.detail.gestureAt = now + 350;
  }
}
function record(g,s,site,cmd,now,{ direct = false, personalOnly = false } = {}) {
  const detail = s.detail;
  const visible = roleMovements[s.role.skill+':'+site.id];
  const verbs = {
    inspect:'俯身察看' + (focus[site.id] || site.name),
    uncover:personalOnly ? '凑近查看' + (focus[site.id] || site.name) + '的细节' : '翻开外层，检查内部', take:direct ? '俯下身，仔细读着已经露出的痕迹' : '仔细查验物件',
    confirmSite:'俯身核对这里留下的痕迹',
    solve:s.challenge ? '试转锁扣，机关仍未打开' : '转动锁扣，打开了机关',
    personal:visible || special[site.id] || '俯身检查物件背面', power:visible || powerMovements[site.id] || special[site.id] || '仔细比对细微痕迹',
    arrange:cmd.leaveOpen ? '收回手，向后退了半步' : '临走前又俯下身，仔细抹了抹方才碰过的地方',
  };
  const text = cmd.action === 'gesture' ? gestures[cmd.gesture] : verbs[cmd.action];
  detail.until = now + duration;
  // The client resolves public hit-area labels from the same artwork metadata
  // used by the active player. Do not echo any supplied text or puzzle input.
  const spot = cmd.action === 'uncover' && !personalOnly ? 'start' : cmd.action === 'take' && !direct ? 'end' : undefined;
  const note = { text, when:now, spot, ...(cmd.action === 'arrange' && !cmd.leaveOpen && { emphasis:true }) };
  detail.history = [note,...(detail.history || []).filter(n => now-n.when < 6500)].slice(0,4);
}
function activities(g,viewer) {
  if (viewer.ghost || g.phase !== 'explore') return [];
  const map = g.data.positions[viewer.no].map;
  return g.seats.filter(s => s !== viewer && s.detail && g.data.positions[s.no].map === map)
    .flatMap(s => s.detail.history.map((note,index) =>
      ({ no:s.no, at:s.detail.at, current:index===0, ...note }))).sort((a,b) => b.when - a.when);
}
function clear(s) {
  if (!s) return;
  delete s.detail;
  delete s.challenge;
}
function nextWake(g) { return Math.min(Infinity,...g.seats.map(s => s.detail?.until ?? Infinity)); }
function expire(g,now) {
  for (const s of g.seats) if (s.detail?.until <= now) clear(s);
}
module.exports = { checkAccess, record, activities, clear, nextWake, expire };
