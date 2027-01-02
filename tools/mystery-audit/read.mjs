import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import catalog from '../../backend/src/games/catalog.js';
import inn from '../../backend/src/games/mystery/inn.js';
import campus from '../../backend/src/games/mystery/campus.js';
import rain from '../../backend/src/games/mystery/rain.js';

export const root=fileURLToPath(new URL('../../',import.meta.url));
const ts=createRequire(join(root,'frontend/package.json'))('typescript');

// Keep the author-only sources out of the public game schema. Adding a table
// without adding its dossier must not produce a silently incomplete export.
export function auditBooks(books=[inn,rain,campus]) {
  const registered=catalog.games.flatMap(game=>{
    const script=game.schema(game.max).script;
    return script ? [game.id+'@'+script.edition] : [];
  });
  const included=books.map(b=>b.id+'@'+b.edition);
  assert.deepEqual(included.sort(),registered.sort(),
    '审计稿与房间目录不一致。请核对 read.mjs 的剧本清单和版本。房间 '+registered.join('、')+'，审计 '+included.join('、'));
  return books;
}

// Read authored literals only. Fail if one becomes a computed value so the
// exporter never silently loses a rule or runs code from the browser bundle.
function literal(node) {
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isNumericLiteral(node)) return Number(node.text);
  if (node.kind===ts.SyntaxKind.TrueKeyword) return true;
  if (node.kind===ts.SyntaxKind.FalseKeyword) return false;
  if (ts.isIdentifier(node)&&node.text==='undefined') return undefined;
  if(ts.isPrefixUnaryExpression(node)&&node.operator===ts.SyntaxKind.MinusToken) return -literal(node.operand);
  if(ts.isArrayLiteralExpression(node)) return node.elements.map(literal);
  if(ts.isObjectLiteralExpression(node)) return Object.fromEntries(node.properties.map(p=>{
    if(!ts.isPropertyAssignment(p)) throw new Error('请检查表格 '+p.getText());
    return [p.name.text,literal(p.initializer)];
  }));
  if(ts.isCallExpression(node)&&node.expression.getText()==='site') {
    const [start,end,patch,thought,follow,secondary]=node.arguments.map(literal);
    return {start,end,patch,thought,follow,secondary};
  }
  throw new Error('未识别的剧本字段 '+node.getText().slice(0,90));
}
function fields(file,...keys) {
  const name=join(root,file);
  const ast=ts.createSourceFile(name,readFileSync(name,'utf8'),ts.ScriptTarget.Latest,true);
  const values={};
  for(const item of ast.statements) if(ts.isVariableStatement(item)) {
    for(const d of item.declarationList.declarations)
      if(keys.includes(d.name.text)) values[d.name.text]=literal(d.initializer);
  }
  for(const key of keys) if(!Object.hasOwn(values,key)) throw new Error(file+' 缺少 '+key);
  return values;
}
export function presentation() {
  const dir='frontend/src/components/games/mystery/';
  const {inn,rain,campus}=fields(dir+'StoryText.tsx','inn','rain','campus');
  const {campusManual}=fields(dir+'campusManual.ts','campusManual');
  const {manual}=fields(dir+'manual.ts','manual');
  const {innManual}=fields(dir+'innManual.ts','innManual');
  return {
    manuals:{inn:innManual,mystery:manual,campus:campusManual},glossary:{inn,mystery:rain,campus},
    ...fields(dir+'inspection.ts','sites','lights','powerSpots','roleSpots'),
    ...fields(dir+'Perspective.tsx','eyes','detailMasks','clearedTiles','loose','attached','campusFinds','campusPanels','campusOverlays'),
    ...fields('backend/src/games/mystery/activity.js','gestures','focus','special','powerMovements','roleMovements'),
  };
}
