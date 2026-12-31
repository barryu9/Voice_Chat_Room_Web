import { showToast } from '../components/common/Toast';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { memberAction } from '../services/memberAction';
import { getSocket } from '../services/socketService';
import { useUserStore } from '../stores/userStore';
import { EVENTS } from '../utils/constants';

interface Message {
  id: string;
  userId: string;
  nickname: string;
  text: string;
  sentAt: number;
  expiresAt: number;
}
interface Update { roomId: string; message?: Message; removed?: string }
interface History { messages: Message[]; now: number }

export function useRoomChat(roomId: string) {
  const [hidden, setHidden] = useState<Map<string, string>>(() => new Map());
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [unread, setUnread] = useState<{ id: string; until: number }[]>([]);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState('');
  const [pending, setPending] = useState(false);
  const connected = useUserStore(s => s.connectionState === 'connected');
  const userId = useUserStore(s => s.userId);
  const busy = useRef(false);

  useEffect(() => {
    const socket = getSocket();
    if (!socket || !connected) {
      setMessages([]);
      setUnread([]);
      return;
    }
    let disposed = false;
    let timer = 0;
    let offset = 0;
    const history = async () => {
      if (!open) return;
      try {
        const result = await memberAction<History>(EVENTS.CLIENT.CHAT_HISTORY, roomId);
        if (disposed) return;
        offset = result.now - Date.now();
        setMessages(result.messages);
        setError('');
      } catch (e) {
        if (!disposed) setError((e as Error).message);
      }
    };
    const receive = ({ roomId: target, message, removed }: Update) => {
      if (target !== roomId) return;
      if (removed) {
        setMessages(items => items.filter(m => m.id !== removed));
        setUnread(items => items.filter(item => item.id !== removed));
      } else if (message) {
        if (open) setMessages(items => [...items.filter(m => m.id !== message.id), message].slice(-50));
        else if (message.userId !== userId && !hidden.has(message.userId)) {
          const item = { id: message.id, until: Date.now() + message.expiresAt - message.sentAt };
          setUnread(items => [...items, item].slice(-50));
        }
      }
    };
    socket.on(EVENTS.SERVER.CHAT_UPDATE, receive);
    socket.on(EVENTS.SERVER.ROOM_USERS, history);
    if (open) {
      void history();
      timer = window.setInterval(() => {
        const now = Date.now() + offset;
        setMessages(items => items.length && items[0].expiresAt <= now ? items.filter(m => m.expiresAt > now) : items);
      }, 1000);
    }
    return () => {
      disposed = true;
      window.clearInterval(timer);
      socket.off(EVENTS.SERVER.CHAT_UPDATE, receive);
      socket.off(EVENTS.SERVER.ROOM_USERS, history);
    };
  }, [roomId, open, connected, userId, hidden]);

  useEffect(() => {
    if (!unread.length) return;
    const timer = window.setTimeout(() => {
      setUnread(items => items.filter(item => item.until > Date.now()));
    }, Math.max(1, unread[0].until - Date.now()));
    return () => window.clearTimeout(timer);
  }, [unread]);

  const submit = useCallback(async (id?: string) => {
    if (busy.current || (!id && !draft.trim())) return;
    busy.current = true;
    setPending(true);
    setError('');
    try {
      if (id) await memberAction(EVENTS.CLIENT.CHAT_REMOVE, roomId, { id });
      else {
        await memberAction(EVENTS.CLIENT.CHAT_SEND, roomId, { text: draft });
        setDraft(current => current === draft ? '' : current);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      busy.current = false;
      setPending(false);
    }
  }, [roomId, draft]);
  const toggleHidden = useCallback((id: string, nickname: string) => {
    setHidden(current => {
      const next = new Map(current);
      if (next.has(id)) next.delete(id);
      else next.set(id, nickname);
      return next;
    });
  }, []);
  const visible = useMemo(() => messages.filter(m => !hidden.has(m.userId)), [messages, hidden]);
  const report = useCallback(async (id: string) => {
    try {
      await memberAction('chat:report', roomId, { id });
      showToast('已提交管理员处理', 'success');
    } catch (e) { showToast((e as Error).message, 'error'); }
  }, [roomId]);
  const show = useCallback(() => { setUnread([]); setOpen(true); }, []);
  const close = useCallback(() => { setMessages([]); setError(''); setOpen(false); }, []);
  return { open, show, close, unread: unread.length, error, draft, setDraft, pending, submit, messages: visible, hidden, toggleHidden, report, userId, connected };
}
