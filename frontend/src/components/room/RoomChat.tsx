import { Flag, MessageSquareText, SendHorizontal, EyeOff, Eye, X, Undo2, Trash2, Info } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useRoomChat } from '../../hooks/useRoomChat';
import { useModalDialog } from '../../hooks/useModalDialog';
import { useRoomStore } from '../../stores/roomStore';
import { useAdminStore } from '../../stores/adminStore';
import { useMediaStore } from '../../stores/mediaStore';
import { memberCodes, memberLabel } from '../../utils/memberNames';

function MessageText({ text }: { text: string }) {
  return <>{text.split(/(https?:\/\/[^\s<>"'，。！？]+)/gi).map((part, i) => {
    if (i % 2 === 0) return part;
    try {
      const url = new URL(part);
      if (url.username || url.password || !['https:', 'http:'].includes(url.protocol)) return part;
      return <a key={i} className="underline underline-offset-2 hover:text-white" href={url.href}
        rel="noopener noreferrer nofollow ugc" target="_blank">{part}</a>;
    } catch { return part; }
  })}</>;
}

export function RoomChat({ roomId }: { roomId: string }) {
  const { open, show, close, unread, error, draft, setDraft, pending, submit, messages, report, toggleHidden, hidden, userId, connected } = useRoomChat(roomId);
  const dialog = useModalDialog(close, open);
  const log = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const { chatLinks, chatInterval } = useAdminStore(s => s.config);
  const admin = useAdminStore(s => s.isAdmin);
  const owner = useRoomStore(s => s.channels.find(c => c.roomId === roomId)?.creatorUserId === userId);
  const muted = useMediaStore(s => s.amIServerMuted);
  const online = useRoomStore(s => s.onlineUsers);
  const codes = memberCodes([...messages, ...online]);

  useEffect(() => {
    if (log.current && (stick.current || messages[messages.length - 1]?.userId === userId)) log.current.scrollTop = log.current.scrollHeight;
  }, [messages, userId]);

  return <>
    <button type="button" aria-haspopup="dialog" onClick={() => { stick.current = true; show(); }}
      className="icon-btn chat-launcher" title="文字聊天" aria-label={unread ? '文字聊天 ' + unread : '文字聊天'}>
      <MessageSquareText aria-hidden />
      {unread > 0 && <span className="rounded-full bg-primary-600 px-1.5 text-white">{unread}</span>}
    </button>
    {open && createPortal(<div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-sm p-3">
      <div ref={dialog} role="dialog" aria-modal="true" aria-labelledby="chat-title" tabIndex={-1}
        className="glass-panel p-4 w-full max-w-md h-[min(36rem,92dvh)] text-sm text-gray-300 flex flex-col gap-3">
        <div>
          <div className="flex items-center justify-between">
            <h3 id="chat-title" className="text-lg font-semibold text-white flex gap-2 items-center"><MessageSquareText className="text-primary-400" />临时文字聊天</h3>
            <button className="icon-btn" title="关闭聊天" aria-label="关闭聊天" onClick={close}><X /></button>
          </div>
          <p className="flex gap-1 items-center text-xs text-gray-400 leading-5">
            <Info size={14} className="shrink-0" aria-hidden />频道可见 · 30 分钟内 50 条 · 空房清空
          </p>
          {hidden.size > 0 && <details className="mt-2 max-h-28 overflow-y-auto">
            <summary className="text-xs text-primary-400 cursor-pointer">本次已屏蔽 {hidden.size} 人</summary>
            {Array.from(hidden, ([id, name]) => <button key={id} className="ui-action" onClick={() => toggleHidden(id, name)}><Eye />解除屏蔽 {name}</button>)}
          </details>}
        </div>
        <div role="log" tabIndex={0} aria-label="频道消息" ref={log}
          onScroll={({ currentTarget: el }) => { stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 32; }}
          className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-2">
          {!messages.length && <p className="text-center text-gray-400 text-sm py-6">还没有消息</p>}
          {messages.map(m => {
            const mine = userId === m.userId;
            return <div key={m.id} className={mine ? "chat-bubble mine" : "chat-bubble"}>
              <div className="flex gap-2 items-center text-xs text-gray-400">
                <span className="break-all flex-1">{memberLabel(m, codes.get(m.userId))}{mine && '（我）'}</span>
                <time>{new Date(m.sentAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time>
                {!mine && <>
                  <button className="icon-btn small" title="屏蔽此人的文字消息" aria-label={'屏蔽 ' + m.nickname} onClick={() => toggleHidden(m.userId, memberLabel(m, codes.get(m.userId)))}><EyeOff /></button>
                  <button className="icon-btn small" title="举报给管理员" aria-label={'举报 ' + m.nickname} onClick={() => void report(m.id)}><Flag /></button>
                </>}
                {(mine || owner || admin) && <button type="button" className="icon-btn small" title={mine ? '撤回' : '移除'} aria-label={mine ? '撤回' : '移除'}
                  disabled={pending} onClick={() => void submit(m.id)}>{mine ? <Undo2 /> : <Trash2 />}</button>}
              </div>
              <p className="text-white break-all whitespace-pre-wrap leading-6">{chatLinks ? <MessageText text={m.text} /> : m.text}</p>
            </div>;
          })}
        </div>
        {(error || !connected || muted) && <p role="status" className="text-xs text-yellow-400">{!connected ? '正在重连' : muted ? '禁言期间无法发言' : error}</p>}
        <form className="flex gap-2" onSubmit={e => { e.preventDefault(); void submit(); }}>
          <input data-autofocus aria-label="聊天消息" placeholder={(chatLinks ? '消息或链接' : '仅文字') + ' · 间隔 ' + chatInterval + ' 秒'} autoComplete="off" maxLength={600}
            className="bg-gray-800/60 border border-gray-600/50 rounded-lg min-w-0 flex-1 px-3 h-10 text-sm text-white"
            value={draft} onChange={e => setDraft(e.target.value)} onKeyDown={e => {
              if (e.key === 'Enter' && e.nativeEvent.isComposing) e.preventDefault();
            }} />
          <button type="submit" disabled={pending || !connected || muted || !draft.trim() || [...draft].length > 300}
            aria-label="发送" title="发送" className="ui-action primary"><SendHorizontal /></button>
        </form>
        {[...draft].length > 260 && <span className="text-xs text-gray-400">{[...draft].length}/300</span>}
      </div>
    </div>, document.body)}
  </>;
}
