import { test } from 'node:test';
import assert from 'node:assert/strict';

import { presentation } from '../tools/mystery-audit/read.mjs';
import { checkBounds } from '../tools/mystery-audit/verify.mjs';

test('dossier checks private clicks, normal masks and both clearances, including exact edges', () => {
  const page = [
    '| 幕 | 开始点击 | 下一处点击 | 通用蒙版 |',
    '| --- | --- | --- | --- |',
    '| 1 | 左上角　`5, 5, 10, 10` | 右下角　`95, 95, 10, 10` | `10, 90, 10, 10` |',
    '',
    '| 幕 | 专属点击区，中心 x、y、宽、高均为整图百分比 |',
    '| --- | --- |',
    '| 1 | 照片　`92, 76, 10, 13` |',
    '',
    '**独立图层**　长竿净空区域 (12, 25, 6, 25) 和 (17, 52, 7, 32)。',
    '**画面变化**　局部范围 (48, 74, 10, 8)。',
  ].join('\n');
  assert.deepEqual(checkBounds(page,'test'),{rectangles:3,ellipses:4});
  for (const [valid,broken] of [
    ['12, 25, 6, 25','12, 25, 6, 28'], ['17, 52, 7, 32','17, 52, 18, 32'],
    ['10, 90, 10, 10','10, 90, 10, 11'], ['48, 74, 10, 8','48, 74, 53, 8'],
    ['5, 5, 10, 10','4, 5, 10, 10'], ['95, 95, 10, 10','95, 95, 10, 11'],
    ['92, 76, 10, 13','95.1, 76, 10, 13'],
  ]) assert.throws(()=>checkBounds(page.replace(valid,broken),'test'),/越界/,broken);
});

test('the instant photo has a 3% right margin and is separate from the tray controls', () => {
  const {sites,roleSpots}=presentation();
  const [x,y,w,h]=roleSpots['press:tray'];
  assert.deepEqual([x,y,w,h],[92,76,10,13]);
  for (let round=1;round<=3;round++) {
    const site=sites['tray:'+round]||sites.tray;
    for (const [cx,cy,cw,ch] of [site.start,site.end,roleSpots['projection:tray']]) {
      assert.ok(Math.abs(x-cx)>(w+cw)/2 || Math.abs(y-cy)>(h+ch)/2);
    }
  }
});
