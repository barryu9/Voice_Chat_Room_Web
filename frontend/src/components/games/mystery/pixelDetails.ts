import type { CaseMap } from '../../../types/mystery';

// One layer, drawn once per map. Anchor props to the server grid so moving
// a search tile never leaves its illustration in a different corner.
export function details(canvas:HTMLCanvasElement, room:CaseMap) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const c = ctx, w = canvas.width, h = canvas.height, unit = w / room.tiles[0].length;
  const night = room.id === 'yard', lodge = room.id === 'lodge', west = room.id === 'west';
  const ink = '#161722', gold = '#e6ac5d', paper = '#f4db9f', wine = '#862b2c', green = '#27716e';
  function block(x:number,y:number,a:number,b:number,color:string) {
    c.fillStyle = color;
    c.fillRect(x,y,a,b);
  }
  function glow(x:number, y:number, size:number, color:string) {
    const light = c.createRadialGradient(x,y,0,x,y,size);
    light.addColorStop(0,color+'77');
    light.addColorStop(.45,color+'2a');
    light.addColorStop(1,color+'00');
    c.fillStyle = light;
    c.fillRect(x-size,y-size,size*2,size*2);
  }
  function oval(x:number,y:number,rx:number,ry:number,color:string) {
    for (let i=-ry; i<=ry; i++) {
      const half = Math.round(rx * Math.sqrt(1-i*i/(ry*ry)));
      block(x-half,y+i,half*2+1,1,color);
    }
  }
  function leaf(x:number,y:number,tint:string) {
    block(x-3,y,7,2,tint);
    block(x-1,y-2,4,5,tint);
    block(x-4,y+2,3,1,tint);
  }
  function lantern(x:number, i:number) {
    const fill = ['#ff9038','#ed5851','#469e9b'][i];
    block(x-1,-29,2,48,gold);
    block(x-6,-16,12,32,ink);
    block(x-9,-12,18,24,ink);
    if (i===0) {
      block(x-6,-13,12,26,fill);
      block(x-8,-10,16,20,fill);
      oval(x,0,5,5,paper);
      for (const d of [-9,7]) block(x-1,d,3,3,paper);
    } else if (i===1) {
      oval(x,0,11,13,fill);
      for (let j=0;j<5;j++) oval(x+Math.round(5*Math.cos(j*1.257)),Math.round(5*Math.sin(j*1.257)),2,3,paper);
      oval(x,0,2,2,wine);
    } else {
      block(x-10,-13,20,26,ink);
      block(x-9,-12,18,24,fill);
      oval(x,0,6,7,paper);
      oval(x+3,-2,5,6,fill);
    }
    for (const y of [-15,13]) block(x-6,y,12,2,gold);
    block(x-2,17,5,5,fill);
    glow(x,0,33,fill);
  }
  function archway() {
    block(-33,-65,66,54,'#151824c9');
    for (let i=0;i<6;i++) {
      block(-31,-52+i*6,62,6,'#2b4248');
      block(-31,-51+i*6,62,1,'#64848b');
    }
    for (const x of [-36,25]) {
      block(x,-66,12,74,ink);
      block(x+2,-64,8,68,'#933725');
      block(x+2,-64,2,68,'#ca6939');
      for (const y of [-56,-8,0]) block(x,y,12,2,gold);
    }
    block(-42,-63,84,10,ink);
    block(-42,-58,84,2,gold);
    block(-22,-46,44,17,'#16222b');
    block(-22,-46,44,1,gold);
    glow(0,-14,57,'#51cbc4');
  }
  c.save();
  if (unit === 24) {
    // Carved beams and pools of light cast across the floor.
    for (const x of [112,568]) {
      if (!night) {
        for (let j=0; j<100; j++) {
          for (const dx of [-34,-10,14]) block(x+dx+Math.floor(j*.43),24+j,20,1,'#ffc6770d');
        }
      }
      for (let dx=-58;dx<65;dx+=10) {
        block(x+dx,h-35,9,9,ink);
        block(x+dx,h-34,8,3,'#38616a');
        block(x+dx,h-32,3,7,'#253c44');
      }
    }
    if (!night) {
      for (const x of (lodge ? [180,516] : west ? [228] : [468])) {
        block(x-19,109,38,9,ink);
        block(x-28,104,56,6,'#683027');
        block(x-31,103,62,2,gold);
        for (const d of [-22,22]) {
          block(x+d-1,109,2,22,gold);
          block(x+d-6,120,12,15,wine);
          block(x+d-4,120,8,15,'#f16830');
          block(x+d-2,122,4,10,'#ffe697');
          block(x+d,135,1,8,'#db4a23');
          glow(x+d,128,57,'#ff9029');
        }
      }
      if (lodge) {
        for (let y=110;y<369;y+=48) {
          for (let i=-15;i<=15;i++) {
            const x=15-Math.abs(i);
            block(348-x,y+i,2*x+1,1,'#ce6c373b');
            block(348+x,y+i,2,1,'#dba05683');
            block(348-x,y+i,2,1,'#dba05683');
          }
          leaf(348,y,'#e89c59ac');
        }
        for (const x of [36,660]) for (const y of [70,316]) {
          oval(x,y+12,14,5,ink);
          block(x-7,y,14,13,'#af673d');
          block(x-9,y,18,3,gold);
          for (let j=0;j<6;j++) {
            const dx = j%2 ? 1 : -1;
            block(x+dx*(j+1),y-8-j*2,2,9+j*2,'#5d8750');
            for (let i=0;i<3;i++) leaf(x+dx*(j*2+i),y-8-2*j-i,['#285657','#3d8062','#82a65b'][i]);
          }
        }
      }
    } else {
      for (const [x,y] of [[168,168],[432,192]]) {
        for (let i=0;i<16;i++) {
          const a=x+7+(i*7)%54, b=y+6+(i*19)%84;
          if (i%4===1) {
            oval(a,b,7,4,green);
            block(a-5,b-2,8,1,'#73a487');
            if (i<9) leaf(a,b-2,'#efb088');
          } else {
            oval(a,b,7,3,'#78c5b555');
            oval(a,b,6,2,'#1c4050');
          }
        }
        glow(x+36,y+43,76,'#319a9d');
      }
      for (let i=0;i<160;i++) {
        const x=27+i*127%632, y=33+i*197%334;
        if (i%6===0) leaf(x,y,i%12 ? '#d87532' : '#a5422c');
        else block(x,y,1,6,'#b5ded638');
      }
    }
    for (const door of [room.door,...(room.exits ?? [])]) {
      c.save();
      c.translate((door.x+.5)*unit,(door.y+.5)*unit);
      c.rotate(door.x<4 ? -Math.PI/2 : door.x>24 ? Math.PI/2 : door.y>10 ? Math.PI : 0);
      archway();
      c.restore();
    }
  }
  for (const p of room.places) {
    c.save();
    c.translate((p.x+.5)*unit,(p.y-.5)*unit);
    switch (p.id) {
      case 'shrine': case 'altar':
        for (const x of [-16,15]) {
          block(x,-11,3,20,wine);
          oval(x+1,-14,2,4,'#ffca70');
          block(x,-14,2,4,'#fff5c4');
          glow(x,-12,38,'#ff8234');
        }
        break;
      case 'gong':
        block(-25,-23,50,4,ink);
        block(-29,-25,58,3,gold);
        for (const x of [-21,18]) block(x,-20,4,34,'#923b20');
        for (let i=0;i<4;i++) oval(0,-3,16-i*4,16-i*4,[ink,gold,'#b36326',paper][i]);
        for (const x of [26,33,40]) {
          block(x,-17,1,13,gold);
          block(x-2,-7,5,11,'#e4a75f');
          block(x,-5,1,6,wine);
        }
        glow(0,-5,40,'#ff9b54');
        break;
      case 'seal':
        for (let i=-12;i<=12;i++) {
          block(i,i-2,2,6,paper);
          block(i,-i-2,2,6,paper);
        }
        block(-3,-3,7,7,wine);
        break;
      case 'lamp':
        block(-39,-28,78,5,ink);
        block(-39,-26,78,1,gold);
        for (const i of [0,1,2]) lantern(24*i-24,i);
        break;
      case 'books': case 'scroll': case 'map':
        block(-19,-12,39,19,ink);
        block(-18,-11,37,17,paper);
        if (p.id==='map') {
          for (let i=0;i<27;i++) block(i-14,Math.floor(Math.sin(i*.35)*5)-3,2,2,wine);
          for (const x of [-14,1,13]) block(x,-7,4,4,green);
        } else {
          for (let i=-13;i<16;i+=5) block(i,-9,2,12,'#623e29');
          if (p.id==='books') block(-20,-15,16,22,'#316077');
          block(9,0,5,5,wine);
        }
        for (const x of [-20,18]) block(x,-14,3,23,gold);
        break;
      case 'loom': case 'apron': case 'wardrobe':
        block(-23,-20,46,3,gold);
        for (const i of [0,1,2]) {
          const x=-17+i*12;
          block(x,-17,11,26,[green,wine,'#ca7640'][i]);
          block(x+1,-15,2,24,'#ffffd740');
          block(x,3,11,2,gold);
        }
        break;
      case 'palm':
        for (let i=0;i<5;i++) block(-7+i*3,-20+i%3*4,2,14,gold);
        block(-9,-8,18,5,'#e16a30');
        break;
      case 'ink':
        oval(0,-14,14,15,gold);
        oval(0,-14,12,13,green);
        oval(-3,-17,7,7,'#7bb6ac');
        break;
      case 'blade': case 'sabre':
        block(-10,-9,62,13,ink);
        block(-7,-3,51,4,'#b2d8cc');
        block(0,-8,3,12,gold);
        block(-8,-4,8,5,wine);
        break;
      case 'medicine': case 'drawer':
        for (const x of [-8,4]) for (const y of [-10,0]) {
          block(x,y,10,9,green);
          block(x+3,y+4,4,2,gold);
        }
        break;
      case 'kitchen':
        block(-10,-13,40,24,ink);
        for (let i=0;i<5;i++) {
          block(-6+i*7,-4-i%2*4,6,12+i%2*4,'#dc4d22');
          block(-4+i*7,0,3,8,paper);
        }
        glow(10,5,54,'#ff7e22');
        break;
      case 'cage':
        block(-12,-14,24,24,ink);
        oval(0,1,7,5,paper);
        oval(5,-4,3,4,'#fcf9e1');
        for(let x=-12;x<=12;x+=6) block(x,-16,1,28,gold);
        block(-14,-18,29,4,'#ae6633');
        break;
      case 'well': case 'laundry':
        oval(0,-2,32,16,'#32343c');
        oval(0,-6,32,15,'#b4a080');
        oval(0,-6,26,11,ink);
        oval(0,-4,24,8,'#286276');
        block(-9,-7,24,2,'#5899a3');
        if (p.id==='well') {
          for (const x of [-26,22]) block(x,-37,5,33,'#743629');
          block(-31,-36,62,5,'#ac6441');
          block(-3,-32,2,30,gold);
        } else block(9,-5,14,15,green);
        break;
      case 'privy':
        // The eaves run along the back wall. Leave the open threshold and approach visible.
        block(-70,-62,60,72,'#322720');
        for (let i=0;i<9;i++) {
          block(-69,-61+i*8,58,7,i%2 ? '#604035' : '#54362f');
          block(-67,-60+i*8,53,1,'#86513d');
        }
        block(-77,-68,90,10,ink);
        for (let x=-76;x<12;x+=8) {
          block(x,-68,7,8,'#305155');
          block(x,-68,2,8,'#689297');
        }
        block(-70,10,82,3,ink);
        block(-68,10,77,1,gold);
        glow(-40,-29,43,'#e18e49');
        break;
      case 'pit': case 'mud':
        block(-13,-9,28,18,p.id==='pit' ? ink : '#b9b592');
        if (p.id==='pit') for(let i=-11;i<14;i+=5) block(i,-9,2,18,'#78858a');
        else for(const x of [-6,4]) oval(x,x/2,3,5,'#68634f');
        break;
      case 'stele':
        block(-16,-20,32,31,'#536069');
        block(-12,-23,24,32,'#859598');
        block(-20,9,40,5,'#38404b');
        for(let j=0;j<4;j++) block(-2,j*7-18,5,4,'#364249');
        break;
      case 'tree':
        for(let j=0;j<48;j++) leaf((j*31)%76-19,(j*11)%40-20,['#b94729','#eb7425','#f8a32b'][j%3]);
        break;
      case 'safelight':
        block(12,-17,19,32,ink);
        block(14,-14,15,24,'#ec373a');
        block(17,-10,8,16,'#ff9d65');
        glow(20,0,76,'#ff3737');
        break;
      case 'desk':
        block(-13,-11,24,16,ink);
        oval(0,-5,5,5,gold);
        oval(0,-5,3,3,ink);
        block(-15,-15,29,5,'#364149');
        for (const x of [-15,9]) block(x,-14,6,8,ink);
        glow(6,-11,40,'#ffc474');
        break;
    }
    c.restore();
  }
  if (room.body) {
    // Clothed figure on the floor. This is scenery, never an obstacle or a search slot.
    c.translate((room.body.x+.5)*unit,(room.body.y+.5)*unit);
    c.scale(unit/24,unit/24);
    const coat = night ? '#668798' : '#977969';
    glow(0,0,33,'#efb877');
    oval(0,3,22,7,'#100f1ec7');
    block(-11,-6,14,12,ink);
    block(3,-4,15,8,ink);
    block(5,-3,14,2,'#565563');
    block(5,2,12,2,'#48475c');
    block(16,-6,4,5,ink);
    block(15,2,4,5,ink);
    block(-10,-5,14,10,coat);
    block(-8,-4,9,2,'#e8cfa4');
    block(-10,2,12,3,'#44505a');
    block(1,-5,2,10,ink);
    block(1,-1,2,2,gold);
    block(-10,5,6,3,coat);
    block(-4,6,4,3,'#d6ae84');
    block(-9,-8,9,3,coat);
    block(0,-8,3,3,'#d6ae84');
    block(-19,-4,9,9,ink);
    block(-18,-6,6,3,ink);
    block(-17,-3,6,6,'#ddb68f');
    block(-18,2,5,2,ink);
    block(-15,-2,1,3,'#714740');
    if (night) block(-20,3,4,4,ink);
  }
  c.restore();
}
