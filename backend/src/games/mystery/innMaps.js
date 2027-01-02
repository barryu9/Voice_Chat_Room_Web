// Coordinates are public. The case file owns what can be found at each site.
// Place order follows the artwork from the entrance. Each prop occupies the
// tile directly behind its investigation square, with a clear approach.
const chart = { yard:[50,23], lodge:[50,77], west:[16,50], east:[84,50] };
const layout = {
  // North is up on the map. Facing the south door from the north aisle,
  // the gong and the route map are on the left (east), the loom on the right.
  lodge: [[19,13],[24,12],[7,4],[14,15],[16,13],[3,12],[23,4],[17,6]],
  west:  [[4,8],[8,12],[13,13],[18,9],[12,3],[23,4],[5,4],[23,10]],
  east:  [[5,3],[9,4],[16,4],[5,12],[7,8],[16,10],[23,3],[23,12]],
  yard:  [[20,6],[24,13],[10,4],[23,3],[5,13],[4,6],[14,12],[23,9]],
};
function zone(id, title, props, obstacles, door, exits = []) {
  const rows = Array.from({ length: 17 }, (_, y) => Array.from({ length: 29 }, (_, x) =>
    !x || x === 28 || !y || y === 16 ? '#' : '.'));
  for (const [x, y, w, h, ch] of obstacles) {
    for (let j = y; j < y + h; j++) rows[j].fill(ch, x, x + w);
  }
  const places = props.map(([key, name, tile], i) => {
    const [x, y] = layout[id][i];
    rows[y][x] = '.';
    rows[y - 1][x] = tile;
    return { id: key, name, x, y };
  });
  return { id, title, chart:chart[id], tiles: rows.map(r => r.join('')), places, door, exits,
    start: [14, 9], entries: [[13,9], [15,10], [14,10]] };
}
const south = { x: 14, y: 15, to: 'lodge' };
const lodge = zone('lodge', '客堂', [
  ['shrine','供桌','a'], ['gong','报更架','g'], ['books','总账','d'], ['seal','前门封纸','s'],
  ['wine','酒坛','v'], ['loom','衣样架','c'], ['map','驿路图','s'], ['palm','竹筹筒','v'],
], [[7,5,1,6,'p'],[21,5,1,5,'p'],[10,5,3,1,'d'],[16,5,3,1,'d'],[10,12,3,1,'d'],[16,12,3,1,'d'],
  [5,3,4,1,'d'],[21,3,4,1,'d'],[4,7,2,1,'v'],[22,7,2,1,'v']],
{ x: 14, y: 2, to: 'yard' }, [{ x: 2, y: 8, to: 'west' }, { x: 26, y: 8, to: 'east' }]);

const corridor = { x:14, y:2, to:'yard' };
const westWall = [[1,2,6,1,'s'],[18,2,9,1,'s'],[3,6,3,2,'b'],[7,11,3,1,'c'],
  [11,12,5,1,'d'],[17,8,3,1,'c'],[22,9,3,1,'d'],[22,3,3,1,'c'],[9,5,1,5,'p']];
const eastWall = [[1,2,8,1,'s'],[16,3,3,1,'c'],[7,6,3,2,'v'],[15,9,4,1,'d'],
  [5,11,4,1,'s'],[22,11,3,1,'v'],[19,5,1,4,'p'],[21,2,5,1,'s']];
const west = zone('west','西厢', [
  ['bed','兄长榻','b'], ['blade','龙纹刀盒','c'], ['scroll','旧军函','d'], ['medicine','药箱','c'],
  ['lamp','回廊灯','g'], ['wardrobe','掌柜衣橱','c'], ['pillow','枕匣','b'], ['ink','妆台','d'],
], westWall, { x:26, y:8, to:'lodge' }, [corridor]);
const east = zone('east','东厢', [
  ['altar','小二灵案','a'], ['apron','伙计衣架','c'], ['cabinet','思娘衣柜','c'], ['sabre','刀架','s'],
  ['kitchen','灶台','v'], ['drawer','伙计抽屉','d'], ['cage','信鸽笼','c'], ['laundry','浣衣盆','v'],
], eastWall, { x:2, y:8, to:'lodge' }, [corridor]);
const yard = zone('yard','后庭', [
  ['privy','茅房门槛','p'], ['pit','排水口','v'], ['rail','雨廊','p'], ['tree','枫树','t'],
  ['stele','石碑','s'], ['well','井栏','v'], ['mud','石灰道','s'], ['shed','柴房','c'],
], [[1,1,8,1,'s'],[12,1,1,5,'p'],[16,2,6,1,'s'],[20,3,1,2,'p'],[24,2,3,2,'t'],
  [7,7,3,4,'w'],[18,8,3,4,'w'],[2,10,2,1,'t'],[25,6,2,1,'t'],[11,12,1,2,'t'],
  [3,5,3,1,'v'],[22,8,3,1,'c'],[23,12,3,1,'s']],
south, [{ x: 2, y: 8, to: 'west' }, { x: 26, y: 8, to: 'east' }]);

yard.body = { name: '孟三春', location: '后庭茅房内', x: 18, y: 5, at: 'mengBody' };
yard.places.push({ id:'mengBody', name:'查看孟三春遗体', x:17, y:6 });

module.exports = [lodge, west, east, yard];
