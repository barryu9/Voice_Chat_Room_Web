import type { CaseMap } from '../../../types/mystery';

// The walk grid, atlas and character layer use the same tile coordinates.
export function drawCampus(canvas:HTMLCanvasElement, map:CaseMap) {
  const unit=32, outside=map.id==='campusGround';
  canvas.width=unit*map.tiles[0].length;
  canvas.height=unit*map.tiles.length;
  const ctx=canvas.getContext('2d');
  if (!ctx) return;
  const c=ctx, ink='#0d1c2c', edge='#718e99', mint='#92c2c4', gold='#edbb72';
  function box(x:number,y:number,w:number,h:number,color:string) {
    c.fillStyle=color;
    c.fillRect(x,y,w,h);
  }
  function light(x:number,y:number,r:number,color:string) {
    const g=c.createRadialGradient(x,y,1,x,y,r);
    g.addColorStop(0,color);
    g.addColorStop(1,'transparent');
    c.fillStyle=g;
    c.fillRect(x-r,y-r,2*r,2*r);
  }
  function tree(x:number,y:number) {
    box(x-12,y+5,26,8,'#08151f88');
    box(x-5,y-7,10,18,'#392d2b');
    box(x-4,y-5,3,15,'#826145');
    for (const [dx,dy] of [[-6,-4],[7,-7],[1,-11],[-4,-13],[0,-17]]) {
      box(x+dx-9,y+dy-3,17,11,'#102932');
      box(x+dx-7,y+dy-6,15,10,'#245047');
      box(x+dx-5,y+dy-7,9,4,'#416d5d');
      box(x+dx-2,y+dy-7,4,2,'#689477');
    }
  }
  // Stable texture across redraws, including low-bandwidth motion updates.
  let seed=17;
  function random(n:number) {
    seed=seed*16807%2147483647;
    return seed%n;
  }
  map.tiles.forEach((row,j)=>[...row].forEach((_,i)=>{
    const x=i*unit,y=j*unit;
    const path = Math.abs(i-12)<2 || j===6 || j===7 || i===6 && j<7 ||
      i>=12 && j===3 || i===22 && j<=6 || i<7 && j===9;
    const grass=outside&&!path;
    box(x,y,32,32,grass?'#193638':outside?'#344751':'#1b3040');
    if (grass) {
      for (let k=0;k<18;k++) box(x+random(31),y+random(31),2,3,k%2?'#2c524c':'#142d33');
    } else {
      for (let u=0;u<2;u++) for (let v=0;v<2;v++) {
        const a=x+16*u,b=y+16*v;
        box(a,b,15,15,outside?'#465d65':(u+v)%2?'#2d4656':'#344f5e');
        box(a,b,15,1,'#ffffff12');
        box(a+random(12),b+random(13),3,1,'#101d2740');
      }
    }
  }));
  map.tiles.forEach((row,j)=>[...row].forEach((tile,i)=>{
    if (tile==='.' || tile==='O' && row[i-1]==='O') return;
    const x=i*unit,y=j*unit;
    box(x,y+18,32,19,'#07152370');
    if (tile!=='O' && tile!=='R') box(x,y,32,32,ink);
    if(tile==='T' || (tile==='#' && outside && (i===0 || i===24 || j===14))) {
      tree(x+16,y+22);
    } else if(tile==='#') {
      box(x,y+3,32,24,'#293f4e');
      box(x,y,32,6,'#597483');
      box(x,y+7,32,2,'#0e2331');
      box(x,y+22,32,3,'#38545c');
      if(j===0 && i%3!==1) {
        box(x+2,y+2,28,21,ink);
        for(let a=0;a<2;a++) for(let b=0;b<2;b++)
          box(x+4+a*13,y+4+b*9,11,7,outside?'#294457':'#6090a6');
        box(x+1,y+23,30,3,edge);
      }
    } else if(tile==='X') {
      box(x+1,y+1,30,30,'#263342');
      for(let k=0;k<4;k++) box(x+2+k*8,y+3,5,24,'#3c4851');
      for (const dy of [2,23]) for(let a=0;a<8;a++) box(x+4*a,y+dy,4,5,a%2?ink:gold);
    } else if(tile==='C') {
      box(x+2,y+1,28,26,'#315553'); box(x+5,y+3,22,20,'#436760');
      box(x+2,y+26,3,6,edge); box(x+26,y+26,3,6,edge);
      box(x+23,y+12,3,5,gold); box(x+6,y+4,18,1,mint);
    } else if(tile==='U') {
      box(x+13,y+9,5,19,edge); box(x+14,y+10,2,16,mint);
      box(x+5,y+3,22,10,'#9bb6b6'); box(x+4,y,24,3,'#d6e2d7');
      box(x+22,y+5,3,3,gold); box(x+6,y+22,19,9,edge);
      box(x+4,y+19,23,9,'#bccfcd'); box(x+7,y+21,17,5,ink);
    } else if(tile==='V') {
      for (const dx of [2,17]) {
        box(x+dx,y+3,13,24,'#355e7c'); box(x+dx,y+15,13,2,ink);
        for (let n=0;n<4;n++) box(x+dx+8-2*n,y+4+n*2,4,2,'#7cabbe');
      }
      box(x,y+26,32,4,mint);
    } else if(tile==='R') {
      box(x+8,y+22,16,7,ink); box(x+5,y+8,22,16,edge);
      for(let k=0;k<4;k++) box(x+7+k*5,y+9,2,14,ink);
      box(x+3,y+5,26,5,ink); box(x+3,y+4,26,2,mint);
      box(x+9,y+2,7,6,'#f7eed9'); box(x+15,y+4,7,4,'#c8b697');
    } else if(tile==='S') {
      for(let a=0;a<5;a++) {
        box(x,y+6*a,32,4,'#496675');
        box(x,y+6*a,32,1,mint);
      }
    } else if(tile==='L') {
      for(let a=0;a<2;a++) {
        box(x+1+a*16,y+1,14,29,'#3a625e');
        box(x+1+a*16,y+2,1,27,edge);
        for(let k=0;k<3;k++) box(x+4+a*16,y+4+k*2,8,1,ink);
        box(x+3+a*16,y+13,2,6,gold);
      }
    } else if(tile==='D' || tile==='W' || tile==='H') {
      box(x,y+1,32,14,tile==='W'?edge:'#8e6044');
      box(x+1,y+17,30,12,'#493936');
      box(x+11,y+19,10,2,gold);
      if(tile==='W') {
        box(x+5,y+2,22,10,ink); box(x+14,y,4,7,mint);
      } else if(tile==='H') {
        box(x,y,32,16,'#563c30');box(x+2,y+1,27,11,'#d29a59');box(x+13,y,3,15,ink);
        box(x,y+13,32,3,gold);
      } else {
        for(const [a,color] of [[5,mint],[15,gold],[22,'#84afbb']] as const) {
          box(x+a,y+2,6,9,ink);box(x+a+1,y+5,4,5,color);box(x+a+2,y,2,3,mint);
        }
      }
    } else if(tile==='O') {
      // The stone rim spans both blocked cells. Draw it once, in pixel steps.
      for (const [dy,rx,ry,color] of [[19,30,12,ink],[16,30,12,'#546978'],
        [12,30,12,'#b0c2c3'],[13,27,10,edge],[12,21,8,ink],[14,17,5,'#060f1a']] as const) {
        for (let j=-ry;j<ry;j+=2) {
          const span=2*Math.round(rx*Math.sqrt(1-((j+1)/ry)**2)/2);
          box(x+32-span,y+dy+j,span*2,2,color);
        }
      }
      for (const dx of [13,30,47]) box(x+dx,y+22,2,5,ink);
    } else if(tile==='B') {
      box(x,y+22,32,9,'#466070');
      box(x,y+21,32,3,mint);
      if (row[i-1]==='B' && row[i+1]==='B' && row[i+2]!=='B') {
        box(x+8,y+1,16,16,edge);box(x+10,y,11,14,'#b4c4c5');box(x+5,y+15,22,6,'#8eaaa9');
        box(x+10,y+7,10,2,'#617992');
      }
    } else {
      box(x+2,y+3,28,23,'#80573b');
      box(x+5,y+5,21,17,'#c5b796');
      for(let k=0;k<4;k++) box(x+8,y+8+k*3,10+random(7),1,'#6f6457');
      if(tile==='M') box(x+14,y+24,4,7,edge);
    }
  }));
  if (outside) {
    box(460,243,134,22,ink);
    c.fillStyle=gold;c.font='bold 14px sans-serif';c.fillText('新楼施工 · 绕行',475,259);
    light(400,408,96,'#ffb65366');
    light(688,95,74,'#8cccf642');
    light(384,161,120,'#73afef42');
  } else {
    for(const i of [3,12,21]) {
      box(i*unit+6,27,20,4,'#92acbd');
      light(i*unit+16,34,87,'#80bddd3d');
    }
  }
  if (map.body) {
    const x=map.body.x*unit+16, y=map.body.y*unit+16;
    for(const dy of [-9,8]) box(x-30,y+dy,60,3,'#a07449');
    box(x-22,y-7,45,15,'#594737');
    box(x-19,y-6,11,12,'#211b25');box(x-16,y-4,8,8,'#c79874');
    box(x-8,y-6,14,12,'#373141');box(x-2,y-6,23,12,'#b6c6ca');
    box(x+3,y-5,16,3,'#859da6');
  }
  for(const d of [map.door,...map.exits||[]]) {
    const x=d.x*unit,y=d.y*unit;
    light(x+16,y+16,54,'#9df4de64');
    box(x+1,y+1,30,30,'#32716e');
    for(let i=0;i<3;i++) box(x+5,y+6+i*9,22,2,'#92ddd0');
  }
}
