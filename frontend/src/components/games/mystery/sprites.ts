import type { Figure } from '../../../types/mystery';

// 16 by 24 character cells. Hair, jacket, trim, shadow, and face.
const palette: Record<string, string[]> = {
  "liChuan": ["#382519","#292935","#faf8e9","#151524","#f3b994"],
  "wangMian": ["#231f29","#738cac","#b6dbfa","#2a3951","#ffd9b5"],
  "zhaoYue": ["#301e17","#474557","#c0b8ae","#242735","#e5ae84"],
  "linXia": ["#38212d","#ffe6c7","#fff8ef","#a95666","#ffdec4"],
  "haoNing": ["#241a20","#dfa572","#aa3646","#763433","#ffd6bc"],
  brother: ['#311e1c','#b76323','#ffd776','#653223','#eba97a'],
  hostess: ['#261725','#cb303e','#ffe29c','#7a1431','#ffdab7'],
  porter: ['#252031','#528abd','#bddcf4','#213a58','#de996e'],
  fighter: ['#121923','#15958a','#a7fddb','#15424a','#ffce9b'],
  projection: ['#282537','#323c66','#ea3f36','#181f38','#ffcca1'],
  press: ['#382533','#547ea2','#ece7cb','#273c60','#ffd4a8'],
  tickets: ['#362437','#c83d3a','#ffe097','#7d273a','#ffdaac'],
  repair: ['#67332c','#323c66','#ffedc0','#181f38','#e3a076'],
  singer: ['#513052','#915093','#ffe4aa','#452153','#ffdbb0'],
  keeper: ['#bab6a9','#386a65','#eab671','#18323b','#eeaf87'],
};

const sprite = [
  '     ######     ',
  '   ##hhhhhh##   ',
  '  #hhhhhhhhhh#  ',
  ' #hhhHHHhhhhhh# ',
  ' #hhHhhhhhhhhh# ',
  ' #hhhhhhffhhfh# ',
  ' #hhffhffffhfh# ',
  ' #hffffffffffh# ',
  ' #hff##ff##ffh# ',
  ' #fpf##ff##fpf# ',
  ' #fpffffffffpf# ',
  '  #ffppppppff#  ',
  '   ##ffffff##   ',
  '    #daaadd#    ',
  '   #cddaadcc#   ',
  '  #cccdadcccc#  ',
  '  #dccdadcccd#  ',
  '  #dcccdacccd#  ',
  '  #ffdcdacddf#  ',
  '   ##ddddd##    ',
  '    #ddd#dd#    ',
  '    #dd##dd#    ',
  '   #hhh##hhh#   ',
  '   ####  ####   ',
];

// Right-facing profile. Mirror the full silhouette for a left turn.
const profile = [
  '     ######     ',
  '   ##hhhhhh##   ',
  '  #hhhhhhhhhh#  ',
  ' #hhhhhhHHhhhh# ',
  ' #hhhhhhhhhhfh# ',
  ' #hhhhhhhfffff# ',
  ' #hhhhhhffffff# ',
  ' #hhhhhfpf##ff# ',
  ' #hhhhhfff##fff#',
  ' #hhhhhfff##ff# ',
  '  #hhhhfffpfff# ',
  '   #hhhffffff#  ',
  '    ##dffff##   ',
  '    #ddccaa#    ',
  '    #cccccca#   ',
  '    #dccdcca#   ',
  '    #dccdcca#   ',
  '    #dccdcca#   ',
  '    #dffddda#   ',
  '    #dddddcd#   ',
  '     #dd#dd#    ',
  '     #dd#dd#    ',
  '     #hh#hhh#   ',
  '     ########   ',
];

export function drawFigure(canvas: HTMLCanvasElement, who: string, { face, step }: Figure) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const [h, c, a, d, f] = palette[who] ?? palette.projection;
  const colors: Record<string, string> = { h, c, a, d, f, streak:'#aa774d', H: '#ffffff47', '#': '#181322', p: '#d87f63' };
  function paint(x: number, y: number, w: number, height: number, k: string) {
    if (who==='haoNing') {
      const end=Math.min(15,x+w);
      x=Math.max(1,x);
      w=end-x;
      if (w<=0) return;
    }
    ctx!.fillStyle = colors[k];
    ctx!.fillRect(x, y, w, height);
  }
  ctx.clearRect(0, 0, 16, 24);
  if (face === 'left' || face === 'right') {
    ctx.save();
    if (face === 'left') { ctx.translate(16,0); ctx.scale(-1,1); }
    const stride = step === 0 ? 0 : step % 2 ? 1 : -1;
    profile.forEach((row,y)=>[...row].forEach((k,x)=>{
      if (k === ' ') return;
      const leg = y<20 ? 0 : x<8 ? -stride : stride;
      const shift = y >= 20 ? leg * (y >= 22 ? 2 : 1) : 0;
      if (k==='H') paint(x,y,1,1,'h');
      paint(x+shift,y-(leg<0 && y>=22 ? 1 : 0),1,1,k);
    }));
    if (['brother','fighter','hostess'].includes(who)) {
      paint(3,0,6,3,'h'); paint(3,2,6,1,'a');
      if (who==='brother') { paint(10,11,4,2,'h'); paint(10,13,2,1,'h'); }
      else { paint(1,7,3,11,'h'); paint(2,2,3,2,'c'); }
    }
    if (who==='porter' || who==='tickets') {
      paint(2,1,12,3,'c'); paint(2,3,12,1,'a');
      if (who==='tickets') paint(8,4,8,1,'d');
      else paint(1,4,2,5,'c');
    }
    if (who==='projection' || who==='repair') {
      ctx.fillStyle='#e4e4db';
      for (const y of [14,16]) ctx.fillRect(5,y,4,1);
      if (who==='projection') paint(9,13,3,3,'a');
    }
    if (who==='singer') { paint(1,8,3,10,'h'); paint(6,9,1,2,'a'); }
    if (who==='press' || who==='keeper') {
      paint(7,7,8,1,'#'); paint(10,8,4,3,'#'); paint(11,8,2,2,'a');
      if (who==='keeper') paint(10,11,4,1,'h');
    }
    if (who==='wangMian') { paint(1,12,5,7,'d'); paint(8,7,7,1,'#'); paint(14,8,1,2,'a'); }
    if (who==='liChuan') { paint(9,2,1,2,'streak'); paint(10,1,1,1,'streak'); paint(2,15,5,4,'#'); paint(7,14,2,4,'a'); }
    if (who==='linXia') { paint(1,7,5,11,'h'); paint(11,15,3,4,'a'); }
    if (who==='haoNing') { paint(2,1,6,3,'h'); paint(1,3,3,8,'h'); paint(2,4,1,4,'H'); }
    if (who==='zhaoYue') { paint(2,10,5,5,'c'); paint(2,13,5,1,'d'); }
    ctx.restore();
    return;
  }
  const reverse = face === 'up';
  sprite.forEach((row, y) => [...row].forEach((k, x) => {
    if (k === ' ') return;
    if (reverse && y >= 5 && y <= 12 && x > 1 && x < 14) k = 'h';
    if (y > 13 && y < 19 && reverse && x > 5 && x < 10) k = 'c';
    if (k === 'H') paint(x, y, 1, 1, 'h');
    const foot = y >= 20 && (step % 2 ? x < 8 : x >= 8);
    paint(x, y - (foot && step ? 1 : 0), 1, 1, k);
  }));
  if (['brother','hostess','porter','fighter'].includes(who)) {
    paint(3, 18, 10, 1, 'd');
    paint(4, 19, 8, 2, 'c');
    paint(5, 20, 6, 1, 'a');
    if (who === 'porter') {
      paint(1, 3, 14, 3, 'd');
      paint(2, 4, 12, 1, 'c');
      paint(0, 5, 2, 4, 'c');
    } else {
      paint(5, 0, 6, 3, 'h');
      paint(5, 2, 6, 1, 'a');
    }
    if (who === 'brother' && !reverse) {
      paint(4, 11, 8, 2, 'h');
      paint(6, 13, 4, 1, 'h');
    }
    if (who === 'hostess' || who === 'fighter') {
      paint(1, 9, 2, 9, 'h');
      paint(13, 9, 2, 9, 'h');
      paint(10, 2, 5, 1, 'a');
      paint(12, 1, 2, 3, 'c');
      if (who === 'fighter') paint(14, 4, 2, 12, 'h');
    }
  }
  if (who === 'projection' || who === 'repair') {
    for (const x of [2,12]) {
      ctx!.fillStyle = '#e4e4db';
      ctx!.fillRect(x,14,2,1);
      ctx!.fillRect(x,16,2,1);
    }
  }
  if (who === 'projection') {
    paint(3, 13, 10, 2, 'a');
    paint(4, 15, 2, 3, 'a');
  }
  if (who === 'tickets') {
    paint(2, 1, 12, 3, 'c');
    paint(3, 0, 10, 1, 'c');
    paint(2, 3, 12, 1, 'a');
    paint(1, 4, 14, 1, 'd');
  }
  if (who === 'singer') {
    paint(1, 10, 2, 7, 'h');
    paint(13, 10, 2, 7, 'h');
    paint(11, 4, 5, 1, 'c');
    paint(13, 2, 1, 5, 'c');
    paint(13, 4, 1, 1, 'a');
    paint(3, 18, 10, 3, 'c');
  }
  if (who === 'repair') {
    for (let x = 4; x < 13; x += 3) paint(x, 0, 2, 2, 'h');
    if (!reverse) paint(6, 12, 4, 1, 'h');
  }
  if (who==='wangMian') {
    if (reverse) { paint(4,13,8,7,'d'); paint(5,16,6,1,'a'); }
    else { paint(2,7,12,1,'#'); paint(3,8,1,2,'#'); paint(12,8,1,2,'#'); paint(10,8,2,1,'a'); }
  }
  if (who==='liChuan') {
    paint(10,2,1,2,'streak'); paint(9,1,1,1,'streak'); paint(3,14,2,4,'a'); paint(11,14,2,4,'a');
    for (let k=0;k<6;k++) paint(reverse ? 4+k : 10-k,13+k,2,1,'h');
  }
  if (who==='linXia') { paint(1,8,2,9,'h'); paint(13,8,2,8,'h'); if(reverse) { paint(3,8,10,8,'h'); paint(5,16,6,2,'h'); } }
  if (who==='haoNing') {
    paint(6,0,5,2,'h');
    if (reverse) { paint(6,2,5,12,'h'); paint(7,14,3,2,'h'); paint(7,4,1,7,'H'); }
  }
  if (who==='zhaoYue') { paint(3,12,2,3,'c'); paint(11,12,2,3,'c'); if(reverse)paint(5,12,6,3,'c'); }
  if (reverse) return;
  if (who === 'press' || who === 'keeper') {
    paint(3, 7, 10, 1, '#');
    for (const x of [3, 9]) {
      paint(x, 8, 4, 3, '#');
      paint(x + 1, 8, 2, 2, 'a');
    }
    if (who === 'keeper') paint(5, 11, 6, 2, 'h');
  }
}
