import { BookOpen, BookText, Compass, Flag, ListChecks, LogOut, Menu, Package, ScrollText,
  Search, Settings2, Share2, UserRoundSearch } from 'lucide-react';
import type { Section } from '../shared/Handbook';
import { DialogBox } from '../shared/Primitives';
import type { TableController } from '../types';

type Props = { table:TableController };

export function MenuButton({ table }:Props) {
  return <button className="dr-menu-button" title="游戏菜单" aria-label="游戏菜单" onClick={() => table.open('menu')}>
    <Menu />菜单
  </button>;
}

export function PlayMenu({table, leave, showRecord, showPage}: Props & {
  leave:()=>void; showRecord:()=>void; showPage:(page:Section)=>void;
}) {
  const { game, open } = table;
  const exploring = game.phase === 'explore';
  const personal = !!game.me.drama?.profile && !!game.me.role;
  const close = () => open(null);
  return <DialogBox title="游戏菜单" variant="dr-menu" close={close}>
    <nav>
      {personal && <button onClick={() => open('identity')}><BookOpen />我的剧本</button>}
      {(personal || exploring) && <button onClick={() => open('bag')}><Package />{game.me.ghost ? '回看演出' : '背包'}</button>}
      {exploring && <button onClick={() => open('investigation')}><ListChecks />调查进度</button>}
      {exploring && <button onClick={() => open('roster')}><Flag />{game.me.ghost ? '在场玩家' : '在场与标注'}</button>}
      <button onClick={() => showPage('play')}><Compass />玩法</button>
      <button onClick={() => showPage('roles')}><UserRoundSearch />图鉴</button>
      <button onClick={() => showPage('wiki')}><Search />Wiki</button>
      <button onClick={() => showPage('story')}><BookText />背景故事</button>
      <button onClick={showRecord}><ScrollText />{game.result ? '查看复盘' : '公开记录'}</button>
      <button onClick={() => open('rules')}><Settings2 />本桌房规</button>
      <button onClick={() => { close(); table.share(); }}><Share2 />分享游戏桌</button>
      <button className="gt-danger" onClick={() => { close(); leave(); }}><LogOut />离开游戏桌</button>
    </nav>
  </DialogBox>;
}
