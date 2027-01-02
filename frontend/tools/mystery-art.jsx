// Dev-only entry point. Render with the same components and styles as the game.
// Only the local export process supplies data, without a room, microphone or login.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import * as icons from 'lucide-react';
import '../src/index.css';
import '../src/components/games/game.css';
import { campus, inn, mystery } from '../src/components/games/mystery/MysteryBoard';
import { CaseAtlas } from '../src/components/games/mystery/CaseAtlas';
import { Emblem } from '../src/components/games/shared/Primitives';
import { drawFigure } from '../src/components/games/mystery/sprites';
import { Sigil, Lanterns, ThreadStudy } from '../src/components/games/mystery/Items';
import { eyes, Painting, sceneArt } from '../src/components/games/mystery/Perspective';
import { checkSceneSheet } from './mystery-cutouts.mjs';

const stage = document.getElementById('stage');
const root = createRoot(stage);
const main = stage.parentElement;
const paint = node => flushSync(() => root.render(node));
const frame = () => new Promise(ok => requestAnimationFrame(ok));
const rules = document.createElement('style');
rules.textContent = `
  html,body,.game-viewport,main.gt {background:transparent!important}
  #stage { position:absolute; inset:0; display:grid; place-items:start; }
  #shot > .gt-emblem, #shot > .dr-sigil { border:0; border-radius:0; box-shadow:none; }
  .game-viewport *, .game-viewport *::before, .game-viewport *::after { animation:none!important; transition:none!important }
  #stage .dr-trace { position:static; transform:none; opacity:1; width:120px; height:120px; margin:12px; }
  #shot .dr-thread-study, #shot .dr-spirit { position:static; max-width:none; transform:none; }
  #shot .dr-spirit { width:92px; }
  .symbols { background:#142129; display:grid; grid-template-columns:repeat(8,184px); padding:20px; }
  .symbols div { display:grid; justify-items:center; gap:9px; padding:12px 0; color:#ebd6ac; font:14px sans-serif; }
`;
document.head.appendChild(rules);

let table;
function start(script) {
  main.classList.toggle('gt-campus', script.id === 'campus');
  const spec = script.id === 'campus' ? campus : script.id === 'inn' ? inn : mystery;
  main.classList.toggle('gt-inn', script.id === 'inn');
  table = {spec,voice:{connected:false},game:{kind:script.id,schema:{script},phase:'discuss',
    round:script.acts.length,options:{},seats:[],me:{no:0,ghost:true,drama:{}}}};
  paint(null);
}
async function ready() {
  await frame();
  await Promise.all(Array.from(document.images, img => img.decode()));
  await document.fonts.ready;
  await frame();
}

function walkSheet(id) {
  const canvas = document.createElement('canvas');
  const cell = document.createElement('canvas');
  cell.width = 16;
  cell.height = 24;
  canvas.width = 64;
  canvas.height = 72;
  const ctx = canvas.getContext('2d');
  ['down','left','up','right'].forEach((face,x) => {
    for (let step=0; step<3; step++) {
      drawFigure(cell,id,{face,step});
      ctx.drawImage(cell,x*16,step*24);
    }
  });
  return canvas.toDataURL();
}

async function render({type,id,round=1,at,room,scenery=[],lines,line,names}) {
  const {spec,game} = table;
  const script = game.schema.script;
  const Board = spec.Board;
  game.phase = 'discuss';
  game.round = round;
  game.me.drama = {scenery};
  main.dataset.phase = game.phase;
  switch (type) {
    case 'portrait':
      if (spec.icons[id] === undefined) throw Error('缺少立绘 ' + id);
      paint(<div id="shot"><Emblem spec={spec} skill={id}/></div>);
      stage.querySelector('.gt-emblem').style.cssText += ';display:block;width:512px;height:512px';
      break;
    case 'mark':
      paint(<div id="shot" style={{color:eyes[id].color,background:'#12222e'}}>
        <svg className="dr-trace" viewBox="0 0 100 100"><path d={eyes[id].path}/></svg>
      </div>);
      break;
    case 'icon':
      paint(<div id="shot"><Sigil id={id}/></div>);
      stage.querySelector('.dr-sigil').style.width = '192px';
      break;
    case 'painting': {
      const art = sceneArt(table,room,at);
      paint(<div id="shot" style={{position:'relative',width:art === 'campusUpper' || art === 'campusGround' ? 1350 : 1600,height:900}}>
        <Painting table={table} room={room} art={art}/>
      </div>);
      break;
    }
    case 'atlas':
      paint(null);
      paint(<CaseAtlas table={table}/>);
      stage.querySelector('.dr-atlas-trigger').click();
      break;
    case 'line': {
      const chapter = script.acts[round-1];
      game.phase = chapter ? 'scene' : 'opening';
      main.dataset.phase = game.phase;
      game.me.drama = {line,lines,title:chapter?.title};
      paint(<div id="shot" style={{position:'relative',width:1440,height:810,background:'#101a20'}}>
        <Board table={table}/>
      </div>);
      break;
    }
    case 'hint':
      paint(<div id="shot" style={{background:'#142129',padding:16}}>
        {id.startsWith('lantern') ? <Lanterns numbered={id==='lantern-numbers'}/> : <ThreadStudy at={id}/>}
      </div>);
      break;
    case 'ghost':
      paint(<div id="shot" style={{display:'flex',gap:28,padding:20,background:'#142129'}}>
        <span className="dr-spirit" data-self="true"><icons.Ghost/></span>
        <span className="dr-spirit" data-self="false"><icons.Ghost/></span>
      </div>);
      break;
    case 'symbols':
      paint(<div id="shot" className="symbols">{names.map(name => {
        const Icon = icons[name];
        return <div key={name}><Icon size={34}/>{name}</div>;
      })}</div>);
      break;
    default: throw Error(type);
  }
  if (type === 'painting') return stage.querySelector('.dr-paint').outerHTML;
  await ready();
  if (type === 'icon') {
    const node = stage.querySelector('.dr-wristwatch') ?? stage.querySelector('.dr-sigil');
    const css = getComputedStyle(node);
    const url = css.backgroundImage.match(/url\("([^"]+)"\)/)?.[1];
    if (!url) throw Error('未找到图标原件 '+id);
    return {source:new URL(url).pathname.split('/').pop(),position:css.backgroundPosition,size:css.backgroundSize};
  }
}

async function preload(files) {
  const result = {};
  await Promise.all(files.map(async file => {
    const img = new Image();
    img.src = '/src/components/games/assets/'+file;
    await img.decode();
    checkSceneSheet(file,img);
    result[file] = [img.naturalWidth,img.naturalHeight];
  }));
  return result;
}

window.artAudit = {start,render,ready,walkSheet,preload};
