const { check } = require('../rules');

// Only physical gestures cross the table. Never forward a client's text,
// the contents of a clue, a role's ability, a dial value or a solution.
const props = {
  lodge:['拨亮灯芯','闻了闻酒香','试了试印台'],
  yard:['查看檐灯','循声望向屋瓦'],
  west:['查看窗棂','轻触妆台'],
  east:['凑近灯火','听窗外的雨'],
  foyer:['拨动台灯','望向街口'],
  hall:['看向空座','听放映机的声音'],
};
const gestures = {
  lens:'举起放大镜查看细节', stow:'收起放大镜', tool:'取出随身工具，对准画中物件',
  putAway:'收回随身工具', reread:'回头复查刚才查看的位置', dial:'逐位拨动机关转轮',
  book:'打开背包，比对随身记录', adjust:'凑近物件，调整观察角度', tryLock:'低头检查锁扣',
};
// Visible movements only. Task descriptions and rewards stay private.
const special = {
  scroll:'将旧军函翻到背面细读', blade:'把刀刃斜对着烛火察看', medicine:'逐格清点药屉',
  books:'拨动算盘，逐行核账', cage:'托起鸽笼查看笼底', map:'展开舆图，沿驿路逐段比对',
  rail:'俯身听雨廊下的回声', pillow:'掀起锦枕查看背面', privy:'沿门槛比对两侧的痕迹',
  screen:'靠近银幕检查接缝', tray:'低头翻看盆旁的即时照片', ticket:'逐张翻检售票窗的存根',
  locker:'俯身查看柜子深处', clock:'走近挂钟，查看钟壳的背面', projector:'调整放映机，侧耳听声',
  stairs:'翻看楼梯口的登记册',
};
// These are visible parts of the set. Avoid indicating what is hidden inside.
const focus = {
  shrine:'供桌上的香炉', gong:'铜锣和悬着的木签', books:'摊开的蓝皮账簿', seal:'门缝上的封条',
  wine:'酒壶和杯沿', loom:'衣架上的锦缎', map:'桌面的驿路图', palm:'竹筹和漆匣',
  privy:'门槛两侧的碎瓷', pit:'排水口铁格栅', rail:'雨廊的木板', tree:'滴水的枫树枝',
  stele:'石碑表面的划痕', well:'井栏旁的绳结', mud:'石灰道上的脚印', shed:'檐下的柴堆',
  bed:'床幔下的床沿', blade:'刀盒正面的搭扣', scroll:'旧军函的系带', medicine:'药箱里的小屉',
  lamp:'回廊的三盏灯', wardrobe:'衣橱的柜门', pillow:'榻上的锦枕', ink:'妆台的菱花镜',
  altar:'香案上的供器', apron:'衣架上的围裙', cabinet:'柜门和柜内衣物', sabre:'刀架上的刀鞘',
  kitchen:'灶膛下的暗处', drawer:'蓝漆抽屉', cage:'信鸽笼的底板', laundry:'盆中浸湿的衣物',
  projector:'放映机的片盘', screen:'银幕和幕前的桌面', stairs:'楼梯口的打卡机', tray:'显影盆和盆旁的避光袋',
  locker:'寄物柜里的帆布包', desk:'设备台上的电话和簿册', ticket:'售票窗和票卷', clock:'墙上的挂钟',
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
    check((typeof code === 'string' && Object.hasOwn(gestures,code)) ||
      (Number.isInteger(code) && props[g.data.positions[s.no].map]?.[code]));
    check(!s.detail.gestureAt || s.detail.gestureAt <= now, '请稍后再试');
    s.detail.gestureAt = now + 350;
  }
}
function record(g,s,site,cmd,now) {
  const detail = s.detail;
  const verbs = {
    inspect:'俯身察看' + (focus[site.id] || site.name),
    uncover:'翻开外层，检查内部', take:'仔细查验物件',
    solve:s.challenge ? '试转锁扣，机关仍未打开' : '转动锁扣，打开了机关',
    personal:special[site.id] || '俯身检查物件背面', power:special[site.id] || '仔细比对细微痕迹',
    arrange:cmd.leaveOpen ? '留下了翻动的痕迹' : '将现场恢复原状',
  };
  const text = cmd.action === 'gesture'
    ? typeof cmd.gesture === 'number' ? props[g.data.positions[s.no].map][cmd.gesture] : gestures[cmd.gesture]
    : verbs[cmd.action];
  detail.until = now + duration;
  // The client resolves public hit-area labels from the same artwork metadata
  // used by the active player. Do not echo any supplied text or puzzle input.
  const spot = cmd.action === 'uncover' ? 'start' : cmd.action === 'take' ? 'end' : undefined;
  const note = { text, when:now, spot };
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
