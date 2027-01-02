import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

import innMaps from '../backend/src/games/mystery/innMaps.js';
import { checkCutout } from '../frontend/tools/mystery-cutouts.mjs';
import { sceneSequence } from '../tools/mystery-audit/gallery.mjs';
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

test('transparent margins do not hide a baked-in inventory background', () => {
  const cell={data:new Uint8ClampedArray(4*40*40),width:40,height:40};
  assert.throws(()=>checkCutout(cell,'空图'),/没有可见物件/);
  // Black square with a transparent gutter, like the old locker sheet.
  for (let y=2;y<38;y++) for (let x=2;x<38;x++) cell.data[4*(40*y+x)+3]=255;
  assert.throws(()=>checkCutout(cell,'寄物柜夹板'),/寄物柜夹板.*矩形图块/);
  for (let y=2;y<10;y++) for (let x=2;x<14;x++) cell.data[4*(40*y+x)+3]=0;
  assert.doesNotThrow(()=>checkCutout(cell,'已抠底'));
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
  const [,lampX,lampY,w]=loose['safelight:3'];
  const h=w*1672/941;
  const [photoX,photoY,pw,ph]=roleSpots['press:tray'];
  assert.ok(Math.abs(photoX-lampX)>(w+pw)/2 || Math.abs(photoY-lampY)>(h+ph)/2);
  const [cx,cy,cw,ch]=sites.safelight.end;
  assert.ok(Math.abs(lampX-cx)<=cw/2 && Math.abs(lampY-cy)<=ch/2);
});

test('scene props use one scale and stay inside the painting with the target under them', () => {
  const {loose,attached,sites}=presentation();
  for (const [key,[,x,y,width,tilt,depth=1]] of Object.entries({...loose,...attached})) {
    const [cx,cy,w,h]=(sites[key] ?? sites[key.split(':')[0]]).end;
    assert.ok(Math.abs(x-cx)<=w/2 && Math.abs(y-cy)<=h/2, key+' has a disconnected target');
    assert.ok(width>0 && depth>=.6 && depth<=1, key+' unexpected stretch');
    const angle=tilt*Math.PI/180;
    const cos=Math.abs(Math.cos(angle)), sin=Math.abs(Math.sin(angle));
    const rx=width*(cos+depth*sin)/2, ry=width*(sin+depth*cos)*1672/941/2;
    assert.ok(rx<=Math.min(x,100-x) && ry<=Math.min(y,100-y),key+' is clipped');
  }
});

test('the registry clipboard and the bag have distinct reachable actions', () => {
  const {roleSpots,sites}=presentation();
  const [x,y,w,h,,marker]=roleSpots['tickets:locker'];
  assert.equal(marker,38.75);
  assert.ok(w>=10 && h>=10 && Math.abs(x-marker)<w/2 && Math.abs(y-39.75)<h/2);
  for (const site of [sites.locker,sites['locker:3']]) {
    const [bagX,,bagW]=site.end;
    assert.ok(bagW>=10 && x+w/2 < bagX-bagW/2);
  }
});

test('the lodge lid and ledger cover the old silhouettes without changing the neighbouring prop', () => {
  const {sites,detailMasks}=presentation();
  const lid=sites.palm.patch;
  const pages=[sites.books.patch,detailMasks.bookSpine,detailMasks.bookCorner];
  const covers=([x,y,rx,ry],u,v)=>Math.hypot((u-x)/rx,(v-y)/ry)<=.96;
  // Landmarks on the 1600 × 900 full painting, not the larger touch areas.
  for (const [x,y] of [[698,414],[970,414],[687,517],[992,542]]) {
    assert.ok(covers(lid,x/16,y/9),'lid at '+[x,y]);
  }
  for (const [x,y] of [[1032,630],[1067,585],[1084,782],[1366,773],[1350,743]]) {
    assert.ok(pages.some(mask=>covers(mask,x/16,y/9)),'page at '+[x,y]);
  }
  for (const [x,,rx] of pages) assert.ok(x-rx>lid[0]+lid[2]);
});

test('scene review follows the actual room, keeps a return to the same view and every act ending', () => {
  const map={id:'hall',body:{at:'body'},places:[{id:'tray',name:'冲洗盆'}]};
  const room={initial:'empty',rounds:['empty','later']};
  const frames={
    a:{room:'hall',at:'tray',round:1,before:'empty',preview:'photo',after:'empty'},
    b:{room:'hall',at:'body',round:1,before:'detail',preview:'detail',after:'detail'},
    c:{room:'outside',round:2},
  };
  const states=sceneSequence(map,room,frames);
  assert.deepEqual(states.map(s=>s.path),['empty','photo','empty','empty','later']);
  assert.equal(states.filter(s=>s.label.includes('幕末')).length,2);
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
