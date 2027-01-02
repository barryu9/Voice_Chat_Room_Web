import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

export const root=fileURLToPath(new URL('../../',import.meta.url));
const ts=createRequire(join(root,'frontend/package.json'))('typescript');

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
  const {inn,rain}=fields(dir+'StoryText.tsx','inn','rain');
  const {manual}=fields(dir+'manual.ts','manual');
  const {innManual}=fields(dir+'innManual.ts','innManual');
  return {
    manuals:{inn:innManual,mystery:manual},glossary:{inn,mystery:rain},
    ...fields(dir+'inspection.ts','sites','lights','powerSpots','roleSpots'),
    ...fields(dir+'Perspective.tsx','eyes','detailMasks','clearedTiles','loose','attached'),
    ...fields('backend/src/games/mystery/activity.js','gestures','focus','special','powerMovements','roleMovements'),
  };
}
