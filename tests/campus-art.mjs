import assert from 'node:assert/strict';
import campus from '../backend/src/games/mystery/campus.js';

// Compare the actual composed pixels, including CSS clips. Coordinates
// surround the artwork, independently of the game's interaction bounds.
export async function checkCampusArt(fixture, shots) {
  const page=await fixture.browser.newPage({
    ignoreHTTPSErrors:true, viewport:{width:1600,height:900}, reducedMotion:'reduce',
  });
  try {
    await page.goto(fixture.origin+'/tools/mystery-art.html');
    await page.waitForFunction(()=>window.artAudit);
    await page.evaluate(data=>window.artAudit.start(data),{id:campus.id,maps:campus.maps,acts:[]});
    const margins=await page.evaluate(async()=>{
      const sheet=new Image();
      sheet.src=window.artAudit.walkSheet('haoNing');
      await sheet.decode();
      const canvas=document.createElement('canvas');
      canvas.width=sheet.width;
      canvas.height=sheet.height;
      const ctx=canvas.getContext('2d');
      ctx.drawImage(sheet,0,0);
      const {data}=ctx.getImageData(0,0,sheet.width,sheet.height);
      return data.every((alpha,i)=>i%4!==3 || ![0,15].includes((i>>2)%16) || !alpha);
    });
    assert.ok(margins,'郝宁四向行走的每一帧须留出左右边距');

    // Paint both orders and restore each side independently. The reveal of
    // either object must leave the other's markings completely unchanged.
    const clue=(at,round,preview=false)=>({at,round,preview});
    for (const [room,a,b,left,right] of [
      ['campusUpper',clue('cpKit',3,true),clue('cpDesk',3),[92,5,5,8],[79,12,10,11]],
      ['campusUpper',clue('cpBin',3),clue('cpDesk',3),[82,28,7,10],[70,14,18,8]],
      ['campusEntry',clue('cpLocker',2),clue('cpLocker',3,true),[60,20,5,13],[36,31,5,11]],
      ['campusEntry',clue('cpStall',2),clue('cpTank',2),[90,94,4,3],[94,61,3,3]],
      ['campusGround',clue('cpGuard',1),clue('cpGuard',3),[35,80,15,16],[52,64,11,20]],
    ]) {
      const render=async scenery=>{
        await page.evaluate(async task=>{
          await window.artAudit.render(task);
          await window.artAudit.ready();
        },{type:'painting',room,round:3,scenery});
      };
      const shot=page.locator('#shot');
      const crop=async ([x,y,w,h])=>{
        const box=await shot.boundingBox();
        const bytes=await page.screenshot({clip:{x:box.x+x*box.width/100,y:box.y+y*box.height/100,
          width:w*box.width/100,height:h*box.height/100}});
        return page.evaluate(async png=>{
          const image=new Image();
          image.src='data:image/png;base64,'+png;
          await image.decode();
          const canvas=document.createElement('canvas');
          canvas.width=image.width;
          canvas.height=image.height;
          const ctx=canvas.getContext('2d');
          ctx.drawImage(image,0,0);
          return Array.from(ctx.getImageData(0,0,image.width,image.height).data);
        },bytes.toString('base64'));
      };
      function same(first,second) {
        assert.equal(first.length,second.length);
        // A masked layer can change the browser's compositing precision.
        // Allow tiny rounding differences, never a visible displaced edge.
        return first.every((v,i)=>Math.abs(v-second[i])<=3);
      }
      // The two traces inside the stall share a door. Compare against the
      // open, empty cubicle, since the closed wood hides both surfaces.
      const sharedDoor=a.at==='cpStall';
      await render(sharedDoor ? [b] : []);
      const beforeA=await crop(left);
      if (sharedDoor) await render([a]);
      const beforeB=await crop(right);
      await render([a]);
      const openA=await crop(left);
      assert.ok(!same(openA,beforeA),a.at+' 展开后没有显露物件');
      assert.ok(same(await crop(right),beforeB),a.at+' 影响了 '+b.at);
      await render([a,b]);
      const both=await shot.screenshot();
      const openB=await crop(right);
      assert.ok(!same(openB,beforeB),b.at+' 展开后没有显露物件');
      assert.ok(same(await crop(left),openA),b.at+' 遮住了 '+a.at);
      await render([b]);
      assert.ok(same(await crop(left),beforeA),a.at+' 关闭后仍有残影');
      assert.ok(same(await crop(right),openB),a.at+' 关闭时影响了 '+b.at);
      await render([b,a]);
      const reverse=await shot.screenshot({path:process.env.TABLE_SHOTS ?
        shots+a.at+'-'+b.at+'-reverse.png':undefined});
      assert.ok(both.equals(reverse),room+' 调查顺序影响了画面');
    }
    console.log('Campus art · five adjacent pairs, reverse order, isolated states and 12 sprite margins passed.');
  } finally {
    await page.close();
  }
}
