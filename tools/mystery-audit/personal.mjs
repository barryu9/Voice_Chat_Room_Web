// Describe each reuse of an inventory glyph. Similar symbols are not proof
// that the underlying private notes are the same physical item.
const ink='砚台旁斜放一支蘸了墨的毛笔';
const tiles='两片青瓦错开，能辨出弯曲的瓦槽';
const papers='浅色纸条叠成一束，用蓝带扎紧';
const photo='小相机旁压着一张白边相片';
const tickets='几张红色纸票用回形针夹住';
const key='带齿的长柄铁钥匙';
const tape='耳机和一卷用于回听的磁带';
const projector='放映机上方两只片盘，机头朝向画外';
export const personalIcons = {
  'brother-cover':'三只青花酒盅，空盅下面压着纸签', 'brother-task':'带着朱印的旧纸，纸边有撕口',
  'brother-power':'圆形放大镜下是一小截反光的钢刃', 'brother-insight':'带斜槽和新旧磨痕的磨刀石',
  'hostess-cover':ink, 'hostess-task':'药草束压在一卷旧药方上',
  'hostess-power':'一把拨动了珠子的算盘，旁边放着铜钱', 'hostess-insight':'摊开的字帖，纸上看得出笔锋',
  'porter-cover':'白鸽衔着小信笺', 'porter-task':'泛黄的图纸上画出山脊和行路方向',
  'porter-power':tiles, 'porter-insight':'磨旧的井绳穿过铜箍，绳上没有水滴',
  'fighter-cover':'木签上从上往下写着“交班”，上面穿着红绳', 'fighter-task':'一柄旧放大镜，镜片对准细纹',
  'fighter-power':'两把刀交叉，刀刃朝外', 'fighter-insight':'深色刀鞘末端垂着一穗红线',
  'projection-cover':papers, 'projection-task':'黑白斜纹的场记板，上方的板条抬起',
  'projection-power':projector, 'projection-insight':'一截带齿孔的废胶片',
  'press-cover':'大头钉钉住一张边缘撕开的存根', 'press-task':'白边即时照片里有段楼梯，门框旁露出一截背带',
  'press-power':photo, 'press-insight':'一支黑色的老式手电筒，灯头有反光',
  'tickets-cover':tickets, 'tickets-task':'退票单右下角盖着一枚圆形红印',
  'tickets-power':'木夹板上的蓝色复写纸翘起一角，旁边压着一支笔', 'tickets-insight':tickets,
  'repair-cover':'旧提包上有提手和搭扣', 'repair-task':'浅色信封正中印着红色医疗十字',
  'repair-power':'闭门器里的金属弹簧', 'repair-insight':tape,
  'singer-cover':tickets, 'singer-task':'圆形卷带盘，边沿露出一段带子',
  'singer-power':'扬声器的纸盆有一道裂口', 'singer-insight':tape,
  'keeper-cover':'带印章的回执', 'keeper-task':'合着盖的旧铁盒，封口压着红蜡',
  'keeper-power':key, 'keeper-insight':'记有时刻的值班记录',
};
export const personalChanges = {
  'brother-power':'验刃时亮出钢刃，收手后收回。只改变刀盒内的一小段，床幔和枕匣不动。',
  'porter-cover':'靠近时看见笼底的信。取走后笼底空着，笼子仍在。',
  'repair-task':'桌上信封口拆开，纸页仍从封套里露出。仅改变信封，旁边的表是否还在取决于表的调查记录。',
  'keeper-task':'楼梯旁只拂掉铁盒正面灰尘，露出红蜡，盒盖全程合着，看不见盒内物品。楼梯门框和计数器另算。',
};
