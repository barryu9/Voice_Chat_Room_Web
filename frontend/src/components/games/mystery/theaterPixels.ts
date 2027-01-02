import type { CaseMap } from '../../../types/mystery';

// One atlas unit is a 32 px theatre tile. The same grid drives the
// scenery, movement checks on the server, pathfinding and hit testing.
const U = 32;
const ink = '#100f1e', dark = '#211826', gold = '#d49850', light = '#ffda8e';
const spruce = '#264546', velvet = '#8e3042', red = '#c0534e';
function painter(ctx: CanvasRenderingContext2D) {
  return (x: number, y: number, w: number, h: number, color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  };
}

export function drawRoom(canvas: HTMLCanvasElement, room: CaseMap) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const box = painter(ctx);
  const tiles = room.tiles, w = tiles[0].length * U, h = tiles.length * U;
  canvas.width = w;
  canvas.height = h;
  const hall = room.id === 'hall';
  function glow(x: number, y: number, r: number, color = '#ffae40') {
    const gradient = ctx!.createRadialGradient(x, y, 0, x, y, r);
    gradient.addColorStop(0, color + '80');
    gradient.addColorStop(.42, color + '23');
    gradient.addColorStop(1, color + '00');
    ctx!.fillStyle = gradient;
    ctx!.fillRect(x - r, y - r, r * 2, r * 2);
  }
  function bulb(x: number, y: number) {
    box(x - 6, y - 5, 12, 12, '#663b2a');
    box(x - 3, y - 8, 6, 18, gold);
    box(x - 4, y - 5, 8, 10, '#fff1ae');
    box(x - 2, y - 7, 4, 14, '#fffbda');
    glow(x, y, 56);
  }
  function diamond(x: number, y: number, size: number, color: string) {
    for (let i = -size; i <= size; i++) {
      const d = size - Math.abs(i);
      box(x - d, y + i, d * 2 + 1, 1, color);
    }
  }
  function drape(x: number, y: number, height: number) {
    box(x, y, U, height, '#45192e');
    for (let i = 0; i < 4; i++) {
      box(x + 8 * i, y, 6, height - 3, velvet);
      box(x + 8 * i, y, 2, height - 5, red);
    }
    box(x, y + height - 6, U, 2, gold);
    box(x, y + height - 2, U, 2, dark);
  }
  function chair(x: number, y: number) {
    box(x + 1, y + 4, 30, 30, '#140f1dc0');
    box(x + 2, y + 2, 28, 26, '#511e32');
    box(x + 4, y, 24, 26, velvet);
    box(x + 5, y, 22, 2, '#e7795e');
    box(x + 6, y + 4, 20, 9, '#ad3947');
    box(x + 5, y + 14, 22, 3, '#511c30');
    box(x + 5, y + 17, 22, 5, red);
    for (const dx of [1, 27]) {
      box(x + dx, y + 12, 4, 16, '#784031');
      box(x + dx, y + 12, 4, 4, gold);
    }
  }
  function wall(x: number, y: number) {
    box(x, y, U, U, ink);
    box(x + 2, y, U - 4, U - 2, '#30303a');
    box(x + 5, y, U - 10, U - 5, '#503336');
    box(x + 7, y + 1, U - 14, U - 9, '#2f2832');
    box(x + 1, y + 25, U - 2, 2, '#976046');
    box(x + 2, y + 28, U - 4, 2, '#53322c');
  }
  function counter(x: number, y: number) {
    box(x, y + 3, U, 31, '#120e20cc');
    box(x, y, U, 28, '#582f32');
    box(x + 2, y + 14, U - 4, 11, '#995037');
    box(x + 5, y + 16, U - 10, 7, '#603231');
    box(x, y, U, 11, '#aa6344');
    box(x, y, U, 2, gold);
    box(x, y + 9, U, 2, '#f6bc69');
  }
  function clock(x: number, y: number) {
    for (const [d, c] of [[12, dark], [11, gold], [9, '#fce6aa']] as const) {
      box(x - d, y - d + 4, d * 2, d * 2 - 8, c);
      box(x - d + 4, y - d, d * 2 - 8, d * 2, c);
      box(x - d + 2, y - d + 2, d * 2 - 4, d * 2 - 4, c);
    }
    box(x - 6, y, 7, 2, ink);
    box(x, y - 6, 2, 8, ink);
  }
  box(0, 0, w, h, ink);
  for (let j = 1; j < tiles.length - 1; j++) for (let i = 1; i < tiles[j].length - 1; i++) {
    const x = i * U, y = j * U;
    const shade = (i + j) % 2;
    box(x, y, U, U, hall ? '#342330' : '#182933');
    box(x, y, U - 1, U - 1, hall ? shade ? '#53353a' : '#452e36' : shade ? '#305155' : '#28464e');
    box(x, y, U - 2, 1, '#ffffff14');
    box(x + 1, y, 1, U - 1, '#ffffff0b');
    diamond(x, y, 3, '#171e2b');
    diamond(x, y, 1, '#7e735b');
    if ((i * 7 + j * 5) % 3 === 1) box(x + 3, y + 6, 11, 1, '#ffffff0d');
    if ((i >= 9 && i <= 11) || (j >= 5 && j <= 7)) {
      box(x, y, U, U, shade ? '#78263a' : '#742337');
      diamond(x + 16, y + 16, 12, '#882d3e');
      diamond(x + 16, y + 16, 10, '#712334');
      diamond(x + 16, y + 16, 3, '#9d4642');
      for (const d of [0, 4, 8]) {
        const line = d === 0 ? '#361725' : d === 4 ? '#d48d49' : '#ad5240';
        if (j < 5 || j > 7) {
          if (i === 9) box(x + d, y, 2, U, line);
          if (i === 11) box(x + 30 - d, y, 2, U, line);
        }
        if (i < 9 || i > 11) {
          if (j === 5) box(x, y + d, U, 2, line);
          if (j === 7) box(x, y + 30 - d, U, 2, line);
        }
      }
    }
  }
  for (let j = 0; j < tiles.length; j++) for (let i = 0; i < tiles[j].length; i++) {
    const x = i * U, y = j * U, tile = tiles[j][i];
    if (tile === '#') wall(x, y);
    if (tile === 'r' || tile === 'b') chair(x, y);
    if (tile === 'g' || tile === 'w' || tile === 'c' || tile === 'l' || tile === 'd') counter(x, y);
    if (tile === 'L' || tile === 'D' || tile === 'P') {
      counter(x, y);
      box(x + 1, y - 20, U - 2, 31, dark);
      for (let k = 0; k < 2; k++) {
        box(x + k * 14 + 3, y - 17, 12, 26, tile === 'L' ? '#407075' : '#835044');
        for (let m = 0; m < 3; m++) {
          box(x + k * 14 + 4, y - 15 + 8 * m, 10, 6, tile === 'L' ? spruce : '#4d3331');
          box(x + k * 14 + 8, y - 13 + 8 * m, 3, 2, gold);
        }
      }
    }
    if (tile === 'A' || tile === 'E') drape(x, 10, 54);
    if (tile === 'T') {
      for (let k = 0; k < 8; k++) {
        box(x, 8 + k * 7, U, 7, '#332734');
        box(x, 8 + k * 7, U, 3, '#927268');
        if (i === 15 || i === 19) box(x + 10, 8 + k * 7, 7, 7, gold);
      }
    }
  }
  if (hall) {
    box(224, 4, 224, 62, '#100e1e');
    box(227, 7, 218, 54, gold);
    box(229, 9, 214, 50, '#f0e9cc');
    box(232, 11, 208, 44, '#fff7d8');
    // A film still with a small coastal lighthouse on the screen.
    for (let i=0;i<8;i++) {
      box(232,39+i*2,208,2,i%2 ? '#9aa598' : '#879b91');
      for (let j=0;j<6;j++) box(234+32*j+(i*j*3)%19,39+i*2,11,1,'#dbcda5');
      box(356+i,40-i,74-i*7,1,'#596e70');
    }
    box(372,20,7,18,'#f5dfb0');
    box(370,17,11,5,ink);
    box(372,18,7,3,light);
    box(372,29,7,4,red);
    for (let i=0;i<100;i++) box(370-i,19-Math.floor(i/15),1,2+Math.floor(i/7),'#fff3ac');
    glow(w / 2, 38, 148, '#fffac5');
    drape(210, 1, 62);
    drape(430, 1, 62);
    // Rear projection booth, facing the north screen. Its side window
    // looks diagonally across the auditorium to the turnstile.
    ctx!.save();
    ctx!.translate(7 * U + U/2 - 112, 11 * U - 8);
    box(95, 25, 36, 25, ink);
    box(108, 48, 8, 10, dark);
    box(99, 29, 27, 11, '#49646a');
    box(109, 21, 8, 8, gold);
    for (const x of [100, 123]) {
      box(x - 9, 5, 18, 21, ink);
      box(x - 11, 8, 22, 15, ink);
      box(x - 9, 10, 18, 10, '#839497');
      box(x - 6, 7, 12, 16, '#839497');
      box(x - 2, 12, 5, 5, ink);
    }
    glow(112, 13, 34);
    ctx!.restore();
    box(518, 316, 82, 15, '#b89978');
    box(522, 318, 74, 10, '#522431');
    box(547, 319, 17, 8, '#e5c699');
    box(292, h - 32, 88, 32, dark);
    for (let y = h - 30; y < h; y += 6) box(292, y, 88, 3, '#815940');
  } else {
    box(292, 14, 88, 52, dark);
    for (const x of [297, 337]) {
      box(x, 17, 38, 46, gold);
      box(x + 2, 19, 34, 44, '#214445');
      box(x + 6, 22, 26, 22, '#608381');
      box(x + 8, 23, 22, 19, '#31595d');
      box(x + 16, 22, 4, 22, '#be935a');
      box(x + 6, 48, 26, 10, '#182735');
    }
    box(284, 3, 104, 12, '#963f2d');
    for (let x = 287; x < 387; x += 8) box(x, 6, 4, 5, light);
    glow(336, 12, 70);
    for (let x = 68; x < 159; x += 12) box(x, 314, 3, 17, light);
    box(66, 310, 92, 5, velvet);
    box(97, 317, 30, 14, dark);
    box(99, 318, 26, 10, '#d19f60');
    clock(400, 60);
    glow(400,60,48);
    for (let x=70;x<160;x+=29) {
      box(x,35,27,39,ink);
      box(x+1,36,25,37,gold);
      box(x+2,37,23,35,x===99 ? velvet : spruce);
      diamond(x+13,50,9,'#d98659');
      diamond(x+13,51,6,dark);
      box(x+4,64,18,2,light);
      box(x+8,67,10,1,light);
    }
    glow(113,50,68);
  }
  box(0, 0, w, 3, gold);
  box(0, h - 4, w, 2, gold);
  for (const x of [15, w - 17]) for (const y of [54, 166, 276, 366]) bulb(x, y);
  for (const x of [208, 464]) for (const y of hall ? [46, 310] : [45, 397]) bulb(x, y);
}
