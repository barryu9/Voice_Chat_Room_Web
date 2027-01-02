import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { openBrowser } from '../../tests/browser.mjs';
import { root } from './read.mjs';
import { digest } from './verify.mjs';

const games = join(root,'frontend/src/components/games');
const assets = join(games,'assets');

// Follow authored image references as well as the inspection plates selected by ID.
// Shared UI symbols are rendered separately from the game's painted inventory.
function inputs(cases) {
  const files = new Set();
  const symbols = new Set();
  for (const dir of ['mystery','shared','.']) {
    for (const name of readdirSync(join(games,dir)).filter(f=>/\.(?:tsx?|css)$/.test(f))) {
      const src = readFileSync(join(games,dir,name),'utf8');
      if (dir==='mystery') {
        for (const [,file] of src.matchAll(/assets\/([\w.-]+\.(?:webp|png|jpe?g|svg))/g)) files.add(file);
      }
      for (const [,names] of src.matchAll(/import\s*\{([^}]+)\}\s*from\s*['"]lucide-react['"]/g)) {
        for (const imported of names.split(',')) {
          const icon = imported.trim().split(/\s+/)[0];
          if (icon && icon!=='type') symbols.add(icon);
        }
      }
    }
  }
  for (const {book} of cases) for (const m of book.maps) {
    files.add('inspect-'+m.id+'.webp');
    files.add('inspect-'+m.id+'-open.webp');
    if (m.body) files.add('inspect-'+m.body.at+'.webp');
  }
  for (const f of readdirSync(assets)) {
    if (/^(?:inn|cinema|campus|inspect|items?)-/.test(f)) files.add(f);
  }
  return {files:[...files].sort(),symbols:[...symbols].sort()};
}

const png = uri => Buffer.from(uri.split(',')[1],'base64');

async function renderCase(page,{book,replay},save) {
  const {id,title,maps,cast,opening,acts} = book;
  const script = {id,title,maps,cast:cast.map(({id,name})=>({id,name})),acts:acts.map(({title})=>({title}))};
  await page.evaluate(data=>window.artAudit.start(data),script);
  const render = task=>page.evaluate(task=>window.artAudit.render(task),task);
  const snap = async (name,selector='#shot') => {
    const jpeg = name.endsWith('.jpg');
    const node = page.locator(selector);
    const bytes = await node.screenshot(jpeg ? {type:'jpeg', quality:94} : {omitBackground:true});
    return save(id+'/'+name,bytes);
  };
  const capture = async (name,task) => {
    await render(task);
    return snap(name);
  };
  const roles={}, rooms={}, frames={}, stages=[];
  for (const p of cast) {
    const path = 'roles/'+p.id;
    roles[p.id] = {
      portrait:await capture(path+'.png',{type:'portrait',id:p.id}),
      mark:await capture(path+'-mark.png',{type:'mark',id:p.id}),
      sprite:save(id+'/'+path+'-walk.png',png(await page.evaluate(who=>window.artAudit.walkSheet(who),p.id))),
    };
  }

  const hints = {};
  if (id==='inn') {
    for (const key of ['east-lantern','south-lantern','west-lantern','lantern-patterns','lantern-numbers','loom','laundry','wardrobe']) {
      hints[key] = await capture('hints/'+key+'.png',{type:key.endsWith('-lantern')?'icon':'hint',id:key});
    }
  }

  // Capture both the unmarked native Canvas and the live atlas with numbered points.
  await render({type:'atlas',round:acts.length});
  const chart = page.locator('.dr-atlas .dr-chart');
  assert.equal(await chart.locator('.dr-mini').count(),maps.length);
  const overview = await snap('maps/overview.png','.dr-atlas .dr-chart');
  for (const [i,m] of maps.entries()) {
    await chart.locator('.dr-mini').nth(i).click();
    await chart.locator('.dr-blueprint').waitFor();
    await page.mouse.move(1599,899);
    assert.equal(await chart.locator('.dr-pin').count(),m.places.length);
    await page.evaluate(()=>window.artAudit.ready());
    const raw = await chart.locator('canvas').evaluate(canvas=>canvas.toDataURL());
    rooms[m.id] = {
      map:save(id+'/maps/'+m.id+'.png',png(raw)),
      plan:await snap('maps/'+m.id+'-plan.png','.dr-atlas .dr-chart'),
    };
    await page.locator('.dr-atlas-back').click();
  }
  await page.locator('.dr-atlas [aria-label="关闭地图"]').click();

  for (const [round,base] of [opening,...acts.map(a=>a.scene)].entries()) {
    const cue = acts[round-1]?.castCue;
    const variants = [base];
    const size = cue && cast.findIndex(p=>p.id===cue.role)+1;
    if (cue) {
      const lines = base.slice();
      lines[cue.replace ?? lines.length] = cue.line;
      variants.push(lines);
    }
    for (const [i,lines] of variants.entries()) {
      const min = i ? size : book.min;
      const max = cue && !i ? size-1 : book.max;
      const pictures = [];
      for(let line=0;line<lines.length;line++) {
        const path = await capture('stage/'+round+'-'+min+'-'+(line+1)+'.jpg',{type:'line',lines,line,round});
        pictures.push({speaker:lines[line][0],path});
      }
      stages.push({round,min,max,pictures});
    }
  }
  console.log(title+' · 角色、地图、逐句演出已渲染');

  // The replay carries the full public scenery, including earlier investigations.
  // Identical DOM at this fixed camera means the same pixels. Reuse the entire frame.
  const seen = new Map();
  async function painting(room,at,round,scenery) {
    const dom = await render({type:'painting',room,at,round,scenery});
    const key = digest(dom);
    if (!seen.has(key)) {
      await page.evaluate(()=>window.artAudit.ready());
      seen.set(key,await snap('views/'+room+'-'+round+'-'+(seen.size+1)+'.jpg'));
    }
    return seen.get(key);
  }
  for (const m of maps) {
    rooms[m.id].initial = await painting(m.id,undefined,1,[]);
    rooms[m.id].rounds = [];
  }
  for (const [key,f] of Object.entries(replay.frames)) {
    const room = maps.find(m=>m.places.some(p=>p.id===f.at)).id;
    const item = {room,at:f.at,role:f.role,round:f.round,entry:f.entry,
      texture:await render({type:'icon',id:key}),icon:await snap('icons/'+key+'.png')};
    for (const state of ['before','preview','after']) {
      item[state] = await painting(room,f.at,f.round,f[state]);
    }
    frames[key]=item;
  }
  assert.equal(Object.keys(frames).length,Object.keys(replay.records).length);
  // The last completed action in a room carries the room's public scenery.
  // Render the wide shot even if that action used a separate close-up, or the
  // room wasn't visited this round. Don't carry a temporary preview forward.
  for (const m of maps) {
    let scenery=[];
    for (let round=1;round<=acts.length;round++) {
      for (const [key,f] of Object.entries(frames)) {
        if (f.round===round && f.room===m.id) scenery=replay.frames[key].after.filter(e=>!e.preview);
      }
      rooms[m.id].rounds.push(await painting(m.id,undefined,round,scenery));
    }
  }
  console.log(title+' · '+Object.keys(frames).length+' 项调查与个人行动，'+seen.size+' 张不同现场画面');
  return {roles,overview,rooms,stages,frames,hints};
}

export async function renderArt(cases,dir) {
  const {files,symbols} = inputs(cases);
  // Give lazy images intrinsic dimensions so a deep link does not jump away
  // from the requested investigation as earlier images decode.
  const sizes = {};
  const save = (name,bytes) => {
    const path = 'art/'+name;
    assert.match(path,/^art\/[\w/-]+\.(?:png|jpg)$/);
    sizes[path] = name.endsWith('.png') ? [bytes.readUInt32BE(16),bytes.readUInt32BE(20)] :
      name.includes('/stage/') ? [1440,810] : [1600,900];
    const full = join(dir,path);
    mkdirSync(dirname(full),{recursive:true});
    writeFileSync(full,bytes,{flag:'wx'});
    return path;
  };
  const originals = join(dir,'art/originals');
  mkdirSync(originals,{recursive:true});
  for (const file of files) copyFileSync(join(assets,file),join(originals,file));
  copyFileSync(join(root,'frontend/node_modules/lucide-react/LICENSE'),join(dir,'art/lucide-license.txt'));
  const cwd = process.cwd();
  let server;
  try {
    server = await openBrowser();
    assert.equal(new URL(server.origin).hostname,'127.0.0.1');
    const page = await server.browser.newPage({ignoreHTTPSErrors:true,viewport:{width:1600,height:900},reducedMotion:'reduce'});
    page.setDefaultTimeout(12000);
    const errors=[];
    page.on('pageerror',e=>{ errors.push(e.message); console.error(e.message); });
    page.on('response',r=>{if (r.status()>=400) errors.push(r.status()+' '+r.url());});
    await page.route('**/*',r=>new URL(r.request().url()).origin===server.origin ? r.continue() : r.abort());
    await page.goto(server.origin+'/tools/mystery-art.html');
    await page.waitForFunction(()=>window.artAudit);
    const raw = await page.evaluate(names=>window.artAudit.preload(names),files);
    const sources=files.map(name=>({path:'art/originals/'+name,size:raw[name]}));
    for(const item of sources) sizes[item.path]=item.size;
    const art = {originals:sources,symbols,sizes,books:{}};
    for(const c of cases) art.books[c.book.id] = await renderCase(page,c,save);
    await page.evaluate(()=>window.artAudit.render({type:'ghost'}));
    art.ghost = save('ghost.png',await page.locator('#shot').screenshot());
    art.controls=[];
    for(let i=0;i<symbols.length;i+=64) {
      await page.evaluate(names=>window.artAudit.render({type:'symbols',names}),symbols.slice(i,i+64));
      art.controls.push(save('controls-'+(art.controls.length+1)+'.png',await page.locator('#shot').screenshot()));
    }
    assert.deepEqual(errors,[]);
    return art;
  } finally {
    process.chdir(cwd);
    await server?.close();
  }
}
