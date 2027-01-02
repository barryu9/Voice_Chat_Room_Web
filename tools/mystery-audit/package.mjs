import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { root } from './read.mjs';
import { digest, listFiles, verifyFiles } from './verify.mjs';

const name='mystery-audit';
const staging=join(root,'local-audio-review');
const hashes=dir=>listFiles(dir).map(file=>digest(readFileSync(join(dir,file)))+'  '+file).join('\n')+'\n';

const kit='mystery-author-kit';
const writing=['standard.md','template.md','review.md','rules.md','example.md','lessons.md','playtest.md'];

function pack(tmp,folder) {
  const dir=join(tmp,folder);
  const archive=join(tmp,folder+'.zip');
  writeFileSync(join(dir,'SHA256SUMS.txt'),hashes(dir),{flag:'wx'});
  const links=verifyFiles(dir);
  const check=join(tmp,'verify');
  mkdirSync(check,{recursive:true});
  const options={cwd:tmp,windowsHide:true};
  if(process.platform==='win32') {
    execFileSync('tar.exe',['--format=zip','-cf',archive,folder],options);
    execFileSync('tar.exe',['-xf',archive],{...options,cwd:check});
  } else {
    execFileSync('zip',['-q','-r',archive,folder],options);
    execFileSync('unzip',['-q',archive],{cwd:check});
  }
  assert.equal(hashes(join(check,folder)),hashes(dir),'压缩包和本地文件不一致');
  console.log(folder+'.zip · '+listFiles(dir).length+' 个文件，'+links+' 处链接和图片引用通过检查。已解压核对全部文件。');
}

// Only publish a freshly built package. Handwritten notes or abandoned art in an
// older output folder are never included in the ZIP or removed from the workspace.
export async function publish(write) {
  mkdirSync(staging,{recursive:true});
  const tmp=mkdtempSync(join(staging,'export-'));
  const dir=join(tmp,name);
  try {
    mkdirSync(dir);
    await write(dir);
    const authors=join(tmp,kit);
    mkdirSync(authors);
    for(const file of writing) copyFileSync(join(dir,file),join(authors,file));
    writeFileSync(join(authors,'README.md'),[
      '# 剧本杀作者资料 · v1.1',
      '开新本前可先看[两部剧本的创作复盘](lessons.md)，了解以前哪些地方让玩家猜不下去，哪些美术问题得看整张图才能发现。含局部剧透。',
      '邀请新玩家试玩时，请单独发[空白试玩单](playtest.md)，把作者和审稿人用的资料留在自己手里。',
      '**可以只交文字。** 进入制作前，写清每项必要素材怎么生成、何时出现、操作后怎么变化，以及怎样算做对了。无需提供图片、录音或程序。',
      '1. 先看[创作规范](standard.md)，了解初稿和可制作稿分别要写到什么程度。\n2. 参考[《末班车》纯文字示例](example.md)，复制[空白模板](template.md)另存为自己的稿子。\n3. 不确定玩家能做什么时查[共用规则](rules.md)。交稿前按[自查表](review.md)走一遍。',
      '规范和自查表用到了两部现有剧本的局部线索。这个包不含完整剧情、角色私密读本、美术原件或对局回放。请保留原始压缩包，重新导出时同名文件会更新。',
    ].join('\n\n')+'\n');
    pack(tmp,kit);
    pack(tmp,name);
    for(const file of listFiles(dir)) {
      const dest=join(root,name,file);
      mkdirSync(dirname(dest),{recursive:true});
      copyFileSync(join(dir,file),dest);
    }
    for (const folder of [kit,name]) renameSync(join(tmp,folder+'.zip'),join(root,folder+'.zip'));
  } finally {
    if(dirname(resolve(tmp))===resolve(staging) && tmp.startsWith(join(staging,'export-'))) {
      rmSync(tmp,{recursive:true,force:true});
    }
  }
}
