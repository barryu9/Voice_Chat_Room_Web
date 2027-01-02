import type { CaseMap } from '../../../types/mystery';

// Draw once per scene. Actors, focus markers and voice badges move on a
// separate layer. All furniture has the same footprint as the server tiles.
export function drawInn(canvas: HTMLCanvasElement, room: CaseMap) {
  const u = 24;
  const rows = room.tiles;
  const w = canvas.width = rows[0].length * u;
  const h = canvas.height = rows.length * u;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const c = ctx;
  const rect = (x: number, y: number, a: number, b: number, color: string) => {
    c.fillStyle = color;
    c.fillRect(x, y, a, b);
  };
  function light(x: number, y: number, r: number, color: string) {
    const glow = c.createRadialGradient(x, y, 0, x, y, r);
    glow.addColorStop(0, color);
    glow.addColorStop(1, 'transparent');
    c.fillStyle = glow;
    c.fillRect(x - r, y - r, r * 2, r * 2);
  }
  const outside = room.id === 'yard';
  const hall = room.id === 'lodge';
  const red = hall || room.id === 'west';
  const wood = '#5f3225', ink = '#211b20', gilt = '#dfa759';
  const silk = red ? '#88332a' : '#215353';
  const trim = red ? '#ca6942' : '#86a39a';
  const stone = ['#40494c','#3d4548','#424d50','#364249'];
  const boards = hall ? ['#5d4030','#644331','#704936','#664434'] :
    red ? ['#543a32','#5b3f35','#55332b','#623c2d'] : ['#3f4140','#414546','#474745','#474342'];
  const lights: number[][] = [];
  function timber() {
    rect(0, 0, u, u, '#281b1d');
    rect(2, -3, 20, 25, wood);
    rect(4, -3, 4, 25, '#98502f');
    rect(16, -3, 5, 25, '#402324');
    for (const y of [0, 18]) {
      rect(1, y, 22, 4, ink);
      rect(2, y, 20, 1, gilt);
    }
  }
  function lantern() {
    rect(11, -5, 2, 28, gilt);
    rect(6, 2, 12, 16, ink);
    rect(4, 5, 16, 11, '#972023');
    rect(6, 4, 12, 12, '#f04622');
    rect(9, 5, 6, 10, '#ffb34a');
    for (const y of [5, 10, 15]) rect(5, y, 14, 1, '#ac2524aa');
    rect(10, 17, 4, 5, '#e34829');
  }
  function screen() {
    rect(0, -2, 24, 24, ink);
    rect(1, -1, 22, 21, wood);
    rect(3, 1, 18, 12, outside ? '#385456' : '#af8056');
    for (let i = 5; i < 21; i += 6) rect(i, 1, 2, 12, '#502722');
    for (const y of [4, 9, 16]) rect(2, y, 20, 1, '#5c3022');
    rect(0, -2, 24, 2, '#ab6734');
  }
  function table() {
    rect(1, 5, 22, 17, ink);
    rect(1, 4, 22, 16, wood);
    rect(0, 1, 24, 15, '#402024');
    rect(0, 0, 24, 13, '#915433');
    rect(1, 1, 22, 1, '#d2904c');
    rect(2, 11, 21, 1, '#623023');
    rect(9, 17, 6, 1, gilt);
  }
  function object(k: string, n: number) {
    if (k === '.' || k === '#') return;
    rect(-1, 6, 26, 21, '#110f1c66');
    switch (k) {
      case 'p': return timber();
      case 's': return screen();
      case 't': {
        rect(10, 8, 5, 16, '#3e2823');
        const maple = n % 4 !== 1;
        const shades = maple ? ['#5d2724','#a33524','#c94820','#ec8428'] : ['#163338','#245151','#287064','#538269'];
        for (let j = 0; j < 4; j++) {
          rect(1 + j * 2, 2 - j * 3, 23 - j * 4, 15 - j, shades[j]);
          rect(-3 + j * 2, 6 - j * 4, 15, 7, shades[j]);
          rect(15 - j, 10 - j * 4, 12, 6, shades[j]);
        }
        return;
      }
      case 'w':
        rect(0, 0, 24, 24, '#1a343e');
        rect(0, 0, 23, 23, '#204754');
        rect(n % 11, 6, 10, 1, '#55888c');
        rect(n % 14, 14, 6, 2, '#376772');
        if (n % 4 === 1) rect(6, 10, 4, 2, '#df7432');
        return;
      case 'b':
        rect(0, 0, 24, 22, wood);
        rect(1, 0, 22, 18, silk);
        rect(2, 1, 20, 5, '#eccd92');
        rect(2, 8, 20, 2, trim);
        rect(10, 12, 4, 4, gilt);
        return;
      case 'g':
        rect(1, 1, 22, 2, wood);
        for (const x of [2, 20]) rect(x, 2, 2, 21, '#351d19');
        rect(5, 6, 14, 13, '#9a5025');
        rect(7, 4, 10, 16, gilt);
        rect(5, 7, 14, 9, gilt);
        rect(9, 9, 6, 6, '#854c2b');
        return;
      case 'v':
        rect(5, 3, 14, 20, '#251d25');
        rect(3, 7, 18, 12, '#412726');
        rect(6, 4, 5, 14, '#703f2e');
        rect(4, 1, 16, 4, '#ad3624');
        rect(8, 10, 8, 7, '#b94826');
        rect(11, 11, 2, 4, gilt);
        return;
      case 'c':
        rect(0, -5, 24, 28, ink);
        rect(1, -5, 22, 25, wood);
        rect(1, -5, 22, 2, '#c9803a');
        for (const x of [2, 13]) rect(x, 0, 9, 18, '#874023');
        rect(9, 8, 6, 3, gilt);
        return;
      case 'a':
        table();
        rect(8, -7, 8, 17, ink);
        rect(11, -4, 2, 9, gilt);
        for (const x of [3, 18]) {
          rect(x, 2, 3, 10, '#e84c33');
          rect(x, 0, 3, 4, '#ffe38a');
        }
        return;
      case 'd':
        table();
        if (n % 2) {
          rect(4, 4, 12, 6, '#ddd0a7');
          rect(5, 6, 8, 1, wood);
          rect(18, 4, 4, 6, ink);
        } else {
          rect(5, 3, 7, 7, '#41817a');
          rect(8, 2, 3, 3, '#e3e9bb');
          rect(14, 7, 4, 4, '#efe6c7');
        }
    }
  }
  for (const [y, line] of rows.entries()) {
    for (const [x, k] of [...line].entries()) {
      c.setTransform(1, 0, 0, 1, x * u, y * u);
      const n = ((x + 17) * 101 + (y + 9) * 37 + x * y * 11) % 307;
      rect(0, 0, u, u, outside ? '#2a343b' : '#382621');
      if (outside) {
        rect(1, 1, 23, 23, stone[n % 4]);
        rect(2, 2, 20, 1, '#92adac33');
        if (n % 3 === 0) rect(n % 18, 10, 4, 2, '#bf662e');
      } else {
        for (let j = 0; j < 3; j++) {
          rect(0, 8 * j, 24, 7, boards[(n + j) % 4]);
          rect(n % 16, 8 * j + 2, 7, 1, '#d2af8126');
          if ((n + j) % 3 === 0) rect(0, 8 * j, 1, 8, '#352322');
        }
        if (hall ? x > 12 && x < 16 : y > 6 && y < 9) {
          rect(0, 0, u, u, silk);
          const edge = hall ? x === 13 ? 2 : x === 15 ? 20 : -1 : y === 7 ? 2 : 20;
          if (edge !== -1) rect(hall ? edge : 0, hall ? 0 : edge, hall ? 2 : 24, hall ? 24 : 2, trim);
          rect(10, 10, 5, 5, trim);
          rect(11, 11, 3, 3, silk);
        }
      }
      if (k !== '#') continue;
      if (x % 7 === 0 || !y || y === rows.length - 1) screen(); else timber();
      if ((!y && x % 5 === 2) || (!(x % 28) && (y === 4 || y === 12))) {
        lantern();
        lights.push([x * u + 12, y * u + 11]);
      }
    }
  }
  for (const [y, line] of rows.entries()) {
    for (const [x, k] of [...line].entries()) {
      c.setTransform(1, 0, 0, 1, x * u, y * u);
      object(k, x + 19 * y);
      if (k === 'a') lights.push([x * u + 12, y * u]);
    }
  }
  c.resetTransform();
  if (hall) {
    const seal = room.places.find(p=>p.id==='seal')!;
    const x = seal.x*u, y = (seal.y-1)*u;
    rect(x,y,u,u,ink);
    for (const start of [x+1,x+13]) {
      rect(start,y+1,10,22,'#723324');
      rect(start+2,y+10,6,2,gilt);
    }
    for (let i=0;i<11;i++) rect(x+5+i,y+16-i,4,3,'#edc391');
    const shrine=room.places.find(p=>p.id==='shrine')!;
    for (const offset of [3,10,17]) {
      rect(shrine.x*u+offset,(shrine.y-1)*u+5,5,3,'#e3d7b6');
      rect(shrine.x*u+offset+1,(shrine.y-1)*u+8,3,1,'#ac9472');
    }
  }
  rect(0, 0, w, h, '#0911222e');
  for (const [x, y] of lights) light(x, y, 86, '#ff8c3366');
  for (const door of [room.door, ...(room.exits ?? [])]) {
    const x = door.x * u;
    const y = door.y * u;
    rect(x - 6, y - 6, u + 12, u + 12, '#161f29');
    rect(x - 6, y - 6, u + 12, 2, gilt);
    rect(x - 6, y + u + 4, u + 12, 2, gilt);
    light(x + 12, y + 12, 46, '#96fff941');
    if (!hall && door.to!=='lodge') {
      // L-shaped brass marks show the corridor bends before the other door.
      const sign = door.to==='west' || room.id==='east' ? -1 : 1;
      const bendX=x+(outside ? -sign*2*u : sign*u);
      rect(bendX,y+6,24,13,wood);
      rect(bendX+11,y+8,2,7,gilt);
      rect(bendX+(sign<0?5:11),y+13,8,2,gilt);
      for (let i=0;i<4;i++) rect(bendX+11+sign*(8-i),y+13-i,2,2*i+2,gilt);
    }
  }
}
