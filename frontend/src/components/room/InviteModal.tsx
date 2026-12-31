import { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { useModalDialog } from '../../hooks/useModalDialog';
import { useInvites } from '../../hooks/useInvites';
import { StepperInput } from '../common/StepperInput';

interface Props {
  roomId: string;
  privateRoom: boolean;
  manager: boolean;
  onClose: () => void;
}

export function InviteModal({ roomId, privateRoom, manager, onClose }: Props) {
  const ref = useModalDialog(onClose);
  const { entries, selected, pick, notice, error, busy, create, revoke } = useInvites(roomId);
  const [minutes, setMinutes] = useState(30);
  const [uses, setUses] = useState(1);
  const [copied, setCopied] = useState('');
  const active = entries.find(item => item.id === selected);
  const url = new URL('/', window.location.origin);
  url.searchParams.set('channel', roomId);
  if (active?.token) url.hash = 'invite=' + active.token;
  const share = url.toString();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(share);
      setCopied(share);
    } catch {
      ref.current?.querySelector<HTMLInputElement>('input[readonly]')?.select();
      setCopied('manual');
    }
  };
  const mayInvite = !privateRoom || manager;

  return <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-sm p-3">
    <div ref={ref} role="dialog" aria-modal="true" aria-labelledby="share-channel-title" tabIndex={-1}
      className="glass-panel p-5 w-full max-w-sm max-h-[90dvh] overflow-y-auto space-y-3 text-gray-300 text-sm">
      <div className="flex items-center justify-between">
        <h3 id="share-channel-title" className="text-lg font-semibold text-white">分享频道</h3>
        <button className="w-9 h-9" aria-label="关闭分享" onClick={onClose}>✕</button>
      </div>
      {selected && !active ? <p className="text-yellow-400">所选邀请已失效</p> : <>
      <div className="flex justify-center">
        <QRCodeSVG value={share} size={160} level="M" marginSize={4} role="img" aria-label="频道邀请二维码" />
      </div>
      <p className="text-xs text-gray-400">{active
        ? '限时邀请 · ' + new Date(active.expiresAt).toLocaleString() + ' 前有效，剩余 ' + active.remaining + ' 次'
        : privateRoom ? '普通链接 · 仍需频道密码' : '普通链接 · 公开频道可直接加入'}</p>
      <div className="flex gap-2">
        <input readOnly value={share} aria-label="频道分享链接" onFocus={e => e.target.select()}
          className="bg-gray-800/60 border border-gray-600/50 rounded-lg h-10 text-xs text-white min-w-0 flex-1 px-2" />
        <button onClick={copy} className="bg-primary-600 hover:bg-primary-500 px-3 rounded-xl text-white">{copied === share ? '已复制' : '复制链接'}</button>
      </div>
      {copied === 'manual' && <p className="text-xs">请长按或使用系统复制功能。</p>}
      </>}
      {selected && <button type="button" className="min-h-7 text-xs hover:text-white" onClick={() => pick('')}>切换到普通链接</button>}
      {mayInvite && <fieldset disabled={busy} className="glass-card p-3 space-y-2">
        <p className="text-white">限时邀请</p>
        <p className="text-xs text-gray-400 leading-5">{privateRoom ? '持链接者可免密加入，请只发给信任的人。' : '次数仅限制此链接，公开频道仍然开放。'}服务器重启后失效。</p>
        <div className="grid grid-cols-2 gap-2 text-xs">
          <label>有效期
            <select value={minutes} onChange={e => setMinutes(Number(e.target.value))}
              className="block w-full bg-gray-800/60 border border-gray-600/50 h-8 mt-1 rounded-lg px-1">
              <option value={5}>5 分钟</option><option value={30}>30 分钟</option>
              <option value={120}>2 小时</option><option value={1440}>24 小时</option>
            </select>
          </label>
          <div><p className="mb-1">使用次数</p><StepperInput label="使用次数" value={uses} onChange={setUses} min={1} max={20} /></div>
        </div>
        <button className="bg-gray-700 hover:bg-gray-600 rounded-xl w-full h-9 text-white"
          onClick={() => { setCopied(''); void create(minutes, uses); }}>生成限时邀请</button>
      </fieldset>}
      {error ? <p role="alert" className="text-red-400 text-xs">{error}</p> : notice && (active || notice === '已撤销邀请') && <p role="status" className="text-xs">{notice}</p>}
      {entries.map(item => <div key={item.id} className="flex items-center gap-1 text-xs">
        <span className="flex-1 min-w-0 break-all">{item.token ? '我' : item.nickname} · 剩 {item.remaining} 次 · {new Date(item.expiresAt).toLocaleString()}</span>
        {item.token && <button aria-pressed={selected === item.id} className="p-2 hover:text-white" onClick={() => pick(item.id)}>查看</button>}
        <button className="p-2 text-red-400" disabled={busy} onClick={() => void revoke(item.id)}>撤销</button>
      </div>)}
    </div>
  </div>;
}
