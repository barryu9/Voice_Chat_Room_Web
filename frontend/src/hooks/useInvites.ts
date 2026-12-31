import { useCallback, useEffect, useRef, useState } from 'react';
import { memberAction } from '../services/memberAction';
import { EVENTS } from '../utils/constants';

interface Invite {
  id: string;
  nickname: string;
  remaining: number;
  expiresAt: number;
  token?: string;
}
interface Reply { now: number; invites: Invite[]; id?: string }

export function useInvites(roomId: string) {
  const [entries, setEntries] = useState<Invite[]>([]);
  const [selected, setSelected] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const version = useRef(0);
  const changing = useRef(false);
  const request = useCallback(async (event: string, data = {}) => {
    if (changing.current) return;
    const current = ++version.current;
    const change = event !== EVENTS.CLIENT.INVITE_LIST;
    if (change) { changing.current = true; setBusy(true); setNotice(''); }
    try {
      const result = await memberAction<Reply>(event, roomId, data);
      if (version.current !== current) return;
      setError('');
      setEntries(result.invites);
      if (result.id) { setSelected(result.id); setNotice('已生成限时邀请'); }
      else if (change) setNotice('已撤销邀请');
    } catch (e) {
      if (version.current === current) setError((e as Error).message);
    } finally {
      if (change) { changing.current = false; setBusy(false); }
    }
  }, [roomId]);
  useEffect(() => {
    const load = () => void request(EVENTS.CLIENT.INVITE_LIST);
    load();
    const timer = window.setInterval(load, 10000);
    return () => { ++version.current; window.clearInterval(timer); };
  }, [request]);

  const create = useCallback((minutes: number, uses: number) => request(EVENTS.CLIENT.INVITE_CREATE, { minutes, uses }), [request]);
  const revoke = useCallback((id: string) => request(EVENTS.CLIENT.INVITE_REVOKE, { id }), [request]);
  const pick = useCallback((id: string) => { setSelected(id); setNotice(''); }, []);
  return { entries, selected, pick, notice, error, busy, create, revoke };
}
