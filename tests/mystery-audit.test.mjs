import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

import innMaps from '../backend/src/games/mystery/innMaps.js';
import { presentation } from '../tools/mystery-audit/read.mjs';
import { checkBounds, verifyFiles } from '../tools/mystery-audit/verify.mjs';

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

test('looking south from the lodge puts the gong to the left and the loom to the right', () => {
  const {places} = innMaps.find(room=>room.id==='lodge');
  const x = id => places.find(p=>p.id===id).x;
  assert.ok(x('gong') > x('shrine') && x('shrine') > x('wine') && x('wine') > x('seal'));
  assert.ok(x('map') > x('palm') && x('palm') > x('books') && x('books') > x('loom'));
});

test('separate prop layers clear the whole envelope and never preview the joined dagger', () => {
  const {clearedTiles,loose,sites,roleSpots}=presentation();
  const [, [x,y,rx,ry]]=clearedTiles['screen:3'];
  assert.ok(y+ry===100 && x-rx<=32 && x+rx>=72);
  assert.equal(loose['drawer:3'][0],3);
  assert.equal(loose['privy:3'][0],2);
  const [,lampX,lampY,w,h]=loose['safelight:3'];
  const [photoX,photoY,pw,ph]=roleSpots['press:tray'];
  assert.ok(Math.abs(photoX-lampX)>(w+pw)/2 || Math.abs(photoY-lampY)>(h+ph)/2);
  const [cx,cy,cw,ch]=sites.safelight.end;
  assert.ok(Math.abs(lampX-cx)<=cw/2 && Math.abs(lampY-cy)<=ch/2);
});

test('the buckle chart has its own hit area below the ticket clerk’s clock check', () => {
  const {sites,powerSpots}=presentation();
  const [,dialY,,dialH] = powerSpots.clock;
  const [,chartY,,chartH] = sites['clock:2'].end;
  assert.ok(dialY+dialH/2 < chartY-chartH/2);
  assert.ok(Math.abs(chartY-22.6)<chartH/2);
});

test('the offline dossier links both ways and rejects missing, orphaned or remote art', t => {
  const folder = mkdtempSync(join(tmpdir(),'mystery-audit-test-'));
  t.after(() => {
    assert.equal(dirname(resolve(folder)),resolve(tmpdir()));
    rmSync(folder,{recursive:true,force:true});
  });
  const write = (name,text) => writeFileSync(join(folder,name),text);
  const gallery = '<article id="cup"><a href="case.md#table">正文</a><img src="art/cup.png"></article>';
  write('case.md','<a id="table"></a>\n[对照图](art.html#cup)');
  write('art.html',gallery);
  assert.throws(()=>verifyFiles(folder),/art\.html → art\/cup\.png/);
  mkdirSync(join(folder,'art'));
  write('art/cup.png','fixture');
  assert.equal(verifyFiles(folder),3);
  write('art.html',gallery.replace('#table','#missing'));
  assert.throws(()=>verifyFiles(folder),/case\.md#missing/);
  write('art.html',gallery.replace('art/cup.png','https://example.org/cup.png'));
  assert.throws(()=>verifyFiles(folder),/art\.html/);
  write('art.html',gallery);
  write('art/unused.png','fixture');
  assert.throws(()=>verifyFiles(folder),/没有链接到美术文件 art\/unused\.png/);
});
