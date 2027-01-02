// Only this file and the server-side case contain the private investigation.
const book = require('./campusCase.json');

// One station can have independent surfaces. Give each one its own walkable
// square and lock so the search order cannot hide the other action.
function room(id, title, chart, start, door, points, walls, extra = {}) {
  const grid = Array.from({ length:15 }, (_, y) => Array.from({ length:25 }, (_, x) =>
    x && x < 24 && y && y < 14 ? '.' : '#'));
  for (const [x,y,w,h,kind = '#'] of walls) {
    for (let row=y;row<y+h;row++) grid[row].fill(kind,x,x+w);
  }
  for (const d of [door,...extra.exits || []]) grid[d.y][d.x]='.';
  const places = points.map(([id,name,x,y])=>({id,name,x,y}));
  return {id,title,chart,start,door,places,tiles:grid.map(row=>row.join('')),...extra};
}
const entry=room('campusEntry','旧楼门厅与楼梯',[29,31],[12,9],{x:12,y:14,to:'campusGround'},[
  ['cpStall','二楼东厕 · 隔间门',20,10], ['cpTurn','三楼西楼梯转角',2,7],
  ['cpLocker','门厅储物柜',9,2], ['cpStairs','四楼西楼梯',2,2],
  ['cpBoard','门厅布告栏',16,2], ['cpTank','二楼东厕 · 水箱',22,8],
],[[6,1,1,6],[6,8,1,4],[7,5,3,1],[14,5,5,1],[18,6,1,3],[18,10,1,4],
   [8,1,4,1,'L'],[15,1,3,1,'P'],[19,9,2,1,'C'],[21,7,2,1,'U'],[1,1,4,1,'S'],[1,6,2,1,'S']],
   {exits:[{x:24,y:3,to:'campusUpper'}]});
const upper=room('campusUpper','高区 · 生物室与音乐室',[74,31],[2,7],{x:0,y:7,to:entry.id},[
  ['cpSink','四楼水槽',5,2], ['cpDesk','实验台 · 档案柜',19,2], ['cpBeethoven','五楼石膏像',5,12],
  ['cpWindow','音乐室窗台',13,13], ['cpStand','乐谱架',22,11], ['cpDrawer','实验台 · 下层抽屉',16,2],
  ['cpBin','实验台 · 纸篓',19,4], ['cpKit','实验台 · 玻璃柜',22,2],
],[[1,5,8,1],[12,5,12,1],[1,9,13,1],[17,9,7,1],[4,1,3,1,'W'],[16,1,7,1,'D'],
   [4,11,3,1,'B'],[12,14,3,1,'V'],[18,4,1,1,'R'],[21,10,2,1,'M']]);
const grounds=room('campusGround','夜间校园',[29,77],[6,2],{x:6,y:0,to:entry.id},[
  ['cpBust','校长像与长椅',12,6], ['cpPit','小树林深处',2,12], ['cpPath','林边小径',4,9],
  ['cpWell','枯井井沿',22,3], ['cpGrass','井边石阶',22,6], ['cpGuard','门卫室窗口',12,13],
  ['cpBody','临时担架',18,3], ['cpTree','老槐树洞',2,8], ['cpRecord','老陈的现场记录',9,6],
],[[15,4,2,3,'X'],[14,7,5,3,'X'],[10,5,4,1,'B'],[21,2,2,1,'O'],[11,12,3,1,'H'],[2,7,2,1,'T'],
   [1,11,2,1,'T'],[6,8,2,2,'T'],[9,9,2,1,'T'],[21,5,2,1,'S']],
   {body:{name:'张耀',location:'枯井西侧平地 · 临时担架',x:18,y:2,at:'cpBody'}});
module.exports = {...book,maps:[entry,upper,grounds]};
