// A padded inventory thumbnail can have four transparent corners and still
// show a solid rectangle on the painting. Test the visible bounds of each cell.
export function checkCutout({data,width,height}, label) {
  let left=width, right=-1, top=height, bottom=-1, count=0;
  for (let y=0;y<height;y++) for (let x=0;x<width;x++) {
    if (data[4*(y*width+x)+3]<128) continue;
    left=Math.min(left,x);
    right=Math.max(right,x);
    top=Math.min(top,y);
    bottom=Math.max(bottom,y);
    count++;
  }
  if (!count) throw Error(label+' 没有可见物件');
  const area=(right-left+1)*(bottom-top+1);
  if (count/area>.97) throw Error(label+' 像是带底色的矩形图块，请核对物件轮廓和透明通道');
}

const grids = {
  'inspect-details.webp':3, 'inspect-props.webp':4, 'inspect-clockwork.webp':2,
  'inspect-wristwatch.webp':1, 'item-hospital-letter.webp':1,
};

export function checkSceneSheet(file,image) {
  const columns=grids[file];
  if (!columns) return;
  const w=image.naturalWidth/columns, h=image.naturalHeight/columns;
  if (!Number.isInteger(w) || !Number.isInteger(h) || (columns>1 && w!==h)) {
    throw Error(file+' 图集切格尺寸不对');
  }
  const cell=document.createElement('canvas');
  cell.width=w;
  cell.height=h;
  const ctx=cell.getContext('2d',{willReadFrequently:true});
  for (let y=0;y<columns;y++) for (let x=0;x<columns;x++) {
    ctx.clearRect(0,0,w,h);
    ctx.drawImage(image,x*w,y*h,w,h,0,0,w,h);
    checkCutout(ctx.getImageData(0,0,w,h),file+' 第'+(y+1)+'行第'+(x+1)+'列');
  }
}
